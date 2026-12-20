# SECURITY.md

## 1. 已落实的措施

| 项 | 做法 |
| --- | --- |
| 统一身份源 | 门户自有认证：bcrypt 口令校验 + 自签会话；Go OIDC Provider 为内网服务签发 RS256 id_token |
| 会话 | 自签 HS256 JWT，HttpOnly + SameSite=Lax Cookie，8 小时过期；密钥在 `/opt/labspace/deploy/.env`（0600） |
| CSRF | 双提交令牌（`labspace_csrf` Cookie + `X-CSRF-Token` 头），并校验 `Origin` 白名单 |
| OIDC | 授权码 + PKCE(S256)；校验 id_token 签名（JWKS）、iss、aud、exp、nonce；code 一次性 |
| 前端密钥 | 前端不含任何 secret；Client Secret 只在后端 |
| 端口暴露 | 所有容器端口只发布到 127.0.0.1；对外仅 Nginx 80（内网） |
| Podman（rootful 5.4） | 编排统一设 `no-new-privileges`；按镜像 `cap_drop: ALL` 最小加回；`read_only` + tmpfs、mem/pids 限制、journald 日志轮转 |
| 容器 Socket | Podman socket 只给宿主机沙箱执行器（`ops/sandbox-runner.py`），未挂载给业务容器 |
| 数据访问 | LabSpace 后端只读/写挂载 `/srv/lab/users`（用户目录），路径白名单化后再落盘 |
| 路径穿越 | 绘图保存路径 realpath 校验必须在目标目录内；文件名白名单；隐藏文件与 `..` 拒绝 |
| 内容注入 | 拒绝 `<!DOCTYPE` / `<!ENTITY` / `<script>` / `javascript:`；上游文本标注“不可信内容” |
| iframe | draw.io 嵌入仅在反代层移除上游 X-Frame-Options（不改第三方源码），postMessage 严格校验 origin + source |
| 后端鉴权 | 每个 API 独立校验；管理接口需 `lab-admin`；未登录 401、角色不足 403 |
| 密码存储 | 账号库使用 bcrypt；口令清单 0600 且不在仓库；Casdoor 容器已下线、数据库保留 |
| 日志 | 容器 json-file 轮转（10MB×3 / 20MB×5）；审计日志不含口令与令牌 |

## 2. 已知风险（必须由实验室决策）

| 风险 | 说明 | 建议 |
| --- | --- | --- |
| **HTTP 明文传输** | 当前仅 80 端口 HTTP，OIDC 授权码与 Cookie 在内网链路上是明文 | **实验室决策：内网可信网络，不部署 HTTPS**（无中间人场景）。风险记录在此：若将来接入访客 Wi-Fi、跨网段或经任何不可信链路，需补内网 CA 的 443 端口 |
| 客户端 DNS 未接入 | 未把 DNS 指向 192.0.2.10 的客户端无法解析 `192.0.2.10 + 端口` 入口 | 在路由器/DHCP 下发 DNS，或用 `http://192.0.2.10/` 兜底 |
| ~~宿主机无防火墙~~ | nftables `labfilter` + `table inet filter`：默认 DROP，放行 lo/established、ICMP、22/80、`podman*` 网桥与 `10.89.0.0/16` 出站、Tailscale | normal 档 LAN 只放行对外入口；strict 档全部走 Tailscale（`ops/lab-firewall-mode.sh`）。**不要用 `flush ruleset`** |
| Open Terminal 共享容器 | 免费版非 per-user 隔离 | 保持仅导师/管理员可用；向学生开放需 per-user 容器或商业许可 |
| 绘图文件属主为服务账号 | 由后端（uid 1000）写入，学生账号通过目录 ACL 访问 | 如需学生写入，应改由 Quantum 侧写或调整 ACL |
| 实验室 IP 段信任 | 防火墙按网段放行 | 物理隔离实验网段 + 交换机 ACL |

## 3. 明确未做

- 未修改第三方源码以绕过安全限制（draw.io 的 X-Frame-Options 只在反代层处理）。
- 未给普通用户开放服务端 Python Functions（`workspace.tools=false`）。
- 未引入第二套账号体系或容器编排能力。
- 未把容器 Socket / 宿主机根目录 / 密钥目录挂载给任何业务容器。

