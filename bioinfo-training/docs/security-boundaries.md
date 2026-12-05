# 生物信息学实习实训平台 —— 安全边界与威胁模型

本文描述平台各组件之间的信任边界、威胁模型、四角色权限矩阵，以及会话鉴权、路径与命令安全的具体实现。所有结论均来自对仓库源码与部署单元的逐行核对，并标注 `文件路径:行号`。本文不包含任何口令、密钥或令牌值。

---

## 1. 信任边界总览

```
 浏览器（不可信）
      │ HTTP
      ▼
 ┌────────────────────────────────────────────────────────────┐
 │ 边界 1  门户 Nginx :80 /apps/bioinfo/ → 回环 :8102       │
 │   deploy/nginx/bioinfo.conf:15-16,22-30,63-75              │
 └──────┬──────────────────────────────────┬──────────────────┘
        │ 边界 2                            │ 边界 2'
 ┌──────▼──────────────────────┐  ┌────────▼───────────────────┐
 │ bioinfo-api.service :8100   │  │ bioinfo-terminal.service   │
 │ User=bioinfo workers=2      │  │ :8101 User=bioinfo        │
 │ NoNewPrivileges/            │  │ NoNewPrivileges/          │
 │ ProtectSystem=strict        │  │ ProtectSystem=strict       │
 └──────┬──────────────────────┘  └────────┬───────────────────┘
        │ 边界 4（仅回环）                   │ 边界 3（Unix socket 0660）
 ┌──────▼───────────────┐      ┌────────────▼─────────────────┐
 │ PostgreSQL :5433      │      │ bioinfo-cgroup-helper.service │
 │ backend/app/config.py:27     │ User=root，唯一接触 systemd  │
 └──────────────────────┘      │ 资源档位 root 拥有、只按名引用  │
                                └──────────────────────────────┘
 边界 5：共享文件系统 /srv/labdata/bioinfo-training（全部属主 bioinfo）
 边界 6：systemd-run 委托单元 bioinfo-term-*（User=bioinfo）
```

**边界要点**

- 生信平台只经门户同源 `/apps/bioinfo/` 暴露；内部 nginx 8102、后端 8100/8101 只监听回环（`/etc/systemd/system/bioinfo-api.service`、`/etc/systemd/system/bioinfo-terminal.service`）；PostgreSQL 只监听 `127.0.0.1:5433`（`backend/app/config.py:27`）。
- 后端与终端网关都是普通用户 `bioinfo`，且 `NoNewPrivileges=yes`、`ProtectSystem=strict`、`ProtectHome=yes`、`ProtectControlGroups=yes`（同上 systemd 单元）。
- **唯一以 root 运行的组件是 cgroup helper**（`/etc/systemd/system/bioinfo-cgroup-helper.service`），它是平台接触 systemd 的唯一入口，且只暴露 5 个固定操作（见 §7.3）。
- 共享文件系统上，API 服务、终端网关、终端 shell **全部以同一个 Unix UID `bioinfo` 运行**（`backend/app/config.py:60`、`backend/app/terminal.py:184-186`）。

---

## 2. 核心声明：同一 Unix UID 下目录隔离不等于安全隔离

> **同一 Unix UID（`bioinfo`）下目录隔离不等于安全隔离。**

这条必须写在最前面，因为它决定了整个平台威胁模型的形状：

- 所有用户终端进程、API 进程、终端网关进程都以 `bioinfo` 一个身份运行（`backend/app/terminal.py:183-186` 设置 `HOME`/`USER`/`LOGNAME`；systemd 单元 `User=bioinfo`）。内核层面它们是**同一个主体**，彼此之间没有 uid 隔离。
- 工作区目录 `users/student_001`、`student_002` 的区分只是**目录约定**：`safe_join()` 拒绝绝对路径与 `..`，只是应用层的路径拼写检查（`backend/app/workspaces.py:115-127`）；`.bashrc` 里写明的也只是「不提供任何额外的访问控制」（`backend/app/workspaces.py:84-113`）。
- 后果：在终端里执行 `ls /srv/labdata/bioinfo-training/users/` 可以看到**所有**用户的工作区目录；同一台机器上的任意用户进程都能读写他人的 `student_NNN` 目录，因为文件属主都是 `bioinfo`。目录名是内部稳定 ID（`student_001`）而非权限凭据。
- 因此，所有真实的授权判定**必须**在应用层完成：谁能看到谁的提交、谁的终端、谁的文件。代码里的做法是每个接口自己校验归属（如 `backend/app/routers/submissions.py:144-177`、`backend/app/routers/terminal.py:70-83`）。
- 若需要真正的强隔离，方案是把每个用户放进独立的 systemd 单元 + 独立 UID 或容器；本平台**当前未实现**该能力（另见 `docs/architecture.md` §6.5）。

## 3. 威胁模型

