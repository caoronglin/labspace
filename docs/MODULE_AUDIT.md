# MODULE_AUDIT.md — 全模块审计（2026-12-05）

> 审计对象：`/opt/labspace`，HEAD `0b22527`（工作树干净时开始扫描）。
> 方法：遍历源码 AST 取路由/导入/`Depends` 声明，交叉核对 Nginx、Go `ServeHTTP`
> 分发、前端路由表、现网容器与导出数据；最后跑 `ops/check-route-wiring.py`、
> `ops/check-docs-links.py` 及三端构建/测试。
> **本文是当前状态真源之一**；`TEST.md` / `PLATFORM-ARCHITECTURE.md` /
> `PHASE2_*.md` / `GO_CORE_REPLACEMENT.md` 是历史快照，地址类描述以
> `AGENTS.md` 和本文为准。

## 1. 结论摘要

| 维度 | 结论 |
| --- | --- |
| 功能实现 | 用户可见模块与前端入口一一对应：工作台、文件、SSH、生信、知识库、Agent、LaTeX、绘图、多维表格、组会/课题、翻译、邮件/PDF 均有后端实现与页面；无「只有页面没有接口」的空壳 |
| 路由注册 | 四层注册链完整：Nginx(38 个 location) → FastAPI(34 处 `include_router`，全仓 391 条唯一路由) / LabGo(`ServeHTTP` 前缀分发) → 前端 `AppRoutes`（懒加载 + 历史重定向） |
| 模块导入 | Python 核心枢纽 `security` / `config` / `http` / `golink`；Go 核心枢纽 `corpus` / `labfiles` / `catalog` / `session`；前端枢纽 `services/api.ts`（92 处引用）。无导入环 |
| ACL | 统一身份（门户 HS256 会话）+ 双提交 CSRF + 角色/工作区/owner/文件 scope 四类授权；文件 ACL 显式 deny 优先；已被会话标记强制改密的用户在三端一致拦截 |
| 缺口 | **6 类**：Docker 时代遗留地址与端点映射、`/api/admin/info` 仍读 docker.sock、个别写接口缺 CSRF、Go 三个包未接线、历史 Agent 工作流计划未实现、外部条件未复核。详见 §7 |

## 2. 模块清单与职责

### 2.1 Python 后端（`backend/app/`，77 个 `.py`，约 31.5k 行）

| 领域 | 模块 | 职责 |
| --- | --- | --- |
| 入口/基础设施 | `main.py`、`config.py`、`db.py`、`http.py`、`security.py`、`audit.py`、`account_security.py`、`migrate.py` | FastAPI 装配、会话签发/吊销、CSRF、角色闸门、审计上下文、限流出站 HTTP、版本化迁移 |
| 身份认证 | `routers/auth.py`、`sso.py`、`accounts.py`、`account_security.py` | 登录/回调/改密、`auth_request` 探针、账号 CRUD 与组/文件授权、强制改密标记 |
| 路由拆分 | `routers/{catalog,network,search,docs,drawings,misc,reports,admin,snapotter,deps}.py` | 服务目录/收藏、数据库与嵌入、统一检索、命令与 PDF 翻译、绘图、公告、日报/审计、SnapOtter、共享请求辅助 |
| Agent | `agent.py`、`agentscope_router.py`、`agentscope_adapter.py`、`agentscope_bridge.py`、`debug_api.py`、`decision.py` | AgentScope SSE 会话/HITL/额度/记忆、受控能力代理、事件适配、决策模型回退、诊断 |
| 知识/语料 | `knowledge.py`、`semantic.py`、`modelsvc.py`、`text_extract.py`、`corpus.py`、`searchconfig.py`、`literature_sources.py`、`dailypapers.py`、`preview_inline.py` | 知识库/空间/RAG、向量与重排、取文本、统一语料、检索分类、文献源降级、日报、派生预览 |
| 多维表格 | `datatable/{fields,filters,store,service,router,extras,inventory}.py` | 字段规范化、纯函数筛选排序、PostgreSQL `dt_*` 存取、权限与审计、成员/导入导出/附件/回收站、库存同步 |
| 实验室业务 | `labops.py`、`workbench.py`、`meetings.py`、`lab_shared.py`、`admin_research.py`、`admin_tasks.py`、`admin_research.py` | ELN/库存/流水线/文献/预约/耗材、个人工作台与指派、组会周授权、导师共享目录、课题资料、后台任务视图 |
| 科研工具 | `biotools.py`、`biotools_service.py`、`biotools_proxy.py`、`db_apis.py`、`databases.py`、`genomes.py`、`mt.py`、`weather.py`、`office.py`、`latex.py`、`latex_worker.py`、`docx2latex.py`、`seed_ocr.py`、`uploads.py` | 23 个生信端点（独立容器）、32 个数据库 API、107 条资源目录、JBrowse 动态 FASTA、翻译、天气、Office 编辑、LaTeX 编译、标签 OCR、分块上传 |
| 外部服务桥 | `golink.py`、`catalog.py`、`snapotter.py`、`wecom.py`、`background.py` | Go 核心调用桥（可降级到 Python 兼容实现）、SnapOtter REST 代理、企业微信通知、首页每日图 |

