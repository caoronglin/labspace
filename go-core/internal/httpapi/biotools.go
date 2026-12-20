package httpapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"labspace.local/go-core/internal/biotools"
	"labspace.local/go-core/internal/guard"
	"labspace.local/go-core/internal/jobqueue"
)

const maxBioToolsUploadBytes = 64 << 20 // 64 MiB safe binary upload limit

func (s *Server) ensureBioRuntime() {
	s.bioOnce.Do(func() {
		if s.BioLimiter == nil {
			// Per-actor bounded-memory token bucket: 240 req/min, burst 60
			s.BioLimiter = guard.NewRateLimiter(240, 60)
		}
		if s.BioQueue == nil {
			workers := runtime.NumCPU()
			if workers < 2 {
				workers = 2
			}
			s.BioQueue = jobqueue.New(jobqueue.Config{
				Workers:       workers,
				MaxQueueSize:  128,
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
		}
	})
}

func resolveBioActor(a actor, r *http.Request) (string, bool) {
	if !a.isService() {
		return a.UserID, a.Admin
	}
	// When called over the verified internal service token channel by the portal proxy,
	// honor the portal-verified actor identity for per-user rate limiting and anti-IDOR isolation.
	if forwarded := strings.TrimSpace(r.Header.Get("X-Lab-Actor-ID")); forwarded != "" {
		isAdmin := r.Header.Get("X-Lab-Actor-Admin") == "1"
		return forwarded, isAdmin
	}
	return "service", a.Admin
}

func normalizeBioModule(raw string) string {
	mod := strings.TrimSpace(raw)
	mod = strings.TrimPrefix(mod, "/api/biotools/")
	mod = strings.TrimPrefix(mod, "/v1/biotools/")
	mod = strings.TrimPrefix(mod, "/")
	return mod
}

// serveBioTools exposes the 23-module native Golang TBtools / BioXMD / OpenCloning /
// NGS / Sanger compute engine and the bounded priority performance queue under
// /v1/biotools/*. All compute calls are protected by per-actor rate limiting and
// strict security headers; queued jobs enforce owner/admin anti-IDOR isolation.
func (s *Server) serveBioTools(w http.ResponseWriter, r *http.Request, a actor, body []byte) {
	s.ensureBioRuntime()
	w.Header().Set("X-BioTools-Engine", biotools.EngineName)
	path := strings.TrimPrefix(r.URL.Path, "/v1/biotools")
	actorID, isAdmin := resolveBioActor(a, r)

	if (path == "/meta" || path == "/health") && r.Method == http.MethodGet {
		jsonResponse(w, 200, map[string]any{
			"ok":    true,
			"info":  biotools.Info(),
			"queue": s.BioQueue.Metrics(),
		})
		return
	}

	// Bounded priority performance queue routes: /v1/biotools/jobs*
	if path == "/jobs" || strings.HasPrefix(path, "/jobs/") {
		s.serveBioToolsJobs(w, r, path, actorID, isAdmin, body)
		return
	}

	if r.Method != http.MethodPost {
		deny(w, 405, "method not allowed")
		return
	}

	// Enforce per-actor token-bucket rate limit on compute/upload endpoints
	if allowed, retryAfter := s.BioLimiter.Allow(actorID); !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
		deny(w, 429, "请求过于频繁，请稍后重试（BioTools 速率限制）")
		return
	}

	// Binary multipart upload endpoints (.fastq/.fastq.gz, SnapGene .dna/.gb/.fa, Sanger .ab1)
	switch path {
	case "/ngs/fastq-upload":
		s.serveBioToolsFastqUpload(w, r)
		return
	case "/cloning/snapgene-upload":
		s.serveBioToolsSnapGeneUpload(w, r)
		return
	case "/sanger/ab1-upload":
		s.serveBioToolsAB1Upload(w, r)
		return
	}

	mod := strings.TrimPrefix(path, "/")
	if !biotools.HasCapability(mod) {
		deny(w, 404, "biotools route not found")
		return
	}

	res, err := biotools.Dispatch(mod, body)
	if err != nil {
		code := 400
		if strings.Contains(err.Error(), "64MB") {
			code = 413
		}
		deny(w, code, err.Error())
		return
	}
	jsonResponse(w, 200, res)
}

func (s *Server) serveBioToolsJobs(w http.ResponseWriter, r *http.Request, path, actorID string, isAdmin bool, body []byte) {
	if path == "/jobs/metrics" {
		if r.Method != http.MethodGet {
			deny(w, 405, "method not allowed")
			return
		}
		jsonResponse(w, 200, map[string]any{
			"ok":      true,
			"metrics": s.BioQueue.Metrics(),
		})
		return
	}

	if path == "/jobs" {
		switch r.Method {
		case http.MethodGet:
			limit, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("limit")))
			jsonResponse(w, 200, map[string]any{
				"ok":      true,
				"jobs":    s.BioQueue.List(actorID, isAdmin, limit),
				"metrics": s.BioQueue.Metrics(),
			})
		case http.MethodPost:
			if allowed, retryAfter := s.BioLimiter.Allow(actorID); !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(retryAfter))
				deny(w, 429, "任务提交过于频繁，请稍后重试（BioTools 速率限制）")
				return
			}
			var req struct {
				Module   string          `json:"module"`
				Payload  json.RawMessage `json:"payload"`
				Priority string          `json:"priority"`
			}
			if err := json.Unmarshal(body, &req); err != nil {
				deny(w, 400, "无效的任务提交 JSON 载荷")
				return
			}
			mod := normalizeBioModule(req.Module)
			if !biotools.HasCapability(mod) {
				deny(w, 400, "不支持或未注册的 BioTools 模块: "+mod)
				return
			}
			payload := req.Payload
			if len(payload) == 0 {
				payload = []byte("{}")
			}
			snap, err := s.BioQueue.Submit(actorID, mod, payload, jobqueue.ParsePriority(req.Priority))
			if err != nil {
				if errors.Is(err, jobqueue.ErrQueueFull) {
					w.Header().Set("Retry-After", "2")
					deny(w, 429, "计算队列已满（触发背压保护），请稍后重试")
					return
				}
				deny(w, 503, err.Error())
				return
			}
			jsonResponse(w, 202, map[string]any{
				"ok":      true,
				"job":     snap,
				"metrics": s.BioQueue.Metrics(),
			})
		default:
			deny(w, 405, "method not allowed")
		}
		return
	}

	// /jobs/{id} or /jobs/{id}/cancel
	rest := strings.TrimPrefix(path, "/jobs/")
	if strings.HasSuffix(rest, "/cancel") {
		if r.Method != http.MethodPost {
			deny(w, 405, "method not allowed")
			return
		}
		jobID := strings.TrimSuffix(rest, "/cancel")
		if jobID == "" || strings.Contains(jobID, "/") {
			deny(w, 400, "无效的任务 ID")
			return
		}
		snap, err := s.BioQueue.Cancel(jobID, actorID, isAdmin)
		if err != nil {
			switch {
			case errors.Is(err, jobqueue.ErrNotFound):
				deny(w, 404, "任务不存在或已过期")
			case errors.Is(err, jobqueue.ErrForbidden):
				deny(w, 403, "无权操作其他用户的计算任务")
			default:
				deny(w, 400, err.Error())
			}
			return
		}
		jsonResponse(w, 200, map[string]any{
			"ok":      true,
			"job":     snap,
			"metrics": s.BioQueue.Metrics(),
		})
		return
	}

	if r.Method != http.MethodGet {
		deny(w, 405, "method not allowed")
		return
	}
	if rest == "" || strings.Contains(rest, "/") {
		deny(w, 404, "job route not found")
		return
	}
	snap, err := s.BioQueue.Get(rest, actorID, isAdmin)
	if err != nil {
		switch {
		case errors.Is(err, jobqueue.ErrNotFound):
			deny(w, 404, "任务不存在或已过期")
		case errors.Is(err, jobqueue.ErrForbidden):
			deny(w, 403, "无权查看其他用户的计算任务")
		default:
			deny(w, 400, err.Error())
		}
		return
	}
	jsonResponse(w, 200, map[string]any{
		"ok":  true,
		"job": snap,
	})
}

