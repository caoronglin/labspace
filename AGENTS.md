# AGENTS.md — 实验室平台代理工作指南

面向在本仓库执行开发、部署与运维的 AI 代理与工程师。记录**当前真实运行形态**，
避免按过期假设操作。

## 1. 运行形态

| 维度 | 现状 |
| --- | --- |
| 容器引擎 | **Podman 5.4 rootful**（生产已切换），编排 `podman-compose` |
| 运行身份 | `labstack` 账号负责编排；容器内进程以 `user:` 指定的非 root 用户运行 |
| 存储 | `/var/lib/containers/storage`（rootful）；数据 bind mount 到 `/srv` |
| 数据盘 | `/srv/labdata`（业务数据）、`/srv/lab`（实验室文件树） |
| 入口 | Nginx（宿主机 `:80`），所有内部服务只绑回环 |
| 源码 | `/opt/labspace`（门户）、`/opt/labstack/services/*`（其余服务） |

### 目录结构

```
/opt/labspace/                  门户主仓（React + FastAPI + Go 核心）
/opt/labstack/
├── compose/labstack.yaml       全部容器的编排（唯一入口）
├── compose/labstack.env        编排用环境变量（0600，labstack 所有）
└── services/                    各独立服务源码与数据
    ├── core/                   PostgreSQL(pgvector) + 初始化脚本
    ├── search/                 SearXNG 配置
    ├── snapotter/              文件工坊
    ├── research-api/           科研 API / MCP
    ├── docparse/              Tika 编排
    ├── bioinfo-training/      生信实训平台
    ├── primer/                引物设计
    ├── rag/                   检索增强服务
    ├── apptainer/             Apptainer 运行环境
    └── oikb/                  课程包
```

## 2. 常用命令

```bash
# 栈管理（推荐入口，内部已切到专用账号）
ops/labstack.sh up            # 启动
ops/labstack.sh ps            # 状态
ops/labstack.sh logs backend  # 日志
ops/labstack.sh down          # 停止

# 直接调用编排
cd /opt/labstack/compose && podman-compose --env-file labstack.env -f labstack.yaml ps

# 第三方镜像离线导入（Docker Hub 在本机不通）
ops/labstack.sh pull <image>
```

## 3. 硬约束

- **生产用 Podman**：日常操作走 `ops/labstack.sh`；Docker 仅剩另一项目的测试容器。
- **Podman 必须是 rootful**：`/srv/lab` 的 ACL 按宿主机 uid 授权，
  rootless 会把容器内 uid 映射到 subuid（300000+），既有权限全部失效。
- **不要在容器里改宿主机文件**：数据一律落到 `/srv/labdata` 或 `/srv/lab` 的 bind mount。
- **不要把密钥写进仓库**：真实凭据只在 `deploy/.env`（0600）与 `compose/labstack.env`（0600）。
- **端口只绑回环**：除 Nginx 外，任何服务不得监听 `0.0.0.0`。
- **Go 核心零依赖**：保持 `GOPROXY=off`、无 `go.sum`、只用标准库。
- **e2e 凭据**：运行前 `source /etc/labspace/e2e-accounts.env`，不要回显口令。

## 4. 容器合并原则

相同依赖的服务**共用同一个镜像与基础层**，能同容器跑两个进程的就不要开两个容器：

| 合并项 | 说明 |
| --- | --- |
| 门户后端 + SSH/SFTP 网关 | 同一 `lab/labspace-backend` 镜像，两个 uvicorn 进程（8080 / 8081） |
| 科研 API + 科研 MCP | 同一 `lab/research-api` 镜像，两个进程（8000 / 8001） |
| SearXNG + Valkey | 同一容器，Valkey 只监听回环供限流器使用 |
| SnapOtter + 内部 Postgres/Redis | 同一容器，数据库仅供其自身使用 |

依赖差异大的（科学计算栈、TeX Live、LibreOffice）才单独成镜像。

## 5. 验证顺序