独立 FastAPI 应用：`backend/app/sshgw/{main,manager,security,store,config}.py`（SSH/SFTP 网关，
`:8118`，身份来自 Nginx 注入头）；`biotools_service.py`（生信计算，`:8133`）。
两者不在 `main.py` 的 `include_router` 链里。

### 2.2 Go 核心（`go-core/`，116 个 `.go`，33 个 internal 包）

| 领域 | 包 | 职责 |
| --- | --- | --- |
| 入口/分发 | `cmd/labgo`、`internal/httpapi` | `:8122`，单 `ServeHTTP` 前缀分发；会话/HMAC/服务令牌鉴别；OIDC 与 `/healthz` 在通用鉴权之前 |
| 身份/权限 | `session`、`guard`、`policy`、`oidc` | 门户 JWT 校验 + 吊销缓存 + CSRF；一次性 HMAC 服务调用签名；租户 ACL 参考实现（显式 deny 优先）；最小 OIDC Provider |
| 文件/预览 | `labfiles`、`fileaudit`、`preview` | `/srv/lab` 真实文件树 + scope ACL、共享/回收站/在线编辑、审计、只返回派生元数据的预览 |
| 目录/检索 | `catalog`、`registry`、`platform`、`integrationmap`、`corpus`、`search`、`websearch`、`lifedb`、`commands`、`endpoints` | 服务目录权威源、管理员版本化目录、平台 manifest/路由图、统一语料、SearXNG、公共生物库、命令索引、容器占位地址解析 |
| 业务状态 | `workbench`、`portal`、`plot`、`knowledge`、`imagegen`、`vault`、`lifedb` | 工作台 16 端点、收藏/最近访问、绘图任务、知识入库/检索、图像生成、个人密钥保险箱 |
| 数据库/代理 | `pgwire`、`dbapis`、`snapotter`、`health`、`embed`、`colorlab`、`vault` | 零依赖 PostgreSQL v3 驱动、32 个数据库适配器、SnapOtter 代理、探活缓存、iframe 判定、科研配色 |
| 未接线 | `blast`、`cli`、`downloads` | 只有包与测试，未被 `cmd/labgo` 或 `httpapi` 引用（见 §7） |

### 2.3 前端（`frontend/src/`，182 个 TS/TSX）

`app/`（AuthContext、AppLayout、导航、命令面板）、`routes/`（路由表 + 历史重定向）、
`components/`（文件、workbench、bio、office、acl、绘图等复合组件）、
`pages/`（43 个页面/页面分片，懒加载）、`services/`（`api.ts`、`api-datatable.ts`、
`api-plot.ts`、`api-http.ts`、`agentscope.ts`、`ssh.ts`、`labShared.ts` 等）、
`theme/`、`utils/`。`pages/agent/*`、`pages/datatable/*`、`pages/files/*`、`pages/ssh/*`
是四大页面的拆分目录，不是独立路由。

