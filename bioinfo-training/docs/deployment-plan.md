# 部署上线方案 —— 生物信息学实习实训平台

> 适用：`bioinfo-training`（原生 Debian 部署，非容器化），同源入口 `http://192.0.2.10/apps/bioinfo/`。
> 配套：`docs/architecture.md`、`docs/component-inventory.md`、`docs/resource-management.md`。
> 所有路径/端口/命令来自 2026-11-02 实机读取；**未实现的功能一律标注「当前未实现/未验证」**。写入类操作请在测试机或维护窗口执行。

## 1. 依赖清单

| 依赖 | 版本 / 路径 | 用途 | 验证 |
| --- | --- | --- | --- |
| 宿主 | Debian 13 / Python 3.11+ | 运行时 | `cat /etc/debian_version` / `python3 -V` |
| Python 包 + venv | `backend/requirements.txt`、`.venv/` | fastapi 0.115.6 / uvicorn 0.34.0 / sqlalchemy 2.0.36 / alembic 1.14.0 / pydantic 2.10.4 / pydantic-settings 2.7.0 / httpx 0.28.1 / PyJWT 2.10.1 / python-multipart 0.0.20 / PyYAML 6.0.2 / psutil 6.1.1 | `pip list` |
| PostgreSQL 17 | `127.0.0.1:5433` | 业务库 `bioinfo` | `psql -p 5433 -d bioinfo -c '\dt'` |
| systemd + cgroup v2 | `257.13-1~deb13u1`、`cgroup2fs` | 托管三单元 / 终端资源隔离 | `systemctl --version`、`stat -fc %T /sys/fs/cgroup` |
| nginx | `bioinfo.conf` → `127.0.0.1:8102` | 内部同源反代 + SPA | `nginx -t` |
| Node.js / pnpm | `frontend/pnpm-lock.yaml` | 前端构建 | `pnpm -v` |
| 门户 OIDC | `http(s)://<host>/oidc` | OIDC 身份源 | `curl -s http://192.0.2.10/oidc/.well-known/openid-configuration` |
| nftables + 共享存储 | `/etc/nftables.conf`、`/srv/labdata`（ext4 `/dev/sdb1`） | 端口放行 / 数据根 | `nft list ruleset`、`findmnt -T /srv/labdata` |

## 2. 分阶段上线步骤

### 阶段 0：系统与依赖

```bash
apt-get update && apt-get install -y python3-venv python3-pip nginx nftables postgresql-client quota
cd /opt/bioinfo-training/backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cd /opt/bioinfo-training/frontend && pnpm install --frozen-lockfile && pnpm build   # 产出 frontend/dist
```

### 阶段 1：数据库初始化

```bash
sudo -u postgres psql -p 5433 -c "CREATE ROLE bioinfo LOGIN PASSWORD '<由管理员现场设置>';" -c "CREATE DATABASE bioinfo OWNER bioinfo;"
install -o root -g bioinfo -m 0640 /dev/null /etc/bioinfo-training/platform.env   # 填 DATABASE_URL / OIDC_* 等，敏感值不入文档
cd /opt/bioinfo-training/backend && set -a && . /etc/bioinfo-training/platform.env && set +a
.venv/bin/alembic upgrade head && .venv/bin/alembic current    # 期望 2d7f4d463fb7 (head)
sudo -u postgres psql -p 5433 -d bioinfo -c '\dt'              # 期望 31 张表
```

- `backend/alembic/versions/` 当前**只有 1 个版本** `2d7f4d463fb7_init.py`（`revision='2d7f4d463fb7'`，`down_revision=None`）；`alembic.ini:5` 注释：URL 由 `env.py:22` 从 `BIOINFO_DATABASE_URL` 读取，ini 里不写死。

### 阶段 2：共享目录与权限

```bash
install -d -o root   -g root   -m 0755 /srv/labdata/bioinfo-training/shared/{raw,reference,annotation,databases}
install -d -o root   -g root   -m 0755 /srv/labdata/bioinfo-training/shared/mamba/envs/bioinfo-base
install -d -o bioinfo -g bioinfo -m 0750 /srv/labdata/bioinfo-training/{users,submissions,cgroups}
install -d -o bioinfo -g bioinfo -m 0750 /srv/labdata/bioinfo-training/system/{logs,backups,metadata}
```

