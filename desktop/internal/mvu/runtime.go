package mvu

import (
	"context"
	"sync"
	"time"

	"labspace.local/desktop/internal/portalclient"
)

// BackendPort isolates all network/backend operations behind a narrow interface.
// Neither View nor Update ever imports net/http or talks directly to backend services.
type BackendPort interface {
	ActiveOrigin() string
	ProbeAll(ctx context.Context) []portalclient.ProbeResult
	SetActiveOrigin(raw string) (string, error)
}

// ViewHost isolates native window navigation side effects from Update/Model.
type ViewHost interface {
	LoadURL(target string)
}

// Store owns the MVU runtime loop, synchronizes Model snapshots for Views,
// and executes Cmds against BackendPort and ViewHost.
type Store struct {
	mu      sync.RWMutex
	model   Model
	backend BackendPort
	host    ViewHost
	timeout time.Duration
	onState func(Model)
}

// NewStore creates a decoupled MVU runtime store.
func NewStore(initial Model, backend BackendPort, host ViewHost, timeout time.Duration) *Store {
	if timeout <= 0 {
		timeout = 3 * time.Second
	}
	return &Store{
		model:   initial.Clone(),
		backend: backend,
		host:    host,
		timeout: timeout,
	}
}

// OnChange registers a View invalidation callback invoked whenever Model changes.
func (s *Store) OnChange(fn func(Model)) {
	s.mu.Lock()
	s.onState = fn
	s.mu.Unlock()
}

// State returns an immutable snapshot of the current Model for View rendering.
func (s *Store) State() Model {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.model.Clone()
}

// Dispatch feeds a Msg into the pure Update function and runs any resulting Cmd.
func (s *Store) Dispatch(msg Msg) Model {
	s.mu.Lock()
	next, cmd := Update(s.model, msg)
	s.model = next
	cb := s.onState
	snapshot := next.Clone()
	s.mu.Unlock()

	if cb != nil {
		cb(snapshot)
	}
	s.execCmd(cmd)
	return snapshot
}

func (s *Store) execCmd(cmd Cmd) {
	switch c := cmd.(type) {
	case CmdNone, nil:
		return

	case CmdProbeAll:
		if s.backend == nil {
			return
		}
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), s.timeout)
			defer cancel()
			probes := s.backend.ProbeAll(ctx)
			s.Dispatch(MsgProbeCompleted{
				Probes:       probes,
				ActiveOrigin: s.backend.ActiveOrigin(),
				At:           time.Now(),
			})
		}()

	case CmdSwitchOrigin:
		if s.backend == nil {
			return
		}
		go func() {
			origin, err := s.backend.SetActiveOrigin(c.Origin)
			if err != nil {
				s.Dispatch(MsgSwitchOriginResult{Err: err.Error()})
				return
			}
			s.Dispatch(MsgSwitchOriginResult{Origin: origin})
		}()

	case CmdLoadURL:
		if s.host != nil && c.URL != "" {
			s.host.LoadURL(c.URL)
		}
	}
}
