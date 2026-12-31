# LabSpace（D509 科研一体化工作台 · v2026.12.0）

> **示例地址说明**：为便于公开分享，仓库文档统一使用 RFC 5737 保留网段（`192.0.2.0/24`、`198.51.100.0/24`）与示例账号（`admin01` / `teacher01` / `student01`）。真实内网地址、账号与密钥仅保存在部署机 `deploy/.env`（权限 `0600`，不入库）与 `/opt/labstack/compose/labstack.env`。

**LabSpace** 是面向科研实验室的全栈内网一体化平台，聚合 **AgentScope 2.0.12 智能科研助手**、**原生实验室文件空间（ACL 细粒度隔离）**、**个人工作台**、**自研多维表格**、**生信工具与 107 条生物数据库（32 个实时 API）**、**LaTeX 写作**、**科研绘图**、**SSH/SFTP 网关** 与 **MyGo 零 CGO 桌面客户端**。

## 架构总览

```text
Web 浏览器 / MyGo 桌面端 (desktop/)
        │
        ▼
宿主机 Nginx (:80，同源入口自适应：LAN 192.0.2.10 / Tailscale 198.51.100.71)
   ├── /                     → React 19 + TypeScript 7 + Vite 8 + Ant Design 6 + Ant Design X 2.x
   ├── /api/next/v1/*        → LabGo (go-core/, :8122, 纯 Go 标准库零依赖, ACL/文件/OIDC/检索/工作台)
   ├── /api/*                → FastAPI 后端 (backend/, :8080, 会话/CSRF/多维表格/Agent 适配/管理端)
   ├── /api/agent/*          → AgentScope 2.0.12 (deploy/agentscope/, :8103, MCP/RAG/HITL/长期记忆)
   ├── /api/biotools/*       → 生信独立计算容器 (biotools_service, :8133, Biopython/scikit-bio)
   └── /ssh-api/*            → AsyncSSH 网关 (backend/app/sshgw/, :8118, Nginx auth_request 注入身份)
```

- **前端设计语言**：遵循 Ant Design 6 视觉规范（`@ant-design/cli` 诊断与 lint 0 告警）、科研简约配色（Primary `#2563EB` / Secondary `#0D9488` / 浅色 `#F6F8FB` / 深色 `#0F172A`），集成 `@ant-design/x`（`Bubble`、`Think`、`ThoughtChain`、`Sender`、`Actions`）、`@ant-design/x-markdown`、`@ant-design/plots`。
- **桌面端 GUI**：独立模块 `desktop/` 基于 **MyGo**（`github.com/egoist/mygo`，`CGO_ENABLED=0`），采用「系统 WebView 主窗口 + GPU 自绘原生状态/快捷入口窗口」混合架构，支持 LAN / Tailscale 并发竞速探活与开放重定向防护。
- **运行基座**：生产统一运行于 **rootful Podman 5.4**（`/opt/labstack/compose/labstack.yaml`，`--in-pod=false`），网关默认 `10.89.0.1`，容器只读状态经宿主机定时快照（`/srv/labgo/podman-status.json`）提供，严禁向业务容器挂载容器 socket。

## 核心功能入口

| 模块 | 同源入口 | 实现栈 |
| --- | --- | --- |
| 首页与命令面板 | `/` (`⌘K` / `Ctrl+K`) | React 19 + LabGo 统一语料（1000+ 条目） |
| 个人工作台 | `/workbench` | 一句话捕获 → 分类 → 确认落库 + ELN 实验记录 |
| Agent 个人助手 | `/agent` | AgentScope 2.0.12 + Ant Design X（思考链 `Think` / 思维链 `ThoughtChain` / HITL / 15s SSE 保活） |
| 文件空间 | `/files` | LabGo `/srv/lab` 原生文件树 + 显式 Deny 优先 ACL + 在线预览 |
| 多维表格 | `/lab?tab=tables` | PostgreSQL 自研引擎（`dt_*`），`fields.coerce` 规范化 + 成员角色隔离 |
| 生信工具与数据库 | `/bio-tools` · `/databases` | Biopython 1.88 / scikit-bio 0.7.4 + 107 条资源（32 个实时代理 API） |
| LaTeX / 绘图 / 翻译 | `/latex` · `/plot` · `/translate` | 独立 TeX Live 编排 + 科研图表 + 论文翻译 |
| SSH/SFTP 工作台 | `/ssh` | FastAPI + AsyncSSH + xterm.js（按门户账号隔离 + 主机指纹确认） |
| 文件工坊 / PDF / 绘图 | `/snapotter` · `/pdf` · `/apps/drawio/` | 同源集成，无第二套登录 |
| 生信实训 / JBrowse / Primer3 | `/apps/bioinfo/` · `/jbrowse/` · `/apps/primer/` | 门户自有 OIDC Provider 单点登录 |

## 权限与安全模型（ACL）