权限语义：`shared/**` 为 root:root 0755（无人可写，只读共享区）；`users/student_NNN`、`submissions`、`system/**` 为 bioinfo:bioinfo 0750（学生/平台可写）；`/run/bioinfo` 为 root:bioinfo 0770（root 助手 + 网关）。学生目录由平台首次进入工作区时自动创建（`app/workspaces.py:42` `provision()`），实测已有 `student_001`..`student_006`。

### 阶段 3：资源档位与 systemd 安装

```bash
# 单元文件与档位文件当前不在仓库 deploy/ 目录（deploy/ 仅含 nginx/bioinfo.conf），
# 以 /etc/systemd/system/ 下的现役文件为准。
install -m 0755 backend/app/cgroup_helper.py /usr/local/bin/bioinfo-cgroup-helper
install -m 0755 backend/app/pty_agent.py    /usr/local/bin/bioinfo-pty-agent
diff /usr/local/bin/bioinfo-cgroup-helper backend/app/cgroup_helper.py   # 应无输出
diff /usr/local/bin/bioinfo-pty-agent    backend/app/pty_agent.py      # 应无输出
systemctl daemon-reload
systemctl enable --now bioinfo-cgroup-helper bioinfo-terminal bioinfo-api && systemctl is-active bioinfo-cgroup-helper bioinfo-terminal bioinfo-api
```

> 单元实际内容以 `/etc/systemd/system/` 下真实文件为准（`User/WorkingDirectory/ExecStart/Restart/限制` 见 `docs/component-inventory.md` 第 3 节）。`bioinfo-api`（8100，2 workers）与 `bioinfo-terminal`（8101，**1 worker**，内存态会话表不可跨进程共享）均以 `User=bioinfo` 运行，`ProtectSystem=strict`、`ProtectHome=yes`、`ProtectKernelTunables=yes`、`ProtectControlGroups=yes`、`NoNewPrivileges=yes`、`ReadWritePaths=/srv/labdata/bioinfo-training /run/bioinfo`，`Restart=always` + `RestartSec=3` + `TimeoutStopSec=20`；`bioinfo-cgroup-helper` 以 `User=root` 运行，`RuntimeDirectory=bioinfo`（0770，`RuntimeDirectoryPreserve=yes`），`Restart=on-failure` + `RestartSec=3`。依赖顺序：helper → terminal → api。

### 阶段 4：nginx

```bash
ln -sf /etc/nginx/sites-available/bioinfo.conf /etc/nginx/sites-enabled/bioinfo.conf
nginx -t && systemctl reload nginx
```

**反代规则要点**（`/etc/nginx/sites-available/bioinfo.conf`）：

| 要点 | 位置 | 说明 |
| --- | --- | --- |
| SPA 托管 | `:25` `root .../frontend/dist` | 需 `try_files $uri $uri/ /index.html`（`:96`） |
| `client_max_body_size 512M` | `:28` | **必须写在 `server` 块内**（写在 `http` 块无效；写在 `location` 内只对该 location 生效；缺失会在上传大文件时返回 413） |
| WebSocket 升级 | `:37` `location /ws/v1/terminal/` | 必须带 `proxy_http_version 1.1` 与 `Upgrade`/`Connection` 头（`map $http_upgrade` 定义在 `:11-14`），否则 101 握手失败 |
| 终端长连接超时 | `:45` `proxy_read_timeout 3600s` / `proxy_send_timeout 3600s` | 默认 60s 会切断空闲终端；配合 `proxy_buffering off` |
| 其它超时 | `:58` 终端 REST `120s`；`:81` API `300s`；`:30` `client_body_timeout 300s` | 大文件上传需与 `client_max_body_size` 配合 |
| 缓存 | `:86` `/assets/` `expires 30d`；`:92` `index.html` 不缓存 | 避免发布后拿到旧壳 |

限流：`:62-63` 登录 `bioinfo_login` burst=10 nodelay；`:73-74` API `bioinfo_api` 20r/s burst=40（防登录风暴与 API 刷压）。

### 阶段 5：门户 OIDC 客户端与组

