# LabSpace 全平台人因与 UI/UX 审核报告

日期：2026-12-23  
范围：门户（`/opt/labspace/frontend`）、生信实训平台（`/opt/labstack/services/bioinfo-training/frontend`）、Primer3 Workbench（`/opt/labstack/services/primer/frontend`）、门户与管理端关键页面。  
方法：真实浏览器巡检（Chromium，1440×900 / 1024×768 / 390×844，学生与管理员账号）、桌面/移动截图、控制台错误与横向溢出测量、页面高度与首屏可达性对照、源码与设计 token 审查、键盘焦点/减少动态效果/透明度降级检查。  
参考：`xaoxuu/hexo-theme-stellar` 的排版组织、留白节奏、卡片层次、轻动效与毛玻璃语言（MIT；只借鉴设计原则，未引入 Hexo/主题代码或依赖）。

## 1. 结论：当前 UI 对不对？

**方向是对的，但修复前不能算“好用”：** 平台的信息架构、权限边界、组件基础（Ant Design 6 + 设计 token）和视觉识别已经成立，但存在 3 类会直接影响真实使用的人因问题：

1. **应用边界错位**：门户 `/bioinfo` 用 iframe 包住已有完整导航的生信平台，出现双层侧栏、双层顶栏、嵌套滚动、门户浮动工具条遮挡生信用户信息；面包屑还显示原始 UUID。
2. **学习动线被“文档墙”淹没**：课程详情采用简介/目标/学习路径/侧栏卡片层层堆叠，8 个模块塞进手风琴，桌面页高 4021px、移动端 8616px；互动实验/自测入口被压到首屏外，和在线 OJ/学习平台“目录固定、内容聚焦、练习可见、进度即时反馈”的节奏相反。
3. **移动端与首屏任务优先级失衡**：生信工作区用带最小宽度约束的 `Splitter`，390px 视口下右侧面板被挤成竖排单字；Primer 首屏被大段说明和独立帮助行占据，模板序列输入区被推到首屏底部。

修复后：上述高优先级问题已解决；核心角色动线在 1440/1024/390 三个视口下均无横向页面溢出、无控制台错误，课程/实验/工作区/Primer 的首屏任务优先级清晰。**结论：修复后的 UI 符合科研工作台的可用性预期；剩余问题主要是内容长度与跨应用边界的持续优化项（见第 6 节）。**

### 在线 OJ / 学习平台的动线借鉴

参考在线判题与学习平台常见做法（题目/章节目录始终可见、主区一次只聚焦一个学习单元、题面/练习/资料分栏、状态与进度即时可见、练习可以重做），本轮把课程详情从“折叠文档墙”改成**目录侧栏 + 单一模块工作区 + 精讲/自测/互动/资料 Tabs + 上一章/下一章**；自测提交后才锁定选项并展示解析，保留“重做”，与 OJ 的“练习—反馈—复盘”节奏一致。

## 2. 按角色与关键动线的审核

| 角色 | 关键动线 | 审核观察 | 结论 |
| --- | --- | --- | --- |
| 学生 | 登录 → 首页 → 搜索/快捷入口 → 文件/工具 | 首页搜索建议此前每次输入即时请求；门户与工具页卡片语言不统一；文件页信息密度合理 | 已用 `useRequest` 防抖建议，统一卡片/玻璃层 |
| 学生 | 课程中心 → 课程详情 → 精讲/自测/互动演算 → 完成课时 | 旧版课程详情为长手风琴+重复“学习目标”，互动入口在首屏之外；课程卡双按钮语义弱；移动端 8616px | 重做为 OJ 式“课程 Hero + 固定目录 + 模块面板 + 练习 Tabs + 上一/下一章”；移动端目录改抽屉；自测/换章/目录已实测 |
| 学生 | 实践实验 → 实验详情 → 工作区终端 → 提交 | 实验卡片曾用整卡 `onClick`（键盘不可达）；工作区在 390px 下被 Splitter 最小宽度截断、右侧竖排文字 | 实验页改为语义化卡片、标题链接与统一分类胶囊；工作区窄屏改纵向“终端 + 标签面板” |
| 教师/管理员 | 门户管理端 → 用户与权限/后台任务 | 管理端信息密度较高但层级清楚，表格与操作分组合理；全局环境/焦点统一后对比度与可达性更稳 | 审核通过；保留紧凑表格密度，未改业务权限 |
| 教师/管理员 | 生信教学管理/系统管理 | 角色路由有 `RequireRole` 保护；教学概览正常；系统概览统计卡曾因 Row/Grid 冲突被压成竖排（已修）；统一壳层玻璃与间距 | 修复后通过；教学/系统页 1440 与 390 均无溢出 |

