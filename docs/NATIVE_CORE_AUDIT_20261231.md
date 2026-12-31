# LabSpace 自研核心边界审计（2026-12-31）

目标不是把成熟的密码学、数据库、科研格式解析或 UI 基础库重新实现，而是让实验室业务的权限、数据、算法契约和交互入口归 LabSpace 所有。以下按当前仓库入口与调用链核对，不代表已在用户生产机验收。

| 领域 | 本仓库原生实现 | 仍依赖、兼容或集成 | 处置理由 |
|---|---|---|---|
| 身份、文件和 ACL | Go `internal/session`、`oidc`、`labfiles`、`fileaudit`；Python 门户业务 | 旧 Casdoor 数据库的账号表、PostgreSQL；文件真实落盘/NAS | 已自研身份、访问判定与文件/目录版本、审计；不再嵌第三方网盘作为主要入口。真实 NAS 与历史数据迁移须单独验收。 |
| 多维表格 | `backend/app/datatable`、`frontend/src/pages/datatable`、dt_* 表 | PostgreSQL、AntD Table/日期/表单基础控件 | Baserow 外部业务引擎已替代；五视图、筛选、排序、权限、分页由本仓库实现。 |
| 质粒与序列 | `backend/app/biotools.py`、`frontend/src/components/bio`、原生 SVG/视图与序列工作流 | Biopython、scikit-bio、公共生物学数据、Primer3 | 质粒工作台借鉴 tg-oss 的工作流方法，自研状态与交互；格式解析与已验证科学算法依然使用可靠基础库。没有把 tg-oss 编辑器嵌进门户。 |
| 基因组浏览 | `go-core/internal/labfiles` 原生 FASTA 索引与窗口读取，统一 /genome-browser | JBrowse 兼容模式；复杂注释、BAM/VCF/BigWig 等成熟轨道能力 | 公共/个人参考选择、原生序列视图和跨模块联动优先。复杂轨道先保兼容，不丢原文件或伪称全替代。 |
| 流程图设计 | 本仓库 `components/diagrams` 原生 SVG 节点、连线、拖动、编辑、撤销重做、模板和可互操作 XML | 仅旧复杂压缩/未知样式文件或用户明确选择时启动本地 draw.io 兼容编辑器 | 新流程图默认不加载 draw.io；严格识别本项目格式，旧复杂画作不转换或删减，保存与个人文件导出由 LabSpace 管理。 |
| 科研数据绘图 | PlotStudio、实验数据导入/校验、参数、Go 绘图任务、原生预览/联动 | Ant Design Plots 与本地图表/统计相关基础能力 | 业务输入、任务、参数、保存为本地自研；基础图表绘制可复用底层库。 |
| 工作台、组会、课程、权限 | Go workbench、Python meetings/training/datatable、React 各模块 | PostgreSQL、NAS 与教学容器 | 课程目标、交互练习、反馈、进度、评价、分类、共享及联动为本仓库业务逻辑。 |
| 科研助手 | LabSpace 权限适配、原生 model relay、配额/审计、身份签名、个人配置、MCP 业务工具 | AgentScope 2.0.12 原生 Agent Service、Qdrant、Magpie、可选第三方技能/MCP | 用户明确选择 AgentScope 核心，保留它的原生会话、工具、工作流、记忆和 RAG；不另写山寨 Agent 引擎或把通用终端权限暴露给科研助手。第三方扩展由管理员批准，老扩展部署前审查。 |
| PDF、Office、LaTeX、翻译 | 门户编辑/预览/任务/权限及服务 API | pdf.js、python-docx/openpyxl/pypdf、TeX Live、Stirling/PDF 工具后端、翻译服务 | 保留成熟格式生态，门户控制文件路径/授权/任务。不要自己实现不可靠 PDF 或 LaTeX 内核。 |
| 备份 | 编排脚本、校验、共享锁、保留策略、状态与恢复点保护 | restic 加密内容寻址去重、PostgreSQL 逻辑导出 | 自行编写去重加密库会显著增加恢复损坏风险；合理复用可靠引擎，实测同内容块复用和恢复。 |
| 工作台之外的集成 | 服务目录、SSO、同源代理、用户隔离 | Draw.io 复杂图形兼容入口，SnapOtter 文档工坊、Jupyter/SSH/R、外部论文检索和公共数据库，Linux 命令资料 | 老作品和成熟交互不能贸然作废；优先自研入口/核心状态，底层计算、格式、公共资料和兼容工具按需要保留。逐项替代必须具备格式保真、权限、迁移和真实交互验收。 |

## 开源合规和升级原则

- 保留 React、Ant Design、Vite、Go、Python、SQLAlchemy、PostgreSQL、科学算法和加密/网络协议等通用底层依赖。业务实现避免绑定其他一体化 SaaS 或外部编辑器的内部数据契约。
- 不复制第三方项目的受限制源代码；采用官方公开接口、独立数据模型、自研交互和可验证的科学算法。保留依赖自身许可证和声明。已有字体仅在其授权范围内使用，不擅自拆分或再发行改造文件。
- 后续迁移复杂编辑器/轨道/格式应对真实旧数据建立只读 fixture，验证无损导出和恢复，保留受控兼容入口直到验证达到同等功能与准确性。
- 没有读取、修改或删除真实学生、科研、组会、NAS、生产数据库或备份。本地临时数据回归与 GitHub CI 不等同于生产部署验收。

## 关联交付

[绘图与基因组工作台](SCIENTIFIC_WORKSPACE_REVIEW_20261231.md) ·
[多维表格、文件权限与外观](DATA_VIEWS_APPEARANCE_REVIEW_20261231.md) ·
[组会同步与备份](MEETINGS_BACKUP_REVIEW_20261231.md) ·
[AgentScope 个人模型与安全边界](AGENTSCOPE.md) ·
[原生流程图设计](NATIVE_DIAGRAM_REVIEW_20261231.md)
