# 生物信息学实习实训平台 —— 架构设计文档

> 部署形态：Debian 单机（原生 systemd + nginx + PostgreSQL），统一同源入口 `http://192.0.2.10/apps/bioinfo/`（Tailscale 使用对应入口主机）。
> 本文所有结论均来自对仓库源码、systemd 单元、nginx/nftables 配置与 `/etc/bioinfo-training/*` 的实际阅读，标注为 `文件:行号`。
> 文档不包含任何口令、密钥；`/etc/bioinfo-training/platform.env` 中含有数据库口令与 OIDC 客户端密钥，仅按变量名引用。

---

## 1. 总体架构图

```
  学生 / 教师浏览器
        │
        │  HTTP + WebSocket（内网 192.168.5.0/24）
        ▼
┌───────────────────────────────────────────────────────────────┐
│ nginx  同源 /apps/bioinfo/  → 127.0.0.1:8102       │
│   root /opt/bioinfo-training/frontend/dist   (:25)  静态 SPA  │
│   /api/           → upstream bioinfo_api      (:73)  20r/s    │
│   /api/v1/auth/login → upstream bioinfo_api   (:62)  30r/m    │
│   /api/v1/terminal/ → upstream bioinfo_terminal(:51) 120s     │
│   /ws/v1/terminal/  → upstream bioinfo_terminal(:37) 3600s     │
└───────────┬───────────────────────────────┬───────────────────┘
            │ 127.0.0.1:8100                 │ 127.0.0.1:8101
            ▼                                ▼
  ┌───────────────────────┐        ┌──────────────────────────┐
  │ bioinfo-api.service   │        │ bioinfo-terminal.service │
  │ uvicorn app.main:app  │        │ uvicorn app.terminal_app │
  │ --workers 2           │        │ --workers 1              │
  │ 业务 REST + 静态兜底   │        │ PTY 会话 + WebSocket 网关 │
  └──────┬─────────┬──────┘        └───────┬──────────┬───────┘
         │         │                       │          │
         │         │ 门户 OIDC 授权码+PKCE      │          │ unix socket
         │         ▼                       │          │ /run/bioinfo/cgroup.sock
         │  门户 http(s)://<host>/oidc      │          ▼
         │  (nginx labspace.conf → :8000)   │   ┌────────────────────────┐
         │                                 │   │ bioinfo-cgroup-helper  │
         ▼                                 │   │ (root, 仅 5 个固定 op) │
  ┌────────────────────┐                  │   └───────────┬────────────┘
  │ PostgreSQL :5433   │◀──── SQLAlchemy ─┘               │ systemd-run
  │ db=bioinfo         │                                  ▼
  └────────────────────┘        bioinfo.slice ──▶ bioinfo-term-<sid>.service
                                        (cgroups v2)     │  User=bioinfo
                                                         │  MemoryMax/CPUQuota/TasksMax
                                                         ▼
                                              bioinfo-pty-agent
                                              connect /run/bioinfo/pty-<sid>.sock
                                              fork + setsid + TIOCSCTTY
                                              exec /bin/bash -i
                                                         │
                                                         ▼
                                    共享 Mamba 环境
                                    shared/mamba/envs/bioinfo-base
                                    (PATH/CONDA_PREFIX 注入)
```

---

## 2. 组件与部署拓扑

