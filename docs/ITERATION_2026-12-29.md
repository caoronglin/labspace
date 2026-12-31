# 2026-12-29 全局巡检与收口记录

## 1. 巡检范围与证据

- 可复跑巡检脚本 `e2e/audit-crawl.mjs`：门户学生端 28 条 + 生信平台 10 条 + Primer 入口 1 条 + 管理端 7 条路由，1440×900 / 390×844 双视口共 **92 次加载**（`e2e/shots/ux-audit/audit-crawl.json`）。
- 扩展后的 `e2e/consistency-scan.mjs`：45 页（学生/生信/Primer 38 + 管理端 7）× 3 视口 = **135 次加载**，覆盖 `/snapotter`、`/genomes`、`/genome-browser`、`/seeds`、`/lab`、`/weather`、`/search`、`/admin/settings`、`/admin/backups` 等；新增 `mainOverflow` 指标，结果为 `overflow 0 / mainOverflow 0 / noH1 0 / consoleErrors 0`。
- 检查项：控制台/页面错误、失败请求、横向溢出、可见 `h1`、未命名交互控件、空/破图、裸露 `undefined/null/NaN/[object Object]`、表格与筛选条滚动容器。

## 2. 已发现并关闭的问题

| 编号 | 类型 | 问题 | 修复 |
| --- | --- | --- | --- |
| AUD-01 | 移动端布局 | `/snapotter` 分类 `Segmented` 宽 690px，撑出 `main` 横向滚动（main scrollWidth 719 / 390） | 用 `.d509-filter-scroll` 包住分类条，内部横向滚动；复测 main scrollWidth 390 |
| AUD-02 | 移动端布局 | `/genomes` 公共基因组表格宽 530px 直接撑出 `main` 横向滚动（559 / 390） | 表格增加 `scroll={{ x: 760 }}`；复测 390 |
| AUD-03 | 移动端布局 | `/genome-browser` 注释上传按钮文案过长、两张结果表未设滚动、卡片头部 `extra` 搜索/筛选条不换行，撑出 `main`（402/390） | 按钮文案收短为“上传注释文件”（完整格式放 `title`）；结果表加 `scroll`；`.gb-card` 头部操作区与 `Space` 允许换行；复测 `main.scrollWidth=390`。`/admin/settings` 卡片标题 `Space` 改 `wrap` |
| AUD-04 | 可访问性 | `GenomeBrowser` 3 个 `Select`、开关/图标按钮及轨道配色圆点缺少名称；`Admin` 角色组/公告级别 `Select` 缺少名称；`/admin/agent` 的 `AgentAdmin` 10 个开关与 `MagpieGatewayCard` 7 个开关缺少名称 | 全部补中文 `aria-label`；`Drawio` 全屏/新窗口打开/下载按钮、`Start` 背景与主题切换补 `aria-label`；最终 92 次加载 `unlabeledRows=0` |
| AUD-05 | 可访问性 | 生信课程模块移动端 Tabs 折叠按钮可读名称为图标库默认英文 `ellipsis` | `Tabs` 传入 `more={{ icon: <EllipsisOutlined aria-label="更多页签" /> }}` |
| AUD-06 | lint | `frontend/src/pages/agent/MyApiModal.tsx` 使用已弃用的 `Alert message` 属性 | 改为 `title`；`antd lint ./src` 198 文件 0 问题 |
| AUD-07 | 文档 | Markdown 自动修复把 `docs/ITERATION_2026-12-25.md` 中的 URL 与中文括号误连成坏链接 | 修正为 `<https://www.sc-best-practices.org/>`，文档格式补齐 |
| AUD-08 | 移动端布局 | `/admin/backups` 备份快照表（394px）未设滚动，390 视口 `main.scrollWidth=423`；公告与 Git 归档表同类 | 三张表统一加 `scroll={{ x: ... }}`；扩展 `consistency-scan.mjs` 覆盖 7 个管理端页并新增 `mainOverflow` 指标，135 次加载 `mainOverflow=0` |
| AUD-09 | 可复现性 | `audit-crawl.json` 生成脚本未入库，扩展后的 `consistency-scan` 仍未覆盖全部本次巡检页面 | 新增可复跑脚本 `e2e/audit-crawl.mjs`（门户 28 + 生信 10 + Primer 1 + 管理端 7 路由 × 1440/390 = 92 次加载）与 JSON/日志产物；`consistency-scan.mjs` 扩到 45 页 × 3 视口 = 135 次加载并检测 `mainOverflow` |

## 3. 复核结果

