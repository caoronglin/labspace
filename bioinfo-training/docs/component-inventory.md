# 生物信息学实习实训平台 —— 组件清单

> 本文是 `docs/architecture.md` 的配套清单文档，逐个列出后端模块、前端页面/组件、systemd 单元、辅助脚本与外部依赖。
> 所有行数由 `wc -l` 实测（2026-11-02），所有路径均来自仓库与 `/etc/systemd/system/`、`/usr/local/bin/` 的真实读取。
> 文档不包含任何口令、密钥；`/etc/bioinfo-training/platform.env` 中的敏感值仅按变量名引用。

---

## 1. 后端模块清单（`/opt/bioinfo-training/backend/app/`）

| 文件 | 行数 | 职责（一句话） | 对外暴露的路由 / 能力 |
| --- | --- | --- | --- |
| `app/__init__.py` | 0 | 包标记文件，无逻辑。 | 无 |
| `app/config.py` | 110 | `pydantic-settings` 配置中心，全部取值来自 `BIOINFO_*` 环境变量与 `/etc/bioinfo-training/platform.env`；定义数据根、OIDC、终端、容量常量。 | 无（被其它模块 `get_settings()` 引用） |
| `app/db.py` | 65 | SQLAlchemy 2.x 引擎/会话工厂/基础声明与命名约定；`build_engine()` 按 `config.py` 的 pool 参数建连。 | `get_db()` 依赖注入 |
| `app/models.py` | 532 | 31 张表的 ORM 模型（`User`/`Course`/`Lab`/`Dataset`/`Workspace`/`TerminalSession`/`ResourceProfile`/`AuditEvent`…）+ `TimestampMixin` + 角色常量。 | 无（经各路由暴露为 JSON） |
| `app/security.py` | 179 | 会话 token 生成/哈希、双提交 CSRF、常量时间比较、`current_user`/`current_session` 依赖、登出吊销。 | `current_user`、`current_session`、`require_csrf`、`optional_user` |
| `app/oidc.py` | 158 | 门户 OIDC 客户端：发现文档、授权码 + PKCE(S256)、token 交换、JWKS 验签、userinfo 拉取。 | `PortalOidcClient` 类 |
| `app/rbac.py` | 96 | 门户/OIDC 组 → 平台角色映射表 `GROUP_ROLE_MAP`（`:20-33`）、角色等级、`require_roles()`/`is_admin()`/`can_review()`。 | `require_roles`、`require_admin` 语义、`is_admin`、`can_review` |
| `app/audit.py` | 35 | 审计事件只追加写入（`record()`），不提供修改/删除接口。 | 内部调用；数据经 `/api/v1/admin/audit` 可查 |
| `app/workspaces.py` | 189 | 工作区 slug 分配（DB 序列）、目录供给、`.bashrc` 注入 Mamba 环境、路径安全（`safe_join`/`safe_shared_path`）、用量只读统计。 | 供 `routers/workspaces.py`、`routers/terminal.py` 调用 |
| `app/cgroup_helper.py` | 302 | 受限资源助手（root 运行）源码：unix socket 协议、5 个固定 op、`systemd-run` 模板拼装、cwd/sock/env 三重校验。 | unix socket `/run/bioinfo/cgroup.sock`，op = `spawn/stop/status/metrics/list` |
| `app/pty_agent.py` | 123 | PTY 引导进程源码：SCM_RIGHTS 收 fd → `fork` → `setsid` + `TIOCSCTTY` → `dup2` → `execv("/bin/bash", ["bash","-i"])`。 | 无网络接口；被 systemd-run 以 `--sock <path>` 调用 |
| `app/terminal.py` | 343 | 终端会话核心：`CgroupHelper` 客户端、`TerminalManager`（创建/停止/读写/resize/空闲回收）、PTY 打开与环境变量注入、准入判定。 | 内部 API（`manager`、`helper`）；WebSocket 由 `routers/terminal.py` 转发 |
| `app/terminal_app.py` | 98 | 终端网关 FastAPI 入口（独立进程），只挂载终端路由 + WebSocket 路由 + 健康检查；含空闲回收协程。 | `GET /api/v1/terminal/health` |
| `app/main.py` | 323 | 业务 API FastAPI 入口：挂载 11 个路由、CORS、全局异常处理、`/health`、`/meta`、启动钩子（建目录、写资源档位、记录环境版本、清理残留单元）。 | `GET /api/v1/health`、`GET /api/v1/meta`、`/` 静态 SPA 兜底 |