| 组件 | 运行身份 / 单元 | 监听地址 | 职责 | 关键配置来源 |
| --- | --- | --- | --- | --- |
| nginx | 系统 nginx，`sites-enabled/bioinfo.conf` | `127.0.0.1:8102` | 生信平台内部同源入口；托管 SPA、反代 API/终端、登录限流 | `/etc/nginx/sites-enabled/bioinfo.conf` |
| API 服务 | `bioinfo-api.service`，`User=bioinfo` | `127.0.0.1:8100` | 认证、课程/实验/数据集/提交/工作区/看板/管理 REST | `systemctl cat bioinfo-api.service:14`；`backend/app/main.py:65` |
| 终端网关 | `bioinfo-terminal.service`，`User=bioinfo` | `127.0.0.1:8101` | PTY 会话生命周期、WebSocket 通道、空闲回收 | `systemctl cat bioinfo-terminal.service:14`；`backend/app/terminal_app.py:39` |
| 资源助手 | `bioinfo-cgroup-helper.service`，`User=root` | unix `/run/bioinfo/cgroup.sock` | 受限 systemd/cgroup 操作（spawn/stop/status/metrics/list） | `systemctl cat bioinfo-cgroup-helper.service:10-18`；`backend/app/cgroup_helper.py:125` |
| pty-agent | 由 `systemd-run` 拉起，运行在 `bioinfo-term-*` 单元内 | 无网络监听 | 接收 PTY slave fd，建立控制终端，exec `bash -i` | `backend/app/pty_agent.py:67` |
| 门户 OIDC | LabGo `internal/oidc`，nginx `/oidc/` | `http(s)://<host>/oidc` | 统一身份源、组映射；Casdoor 容器已下线 | `/opt/labspace/deploy/nginx/labspace.conf` |
| PostgreSQL | 系统 postgresql | `127.0.0.1:5433` | 业务库 `bioinfo` | `backend/app/config.py:27`（口令在 platform.env，文档不载） |
| 前端 | 静态构建产物 | 由 nginx 提供 | SPA（React/Vite），`/api/v1` 同源调用 | `frontend/src/services/api.ts:11` |

补充说明：

- API 与终端网关是两个独立进程但共享同一套 SQLAlchemy 模型与配置（`backend/app/db.py:42-57`），因此**终端网关单 worker**（`--workers 1`），保证内存态 `TerminalManager` 的会话表一致（`backend/app/terminal.py:127`）。
- API 服务侧做了 systemd 沙箱加固：`ProtectSystem=strict`、`ProtectControlGroups=yes`、`NoNewPrivileges=yes`（`bioinfo-api.service:22-27`），只有 `/srv/labdata/bioinfo-training` 与 `/run/bioinfo` 可写。
- `ProtectControlGroups=yes` 正是必须引入 root 助手的原因：业务进程自己不能写 cgroup。

---

## 3. 进程与端口表

| 端口 | 协议 | 绑定地址 | 占用者 | 说明 |
| --- | --- | --- | --- | --- |
| 5433 | TCP | `127.0.0.1` | `postgres` | 业务数据库；`database_url` 指向 `127.0.0.1:5433/bioinfo`（`backend/app/config.py:27`） |
| 8100 | TCP | `127.0.0.1` | `uvicorn` (app.main) | API 服务，仅反代可达（`bioinfo-api.service:14`） |
| 8101 | TCP | `127.0.0.1` | `uvicorn` (app.terminal_app) | 终端网关，仅反代可达（`bioinfo-terminal.service:14`） |
| 8102 | TCP | `127.0.0.1` | nginx | 生信平台内部同源反代入口（`:22`） |

防火墙侧，`/etc/nftables.conf:21-24` 的 `svc_ports` 集合仅放行平台对外服务端口；8100/8101/5433 不在集合内，且仅监听回环，双重收敛。Casdoor 与 8090 已随旧认证栈下线，现行身份流只经门户 `/oidc/*`。

---

## 4. 目录与数据流

### 4.1 目录布局

