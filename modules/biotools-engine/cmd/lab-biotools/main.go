package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/caoronglin/labspace-biotools/pkg/biotools"
	"github.com/caoronglin/labspace-biotools/pkg/jobqueue"
	"github.com/caoronglin/labspace-biotools/pkg/ratelimit"
)

const maxJSONBodyBytes = 16 << 20

type server struct {
	token   string
	queue   *jobqueue.Queue
	limiter *ratelimit.RateLimiter
}

func newServer(token string, workers, maxQueue, rpm, burst int) *server {
	q := jobqueue.New(jobqueue.Config{
		Workers:       workers,
		MaxQueueSize:  maxQueue,
		JobTimeout:    45 * time.Second,
		RetentionTTL:  30 * time.Minute,
		MaxStoredJobs: 512,
	}, func(ctx context.Context, mod string, payload []byte) (any, error) {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		default:
		}
		return biotools.Dispatch(mod, payload)
	})
	return &server{
		token:   strings.TrimSpace(token),
		queue:   q,
		limiter: ratelimit.NewRateLimiter(rpm, burst),
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Referrer-Policy", "strict-origin-when-cross-origin")
	w.Header().Set("X-BioTools-Engine", biotools.EngineName)
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func (s *server) auth(r *http.Request) (string, bool, bool) {
	if s.token != "" {
		got := strings.TrimSpace(r.Header.Get("X-API-Token"))
		if got == "" {
			if h := r.Header.Get("Authorization"); len(h) > 7 && strings.EqualFold(h[:7], "bearer ") {
				got = strings.TrimSpace(h[7:])
			}
		}
		if subtle.ConstantTimeCompare([]byte(got), []byte(s.token)) != 1 {
			return "", false, false
		}
	}
	actor := strings.TrimSpace(r.Header.Get("X-Actor-ID"))
	if actor == "" {
		actor = "default"
	}
	isAdmin := r.Header.Get("X-Actor-Admin") == "1"
	return actor, isAdmin, true
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/healthz" && r.Method == http.MethodGet {
		writeJSON(w, 200, map[string]any{"status": "alive", "engine": biotools.EngineName})
		return
	}
	actor, isAdmin, ok := s.auth(r)
	if !ok {
		writeJSON(w, 401, map[string]string{"error": "unauthorized"})
		return
	}

	if r.URL.Path == "/v1/meta" && r.Method == http.MethodGet {
		writeJSON(w, 200, map[string]any{
			"ok":    true,
			"info":  biotools.Info(),
			"queue": s.queue.Metrics(),
		})
		return
	}

	if r.URL.Path == "/v1/jobs/metrics" && r.Method == http.MethodGet {
		writeJSON(w, 200, map[string]any{"ok": true, "metrics": s.queue.Metrics()})
		return
	}

	if r.URL.Path == "/v1/jobs" {
		if r.Method == http.MethodGet {
			limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
			writeJSON(w, 200, map[string]any{
				"ok":      true,
				"jobs":    s.queue.List(actor, isAdmin, limit),
				"metrics": s.queue.Metrics(),
			})
			return
		}
		if r.Method == http.MethodPost {
			if allowed, retry := s.limiter.Allow(actor); !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retry))
				writeJSON(w, 429, map[string]string{"error": "rate limit exceeded"})
				return
			}
			raw, err := io.ReadAll(io.LimitReader(r.Body, maxJSONBodyBytes+1))
			if err != nil || len(raw) > maxJSONBodyBytes {
				writeJSON(w, 413, map[string]string{"error": "request body too large"})
				return
			}
			var req struct {
				Module   string          `json:"module"`
				Payload  json.RawMessage `json:"payload"`
				Priority string          `json:"priority"`
			}
			if err := json.Unmarshal(raw, &req); err != nil {
				writeJSON(w, 400, map[string]string{"error": "invalid json payload"})
				return
			}
			mod := strings.TrimPrefix(strings.TrimSpace(req.Module), "/")
			if !biotools.HasCapability(mod) {
				writeJSON(w, 400, map[string]string{"error": "unknown biotools module: " + mod})
				return
			}
			payload := req.Payload
			if len(payload) == 0 {
				payload = []byte("{}")
			}
			snap, err := s.queue.Submit(actor, mod, payload, jobqueue.ParsePriority(req.Priority))
			if err != nil {
				if errors.Is(err, jobqueue.ErrQueueFull) {
					w.Header().Set("Retry-After", "2")
					writeJSON(w, 429, map[string]string{"error": err.Error()})
					return
				}
				writeJSON(w, 503, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, 202, map[string]any{"ok": true, "job": snap, "metrics": s.queue.Metrics()})
			return
		}
		writeJSON(w, 405, map[string]string{"error": "method not allowed"})
		return
	}

	if strings.HasPrefix(r.URL.Path, "/v1/jobs/") {
		rest := strings.TrimPrefix(r.URL.Path, "/v1/jobs/")
		if strings.HasSuffix(rest, "/cancel") && r.Method == http.MethodPost {
			id := strings.TrimSuffix(rest, "/cancel")
			snap, err := s.queue.Cancel(id, actor, isAdmin)
			if err != nil {
				code := 400
				if errors.Is(err, jobqueue.ErrNotFound) {
					code = 404
				} else if errors.Is(err, jobqueue.ErrForbidden) {
					code = 403
				}
				writeJSON(w, code, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, 200, map[string]any{"ok": true, "job": snap, "metrics": s.queue.Metrics()})
			return
		}
		if r.Method == http.MethodGet && !strings.Contains(rest, "/") {
			snap, err := s.queue.Get(rest, actor, isAdmin)
			if err != nil {
				code := 400
				if errors.Is(err, jobqueue.ErrNotFound) {
					code = 404
				} else if errors.Is(err, jobqueue.ErrForbidden) {
					code = 403
				}
				writeJSON(w, code, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, 200, map[string]any{"ok": true, "job": snap})
			return
		}
	}

	if strings.HasPrefix(r.URL.Path, "/v1/run/") && r.Method == http.MethodPost {
		if allowed, retry := s.limiter.Allow(actor); !allowed {
			w.Header().Set("Retry-After", strconv.Itoa(retry))
			writeJSON(w, 429, map[string]string{"error": "rate limit exceeded"})
			return
		}
		mod := strings.TrimPrefix(r.URL.Path, "/v1/run/")
		if !biotools.HasCapability(mod) {
			writeJSON(w, 404, map[string]string{"error": "unknown biotools module"})
			return
		}
		raw, err := io.ReadAll(io.LimitReader(r.Body, maxJSONBodyBytes+1))
		if err != nil || len(raw) > maxJSONBodyBytes {
			writeJSON(w, 413, map[string]string{"error": "request body too large"})
			return
		}
		res, err := biotools.Dispatch(mod, raw)
		if err != nil {
			code := 400
			if strings.Contains(err.Error(), "64MB") {
				code = 413
			}
			writeJSON(w, code, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, 200, res)
		return
	}

	writeJSON(w, 404, map[string]string{"error": "not found"})
}

func usage() {
	fmt.Fprintf(os.Stderr, `lab-biotools — Zero-JVM Go Bioinformatics CLI & Priority Queue Server

Usage:
  lab-biotools list
  lab-biotools run <module> [--in input.json]
  lab-biotools serve [--addr :8095] [--workers N] [--max-queue 128] [--rpm 240] [--burst 60] [--token SECRET]
`)
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(1)
	}
	switch os.Args[1] {
	case "list":
		info := biotools.Info()
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(info)
	case "run":
		fs := flag.NewFlagSet("run", flag.ExitOnError)
		inPath := fs.String("in", "", "input JSON file (defaults to stdin)")
		if len(os.Args) < 3 {
			fmt.Fprintln(os.Stderr, "missing module name (run 'lab-biotools list' to see all 23 modules)")
			os.Exit(2)
		}
		mod := strings.TrimPrefix(os.Args[2], "/")
		_ = fs.Parse(os.Args[3:])
		var raw []byte
		var err error
		if *inPath != "" {
			raw, err = os.ReadFile(*inPath)
		} else {
			raw, err = io.ReadAll(os.Stdin)
		}
		if err != nil {
			fmt.Fprintf(os.Stderr, "read input error: %v\n", err)
			os.Exit(1)
		}
		res, err := biotools.Dispatch(mod, raw)
		if err != nil {
			fmt.Fprintf(os.Stderr, "biotools error: %v\n", err)
			os.Exit(1)
		}
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(res)
	case "serve":
		fs := flag.NewFlagSet("serve", flag.ExitOnError)
		addr := fs.String("addr", ":8095", "HTTP listen address")
		workers := fs.Int("workers", runtime.NumCPU(), "worker pool size")
		maxQueue := fs.Int("max-queue", 128, "bounded queue capacity")
		rpm := fs.Int("rpm", 240, "per-actor requests per minute")
		burst := fs.Int("burst", 60, "per-actor token bucket burst")
		token := fs.String("token", os.Getenv("LAB_BIOTOOLS_TOKEN"), "optional API bearer/header token")
		_ = fs.Parse(os.Args[2:])
		srv := newServer(*token, *workers, *maxQueue, *rpm, *burst)
		defer srv.queue.Close()
		log.Printf("lab-biotools listening on %s (workers=%d, max_queue=%d, zero-JVM, 23 modules)", *addr, *workers, *maxQueue)
		httpSrv := &http.Server{
			Addr:              *addr,
			Handler:           srv,
			ReadHeaderTimeout: 10 * time.Second,
		}
		log.Fatal(httpSrv.ListenAndServe())
	default:
		usage()
		os.Exit(1)
	}
}