### 1.1 路由模块清单（`app/routers/`）

| 文件 | 行数 | 路由前缀 | 暴露的端点（方法 + 路径） |
| --- | --- | --- | --- |
| `routers/__init__.py` | 0 | — | 无 |
| `routers/auth.py` | 191 | `/api/v1/auth` | `GET /login`、`GET /callback`、`POST /logout`、`GET /me`、`GET /csrf` |
| `routers/dashboard.py` | 195 | `/api/v1/dashboard` | `GET ""`（聚合看板） |
| `routers/users.py` | 138 | `/api/v1/users` | `GET /me`、`PUT /me/profile`、`GET /me/progress`、`GET /me/submissions` |
| `routers/courses.py` | 224 | `/api/v1/courses` | `GET ""`、`GET /categories`、`POST ""`、`GET /{id}`、`POST /{id}/enroll`、`POST /{id}/progress`、`GET /progress/mine` |
| `routers/labs.py` | 181 | `/api/v1` | `GET /labs`、`GET /labs/{id}`、`POST /labs`、`GET /assignments`、`POST /assignments` |
| `routers/datasets.py` | 183 | `/api/v1/datasets` | `GET ""`、`GET /{id}`、`POST ""`、`GET /{id}/download` |
| `routers/submissions.py` | 208 | `/api/v1/submissions` | `GET ""`、`POST ""`、`GET /{id}`、`GET /{id}/files/{file_id}`、`POST /{id}/review` |
| `routers/workspaces.py` | 195 | `/api/v1/workspaces` | `GET /me`、`GET /me/tree`、`GET /me/download`、`POST /me/upload`、`DELETE /me/files`、`GET ""`（管理员全量） |
| `routers/admin.py` | 457 | `/api/v1/admin` | `GET /overview`、`GET /users`、`POST /users/{id}/status`、`POST /users/{id}/roles`、`GET /audit`、`GET /resource-profiles`、`GET /environments`、`GET /terminal-sessions`、`POST /terminal-sessions/{id}/stop`、`GET /notifications`、`POST /notifications/read`、`GET /enrollments` |
| `routers/teaching.py` | 213 | `/api/v1/teaching` | `GET /students`、`GET /courses`、`GET /assignments`、`GET /overview` |
| `routers/terminal.py` | 335 | `/api/v1/terminal` + `/ws/v1/terminal` | `GET /sessions`、`GET /sessions/current`、`POST /sessions`、`GET /sessions/{id}`、`POST /sessions/{id}/stop`、`POST /sessions/{id}/resize`、`GET /capacity`、`WS /ws/v1/terminal/{session_id}` |

后端 `app/` 合计 **5073 行**（含 `routers/` 12 个文件，`wc -l backend/app/*.py backend/app/routers/*.py` 实测）。

---

## 2. 前端清单（`/opt/bioinfo-training/frontend/src/`）

### 2.1 基础设施