1. 单元/接口：`backend/.venv/bin/python -m pytest`、`go-core` 下 `GOPROXY=off go test ./...`
2. 前端：`cd frontend && pnpm build` 与 `pnpm exec antd lint <file>`
3. 部署后：容器健康、`curl` 回环健康端点、Nginx `nginx -t`
4. 浏览器回归：`cd e2e && source /etc/labspace/e2e-accounts.env && ./run-regression.sh <script>`

## 6. Podman 迁移状态（已完成主体，剩两处待修）

已完成：
- Podman 5.4 + podman-compose 已安装；镜像已全部导入 rootful Podman 存储。
- 编排 `/opt/labstack/compose/labstack.yaml` 已写好（17 个容器，含合并项）。
- 运维脚本 `ops/labstack.sh`、`ops/podman-cutover.sh`、`ops/rollback-to-docker.sh` 已就绪。
- 数据目录属主、`dnsmasq` 监听范围已调整为兼容 Podman。

已解决的阻塞点：
1. **容器 DNS**：根因是 nftables `labfilter` 只放行 `br-*`/`veth*`，
   Podman 的网桥叫 `podman1`，容器到网关的 DNS 被丢弃。
   已在 `/etc/nftables.conf` 与 `ops/nftables/*.nft` 增加 `iifname "podman*" accept`。
2. **dnsmasq 端口冲突**：曾占用 `0.0.0.0:53`，已收窄到 `127.0.0.1` 与内网 IP，
   让出 `10.89.0.1:53` 给 aardvark-dns。
3. **gosu 卡死**：Postgres/Redis 官方镜像在 Podman 下 `gosu` 100% CPU 不返回；
   编排里用 `user: "999:999"` 规避（entrypoint 检测到已是目标用户即跳过切换）。

已完成切换：生产容器由 Podman 运行，门户/SSH/生信/Agent/搜索/PDF/邮件/多维表格 均正常。

全栈验收（Podman 17 个容器）：
门户首页/登录页/门户API/SSH网关/生信/AgentScope/搜索/文件工坊/PDF/邮件 均 200，
多维表格 200，biotools 经门户代理 401（未登录，正常）。

迁移踩坑与规避（都已在编排中固化）：
1. **nftables**：`table inet filter` 的 forward 是 `policy drop`，只放行 `br-*`/`veth*`；
   Podman 网桥叫 `podman1`，必须显式放行 input 与 forward，否则容器间 DNS/TCP 全断。
2. **pod 模式**：`podman-compose` 默认 `--pod`，同 pod 内容器仍有独立 IP 但互不可达；
   统一用 `--in-pod=false`。
3. **gosu 卡死**：Postgres/Redis/SnapOtter 的 entrypoint 用 gosu 降权，Podman 下 100% CPU 不返回；
   全部用 `user:` 直接指定镜像内 uid（pgvector 999、alpine postgres 70、redis 999:1000、snapotter 999）。
4. **dnsmasq 占 53**：收窄到 `127.0.0.1` 与内网 IP，让出 `10.89.0.1:53`。
6. **healthcheck 转义**：`podman-compose 1.3.0` 会把 `test` 数组转义坏，
   biotools/latex 显示 unhealthy 但服务正常；以容器内探测为准。
7. **宿主机服务地址**：容器访问宿主机服务要用 Podman 网关 `10.89.0.1`（不是 Docker 的 `10.88.0.1`）；
   LabGo / RAG 已改为监听 `0.0.0.0`（外部访问由 nftables labfilter 限制）。
8. **容器出站到内网**：`table inet filter` 的 forward 白名单必须包含 Podman 网段
   （`lan_net` 已加 `10.89.0.0/16`），否则容器访问模型网关等内网服务会超时。
9. **挂载目录属主**：`/srv/labdata/translate` 必须属主 1000（pdf2zh worker 要写
   `worker.heartbeat`），否则 worker 反复退出。
10. **`podman-compose` 必须 `--in-pod=false`**：1.3.0 默认把服务放进同一 pod，
    同 pod 容器共享网络命名空间会让容器名解析和端口映射互相冲突，**实测整栈断网**。
    `ops/labstack.sh` 已固化该参数，手工执行时也必须带上。
