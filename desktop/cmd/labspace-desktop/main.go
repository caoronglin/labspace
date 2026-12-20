//go:build mygo

// Command labspace-desktop launches the pure-Go (CGO_ENABLED=0) MyGo desktop
// GUI shell for LabSpace (D509 工作台) using a strict MVU (Model-View-Update)
// architecture with front-end/back-end isolation.
//
// Build (requires github.com/egoist/mygo fetched via `go get github.com/egoist/mygo`):
//
//	CGO_ENABLED=0 go build -tags mygo -o labspace-desktop ./cmd/labspace-desktop
package main

import (
	"fmt"
	"log"
	"os"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"
	"labspace.local/desktop/internal/mvu"
	"labspace.local/desktop/internal/portalclient"
)

// webviewHost implements mvu.ViewHost, isolating native window navigation from Update.
type webviewHost struct {
	win *mygo.Window
}

func (h *webviewHost) LoadURL(target string) {
	if h.win == nil {
		return
	}
	h.win.LoadURL(target)
	h.win.Focus()
}

// DesktopBridge is a thin IPC adapter bound to the WebView via mygo.Bind.
// All mutations go through mvu.Store.Dispatch; reads read immutable mvu.Model snapshots.
type DesktopBridge struct {
	store  *mvu.Store
	openUI func()
}

func (b *DesktopBridge) GetActiveOrigin() string {
	return b.store.State().ActiveOrigin
}

func (b *DesktopBridge) GetQuickEntries() []portalclient.Entry {
	return b.store.State().Entries
}

func (b *DesktopBridge) ProbeHealth() []portalclient.ProbeResult {
	b.store.Dispatch(mvu.MsgProbeRequested{})
	return b.store.State().Probes
}

func (b *DesktopBridge) SwitchOrigin(raw string) (string, error) {
	st := b.store.Dispatch(mvu.MsgSwitchOriginRequested{Origin: raw})
	if st.LastError != "" {
		return "", fmt.Errorf("%s", st.LastError)
	}
	return st.ActiveOrigin, nil
}

func (b *DesktopBridge) OpenNativeStatus() {
	if b.openUI != nil {
		b.openUI()
	}
}

// statusView is a pure View function: it reads an immutable mvu.Model snapshot
// and emits Msg values via store.Dispatch. Zero network I/O or mutexes in View.
func statusView(store *mvu.Store) func(c *ui.Context) {
	return func(c *ui.Context) {
		model := store.State()

		ui.Column(c).Fill().Padding(20).Gap(14).Children(func() {
			ui.Text(c, "LabSpace · D509 科研工作台").FontSize(20).Bold()
			ui.Text(c, fmt.Sprintf("当前入口：%s · %s", model.ActiveOrigin, model.StatusNotice)).FontSize(13)

			if model.LastError != "" {
				ui.Text(c, fmt.Sprintf("提示：%s", model.LastError)).FontSize(12)
			}

			ui.Row(c).Gap(8).Children(func() {
				label := "刷新连通性"
				if model.Probing {
					label = "探测中…"
				}
				if ui.PrimaryButton(c, label).Clicked() {
					store.Dispatch(mvu.MsgProbeRequested{})
				}
				if ui.Button(c, "打开主工作台").Clicked() {
					store.Dispatch(mvu.MsgNavigateRequested{Path: "/"})
				}
				if ui.Button(c, "Agent 助手").Clicked() {
					store.Dispatch(mvu.MsgNavigateRequested{Path: "/agent"})
				}
				if ui.Button(c, "生信工具").Clicked() {
					store.Dispatch(mvu.MsgNavigateRequested{Path: "/bio-tools"})
				}
			})

			for _, p := range model.Probes {
				state := "不可达"
				if p.Reachable {
					state = fmt.Sprintf("正常 (%d ms)", p.LatencyMs)
				}
				ui.Text(c, fmt.Sprintf("• %s  %s  —  %s", p.Endpoint.Name, p.Endpoint.URL, state)).FontSize(13)
			}
		})
	}
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	lanURL := envOr("LABSPACE_LAN_URL", "http://192.0.2.10")
	tsURL := envOr("LABSPACE_TAILSCALE_URL", "http://198.51.100.71")

	cli, err := portalclient.NewClient([]portalclient.Endpoint{
		{Name: "实验室 LAN", URL: lanURL},
		{Name: "Tailscale 远程", URL: tsURL},
	}, 2500*time.Millisecond)
	if err != nil {
		log.Fatalf("init portalclient: %v", err)
	}

	host := &webviewHost{}
	store := mvu.NewStore(
		mvu.NewModel(cli.ActiveOrigin(), portalclient.DefaultEntries()),
		cli,
		host,
		3*time.Second,
	)
	store.Dispatch(mvu.MsgProbeRequested{})

	openStatus := func() {
		mygo.NewWindow(mygo.WindowOptions{
			Title:   "LabSpace · 网络状态与快捷入口",
			Width:   540,
			Height:  360,
			Content: ui.View(statusView(store)),
		})
	}

	mygo.Bind(&DesktopBridge{
		store:  store,
		openUI: openStatus,
	})

	mygo.App.WhenReady(func() {
		host.win = mygo.NewWindow(mygo.WindowOptions{
			Title:  "LabSpace · D509 科研工作台",
			Width:  1360,
			Height: 860,
			URL:    store.State().ActiveOrigin + "/",
		})
	})

	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