func readBioUploadFile(w http.ResponseWriter, r *http.Request) ([]byte, string, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, maxBioToolsUploadBytes)
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		deny(w, 400, "无法解析上传表单或文件超出 64MB 限制")
		return nil, "", false
	}
	file, hdr, err := r.FormFile("file")
	if err != nil {
		deny(w, 400, "缺少上传文件字段 file")
		return nil, "", false
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxBioToolsUploadBytes+1))
	if err != nil {
		deny(w, 400, "读取上传文件失败")
		return nil, "", false
	}
	if len(data) > maxBioToolsUploadBytes {
		deny(w, 413, "上传文件超过 64MB 限制")
		return nil, "", false
	}
	return data, hdr.Filename, true
}

func (s *Server) serveBioToolsFastqUpload(w http.ResponseWriter, r *http.Request) {
	data, filename, ok := readBioUploadFile(w, r)
	if !ok {
		return
	}
	offset, _ := strconv.Atoi(strings.TrimSpace(r.FormValue("offset")))
	limit, _ := strconv.Atoi(strings.TrimSpace(r.FormValue("limit")))
	req := biotools.FastqStreamRequest{
		Offset: offset,
		Limit:  limit,
	}
	isGzip := (len(data) >= 2 && data[0] == 0x1f && data[1] == 0x8b) ||
		strings.HasSuffix(strings.ToLower(filename), ".gz")
	if isGzip {
		req.FastqGzB64 = base64.StdEncoding.EncodeToString(data)
	} else {
		req.FastqText = string(data)
	}
	res, err := biotools.FastqStream(req)
	if err != nil {
		code := 400
		if strings.Contains(err.Error(), "64MB") {
			code = 413
		}
		deny(w, code, err.Error())
		return
	}
	jsonResponse(w, 200, res)
}