## 3. 问题矩阵（严重级别 / 证据 / 修复状态）

| ID | 级别 | 维度 | 位置与证据 | 人因影响 | 处理结果 |
| --- | --- | --- | --- | --- | --- |
| HF-01 | P0 严重 | 信息架构 / 应用边界 | 门户 `/bioinfo` 旧 iframe：截图 `/tmp/ux-audit/portal-bioinfo.png`（双层侧栏+工具栏遮挡用户信息） | 认知负荷高、点击目标被遮挡、双层滚动 | 已修复：`Bioinfo.tsx` 改为同源 OIDC 整页入口；保留 `?course=theory/lab`、`?tab=terminal` 深链；实测 `/bioinfo?course=theory` 直达课程详情且无 iframe |
| HF-02 | P0 严重 | 响应式 / 操作可达性 | 生信工作区 390px：旧截图 `/tmp/ux-audit/r2-bio-workspace-m.png` 右侧内容约 55px，文字竖排截断 | 无法浏览工作区文件、提交与实验信息 | 已修复：`Workspace.tsx` 窄屏渲染终端+下方玻璃标签卡（文件/清单/提交/资源/实验）；新截图 `r3-workspace-m.png`，页面 `overflow=0` |
| HF-03 | P1 高 | 信息层级 / 学习动线 | 旧课程详情：桌面 4021px、移动 8616px（`/tmp/ux-audit/bio-info-course-3123214.png`、`m-bio-course.png`） | 首屏看不到练习；折叠面板反复展开；目标与章节重复 | 已修复：新 `CourseDetail.tsx` 采用 Hero + 粘性目录 + 模块面板 + 自测/演算/资料 Tabs + 上下章；目标收进“课程信息”浮层；现高度 3366/6045px（主要由正文长度决定） |
| HF-04 | P1 高 | 行动优先级 / 视觉层级 | 旧课程中心：卡片“查看详情/加入课程”双按钮同级、状态弱 | 主 CTA 不明确，卡片辨识度低 | 已修复：新 `Courses.tsx` 分类封面色、代码徽章、进度条、单一主按钮（加入/继续学习），标题与详情链接分离；移动端单列 |
| HF-05 | P1 高 | 首屏任务优先级 | Primer 旧首屏 `/tmp/ux-audit/bio-info-courses.png`、`primer.png` 同屏（参考模板四行说明 + 独立帮助行）把模板输入推低 | 用户打开引物设计先读说明而不是粘贴序列 | 已修复：去除长说明、坐标帮助并入标题行并缩到 30px、压缩卡片间距与文案；`r2-primer-m.png` 中模板序列在首屏内可见 |
| HF-06 | P1 高 | 反馈 / 请求管理 | `Home.tsx` 旧建议查询随每次按键即时触发 `/api/search/suggest` | 输入抖动、请求浪费、检索闪烁 | 已修复：引入 `ahooks` 3.11 的 `useRequest`，250ms 防抖 + manual/loading，实测快速输入 4 个字符（120ms 内）仅发出 **1 次** `/api/search/suggest` 请求并出现建议，无控制台错误 |
| HF-07 | P1 高 | 导航定位 | 生信课程详情面包屑显示 `935c3b21-…` 原始 UUID（旧截图 `/tmp/ux-audit/bio-info-course-3123214.png`） | 用户无法通过面包屑确认位置 | 已修复：UUID 段映射为“课程详情/实验详情/详情” |
| HF-08 | P2 中 | 一致性与可发现性 | 门户/生信/Primer 各自表面与卡片语言不一致；生信外壳与旧卡片视觉较平 | 跨应用切换有割裂感 | 已修复：两套前端均落地 Stellar 风格 token（氛围底、玻璃顶栏/侧栏/浮层、柔和投影、16–22px 圆角、胶囊分类、焦点环）；Primer 同步卡片/背景/入场层 |
| HF-09 | P2 中 | 键盘可达性与可访问性 | 生信实验卡片整卡 `Card onClick`，标题不可聚焦；旧课程详情折叠标题可点击但层级深；教学/管理端 12 个页面标题使用 `h2` 作为页面主标题 | 键盘用户难以进入实验；屏幕阅读器标题层级不完整 | 已修复：实验页改为 `article` + 可聚焦标题 `Link` + 链接 CTA；全局 `:focus-visible` 轮廓；保留跳过导航/按钮语义；教学/管理端页面主标题统一为 `h1` |
| HF-10 | P2 中 | 移动端可用性 | 生信移动端内容区 padding 24 过宽（390px 下有效宽度仅 302px） | 内容被侧栏与边距双重挤压 | 已修复：窄屏 `Content` padding 14，页面间距 18；实测课程/实验/工作区/数据集/门户无横向溢出 |
| HF-11 | P2 中 | 状态反馈 | 课程自测的作答/锁定/解析与本地持久化需要更清晰的“练习面板”归属感 | 用户不清楚当前在做哪一章、哪一项 | 已修复：模块头部展示章节/课时完成度；自测 Tabs 胶囊化；提交后评分/解析与“重做”保留，实测 3 题提交显示得分并锁题 |
| HF-12 | P2 中 | 信息冗余 | 课程详情重复“学习目标=章节标题”、Primer 参考模板说明与模板序列标题下长句 | 增加阅读负担，稀释主任务 | 已修复：目标移入课程信息浮层；Primer 说明删除/缩短；保留必要错误、确认与权限反馈 |
| HF-15 | P1 高 | 响应式 / 布局 | 生信管理端 `/apps/bioinfo/admin/overview`：统计 Row/Col 叠加 `.bio-stat-row` 的 CSS Grid，桌面 8 张统计卡被挤成竖排单字（证据 `/tmp/ux-audit/r3-admin-bio.png`、`e2e/shots/ux-audit/final-admin-bio-1440.png` 对照） | 管理员无法扫读关键指标 | 已修复：`AdminOverview.tsx` 改用专用 `.bio-admin-stat-grid`（桌面 4 列 / 窄屏 2 列）；新截图 `final-admin-bio-1440.png`、`final-admin-bio-390.png`，溢出为 0 |
| HF-16 | P2 中 | 表单校验 / 破坏性操作防护 | 文件删除、清空、停止终端等危险操作使用二次确认/危险按钮；生信写操作走 CSRF；权限测试覆盖 owner-only 删除与共享只读（`backend`/`go-core` pytest 412 通过，文件页 e2e 通过） | 防误删与越权，错误信息明确 | 审核通过：保留既有确认/权限提示，本轮未削弱任何破坏性操作防护 |
| HF-13 | P3 低 | 数据密集页面 | 数据集中心与管理端表格偏密，但列对齐、排序、操作列稳定 | 桌面可读，移动端依赖横向表内滚动 | 保留现状（业务需要），本轮到表格只统一外壳与对比度 |
| HF-14 | P3 低 | 内容长度 | 生信增强课程精讲正文较长，移动端页面高度仍超 6000px（内容本身） | 长页滚动疲劳 | 后续可加章节内小节锚点/折叠；本轮先保证目录可达与模块切换不迷路 |