### 2.4 编排/运维/E2E

- 编排真源：`/opt/labstack/compose/labstack.yaml`（现网 16 个 `container_name`，设计 17 容器：门户+SSH 合并）、
  `labstack.env`（0600）；`ops/labstack.sh` 必须 `--in-pod=false`。
- 本机脚本：`ops/check-route-wiring.py`、`check-docs-links.py`、`ci-*.sh`、`lab-firewall-mode.sh`、
  `backup*.sh`、`sandbox-runner.py` 等。
- E2E：`e2e/` 57 个 `.mjs` + `run-regression.sh`；凭据来自 `/etc/labspace/e2e-accounts.env`（不入库）。

## 3. 功能 → 实现映射

| 功能 | 前端入口 | 后端/服务实现 | 数据/权威源 |
| --- | --- | --- | --- |
| 登录与账号 | `/login`、`/admin/users` | `routers/auth.py`、`accounts.py`、`security.py` | 原 Casdoor PostgreSQL（仅数据） |
| 服务目录/收藏/最近访问 | `/start`、`/services/:id` | Go `catalog`/`portal` + Python `routers/catalog.py` 兼容回退 | `/srv/labdata/labgo/catalog.json`（12 服务 + 3 native） |
| 文件空间 | `/files` | Go `labfiles`（`/api/next/v1/files*`）+ Python `office.py`/`genomes.py` | `/srv/lab` + `/etc/lab-go/acl/labgo-acl.json` |
| SSH/SFTP | `/ssh` | `backend/app/sshgw/*`（:8118）+ Nginx `auth_request` | PostgreSQL `ssh_gateway` schema |
| 生信工具 | `/bio-tools` | `biotools_service.py`（:8133），经 `biotools_proxy.py` 鉴权转发 | 纯计算 + Entrez/BLAST 上游 |
| 数据库目录/真实 API | `/databases` | `databases.py`、`db_apis.py` + Go `dbapis`（32 适配器） | 107 条目录数据 |
| 个人工作台 | `/workbench` | `workbench.py` + Go `workbench`（16 端点） | `labspace.workbench_*` |
| 知识库 / RAG | `/knowledge` | `knowledge.py`、`semantic.py`、Go `knowledge` | PostgreSQL + Qdrant + FlashRAG |
| Agent 助手 | `/agent` | `agent.py` / `agentscope_router.py` → AgentScope 2.0.12（:8103） | AgentScope 容器 + `labspace.agent_*` |
| 多维表格 | `/lab?tab=tables` | `datatable/*`（PostgreSQL 原生，无外部表格服务） | `labspace.dt_*` |
| LaTeX / 绘图 / 翻译 | `/latex`、`/plot`、`/translate` | `latex.py`+`latex_worker.py`、Go `plot`、Python `mt.py`+Go `imagegen` | 文件卷 + 任务表 |
| 组会/课题/共享/种子 | `/meetings`、`/research`、`/shared`、`/seeds` | `meetings.py`、`admin_research.py`、`lab_shared.py`、`datatable/inventory.py` + Go `labfiles` | 目录授权表 + `dt_*` |
| 邮件/PDF/文档工坊 | `/mail`、`/pdf`、`/snapotter` | Nginx 同源反代 + `snapotter.py` / `routers/snapotter.py` | 各容器自身存储 |
| 管理端 | `/admin/*` | `accounts.py`、`admin_tasks.py`、`debug_api.py`、`routers/admin.py` | 审计、备份状态文件 |

## 4. 路由注册链

1. **Nginx**（`deploy/nginx/labspace.conf`，38 个 `location`）：
   - `/api/` → FastAPI；`/api/next/` → LabGo（剥前缀映射 `/v1/`）；
   - `/api/services*`、`/api/corpus*`、`/api/search*`、`/api/files*` → LabGo 优先、Python 兼顶；
   - `/ssh-api/` → `auth_request /_portal_auth` 后注入 `X-User-ID`；`/pdf-api/`、`/mail/`、`/oidc/`、`/genome-api/` 同理或按服务自身策略；
   - `/apps/{drawio,commands,bioinfo,primer}/`、`/jbrowse/` 为同源静态/子应用入口，`/` 为 SPA fallback。
