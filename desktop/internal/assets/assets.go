package assets

import _ "embed"

// AppIconPNG 为 LabSpace MyGo 桌面客户端内置 256x256 透明圆角品牌图标。
//
//go:embed labspace-icon.png
var AppIconPNG []byte

// AppIconICO 为 Windows 系统托盘与可执行文件多尺寸图标（16/32/48/64px）。
//
//go:embed labspace-icon.ico
var AppIconICO []byte