### 对比度与降级证据

- 浅色正文 `#141A22` / `#F6F7F9`：**16.32:1**；次级文字 `#5B6675` / `#FFFFFF`：**5.83:1**。
- 课程 Hero 白字：深蓝端 **18.72:1**、中段 **14.69:1**、青绿端 **7.50:1**（均 > WCAG AA 4.5:1）。
- 深色正文 `#E8ECF2` / `#151B24`：**14.59:1**；次级 `#97A3B4` / `#151B24`：**6.77:1**。
- 现有与新增样式均保留 `@media (prefers-reduced-motion: reduce)`；另加 `prefers-reduced-transparency: reduce` 实色回退，低端/移动端关闭毛玻璃 backdrop-filter。

## 4. Stellar 参考清单（借鉴 / 不照搬）

### 已借鉴

- 秩序感与留白：统一 8px 栅格、页面最大宽 1480、卡片内边距与 14–22px 圆角；课程内容区保持可读行宽。
- 内容组织：课程目录侧栏（桌面粘性 / 移动抽屉）+ 主内容聚焦；分类胶囊、胶囊 Tabs、清晰标题层级。
- 玻璃层次：顶栏、侧栏、课程 Hero 进度卡、浮层/Modal/Popover 使用半透明表面 + blur + 细边框；正文卡片保持实色/高对比。
- 克制动效：入场向上 8px 淡入、卡片 hover 抬升 2–4px、Tab 淡入；全部基于 transform/opacity，尊重减少动态效果。
- 亮暗双主题：沿用既有 `data-theme` 与 AntD token，不新增主题体系。

