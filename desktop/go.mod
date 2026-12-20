module labspace.local/desktop

go 1.23

// MyGo（github.com/egoist/mygo）纯 Go 零 CGO 桌面 GUI 框架：
// - 主窗口通过系统 WebView（WKWebView / WebKitGTK / WebView2）承载 LabSpace 前端，
//   并经 mygo.Bind 暴露 Go ↔ TypeScript 类型化 IPC；
// - 原生状态/入口切换窗口使用 github.com/egoist/mygo/ui GPU 自绘界面，毫秒级启动。
// 注：独立于 go-core 模块，确保 go-core 继续保持零外部依赖（GOPROXY=off）。
