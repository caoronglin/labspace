# LabSpace 单仓多模块架构（In-Repo Modular Architecture）

LabSpace 采用**单仓库、多独立模块**设计：所有核心能力均收敛在同一仓库维护（无需跨仓库同步版本与 CI），同时每个模块边界清晰、无反向耦合，既可被 LabSpace 主站直接编排调用，也可单独抽取、编译、测试或嵌入其他科研项目使用。

## 独立可用模块清单

| 模块路径 | 语言 / 运行时 | 独立使用方式 | 核心职责 |
| --- | --- | --- | --- |
| `modules/biotools-engine/` | Go 1.24（零 CGO / 零 JVM） | `cd modules/biotools-engine && go test -race ./...` 或 `go run ./cmd/biotools-server` | 23 项对标 TBtools 的原生并发基因组引擎 + 有界优先级任务队列 |
| `modules/bio-svg-kit/` | TypeScript / React 19 | 直接导入 `CircosSyntenySvg` / `GeneStructureTrackSvg` / `VirtualGelSvg` / `SangerTraceSvg` / `VectorMapEditorCard` | 零第三方图表依赖、明暗主题自适应的 6 大生信 SVG 可视化组件 |
| `modules/mvu-runtime/` | TypeScript / Node.js | `node modules/mvu-runtime/bin/mvu-check.mjs` 或导入 `useMvu` | 严格 MVU 状态机运行时与静态隔离守卫 |
| `modules/magpie-privacy-gateway/` | Python 3.11 | `from magpie_privacy_gateway import redact_text` | 本地零外发 PII 脱敏与提示词注入拦截网关 |
| `go-core/internal/casstore/` & `backend/app/secure_storage.py` | Go / Python | Go `casstore.New(...)` 或 Python `SecureCASStore(...)` + `/api/storage/*` | SHA-256 内容寻址哈希去重、AES-256-GCM 认证加密上传/下载、引用计数垃圾回收（GC）与个人存储配额 |
| `backend/app/permissions.py` | Python 3.11 | `require_permission("files:encrypt")` / `check_resource_acl(...)` | 细粒度 `domain:action` 能力域 RBAC 与资源级 ACL 防越权引擎 |

## 性能与垃圾回收（GC）设计

1. **Go 运行时内存软上限**：`labgo` 启动时自动通过 `runtime/debug.SetMemoryLimit` 绑定内存软上限（默认 512 MiB，可通过 `LABGO_MEM_LIMIT_MB` 调整），避免大文件流式解析或并发队列造成容器 OOM。
2. **内容寻址去重与引用计数 GC**：上传文件按 SHA-256 计算摘要，相同物理内容仅落盘一份；逻辑文件删除仅递减 `ref_count`，由 `POST /api/storage/gc` 原子回收零引用物理块与残留 `.tmp` 临时文件并返回空间回收比（`dedup_ratio`）。
3. **端到端认证加密（AEAD）**：加密上传采用每块独立随机 16 字节盐 + 12 字节随机数 + HKDF-SHA256 派生密钥 + AES-256-GCM，并将 `cas:<sha256>` 绑定为 AAD 防篡改与跨文件重放。
