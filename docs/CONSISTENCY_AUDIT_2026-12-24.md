# 全平台逻辑一致性与界面联调审核

日期：2026-12-24
范围：门户 `/opt/labspace`、生信实训平台 `/opt/labstack/services/bioinfo-training`、Primer3 Workbench `/opt/labstack/services/primer`、管理端。
目标：找出“同一事实在不同位置互相矛盾”的悖论、边界 bug、组件衔接问题，并在 1440/1024/390 下优化布局。

## 1. 表面与基线

| 表面 | 技术栈 | 关键路由 | 已有防线 |
| --- | --- | --- | --- |
| 门户 | React 19 + Ant Design 6 + MVU + Go 核心 + FastAPI | 首页、工作台、文件、课程入口、绘图、LaTeX、PDF、文件工坊、Agent、SSH、工具、管理端 | 门户后端 pytest 412；go-core `go test ./...`；antd lint 197 文件 0 问题；e2e 52 脚本 |
| 生信实训 | React 19 + Ant Design 6 + FastAPI + PTY 终端 | 工作台、课程中心/详情、实践实验/详情、数据集、工作区、提交、记录、个人中心、教学/系统管理 | 后端 pytest 28；antd lint 41 文件 0 问题；前端 tsc/build |
| Primer3 Workbench | React 19 + Tailwind + Go | 引物设计、序列准备、特异性、基因组浏览、克隆检查、任务历史 | Go test 全通过；Vitest 94 文件 / 697 测试；eslint |

浏览器基线：98 次页面加载（门户 30+ 路由 × 1440/1024/390，生信 11 路由 × 三档，Primer 1 路由 × 三档），在真实登录与同源 SSO 会话下采集控制台错误、失败请求、横向溢出、可见 `h1`、未命名控件、重复 `id`、`NaN/undefined/[object Object]` 文本与矛盾状态词对。

基线结果：

- 控制台/页面错误：**0**；失败请求：**0**。
- `NaN` / `undefined` / `[object Object]` 可见文本：**0**；重复 `id`：**0**；同一容器内矛盾状态词对：**0**。
- 横向溢出：仅 `/start` 为 **1px**（已修复，见 CONS-01）。
- 可见 `h1` 缺失：首页（Hero 为 `h2`）、数据库速查、文献检索、统一搜索、天气、知识库（见 CONS-03）。
- 未命名表单控件：AntD `Select` / `InputNumber` 的内部 `input`，集中在绘图、生信工具、LaTeX、文件工坊、流程图、知识库、多维表格、文献检索（见 CONS-04）；生信资源导航有一个无名称 `Switch`（CONS-05）。
- 移动端宽表格均在容器内横向滚动，页面本身无溢出（预期行为）。

> 组件衔接与功能对应清单见 `docs/COMPONENT_WIRING_MATRIX.md`（入口/控件 → 路由/接口 → 状态与缓存 → 验证结果）。

## 2. 悖论/一致性检查矩阵

| 维度 | 检查问题 | 方式 |
| --- | --- | --- |
| 计数一致 | 徽标/统计卡/分页总数 = 实际列表长度；筛选后计数同步 | 页面文本 + API 数据对照 |
| 状态一致 | “运行中/已停止”“已连接/未连接”“已加入/未加入”不共存；状态与按钮可用性一致 | DOM 扫描 + 交互流程 |
| 进度一致 | 完成课时数、进度百分比、环形图、目录计数同一口径 | 课程完成流程（可回滚） |
| 权限一致 | 按钮可见 ⇔ 接口允许；无权限时不泄露“存在但禁止” | 学生/管理员双账号 + 接口响应 |
| URL 一致 | 筛选/分页/详情/深链刷新后可复原；面包屑与当前位置一致 | 前进/后退/刷新/直达 |
| 缓存一致 | queryKey 包含 queryFn 依赖；写操作后相关列表失效 | 代码审查 + 操作后观察 |
| 异步一致 | 加载/空/错误/重试互斥；无重复请求与竞态覆盖 | 网络监听 + 慢速/失败注入 |
| 组件衔接 | 列表→详情→返回、弹窗→表单→提交→刷新、嵌套弹窗、事件冒泡 | 浏览器交互 |
| 焦点与键盘 | 打开弹窗聚焦、Esc 关闭、关闭后焦点回到触发者 | 键盘操作 |
| 布局 | 1440/1024/390 无页面溢出；Tabs/表格/工具条不截断；主任务首屏可达 | 截图 + 尺寸测量 |
| 数据安全 | 测试可回滚；不修改真实用户数据、不删除课程/用户 | 前后数据库快照 |