| 路径 | 属主 | 用途 |
| --- | --- | --- |
| `/srv/labdata/bioinfo-training/shared/raw` | root | 原始测序数据（共享只读区） |
| `/srv/labdata/bioinfo-training/shared/reference` | root | 参考基因组（共享只读区） |
| `/srv/labdata/bioinfo-training/shared/annotation` | root | 注释文件（共享只读区） |
| `/srv/labdata/bioinfo-training/shared/databases` | root | 序列/注释数据库（共享只读区） |
| `/srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base` | root | 共享 Mamba 环境（`backend/app/config.py:63`） |
| `/srv/labdata/bioinfo-training/users/student_<NNN>` | bioinfo | 学生工作区（`workspace/scripts/results/notebooks/logs`，`backend/app/workspaces.py:19`） |
| `/srv/labdata/bioinfo-training/submissions/student_<uid8>/<sub_id>` | bioinfo | 提交物存储（`backend/app/routers/submissions.py:113-120`） |
| `/srv/labdata/bioinfo-training/system` | bioinfo | 日志/备份/元数据（`backend/app/main.py:142-157`） |

### 4.2 数据流（谁写、谁读）

| # | 方向 | 路径 | 写入方 | 读取方 | 代码位置 |
| --- | --- | --- | --- | --- | --- |
| 1 | 管理员投放 | `shared/{raw,reference,annotation,databases}` | 管理员（主机侧文件放置） | 全体学生 shell、数据集下载接口 | `backend/app/workspaces.py:129` `safe_shared_path` |
| 2 | 平台登记 | `datasets` / `dataset_files` 表 | 教师/管理员 API | 列表与权限判定 | `backend/app/routers/datasets.py:128`、`:32` `_can_access` |
| 3 | 学生分析 | `shared/...` → `users/student_NNN/workspace` | 学生 shell（`cp`/软链/流式读取） | 学生自己 | `backend/app/workspaces.py:84` 写入 `.bashrc` 接入共享环境 |
| 4 | 平台浏览/上传 | `users/student_NNN/**` | 学生上传接口 | 工作区树/下载接口 | `backend/app/routers/workspaces.py:121`（写）、`:28`（读） |
| 5 | 作业产出 | `users/student_NNN/results` → `submissions/student_<uid8>/<sub_id>` | 学生（客户端提交） | 教师批阅接口 | `backend/app/routers/submissions.py:91` |
| 6 | 批阅回流 | `submissions/...` → 浏览器下载 | — | 教师/管理员 | `backend/app/routers/submissions.py:154` |
| 7 | 环境接入 | `shared/mamba/envs/bioinfo-base` → shell `PATH`/`CONDA_PREFIX` | 环境变量注入 | `bash -i` 子进程 | `backend/app/terminal.py:187-195`、`backend/app/pty_agent.py:104` |

关键约束：共享区四个目录在**业务代码中只读**——唯一进入点是 `safe_shared_path()`（`backend/app/workspaces.py:129`，仅用于下载），平台没有任何写共享区的 API；数据集的元数据入库与文件实际投放是分离的两步（`routers/datasets.py:128` 只登记 `path`，不复制文件）。学生工作区与提交目录属主为 `bioinfo`，属同一 Unix 账号，目录隔离是**组织性隔离而非操作系统级安全边界**（`backend/app/workspaces.py:1-6` 已明示）。

---

## 5. 请求时序

### 5.1 一次 OIDC 登录