- **统一身份源**：门户自有 HS256 JWT 会话（HttpOnly + SameSite=Lax）+ Go OIDC Provider（RS256 + PKCE S256）；未改初始口令（`pwd_reset`）在 Python / Go / Nginx 三端一致拦截。
- **角色与细粒度权限（`/api/me` 下发 `permissions`）**：
  - `lab-superadmin`：系统管理员（备份快照删除 `admin:backups:delete`、运维任务、诊断调试、全局配置）。
  - `lab-admin`：平台管理员（账号、用户组、公告、Agent 配额、只读备份与审计）。
  - `lab-teacher`：教师（课题资料、组会目录、显式共享的 Agent 知识库只读访问；与管理员职责互不穿透）。
  - `lab-student` / `lab-phd` / `lab-master`：常规科研成员。
- **CSRF 与服务令牌边界**：全站写接口统一双提交 `labspace_csrf` + `X-CSRF-Token` + `Origin` 白名单（由 `ops/check-permission-matrix.py` 自动化校验）；Go 核心 `X-Lab-Service-Token` 显式拒绝所有用户数据、文件、个人保险箱、知识库与管理前缀。

## 目录结构

```text
labspace/
├── .github/workflows/   GitHub Actions CI（三端单测/竞态/安全矩阵/antd lint）与 Release 多架构打包
├── frontend/            React 19 + TS 7 + Vite 8 + Ant Design 6 + Ant Design X 2.x
├── backend/             FastAPI 后端 + SSH/SFTP 网关 + 自研多维表格 + AgentScope 适配器
├── go-core/             LabGo 核心（纯 Go 标准库零依赖：会话/OIDC/文件 ACL/语料/数据库代理）
├── desktop/             MyGo 桌面 GUI 客户端（纯 Go 零 CGO，WebView + 原生 GPU UI）
├── deploy/              Podman 编排、AgentScope 2.0.12 配置、Nginx 模板与 systemd 单元
├── ops/                 运维与门禁脚本（check-permission-matrix / check-route-wiring / check-docs-links / labgo-endpoint-sync / podman-status-dump）
├── bioinfo-training/    生信实训平台源码快照
├── e2e/                 Playwright 端到端回归脚本
└── docs/                唯一文档真源
```

## 文档导航（`docs/`）

| 文档 | 说明 |
| --- | --- |
| [USER_GUIDE.md](docs/USER_GUIDE.md) | 面向实验室成员的日常使用指南 |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 拓扑、网络、端口、身份流与防火墙 |
| [AGENTSCOPE.md](docs/AGENTSCOPE.md) | AgentScope 2.0.12 集成、MCP 工具与 SSE 契约 |
| [DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Ant Design 6 设计令牌、主题与科研简约组件规范 |
| [SECURITY.md](docs/SECURITY.md) | 威胁面、鉴权边界、自动化权限矩阵与已知风险 |
| [MODULE_AUDIT.md](docs/MODULE_AUDIT.md) | 全模块审计报告与缺口跟踪 |
| [NATIVE_CORE_AUDIT_20261231.md](docs/NATIVE_CORE_AUDIT_20261231.md) | 自研业务核心、保留的基础设施与兼容服务边界 |
| [V2026_12_PLAN.md](docs/V2026_12_PLAN.md) | v2026.12.0 基座收口与权限收紧实施计划 |
| [CI_CD.md](docs/CI_CD.md) | CI/CD 流水线、打包策略与本地等价校验 |
| [DEPLOY.md](docs/DEPLOY.md) | 从零部署步骤（rootful Podman 5.4） |
| [DATATABLE.md](docs/DATATABLE.md) | 自研多维表格引擎设计与约束 |
| [SERVICE_INTEGRATION.md](docs/SERVICE_INTEGRATION.md) | 第三方科研服务集成方式与限制 |
| [CHANGELOG.md](docs/CHANGELOG.md) | 版本变更记录与验证证据 |
| [ROLLBACK.md](docs/ROLLBACK.md) | 灾难回滚路径 |
| [desktop/README.md](desktop/README.md) | MyGo 桌面 GUI 客户端架构与跨平台构建指南 |

## 快速验证与构建

```bash
# 1. 安全、路由与文档门禁
python3 ops/check-route-wiring.py
python3 ops/check-permission-matrix.py
python3 ops/check-docs-links.py

# 2. Go 核心（零依赖 + 竞态检测 + 基准测试 + 静态编译）
cd go-core
GOPROXY=off go vet ./...
GOPROXY=off go test -race -count=1 ./...
CGO_ENABLED=0 GOPROXY=off go build -trimpath -ldflags="-s -w" -o labgo ./cmd/labgo

# 3. MyGo 桌面客户端核心测试
cd desktop && go test -race -count=1 ./...

# 4. Python 后端全量测试
cd backend && python3 -m pytest -q

# 5. 前端 Ant Design CLI 检查与生产构建
cd frontend
antd doctor
antd lint ./src
pnpm build
```