| 路径 | 行数 | 职责 | 路由 |
| --- | --- | --- | --- |
| `main.tsx` | 40 | React 根渲染：Ant Design + React Query + AuthProvider + BrowserRouter + AppRoutes 装配。 | — |
| `styles.css` | 266 | 全局设计令牌与动效变量（`--bio-dur-*`、`--bio-ease-*`）、页面级样式、响应式与 `prefers-reduced-motion` 处理。 | — |
| `vite-env.d.ts` | 1 | Vite 类型声明占位。 | — |
| `theme/tokens.tsx` | 144 | Ant Design `ConfigProvider` 主题封装（`designTokens`、中文 locale、暗色模式切换）。 | — |
| `app/AuthContext.tsx` | 88 | 认证上下文：`user/roles/isAdmin/isTeacher/isReviewer/isStudent`、`refresh()`、`logout()`。 | — |
| `app/labels.ts` | 74 | 英文状态码 → 中文文案映射（用户状态、内容状态、提交状态等）。 | — |
| `app/AppLayout.tsx` | 318 | 主框架布局：按角色分组的侧边菜单、顶栏（通知、用户下拉）、内容区 `Outlet`。 | 菜单项路径见 `AppLayout.tsx:61-89` |
| `routes/index.tsx` | 244 | 路由表 + 懒加载 + `RequireAuth` / `RequireRole` 守卫 + 404 兜底。 | 全部页面路由 |
| `services/api.ts` | 623 | 后端 API 客户端：`fetch` 封装、CSRF 双提交、`ApiError`、全部 DTO 类型、`api.*` 方法集合、`terminalSocketUrl()`。 | — |

### 2.2 页面（`pages/`）

| 路径 | 行数 | 职责 | 路由路径 | 可见角色 |
| --- | --- | --- | --- | --- |
| `pages/Login.tsx` | 76 | 登录中转页：未登录时跳转门户 OIDC 授权入口（带 `back` 参数）。 | `/login` | 公开 |
| `pages/Dashboard.tsx` | 493 | 工作台：学习进度、待办作业、工作区与终端状态、最近活动、公告。 | `/dashboard` | 登录用户 |
| `pages/Courses.tsx` | 275 | 课程中心列表：分类筛选、关键词搜索、选课入口。 | `/courses` | 登录用户 |
| `pages/CourseDetail.tsx` | 312 | 课程详情：学习路径、下一课时、完成进度、作业清单与选课。 | `/courses/:courseId` | 登录用户 |
| `pages/Labs.tsx` | 222 | 实践实验列表：分类与课程筛选、实操卡片。 | `/labs` | 登录用户 |
| `pages/LabDetail.tsx` | 282 | 实验详情：步骤、背景、预期产出、验收标准、提交入口。 | `/labs/:labId` | 登录用户 |
| `pages/Datasets.tsx` | 309 | 数据集中心：检索、分组浏览、下载。 | `/datasets` | 登录用户 |
| `pages/Workspace.tsx` | 624 | 我的工作区：文件浏览器 + 终端面板 + 配额用量展示。 | `/workspace` | 登录用户 |
| `pages/Submissions.tsx` | 658 | 提交中心：作业直达、必交文件校验、退回重提、自动批改反馈与批阅。 | `/submissions` | 登录用户 |
| `pages/Records.tsx` | 317 | 学习记录：课程进度、提交历史、成绩汇总。 | `/records` | 登录用户 |
| `pages/Profile.tsx` | 247 | 个人中心：资料编辑、角色展示、进度概览。 | `/profile` | 登录用户 |

### 2.3 教学管理页面（`pages/teaching/`，需 `administrator`/`instructor`/`teaching_assistant`）

| 路径 | 行数 | 职责 | 路由路径 |
| --- | --- | --- | --- |
| `teaching/TeachingOverview.tsx` | 194 | 教学概览：学生数、课程数、待批阅数、提交存储用量。 | `/teaching/overview` |
| `teaching/TeachingCourses.tsx` | 239 | 课程管理：创建草稿、编辑目录、发布门禁与撤回草稿。 | `/teaching/courses`（限 administrator/instructor） |
| `teaching/TeachingAssignments.tsx` | 263 | 作业管理：发布作业、关联课程与实验。 | `/teaching/assignments`（限 administrator/instructor） |
| `teaching/TeachingStudents.tsx` | 130 | 学生管理：检索学生、查看选课与提交统计。 | `/teaching/students` |
| `teaching/TeachingReviews.tsx` | 291 | 作业批阅：待审队列、评分与评语回写。 | `/teaching/reviews` |
| `teaching/TeachingDatasets.tsx` | 269 | 数据集管理：登记/编辑数据集元数据。 | `/teaching/datasets`（限 administrator/instructor） |

