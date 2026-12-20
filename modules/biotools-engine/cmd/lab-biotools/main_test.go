package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestStandaloneServerRunQueueAndSecurity(t *testing.T) {
	srv := newServer("secret-standalone-token", 2, 16, 60, 2)
	defer srv.queue.Close()

	// 1. Auth required
	rec401 := httptest.NewRecorder()
	srv.ServeHTTP(rec401, httptest.NewRequest(http.MethodGet, "/v1/meta", nil))
	if rec401.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without token, got %d", rec401.Code)
	}

	// 2. Meta + security headers
	reqMeta := httptest.NewRequest(http.MethodGet, "/v1/meta", nil)
	reqMeta.Header.Set("X-API-Token", "secret-standalone-token")
	recMeta := httptest.NewRecorder()
	srv.ServeHTTP(recMeta, reqMeta)
	if recMeta.Code != http.StatusOK || recMeta.Header().Get("X-Frame-Options") != "DENY" {
		t.Fatalf("meta failed: %d headers=%+v", recMeta.Code, recMeta.Header())
	}

	// 3. Submit async job as alice -> poll -> bob gets 403
	reqSub := httptest.NewRequest(http.MethodPost, "/v1/jobs", bytes.NewBufferString(`{"module":"tbtools/fasta-stats","priority":"high","payload":{"fasta":">s1\nATGCGCGC\n"}}`))
	reqSub.Header.Set("X-API-Token", "secret-standalone-token")
	reqSub.Header.Set("X-Actor-ID", "alice")
	recSub := httptest.NewRecorder()
	srv.ServeHTTP(recSub, reqSub)
	if recSub.Code != http.StatusAccepted {
		t.Fatalf("submit failed: %d %s", recSub.Code, recSub.Body.String())
	}
	var resp struct {
		Job struct {
			ID string `json:"id"`
		} `json:"job"`
	}
	_ = json.Unmarshal(recSub.Body.Bytes(), &resp)

	var done bool
	for i := 0; i < 40; i++ {
		reqGet := httptest.NewRequest(http.MethodGet, "/v1/jobs/"+resp.Job.ID, nil)
		reqGet.Header.Set("X-API-Token", "secret-standalone-token")
		reqGet.Header.Set("X-Actor-ID", "alice")
		recGet := httptest.NewRecorder()
		srv.ServeHTTP(recGet, reqGet)
		if recGet.Code == 200 && strings.Contains(recGet.Body.String(), `"status":"completed"`) {
			done = true
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if !done {
		t.Fatalf("standalone job did not finish")
	}

	reqBob := httptest.NewRequest(http.MethodGet, "/v1/jobs/"+resp.Job.ID, nil)
	reqBob.Header.Set("X-API-Token", "secret-standalone-token")
	reqBob.Header.Set("X-Actor-ID", "bob")
	recBob := httptest.NewRecorder()
	srv.ServeHTTP(recBob, reqBob)
	if recBob.Code != http.StatusForbidden {
		t.Fatalf("bob expected 403 anti-IDOR, got %d", recBob.Code)
	}
}