func (s *Server) serveBioToolsSnapGeneUpload(w http.ResponseWriter, r *http.Request) {
	data, filename, ok := readBioUploadFile(w, r)
	if !ok {
		return
	}
	name := strings.TrimSpace(r.FormValue("name"))
	if name == "" {
		name = filename
	}
	topology := strings.TrimSpace(r.FormValue("topology"))
	req := biotools.ParseGJSONRequest{
		Name:     name,
		Topology: topology,
		Format:   "auto",
	}
	// SnapGene .dna binary files start with cookie packet type 0x09 or .dna extension
	isSnapGene := strings.HasSuffix(strings.ToLower(filename), ".dna") ||
		(len(data) >= 14 && data[0] == 0x09 && strings.Contains(string(data[:14]), "SnapGene"))
	if isSnapGene {
		req.Format = "snapgene"
		req.SnapGeneB64 = base64.StdEncoding.EncodeToString(data)
	} else {
		req.Content = string(data)
	}
	res, err := biotools.ParseGJSON(req)
	if err != nil {
		deny(w, 400, err.Error())
		return
	}
	jsonResponse(w, 200, res)
}

func (s *Server) serveBioToolsAB1Upload(w http.ResponseWriter, r *http.Request) {
	data, _, ok := readBioUploadFile(w, r)
	if !ok {
		return
	}
	req := biotools.SangerAlignRequest{
		AB1B64:    base64.StdEncoding.EncodeToString(data),
		Reference: r.FormValue("reference"),
	}
	res, err := biotools.SangerAlignTrace(req)
	if err != nil {
		deny(w, 400, err.Error())
		return
	}
	jsonResponse(w, 200, res)
}