- 门户前端：`tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src`（198 files，0 issues）。
- 生信前端：`tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src`（45 files，0 issues）。
- Primer 前端：`pnpm build`、`pnpm lint` 通过；Vitest `--maxWorkers=4` 94 files / 697 tests 全部通过（默认并发在负载高时偶发超时）。
- 后端：门户 pytest 419 passed；生信 pytest 39 passed。
- Go：`go-core` 与 Primer `GOPROXY=off go test ./...` 通过。
- 运行态：17 个容器运行、systemd failed 0、门户 `/api/health`、`/`、生信 `8102/api/v1/health`、Primer `18097/health` 均 200，`nginx -t` 通过，`git diff --check` 干净。
- E2E：`AUD-01..19` 与最终正文清洗/两侧同步完成后，全量 `e2e/run-regression.sh` 52 个脚本在最终稳定构建与数据库状态上执行完毕，**全部通过**（`e2e/shots/ux-audit/regression-final5.log`，汇总“全部通过”）；此前 `regression-final4.log`、`regression-final3.log`、`regression-final2.log`、`regression-final.log` 与竞态复跑 `regression-rerun.log` 保留。
- 修复后 `consistency-scan.mjs`（54 页 = 学生/生信/Primer 46 + 管理端 7 + SC-BP 9 个模块深链，1440/1024/390）复核：**162 次加载** `overflow 0 / mainOverflow 0 / noH1 0 / rawMarkup 0 / rawEnum 0 / consoleErrors 0`（`e2e/shots/ux-audit/consistency-final.log`、`consistency-scan.json`）。
- `audit-crawl.mjs`（可复跑脚本）复核：**110 次页面加载 + 40 次 SC-BP 模块页签检查**，`issues 0 / overflow 0 / mainOverflow 0 / missingH1 0 / rawMarkupRows 0 / rawEnumRows 0 / unlabeledRows 0`，逐模块互动与动画主题全部匹配（`e2e/shots/ux-audit/audit-crawl.json`、`audit-crawl.log`）。
- 最终健康复核：17 容器运行、systemd failed 0、关键健康端点 200、`nginx -t` 通过、`git diff --check` 干净。

## 4. 审计返工：学生端原始英文码与课程 Markdown/MyST 泄漏

| 编号 | 类型 | 问题 | 修复与验证 |
| --- | --- | --- | --- |
| AUD-10 | 文案 | 生信工作台「最近活动」直接渲染 `targetType`，出现 `terminal_session` 等原始英文枚举 | `app/labels.ts` 新增 `ACTIVITY_TARGET_LABELS` / `activityTargetText()`（未知值隐藏）；Dashboard 与 AdminAudit 接入映射；浏览器实测显示「工作区终端」等中文，`rawEnum=0` |
| AUD-11 | 课程排版 | `SC-BEST-PRACTICES` 页面显示原始 `:::{figure}` / `:::{tip}` / 代码围栏 / 失效图片路径；`splitLessonText` 不识别围栏与 MyST 指令 | ① `backend/scripts/import_scbp.py` 重写 `clean_myst`：移除 MyST 指令/图片/HTML/标题与行内 Markdown，代码围栏转 4 空格缩进代码块；重新生成 YAML（``` 115→0、`:::` 36→0、图片 19→0）并 `seed_content.py` 更新 50 课时数据库内容（DB 扫描 0 围栏/0 指令/0 图片）。② `CourseDetail.tsx` 的 `splitLessonText` 支持 Markdown 围栏、MyST 指令跳过与平台缩进代码块。浏览器实测课程页 0 原始标记、3 个代码块正常渲染 |
| AUD-12 | 巡检覆盖 | 巡检脚本不检测原始 Markdown/MyST 标记与原始枚举码 | `audit-crawl.mjs` 与 `consistency-scan.mjs` 新增 `rawMarkup`（围栏、`:::`、`{image}`/`{figure}`/`{admonition}` 等，忽略代码块内合法 `#` 注释）与 `rawEnum` 检测；复核 `audit-crawl` 92 次加载 issues 0 / rawMarkup 0 / rawEnum 0，`consistency-scan` 135 次加载 rawMarkup 0 / rawEnum 0 |

## 5. 二次审计返工：课程正文、互动与逐模块巡检