## 4. 自动化权限矩阵（v2026.12.0）

由 `python3 ops/check-permission-matrix.py --markdown` 自动生成并纳入 GitHub Actions CI 门禁：

Scanned **358** FastAPI routes across `backend/app/`:

| 角色级别 | 路由数 |
| --- | --- |
| `user` | 291 |
| `lab-admin` | 34 |
| `public` | 13 |
| `user|service` | 8 |
| `optional-user` | 6 |
| `lab-superadmin` | 5 |
| `lab-teacher` | 1 |

写操作 CSRF 覆盖（含文档豁免）：**188/191**

### Go 核心服务令牌（`X-Lab-Service-Token`）只读边界

| 前缀 | `service` 身份 | 说明 |
| --- | --- | --- |
| `/v1/services` · `/v1/colors` · `/v1/databases` · `/v1/corpus` · `/v1/portal/search*` · `/v1/catalog` · `/v1/search` · `/v1/platform/manifest` | 仅只读允许 | 公共目录与检索数据 |
| `/v1/files*` · `/v1/workbench*` · `/v1/plot*` · `/v1/favorites*` · `/v1/recent*` · `/v1/knowledge*` · `/v1/images*` · `/v1/secrets*` · `/v1/admin*` · `/v1/platform/routes` | **强制 403 拒绝** | 含用户/租户/管理数据，由 `TestServiceTokenReadOnlySurface` 回归保护 |
| `/v1/snapotter*` | GET 目录允许，非 GET **强制 403 拒绝** | 禁止无主令牌触发文件处理任务 |

## v2026.12.0 极端安全审查与加固记录

1. **CSRF 双提交防混用绕过**：修复 `backend/app/security.py` 中 `verify_csrf` 在同时携带有效会话 Cookie 与伪造 `Authorization: Bearer` 头时误豁免 CSRF 的风险；仅在无会话 Cookie 且携带有效非空 Bearer 令牌时豁免。
2. **JWT 强制 `exp` 声明**：Python 侧 `read_session` 强制 `options={"require": ["exp"]}`，与 `go-core` 保持一致，拒绝无过期时间令牌。
3. **账号纵深权限边界与邮箱防穿越**：`backend/app/accounts.py` 新增 `_enforce_superadmin_boundary`（禁止普通 `lab-admin` 授予/收回或操作 `lab-superadmin` 账号）、`_validate_email`（拒绝 `..`/`/`/`\` 邮箱路径穿越）及 `provision_user` 失败自动回滚 `must_change_password`。
4. **开放重定向控制字符加固**：门户 `_safe_back` 与生信实训平台 `_safe_redirect_target` 统一拒绝反斜杠与 ASCII 控制字符（`\x00-\x1f`/`\x7f`），并捕获非法端口导致的异常。
5. **生信实训平台写路由 CSRF 全覆盖**：为 `POST /logout` 与 `POST /sessions/{session_id}/resize` 补齐 `require_csrf`，并在 `require_csrf` 增加 `Origin` 白名单校验。
6. **企业微信外发 SSRF 防护**：`backend/app/wecom.py` 严格限定 Webhook 仅允许 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`。

## 企业微信、多维表格与文件分享专项加固（v2026.12.0）
- **企业微信 SSRF 与防泄漏**：`PUT /api/admin/wecom` 与所有 Webhook 发送入口统一经 `validate_webhook_url` 白名单校验，仅放行 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`；群消息发送前统一经 `redact_sensitive_text` 过滤 JWT、PostgreSQL DSN 与私钥块；`corpSecret`/`botSecret` 读取接口仅返回 `****`。
- **多维表格导出安全**：`export_rows`（CSV）与 `export_excel`（`.xlsx`）统一通过 `sanitize_export_cell` 拦截 `=`, `+`, `-`, `@`, `\t`, `\r` 开头的公式注入载荷（保留合法负数与科学计数法），并通过 `safe_sheet_title` 过滤 `openpyxl` 禁用字符。
- **个人文件分享边界**：`labfiles.Registry.SetPersonalShare` 通过 `filepath.EvalSymlinks` 阻止将指向个人主目录之外的符号链接分享给其他用户，并限制单次分享最多 100 名接收方；下载响应头 `contentDisposition` 过滤 `"`, `\`, `;`, `\r`, `\n`。
