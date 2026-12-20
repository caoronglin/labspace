# LabSpace 架构设计：严格 MVU（Model-View-Update）+ 前后端隔离

本文档定义 LabSpace（D509 科研工作台）在 **MyGo 桌面端**、**Ant Design 6 前端** 与 **Go/Python 后端服务** 之间强制执行的 **MVU 分层架构** 与 **前后端隔离边界**。

---

## 1. 核心原则

### 1.1 严格 MVU（Model-View-Update）单向数据流

```
┌─────────────────────────────────────────────────────────────────────────┐
│                             View（纯渲染层）                             │
│   仅读取不可变 Model 快照渲染 UI；用户交互仅派发强类型 Msg，严禁直接 I/O  │
└───────────────────▲──────────────────────────────────┬──────────────────┘
                    │ 不可变 Model 快照                 │ Dispatch(Msg)
┌───────────────────┴──────────────────────────────────▼──────────────────┐
│                          Update（纯函数状态机）                          │
│     (prevModel, msg) ──► (nextModel, Cmd)                               │
│     零网络请求 · 零存储读写 · 零并发锁 · 零 DOM 操作 · 100% 确定性可单测  │
└──────────────────────────────────────────────────────┬──────────────────┘
                                                       │ Cmd（声明式副作用）
┌──────────────────────────────────────────────────────▼──────────────────┐
│                     Runtime / Effect Interpreter                        │
│        解释 Cmd，仅通过隔离端口（Port / Gateway）访问外部世界             │
└──────────────────────────────────────────────────────┬──────────────────┘
                                                       │ 契约 API / IPC
═══════════════════════════ 前后端硬隔离边界 ═══════════════════════════════
┌──────────────────────────────────────────────────────▼──────────────────┐
│                Backend Services（go-core + FastAPI + Agent）             │
│        独立进程 / 容器运行，通过 REST + SSE + CSRF + ACL 提供能力         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 1.2 前后端硬隔离规则

| 边界 | 允许的交互方式 | 严格禁止的行为 |
| :--- | :--- | :--- |
| **View ↔ Backend** | 仅通过 `Dispatch(Msg)` → `Update` → `Cmd` → `Gateway/Port` 间接通信 | View 组件内直接调用 `fetch()`、读取 `document.cookie`、读写 `sessionStorage` 或直接访问 `net/http` |
| **Update ↔ 副作用** | 仅返回声明式 `Cmd` 数据对象（如 `CmdProbeAll`、`INVOKE_API`） | 在 `Update` 内启动 goroutine、执行 HTTP 请求、调用 `navigate()` 或修改全局状态 |
| **Desktop (`desktop/`) ↔ Core (`go-core/`)** | 独立 Go module，通过 `mvu.BackendPort` 接口调用 `portalclient` HTTP 探测 | 共享内存状态、引入 CGO 或破坏 `go-core` 零外部依赖约束 |
| **Frontend (`frontend/`) ↔ Backend (`backend/` / `go-core/`)** | 统一经 `services/*Gateway.ts` 反腐层（Anti-Corruption Layer）走 `/api/*` + 双提交 CSRF | 前端硬编码宿主机 IP、绕过网关直连数据库或容器内网端口 |

---

## 2. 分层落地清单

### 2.1 MyGo 纯 Go 零 CGO 桌面端（`desktop/`）

| 文件 | 所属层级 | 职责与隔离约束 |
| :--- | :--- | :--- |
| `desktop/internal/mvu/model.go` | **Model / Msg / Cmd** | 定义不可变 `Model`（`Clone()` 防切片别名）、封闭联合 `Msg` 与声明式 `Cmd` |
| `desktop/internal/mvu/update.go` | **Update（纯函数）** | `Update(prev Model, msg Msg) (Model, Cmd)`，内置 `ValidateOrigin` 与 `SafeJoin` 安全拦截（防开放重定向 / `javascript:` 注入） |
| `desktop/internal/mvu/runtime.go` | **Runtime + 端口隔离** | 定义 `BackendPort` 与 `ViewHost` 接口；`Store` 负责线程安全调度与异步 `Cmd` 执行 |
| `desktop/internal/mvu/mvu_test.go` | **无头测试** | 覆盖纯 `Update` 状态转移、不可变性校验、安全拦截及 `-race` 异步隔离测试 |
| `desktop/cmd/labspace-desktop/main.go` | **View + IPC 适配器** | `statusView` 与 `DesktopBridge` 仅调用 `store.State()` 与 `store.Dispatch(...)`，零互斥锁、零直接网络 I/O |

### 2.2 Ant Design 6 Web 前端（`frontend/src/`）

| 文件 | 所属层级 | 职责与隔离约束 |
| :--- | :--- | :--- |
| `frontend/src/mvu/runtime.ts` | **通用 MVU 运行时** | 提供强类型 `useMvu<Model, Msg, Cmd>(init, update, runCmd)` Hook |
| `frontend/src/mvu/biotoolsMvu.ts` | **BioTools Update 状态机** | 管理工具切换、表单字段、文件选择、提交状态、结果与跨模块 `HANDOFF_PLOT` 意图 |
| `frontend/src/mvu/plotStudioMvu.ts` | **PlotStudio Update 状态机** | 将原 17 个散落 `useState` 收敛为不可变模型，管理预设、联动回填、日志拉取 `FETCH_LOG` 与任务态 |
| `frontend/src/services/plotGateway.ts` | **PlotStudio 隔离网关** | 统一封装绘图 API、日志读取与生信联动消费 |
| `frontend/src/services/biotoolsGateway.ts` | **前后端隔离网关** | 收敛 `/api/biotools/*` 的 JSON/Multipart/PNG-Blob 请求、CSRF 读取与 `PlotHandoffPayload` 跨页传递 |
| `frontend/src/pages/BioTools.tsx` & `PlotStudio.tsx` | **纯 View 层** | 仅消费不可变状态并派发 `Msg`；`PlotStudio` 仅经 `consumePlotHandoff()` 消费联动数据 |

### 2.3 后端服务边界（`go-core/` + `backend/`）

- **网关与权威注册表（`go-core/`）**：纯 Go 标准库（`GOPROXY=off`），负责服务目录、健康探测、OIDC、文件空间 ACL、科研绘图（`PlotStudio`）与 AI 生图（`ImageGen`）。
- **科研业务与生信计算（`backend/`）**：FastAPI 服务，所有写操作统一强制 `Depends(require_user)` + `Depends(require_csrf)`，通过 `ops/check-permission-matrix.py` 自动化守卫。

---

## 3. 验证与准入命令

```bash
# 1. 桌面端 MVU + 隔离层无头竞态测试
cd desktop && go test -race -v ./...

# 2. 前端 Ant Design CLI 审计 + TypeScript / Vite 构建
cd frontend && npx --no-install antd lint ./src && pnpm --config.verify-deps-before-run=false build

# 3. 后端全量测试 + 权限矩阵 / 路由守卫
cd backend && pytest -q -W ignore
python3 ops/check-mvu-isolation.py && python3 ops/check-route-wiring.py && python3 ops/check-permission-matrix.py
```