| # | 动作 | 位置 |
| --- | --- | --- |
| 1 | 浏览器 `GET /api/v1/auth/login`（经 nginx `:62` 命中 `bioinfo_login` 限流区 `30r/m`，`bioinfo.conf:16,63`） | `backend/app/routers/auth.py:101` |
| 2 | 生成 `state`（`secrets.token_urlsafe(24)`）与 PKCE `verifier/challenge`（S256） | `routers/auth.py:102-103`、`backend/app/oidc.py:67` |
| 3 | 按当前同源入口拼接门户 OIDC 授权地址：`client_id`、`response_type=code`、`scope=openid profile email groups`、`state`、`code_challenge`、`nonce` | `backend/app/oidc.py:74` |
| 4 | 302 跳转到 issuer `http(s)://<host>/oidc`；同时下发 `bioinfo_oidc_state` cookie（HMAC-SHA256 签名，内含 `state/verifier/redirect/ts`，TTL 600s） | `routers/auth.py:118-127`、`routers/auth.py:37-59` |
| 5 | 用户在门户完成本地账号认证，门户 OIDC Provider 302 回同源 `/apps/bioinfo/api/v1/auth/callback?code=&state=` | `go-core/internal/httpapi/oidc.go` |
| 6 | 回调校验：读 `bioinfo_oidc_state` cookie → HMAC 比对 + 时间窗 → `state` 字符串相等，任一不过即 400 | `routers/auth.py:130-135` |
| 7 | 用 `verifier` 换 token（`grant_type=authorization_code`），再取 `id_token` | `backend/app/oidc.py:90` |
| 8 | 用 JWKS 验签 `id_token`（RS256/ES256/PS256，校验 `aud`=client_id、`exp`），随后用 access_token 拉 `userinfo` | `backend/app/oidc.py:112`、`:130` |
| 9 | 落库 `users`：以 OIDC `sub` 为 `external_id` 唯一键 upsert，写 `last_login_at`；从 `groups/roles` 解析平台角色（`bioinfo-admin`→administrator 等），无组则降级为 student | `routers/auth.py:62-90`、`backend/app/rbac.py:22-60` |
| 10 | 写 `user_roles`（`granted_by=casdoor`；后台手工授予的额外角色保留） | `backend/app/security.py:171` |
| 11 | 若无 `user_profiles` 行则创建空档案 | `routers/auth.py:93-95` |
| 12 | provision 工作区：分配 `student_<NNN>` slug（数据库序列 `workspace_slug_seq`，并发安全），建 5 个子目录并写入 `.bashrc`（注入 Mamba 环境） | `backend/app/workspaces.py:42-74`、`:84` |
| 13 | 建 `user_sessions` 行：存 `token_hash`（SHA-256）、`csrf_token`、`expires_at`、`ip_address`、`user_agent`，`is_active=true` | `backend/app/security.py:42-62` |
| 14 | 写审计事件 `auth.login`（含 session id、IP、UA） | `routers/auth.py:146`、`backend/app/audit.py:12` |
| 15 | 302 回站内目标（`redirect` 强制以 `/` 开头，防开放重定向），下发 `bioinfo_session`（HttpOnly）与 `bioinfo_csrf`（非 HttpOnly，供双提交）两个 cookie，删除 state cookie | `routers/auth.py:136-152`、`backend/app/security.py:64-88` |
| 16 | 后续写操作携带 `X-CSRF-Token` 头，服务端与 `user_sessions.csrf_token` 常量时间比对 | `backend/app/security.py:146`、`frontend/src/services/api.ts:91` |

会话有效性在每次请求上复核：过期或空闲超时（均 720 分钟）即置 `is_active=false`（`backend/app/security.py:93-118`）。

### 5.2 一次终端 WebSocket 会话