### 2.4 管理页面（`pages/admin/`，全部限 `administrator`）

| 路径 | 行数 | 职责 | 路由路径 |
| --- | --- | --- | --- |
| `admin/AdminOverview.tsx` | 233 | 系统概览：CPU/内存/磁盘、用户与终端会话统计。 | `/admin/overview` |
| `admin/AdminUsers.tsx` | 269 | 用户管理：检索、停用/启用、角色授予。 | `/admin/users` |
| `admin/AdminCourses.tsx` | 271 | 课程管理（管理员视角）：课程 CRUD 与发布状态。 | `/admin/courses` |
| `admin/AdminDatasets.tsx` | 242 | 数据集管理（管理员视角）：数据集 CRUD 与可见性。 | `/admin/datasets` |
| `admin/AdminEnvironments.tsx` | 216 | Mamba 环境：环境版本、包清单、校验和与状态。 | `/admin/environments` |
| `admin/AdminTerminals.tsx` | 191 | 终端会话：会话列表、单元名、强制停止。 | `/admin/terminals` |
| `admin/AdminResources.tsx` | 225 | 资源监控：资源档位（CPUQuota/MemoryMax/TasksMax）与实时用量。 | `/admin/resources` |
| `admin/AdminAudit.tsx` | 184 | 审计日志：按 action 过滤的事件流。 | `/admin/audit` |
| `admin/AdminSettings.tsx` | 245 | 系统设置：平台参数与通知查看。 | `/admin/settings` |

### 2.5 组件（`components/`）

| 路径 | 行数 | 职责 |
| --- | --- | --- |
| `components/workspace/TerminalPanel.tsx` | 728 | xterm.js 终端面板：WebSocket 通道、`onData` 输入、resize 同步、会话生命周期与错误码分支处理。 |
| `components/workspace/WorkspaceFileBrowser.tsx` | 248 | 工作区文件浏览器：目录树遍历、上传、删除、下载链接。 |

前端 `src/` 合计 **10050 行**（`wc -l` 实测）。

---

## 3. systemd 单元（`/etc/systemd/system/`）

### 3.1 `bioinfo-api.service`

- `User=bioinfo` / `Group=bioinfo`（`:8-9`）
- `WorkingDirectory=/opt/bioinfo-training/backend`（`:10`）
- `EnvironmentFile=/etc/bioinfo-training/platform.env`（`:11`）、`Environment=PYTHONPATH=...`（`:12`）
- `ExecStart=/opt/bioinfo-training/backend/.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8100 --proxy-headers --forwarded-allow-ips=127.0.0.1 --workers 2 --timeout-keep-alive 30`（`:14`）
- `Restart=always`、`RestartSec=3`、`TimeoutStopSec=20`（`:15-17`）
- 限制：`NoNewPrivileges=yes`、`PrivateTmp=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`ProtectKernelTunables=yes`、`ProtectControlGroups=yes`、`RestrictSUIDSGID=yes`、`ReadWritePaths=/srv/labdata/bioinfo-training /run/bioinfo`、`StateDirectory=bioinfo`（`:20-29`）
- `After=network-online.target postgresql.service bioinfo-cgroup-helper.service`（`:3`）

### 3.2 `bioinfo-terminal.service`

- `User=bioinfo` / `Group=bioinfo`（`:8-9`），`WorkingDirectory` 同上（`:10`）
- `ExecStart=... uvicorn app.terminal_app:app --host 127.0.0.1 --port 8101 --proxy-headers --forwarded-allow-ips=127.0.0.1 --workers 1 --timeout-keep-alive 75`（`:14`）
- **单 worker** 是刻意取舍：内存态 `TerminalManager` 会话表（`app/terminal.py:343`）不能跨进程共享
- `Restart=always`、`RestartSec=3`、`TimeoutStopSec=20`（`:15-17`）
- 限制项与 API 单元一致，含 `ProtectControlGroups=yes`（`:20-27`）

### 3.3 `bioinfo-cgroup-helper.service`

- `User=root` / `Group=root`（`:8-9`），`ExecStart=/usr/local/bin/bioinfo-cgroup-helper`（`:10`）
- 环境变量即全部可调面：`BIOINFO_CGROUP_SOCKET=/run/bioinfo/cgroup.sock`、`BIOINFO_PROFILES_FILE=/etc/bioinfo-training/resource-profiles.json`、`BIOINFO_CGROUP_SLICE=bioinfo.slice`、`BIOINFO_UNIT_PREFIX=bioinfo-term-`、`BIOINFO_PTY_AGENT=/usr/local/bin/bioinfo-pty-agent`、`BIOINFO_SERVICE_USER=bioinfo`、`BIOINFO_USERS_ROOT=/srv/labdata/bioinfo-training/users`、`BIOINFO_RUN_DIR=/run/bioinfo`（`:11-18`）
- `Restart=on-failure`、`RestartSec=3`（`:19-20`）
- `RuntimeDirectory=bioinfo`、`RuntimeDirectoryMode=0770`、`RuntimeDirectoryPreserve=yes`（`:21-23`）
- 限制：`NoNewPrivileges=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`PrivateTmp=yes`、`ReadWritePaths=/run/bioinfo /srv/labdata/bioinfo-training`（`:24-28`）
- `Documentation=file:/opt/bioinfo-training/docs/resource-management.md`（`:3`）

