package mvu

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"labspace.local/desktop/internal/portalclient"
)

type fakeBackend struct {
	mu     sync.Mutex
	active string
	probes []portalclient.ProbeResult
	err    error
}

func (f *fakeBackend) ActiveOrigin() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.active
}

func (f *fakeBackend) ProbeAll(_ context.Context) []portalclient.ProbeResult {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]portalclient.ProbeResult(nil), f.probes...)
}

func (f *fakeBackend) SetActiveOrigin(raw string) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.err != nil {
		return "", f.err
	}
	f.active = raw
	return raw, nil
}

type fakeHost struct {
	mu   sync.Mutex
	urls []string
}

func (h *fakeHost) LoadURL(u string) {
	h.mu.Lock()
	h.urls = append(h.urls, u)
	h.mu.Unlock()
}

func (h *fakeHost) lastURL() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.urls) == 0 {
		return ""
	}
	return h.urls[len(h.urls)-1]
}

func TestUpdatePureTransitionsAndSecurityGuard(t *testing.T) {
	m0 := NewModel("http://192.0.2.10", portalclient.DefaultEntries())

	// 1. Probe requested -> sets Probing and emits CmdProbeAll without mutating m0
	m1, cmd1 := Update(m0, MsgProbeRequested{})
	if m0.Probing {
		t.Fatal("Update mutated input Model")
	}
	if !m1.Probing {
		t.Fatal("expected Probing=true")
	}
	if _, ok := cmd1.(CmdProbeAll); !ok {
		t.Fatalf("expected CmdProbeAll, got %T", cmd1)
	}

	// Duplicate probe while probing is idempotent
	_, cmdDup := Update(m1, MsgProbeRequested{})
	if _, ok := cmdDup.(CmdNone); !ok {
		t.Fatalf("expected CmdNone for duplicate probe, got %T", cmdDup)
	}

	// 2. Navigate valid internal route
	m2, cmd2 := Update(m1, MsgNavigateRequested{Path: "/bio-tools"})
	loadCmd, ok := cmd2.(CmdLoadURL)
	if !ok || loadCmd.URL != "http://192.0.2.10/bio-tools" {
		t.Fatalf("unexpected nav cmd: %#v", cmd2)
	}
	if m2.CurrentRoute != "/bio-tools" {
		t.Fatalf("expected route /bio-tools, got %q", m2.CurrentRoute)
	}

	// 3. Block open-redirect / javascript: injection
	m3, cmd3 := Update(m2, MsgNavigateRequested{Path: "//evil.example/phish"})
	if _, ok := cmd3.(CmdNone); !ok {
		t.Fatalf("expected CmdNone for open redirect, got %T", cmd3)
	}
	if m3.LastError == "" {
		t.Fatal("expected LastError to be populated for blocked redirect")
	}

	// 4. Reject invalid origin scheme
	m4, cmd4 := Update(m3, MsgSwitchOriginRequested{Origin: "javascript:alert(1)"})
	if _, ok := cmd4.(CmdNone); !ok {
		t.Fatalf("expected CmdNone for invalid scheme, got %T", cmd4)
	}
	if m4.LastError == "" {
		t.Fatal("expected error for invalid origin")
	}
}

func TestStoreAsyncIsolationUnderRace(t *testing.T) {
	backend := &fakeBackend{
		active: "http://192.0.2.10",
		probes: []portalclient.ProbeResult{
			{Endpoint: portalclient.Endpoint{Name: "LAN", URL: "http://192.0.2.10"}, Reachable: true, LatencyMs: 4},
		},
	}
	host := &fakeHost{}
	store := NewStore(NewModel(backend.active, portalclient.DefaultEntries()), backend, host, time.Second)

	done := make(chan struct{}, 2)
	store.OnChange(func(m Model) {
		if !m.Probing && len(m.Probes) == 1 {
			select {
			case done <- struct{}{}:
			default:
			}
		}
	})

	store.Dispatch(MsgProbeRequested{})
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for async probe completion")
	}

	st := store.State()
	if st.Probing || len(st.Probes) != 1 || st.LastError != "" {
		t.Fatalf("unexpected post-probe state: %+v", st)
	}

	// Switch origin -> triggers async BackendPort.SetActiveOrigin + ViewHost.LoadURL
	store.Dispatch(MsgNavigateRequested{Path: "/plot"})
	if got := host.lastURL(); got != "http://192.0.2.10/plot" {
		t.Fatalf("expected /plot load, got %q", got)
	}

	backend.mu.Lock()
	backend.err = errors.New("backend rejected")
	backend.mu.Unlock()
	store.Dispatch(MsgSwitchOriginRequested{Origin: "http://198.51.100.71"})

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if store.State().LastError == "backend rejected" {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("expected backend error propagated to Model, got %+v", store.State())
}