1. 门户 LabGo OIDC Provider 注册客户端 `bioinfo-training`（配置由门户部署环境管理）。
2. **Redirect URL** = 当前同源入口的 `/apps/bioinfo/api/v1/auth/callback`；LAN/Tailscale 分别使用各自主机。
3. 建组，组名决定平台角色（映射见 `backend/app/rbac.py:20-33`）：`bioinfo-admin`→`administrator`；`bioinfo-instructor`/`bioinfo-teacher`→`instructor`；`bioinfo-ta`/`bioinfo-assistant`→`teaching_assistant`；`bioinfo-student`→`student`；`lab-admin`→`administrator`；`lab-teacher`→`instructor`；`lab-student`→`student`。

4. 用户与口令由门户「统一账号」管理；平台只保存 OIDC `sub` 与角色映射，不保存口令。
5. Casdoor 容器已下线，原账号库仅保留兼容数据，不再作为运行时身份源。

OIDC 实现：`backend/app/oidc.py`（158 行）—— OIDC 发现 → 授权码 + **PKCE(S256)** → token 交换 → **JWKS 验签** → userinfo；授权端点 `app/routers/auth.py`：`GET /login`(`:100`)、`GET /callback`(`:129`)、`POST /logout`(`:155`)、`GET /me`(`:163`)、`GET /csrf`(`:189`)；会话 `backend/app/security.py`（179 行，token 哈希存储 + 双提交 CSRF + 服务端吊销）。

上线前必须核对 `platform.env` 的 `OIDC_ISSUER`、`OIDC_CLIENT_ID`、`OIDC_CLIENT_SECRET`、`OIDC_REDIRECT_URI`、`OIDC_STATE_SECRET` —— **`OIDC_STATE_SECRET` 当前实例仍是占位值，生产前必须替换**（值不写入本文档）。

### 阶段 6：种子数据

```bash
cd /opt/bioinfo-training/backend
set -a && . /etc/bioinfo-training/platform.env && set +a
.venv/bin/python scripts/seed_content.py --dry-run    # 只校验 YAML 与数据库连接，不写入
.venv/bin/python scripts/seed_content.py              # 正式灌入
.venv/bin/python scripts/seed_content.py --reset      # 先清空教学数据再重灌
```

- 参数：`--dry-run`（`:461`）、`--reset`（`:462`）、`--seed-dir`（`:463`，默认 `backend/seed`）；**真源是 YAML**（`backend/seed/{courses,datasets,labs}/*.yaml`，`:32` `SEED_ROOT`），改内容请改 YAML 再重灌，不要直接改库。
- `--reset` 安全边界（`:15-18`、`:391`）：**只清教学表**（courses / course_modules / lessons / labs / assignments / datasets / dataset_files 等），**绝不触碰** `users`、`user_roles`、`user_profiles`、`audit_events`、`user_sessions`。
- 内置数据（实测）：2 门课程（各 2 模块 2 作业）、4 个实验、2 个数据集（5 个文件）。

## 3. 端口占用表

| 端口 | 绑定地址 | 进程 | 职责 | 对外 |
| --- | --- | --- | --- | --- |
| **8102** | `127.0.0.1:8102` | nginx | 内部同源反代：SPA + API + WS | ❌ 仅本机 |
| **8100** | `127.0.0.1:8100` | uvicorn `app.main:app`（2 workers） | 业务 API | ❌ 仅本机 |
| **8101** | `127.0.0.1:8101` | uvicorn `app.terminal_app:app`（1 worker） | 终端网关（WS + 会话管理） | ❌ 仅本机 |
| **5433** | `127.0.0.1:5433` | postgres | 业务库 `bioinfo` | ❌ 仅本机 |

```
浏览器 ──http://192.0.2.10/apps/bioinfo/──▶ 门户 Nginx :80 ──▶ nginx(8102) ─┬─ /                → frontend/dist (SPA)
                                                   ├─ /api/            → 127.0.0.1:8100 → 127.0.0.1:5433 (PG)
                                                   ├─ /api/v1/terminal/→ 127.0.0.1:8101
                                                   └─ /ws/v1/terminal/ → 127.0.0.1:8101 (WebSocket)
浏览器 ──http(s)://<host>/oidc/*──▶ 门户 Nginx → LabGo OIDC Provider
```

## 4. nftables 防火墙

### 4.1 新增对外端口（强制流程）

> ⚠️ **任何新增对外端口必须加入 `/etc/nftables.conf` 的 `svc_ports` 集合**，否则会被 `input` 链 `policy drop` 拦掉（`/etc/nftables.conf:27`、`:44-45`）。

