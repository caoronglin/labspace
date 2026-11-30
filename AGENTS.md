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
5. **Baserow**：需 `init: false`（自带 supervisord）并传 `BASEROW_EXTRA_ALLOWED_HOSTS`。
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

结论：**生产仍跑 Docker**；Podman 切换需在维护窗口完成，并预留回滚
（`ops/rollback-to-docker.sh` 已验证可用）。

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

## 7. 已知限制

- Docker Hub 直连超时；新镜像需先在能联网的机器导出，或用 `ops/labstack.sh pull` 从本地 Docker 库导入。
- Docker Hub 直连超时；新镜像需 `docker save | podman load` 或配置 registry 镜像。
- `podman-compose` 不会自动读编排旁的 `.env`，必须显式 `--env-file`。
- 沙箱执行器（`ops/sandbox-runner.py`）以 root 运行，通过 Podman socket 访问专用账号的镜像库。