| # | 动作 | 位置 |
| --- | --- | --- |
| 1 | 前端 `POST /api/v1/terminal/sessions`（带 `X-CSRF-Token`），nginx `:51` 转发到终端网关 | `frontend/src/services/api.ts:621`、`bioinfo.conf:51` |
| 2 | 网关校验会话 cookie（`current_user`）与 CSRF；按 `resourceProfile` 取档位 | `backend/app/routers/terminal.py:112-120` |
| 3 | 幂等：若该用户已有 `active` 会话且运行中，直接返回 `reused=true`（多标签页重连） | `routers/terminal.py:125-131` |
| 4 | provision 工作区，取 `workspace/workspace` 作为 cwd | `routers/terminal.py:136`、`backend/app/workspaces.py:42` |
| 5 | 准入检查：活动会话数 < `global_max_active_sessions`（10），否则 503 | `backend/app/terminal.py:164`、`:286` |
| 6 | `pty.openpty()` 得到 master/slave fd，设置窗口尺寸；绑定 unix socket `/run/bioinfo/pty-<sid>.sock` 并 listen | `backend/app/terminal.py:167-180` |
| 7 | 构造受限环境变量：`HOME/PWD`=工作区、`PATH` 前置 Mamba `bin`、`MAMBA_ROOT_PREFIX/CONDA_PREFIX/CONDA_DEFAULT_ENV`；`terminal.py` 内另有 env allowlist 二次过滤 | `backend/app/terminal.py:182-195`、`backend/app/cgroup_helper.py:117` |
| 8 | 终端网关 → 助手：`{"op":"spawn","sid":...,"profile":...,"cwd":...,"sock":...,"env":...}` | `backend/app/terminal.py:82`、`backend/app/cgroup_helper.py:125` |
| 9 | 助手校验：`sid` 正则、档位名必须存在于 root 拥有的 `resource-profiles.json`、`cwd` 必须在 `users_root` 之下、`sock` 必须在 `/run/bioinfo` 且名匹配、env 只保留 allowlist | `backend/app/cgroup_helper.py:96-123`、`/etc/bioinfo-training/resource-profiles.json` |
| 10 | 助手执行 `systemd-run --unit=bioinfo-term-<sid> --slice=bioinfo.slice --property=User=bioinfo --property=WorkingDirectory=... --property=MemoryMax=... --property=CPUQuota=... --property=TasksMax=... --property=KillMode=control-group`，启动 `bioinfo-pty-agent --sock <sock>` | `backend/app/cgroup_helper.py:143-171` |
| 11 | 限额在 `exec` 前即生效，shell 及其所有子进程天然继承（cgroups v2 无竞态窗口） | `backend/app/pty_agent.py:6-9` |
| 12 | 助手回传 `unit/pid/cgroup`，网关在 15s 内 `accept()` pty-agent 连接并用 `SCM_RIGHTS` 传 slave fd | `backend/app/terminal.py:197-218`、`backend/app/terminal.py:335` |
| 13 | pty-agent 收到 fd → `fork()` → 子进程 `setsid()` + `TIOCSCTTY` 建立控制终端 → `dup2` 到 0/1/2 → `execv("/bin/bash", ["bash","-i"])`；父进程 `waitpid` 保持单元存活 | `backend/app/pty_agent.py:67-120` |
| 14 | 用交互式非登录 shell 是刻意选择：Debian `/etc/profile` 会重置 PATH，导致共享 Mamba 环境的 `bin` 丢失 | `backend/app/pty_agent.py:100-104` |
| 15 | 落库 `terminal_sessions`（status/unit_name/cgroup_path/pid/shell/cwd），写审计 `terminal.start` | `routers/terminal.py:145-167` |
| 16 | 前端建立 `ws://<host>/ws/v1/terminal/<session_id>` | `frontend/src/services/api.ts:621-622`、`bioinfo.conf:37` |
| 17 | 网关握手校验：Cookie 中 `bioinfo_session` → 查 `user_sessions` → 校验 `terminal_sessions` 归属当前用户；不通过分别以 4401/4403/4404/4409 关闭 | `backend/app/routers/terminal.py:239-278` |
| 18 | `accept()` 后注册订阅队列，`client_count` 回写数据库 | `routers/terminal.py:280-286` |
| 19 | 数据回传：`_read_loop` 从 master fd 读 → 解码为 `{"type":"output","data":...}` → 广播给所有订阅者 | `backend/app/terminal.py:129-146`、`routers/terminal.py:288-295` |
| 20 | 输入方向：`{"type":"input"}` → `os.write(master_fd)`；`{"type":"resize"}` → `TIOCSWINSZ`；`{"type":"ping"}` → 回 `pong` | `routers/terminal.py:297-308`、`backend/app/terminal.py:268-281` |
| 21 | 停止：`POST /api/v1/terminal/sessions/{id}/stop` → 助手 `systemctl stop` + `reset-failed` → 关 fd、取消读任务、置 `status=stopped` | `routers/terminal.py:187`、`backend/app/terminal.py:251`、`backend/app/cgroup_helper.py:187` |
| 22 | 空闲回收：每 60s 扫描，`last_activity` 超过 60 分钟则停止会话并标记 `exit_reason=idle-timeout`（不删除任何工作区文件） | `backend/app/terminal.py:324`、`backend/app/terminal_app.py:65`、`backend/app/main.py:289` |
| 23 | 服务重启后 `main.py` 启动钩子清理残留的 `bioinfo-term-*` 单元（`stop` + `reset-failed`） | `backend/app/main.py:270-285` |