> 注意：`bioinfo.slice` **没有**独立的 drop-in 文件（`ls /etc/systemd/system/bioinfo.slice*` 无结果），它是 systemd 依据 `--slice=` 参数自动创建的 slice，层级见 `docs/resource-management.md`。

---

## 4. 辅助脚本（`/usr/local/bin/`）

### 4.1 `bioinfo-cgroup-helper`（10137 字节，root 执行）

- 与仓库源码 `backend/app/cgroup_helper.py` **内容完全一致**（`diff` 实测无差异），是同一份代码的部署副本。
- **协议**：unix stream socket，一行一个 JSON 对象。请求 `{"op": "spawn|stop|status|metrics|list", ...}`；响应 `{"ok": true, ...}` 或 `{"ok": false, "error": "..."}`。
- **调用方**：`bioinfo-terminal.service` 内的 `CgroupHelper.call()`（`app/terminal.py:58`），走 `AF_UNIX` 连接 `/run/bioinfo/cgroup.sock`。
- **安全边界**：只接受 5 个固定 op（`app/cgroup_helper.py:241` `OPS`）；`sid` 必须匹配 `^[a-z0-9_-]{1,48}$`；`cwd` 必须落在 `BIOINFO_USERS_ROOT` 之下；`sock` 必须位于 `/run/bioinfo` 且名匹配 `^[a-z0-9_.-]{1,64}\.sock$`；环境变量只保留 `ENV_ALLOWLIST`（`:35-49`）中的 12 个键。
- **限额来源**：只能引用 `/etc/bioinfo-training/resource-profiles.json` 中的档位名，不能下发原始 `cpu.max`/`memory.max` 值。

### 4.2 `bioinfo-pty-agent`（4078 字节）

- 与仓库源码 `backend/app/pty_agent.py` **内容完全一致**（`diff` 实测无差异）。
- **协议**：由 root 助手通过 `systemd-run` 拉起，命令行形如 `<python> /usr/local/bin/bioinfo-pty-agent --sock /run/bioinfo/pty-<sid>.sock`（`app/cgroup_helper.py:169`）。进程连上该 unix socket，发送 4 字节 `b"FD"`，随后用 `SCM_RIGHTS` 接收 PTY slave 文件描述符。
- **调用方**：`bioinfo-cgroup-helper.service` → `systemd-run` → 新单元 `bioinfo-term-<sid>.service` 的主进程。
- 收到 fd 后 `fork()`；子进程 `setsid()` + `TIOCSCTTY` 建立控制终端，`dup2` 到 0/1/2，`execv("/bin/bash", ["bash","-i"])`；父进程 `waitpid` 保持单元存活以便 systemd 回收整个 cgroup。