```bash
# 1) 编辑 /etc/nftables.conf:21-24，在 elements 里追加新端口
#    elements = { 80, 8082, 8084, 8086, 8091, 8092 }
nft -c -f /etc/nftables.conf     # 2) 先语法校验（只检查，不加载）
nft -f /etc/nftables.conf       # 3) 确认无报错后再加载
nft list set inet filter svc_ports   # 4) 验证
```

当前对外端口集合以 `/etc/nftables.conf` 为准；生信平台经门户 80 端口的 `/apps/bioinfo/` 同源访问，不单独开放 8102。

放行范围只有 `lan_net`（`192.168.5.0/24`、`172.16.0.0/12`、`10.88.0.0/16`）与 `ts_net`（Tailscale `100.64.0.0/10`）（`:11-19`），**新增端口默认也只对这两段开放**，不要顺手加 `0.0.0.0/0`；`input` 链 `policy drop`（`:27`）、`forward` 链 `policy drop` 但对 Docker 网桥与 Tailscale 放行（`:64-77`）、`output` 链 `policy accept`（`:79`）；放行日志限速 `5/minute`，前缀 `nft-drop`（`:82-83`）。

### 4.2 🚨 严禁 `flush ruleset`

> ## ⛔ 严禁执行 `nft flush ruleset`
>
> **理由**：本机 Docker（`lab-*` 容器，含 `lab-postgres`、`lab-agentscope`、`lab-qdrant`）依赖 Docker 自己写入的 `ip`/`ip6` filter 表里的 `DOCKER`、`DOCKER-USER` 等链。`flush ruleset` 会**清空整个规则集（含所有表的所有链）**，把 Docker 的链一并删除 → 所有容器网络中断（容器网络与数据库连不上），需要重启 Docker daemon 才能重建。
>
> 本文件既有做法正确：`delete table inet filter` + 重新定义 `table inet filter { ... }`（`/etc/nftables.conf:9-10`）——**只重建自己这一张表，保留其它表**。文件 `:7-8` 注释已写明，请沿用。

## 5. 验收清单

| # | 检查项 | 命令 | 期望输出 |
| --- | --- | --- | --- |
| 1 | 三服务在跑 | `systemctl is-active bioinfo-api bioinfo-terminal bioinfo-cgroup-helper` | 三行 `active` |
| 2 | API 健康 | `curl -s http://127.0.0.1:8100/api/v1/health` | `{"status":"ok","database":true,...}` |
| 3 | 终端网关健康 | `curl -s http://127.0.0.1:8101/api/v1/terminal/health` | `{"status":"ok","activeSessions":0,...}` |
| 4 | 对外入口 | `curl -o /dev/null -w '%{http_code}\n' http://192.0.2.10/apps/bioinfo/` | `200` |
| 5 | 端口监听 | `ss -lntp \| grep -E '8100\|8101\|8102\|5433'` | 与第 3 节一致 |
| 6 | OIDC 登录跳转 | `curl -sI http://192.0.2.10/apps/bioinfo/api/v1/auth/login` | `302`，`Location` 指向同源 `/oidc/authorize` |
| 7 | 门户 OIDC discovery | `curl -s http://192.0.2.10/oidc/.well-known/openid-configuration` | JSON 含 `issuer`/`authorization_endpoint`/`jwks_uri` |
| 8 | 取 CSRF | `curl -s http://192.0.2.10/apps/bioinfo/api/v1/auth/csrf -H "Cookie: <会话>"` | JSON 含 `csrfToken` |
| 9 | 工作区创建 | UI 点「进入工作区」；或 `ls -d /srv/labdata/bioinfo-training/users/student_001/{workspace,scripts,results,notebooks,logs}` | 5 个子目录存在，属主 `bioinfo` |
| 10 | 工作区用量 | `curl -s http://127.0.0.1:8100/api/v1/workspaces/me -H "Cookie: <会话>"` | JSON 含 `usage`/`quota` |
| 11 | 终端 WebSocket | UI 进工作区看终端；`ss -tnp \| grep 8101` | 无握手错误；出现 established |
| 12 | cgroup 限额 | `systemctl show bioinfo-term-<sid>.service -p MemoryMax -p CPUQuotaPerSecUSec -p TasksMax` | `MemoryMax=1610612736`(standard)/`3221225472`(advanced)；`TasksMax=256`/`512` |
| 13 | cgroup 文件 | `cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/memory.max` | 同上数值 |
| 14 | 准入上限 | `ls -d /sys/fs/cgroup/bioinfo.slice/bioinfo-term-* \| wc -l` | ≤ 10（`GLOBAL_MAX_ACTIVE_SESSIONS`） |
| 15 | 种子数据行数 | `sudo -u postgres psql -p 5433 -d bioinfo -c "select (select count(*) from courses) c,(select count(*) from course_modules) m,(select count(*) from lessons) l,(select count(*) from labs) lb,(select count(*) from assignments) a,(select count(*) from datasets) d,(select count(*) from dataset_files) df;"` | `c=2, m=4, l=8, lb=4, a=4, d=2, df=5` |
| 16 | 资源档位 | `sudo -u postgres psql -p 5433 -d bioinfo -c "select name,cpu_quota,memory_max,tasks_max from resource_profiles;"` | 2 行（standard / advanced） |
| 17 | 审计有记录 | `sudo -u postgres psql -p 5433 -d bioinfo -c "select count(*) from audit_events;"` | ≥ 1 |
| 18 | 备份存在 | `ls -l /srv/labdata/backups/*/ \| head` | openwebui-db / snapotter / quantum 目录有产物 |
| 19 | nginx 配置 | `nginx -t` | `syntax is ok` / `test is successful` |
| 20 | nftables | `nft list set inet filter svc_ports` | 含门户对外端口 `80` |
| 21 | 磁盘用量 | `df -P /srv/labdata` | 使用率 < 80% |
| 22 | 前端 E2E | `node e2e/ui-smoke.mjs` | 截图落 `e2e/shots/`（现有 12 张） |