## 3. 问题登记表

| 编号 | 级别 | 位置 | 现象与复现 | 根因 | 状态 / 证据 |
| --- | --- | --- | --- | --- | --- |
| CONS-01 | P2 | 门户 `/start` | 1440 视口页面横向溢出 1px；流光边框实际铺满视口而不是围住搜索框 | `BorderBeam` 的绝对定位层找不到已定位宿主，按视口 `left:-1px/right:-1px` 展开 | **已修复**：`Start.tsx` 给宿主加 `d509-beam-host`，CSS `position: relative`；复测光束 680px（与搜索框同宽）、overflow 0；截图 `e2e/shots/ux-audit/start-beam-fixed.png` |
| CONS-02 | P2 | 生信工作区右侧面板 | 1024/1440 下四个 Tab 总宽超过面板，出现“…”并藏起选项；1024 三栏布局过于拥挤 | 固定 26% 侧栏 + 图标与 AntD 默认 tab 间距 | **已修复**：侧栏 Tab 隐藏图标并收紧间距；布局断点从 `md` 提升到 `xl`（<1200 用“终端 + 下方面板”堆叠）。复测 1440/1199/1024/390 四个 Tab 全部可见、无“…” |
| CONS-03 | P3 | 门户 6 个页面 + 403 页 | `/`、`/databases`、`/literature`、`/search`、`/weather`、`/knowledge` 无可聚焦 `h1`（首页 Hero 是 `h2`，天气页主标题是 `h3`）；学生访问 `/admin` 的 403 页也是 `h3` | 页面未使用统一标题骨架或标题级别不统一 | **已修复**：首页/天气改为 `level={1}`；数据库速查、文献检索、全站搜索、知识库补 `h1`；`Result403` 改 `level={1}`。浏览器复测 6 个页面与 `/admin` 均有可见 `h1` |
| CONS-04 | P3 | 门户多个表单 | `Select` / `InputNumber` 内部输入框无可访问名称 | 控件没有 `aria-label`，外层标签未用 `htmlFor` 关联 | **已修复**：绘图参数/色板/尺寸、知识库问答范围、生信工具字段与选区坐标/AI 任务、文件工坊/流程图/LaTeX/文献来源、多维表格工作区/数据表/工作表选择器补 `aria-label`。9 个页面复测未命名控件 = 0 |
| CONS-05 | P3 | 生信资源导航 `/bio-nav` | 一个小号 `Switch` 无 `aria-label` | 组件未传可访问名称 | **已修复**：`aria-label="仅看精选推荐"`，复测未命名控件 = 0 |
| CONS-06 | P2 | 管理端 `/admin/users` | 分组模式下分页显示“共 3 个账号”，但三组人数 3+2+10 = 15 | 分页统计的是顶层分组行（3 行），不是账号数 | **已修复**：分组模式关闭分页，标题显示真实账号总数（`accountTotal`）；平铺模式分页总数仍为 15。浏览器复测：分组“共 15 个账号”、组人数和 15；平铺分页 15 |
| CONS-07 | P2 | 命令面板（⌘K） | 按 Esc 不关闭面板，焦点停留在输入框 | `Input` 的 keydown 只处理方向键/Enter，Modal 的 Esc 在嵌套场景未生效 | **已修复**：显式处理 `Escape` 调 `onClose()`；浏览器复测面板关闭、焦点回到触发按钮 |
| CONS-08 | P3 | 管理端「重置口令」弹窗 | 输入口令后取消，再次打开仍保留上次输入 | `onCancel` 只清目标对象，未重置表单 | **已修复**：取消时 `pwForm.resetFields()`；新建账号取消同样重置。浏览器复测 Esc 取消再打开为空 |
| CONS-09 | P2 | 生信课程详情 URL | 模块切换只改组件状态，刷新/前进后退回到第 1 章；手工 `?module=1&lesson=<第3章>` 时地址栏与页面不一致 | 选中模块未写入 URL，lesson 与 module 参数无优先级规则 | **已修复**：目录/上下章/继续学习写入 `?module=<position>`（可带 `?lesson=`），刷新与后退恢复；lesson 优先并自动纠正残留 module。浏览器实测 module=3 刷新仍第 3 章、后退回第 2 次选择、`?module=1&lesson=第3章自测` 规范化为 `module=3&lesson=…` 且打开自测 Tab |
| CONS-10 | P2 | 门户表单错误路径 | SSH「新建连接」空表单点保存产生 `pageerror: Object`（未捕获的 validateFields 拒绝） | `onOk` 中 `await validateFields()` 未捕获校验失败 | **已修复**：Ssh、SshFiles、Admin（5 处）、useTablePage、ForcePasswordChange、SeedFormDrawer 统一捕获校验拒绝；浏览器复测 4 条字段错误、POST 0、pageerror 0 |
| CONS-11 | P3 | 统一搜索页历史 | 提交新检索词后浏览器后退回到搜索前的页面，而不是上一组结果 | `update()` 对所有参数变更都用 `replace: true` | **已修复**：提交新检索词入栈；范围/分类/翻页仍 replace。浏览器实测 `q=brca1` → `q=tp53` 后退恢复 `q=brca1` 与输入框内容 |
| CONS-12 | P2 | 绘图工作台 390px | 参数区“高级参数与样式”默认展开，页面 1599px，实时预览被推到很下方 | `ParamPanel` 的 `defaultActiveKey` 固定为 `basic \|\| advanced` | **已修复**：窄屏首屏默认全部收起（桌面不变）。390 复测页面高度 1599 → **1249**，两个折叠区均收起，预览更早出现 |
| CONS-13 | P2 | 文件空间工具栏 390px | 6–8 个带文字按钮排成 3 行 | 所有按钮都显示文案 | **已修复**：≤575px 仅主按钮“上传文件”保留文字，其余只留图标并补 `aria-label`/`title`。复测 6 个按钮 **1 行**、可访问名称完整（新建文件夹/新建文件/上传文件/上传文件夹/回收站/刷新），桌面仍显示文字 |
| CONS-14 | P1 | 生信资源导航 `/bio-nav` 390px | 230 张卡片一次性铺开，页面高度达到浏览器上限 30000px；12 个分类标题不是标题元素 | 分类全部展开且 Card 标题是 div | **已修复**：分类标题改真实 `h2`；窄屏只展开第一类，其余可“展开/收起”，搜索或筛选时自动全部展开。390 复测高度 **3335px**（原 30000 上限）、9 个 `h2`、9 个切换按钮；展开后 3585px；搜索 fastp 后 1687px / 1 个分类 / 11 张卡。桌面 1440 保持 11085px 全展开、无切换按钮 |
| CONS-15 | P1 | 生信后端安全语义 | 交付树中 `require_csrf` 丢失 Origin 校验、`logout` 去掉 CSRF 依赖、`_safe_redirect_target` 被较弱的行内检查替代、`tests/test_bioinfo_security.py` 缺失（与 SECURITY/ARCHITECTURE/CHANGELOG 声明不一致） | 运行目录曾在早前会话被改动，且 vendored 快照同步把缺失状态带进来 | **已修复**：从已提交快照恢复 Origin 白名单校验、站内相对路径校验（拒绝 `//`、反斜杠、ASCII 控制字符、2048 上限）、logout 的 `require_csrf` 依赖与安全回归测试；`bioinfo-api.service` 已重启。生信后端 pytest **39 passed**（含 11 项安全用例），8 个 e2e 脚本（含 sso-flow、oidc-multi、datatable）全部通过，`/api/v1/health` 200 |

