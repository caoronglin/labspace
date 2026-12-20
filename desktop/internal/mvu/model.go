// Package mvu implements a strict Model-View-Update (MVU) state machine with
// front-end/back-end isolation for the LabSpace MyGo desktop shell.
//
// Layering rules:
//   - Model: immutable value snapshot rendered by View.
//   - Msg:   discriminated events emitted by View interactions or async Cmds.
//   - Update: pure function (Model, Msg) -> (Model, Cmd) with zero I/O.
//   - Cmd:   declarative side-effect intents executed only by Runtime against
//            isolated BackendPort / ViewHost interfaces.
package mvu

import (
	"time"

	"labspace.local/desktop/internal/portalclient"
)

// Model is the single immutable source of truth for the desktop UI.
type Model struct {
	ActiveOrigin string
	CurrentRoute string
	Entries      []portalclient.Entry
	Probes       []portalclient.ProbeResult
	Probing      bool
	StatusNotice string
	LastError    string
	LastProbeAt  time.Time
}

// NewModel constructs the initial immutable Model snapshot.
func NewModel(activeOrigin string, entries []portalclient.Entry) Model {
	copiedEntries := append([]portalclient.Entry(nil), entries...)
	return Model{
		ActiveOrigin: activeOrigin,
		CurrentRoute: "/",
		Entries:      copiedEntries,
		Probes:       nil,
		Probing:      false,
		StatusNotice: "就绪",
	}
}

// Clone returns a deep copy of slice fields so View readers never alias mutable state.
func (m Model) Clone() Model {
	out := m
	if m.Entries != nil {
		out.Entries = append([]portalclient.Entry(nil), m.Entries...)
	}
	if m.Probes != nil {
		out.Probes = append([]portalclient.ProbeResult(nil), m.Probes...)
	}
	return out
}

// Msg is a sealed sum type of all events that can transition the Model.
type Msg interface {
	isMsg()
}

type MsgProbeRequested struct{}
type MsgProbeCompleted struct {
	Probes       []portalclient.ProbeResult
	ActiveOrigin string
	At           time.Time
}
type MsgSwitchOriginRequested struct{ Origin string }
type MsgSwitchOriginResult struct {
	Origin string
	Err    string
}
type MsgNavigateRequested struct{ Path string }
type MsgDismissError struct{}

func (MsgProbeRequested) isMsg()        {}
func (MsgProbeCompleted) isMsg()        {}
func (MsgSwitchOriginRequested) isMsg() {}
func (MsgSwitchOriginResult) isMsg()    {}
func (MsgNavigateRequested) isMsg()     {}
func (MsgDismissError) isMsg()          {}

// Cmd is a sealed sum type describing side effects to be executed outside Update.
type Cmd interface {
	isCmd()
}

type CmdNone struct{}
type CmdProbeAll struct{}
type CmdSwitchOrigin struct{ Origin string }
type CmdLoadURL struct{ URL string }

func (CmdNone) isCmd()         {}
func (CmdProbeAll) isCmd()     {}
func (CmdSwitchOrigin) isCmd() {}
func (CmdLoadURL) isCmd()      {}