---

## 6. 技术选型理由

### 6.1 为什么用原生 systemd 而不是 Docker

- **教学形态是“共享大环境 + 少量交互”，不是“应用隔离”**。学生要做的是 `samtools/bwa/blast` 之类的分析，核心资产是 `/srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base` 这一个共享 Mamba 环境（`backend/app/config.py:63`）。容器化会把环境切成每镜像一份的副本，与“所有学生使用同一套受版本管控的环境”的教学目标相反。
- **镜像分发成本不成立**。该环境由 micromamba 安装，体积以 GB 计；每次环境变更都要重建并分发镜像（`docker save/load` 或私有仓库），对单班几十人的教学场景是纯负担。
- **与既有 labspace Docker 栈共存**。宿主上运行 `lab-postgres`、`lab-agentscope`、`lab-qdrant` 等容器；本平台仍使用 systemd 精细控制教学终端，与门户经同源 `/apps/bioinfo/` 和 `/oidc/` 对接，不依赖已下线的 Casdoor。
- **审计与可运维性**。`systemctl status/journalctl` 即可看到每个学生会话对应的 `bioinfo-term-<sid>` 单元、`MemoryCurrent`/`CPUUsageNSec` 会计信息（`cgroup_helper.py:203` `op_metrics`），故障定位路径是“单元 → cgroup → 进程”三跳；容器方案下这些信息分散在 docker/overlayfs/cgroup 三套语义里。

### 6.2 为什么用 systemd-run + 委托单元，而不是在业务进程里直接起 shell

- **限额必须在 exec 之前生效**。`systemd-run --property=MemoryMax/CPUQuota/TasksMax` 让 `bash -i` 及其全部子进程继承同一 cgroup 的 `memory.max`/`cpu.max`/`pids.max`，不存在“先跑起来再限制”的竞态窗口（`backend/app/pty_agent.py:6-9` 明确记录了这一点）。手工 fork + `setrlimit` 做不到对孙进程的有效约束。
- **cgroups v2 委派已就绪**。宿主为 cgroup2（`stat -fc %T /sys/fs/cgroup` = `cgroup2fs`），根 `cgroup.subtree_control` 已委派 `cpu io memory pids`，`bioinfo.slice` 存在且活跃，`systemd` 为 257。
- **回收语义可靠**。`KillMode=control-group` + `TimeoutStopSec=10` 保证 shell 崩溃后整棵进程树被 systemd 收掉，不留孤儿进程；`--slice=bioinfo.slice` 让全部教学会话聚在一个可整体限额/冻结的层级下。
- **业务进程不需要 root**。`bioinfo-api/terminal.service` 均为 `User=bioinfo` 且 `ProtectControlGroups=yes`，无法自行创建 cgroup；因此引入 root 助手，把“建单元”这件事收敛成一个固定操作集的窄接口（`cgroup_helper.py` 只接受 `spawn/stop/status/metrics/list` 五个 op，不接受任意 argv），并强制“只能按名称引用档位、不能下发原始限额值”（`/etc/bioinfo-training/resource-profiles.json` 头注 + `cgroup_helper.py:130-134`）。**这是本方案最重要的安全取舍：宁可多一个 root 进程，也不给 Web 触达的业务进程任何主机管理能力。**

