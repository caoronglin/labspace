# LabSpace Desktop（MyGo 纯 Go 零 CGO 桌面客户端）

基于 [MyGo (`github.com/egoist/mygo`)](https://pkg.go.dev/github.com/egoist/mygo) 构建的 LabSpace 桌面端外壳，完全遵循 `CGO_ENABLED=0` 零 CGO 约束，并与 `go-core/` 模块彻底解耦（保证 `go-core` 零外部依赖）。

## 架构特点

- **混合窗口模式**：
  - **主窗口**：系统原生 WebView（macOS `WKWebView` / Linux `WebKitGTK` / Windows `WebView2`），直接承载 Ant Design 6 门户前端，安装包体积极小、内存占用远低于 Electron；
  - **状态与快捷入口窗口**：基于 `github.com/egoist/mygo/ui` GPU 自绘原生 UI，毫秒级启动，用于实时查看 LAN / Tailscale 延迟并一键切换入口。
- **并发入口竞速**：`internal/portalclient` 启动时并发探测 `LABSPACE_LAN_URL` 与 `LABSPACE_TAILSCALE_URL` 的 `/api/health`，自动切至最快可达入口。
- **安全护栏**：`ValidateOrigin` 与 `SafeJoin` 严格限制仅允许 `http`/`https` 同源路径，拦截 `file://`、`javascript:`、URL 嵌凭据与 `//` 协议相对开放重定向。

## 构建与测试

```bash
# 运行无头单元测试与竞态检查（CI 默认执行）
cd desktop && go test -race ./...

# 拉取 MyGo 依赖并编译纯 Go 零 CGO 桌面可执行文件
cd desktop
go get github.com/egoist/mygo
CGO_ENABLED=0 go build -tags mygo -o dist/labspace-desktop ./cmd/labspace-desktop
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `LABSPACE_LAN_URL` | `http://192.0.2.10` | 实验室局域网门户地址 |
| `LABSPACE_TAILSCALE_URL` | `http://198.51.100.71` | Tailscale 远程接入地址 |