---

## 5. 外部依赖

| 依赖 | 地址 / 路径 | 用途 | 验证方式 |
| --- | --- | --- | --- |
| PostgreSQL 17 | `127.0.0.1:5433`，库 `bioinfo`，用户 `bioinfo` | 业务库（31 张表）。`database_url` 定义在 `app/config.py:27`，口令在 `platform.env` 的 `BIOINFO_DATABASE_URL`。 | `ss -lntp \| grep 5433` → `127.0.0.1:5433 postgres` |
| 门户 OIDC | `http(s)://<host>/oidc`（LabGo Provider，经门户 Nginx 同源反代） | 统一身份源；提供 discovery/JWKS/token/userinfo；组名映射平台角色。 | `curl http://192.0.2.10/oidc/.well-known/openid-configuration` |
| nginx | `127.0.0.1:8102`（`/etc/nginx/sites-enabled/bioinfo.conf`） | 生信平台内部同源入口：托管 SPA、反代 API/终端网关、登录限流；外部经门户 `/apps/bioinfo/`。 | `curl -o /dev/null -w '%{http_code}' http://192.0.2.10/apps/bioinfo/` → `200` |
| 共享 Mamba 环境 | `/srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base`（`app/config.py:63`），`MAMBA_ROOT_PREFIX=/srv/labdata/bioinfo-training/shared/mamba` | 全班共享的生信软件环境（实测含 `STAR`、`R`、`Rscript` 等）；root 属主 `drwxr-xr-x`，平台侧只读。 | `ls /srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base/bin` |
| 共享数据目录 | `/srv/labdata/bioinfo-training/shared/{raw,reference,annotation,databases}` | 共享只读数据区（原始数据、参考基因组、注释、序列库）。 | `ls /srv/labdata/bioinfo-training/shared/` |
| 学生工作区根 | `/srv/labdata/bioinfo-training/users/student_<NNN>` | 每用户目录（`workspace/scripts/results/notebooks/logs`），属主 `bioinfo`。 | `ls -ld /srv/labdata/bioinfo-training/users/student_001` → `drwxr-x--- bioinfo bioinfo` |
| 提交物目录 | `/srv/labdata/bioinfo-training/submissions` | 作业提交物存储，属主 `bioinfo`。 | `ls -ld /srv/labdata/bioinfo-training/submissions` |
| 系统元数据目录 | `/srv/labdata/bioinfo-training/system`（`logs/ backups/ metadata/`） | 平台日志、备份、元数据。 | `ls /srv/labdata/bioinfo-training/system` |
| 运行期目录 | `/run/bioinfo`（`RuntimeDirectory=bioinfo`，mode 0770） | 助手 socket `cgroup.sock` 与 PTY 控制 socket `pty-<sid>.sock`。 | `ls -l /run/bioinfo` |
| micromamba | `/opt/micromamba/bin`（`app/terminal.py:41`，可选，目录存在才注入 PATH） | 提供 `micromamba` 命令，供学生在 shell 内切换/创建环境。 | `ls -d /opt/micromamba/bin` |

---

## 6. 已确认的未实现项（供清单核对）

- **文件系统级工作区配额**：`resource_profiles.workspace_quota_bytes` 与 `workspaces.quota_bytes` 只入库，用量靠只读扫描（`app/workspaces.py:135` `dir_usage`）；**当前未实现** `setquota`/ext4 project quota 强制。详见 `docs/resource-management.md` 第 5 节。
- **GPU 调度**：`resource-profiles.json` 无 `DeviceAllow` 相关档位，**当前未实现**。
- **按内存/CPU 总量拒绝新会话**：`global_total_memory_mb`/`global_total_cpus` 仅在 `/api/v1/terminal/capacity` 上报；`TerminalManager._can_admit()` 预留了 `admission_check` 钩子但路由层未传入，**当前实际生效的准入条件只有"活动会话数 < 10"**（`app/terminal.py:286-291`）。
- **多副本终端网关**：内存态会话表，`--workers 1`，**当前未实现**水平扩展。
