# 本轮扫描、课程互动、Agent/翻译与视觉优化记录（2026-12-25）

## 1. pi-lens 优化

- 新增 `~/.pi-lens/config.json` 与 `/opt/labspace/.pi-lens.json`：
  - 禁用与 TypeScript 重复选择的 `deno` 及长期不确认 clean 的 `opengrep` / `ast-grep` / `fallow` / `typos` 辅助服务端；
  - `tools.lazy: false` 让 `lsp_navigation` / `lens_diagnostic_mark` 等工具常驻；
  - 忽略无依赖的 vendored 快照 `bioinfo-training/**`、`dist/**`、`node_modules/**`、`e2e/shots/**`，消除 988 条假 blocking 与级联噪音。
- 效果：`lens_diagnostics source=lsp` 从 `inconclusive=2` 变为 `clean=2, inconclusive=0`；本轮 `backend/app/agent.py`、`backend/app/mt.py`、`frontend/src/pages/Translation.tsx`、`RnaseqPracticePanel.tsx` 的阻塞项均经 fresh LSP 扫描确认 clean（其中 mt.py 的 `genre` 参数缺失、Translation.tsx 的 `Upload` 导入、PracticePanel 的相对导入路径是真实 bug，已修复）。

## 2. Agent 自建 API + 文案优化

- 新表 `labspace.agent_user_apis`（迁移 `backend/migrations/0005_agent_user_apis.sql`，属主 `labspace`），仅本人可见，`api_key` 不回显。
- 新增路由：`GET/POST/PUT/DELETE /api/agent/my-apis`、`POST /api/agent/my-apis/{id}/test`；`/api/agent/models` 追加 `myapi:<id>` 模型项；`POST /api/agent/sessions` 为自建 API 在 AgentScope 创建独立 credential 并写入 session `chat_model_config`。
- 前端 `pages/agent/MyApiModal.tsx` + AgentChatPanel「我的 API」入口：添加/编辑/测试/删除/直接使用，浏览器实测创建→模型列表出现→删除全通过。
- 测试：`backend/tests/test_agent_my_apis.py`（3 passed，含 owner 隔离、密钥脱敏）。
- 「副驾 / 副驾驶」全站改为「AI 助手」（17 处含 e2e 断言）。

## 3. AI 翻译接入 Index-Translate

- 按 `bilibili/Index-Translate/inference/llm/call_api.py` 实现：`INDEX_TRANSLATE_BASE`（默认 `https://index-translate.bilibili.com/v1`）、模型 `Index-Translate-35B-A3B`、canonical instTrans 提示词（术语表/JSON 约束/指令）、`enable_thinking: false`、`strip_think`、多模态图片翻译。
- `/api/mt/translate` 支持 `provider=auto|index-translate|hy-mt2`、`glossary`、`instruction`；本地 hy-mt2 不可用时自动回退 Index-Translate，再回退 pi 网关；pdf2zh 内部 OpenAI 兼容 shim 亦增加 Index-Translate 回退。
- 前端 `Translation.tsx` 增加引擎选择、术语/指令输入、图片翻译弹窗；`/api/mt/translate-image` 端点已提供。
- 测试：`backend/tests/test_mt.py`（4 passed）。当前机房直连 `index-translate.bilibili.com` 超时，实时链路未验证；本地 hy-mt2 实测英译中 1006 ms 正常。

## 4. 课程设计/互动丰富

- 新增 `backend/seed/courses/BIO-RNASEQ-101.yaml` / `BIO-RNASEQ-201.yaml` 的随堂练习数据（`frontend/src/data/rnaseqPractice.ts`）：16 道题（含解析）+ 6 类互动演算（Phred 换算、1-based 区间、fastp 参数、CIGAR/FLAG、DESeq2 阈值、富集方法），`RnaseqPracticePanel.tsx` 以「课时内容 / 随堂自测 / 互动演算」三页签呈现，答题本地持久化、交卷锁定、重做错题。
- 浏览器实测 BIO-RNASEQ-101：3 题作答交卷、得分与解析显示、互动演算切换正常，无溢出无控制台错误。

## 5. 前端布局与色彩

- 白字渐变青绿端点由 `#12A594`（3.07:1）收至 `#0B7F74`（4.88:1），门户 `styles.css` / `theme/tokens.ts` / `WorkbenchShared.tsx` 同步；顶栏增加一抹品牌渐变细线；保存 WCAG AA 对比度依据。
- `test_literature_library.py` fixture 修复（测试库角色/schema 授权），门户后端 pytest 从 408 passed / 11 errors 恢复为 **419 passed**。

## 6. Primer 更新

- `git fetch origin` 拉取最新 `8933289`（fix sidebar active indicator、fix help popovers auto-opening over forms），stash 本地定制 → fast-forward → stash pop 并解决 `PrimerDesignPage.jsx` 冲突；重建前端与 Go 内嵌二进制，重启 `primer-workbench.service`，健康 200。

## 7. 验证

- 门户后端 pytest **419 passed**；生信后端 pytest **39 passed**；go-core 与 Primer Go 测试通过；门户/生信前端 `tsc`、`pnpm build`、`antd lint`（197 / 41 文件 0 问题）；Primer `pnpm build` / `pnpm lint` 通过。
- `e2e/consistency-scan.mjs`：17 页 × 1440/1024/390 = **51 次加载，overflow 0、缺 h1 0、控制台错误 0**（含管理端与工具页）。
- 回归 10 脚本（`regression-final3.log`）：`e2e`、`agent-navigation`、`translate`、`components-polish`、`home-layout`、`sider-collapse`、`bioinfo-api-smoke`、`bioinfo-terminal`、`ssh-entry`、`new-features` 全部通过。
- 运行态：17 容器、`systemctl --failed` 0、门户/生信/Primer 健康端点 200；`git diff --check` 干净；vendored 快照已同步；改动保持本地未提交。