### 明确没有做

- 不引入 Hexo、EJS、Stylus 或 Stellar 运行时代码；无新运行时框架/重型依赖（仅门户新增轻量 `ahooks` 用于 `useRequest`）。
- 不为了“毛玻璃”牺牲正文对比度；移动端/降级环境自动退回实色表面。

## 5. qiankun 与 useRequest 评估（用户指定阅读）

- **qiankun（`https://www.qiankunjs.com/zh-CN/`）**：已阅读 `loadMicroApp`、生命周期、沙箱与路由驱动说明。评估结论：**本轮不引入 qiankun 运行时**。原因：生信平台与 Primer 都是带独立路由/导航壳的整页应用，已通过同源 OIDC 共享登录；`loadMicroApp` 需要同时改造子应用构建插件（`@qiankunjs/bundler-plugin`）、路由 basename、样式隔离与深浅主题同步，并且仍需隐藏子应用自己的侧栏/顶栏才能避免双壳层。当前更高收益、更低风险的做法是移除门户 iframe、改为整页同源 SSO 跳转（HF-01）。若未来要把子模块嵌入门户内容区，建议按 `loadMicroApp` 的“容器实例句柄 + unmount 清理 + 样式隔离”模式单独试点，而不是整站切换。
- **alibaba hooks / `useRequest`（`https://alibaba.github.io/hooks/use-request/index` → ahooks 3.x 文档）**：其自动/手动请求、`debounceWait`、`loading`、错误处理与生命周期能力适合**临时性、可防抖的轻量请求**。已在门户首页 Hero 搜索建议落地：`useRequest((term) => api.suggest(term, 6), { manual: true, debounceWait: 250 })`，替代原先随每次按键立即触发的 React Query 请求；其余列表/缓存型数据继续使用 `@tanstack/react-query`，避免重复数据层。

## 6. 剩余问题与后续建议