2. **FastAPI**（`backend/app/main.py`）：34 处 `app.include_router`，覆盖 30+ 前缀；全仓 AST 统计
   391 条唯一 `(method, path)`（含 `/v1/*` 兼容别名与两个独立应用）。旧前缀由
   `_mark_deprecated_routes` 打 `Deprecation: true`，`/api/legacy-hit` 记录前端旧链接命中。
3. **LabGo**（`internal/httpapi/httpapi.go`）：单个 `ServeHTTP`，先处理公开
   `/v1/services*`、`/v1/oidc*`，再统一鉴权，然后按前缀分发到 `files`、`workbench`、`plot`、
   `favorites/recent`、`snapotter`、`databases`、`colors`、`corpus`、`portal/search` 及
   精确路径 `catalog/search/platform/manifest/platform/routes/knowledge/images/admin/secrets`。
   管理接口需 `actor.Admin`；`workbench/plot/favorites/recent` 拒绝 `service` 身份。
4. **前端**（`routes/index.tsx`）：`AppRoutes` 懒加载全部页面；`/admin/*` 由 `RequireAdmin` 包裹；
   `LEGACY_REDIRECTS` 集中登记 9 条旧路径（含 `/baserow`、`/translation`），命中即上报。
5. **契约检查**：`python3 ops/check-route-wiring.py` 通过（本次复核 exit 0）。

## 5. 模块导入关系

| 层 | 高入度模块（被引用次数） | 说明 |
| --- | --- | --- |
| Python | `security`(38)、`config`(37)、`http`(11)、`golink`(10)、`routers.deps`(8)、`uploads`/`catalog`/`databases`(5) | 鉴权/配置是横切依赖；`routers/deps.py` 专门为断开 `main ↔ routers` 循环而存在 |
| Go | `corpus`(6)、`labfiles`(5)、`catalog`(4)、`session`/`guard`/`oidc`/`health`/`embed`/`fileaudit`/`colorlab`/`websearch`(3) | `httpapi` 是唯一装配点；`cmd/labgo` 构造各 Service 注入 |
| 前端 | `services/api.ts`(92)、`utils/err.ts`(32)、`theme/tokens.ts`(22)、`components/PageShell.tsx`(20) | api.ts 是中枢；改它的返回结构会波及最多页面 |

说明：Python 路由模块通过 `from . import xxx as xxx_mod` 在 `main.py` 动态挂载，
静态 AST 的“零入边”列表会把它们误判为死代码；不要据此删除。
Go 的 `blast`/`cli`/`downloads` 是真未接线（§7）。

## 6. ACL 与身份边界

| 边界 | 实现 | 规则 |
| --- | --- | --- |
| 会话 | `security.issue_session/read_session` + Go `session.Verifier` | HS256 JWT 共享密钥；`sub`=用户 ID；HttpOnly Cookie `labspace_session`；`lab_auth` 吊销时间按 `iat` 比较，Go 缓存 15 秒 |
| CSRF | `require_csrf` / `session.CheckCSRF` | 双提交 Cookie↔Header + Origin 白名单；Bearer 与服务令牌豁免；Go 对非幂等方法校验 |
| 强制改密 | JWT `pwd_reset` claim + Python 中间件 / Go `pwdResetGate` / Nginx `auth_request` | 三端一致返回 428/403，只放行 `/api/me*`、`/api/auth*`；管理员重置会吊销旧会话 |
| 角色 | `require_user`(266 处)、`require_admin`(32)、`require_superadmin`(4)、`require_teacher`(1)、`require_user_or_service`(8) | 平台管理员管业务；系统管理员额外管运维任务与调试；服务令牌仅公共只读 |
| 文件 | Go `labfiles` + `/etc/lab-go/acl/labgo-acl.json` | 默认拒绝；显式 deny 覆盖 allow 与 admin 绕过；个人 `users` 源只给本人，他人仅凭显式 user scope；组授权无法打开他人家目录 |
| 个人共享 | `SetPersonalShare` | 只认调用者本人家目录；基础 View/Download/Delete，`writable=true` 再加 Modify/Create；旧名单先整体撤销 |
| 多维表格 | `datatable.service.require_role` | admin/editor/viewer；非成员统一 404；写操作进 `labspace.account_audit`；`coerce` 是唯一取值入口 |
| 知识库 | `knowledge.py` | `private` 仅创建者/管理员、`roles` 命中角色组、`public` 所有登录用户；文件入库经 Go ACL 复核 |
| 业务数据 | `labops.py` / `workbench.py` / `latex.py` | 个人数据按 `owner`/`user_id` 隔离；审批限管理员/教师或创建者 |
| SSH | Nginx 注入 `X-User-ID` → `sshgw/security.py` | 服务无第二套登录；目标 IP/端口白名单、DNS 重绑定防护、主机指纹确认、审计 |
| 代理服务 | Nginx `auth_request` + Go HMAC | `/pdf-api/`、`/mail/`、AgentScope 等直连服务由门户会话把关并覆盖注入身份 |