## 6. 备份与恢复

### 6.1 现有 `/usr/local/bin/lab-backup` 的覆盖范围

该脚本（4349 字节）配合 `lab-backup.timer`（每日 03:31 触发）备份的是 **labspace 栈**：① `lab-postgres` 容器内的 **casdoor** 与 **labspace** 库 → `/srv/labdata/backups/openwebui-db/*.sql.gz`；② `openwebui` 与 `openwebui_vectors` 库 → 同上；③ `/opt/lab-core-stack/data/open-webui` → `backups/openwebui/`；④ `/opt/lab-quantum` → `backups/quantum/`；⑤ `/opt/lab-snapotter` + snapotter 库 → `backups/snapotter/`。

保留策略 `KEEP_DAYS=14`，日志 `/var/log/lab-backup.log`。注意 **门户身份库在覆盖范围内**，所以 OIDC 用户/组可恢复；原 Casdoor 库仅作历史兼容数据保留。另有 `e2scrub_all.timer`（周日 02:30）做文件系统一致性校验。

### 6.2 生信平台**尚需补齐**的部分（当前未实现）

> **明确标注：以下项目当前「未实现 / 未验证」，上线前必须补齐，否则数据随时可能丢失。**

| 缺口 | 现状 | 建议做法 |
| --- | --- | --- |
| **业务库 `bioinfo` 未被备份** | `lab-backup` 中 `grep bioinfo` 无匹配；`/srv/labdata/backups/` 下无 bioinfo 目录 | 增加 `pg_dump -p 5433 -d bioinfo -Fc` → `/srv/labdata/bioinfo-training/system/backups/bioinfo-<日期>.dump` |
| **学生工作区未备份** | `users/student_*/` 无备份任务 | `rsync --link-dest` 或 tar 到 `system/backups/` |
| **提交物未备份** | `submissions/` 未覆盖 | 同上，单独打包或与工作区合并 |
| **共享 Mamba 环境未备份** | `shared/mamba/envs/bioinfo-base` 未覆盖 | 保存 `environment.yml`/`conda-lock` 而非整目录打包 |
| **平台审计日志未备份** | `system/logs/` 未覆盖 | 加入备份清单 |
| **备份恢复演练** | **当前未实现**（无演练脚本、无定时演练） | 加 `bioinfo-restore-drill.timer` 每月一次 |

### 6.3 恢复演练（手动）

