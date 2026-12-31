package snapotter

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"sync"
)

// Handler serves the /v1/snapotter/* routes. Authentication is enforced by
// httpapi.Server before forwarding. The SnapOtter API key never leaves this
// process (it lives in Client.cfg).
type Handler struct {
	Client  *Client
	mu      sync.Mutex
	jobs    map[string]string
	results map[string]string
}

var safeSegment = regexp.MustCompile(`^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}$`)
var resultPrefix = regexp.MustCompile(`^/api/v1/(jobs|files|output|outputs|download|downloads|results)/`)

func (h *Handler) remember(owner string, result map[string]any) {
	if owner == "" {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.jobs == nil {
		h.jobs = map[string]string{}
	}
	if h.results == nil {
		h.results = map[string]string{}
	}
	for _, key := range []string{"jobId", "job_id"} {
		if id, ok := result[key].(string); ok && safeSegment.MatchString(id) {
			if len(h.jobs) >= 4096 {
				for old := range h.jobs {
					delete(h.jobs, old)
					break
				}
			}
			if old := h.jobs[id]; old == "" || old == owner {
				h.jobs[id] = owner
			}
		}
	}
	var visit func(any, int)
	visit = func(v any, depth int) {
		if depth > 6 {
			return
		}
		switch row := v.(type) {
		case map[string]any:
			for k, item := range row {
				switch k {
				case "downloadUrl", "outputUrl", "download_url", "output_url", "url":
					if raw, ok := item.(string); ok {
						path, err := ResolveDownload(raw, h.Client.BaseURL())
						if err == nil && resultPrefix.MatchString(path) {
							if len(h.results) >= 8192 {
								for old := range h.results {
									delete(h.results, old)
									break
								}
							}
							if old := h.results[path]; old == "" || old == owner {
								h.results[path] = owner
							}
						}
					}
				case "result", "output", "outputs", "files":
					visit(item, depth+1)
				}
			}
		case []any:
			for i, item := range row {
				if i >= 128 {
					break
				}
				visit(item, depth+1)
			}
		}
	}
	visit(result, 0)
}
func (h *Handler) owns(owner, key string, job bool) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if owner == "" {
		return false
	}
	if job {
		return h.jobs[key] == owner
	}
	return h.results[key] == owner
}

func (h *Handler) Serve(w http.ResponseWriter, r *http.Request, owner string) {
	if h == nil || h.Client == nil {
		writeErr(w, 503, "SnapOtter 未配置")
		return
	}
	p := strings.TrimPrefix(r.URL.Path, "/v1/snapotter")
	q := r.URL.Query()
	ctx := r.Context()

	switch {
	case p == "/status" && r.Method == http.MethodGet:
		ok, detail := h.Client.Probe(ctx)
		tools := h.Client.Snapshot()
		writeJSON(w, 200, map[string]any{
			"configured": h.Client.Configured(), "up": ok, "detail": detail,
			"toolCount": len(tools), "baseUrl": h.Client.BaseURL(),
		})

	case p == "/tools" && r.Method == http.MethodGet:
		tools, err := h.Client.Catalog(ctx)
		if err != nil {
			writeErr(w, 502, fmt.Sprintf("SnapOtter 工具目录不可用（%s）", err))
			return
		}
		writeJSON(w, 200, map[string]any{"tools": tools, "count": len(tools)})

	case p == "/run" && r.Method == http.MethodPost:
		section, toolID := q.Get("section"), q.Get("tool_id")
		if owner == "" || !safeSegment.MatchString(section) || !safeSegment.MatchString(toolID) {
			writeErr(w, 400, "缺少 section / tool_id")
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, h.Client.cfg.MaxUpload+(1<<20))
		if err := r.ParseMultipartForm(8 << 20); err != nil {
			writeErr(w, 400, "上传文件解析失败")
			return
		}
		defer r.MultipartForm.RemoveAll()
		if len(r.MultipartForm.File["file"]) != 1 {
			writeErr(w, 400, "此兼容接口只处理单文件，请使用门户文件工坊批量入口")
			return
		}
		file, header, err := r.FormFile("file")
		if err != nil {
			writeErr(w, 400, "缺少上传文件")
			return
		}
		defer file.Close()
		content, err := io.ReadAll(io.LimitReader(file, h.Client.cfg.MaxUpload+1))
		if err != nil || int64(len(content)) > h.Client.cfg.MaxUpload {
			writeErr(w, 413, "文件超过上限")
			return
		}
		if len(content) == 0 {
			writeErr(w, 400, "上传文件为空")
			return
		}
		settings := r.FormValue("settings")
		if settings == "" {
			settings = r.FormValue("settings_json")
		}
		if settings != "" {
			var obj map[string]any
			if len(settings) > 65536 || json.Unmarshal([]byte(settings), &obj) != nil || obj == nil {
				writeErr(w, 400, "设置必须是 JSON 对象")
				return
			}
		}
		ct := header.Header.Get("Content-Type")
		result, err := h.Client.Submit(ctx, SubmitOptions{
			Section: section, ToolID: toolID, Filename: header.Filename,
			ContentType: ct, Settings: settings, Size: int64(len(content)),
			Open: func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(content)), nil },
		})
		if err != nil {
			writeErr(w, 502, fmt.Sprintf("SnapOtter 处理失败（%s）", err))
			return
		}
		var parsed map[string]any
		if json.Unmarshal(result, &parsed) == nil {
			h.remember(owner, parsed)
		}
		writeJSON(w, 200, result)

	case strings.HasPrefix(p, "/jobs/") && r.Method == http.MethodGet:
		id := strings.TrimPrefix(p, "/jobs/")
		if !safeSegment.MatchString(id) || !h.owns(owner, id, true) {
			writeErr(w, 404, "任务不存在")
			return
		}
		result, err := h.Client.JobStatus(ctx, id)
		if err != nil {
			writeErr(w, 502, fmt.Sprintf("任务状态查询失败（%s）", err))
			return
		}
		h.remember(owner, result)
		writeJSON(w, 200, result)

	case p == "/pipelines" && r.Method == http.MethodGet:
		writeErr(w, 403, "共享流水线请通过经授权的门户管理接口访问")

	case p == "/download" && r.Method == http.MethodGet:
		path, resolveErr := ResolveDownload(q.Get("url"), h.Client.BaseURL())
		if resolveErr != nil {
			writeErr(w, 400, resolveErr.Error())
			return
		}
		if !h.owns(owner, path, false) {
			writeErr(w, 404, "结果不可访问或已过期")
			return
		}
		content, name, typ, err := h.Client.Download(ctx, q.Get("url"))
		if err != nil {
			writeErr(w, 400, err.Error())
			return
		}
		if typ == "" {
			typ = "application/octet-stream"
		}
		w.Header().Set("Content-Type", typ)
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(200)
		_, _ = w.Write(content)

	default:
		writeErr(w, 404, "unknown snapotter route")
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func writeErr(w http.ResponseWriter, code int, reason string) {
	writeJSON(w, code, map[string]string{"error": reason})
}