1. 生信课程单章精讲内容本身较长（移动端仍长页），后续可增加章内小节锚点/默认折叠次要段落，不改变现有内容。
2. `/api/search` 完整检索仍有 3–5 秒延迟（Go/SearXNG/rerank 链路，非本轮 UI 范围）。
3. qiankun 若后续有“门户内嵌单一子模块”需求，可按 `loadMicroApp` 小范围试点并保留本轮的整页 SSO 入口作为回退。
4. 实验详情已改为 Hero + 单 CTA + 分节卡 + sticky 信息栏，但内容字段多，移动端仍约 4281px；后续可加小节锚点导航/折叠次要段落。
5. 第二轮扫描中的剩余启发式提示：AntD `Input.Search` 内部搜索按钮、禁用的 Sender 发送按钮、Select 虚拟输入框由内部 icon aria-label/父级标签承载，不计为未命名控件；已对 Primer Switch、工作区工具栏与 Tabs 溢出做实际修复。

## 7. 验证记录

- 门户前端：`pnpm exec tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src` → 通过（197 files 0 issues）。
- 生信前端：`pnpm exec tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src` → 通过（41 files 0 issues）。
- Primer：前端 `pnpm build`、`pnpm lint`；Go `go test ./...`；全量 Vitest（`--maxWorkers=2`）**94 files / 697 tests 全部通过**（含 `PrimerDesignPage` 与 a11y 专项）；Go 二进制重建并重启 `primer-workbench.service` 健康 200。
- 后端：门户 `backend` pytest **412 passed**；生信 `backend` pytest **27 passed**。
- Primer 真实流程：浏览器载入示例序列 → 点击「设计引物」→ 返回「找到 3 对引物」，页面无横向溢出、无控制台错误（截图 `e2e/shots/ux-audit/final-primer-result-1440.png`）。
- 深链兼容：`/bioinfo?course=theory` → 课程 3123214；`/bioinfo?course=lab` → 实验课程；`/bioinfo?tab=terminal` → 工作区；`/bioinfo` → 生信工作台（均自动完成同源 SSO）。
- 平板视口（1024×768）复核：门户首页、生信课程/课程详情/实验/工作区、Primer 页面 `overflow=0`。
- 浏览器验收：1440/1024/390 关键页无横向溢出、无 console/page error（详见 `/tmp/ux-audit` 与 `e2e/shots/ux-audit` 截图）；课程切换、自测提交、移动目录抽屉、工作区移动面板、首页防抖建议均已实际操作验证。
- 焦点/无障碍抽查：门户首页首个 Tab 焦点为“跳到主要内容”并有 `2px solid` 轮廓；生信页面 Tab 焦点可见（`3px` outline）；门户/生信关键页可见按钮与链接均有可读名称或 aria-label；对比度计算见第 3 节。
- 运维健康：17 个 `lab-*` 容器运行，`systemctl --failed` 为 0；门户 `/api/health`、Nginx、生信 `8102/` 与 `/api/v1/health`、Primer `18097/health`、LaTeX worker `latex-compile:8131/health` 均 200；`primer-workbench.service` active；`plot_worker.py --check` ok。
- 全量 e2e：**52 个脚本全部有通过结果**。主轮 51 个脚本通过；`db-api-integration.mjs` 首次仅 `pfam` 上游返回空结果（HTTP 200 无数据）导致 2 项断言失败，随即单独复跑该脚本 **24/24 通过**（复跑日志 `/tmp/db-api-rerun.log`）（15 个适配器查询全部成功），直连 EBI InterPro API 也正常返回 3 条 WRKY 结果，判定为外部上游瞬时失败，非本轮代码回归。
- 性能抽样（`perf3.mjs`）：冷缓存首访 FCP 544ms / 27 请求；热缓存二访 FCP 384ms、三访 284ms。
- 写入安全：`git diff --check` 通过；改动保持本地未提交。
- 证据截图：`/opt/labspace/e2e/shots/ux-audit/final-*.png`，含 1440/1024/390 终版截图（本地，`e2e/shots/` 已 gitignore），审核中间过程截图在 `/tmp/ux-audit/`。