## 7. 缺口、风险与待办

按优先级列出。**本次只做审计与文档更新，未改动功能代码**；标「建议」的修复需单独评审。

### 7.1 P1｜Docker 时代遗留（现网可观察）

| 项 | 证据 | 影响 / 建议 |
| --- | --- | --- |
| Go 调用默认地址仍是 Docker 网桥 | `backend/app/config.py:105` 默认 `http://172.28.0.1:8122`；生产 env 覆盖为 `10.89.0.1` | env 漏配时 Go 回退链路全断。建议把默认改为 Podman 网关或在缺 env 时 fail-fast |
| 部署 env 模板仍有旧网关 | `deploy/.env`（0600）中 `LABSPACE_LABGO_BASE` 仍是 Docker 网关值 | 可能被误用于新机器；以 `compose/labstack.env` 为准，建议同步模板（不要入库真实值） |
| 端点映射同步器失效 | `/usr/local/bin/labgo-endpoint-sync` 查 `lab-research-api`、`lab-docling`；现网实际是 `lab-research`，Docling 已下线；`/srv/labdata/labgo/endpoints.json` 停留在 2026-11-30 的 `10.88.0.x` | Go 侧容器占位地址解析可能指向不存在的 IP。建议把容器名改成 `lab-research`、删除 docling 映射并重建索引 |
| 管理端容器列表为空 | `backend/app/routers/admin.py` 仍检查 `/var/run/docker.sock` 后执行 `docker ps` | Podman 下 `/admin/status` 看不到容器。建议改用 `podman ps`（经受控桥接，不挂 socket 给容器） |

### 7.2 P1｜CSRF 覆盖不一致

- `DELETE /api/admin/backups/{snapshot}` 只有 `require_admin`，没有 `require_csrf`；同模块其它管理员写接口都带 CSRF。**建议补上**，否则管理员在登录态访问恶意页面即可删备份快照。
- `POST /api/biotools/*` 共 19 个纯计算接口需要会话但不需要 CSRF；风险限于跨站触发算力消耗（无状态变更）。若要收紧，可统一加 `require_csrf`，但需同步前端请求头。
- `POST /api/admin/accounts/{name}/access-preview`、`POST /api/legacy-hit` 为只读/埋点，设计上可豁免，记录在此避免后续审计误判。
- SSH/SFTP 网关自身无 CSRF 依赖是**有意的**：Nginx `auth_request` 在非 GET 时已校验 `X-CSRF-Token` 并覆盖注入身份。

### 7.3 P2｜未接线代码 / 未实现计划