## 4. 已知外部/非本轮项

- `/api/search` 完整检索约 3–5 秒（Go/SearXNG/rerank 链路）。
- MiniMax 上游账户余额不足（402），Agent 生成受限；网关连通正常。
- `cnb.cool` Git 凭据过期，异地归档推送失败；本地归档保留。
- 生信 E2E 遗留课程、作业历史截止日期：已在前一份课程审核记录，不在本轮删除/改写。

## 5. 修复与验证记录

- CONS-01：`frontend/src/pages/Start.tsx` + `frontend/src/styles.css`；门户 build 通过，浏览器复测 overflow 0。
- CONS-02：`bioinfo-training/frontend/src/pages/Workspace.tsx` + `styles.css`；生信 tsc/build 通过，浏览器复测四档视口。

## 6. 复核通过、未发现问题的项

- 文件空间：搜索后统计仍显示目录/整源总量，是工具栏 Tooltip 明确声明的口径（“当前目录内直接包含的文件数…整源用量见下一项”），空态文案为“没有匹配「关键词」的文件”，不属于计数悖论；切换文件源、前进/后退 URL 一致。
- 课程搜索：快速输入 3 个字符只发出 **1** 次 `/api/v1/courses` 请求（防抖生效），结果 2 门、统计“2 门课程 · 16 个课时”，清空后恢复 5 门 / 42 课时。
- 课程分类计数：生物信息学 2 + RNA-seq 2 + Linux 基础 1 = 5 门课程，与列表一致。
- 绘图错误路径：注入 `/plot/meta` 500 后显示“绘图模板加载失败”与「重试」，移除故障后重试可恢复模板（按钮可访问名为“重 试”，AntD 自动插入字间空格）。
- 权限：学生访问 `/admin`、`/admin/users` 均显示“无访问权限”（仅 lab-admin 管理员），不渲染管理数据。
- 终端状态：“运行中”与“已连接”分别表示会话与 WebSocket，属两个独立事实，不是矛盾状态。
- 互动演算：8 章控件均可操作（Entrez 检索式、DP 全局 11/局部 14、BLAST E-value、PSSM、JC69/K2P、N50、LD、TPM）。
- 移动端宽表格在容器内横向滚动，页面自身 overflow = 0。

