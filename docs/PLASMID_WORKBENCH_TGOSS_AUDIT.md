# 质粒工作台对标 tg-oss（OVE）审计与优化记录

日期：2026-12-30
参考实现：https://github.com/teselagen/tg-oss（MIT；只读参考，不 vendor 源码）

## 1. 参考实现要点（只读研究）

- `packages/ove/src/Editor`：由 ToolBar、CircularView/LinearView、RowView、PropertySidePanel/StatusBar 组成；工具覆盖导入/导出、特征、引物、ORF、酶切过滤、查找、撤销/重做。
- `packages/ove/src/ToolBar/index.js`：默认工具列表 `importTool / downloadTool / featureTool / partTool / oligoTool / orfTool / cutsiteTool / editTool / findTool / undo / redo`，工具均为图标 + tooltip + 弹层参数。
- `CircularView/`：环图带缩放滑块/minimap、切点（Cutsite）标签、Feature 弧段与标签、SelectionLayer 选区高亮，点击注释可选择。
- `LinearView/RowView/`：线性序列视图按行显示碱基、翻译/ORF/注释轨道、切点、选区拖拽，支持缩放与查找高亮。
- `CutsiteFilter/`：按酶名或切割次数筛选，并可一键进入 Virtual Digest；`DigestTool/` 显示片段/凝胶。
- `FindBar/`：序列查找并可滚动到命中；`PropertySidePanel/` 显示当前选区/特征信息。
- `packages/bio-parsers`、`packages/sequence-utils`：GenBank/FASTA/SnapGene/GJSON 输入输出与序列区间工具。

## 2. 本平台质粒工作台现状差距

| 能力 | tg-oss/OVE 参考 | 本平台 `SnapGeneWorkbench` 现状 | 本轮落地 |
| --- | --- | --- | --- |
| 图谱视图 | 环/线切换、缩放/平移、旋转、切点/特征图层 | 环/线 SVG，无缩放平移/画布直接选区；Feature 只读 | 增加缩放滑块/按钮、拖动画布平移、重置视图；点击画布/Feature 与选区联动；选中 Feature 高亮 |
| 序列视图 | 行号、碱基/氨基酸着色、注释/切点轨道、选区拖拽、查找 | 纯文本序列行，不可点选、无 Feature/选区高亮、无查找 | 碱基着色、行号与位置、Feature 区间底色、选区高亮、点击/Shift 点击选选区、序列查找与定位 |
| Feature | 工具栏特征工具 + 属性侧栏 + 新增/编辑/删除 | 仅侧栏只读列表 + AI 写入；无手工 CRUD/链方向/类型映射 | 侧栏 Feature 卡片支持筛选、新增/编辑/删除、链方向、类型中文映射、选中详情、定位序列 |
| 选区与 AI | 选区可复制/导出/工具处理 | AI 弹窗内输入坐标；无可见选区栏与复制选区 | 全局选区条（起止坐标/长度、复制选区、AI 设计选区、清除）；AI 弹窗与当前选区同步 |
| 酶切 | CutsiteFilter 按名称/次数过滤；DigestTool 多酶 | 简单表格 + 单个酶输入 | 酶表搜索/仅单切酶筛选/点击填入、显示切点数、保留模拟酶切与凝胶 |
| 克隆 | PCR/酶切/Gibson/Golden Gate 等工具流程 | 基础表单 + 凝胶结果 | 保留反应类型/参数校验，补充说明与从选区生成片段快捷操作 |
| 导入导出 | GenBank/FASTA/SnapGene/GJSON/图片 | 导入支持 .dna/.gb/FASTA/文件空间；导出有 SVG/GJSON/FASTA | 新增选区 FASTA、GenBank 导出；统一导出下拉菜单与复制选区 |
| 视觉/响应式 | 工具条紧凑、属性面板清晰 | 顶部/侧栏已具备参考样式，但选区与图谱/序列联动缺失 | Stellar 风格统一：主次层级、紧凑选区条、面板分区、390 无溢出、aria-label 完整 |

## 3. 本轮确认落地清单

1. 重构 `SnapGeneWorkbench.tsx`：共享选区/选中 Feature 状态、可缩放平移图谱、可交互序列视图、Feature 增删改、酶切筛选、导出菜单、AI 选区弹窗。
2. 新增图谱/序列/Feature 相关样式与响应式规则，桌面 1440 与移动 390 实测无横向溢出。
3. 覆盖工作流：导入（.dna/.gb/FASTA/文件空间/示例）、选区复制/AI 设计、Feature CRUD、酶切模拟与凝胶、克隆模拟、导出（SVG/GJSON/GenBank/FASTA）。
4. 验证：门户 `tsc --noEmit`、`pnpm build`、`antd lint ./src`；相关 e2e/浏览器交互回归；桌面/移动截图与巡检证据。

## 4. 验证记录（2026-12-30）

- 门户前端：`pnpm exec tsc --noEmit`、`pnpm build`、`pnpm exec antd lint ./src` 通过（201 files，0 issues）。
- 后端与 Go：门户 pytest 419 passed；生信 pytest 39 passed；`go-core` 与 Primer `GOPROXY=off go test -count=1 ./...` 通过。
- 交互回归：`e2e/plasmid-workbench-test.mjs` **26/26 通过**——覆盖图谱 Feature 点选、选区联动、缩放 100%→120%、拖动画布平移、环/线切换、Feature 新增/编辑链方向/删除、撤销/重做、序列碱基点击与查找定位、Feature 定位到序列、酶切筛选与模拟/凝胶、克隆表单、AI 弹窗、GenBank 导出后端回读（2686 bp / 4 features）、390px 四页签无横向溢出、全程无控制台错误。
- 相关回归：`e2e.mjs`、`components-polish-test.mjs`、`home-layout.mjs`、`plasmid-workbench-test.mjs` 汇总全部通过。
- 证据截图（本地 gitignore）：`e2e/shots/plasmid-workbench-map-1440.png`、`plasmid-workbench-seq-1440.png`、`plasmid-workbench-digest-1440.png` 及 390px 对应截图。