按 STRIDE 风格对七个组件归类。

| 组件 | 信任级别 | 主要威胁 | 当前缓解措施 | 残留风险 |
| --- | --- | --- | --- | --- |
| 浏览器 | 不可信 | 会话劫持、XSS、CSRF | Cookie `HttpOnly` + `SameSite=Lax`（`backend/app/security.py:64-85`）；CSRF 双提交（`:146-150`）；CORS `allow_origins=[]`（`backend/app/main.py:76-82`） | `cookie_secure=False`（`backend/app/config.py:52`），HTTP 明文下 Cookie 可被嗅探 |
| 反向代理 nginx | 半可信（平台自有） | 限流绕过、头部伪造 | `server_tokens off`；`limit_req_zone` 对登录 30r/m、API 20r/s（`deploy/nginx/bioinfo.conf:15-16,63-75`）；`--forwarded-allow-ips=127.0.0.1` 限定可信代理 | 无 TLS（明文 HTTP 部署） |
| 后端 API（8100） | 受信 | 越权、路径穿越、CSRF、审计缺失 | RBAC 依赖（`backend/app/rbac.py:74-89`）；`safe_join`（`backend/app/workspaces.py:115-127`）；所有写操作 `require_csrf` | `POST /sessions/{id}/resize` 未挂 CSRF（`backend/app/routers/terminal.py:205-217`） |
| 终端网关（8101） | 受信 | 会话劫持、跨用户接驳 | WebSocket 握手校验 Cookie + 会话归属（`backend/app/routers/terminal.py:238-334`） | 会话 ID 不是凭证但归属仅靠应用层比对 |
| cgroup helper（root） | 高权限，最小化暴露 | root 权限滥用、任意 unit/任意 env 注入 | Unix socket 0660、目录 0770；仅 5 个固定 op；`systemd-run` argv 由服务端模板拼装；资源档位来自 root 拥有的 JSON，不能下发原始限额值；env 走白名单（`backend/app/cgroup_helper.py:35-49,125-182`） | helper 本身必须由 root 编写与审计；代码内无签名校验 |
| systemd | 受信内核 | 逃逸、越权单元 | `systemd-run` 固定模板、`User=bioinfo`、`KillMode=control-group`、`TimeoutStopSec=10`（`backend/app/cgroup_helper.py:125-182`） | 无 `ProtectProc`/`PrivateUsers` 等更强沙箱项 |
| 共享文件系统 | 半可信 | 越界读写、符号链接逃逸、跨用户读取 | `safe_join` 拒绝绝对路径/`..`/越界并解析符号链接（`backend/app/workspaces.py:115-127`）；`dir_usage` 跳过符号链接 | 同一 UID 导致跨用户可读写（见 §2） |
| PostgreSQL | 受信 | SQL 注入、口令泄露 | SQLAlchemy 参数化；口令在 `platform.env` 不入库；仅监听回环 | 应用账号 `bioinfo` 的库级权限边界未在本仓库中收紧 |

**明确的攻击面假设**：平台面向校园内网实训场景，不假设学生是恶意的，但**必须**假设学生会尝试访问他人数据（因为这在教学评测中会被主动测试）。

---

## 4. 四角色权限矩阵

角色来源：门户 OIDC 组名 → 角色映射（`backend/app/rbac.py:22-33`），登录时同步进 `user_roles` 表（`backend/app/security.py:171-178`）；管理员可在后台改角色（`backend/app/routers/admin.py:228-257`）。

角色代号：`ADMIN`=administrator，`INS`=instructor，`TA`=teaching_assistant，`STU`=student。

### 4.1 接口级矩阵（逐个接口核对）

