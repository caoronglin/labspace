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