11. **`down` 会中断 Postgres 恢复**：`podman-compose down` 超时后 SIGKILL 掉 postgres，
    下次启动会进 crash recovery 并拒绝连接（`CannotConnectNowError`），
    后端容器此时启动会直接退出。`ops/labstack.sh up` 已内置 `pg_isready` 等待。

## 开机自启

`labstack.service`（oneshot + RemainAfterExit）已 enable，`WantedBy=multi-user.target`，
`ExecStart=/opt/labspace/ops/labstack.sh up`。系统启动后自动拉起全部 17 个容器。

**不要**同时启用 `podman-restart.service`：它只处理 `restart: always`，
本栈用的是 `unless-stopped`，两者并存反而会造成启动顺序竞争。

健康巡检 `lab-health` 不再依赖 compose 的 healthcheck 状态判定
biotools / latex（`podman-compose` 转义 bug 会让它恒为 unhealthy），
改为在容器内请求 `127.0.0.1:8133/health` 与 `:8131/health`。

结论：**生产已切到 rootful Podman**（2026-11-30 完成；17 容器全 Up，
门户/SSH/生信/Agent/搜索/文件工坊/PDF/邮件/多维表格入口均 200）。
`ops/rollback-to-docker.sh` 只作为回滚预案保留，日常不要执行。

## 多维表格

**自研引擎，不依赖任何外部表格服务。** 数据在平台自己的 PostgreSQL
（`labspace` 库的 `dt_*` 表），走门户同源 `/api/datatable/*`。

- 代码：`backend/app/datatable/`（fields / filters / store / service / extras / router）
- 迁移：`backend/migrations/0003_datatable.sql`、`0004_datatable_trash.sql`
- 前端：`frontend/src/services/api-datatable.ts`、`frontend/src/pages/datatable/`、
  `frontend/src/pages/TablePage.tsx`
- 文档：`docs/DATATABLE.md`

硬约束：

1. **取值规范化只能走 `fields.coerce`**。库里不允许出现 "是" / 1 / "true"
   这类同义不同形的值，否则筛选与排序口径立刻失真。
2. **行数据按字段 ID 存，按字段名对外**。改字段名不丢历史数据。
3. **密码字段只存 PBKDF2 摘要**，明文不落库。
4. **权限按工作区成员角色**（admin / editor / viewer）；非成员一律 404，
   不区分「无权限」与「不存在」。
5. **写操作必须进审计**（`service._audit` → `labspace.account_audit`）。
6. **筛选/排序是纯函数**（`filters.py`），不碰数据库，可脱离数据库单测。

## 6.1 宿主机运维代理与 Magpie（2026-12-21）

- **后台任务 / 备份快照删除** 经宿主机 `lab-ops.service`（`ops/ops-agent.py`，root）
  提供，监听 Podman 网桥网关 `10.89.0.1:8111`，`X-Ops-Token` 鉴权；令牌在
  `/etc/labspace/ops-agent.env`（0600）。单元白名单硬编码，不接受任意 unit。
  门户容器内的 `backend/app/admin_tasks.py` 与 `golink.py` 通过该服务访问 systemd/restic。
- **Magpie 模型网关** 已加入 `/opt/labstack/compose/labstack.yaml`（服务 `magpie`，
  容器 `lab-magpie`，网络别名 `magpie`），数据卷 `/srv/labdata/magpie`（uid 65532）。
  上游供应商 `minimax-cn` 与 gateway key 已写入卷/`labstack.env` + DB `agent_config`；
  `LABSPACE_MAGPIE_ENABLED=true`。管理端探测地址 `http://magpie:3425/v1`。
  （注意：平台 MiniMax 账户余额为 0 时上游返回 402，属账户问题，网关连通性正常。）
- **biotools / latex 的 compose healthcheck 已移除**：`podman-compose 1.3.0` 会把
  test 数组引号转义坏并不断产生失败瞬态 unit；健康探测统一由 `lab-health` 直连容器内
  `:8133/health`、`:8131/health` 完成。
- **引物设计入口**：门户侧栏「科研工具 → 引物设计」、首页快捷入口与质粒工作台快捷操作
  均指向 `/primer`，该路由跳转到同源 `/apps/primer/`（Primer3 Workbench）。