| 接口 | 方法 | 依赖声明 | ADMIN | INS | TA | STU | 依据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/api/v1/auth/login` | GET | 无 | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/auth.py:101` |
| `/api/v1/auth/callback` | GET | 无 | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/auth.py:130` |
| `/api/v1/auth/logout` | POST | 无（用自身会话） | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/auth.py:156` |
| `/api/v1/auth/me` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/auth.py:164` |
| `/api/v1/auth/csrf` | GET | `current_session` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/auth.py:190` |
| `/api/v1/dashboard` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/dashboard.py:37` |
| `/api/v1/users/me` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/users.py:27` |
| `/api/v1/users/me/profile` | PUT | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/users.py:56` |
| `/api/v1/users/me/progress` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/users.py:87` |
| `/api/v1/users/me/submissions` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/users.py:120` |
| `/api/v1/courses` | GET | `current_user` | 全部 | 全部 | 全部 | 仅 `is_public` 或已选 | `backend/app/routers/courses.py:53-77` |
| `/api/v1/courses/categories` | GET | 无鉴权 | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/courses.py:79` |
| `/api/v1/courses` | POST | `current_user`+`require_csrf`+角色判定 | ✓ | ✓ | ✗ 403 | ✗ 403 | `backend/app/routers/courses.py:99-130` |
| `/api/v1/courses/{id}` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/courses.py:132` |
| `/api/v1/courses/{id}/enroll` | POST | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓（自助） | `backend/app/routers/courses.py:163` |
| `/api/v1/courses/{id}/progress` | POST | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓（仅自己） | `backend/app/routers/courses.py:184` |
| `/api/v1/courses/progress/mine` | GET | `current_user` | ✓ | ✓ | ✓ | ✓（仅自己） | `backend/app/routers/courses.py:208` |
| `/api/v1/labs` | GET | `current_user` | 全部 | 全部 | 全部 | 全部 | `backend/app/routers/labs.py:65` |
| `/api/v1/labs/{id}` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/labs.py:86` |
| `/api/v1/labs` | POST | `current_user`+`require_csrf`+角色判定 | ✓ | ✓ | ✗ 403 | ✗ 403 | `backend/app/routers/labs.py:93-133` |
| `/api/v1/assignments` | GET | `current_user` | 全部 | 全部 | 仅已选课程或无课程归属 | 同左 | `backend/app/routers/labs.py:135-154` |
| `/api/v1/assignments` | POST | `current_user`+`require_csrf`+角色判定 | ✓ | ✓ | ✗ 403 | ✗ 403 | `backend/app/routers/labs.py:156-181` |
| `/api/v1/datasets` | GET | `current_user`+`_can_access` | 全部 | 全部 | 全部 | 按 `visibility`/授权/选课 | `backend/app/routers/datasets.py:32-101` |
| `/api/v1/datasets/{id}` | GET | `current_user`+`_can_access` | ✓ | ✓ | ✓ | 按授权，否则 403 | `backend/app/routers/datasets.py:103` |
| `/api/v1/datasets` | POST | `current_user`+`require_csrf`+角色判定 | ✓ | ✓ | ✗ 403 | ✗ 403 | `backend/app/routers/datasets.py:127-163` |
| `/api/v1/datasets/{id}/download` | GET | `_can_access`+路径校验 | ✓ | ✓ | ✓ | 按授权 | `backend/app/routers/datasets.py:165-183` |
| `/api/v1/submissions` | GET | `current_user`（非教学角色强制本人） | 全部 | 全部 | 全部 | 仅本人 | `backend/app/routers/submissions.py:73-88` |
| `/api/v1/submissions` | POST | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓（仅本人） | `backend/app/routers/submissions.py:90` |
| `/api/v1/submissions/{id}` | GET | 本人或教学角色 | ✓ | ✓ | ✓ | 仅本人，否则 403 | `backend/app/routers/submissions.py:144` |
| `/api/v1/submissions/{id}/files/{fid}` | GET | 本人或教学角色 | ✓ | ✓ | ✓ | 仅本人，否则 403 | `backend/app/routers/submissions.py:157` |
| `/api/v1/submissions/{id}/review` | POST | `current_user`+`require_csrf`+教学角色 | ✓ | ✓ | ✓ | ✗ 403 | `backend/app/routers/submissions.py:179-208` |
| `/api/v1/workspaces/me` | GET | `current_user` | 仅自己 | 仅自己 | 仅自己 | 仅自己 | `backend/app/routers/workspaces.py:27` |
| `/api/v1/workspaces/me/tree` | GET | `current_user`+`safe_join` | 仅自己 | 仅自己 | 仅自己 | 仅自己 | `backend/app/routers/workspaces.py:57` |
| `/api/v1/workspaces/me/download` | GET | `current_user`+`safe_join` | 仅自己 | 仅自己 | 仅自己 | 仅自己 | `backend/app/routers/workspaces.py:104` |
| `/api/v1/workspaces/me/upload` | POST | `current_user`+`require_csrf` | 仅自己 | 仅自己 | 仅自己 | 仅自己 | `backend/app/routers/workspaces.py:120` |
| `/api/v1/workspaces/me/files` | DELETE | `current_user`+`require_csrf` | 仅自己 | 仅自己 | 仅自己 | 仅自己 | `backend/app/routers/workspaces.py:152` |
| `/api/v1/workspaces` | GET | 要求 `ROLE_ADMIN` | ✓ | ✗ 403 | ✗ 403 | ✗ 403 | `backend/app/routers/workspaces.py:174-194` |
| `/api/v1/terminal/sessions` | GET | `current_user`（教学角色看全部） | 全部 | 全部 | 全部 | 仅本人 | `backend/app/routers/terminal.py:85` |
| `/api/v1/terminal/sessions/current` | GET | `current_user` | ✓ | ✓ | ✓ | 仅本人 | `backend/app/routers/terminal.py:97` |
| `/api/v1/terminal/sessions` | POST | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/terminal.py:111` |
| `/api/v1/terminal/sessions/{id}` | GET | `_own_session` | ✓ | ✓ | ✓ | 仅本人，否则 403 | `backend/app/routers/terminal.py:70-83,171` |
| `/api/v1/terminal/sessions/{id}/stop` | POST | `_own_session`+`require_csrf` | ✓ | ✓ | ✓ | 仅本人 | `backend/app/routers/terminal.py:186` |
| `/api/v1/terminal/sessions/{id}/resize` | POST | `_own_session`（**无 CSRF**） | ✓ | ✓ | ✓ | 仅本人 | `backend/app/routers/terminal.py:205-217` |
| `/api/v1/terminal/capacity` | GET | `current_user` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/terminal.py:220` |
| `WS /ws/v1/terminal/{id}` | WS | Cookie 会话 + 会话归属 | ✓ | ✓ | ✓ | 仅本人，否则 4403 | `backend/app/routers/terminal.py:238-334` |
| `/api/v1/teaching/students` | GET | `require_teacher` | **✗ 403** | ✓ | ✓ | ✗ 403 | `backend/app/routers/teaching.py:24-95` |
| `/api/v1/teaching/courses` | GET | `require_teacher` | **✗ 403** | ✓ | ✓ | ✗ 403 | `backend/app/routers/teaching.py:96` |
| `/api/v1/teaching/assignments` | GET | `require_teacher` | **✗ 403** | ✓ | ✓ | ✗ 403 | `backend/app/routers/teaching.py:138` |
| `/api/v1/teaching/overview` | GET | `require_teacher` | **✗ 403** | ✓ | ✓ | ✗ 403 | `backend/app/routers/teaching.py:180` |
| `/api/v1/admin/overview` | GET | `require_admin` | ✓ | ✗ 403 | ✗ 403 | ✗ 403 | `backend/app/routers/admin.py:106` |
| `/api/v1/admin/users` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:170` |
| `/api/v1/admin/users/{id}/status` | POST | `require_admin`+`require_csrf` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:208` |
| `/api/v1/admin/users/{id}/roles` | POST | `require_admin`+`require_csrf` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:228` |
| `/api/v1/admin/audit` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:259` |
| `/api/v1/admin/resource-profiles` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:287` |
| `/api/v1/admin/environments` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:310` |
| `/api/v1/admin/terminal-sessions` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:335` |
| `/api/v1/admin/terminal-sessions/{id}/stop` | POST | `require_admin`+`require_csrf` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:372` |
| `/api/v1/admin/enrollments` | GET | `require_admin` | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:436` |
| `/api/v1/admin/notifications` | GET | `current_user`（按 user_id 过滤） | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/admin.py:393` |
| `/api/v1/admin/notifications/read` | POST | `current_user`+`require_csrf` | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/admin.py:419` |
| `/api/v1/health`、`/api/v1/meta` | GET | 无鉴权 | ✓ | ✓ | ✓ | ✓ | `backend/app/main.py:99,117` |

> **矩阵中的一处不对称（已在源码中确认，未修改）**：`require_teacher` 只包含 `instructor` 与 `teaching_assistant`，**不含 `administrator`**（`backend/app/rbac.py:86`）。因此管理员访问 `/api/v1/teaching/*` 会被拒 403，尽管 `TEACHING_ROLES` 常量包含 `administrator`（`backend/app/rbac.py:43`）。这属于当前实现的既有行为，本文如实记录。

### 4.2 动作级矩阵（汇总）

| 动作 | ADMIN | INS | TA | STU | 依据 |
| --- | --- | --- | --- | --- | --- |
| 创建/修改课程、实验、数据集、作业 | ✓ | ✓ | ✗ | ✗ | `backend/app/routers/courses.py:99`、`labs.py:93,156`、`datasets.py:127` |
| 查看全体学生名单与进度 | ✗（见上） | ✓ | ✓ | ✗ | `backend/app/routers/teaching.py:24-213` |
| 查看/下载与评阅他人作业 | ✓ | ✓ | ✓ | ✗ | `backend/app/routers/submissions.py:144-208` |
| 启停用户、改角色、停他人终端、读审计、看全体工作区 | ✓ | ✗ | ✗ | ✗ | `backend/app/routers/admin.py:208-391`、`workspaces.py:174-194` |
| 访问共享数据集 | ✓ | ✓ | ✓ | 按 `visibility`/授权 | `backend/app/routers/datasets.py:32-63` |
| 使用终端、改窗口大小 | ✓ | ✓ | ✓ | ✓ | `backend/app/routers/terminal.py:111,205` |
| 访问他人终端会话 | ✓ | ✓ | ✓ | ✗ | `backend/app/routers/terminal.py:70-83` |

---

## 5. 明确不提供的能力

以下是平台**有意不提供**、且在代码中没有任何后门的功能：

1. **不暴露任意 systemd 命令**：后端与终端网关都不执行 `systemctl` 操作用户会话；唯一 systemd 调用在 root helper 内部且只按固定模板构造 `systemd-run` 参数（`backend/app/cgroup_helper.py:125-182`），helper 的 op 集合固定为 `spawn`/`stop`/`status`/`metrics`/`list`（`:241-246`），其他 op 直接报错（`:248-273`）。终端 API 的管理参数里没有「命令」「argv」「主机路径」字段（`backend/app/routers/terminal.py:1-8`）。
2. **不暴露 Docker API**：仓库中没有 Docker Socket 挂载、没有 Docker SDK 调用、没有 `docker.sock` 引用。架构选型是原生 systemd + 委托单元而非容器（`docs/architecture.md` §6.1、§6.2）。
3. **不挂载 Docker Socket**：`bioinfo-cgroup-helper.service` 的 `ReadWritePaths` 只有 `/run/bioinfo` 与 `/srv/labdata/bioinfo-training`（`/etc/systemd/system/bioinfo-cgroup-helper.service`），没有任何容器运行时接口。
4. **不给普通用户 sudo**：`bioinfo-api.service`、`bioinfo-terminal.service` 以 `User=bioinfo` 运行且带 `NoNewPrivileges=yes`；系统上没有为 `bioinfo` 配置 sudoers 规则（`/etc/systemd/system/bioinfo-api.service`）。
5. **不提供「以他人身份执行」的管理接口**：不存在 impersonate / run-as 用户；管理员能做的是停用账号、改角色、停止终端会话（`backend/app/routers/admin.py:208-391`）。
6. **不提供任意文件路径访问接口**：所有文件接口都绑定到「自己的工作区根目录」并经 `safe_join` 校验（`backend/app/routers/workspaces.py:57-171`）。
7. **不提供学生自助提权的角色接口**：只有管理员能改角色（`backend/app/routers/admin.py:228`）；`sync_roles` 在 OIDC 登录时只新增缺失角色、不删除手工授予的角色（`backend/app/security.py:171-178`）。

---

## 6. 会话与鉴权

### 6.1 门户 OIDC 授权码 + PKCE

- 授权码流程 + PKCE：`make_pkce()` 生成 64 字节随机 verifier，challenge 为其 SHA-256 的 base64url（`backend/app/oidc.py:66-72`）；授权请求带 `code_challenge` 与 `code_challenge_method=S256`（`backend/app/oidc.py:74-88`）；回调换 token 时携带 `code_verifier`（`backend/app/oidc.py:90-109`）。
- `state` 校验：登录时生成随机 state，把 `{state, verifier, redirect, ts}` 用 HMAC-SHA256（密钥 `BIOINFO_OIDC_STATE_SECRET`）签名后放进 HttpOnly Cookie `bioinfo_oidc_state`（`backend/app/routers/auth.py:36-47,101-127`）。回调时先验签（常量时间比较），再要求 `state` 参数与签名载荷里的 state 相等，任一不满足返回 400「登录状态校验失败，请重新发起登录」（`backend/app/routers/auth.py:130-150`）；载荷带时间戳，超过 `oidc_state_ttl_seconds`（默认 600 秒）即失效（`backend/app/routers/auth.py:46-60`）。
- **redirect 校验**：`redirect` 必须以 `/` 开头且不以 `//` 开头，否则回落到 `public_url`（`backend/app/routers/auth.py:101-117`），防止开放重定向。
- ID Token 校验：JWKS 取签名公钥，`jwt.decode` 限定 `RS256/ES256/PS256`，校验 audience 为本 client 且 `verify_exp=True`（`backend/app/oidc.py:112-127`）。
- 角色映射：OIDC 组名经 `GROUP_ROLE_MAP` 映射为四种平台角色（`backend/app/rbac.py:22-33`），登录时写 `user_roles`，`granted_by="casdoor"`（`backend/app/security.py:171-178`、`backend/app/routers/auth.py:62-99`）。前端传来的任何角色都不参与授权（`backend/app/rbac.py:1-5`）。

### 6.2 服务端会话与 Cookie

- Cookie 里只放随机 token（`secrets.token_urlsafe(48)`），真实状态在 `user_sessions` 表，表中只存 token 的 SHA-256 摘要（`backend/app/security.py:28-33,42-61`）。
- 会话 Cookie 属性：`HttpOnly=True`、`SameSite` 可配（默认 `lax`）、`Path=/`、`max_age` = `session_ttl_minutes × 60`、`secure` 由 `BIOINFO_COOKIE_SECURE` 控制（默认 `False`，`backend/app/security.py:64-85`、`backend/app/config.py:51-52`）。
- 失效判定：绝对过期 `session_ttl_minutes`、空闲超时 `session_idle_minutes`，两者到点即把 `is_active` 置 false 并视为未登录（`backend/app/security.py:93-115`）。
- 账号级：`user.status != "active"` 的会话一律 403「账号不可用」（`backend/app/security.py:117-127`），管理员停用用户即时生效（`backend/app/routers/admin.py:208`）。
- **本平台不使用 JWT 作为访问凭证**，也不持久化 refresh token；会话完全由服务端表驱动。

### 6.3 CSRF 双提交

- 实现：登录成功时同时下发 HttpOnly 的会话 Cookie 与 **非 HttpOnly** 的 CSRF Cookie `bioinfo_csrf`（`backend/app/security.py:64-85`）；同一 CSRF 值也存进 `user_sessions.csrf_token`。
- 校验：`require_csrf()` 要求请求头 `X-CSRF-Token` 与会话记录中的 `csrf_token` 常量时间相等，不等则 403「CSRF 校验失败」（`backend/app/security.py:146-150`、`backend/app/config.py:50`）。前端统一从 `GET /api/v1/auth/csrf` 取值并加在请求头上（`backend/app/routers/auth.py:190`、`frontend/src/services/api.ts:91`）。
- 覆盖范围：所有**写操作**接口都挂了 `require_csrf`（用户资料、选课、进度、课程/实验/数据集/作业创建、提交、评阅、终端启停、上传删除、通知已读、管理员改状态与改角色）。**例外**：`POST /api/v1/terminal/sessions/{id}/resize` 未挂 `require_csrf`（`backend/app/routers/terminal.py:205-217`）。

### 6.4 WebSocket 的身份与**会话归属**校验

WebSocket 端点是 `WS /ws/v1/terminal/{session_id}`（`backend/app/routers/terminal.py:238`）。握手阶段的校验顺序（`backend/app/routers/terminal.py:240-262`）：

1. 握手无会话 Cookie → 关闭码 `4401`「未登录」；
2. Cookie 对应的会话不存在/已过期/已撤销 → `4401`「会话已过期」；
3. 会话对应的用户 `status != "active"` → `4403`「账号不可用」；
4. `session_id` 不是合法 UUID 或数据库无此行 → `4404`「会话不存在」；
5. **`terminal_sessions.user_id != 当前用户.id` → `4403`「无权访问该会话」**；
6. 运行时未在跑 → `4409`；
7. 以上全部通过才 `accept()`。

**会话归属结论**：终端会话 ID **不是** bearer 凭证。即使拿到别人的 `session_id`，没有对方有效的会话 Cookie 也无法接入；反过来，光有会话 Cookie 也不足以访问他人的会话，因为服务端会比对 `user_id` 归属。这一点在模块 docstring 里被显式声明（`backend/app/routers/terminal.py:1-8`）。同一原则也适用于 REST 侧：`_own_session()` 对非本人且无教学角色的请求返回 403（`backend/app/routers/terminal.py:70-83`）。

**残留风险**：归属判断完全依赖应用层数据库比对；因为终端进程与 API 进程同 UID（§2），用户仍可在自己的终端里直接读取他人的 `terminal_sessions` 行或访问他人工作区目录。

---

## 7. 路径与命令安全

### 7.1 工作区使用内部稳定 ID，而非用户名

- 工作区 slug 由数据库序列 `workspace_slug_seq` 分配，格式为 `student_001`、`student_002`……（`backend/app/workspaces.py:26-39`）。它**不是**用户名、不是登录名、也不包含学号。
- 好处：路径中不出现个人身份信息；目录名不可被用户控制，因此不能通过构造 slug 做路径注入；用户改名不会导致目录漂移。
- 提交物目录同样使用内部 ID：`submissions_root/student_<user.id.hex[:8]>/<submission_id>`（`backend/app/routers/submissions.py:115-120`）。
- 工作区目录名与用户名解耦，也意味着**不能**把目录名当作授权凭据（见 §2）。

### 7.2 拒绝绝对路径与 `..`

`safe_join(base, relative)`（`backend/app/workspaces.py:115-127`）依次做三件事：

1. 传入路径以 `/` 开头 → 抛 `PathViolation("只允许相对路径")`；
2. 路径分段中含 `..` → 抛 `PathViolation("路径包含上级引用")`；
3. `resolve()` 后若仍在 base 之外 → 抛 `PathViolation("路径越界")`；同时解析符号链接，避免借软链逃逸。

所有文件接口都经它：工作区树、下载、上传、删除（`backend/app/routers/workspaces.py:57-171`）、数据集下载（`backend/app/routers/datasets.py:165-183`，走 `safe_shared_path`）、提交文件落盘（`backend/app/routers/submissions.py:115-129`）。校验失败统一返回 400。上传文件名还先经 `Path(name).name` 剥掉目录成分（`backend/app/routers/workspaces.py:130`、`backend/app/routers/submissions.py:123`）。

### 7.3 shell 命令由服务端固定模板执行，不透传用户 argv

- 平台的终端是**交互式 shell**（`/bin/bash`，`backend/app/config.py:61`），用户键入的命令本来就由用户在 shell 内自行执行——平台不解析、不改写、不代为执行用户命令。
- 平台侧唯一「代执行命令」的场景是**启动会话**与**回收会话**，都由服务端固定模板构造：启动时 `systemd-run` 的全部参数由 helper 内部拼装，含 `--unit`、`--slice`、`--property=User=bioinfo`、`WorkingDirectory`、`MemoryMax`、`MemorySwapMax`、`CPUQuota`、`TasksMax`、`KillMode=control-group`、`KillSignal=SIGTERM`、`TimeoutStopSec=10`、`Restart=no`、`StandardOutput=journal`，最后是固定路径的 pty agent（`backend/app/cgroup_helper.py:125-182`）；回收时调用 helper 的 `stop` op，由 systemd 停止对应单元，不经 shell。
- **不存在**任何「用户提交 argv、平台代为执行」的接口；终端 REST 的请求体只有资源档位、列数、行数（`backend/app/routers/terminal.py:111-169`）。
- pty agent 在 `exec` 用户 shell 之前就已把进程放进受限 cgroup，因此限额在 shell 及其全部子进程上天然继承，没有竞态窗口（`backend/app/pty_agent.py:1-9`）。

### 7.4 环境变量白名单

- helper 侧 `ENV_ALLOWLIST` 固定为 13 个变量：`TERM`、`LANG`、`LC_ALL`、`PATH`、`HOME`、`SHELL`、`USER`、`LOGNAME`、`TMPDIR`、`MAMBA_ROOT_PREFIX`、`CONDA_PREFIX`、`CONDA_DEFAULT_ENV`、`BIOINFO_ENVIRONMENT_VERSION`（`backend/app/cgroup_helper.py:35-49`）。`validate_env()` 只保留白名单键且值为字符串的项（`backend/app/cgroup_helper.py:117-123`），其余一律丢弃——用户无法通过环境变量注入 `LD_PRELOAD` 之类。
- 网关侧构造的环境变量同样是固定集合：继承 `SHELL_ENV_BASE`，再覆盖 `HOME`/`PWD` 为工作区、`USER`/`LOGNAME` 为 `bioinfo`、注入 mamba 相关变量、把 mamba 与 micromamba 的 bin 目录前置到 `PATH`（`backend/app/terminal.py:33-42,182-195`）。
- **资源限额值不可由用户下发**：helper 只接受资源档位名（如 `standard`），并从 root 拥有的 `/etc/bioinfo-training/resource-profiles.json` 读取实际限额；档位文件不存在该 key 直接失败（`backend/app/cgroup_helper.py:55-61,125-182`）。
- **工作目录与 socket 路径同样受校验**：`validate_cwd()` 要求工作目录在 `/srv/labdata/bioinfo-training/users` 之下；`validate_sock()` 要求 socket 父目录是 `/run/bioinfo` 且文件名匹配 `^[a-z0-9_.-]{1,64}\.sock$`；会话 ID 匹配 `^[a-z0-9_-]{1,48}$`（`backend/app/cgroup_helper.py:33-34,51-52,96-115`）。

---

## 8. 审计日志

### 8.1 记录内容

写入函数 `record()`（`backend/app/audit.py:12-35`）落库到 `audit_events`（`backend/app/models.py:479`），字段含义：

| 字段 | 内容 | 来源 |
| --- | --- | --- |
| `actor_id` | 操作者 `users.id`，匿名时为 NULL | `backend/app/audit.py:27` |
| `actor_name` | 操作者用户名；无操作者时为 `system` | `backend/app/audit.py:28` |
| `action` | 动作名，如 `auth.login`、`terminal.start` | `backend/app/audit.py:29` |
| `target_type` / `target_id` | 被操作对象类型与标识 | `backend/app/audit.py:30-31` |
| `detail` | JSONB 明细（如登录时记录 session id、评阅时记录分数） | `backend/app/audit.py:32` |
| `ip_address` | 请求来源 IP | `backend/app/audit.py:33` |
| `user_agent` | 客户端 UA | `backend/app/audit.py:34` |
| `created_at` | 事件时间（UTC），无 `updated_at` | `backend/app/models.py:482` |

审计表**只追加**：「审计事件只追加，不允许业务代码修改」（`backend/app/audit.py:1-2`）；表结构上也没有 `updated_at`，`actor_id` 用 `ON DELETE SET NULL` 以保证删除用户不删审计（`backend/app/models.py:485`）。

### 8.2 当前已覆盖的动作

`auth.login`（`backend/app/routers/auth.py:146`）、`user.profile.update`（`backend/app/routers/users.py:83`）、`admin.user.status`（`backend/app/routers/admin.py:224`）、`admin.user.roles`（`:255`）、`admin.terminal.stop`（`:389`）、`lab.create`（`backend/app/routers/labs.py:131`）、`dataset.create`（`backend/app/routers/datasets.py:161`）、`submission.create`（`backend/app/routers/submissions.py:140`）、`submission.review`（`:207`）、`terminal.start`（`backend/app/routers/terminal.py:167`）、`terminal.stop`（`:201`）。

### 8.3 如何追溯

- **查询入口**：`GET /api/v1/admin/audit`，仅管理员可用，支持按 `action` 前缀过滤、倒序、条数上限 500（`backend/app/routers/admin.py:259-285`）。
- **典型追溯路径**：`action='terminal.start'` 找出发起终端的用户与时间 → `detail.session` 关联 `terminal_sessions.id` → 该表的 `unit_name`/`cgroup_path` 指向 systemd 单元 → `journalctl -u <unit_name>` 取终端内的系统日志。`terminal_session_events` 表同时保留会话内事件流（`backend/app/models.py:421-430`、`backend/app/terminal.py:310-322`）。
- **时间基准**：审计时间一律 UTC（`backend/app/db.py:23-24`），与 systemd journal 的本地时区展示换算关系在阅读时注意。
- **保留策略**：当前**没有**审计日志的自动归档或清理逻辑，事件无限增长；表也没有按月分区。

---

## 9. 已知风险与未实现项

以下条目在源码中逐条核对过，**均为当前未实现或未验证**的事实，不作任何承诺：

1. **同一 UID 下的目录隔离不构成安全隔离**（§2）。这是设计取舍而非缺陷，但必须被使用者知晓：终端用户可访问其他用户的工作区目录。
2. **未做 TLS**：入口是明文 HTTP（`backend/app/config.py:20`），`BIOINFO_COOKIE_SECURE` 默认为 `False`（`backend/app/config.py:52`）。同网段嗅探可窃取会话 Cookie。**当前未配置 HTTPS**。
3. **`BIOINFO_OIDC_STATE_SECRET` 代码内默认值是 `change-me-insecure`**（`backend/app/config.py:43`）。若部署时未在 `platform.env` 覆盖，state 签名密钥可预测。**部署必须覆盖该值**（`/etc/bioinfo-training/platform.env` 中已存在该键）。
4. **`require_teacher` 不含 administrator**（`backend/app/rbac.py:86`），管理员无法访问 `/api/v1/teaching/*`（§4.1 注）。
5. **`POST /api/v1/terminal/sessions/{id}/resize` 未做 CSRF 校验**（`backend/app/routers/terminal.py:205-217`）。
6. **按内存/CPU 总量拒绝新会话未实现**：`TerminalManager._can_admit()` 只检查活动会话数上限，`admission_check` 参数在路由层未被使用（`backend/app/terminal.py:164-165,286-292`）；`global_total_memory_mb`、`global_total_cpus`、`global_reserved_memory_mb` 目前只是配置项（`backend/app/config.py:78-80`）。
7. **工作区配额不是强制执行的**：10 GiB 配额只体现在 `workspaces.quota_bytes` 与用量统计上，超额不会阻断写入（`backend/app/models.py:381`、`backend/app/workspaces.py:153-158`）。文件系统级配额**当前未实现**。
8. **教学角色无课程级数据隔离**：`instructor` 与 `teaching_assistant` 在教学视图中看到的是**全体**学生与课程统计，没有按授课班次过滤（`backend/app/routers/teaching.py:24-213`）。
9. **资源档位文件与 helper 二进制由 root 管理，平台不做完整性校验**：helper 不验证 `/etc/bioinfo-training/resource-profiles.json` 或 `/usr/local/bin/bioinfo-pty-agent` 的签名或摘要（`backend/app/cgroup_helper.py:55-61`）。
10. **WebSocket 的 `client_count` 与 `terminal_session_events` 不构成访问审计**：终端内的按键输入内容不被记录（也不应被记录）；能看到的只有事件类型与明细 JSON（`backend/app/routers/terminal.py:238-334`、`backend/app/terminal.py:310-322`）。
11. **审计日志无归档、无分区、无外发**（§8.3）。
12. **无安全响应头**（CSP、HSTS、X-Content-Type-Options 等）在 nginx 配置中未见设置（`deploy/nginx/bioinfo.conf`）。
13. **未做登录失败锁定**：nginx 对登录接口只做 30r/m 限流（`deploy/nginx/bioinfo.conf:16,63`），平台侧无账号级失败计数。
14. **无自动化安全测试套件**：仓库中的 `e2e/` 只有 UI 冒烟脚本（`e2e/ui-smoke.mjs`），没有针对越权、路径穿越或 CSRF 的自动化断言。