### 6.3 为什么不用 Kubernetes

- 目标是单台 Debian 教学主机（单内网 IP + 端口约定），K8s 的节点编排、调度、Service/Ingress、etcd 带来的是与规模完全不成比例的运维面。
- K8s 的 Pod 隔离依赖 namespace/cgroup 层级与网络插件；本平台要求的是“共享同一 Mamba 环境 + 共享数据只读区 + 单机磁盘配额”，恰好是 Pod 最不擅长表达的场景（`emptyDir`/`hostPath` 反而更贴近）。
- 资源档位只有两档（`standard` 1C/1.5G/256 任务、`advanced` 2C/3G/512 任务，见 `resource-profiles.json`），用 cgroup v2 的 `cpu.max`/`memory.max`/`pids.max` 三元组即可精确表达，无需调度器。
- 成本上还要叠加：镜像仓库、etcd 备份、证书轮换、Ingress 限流与本方案里已由 nginx `limit_req_zone` 解决的问题（`bioinfo.conf:15-16`）。

### 6.4 为什么不用 JupyterHub

- JupyterHub 的核心价值是“每用户一个独立环境/内核的 Notebook 服务”，与本平台“全班级共享一套固定生信环境、围着实验步骤作业”的模型相冲突；每用户独立 env 会让 `blast/samtools` 版本在班级内漂移，直接破坏实验的可复现性。
- JupyterHub 的 k8s 模式继承了上一节的全部成本；其单主机模式（spawner）同样要自己实现 cgroup 限额、磁盘配额、会话回收与审计，而这四项本平台已经用 systemd 单元 + `audit_events` 表落地（`backend/app/audit.py:12`、各路由的 `record(...)` 调用）。
- JupyterHub Hub 自带认证，与标准 OIDC 集成的价值有限；本平台通过门户 OIDC + 组→角色映射（`backend/app/rbac.py:22-41`）覆盖“学生/助教/教师/管理员”的教学角色模型。
- JupyterHub 不提供真正的 PTY 交互终端。本平台的核心需求是 `bash -i`（断点续跑、`vim`、管道调试），必须自建 PTY 通道。
- 结论：JupyterHub 适合“每人一个 Notebook”，本平台需要“每人一个受限 bash + 共享数据 + 教师批阅”，用 JupyterHub 承载反而要绕开它的核心假设。

### 6.5 已知取舍与当前未实现项

- **GPU**：`resource-profiles.json` 只定义 CPU/内存/任务数，无 `DeviceAllow`/GPU 档位；**当前未实现 GPU 调度**。
- **工作区磁盘配额**：`workspace_quota_bytes` 仅登记在 `resource_profiles` 表（`backend/app/models.py:443`）与 `workspaces.quota_bytes`，代码中未见 `setquota`/project quota 调用；**当前未实现文件系统级配额强制**，用量统计只做只读扫描（`backend/app/workspaces.py:132` `dir_usage`）。
- **总容量准入**：`global_reserved_memory_mb`/`global_total_memory_mb`/`global_total_cpus` 只在 `/api/v1/terminal/capacity` 中对外上报（`routers/terminal.py:221-234`），真正生效的准入条件只有“活动会话数 < 10”；`TerminalManager.create_session` 预留了 `admission_check` 钩子但路由层未传入——**当前未实现按内存/CPU 总量拒绝新会话**。
- **终端服务为单 worker**：水平扩展能力有限，是 `--workers 1` 与内存态会话表共同决定的刻意取舍；多副本需要把会话态外置（Redis/数据库），当前未实现。
- **口令与密钥**：数据库口令、OIDC 客户端密钥、state 签名密钥只存在于 `/etc/bioinfo-training/platform.env`（权限受限），代码与本文档均不承载；`oidc_state_secret` 若使用默认值 `change-me-insecure`（`backend/app/config.py:43`）则 state 校验强度不足，部署时必须覆盖。
