package httpapi

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"labspace.local/go-core/internal/session"
)

func makeRawJWT(t *testing.T, header map[string]any, payload map[string]any, secret []byte) string {
	t.Helper()
	hb, _ := json.Marshal(header)
	pb, _ := json.Marshal(payload)
	h := base64.RawURLEncoding.EncodeToString(hb)
	p := base64.RawURLEncoding.EncodeToString(pb)
	if secret == nil {
		return h + "." + p + "."
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(h + "." + p))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return h + "." + p + "." + sig
}

func TestExtremeSecurity_JWTForgeryAndCSRF(t *testing.T) {
	secret := []byte("extreme-go-core-secret-0123456789abcdef")
	verifier, err := session.New(secret, session.Options{
		AllowedOrigins: []string{"http://192.0.2.10"},
		AdminRoles:     []string{"lab-admin"},
	})
	if err != nil {
		t.Fatalf("session.New: %v", err)
	}
	srv := &Server{
		Session:      verifier,
		ServiceToken: "svc-secret-token-extreme-9876",
	}

	now := time.Now().Unix()

	// 1. alg: none JWT -> 401
	noneTok := makeRawJWT(t, map[string]any{"alg": "none", "typ": "JWT"}, map[string]any{
		"sub": "lab/root", "roles": []string{"lab-admin"}, "exp": now + 3600,
	}, nil)
	r := httptest.NewRequest(http.MethodGet, "/v1/files/list", nil)
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: noneTok})
	w := httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("alg:none expected 401, got %d", w.Code)
	}

	// 2. Missing exp JWT -> 401
	noExpTok := makeRawJWT(t, map[string]any{"alg": "HS256", "typ": "JWT"}, map[string]any{
		"sub": "lab/u1", "roles": []string{"lab-student"}, "iat": now,
	}, secret)
	r = httptest.NewRequest(http.MethodGet, "/v1/files/list", nil)
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: noExpTok})
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("missing exp expected 401, got %d", w.Code)
	}

	// 3. Valid cookie + forged Bearer dummy -> MUST return 401 (never fall back to cookie)
	validTok := makeRawJWT(t, map[string]any{"alg": "HS256", "typ": "JWT"}, map[string]any{
		"sub": "lab/admin1", "email": "admin1@local", "roles": []string{"lab-admin"}, "iat": now, "exp": now + 3600,
	}, secret)
	r = httptest.NewRequest(http.MethodPost, "/v1/files/mkdir", bytes.NewBufferString(`{"source":"personal","path":"x"}`))
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: validTok})
	r.Header.Set("Authorization", "Bearer dummy-forged-token")
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("forged bearer + cookie expected 401, got %d", w.Code)
	}

	// 4. Valid cookie + evil Origin on POST -> 403
	r = httptest.NewRequest(http.MethodPost, "/v1/files/mkdir", bytes.NewBufferString(`{"source":"personal","path":"x"}`))
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: validTok})
	r.AddCookie(&http.Cookie{Name: "labspace_csrf", Value: "tok123"})
	r.Header.Set("X-CSRF-Token", "tok123")
	r.Header.Set("Origin", "https://evil.example")
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusForbidden {
		t.Fatalf("evil origin expected 403, got %d", w.Code)
	}

	// 5. pwd_reset JWT accessing /v1/services -> 428
	pwdResetTok := makeRawJWT(t, map[string]any{"alg": "HS256", "typ": "JWT"}, map[string]any{
		"sub": "lab/u2", "email": "u2@local", "roles": []string{"lab-student"},
		"pwd_reset": true, "iat": now, "exp": now + 3600,
	}, secret)
	r = httptest.NewRequest(http.MethodGet, "/v1/files/list", nil)
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: pwdResetTok})
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusPreconditionRequired {
		t.Fatalf("pwd_reset expected 428, got %d", w.Code)
	}

	// 6. Forged X-Labgo-Signature -> 401 or 503 (never 200)
	r = httptest.NewRequest(http.MethodGet, "/v1/files/list", nil)
	r.Header.Set("X-Labgo-Signature", "deadbeef")
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code != http.StatusUnauthorized && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("forged hmac expected 401/503, got %d", w.Code)
	}

	// 7. Malformed JSON / oversized body on mutating endpoint must not panic or 500
	bigBody := strings.Repeat("A", 2*1024*1024)
	r = httptest.NewRequest(http.MethodPost, "/v1/files/mkdir", strings.NewReader(bigBody))
	r.AddCookie(&http.Cookie{Name: "labspace_session", Value: validTok})
	r.AddCookie(&http.Cookie{Name: "labspace_csrf", Value: "tok123"})
	r.Header.Set("X-CSRF-Token", "tok123")
	w = httptest.NewRecorder()
	srv.ServeHTTP(w, r)
	if w.Code >= 500 && w.Code != http.StatusServiceUnavailable {
		t.Fatalf("oversized/malformed body caused 5xx: %d", w.Code)
	}
}