## 7. 回归验收（2026-12-24）

- 门户前端：`pnpm exec tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src` → 通过（197 文件 0 问题）。
- 生信前端：`tsc --noEmit`、`pnpm build`、`antd lint ./src` → 通过（41 文件 0 问题）。
- Primer 前端：`pnpm build`、`pnpm lint` → 通过；Go `go test ./...` → 通过。
- 后端：门户 `pytest` **412 passed**；生信 `pytest` **39 passed**（含 11 项安全用例）。
- Go 核心：`GOPROXY=off go test ./...` → 全部通过。
- 分批 e2e（第一轮，12 个脚本）：`e2e`、`home-layout`、`components-polish`、`sider-collapse`、`bioinfo-api-smoke`、`bioinfo-preview`、`bioinfo-terminal`、`new-features`、`help-center`、`code-preview`、`databases-api-ui`、`datatable-test` → **全部通过**；日志 `/tmp/regression-goal3.log` 与 `e2e/shots/ux-audit/regression-goal3.log`。
- 分批 e2e（安全语义恢复后，8 个脚本）：`e2e`、`datatable-test`、`bioinfo-api-smoke`、`bioinfo-terminal`、`sso-flow`、`oidc-multi`、`new-features`、`components-polish` → **全部通过**；日志 `/tmp/regression-goal3-final.log` 与 `e2e/shots/ux-audit/regression-goal3-final.log`。
- 最终布局扫描：14 个学生页 + 3 个管理端页 × 1440/1024/390 = **51 次加载，横向溢出 0、每页均有 h1、控制台错误 0**（覆盖首页、工作台、文件、绘图、LaTeX、SSH、生信工具、数据库、生信导航、课程/实验/工作区、Primer，以及管理端总览/用户/后台任务）。
  - 可复核脚本：`e2e/consistency-scan.mjs`（永久保留，含用法）
  - 机器可读结果：`e2e/shots/ux-audit/consistency-scan.json`（每页每视口的 overflow/height/h1/errors）
  - 51 张截图：`e2e/shots/ux-audit/scan-<page>-<width>.png`（含全部 **1024×768** 终版，含管理端）
  - 前后对照清单：`e2e/shots/ux-audit/before-after-manifest.json`（12 组成对截图；1024 的 before 仅早前捕获的首页与课程中心，其余为 after-only 并注明基线指标位置）
  - 复跑：`cd e2e && set -a && . /etc/labspace/e2e-accounts.env && set +a && node consistency-scan.mjs`
- 运行态：17 个容器运行、`systemctl --failed` 0、门户/生信/Primer 健康端点 200、`bioinfo-api.service` 与 `primer-workbench.service` active；`git diff --check` 干净；无临时脚本残留。
- 证据截图（本地 gitignore）：`e2e/shots/ux-audit/`（start-beam-fixed、files-toolbar-390、m3-plot-collapsed、bionav-390-after、m2-admin-users、admin-account-total、admin-password-modal-reset 等）。