- Go `internal/blast`、`internal/cli`、`internal/downloads` 无生产引用（仅自带测试）。BLAST 能力由 Python `/api/biotools/blast` 提供；Go 侧这三包要么接入 `/v1/*`，要么归档，避免被误认为已上线。
- `docs/PHASE2_TASKS.md` B13–B25（科研工作流模型、六类节点、运行状态机、工作流分享与 REST API）仍为 `[ ]`；当前代码只有 Agent 会话/HITL/额度/记忆，**没有 `/api/workflows*`**。若这些能力仍要交付，应另立计划；否则把该文档明确标为已取消的历史方案。
- `golink.py`、`agent.py`、`wecom.py` 等模块头注释仍写 Docker 网桥/Casdoor 身份（历史表述），已在本文纠正，代码注释可后续清理。
- pytest 提示 `Duplicate Operation ID forward_api_biotools__path__delete`：
  `biotools_proxy.py` 用一个 `api_route` 同时承接多方法，OpenAPI 的 operationId 重复。
  不影响路由行为，但消费 OpenAPI 的客户端会混淆，建议拆成按方法的显式装饰器。

### 7.4 P2｜外部条件（需按当前部署复核）

`docs/TASKS.md` 的历史快照列出三项：SiliconFlow 决策模型密钥、知识库生成模型配置、
`student01@local` 测试账号。代码均有降级路径（`enabled:false` / `mode:"retrieval"`），
不影响主流程；启用前要在部署机确认密钥/账号是否存在，不要照抄旧快照。

### 7.5 本次已修复的文档漂移

- `README.md`：rootless → rootful；补 `MODULE_AUDIT.md` 链接。
- `AGENTS.md`：删掉「生产仍跑 Docker」的过期结论，合并重复的镜像导入说明。
- `docs/DEPLOY.md`：删除 Open WebUI/Quantum 入口行；Podman DNS/网关与离线导入说明。
- `docs/ARCHITECTURE.md`：拓扑改为 Podman 容器清单，标注历史图例。
- `docs/SECURITY.md`：Docker 行改为 Podman；防火墙段改为 `labfilter` + `10.89.0.0/16`。
- `docs/TASKS.md`：把 2026-11-09 内容标为历史快照，增加当前状态表。
- `docs/SERVICE_INTEGRATION.md`：`/docparse` 标为已下架的内部能力。
- `docs/GO_CORE_REPLACEMENT.md`、`docs/TEST.md`、`docs/PLATFORM-ARCHITECTURE.md`：
  历史文档补充/确认历史标签与当前地址指引。

## 8. 验证证据

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 路由装饰器绑定 | `python3 ops/check-route-wiring.py` | 通过（exit 0） |
| 文档链接/镜像 digest | `python3 ops/check-docs-links.py` | 通过：32 份文档（本次新增后为 33 份） |
| Python 后端 | `cd backend && .venv/bin/python -m pytest -q` | **324 passed**，41.75s（256 条告警，主要是 Biopython 测试样本的 GenBank locus 提示） |
| Go 核心 | `cd go-core && GOPROXY=off go test ./...` | 全包通过（多数 `ok (cached)`，无失败） |
| 前端 | `cd frontend && pnpm build` | **✓ built in 16.74s**（仅有 chunk >1400 kB 的体积提示） |
| 现网入口 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/<path>` | `/` `/api/health` `/api/next/v1/services` `/apps/bioinfo/` `/pdf` = 200；`/api/auth/check` = 401、`/ssh-api/healthz` `/mail/` = 302（未登录，符合预期） |

> 浏览器回归需在 `e2e/` 下先 `source /etc/labspace/e2e-accounts.env`；本次审计未执行浏览器套件，
> 不对未跑的用例作通过声明。

## 9. 维护约定

1. 新增路由时同时更新：后端 router、前端 `services/*`、`routes/index.tsx` 或导航、本文 §3/§4、CHANGELOG。
2. 改身份/权限时同时检查三端：Python `security.py`、Go `session`/`httpapi`、Nginx `auth_request`。
3. 容器运行时、网关地址与容器名只在 `AGENTS.md` / `compose/labstack.env` 维护，历史文档加历史标签，不就地改数值。
4. 删除“看似无引用”的模块前，先用真实 grep（路由表动态挂载、`cmd/labgo` 构造注入都会骗过静态图）。
