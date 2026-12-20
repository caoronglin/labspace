// Package portalclient implements the headless-testable core logic for the
// LabSpace MyGo desktop client: concurrent LAN/Tailscale endpoint probing,
// strict URL validation, quick-entry routing, and health snapshots.
package portalclient

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Entry represents a curated scientific workspace entry point in the desktop shell.
type Entry struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Path     string `json:"path"`
	Category string `json:"category"`
	Shortcut string `json:"shortcut"`
}

// Endpoint describes a candidate LabSpace portal origin (LAN or Tailscale).
type Endpoint struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

// ProbeResult captures the outcome of probing a candidate portal origin.
type ProbeResult struct {
	Endpoint  Endpoint      `json:"endpoint"`
	Reachable bool          `json:"reachable"`
	Status    int           `json:"status"`
	Latency   time.Duration `json:"latency_ns"`
	LatencyMs int64         `json:"latency_ms"`
	Err       string        `json:"error,omitempty"`
}

// DefaultEntries returns the minimal, high-frequency scientific navigation entries
// aligned with frontend/src/app/navigation.tsx.
func DefaultEntries() []Entry {
	return []Entry{
		{ID: "home", Label: "首页", Path: "/", Category: "工作区", Shortcut: "Alt+1"},
		{ID: "workbench", Label: "个人工作台", Path: "/workbench", Category: "工作区", Shortcut: "Alt+2"},
		{ID: "agent", Label: "Agent 个人助手", Path: "/agent", Category: "工作区", Shortcut: "Alt+3"},
		{ID: "files", Label: "文件空间", Path: "/files", Category: "文件与课题", Shortcut: "Alt+4"},
		{ID: "ssh", Label: "SSH 工作台", Path: "/ssh", Category: "工作区", Shortcut: "Alt+5"},
		{ID: "latex", Label: "LaTeX 写作", Path: "/latex", Category: "分析与写作", Shortcut: "Alt+6"},
		{ID: "biotools", Label: "生信工具", Path: "/bio-tools", Category: "科研工具", Shortcut: "Alt+7"},
		{ID: "databases", Label: "生物数据库", Path: "/databases", Category: "科研工具", Shortcut: "Alt+8"},
	}
}

// ValidateOrigin ensures only clean http/https portal origins are accepted
// (prevents file://, javascript:, or credential-in-URL injection into webviews).
func ValidateOrigin(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("origin cannot be empty")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", err
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", errors.New("only http and https origins are permitted")
	}
	if u.Host == "" {
		return "", errors.New("origin must include a host")
	}
	if u.User != nil {
		return "", errors.New("embedded credentials in origin URL are forbidden")
	}
	return strings.TrimRight(u.Scheme+"://"+u.Host, "/"), nil
}

// SafeJoin builds a safe target URL for the webview from a validated origin and
// an internal relative path (blocking open redirects like //evil.example).
func SafeJoin(origin, relPath string) (string, error) {
	base, err := ValidateOrigin(origin)
	if err != nil {
		return "", err
	}
	p := strings.TrimSpace(relPath)
	if p == "" {
		return base + "/", nil
	}
	if !strings.HasPrefix(p, "/") || strings.HasPrefix(p, "//") {
		return "", errors.New("path must be a single-slash internal route")
	}
	return base + p, nil
}

// Client manages endpoint selection and health probing for the MyGo desktop app.
type Client struct {
	httpClient *http.Client
	mu         sync.RWMutex
	endpoints  []Endpoint
	active     string
}

// NewClient creates a portal client with validated candidate endpoints.
func NewClient(endpoints []Endpoint, timeout time.Duration) (*Client, error) {
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	clean := make([]Endpoint, 0, len(endpoints))
	for _, ep := range endpoints {
		u, err := ValidateOrigin(ep.URL)
		if err != nil {
			return nil, err
		}
		clean = append(clean, Endpoint{Name: ep.Name, URL: u})
	}
	if len(clean) == 0 {
		return nil, errors.New("at least one endpoint is required")
	}
	return &Client{
		httpClient: &http.Client{Timeout: timeout},
		endpoints:  clean,
		active:     clean[0].URL,
	}, nil
}

// ActiveOrigin returns the currently selected portal base URL.
func (c *Client) ActiveOrigin() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.active
}

// SetActiveOrigin switches the active portal origin after validation.
func (c *Client) SetActiveOrigin(raw string) (string, error) {
	u, err := ValidateOrigin(raw)
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	c.active = u
	c.mu.Unlock()
	return u, nil
}

// ProbeAll probes all configured endpoints concurrently against /api/health and
// updates ActiveOrigin to the fastest reachable endpoint (if any).
func (c *Client) ProbeAll(ctx context.Context) []ProbeResult {
	c.mu.RLock()
	eps := append([]Endpoint(nil), c.endpoints...)
	c.mu.RUnlock()

	results := make([]ProbeResult, len(eps))
	var wg sync.WaitGroup
	for i, ep := range eps {
		wg.Add(1)
		go func(idx int, target Endpoint) {
			defer wg.Done()
			start := time.Now()
			req, err := http.NewRequestWithContext(ctx, http.MethodGet, target.URL+"/api/health", nil)
			if err != nil {
				results[idx] = ProbeResult{Endpoint: target, Err: err.Error()}
				return
			}
			resp, err := c.httpClient.Do(req)
			lat := time.Since(start)
			if err != nil {
				results[idx] = ProbeResult{Endpoint: target, Latency: lat, LatencyMs: lat.Milliseconds(), Err: err.Error()}
				return
			}
			_ = resp.Body.Close()
			ok := resp.StatusCode >= 200 && resp.StatusCode < 400
			results[idx] = ProbeResult{
				Endpoint:  target,
				Reachable: ok,
				Status:    resp.StatusCode,
				Latency:   lat,
				LatencyMs: lat.Milliseconds(),
			}
		}(i, ep)
	}
	wg.Wait()

	var best *ProbeResult
	for i := range results {
		r := &results[i]
		if !r.Reachable {
			continue
		}
		if best == nil || r.Latency < best.Latency {
			best = r
		}
	}
	if best != nil {
		c.mu.Lock()
		c.active = best.Endpoint.URL
		c.mu.Unlock()
	}
	return results
}