- **Git 异地备份凭据**：`cnb.cool` 远端访问凭证已于 2026-12 过期，`lab-backup` 的 Git LFS 归档推送失败但本地归档保留在 `/var/lib/lab-backup-git/archives`；需重新配置 Git 凭据后才会恢复异地副本（`/admin/backups` 会显示凭据过期提示）。

## 6.2 每日维护与孤儿容器恢复（2026-12-22）

- **`lab-daily-maintenance.service` 必须 `KillMode=process`**：维护脚本会调用
  `labstack.sh up` 创建/重建容器；oneshot 默认 `control-group` 会在脚本退出时
  把 conmon 全部 SIGTERM/SIGKILL，曾导致 portal/postgres/agentscope 掉线、
  Postgres 卡在 shutting down。已写入 `/etc/systemd/system/lab-daily-maintenance.service`。
  若再次出现容器 `running` 但 PID 不存在、`podman rm -f` 报 `conmon exited prematurely`：
  先向该 PID 的 cgroup 写 `cgroup.kill`（或 `kill -9` 容器 init），再 `podman rm -f`
  清理全部 lab-* 容器，最后 `systemctl restart labstack.service` 重建。
- **Stirling 重建必须保留 capabilities**：`labstack.yaml` 的 stirling 服务已补回
  `cap_add: CHOWN, DAC_OVERRIDE, FOWNER, FSETID, SETGID, SETUID` 与安全环境变量；
  否则在 `cap_drop: ALL` 下 root 无法写卷 /tmp，容器会以 `Permission denied` 退出。
- **LabGo 必须在 SnapOtter 就绪后启动**：LabGo 启动时拉取 SnapOtter 工具目录构建
  统一语料；容器刚重建时若端口未起，会以空工具目录启动，导致「PDF 合并」等
  corpus 搜索缺失。已在 `ops/labstack.sh up` 增加 `wait_for_snapotter`，并给
  `labgo.service` 增加 drop-in `After/Wants=labstack.service`；若改了 Go 核心或
  发现语料工具数为 0，`systemctl restart labgo` 即可重建。

- **LaTeX 编译服务 DNS**：`labstack.yaml` 的 `latex` 服务网络别名包含
  `latex-compile`，匹配门户默认 `LABSPACE_LATEX_WORKER=http://latex-compile:8131`；
  重建 latex 容器时必须保留该别名，否则 LaTeX 写作点「编译 PDF」会报
  「编译服务不可用，请稍后重试」。
- **绘图工作台**：`ops/plot_worker.py --check` 用 `importlib.util.find_spec` 探测库，
  不再真实 import（否则 `/plot/meta` 首次 2s+，页面先显示裸模板 id/空白预览）；
  文件选择统一走居中的 `Modal`（顶部「选择文件」= 从文件空间选数据；左侧「数据」=
  数据源弹窗：示例/粘贴/上传/从文件空间选择，选择时关闭数据源弹窗避免叠加）。

## 7. 已知限制

- Docker Hub 直连超时；新镜像需 `docker save | podman load` 或配置 registry 镜像，
  再用 `ops/labstack.sh pull` 从本地 Docker 导入到 Podman。
- `podman-compose` 不会自动读编排旁的 `.env`，必须显式 `--env-file`。
- 沙箱执行器（`ops/sandbox-runner.py`）以 root 运行，通过 Podman socket 访问专用账号的镜像库。

## 8. 运维补充（2026-12-20）

- **AppArmor 与 crun hat**：Podman 5.4 / containers-common 0.62.2 生成的
  `containers-default-0.62.2` profile 只允许向同名 profile 发信号，而 crun 1.21 把容器进程放入
  `//&crun` hat，导致 PostgreSQL 恢复/checkpoint 信号被 AppArmor 拒绝（`could not signal for checkpoint: Permission denied`）。
  `/etc/containers/containers.conf` 已固定 `[containers] apparmor_profile = "unconfined"`；
  seccomp、`no-new-privileges`、`cap_drop` 仍生效。**修改后必须重建容器**才生效。
