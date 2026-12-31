#  vendored 快照说明

本目录是 `/opt/labstack/services/bioinfo-training` 的**逐字源码快照**（排除 `.venv`、`node_modules`、`dist`、缓存与截图），
于 2026-12-06 整合进本仓库以便统一版本管理，2026-12-23 已与运行目录全量同步。运行目录仍是 systemd 单元指向的路径，
两边修改必须同步，否则会产生漂移。

## 快照排除项

除 `.venv`、`node_modules`、`dist`、缓存与截图外，`frontend/public/legacy-courses/`（约 34 MB 原版课程 PDF）
作为大体积静态资源不进入快照，由运行目录与 Nginx 直接提供；其余源码、种子、文档与测试均逐字保留。

## 静态分析债务

pi-lens / ruff / pyright 会拿 labspace 的默认配置分析这棵子树，报出约 120 项既有问题，主要分三类：

1. **依赖缺失误报**：快照刻意不含依赖目录，`Cannot find module 'react'/'fastapi'/'sqlalchemy'` 属预期，
   不是代码缺陷；请在该服务自身的 `.venv` / `node_modules` 环境下检查。
2. **上游风格债务**：`datetime.UTC` 别名、未用导入、f-string 无占位符、`UP037` 等，均为上游既有写法。
3. **有意的权限例外**：`cgroup_helper.py` 对 `/run/bioinfo` 用 `0o770`、对 socket 用 `0o660`，
   因为终端网关（bioinfo 组）必须能在该目录创建 PTY 控制套接字；已加 `SAFETY` 注释说明，
   不要用通用 `0o644` 建议覆盖。

本轮只修正了 `cgroup_helper.py` 的两处行为中性问题（`try/except pass` → `contextlib.suppress`、
权限例外的安全注释），并已同步回运行目录。其余问题属上游维护范围，不在"整合代码"任务内批量改动。
