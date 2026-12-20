# 企业微信（WeCom）集成方案与接口契约（v2026.12.0）

本文档基于企业微信官方开发者文档（[服务端开发前必读 `path/90664`](https://developer.work.weixin.qq.com/document/path/90664)、[开发前必读 `path/101805`](https://developer.work.weixin.qq.com/document/path/101805)、[智能机器人长连接 `path/101463`](https://developer.work.weixin.qq.com/document/path/101463)、[群机器人 Webhook `path/99110`](https://developer.work.weixin.qq.com/document/path/99110)、[网页授权登录 `path/91020`](https://developer.work.weixin.qq.com/document/90000/90135/91020)、[日程接口 `path/97724`](https://developer.work.weixin.qq.com/document/path/97724)），定义 LabSpace（D509 科研工作台）与企业微信的集成架构、优先落地能力与安全边界。

## 1. 推荐集成能力矩阵（按实验室投入产出排序）

| 优先级 | 企业微信能力 | 对应 LabSpace 模块 | 是否需要公网 IP | 实现状态 |
|---|---|---|---|---|
| **P0（零门槛立即可用）** | 群机器人 Webhook（`path/99110`） | 每日论文精选、组会汇报提醒、生信实训作业截止、Podman 巡检/备份告警 | **否**（仅出站 HTTPS） | 已实现基础库 `backend/app/wecom.py` |
| **P0（内网 AI 入口）** | 智能机器人 WebSocket 长连接（`path/101463`） | AgentScope 2.0.12 科研助手（支持流式输出 `aibot_respond_msg` 与模板卡片交互） | **否**（主动外连 WebSocket） | 已实现协议帧封装 `backend/app/wecom.py` |
| **P1（定向通知）** | 自建应用消息推送（`/cgi-bin/message/send`） | 账号开通初始密码提醒、导师作业批改反馈、长时间生信任务完成通知 | **否**（需配置企业可信 IP） | 已实现 `WeComAppClient`（含 `access_token` 缓存） |
| **P2（协同日程）** | OA 日程接口（`/cgi-bin/oa/schedule/*`） | 组会排期（`/meetings`）与个人工作台截止日期（`/workbench`）双向同步 | **否**（可信 IP） | 契约预留，按需启用 |
| **P2（身份绑定）** | 网页授权 OAuth / 扫码登录（`path/91020`） | 与门户自建账号库绑定 `wecom_userid`，实现企微客户端内免密打开工作台 | **是**（需回调域名） | 可选增强（主认证仍为门户自建库） |

## 2. 为什么优先选择「智能机器人长连接 + 群机器人 Webhook」

LabSpace 部署在校园内网 / D509 实验室服务器，通常没有固定公网域名或备案回调地址：

1. **群机器人 Webhook**：只需服务器能出站访问 `https://qyapi.weixin.qq.com`，无需配置回调 URL 或消息加解密，5 分钟即可接入每日论文、生信实训提醒与运维巡检。
2. **智能机器人 WebSocket 长连接（`aibot_subscribe`）**：由内网 LabSpace 主动向企业微信发起长连接，无需公网 IP 与加解密即可接收 `@机器人` 消息，并通过 `aibot_respond_msg` (`finish=false -> true`) 将 AgentScope 2.0.12 的 SSE 流式思考与回答实时推回企微对话窗口。

## 3. 安全边界与契约约束

1. **严格防 SSRF**：`wecom.validate_webhook_url()` 仅允许 `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`，禁止自定义端口、非 HTTPS 协议及任意内网/外网主机。
2. **错误判据规范**：严格遵循 `path/90664` 要求，所有响应以 `errcode` 存在且非 `0` 作为失败判据，不依赖 `errmsg` 文本。
3. **Access Token 缓存**：`WeComAppClient` 内置异步锁与 TTL 缓存（提前 300s 刷新），防止高频调用 `gettoken` 触发企业微信频率限制。
4. **敏感信息脱敏**：发往群聊的 Webhook 消息严禁包含用户明文口令、会话 JWT、SSH 私钥或内部数据库 DSN；账号初始密码只允许通过一对一自建应用消息或后台一次性回执弹窗交付。
5. **配置环境变量（写入部署机 `.env`，禁止入库）**：
   - `LABSPACE_WECOM_WEBHOOK_URL`：默认实验室通知群机器人 Webhook
   - `LABSPACE_WECOM_CORP_ID` / `LABSPACE_WECOM_CORP_SECRET` / `LABSPACE_WECOM_AGENT_ID`：自建应用凭据
   - `LABSPACE_WECOM_BOT_ID` / `LABSPACE_WECOM_BOT_SECRET`：智能机器人长连接凭据