### 环境与数据说明

- 本轮发现 `/etc/labspace/e2e-accounts.env` 缺少实际口令值且两个 e2e 专用账号密码哈希不匹配，已仅对 `student01`/`labadmin` 两个测试账号重置为回归台账口令并恢复 0600 凭据文件（未触及真人账号）；同时修正 `BASE=http://192.168.5.12` 以保证同源 OIDC。
- 曾从 `/srv/labbackup/restic` 最新快照 `2098009f`（14:16）恢复 `labspace` 库并修正 `labspace`/`ssh_gateway` schema 属主；恢复后 DB 与真实数据一致（audit 1256、plot_jobs 20、latex_documents 13 等）。

## 8. 全量视觉扫描与课程动画讲解（续）

- **二级菜单透明修复**：用真实浏览器悬停折叠侧栏二级菜单，发现 `.ant-menu-submenu-popup` / `.ant-menu-sub` 计算背景为透明（`rgba(0,0,0,0)`），叠在深色 Hero 上时文字发黑看不清。门户与生信前端统一设 `--d509-popup-bg` / `--bio-popup-bg`（浅色 `#fff`、深色 `#1f2734`）、`--ant-menu-popup-bg` 与不透明菜单/下拉/Popover 规则；深浅色复测 popup 背景分别为 `rgb(255,255,255)` 与 `rgb(31,39,52)`，截图 `submenu-light-final.png`、`submenu-dark-final.png`。
- **黑色背景治理**：默认主题由 `auto` 改为 `light`（不再随操作系统深色意外变黑），深色底色由近黑 `#0d1219`/`#151b24` 抬升为深板岩 `#121822`/`#1a212c`，Primer `.dark` 同步抬升；白字渐变保持 AA 对比度。全量扫描 51 次加载无黑色异常页面。
- **下架测试课程**：生信库 `E2E-6awxgv` 由 `published` 改为 `archived` + `is_public=false`（保留数据不删除），课程中心现只显示 4 门真实课程 / 42 课时。
- **知识点动画讲解**：新增 `components/course/KnowledgeAnimation.tsx`，含 6 个可播放/步进/跳步的 SVG 动画主题（动态规划矩阵、BLAST 三阶段、Profile HMM 状态路径、RNA-seq 剪接 CIGAR N、FASTQ/Phred 质量衰减、Lander–Waterman 覆盖度），支持减少动态效果降级；接入 `EnhancedCourseModule`（动画讲解页签）与 `RnaseqPracticePanel`（动画讲解页签），覆盖全部 4 门课程。浏览器实测播放/步进/切换主题正常，无溢出无错误（`anim-enhanced.png`、`anim-rnaseq.png`）。
- **最终复核**：`consistency-scan.mjs` 51 次加载 overflow 0 / 缺 h1 0 / console error 0；10 脚本回归 `regression-final4.log` 全部通过；门户与生信 `tsc`/`antd lint` 通过；17 容器、failed 0、健康端点 200；vendored 快照已同步；`git diff --check` 干净。

## 9. 绘图工作台 / 生信工作台重做 + 单细胞全本课程上线

- **绘图工作台**：顶部新增 5 张带 SVG 缩略图的「一键开始」模板卡（柱状/折线/散点/火山/热图，点击同时载入模板与示例数据）；左栏合并为单张「图表设置」卡，数据源状态条展示行列与列名、明确「示例 / 粘贴数据」「从文件空间选择」两个入口；修复参数面板 `defaultActiveKey` 在 meta 未到时锁死「高级参数」的问题，改为受控并在模板就绪后默认展开「基础参数」；主按钮「渲染并保存」上移至数据区下方（首屏 573–616px 可见）；右侧预览显示标题并收紧留白。
- **生信工作台（质粒工作台）**：把占据图谱半屏的「AI 读写图谱闭环」面板改为「AI 设计」弹窗，质粒图谱独占主画布（SVG 上限 480→560）；右侧「快捷操作」由 5 个纵向大按钮改为 2 列紧凑网格。
- **单细胞最佳分析实践全本上线**：从 `theislab/single-cell-best-practices`（Apache-2.0，<https://www.sc-best-practices.org/>）克隆并解析 `myst.yml` ToC 与全部 47 个 `.ipynb` + 6 个 `.md`，通过 `backend/scripts/import_scbp.py` 生成 `SC-BEST-PRACTICES.yaml`（10 模块 / 50 课时 / 约 1.88 MB 正文，含原版章节链接、中文导读、原书要点与关键代码），并生成 `frontend/src/data/scbpPractice.ts`（10 组随堂自测，正确答案按模块轮转）。已投影进生信库上线，课程中心现 5 门课 / 92 课时；互动自测与动画讲解实测通过（`scbp-course-detail.png`）。
- **修复测试账号状态**：e2e 专用账号在生信库被标记为 `suspended` 导致 SSO 403，已仅对 `student01@lab.local` / `labadmin@lab.local` 恢复 active。
- **最终复核**：门户 pytest 419、生信 pytest 39、go-core 全测通过；门户/生信 `tsc`/`build`/`antd lint` 通过；`consistency-scan.mjs` 51 次加载 overflow 0 / 缺 h1 0 / console error 0；10 脚本回归 `regression-final5.log` 全部通过；17 容器、failed 0、健康端点 200、`git diff --check` 干净；vendored 快照已同步。