| 编号 | 类型 | 问题 | 修复与验证 |
| --- | --- | --- | --- |
| AUD-13 | 课程排版 | `SC-BEST-PRACTICES` 仍残留 LaTeX 公式、`sp:/de:` 引用键、`<术语>` 及 `*斜体*` 标记 | `import_scbp.py` 增加 `_latex_to_text`（数学转可读文本）、引用键/HTML 注释/尖括号术语/行内强调清理；`_clean_inline` 与 `clean_myst` 重生成 YAML 并重灌 50 课时数据库。DB 正文扫描：`$` 0、`\命令` 0、引用键 0（含粘连）、`<术语>` 0、`*` 标记 0、HTML 属性残片 0、孤立破标点 0 |
| AUD-14 | 课程标题 | 同名 slug 造成 7/8/9 模块课时标题错配，模块 10 有一处英文标题 | 新增 `CN_TITLES_BY_PATH` 按完整章节路径映射 50 个中文标题；模块 7/8/9 标题恢复各自语义，模块 10 `整合 AIR 与转录组` 已本地化 |
| AUD-15 | 互动/动画 | `SC-BEST-PRACTICES` 的 `SCBP_PRACTICE` 误映射到 Phred/CIGAR/DESeq2 等 RNA 工具；`topicOfChapter` 回退到无关动画 | 新增 10 个单细胞互动演算（AnnData 维度、QC 阈值、聚类粒度、RNA velocity、伪重复、调控证据、ATAC 稀疏/LSI、空间 spot、CITE-seq 双标志、TCR 克隆扩增）与 10 个单细胞动画主题（`sc_data` … `sc_tcr`），`topicOfChapter` 按模块映射；逐模块逐页签 40 次实测全部匹配 |
| AUD-16 | 深链与巡检 | 通过 `/courses/code/SC-BEST-PRACTICES?module=N` 深链进入时 query 丢失、只停留在模块 1；巡检只覆盖默认模块 | `CourseByCode.tsx` 跳转保留 `location.search`；`audit-crawl.mjs` 扩到 110 次页面加载 + SC-BP 10 模块 × 4 页签 = 40 次页签检查（每个模块/页签校验原始标记、溢出、互动/动画主题匹配）；`consistency-scan.mjs` 扩到 54 页 × 3 视口 = 162 次加载并新增 LaTeX/引用/术语/斜体检测 |
| AUD-17 | 正文清理边界 | HTML 标签先转术语导致 `div style="page-break-after: always;"` 属性残片；引用键与前词粘连/小写/数字后缀（`Hubernorm:...` / `diagnosticssp:...` / `pa:osca` / `sp:zheng...` / `de:Lücken2019` / `spat:10.1093/...`）漏删；旧正则吞前词（Tangram/gimVI/SpaGE）与反引号前空格（`.mod`→`.mod`粘连）、删键后残留 `(,)`/`,,`/`,,.`/`Haber et al..` | `import_scbp.py`：先整体移除 `{cite...}` 角色再清理，兜底引用键支持小写/数字/Unicode/路径且不吞前词；HTML 标签先于术语处理；保留 `.mod`/`.obs` 等代码前空格，收敛空括号、双句点、重复逗号；重生成 YAML 并重灌 50 课时（DB 扫描引用键/HTML 属性/`$`/反斜杠/破标点/空括号全 0）。巡检脚本新增同类检测并复核 110 loads + 40 tabs / 162 loads 全 0 |
| AUD-18 | 门户文案 | `/help` 服务地图对 `首页` `/workbench` `/commands` 回退显示内部英文检索词 `home · index` / `workbench · todo` / `command · linux` | 为所有缺省 `NAV_ITEMS` 补中文 `hint`，`Help.tsx` 移除 `keywords` 回退；巡检 `rawEnum` 增加“整行仅 ASCII 关键词+分隔符”检测（排除 `pre/code` 中合法技术标识），最终 110+40 / 162 次检查均为 0 |
| AUD-19 | 门户/巡检误报 | `/weather` 的 `km/h` 与 `/admin/users` 显示 `bioinfo-admin / bioinfo-instructor / bioinfo-ta / bioinfo-student` 被关键词行检测命中 | `Admin.tsx` 生信角色映射改中文；关键词行检测加最小长度 8（排除 `km/h` 这类单位）；最终扫描 0 命中 |

## 6. Go 核心会议周目录跨年修复

- 独立审计发现 `go-core/internal/labfiles/meeting.go` 用 `year*100+week` 比较周目录，遇到跨年周（2026-12-29 所在周记作 `2027-W01`）会把 `2026-W52`（最近一周）误判为过期而压包；旧 `go test` 结果停留在缓存中。
- 修复：新增 `weekStartDay(year, week)`，把周目录与 `keepWeeks` 阈值都换算为“周一日期序号”比较；`2026-W52` 保留，`2026-W48` 压缩，当前周保持原样。
- 复核：`cd /opt/labspace/go-core && GOPROXY=off go test -count=1 ./...` 全部通过（不使用缓存）；`cd /opt/labstack/services/primer && GOPROXY=off go test -count=1 ./...` 全部通过；最终全量 e2e（`regression-final5.log`）与巡检产物保持通过。

