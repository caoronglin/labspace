package portalclient

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestValidateOriginAndSafeJoin(t *testing.T) {
	valid := []struct {
		in   string
		want string
	}{
		{"http://192.0.2.10/", "http://192.0.2.10"},
		{"https://lab.example.local:8443/extra", "https://lab.example.local:8443"},
	}
	for _, tc := range valid {
		got, err := ValidateOrigin(tc.in)
		if err != nil || got != tc.want {
			t.Fatalf("ValidateOrigin(%q) = (%q, %v), want (%q, nil)", tc.in, got, err, tc.want)
		}
	}

	invalid := []string{
		"",
		"javascript:alert(1)",
		"file:///etc/passwd",
		"http://user:pass@192.0.2.10",
		"ftp://192.0.2.10",
	}
	for _, raw := range invalid {
		if _, err := ValidateOrigin(raw); err == nil {
			t.Fatalf("ValidateOrigin(%q) unexpectedly succeeded", raw)
		}
	}

	if got, err := SafeJoin("http://192.0.2.10/", "/agent"); err != nil || got != "http://192.0.2.10/agent" {
		t.Fatalf("SafeJoin valid failed: got=%q err=%v", got, err)
	}
	if _, err := SafeJoin("http://192.0.2.10", "//evil.example/phish"); err == nil {
		t.Fatalf("SafeJoin should reject protocol-relative open redirect")
	}
}

func TestProbeAllSelectsFastestReachable(t *testing.T) {
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(60 * time.Millisecond)
		w.WriteHeader(http.StatusOK)
	}))
	defer slow.Close()

	fast := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer fast.Close()

	down := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer down.Close()

	cli, err := NewClient([]Endpoint{
		{Name: "slow-lan", URL: slow.URL},
		{Name: "down-node", URL: down.URL},
		{Name: "fast-ts", URL: fast.URL},
	}, 2*time.Second)
	if err != nil {
		t.Fatalf("NewClient failed: %v", err)
	}

	results := cli.ProbeAll(context.Background())
	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %d", len(results))
	}
	if got := cli.ActiveOrigin(); got != fast.URL {
		t.Fatalf("expected fastest reachable origin %q, got %q", fast.URL, got)
	}
}

func TestConcurrentActiveOriginRace(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	defer srv.Close()

	cli, err := NewClient([]Endpoint{{Name: "local", URL: srv.URL}}, time.Second)
	if err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = cli.ProbeAll(context.Background())
			_ = cli.ActiveOrigin()
			_, _ = cli.SetActiveOrigin(srv.URL)
		}()
	}
	wg.Wait()
}
