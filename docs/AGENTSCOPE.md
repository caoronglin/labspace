# AgentScope 2.0.12 接入说明

> 状态：**生产运行中**。门户个人助手、知识库、长期记忆、HITL 与能力中心均由 AgentScope 2.0.12 承载；旧 pi 网关已下线。

## 架构

```text
浏览器 → Nginx `/api/agent/*` → 门户后端 → AgentScope 2.0.12（lab-agentscope）
                                      │              │
                                      │              ├─ PostgreSQL 库 agentscope
                                      │              ├─ Qdrant 向量库
                                      │              └─ 每用户工作区 / 长期记忆
                                      └─ 会话、模型白名单、配额、审计、SSE 事件翻译
```

AgentScope 依赖较重且与门户后端的 `httpx` 版本约束不同，因此运行在独立容器中。门户不重复实现 AgentScope 的会话、知识库、工具与工作区栈，只负责鉴权、配额和统一事件契约。

## 组成

| 文件 | 作用 |
| --- | --- |
| `deploy/agentscope/Dockerfile` | 独立运行镜像 |
| `deploy/agentscope/requirements.txt` | 锁定 `agentscope[service,storage-sql,vdb-qdrant,rag,channel]==2.0.12` |
| `deploy/agentscope/app.py` | `create_app` 装配、MCP 工具、身份注入、HITL 权限策略、长期记忆 |
| `deploy/agentscope/lab_mcp_server.py` | 门户业务 MCP 工具，使用签名用户断言回调门户 |
| `deploy/agentscope/lab_access.py` | 个人助手及工作区严格隔离；显式配置的知识库可按角色只读共享 |
| `deploy/nginx/agentscope.conf` | 旧端口指向门户，禁止直接暴露 AgentScope 原始能力 |
| `backend/app/agentscope_adapter.py` | AgentScope 事件 → `ready/delta/tool/done/error` |
| `frontend/src/pages/agent/` | Ant Design X 会话、消息、输入区、HITL 与知识记忆组件 |

## 身份与权限

- 浏览器只调用门户 `/api/agent/*`；门户校验会话、CSRF、角色及配额后，对内部 `X-User-ID` 签发短期 HMAC 证明。原生服务拒绝缺失或伪造证明。旧 8104 端口仅提供门户入口与同源 API 兼容，不直通 native。
- AgentScope 的 `lab_*` MCP 工具使用进程内密钥签发短期用户断言，模型不能指定其它用户。
- 个人助手、工作区、记忆及凭据永不跨用户共享；教师/管理员仅可读取部署环境 `LABSPACE_AGENT_SHARED_KBS` 中显式列出的 `owner_id:knowledge_base_id` 对，默认不共享。角色由实际账号库核验。
- `credential` 资源永不共享；浏览器只收到凭据标签与 ID，不收到模型密钥。门户或角色读取失败时按无共享权限处理（fail closed）。
- 工具确认与 AskUser 走 HITL：前端只展示服务端问题，门户后端重建事件后回传，不允许前端批准任意工具。

## 存储

- PostgreSQL 库 `agentscope`：AgentScope 业务表。
- Qdrant：知识库向量集合，API Key 仅从部署环境注入。
- `/srv/agentscope/workspaces`：每用户工作区与长期记忆。
- `/srv/agentscope/blobs`：知识库文档原件。

## 门户事件契约

| AgentScope 事件 | 门户 SSE |
| --- | --- |
| 会话就绪 | `ready` |
| 文本增量 | `delta` |
| 工具调用 / 结果 | `tool` |
| 人工确认 / AskUser | `confirm` / `ask` |
| 完成 | `done` |
| 错误 | `error` |

AgentScope 原始流与门户翻译流路径不同，前端只依赖统一后的五类事件，不直接耦合上游私有事件形状。

## 运维

```bash
cd /opt/labspace/deploy
ops/labstack.sh up
curl -fsS http://127.0.0.1:8103/healthz
docker exec lab-postgres psql -U labspace -d agentscope -c '\dt'
```

多副本部署前必须把 AgentScope 的建表步骤改为独立迁移，不能依赖两个副本同时执行 `create_tables=True`。


## 自建模型与个人配置

- 用户在“我的 API”中填写 OpenAI Chat Completions 兼容端点。公网仅允许 HTTPS；请求前解析全部 DNS 结果、拒绝回环/链路本地/保留地址和未批准内网、连接固定解析 IP 并保留原 TLS 主机名校验，不跟随重定向或环境代理。
- 内网模型由管理员在后端 `deploy/.env` 中设置 `LABSPACE_AGENT_USER_API_ALLOWED_ORIGINS`，逗号分隔精确 origin（协议、主机、端口，如 `http://ollama.example.internal:11434`）。只允许可信模型服务，不允许门户、AgentScope、DB/向量库、回环及元数据地址。
- 建议配置独立、稳定、高熵的 `LABSPACE_AGENT_USER_API_SECRET`（至少 24 字符，推荐 32 随机字节；在后端 env_file 提供）。若未设置，使用会话密钥域分离派生子密钥。数据库中新密钥以 AES-256-GCM 加密，绑定账户和 API ID；旧明文在本人使用/修改时加密。将此密钥离线保存，不得放入源码或普通数据库备份。丢失/轮换后用户可能需重新录入 API 密钥，并重新绑定旧的 native 凭据。
- AgentScope 使用原生 credential 和 chat_model_config，内部 scoped bearer 中转请求；真实 provider key 不交给 AgentScope 或浏览器。删除配置后旧 bearer 无效；禁用账号时停止接入。更换端点必须重新输入或明确清除旧密钥。
- 自建模型会向个人选择的服务发送本轮对话和工具上下文，不走平台 Magpie 脱敏；界面已明确提示。模型测试只使用固定测试问题，拒绝回显上游错误正文。单进程有用户/全局并发、频率、请求体、响应体、超时和输出 token 上限；多实例部署需共享限额。
- “助手设置”直接更新本人 native AgentScope 的名称与 system prompt；不能提升权限。更换模型创建新会话，旧对话可读。已存在的 native 会话用原生 PATCH 就地更新凭据，纯本地历史不会被悄悄替换。终端禁止，Read/Glob/Grep 限当前工作区，记忆 Write/Edit 限自己的记忆目录，门户科研工具继续走已验签的身份。
- 升级须同时更新门户、AgentScope 容器与 Nginx 配置。旧直连 API 使用方改用门户 API；在启用旧定时任务/渠道前核对历史 native 凭据、旧第三方 MCP 和工作区；已缓存或存于旧备份的历史明文密钥需要运营者轮换。请在真实部署测试网络/SSO、Qdrant/记忆与额度、未批准第三方组件的安全边界。
- 精确 2.0.12 wheel 的原生 SQLite/loopback 模型 fixture 覆盖签名身份、凭据原位升级、助手配置、会话、真实 Chat Completions 回复、账号隔离和文件路径越界拒绝；不接触线上密钥或数据。

官方契约：[Agent Service 2.0.12](https://docs.agentscope.io/en/versions/2.0.12/deploy/agent-service)。
