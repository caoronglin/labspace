# LabSpace 第三方组件原生替换记录（只实现核心功能）

遵循「按契约审计第三方依赖 → 剥离冗余重型包 → 用轻量原生实现只覆盖科研核心场景」原则，本轮对前端重型第三方预览组件与冗余依赖完成了原生替换。

## 1. 替换前后实测对比

| 指标 | 替换前（`@open-file-viewer` 全家桶） | 替换后（LabSpace 原生实现） | 收益 |
| :--- | :---: | :---: | :---: |
| `frontend/dist/assets/` 总大小 | **22 MB** | **7.4 MB** | **-66.4%（减少 14.6 MB）** |
| 构建产物文件数 | **260 个** | **83 个** | **-68.1%（移除 177 个冗余 chunk）** |
| Vite 转换模块数 | **8,328** | **7,136** | **-1,192 个模块** |
| 生产构建耗时 | **8.07 s** | **3.69 s** | **提速 2.19×** |
| Node `util` / `buffer` 兼容告警 | 4 条（`ag-psd` / `safer-buffer`） | **0 条** | 彻底消除 |

## 2. 移除的第三方依赖

- `@open-file-viewer/core` & `@open-file-viewer/react`：原引入 17 个重型插件，携带实验室完全不需要的 3D/CAD/GIS/HEIC/PSD/HLS/邮件解码器（`heic2any`、`aiden0z-pptx-renderer`、`VRMLLoader`、`USDLoader`、`FBXLoader`、`ColladaLoader`、`leaflet`、`hls`、`ag-psd`、`postal-mime`、`UTIF` 等），并附带重复的 `pdf.worker` 与 `mermaid` 包。
- `qrcode.react`：审计全仓无任何引用，直接清除。

## 3. 原生核心实现清单

| 文件 | 职责 | 覆盖的实验室核心能力 |
| :--- | :--- | :--- |
| `frontend/src/services/filePreviewGateway.ts` | 前后端隔离网关 | 统一受鉴权 Blob / ArrayBuffer 拉取、科研格式检测、轻量原生 RFC-4180 CSV/TSV 解析器（含 500 行截断保护） |
| `frontend/src/components/PdfViewer.tsx` | 原生 PDF 阅读器（5.57 kB / gzip 2.69 kB） | 直接基于 `pdfjs-dist` 高分屏 DPR Canvas 渲染，支持上下翻页、页码直达、50%–260% 缩放、下载与干净卸载 |
| `frontend/src/components/OpenFilePreview.tsx` | 原生科研文件预览器 | 覆盖 **PDF / 图片 / CSV-TSV 表格 / 生信与代码文本（FASTA、FASTQ、GFF3、BED、VCF、PDB、XVG、Newick、GenBank、LaTeX、Python 等）/ 音视频**；专有 Office 格式通过 `onUnsupported` 交回服务端原生转换链路 |
| `ops/check-mvu-isolation.py` | 自动化架构守卫 | 将 `OpenFilePreview.tsx` 与 `PdfViewer.tsx` 纳入视图层隔离校验（禁止直接 `fetch`/`cookie`/`sessionStorage`） |

## 4. 保留且不可随意替换的底层依赖

- **UI 与图表**：`antd`、`@ant-design/icons`、`@ant-design/plots`、`@ant-design/x`、`@ant-design/x-markdown`（遵循 Ant Design 6 视觉与交互规范）
- **专业协议内核**：`@xterm/xterm` + `@xterm/addon-fit`（真实 PTY/SSH 终端模拟）、`pdfjs-dist`（PDF 字节码与字体光栅化引擎）、`@tanstack/react-query`（服务端状态缓存）

## 5. 后端容器栈瘦身：原生 PDF 引擎替代外部 `lab-stirling` Java 容器

- **原生后端实现**（`backend/app/pdf_native.py`，挂载于 `/api/pdf-native/*`）：直接基于 `pypdf 6.x` 在门户后端进程内以纯内存 `io.BytesIO` 完成 10 项核心科研 PDF 操作（`merge`、`split`、`split-chapters`、`rotate`、`rearrange`、`remove-pages`、`compress`、`add-password`、`remove-password`、`sanitize`），彻底消除对 1 GB+ 内存占用的 Java/Spring Boot `lab-stirling` 容器的强依赖。
- **安全加固**：全部 10 条写接口强制 `Depends(require_user)` + `Depends(require_csrf)` 双提交校验、50 MB 单文件上限与 `%PDF-` 魔数头校验，不落地任何临时文件。
- **前端隔离接入**：`frontend/src/services/pdfGateway.ts` + `frontend/src/pages/PdfTools.tsx` 切换至 `/api/pdf-native/*`，纳入 `ops/check-mvu-isolation.py` 视图隔离守卫。
- **真实测试验证**：`backend/tests/test_pdf_native.py` 使用 `reportlab` 动态生成真实多页含书签与元数据 PDF，5/5 用例全部通过；全量后端测试 **379 passed, 0 failed**。
