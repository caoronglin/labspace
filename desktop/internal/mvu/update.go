package mvu

import (
	"fmt"

	"labspace.local/desktop/internal/portalclient"
)

// Update is a pure, deterministic transition function: (Model, Msg) -> (Model, Cmd).
// It performs zero I/O, allocates no goroutines, and never mutates the input Model.
func Update(prev Model, msg Msg) (Model, Cmd) {
	next := prev.Clone()

	switch m := msg.(type) {
	case MsgProbeRequested:
		if next.Probing {
			return next, CmdNone{}
		}
		next.Probing = true
		next.LastError = ""
		next.StatusNotice = "正在探测实验室入口连通性…"
		return next, CmdProbeAll{}

	case MsgProbeCompleted:
		next.Probing = false
		next.Probes = append([]portalclient.ProbeResult(nil), m.Probes...)
		next.LastProbeAt = m.At
		if m.ActiveOrigin != "" {
			next.ActiveOrigin = m.ActiveOrigin
		}
		reachable := 0
		for _, p := range m.Probes {
			if p.Reachable {
				reachable++
			}
		}
		if reachable == 0 && len(m.Probes) > 0 {
			next.LastError = "所有候选入口均不可达，请检查内网或 Tailscale 连接"
			next.StatusNotice = "离线"
		} else {
			next.LastError = ""
			next.StatusNotice = fmt.Sprintf("连通正常（%d/%d 可达）", reachable, len(m.Probes))
		}
		return next, CmdNone{}

	case MsgSwitchOriginRequested:
		cleaned, err := portalclient.ValidateOrigin(m.Origin)
		if err != nil {
			next.LastError = fmt.Sprintf("无效入口地址：%v", err)
			return next, CmdNone{}
		}
		next.LastError = ""
		next.StatusNotice = "正在切换入口…"
		return next, CmdSwitchOrigin{Origin: cleaned}

	case MsgSwitchOriginResult:
		if m.Err != "" {
			next.LastError = m.Err
			next.StatusNotice = "入口切换失败"
			return next, CmdNone{}
		}
		next.ActiveOrigin = m.Origin
		next.LastError = ""
		next.StatusNotice = fmt.Sprintf("已切换至 %s", m.Origin)
		target, err := portalclient.SafeJoin(next.ActiveOrigin, next.CurrentRoute)
		if err != nil {
			return next, CmdNone{}
		}
		return next, CmdLoadURL{URL: target}

	case MsgNavigateRequested:
		target, err := portalclient.SafeJoin(next.ActiveOrigin, m.Path)
		if err != nil {
			next.LastError = fmt.Sprintf("已拦截非法跳转路径：%v", err)
			return next, CmdNone{}
		}
		next.CurrentRoute = m.Path
		next.LastError = ""
		next.StatusNotice = fmt.Sprintf("导航至 %s", m.Path)
		return next, CmdLoadURL{URL: target}

	case MsgDismissError:
		next.LastError = ""
		return next, CmdNone{}

	default:
		return next, CmdNone{}
	}
}