```bash
sudo -u postgres pg_dump -p 5433 -d bioinfo -Fc -f /tmp/restore-drill/bioinfo.dump
sudo -u postgres psql -p 5433 -c "CREATE DATABASE bioinfo_restore_drill;"
sudo -u postgres pg_restore -p 5433 -d bioinfo_restore_drill --clean --if-exists /tmp/restore-drill/bioinfo.dump
sudo -u postgres psql -p 5433 -d bioinfo_restore_drill -c "select count(*) from courses;"
sudo -u postgres psql -p 5433 -d bioinfo -c "select count(*) from courses;"   # 两行应相同
sudo -u postgres psql -p 5433 -c "DROP DATABASE bioinfo_restore_drill;"
```

工作区恢复演练：把备份包解到临时目录，用 `du -sh` 与 `dir_usage`（`app/workspaces.py:135`）读数比对，确认无截断。

## 7. 回滚方案

### 7.1 服务级回滚（分钟级）

```bash
systemctl stop bioinfo-api bioinfo-terminal bioinfo-cgroup-helper     # 先对外网关，再终端，最后助手
# 恢复上一版代码/前端产物：前端把上一次的 frontend/dist 覆盖回原位；
# 后端 git checkout <上一个 tag>（当前 /opt/bioinfo-training 尚非 git 仓库，需依赖手工备份的发布包）
systemctl start bioinfo-cgroup-helper bioinfo-terminal bioinfo-api
systemctl is-active bioinfo-api bioinfo-terminal bioinfo-cgroup-helper && curl -s http://127.0.0.1:8100/api/v1/health
```

- nginx：`cp /etc/nginx/sites-available/bioinfo.conf.bak ... && nginx -t && systemctl reload nginx`（reload 不中断连接）。
- nftables：改回 `/etc/nftables.conf` 后 `nft -c -f` → `nft -f`。**绝不用 `flush ruleset`**（见第 4.2 节）。

### 7.2 数据库迁移回退（**高危**）

> ⚠️ 当前只有 1 个迁移版本（`2d7f4d463fb7_init.py`），且该文件**没有 `downgrade()` 实现**（只定义 `revision`/`down_revision` 与 `upgrade()`）。执行 `alembic downgrade base` 只会把版本号标回去，**不会删表**，数据不会回滚。

1. **优先用数据层回滚，不碰 schema**：误操作后先 `pg_dump -p 5433 -d bioinfo -Fc -f /tmp/bioinfo-before-fix.dump`。
2. **schema 回退仅限新增迁移**：后续新增 `xxx.py`（`down_revision='2d7f4d463fb7'`）且写了 `downgrade()` 时可 `alembic downgrade -1` + `alembic current`；但**必须先在测试库验证** `downgrade()` 不丢数据（生产中 downgrade 通常就是数据丢失）。
3. **破坏性变更（删列、改类型）不做自动回退**：先逻辑备份 → 手工写回滚 SQL → 演练库跑通 → 生产执行。
4. **种子数据回退**：`--reset` 只清教学表并重灌 YAML，**不会**回滚学生作业与提交物（不在种子范围内）；误灌时用 `--reset`，不要 `DROP TABLE`。
5. 该 `downgrade` 从未在本平台执行过（当前只有 initial 版本），**任何回退都应视为「当前未验证」操作**。

### 7.3 终端与 cgroup 的回滚

- 学生会话：`POST /api/v1/terminal/sessions/{id}/stop`（`app/routers/terminal.py:372`）或 `systemctl stop bioinfo-term-<sid>`。
- 残留单元：API 启动钩子 `_cleanup_stale_units()`（`app/main.py:270`）会清理遗留的 `bioinfo-term-*` 单元。
- 助手 socket 异常：`systemctl restart bioinfo-cgroup-helper`（`Restart=on-failure` 会自动拉起）。

## 8. 上线检查表（签核）

- [ ] 备份已执行，且**生信平台自身的备份缺口已补齐**（第 6.2 节）
- [ ] `OIDC_STATE_SECRET` 已替换占位值
- [ ] 三个单元 `systemctl is-active` 全绿
- [ ] `curl http://192.0.2.10/apps/bioinfo/` 返回 200
- [ ] `curl http://127.0.0.1:8100/api/v1/health` 返回 `"database": true`
- [ ] 门户 OIDC 组已建立并映射到平台角色（阶段 5 表）
- [ ] `seed_content.py --dry-run` 无报错，实际灌入后行数与第 5 节第 15 项一致
- [ ] 新增端口已加入 `svc_ports` 且 `nft -c -f` 通过
- [ ] 工作区配额强制**当前未实现**这一事实已向使用方说明（`docs/resource-management.md` 第 5 节）
