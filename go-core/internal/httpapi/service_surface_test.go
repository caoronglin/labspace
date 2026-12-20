package httpapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
)

// TestServiceTokenReadOnlySurface verifies the V2026.12.0 B4 security contract:
// the shared X-Lab-Service-Token actor must NEVER reach any user-scoped,
// file-scoped, vault, knowledge, imagegen, or admin endpoint.
func TestServiceTokenReadOnlySurface(t *testing.T) {
	srv := &Server{
		ServiceToken: "test-service-token-2026",
	}

	deniedCases := []struct {
		method string
		path   string
		body   string
	}{
		{http.MethodGet, "/v1/files", ""},
		{http.MethodPost, "/v1/files/mkdir", `{"path":"a"}`},
		{http.MethodGet, "/v1/workbench/items", ""},
		{http.MethodPost, "/v1/workbench/capture", `{"text":"x"}`},
		{http.MethodGet, "/v1/plot/jobs", ""},
		{http.MethodGet, "/v1/favorites", ""},
		{http.MethodGet, "/v1/recent", ""},
		{http.MethodPost, "/v1/snapotter/run/pdf-merge", `{}`},
		{http.MethodPost, "/v1/knowledge/ingest", `{"resource_id":"r1","text":"hi"}`},
		{http.MethodGet, "/v1/knowledge/search?q=test", ""},
		{http.MethodPost, "/v1/images/generate", `{"prompt":"cell"}`},
		{http.MethodGet, "/v1/secrets", ""},
		{http.MethodPost, "/v1/secrets", `{"name":"k","value":"v"}`},
		{http.MethodDelete, "/v1/secrets", `{"name":"k"}`},
		{http.MethodGet, "/v1/platform/routes", ""},
		{http.MethodGet, "/v1/admin/catalog", ""},
		{http.MethodPut, "/v1/admin/catalog", `{}`},
	}

	for _, tc := range deniedCases {
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewBufferString(tc.body))
		req.Header.Set("X-Lab-Service-Token", "test-service-token-2026")
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("%s %s with service token: got %d (%s), want 403", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}

	// Wrong service token must return 401
	req := httptest.NewRequest(http.MethodGet, "/v1/portal/search/categories", nil)
	req.Header.Set("X-Lab-Service-Token", "wrong-token")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("wrong service token: got %d, want 401", rec.Code)
	}

	// Valid service token on public read-only endpoint returns 200
	reqOK := httptest.NewRequest(http.MethodGet, "/v1/portal/search/categories", nil)
	reqOK.Header.Set("X-Lab-Service-Token", "test-service-token-2026")
	recOK := httptest.NewRecorder()
	srv.ServeHTTP(recOK, reqOK)
	if recOK.Code != http.StatusOK {
		t.Errorf("valid service token on public categories: got %d, want 200", recOK.Code)
	}
}

// TestExtremeConcurrentServeHTTP exercises high-concurrency routing and
// authentication under -race to catch any shared-state contention or panics.
func TestExtremeConcurrentServeHTTP(t *testing.T) {
	srv := &Server{
		ServiceToken: "stress-token-2026",
	}

	const workers = 64
	const iters = 200
	var wg sync.WaitGroup
	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for i := 0; i < iters; i++ {
				var req *http.Request
				switch (id + i) % 4 {
				case 0:
					req = httptest.NewRequest(http.MethodGet, "/healthz", nil)
				case 1:
					req = httptest.NewRequest(http.MethodGet, "/v1/portal/search/categories", nil)
					req.Header.Set("X-Lab-Service-Token", "stress-token-2026")
				case 2:
					req = httptest.NewRequest(http.MethodGet, "/v1/secrets", nil)
					req.Header.Set("X-Lab-Service-Token", "stress-token-2026")
				default:
					req = httptest.NewRequest(http.MethodGet, "/v1/files", nil)
				}
				rec := httptest.NewRecorder()
				srv.ServeHTTP(rec, req)
				if rec.Code >= 500 {
					t.Errorf("unexpected 5xx %d on %s", rec.Code, req.URL.Path)
				}
			}
		}(w)
	}
	wg.Wait()
}