## 8. 第二轮扫描与继续优化（2026-12-23 续）

对 26 条关键路由（门户 13 条 + 生信 13 条）在 1440×900 与 390×844 两档再次自动扫描控制台错误、失败请求、横向溢出、标题层级、可访问名称与 Tabs 溢出；扫描结果无 console error / 无失败请求 / 无页面横向溢出。

| 编号 | 级别 | 问题 | 修复与复测 |
| --- | --- | --- | --- |
| SCAN2-01 | P2 | Primer 5 个 `Switch` 无可访问名称（仅有 `role=switch` 与 checked 状态） | 为 `prefer_terminal_gc`、`auto_optimize`、`boundary_protection`、`explain_results`、`screen_specificity` 补充 `aria-label`；浏览器扫描未命名 switch = 0；`PrimerDesignPage` + a11y 测试 22/22 通过 |
| SCAN2-02 | P2 | 生信终端工具栏 6 个纯图标按钮（清屏/复制/缩小/放大/全屏）及工作区折叠展开按钮无 `aria-label` | 全部补充中文 aria-label；移动端扫描工具栏未命名按钮 = 0，Workspace 未命名按钮 = 0 |
| SCAN2-03 | P2 | 390px 下课程/工作区 Tabs 因 AntD 默认 32px margin 与图标占宽触发“…”折叠，部分选项被藏起 | 移动端收紧 tab 间距/内边距并隐藏图标；Chrome 实测 4 个 Tab 全部可见、可见 More 按钮 = 0（截图 `scan2-workspace-mobile-fixed.png`、`scan2-course-tabs-fixed.png`） |
| SCAN2-04 | P2 | 门户 `PageHeader` 与个人工作台使用 `h3` 作为页面主标题，`/workbench`、`/files`、`/latex`、`/plot`、`/agent`、`/help` 无可见 `h1` | `PageHeader` 与 Workbench 标题改为 `level={1}`；实测上述 6 个路由均出现唯一可见 `h1` |
| SCAN2-05 | P2 | 实验详情仍为旧卡片堆叠布局，且“打开工作区终端”在头部与右侧“下一步”重复出现 | 重写 `LabDetail.tsx` 为 Hero + 三段统计侧卡 + 分节卡 + sticky 信息栏，仅保留 1 个主 CTA；实测打开工作区终端按钮数 = 1，1440/390 无溢出，h1 正确；新增 `.bio-lab-*` / `.bio-detail-section` 样式与移动端间距 |
| SCAN2-06 | — | Primer 隐藏弹窗标题 `错误` 的旧残留项复核 | 复核 DOM 仅 1 个可见 h1（“Primer3 引物设计平台”），弹窗标题为 `h2`；此前报告第 6 节第 3 条已按事实移除 |

### 第二轮验证

- 构建与静态检查：门户/生信 `tsc`、Vite build、antd lint 通过（197 files / 41 files 均 0 issue）；Primer build/lint 通过并重建 Go 内嵌二进制、重启 `primer-workbench.service` 健康 200。
- 相关 e2e（复跑全部通过）：`e2e.mjs`、`home-layout.mjs`、`components-polish-test.mjs`、`sider-collapse-test.mjs`、`bioinfo-api-smoke.mjs`、`bioinfo-terminal-test.mjs`、`primer-preview-test.mjs`、`help-center-test.mjs`、`design-selfcheck.mjs`、`bioinfo-preview-test.mjs`、`new-features-test.mjs`。
- 运行态复核：17 个容器运行、systemd failed 0、`primer-workbench.service` active，门户/生信/Primer 健康端点 200；`git diff --check` 干净。
- 证据截图（本地 gitignore）：`e2e/shots/ux-audit/scan2-labdetail-1440.png`、`scan2-labdetail-390.png`、`scan2-workspace-mobile-fixed.png`、`scan2-course-tabs-fixed.png`。