- **podman-compose 1.3.0 的默认值展开 bug**：编排里的 `${VAR:-default}` 不会被展开，
  而会作为字面量写进容器环境变量（曾使 `NCBI_API_KEY=${NCBI_API_KEY:-}` 导致 PubMed 返回 400）。
  编排中请使用 `${VAR}` 并在 `labstack.env` 显式给值（如 `NCBI_API_KEY=`、`AGENTSCOPE_MEMORY=1`）。
- **Primer3 已切换到 Primer3 Workbench v4**：`/opt/labstack/services/primer` 来自
  `caoronglin/primer-workbench`（Go + 内嵌 Primer3 2.6.1 C + 前端），由 systemd
  `primer-workbench.service` 以 `primer` 用户运行在 `127.0.0.1:18097`，数据目录 `/srv/labdata/primer-data`；
  旧 Apptainer Python 服务、SIF 与配置已移除。门户 `/apps/primer/` 与 `:8097` 仍由 Nginx
  `auth_request` 做会话/CSRF 鉴权；新前端已补 `labspace_csrf` 请求头与同源 Origin 放行。
- 当前生产容器数按 `podman ps` 为 16 个（旧文档中的 17 个含已下线的 lab-docling）。

## 8. 平台默认安全与工作台约定（2026-12）

- **传输加密**：Nginx 同时监听 `80` 与 `443`（自签证书 `/etc/nginx/ssl/labspace.{crt,key}`），TLS 1.3 优先协商 `X25519MLKEM768` 后量子混合密钥交换。未强制 HTTP→HTTPS 跳转，以兼容内网 OIDC 回调与 e2e；CSRF Origin 白名单须在 `deploy/.env`、`/opt/labstack/compose/labstack.env`、`/etc/lab-go/labgo.env` 同步包含 http/https 与 loopback。
- **文件去重与权限**：`users` 之外共享源的新上传按 SHA-256 在 `/srv/labdata/labgo/dedup` 建硬链接去重；个人文件不去重。`/api/files/sources` 返回 `writePaths` / `mkdirPaths` / `deletePaths` / `downloadPaths`，前端据此决定上传/新建文件夹/删除/下载；个人共享永不授予 delete，组员共享树学生可上传、48h 内可删、不可下载、不可建目录。
- **跨页互动**：绘图配色、从文件空间选文件（PDF / 文件工坊 / 生信工具 / LaTeX / 绘图数据）均使用弹窗或抽屉，不再整页跳转。
- **个人工作台**：已取消「团队协作 / 实习生绑定」分组，仅保留「日常执行 / 课题规划 / 沉淀复盘」。
- **Plot Studio**：Python 渲染环境位于 `/opt/labplot-venv`（matplotlib/seaborn/pandas/numpy/scipy/matplotlib-venn/ete3/six/pycircos/gseapy/biopython）；`/apps/plot` 302 到 `/plot`。
- **界面层（2026-12，Stellar 风格）**：门户 `frontend/src/styles.css` 与生信 `frontend/src/styles.css` 末尾均有 Stellar 视觉层（氛围底、玻璃顶栏/侧栏/浮层、16–22px 圆角、焦点环、`prefers-reduced-motion` / `prefers-reduced-transparency` 降级）；Primer 在 `shared/styles/theme.css` 同步卡片/背景/入场层。新增页面沿用现有 token 与类，不要另起视觉体系。
- **生信入口**：`/bioinfo` 不再用 iframe 嵌入门户，而是整页跳同源 OIDC 登录入口并保留 `?course=theory|lab`、`?tab=terminal` 深链（`frontend/src/pages/Bioinfo.tsx`）；课程中心/详情/实验列表已改为 Stellar+OJ 式“Hero + 目录 + 模块 Tabs/卡片”，移动端工作区纵向堆叠，管理端系统概览用 `.bio-admin-stat-grid`。
- **门户异步建议**：首页 Hero 搜索建议使用 `ahooks` 的 `useRequest`（250ms 防抖、manual/loading），完整检索仍走 `/search` 的 React Query；其他列表缓存数据保持 React Query，避免混用数据层。
