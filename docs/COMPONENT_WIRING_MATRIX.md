# 组件衔接与功能对应清单

日期：2026-12-24
范围：门户、生信实训平台、Primer、管理端的关键入口/按钮/深链/接口对应关系。
状态：✅ 已验证 · 🛠 本轮修复后验证 · ⏭ 未覆盖（附原因）。

## 1. 清单

| # | 入口 / 控件 | 路由 / 接口 | 状态、缓存与持久化 | 验证 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 1 | 登录表单 | `POST /api/auth/login` → `GET /api/auth/me` | `AuthContext` 保存会话用户；未登录访问受保护路由跳 `/login` | e2e `sso-flow`、`oidc-multi`；学生/管理员真实登录 | ✅ |
| 2 | 命令面板 `⌘K` | 导航注册表 + `GET /api/corpus` | 选中命令后 `navigate`；Esc 关闭并把焦点还给触发按钮 | 浏览器实测：打开→输入“绘图”→进入 `/plot`；Esc 后 `activeElement` 回到 header 触发按钮 | 🛠 |
| 3 | 首页 Hero 搜索建议 | `GET /api/search/suggest` | `ahooks useRequest`（manual + 250ms 防抖）；点击建议进入 `/search?q=` | 快速输入 4 个字符仅 **1** 次请求；输入“生物”出现建议 | 🛠 |
| 4 | 统一搜索页提交 | `/search?q=&scope=&categories=&page=` | 提交新词 **push** 历史；范围/分类/翻页 **replace** | `q=brca1` → `q=tp53` 后退恢复 `q=brca1` 与输入框 | 🛠 |
| 5 | 课程中心搜索/分类 | `GET /api/v1/courses?keyword&category` | React Query key 含全部变量；清空筛选恢复全量 | 3 字符仅 1 次请求；结果 2 门、统计 2 门/16 课时；清空恢复 5 门/42 课时 | ✅ |
| 6 | 课程详情目录 / 上下章 / 继续学习 | `?module=<position>`（可带 `?lesson=`） | URL 为位置真源；刷新、前进/后退恢复；`lesson` 优先并纠正残留 `module` | 第 3 章刷新仍第 3 章；后退回第 3 章；`?module=1&lesson=<第3章自测>` 规范化为 `module=3` 且打开自测 Tab | 🛠 |
| 7 | 随堂自测 | 本地题库 + `localStorage bio:enhanced:<course>:<chapter>:v1` | 交卷锁定、得分、解析；重做错题保留答对项；刷新恢复 | 3 题交卷（1 对 2 错）→ 重做错题保留 1 项 → 刷新仍保留；下一章 CTA 可跳转 | 🛠 |
| 8 | 加入课程 / 标记课时完成 | `POST /api/v1/courses/{id}/enroll`、`POST .../lessons/{id}/progress` | 更新 `course_enrollments.progress` 并失效课程/工作台查询 | 可回滚测试：加入后完成 1/8 → Hero 13%、目录 1/8、“已加入”筛选 1 张卡；测试后删除本次 1 条选课与 1 条进度，数据恢复 | ✅ |
| 9 | 文件源切换 / 搜索 | `GET /api/files?source=...` | URL `source/scope/dir/q`；切换源丢弃旧选择 | 公共质粒切换仅 1 次请求；勾选后切源选中数归零 | ✅ |
| 10 | 文件工具栏（新建/上传/回收站/刷新） | Modal/Upload + 列表重取 | 窄屏图标化但保留 `aria-label`；桌面保留文字 | 390 六个按钮一行、名称完整；1440 文字可见 | 🛠 |
| 11 | 绘图模板/数据/渲染 | `GET /api/next/v1/plot/meta`、`POST /jobs`、`GET /jobs/{id}` | 任务轮询 1.5s 直到终态；错误态可重试 | 注入 meta 500 → “绘图模板加载失败”+重试；移除故障后重试恢复模板；移动端参数区默认收起（1599→1249px） | 🛠 |
| 12 | 生信工作区终端 | `POST /api/v1/terminal/sessions` + WebSocket | 会话/连接状态分离；面板 Tab 记忆到 localStorage | 1440/1199/1024/390 四个 Tab 全可见；≤1200 使用“终端 + 下方面板”堆叠 | 🛠 |
| 13 | 实验详情 → 工作区 | `GET /api/v1/labs/{id}` → `/workspace?labId=` | Hero + 分节内容 + sticky 信息栏；单一主 CTA | 1440/390 无溢出；打开工作区终端按钮仅 1 个；工作区清单 4 步/4 复选框 | 🛠 |
| 14 | 管理端账号表 | `GET /admin/accounts`（门户 API） | `accountTotal` 为真实账号数；分组模式关闭分页 | 分组标题“共 15 个账号”，组人数 3+2+10=15；平铺分页 15 | 🛠 |
| 15 | 管理端重置口令弹窗 | `POST` 账号口令接口 | 取消时 `pwForm.resetFields()` | 输入口令 → Esc 取消 → 重新打开为空 | 🛠 |
| 16 | SSH 新建连接表单 | 本地校验 → `POST /api/ssh/connections` | 校验失败不提交 | 空表单：4 条字段错误、POST 0、pageerror 0（修复前 pageerror “Object”） | 🛠 |
| 17 | 权限拒绝 | `/admin/*` 由 `RequireAdmin` 守卫 | 学生看到 403 页，不渲染管理数据 | 学生访问 `/admin`、`/admin/users` 均为“无访问权限”，`h1` 正确 | ✅ |
| 18 | 生信资源导航 | `/bio-nav` | 分类 `h2`；窄屏折叠；搜索/筛选自动展开 | 390：30000px 上限 → 3335px，9 个 h2/9 个切换；搜索 fastp 后 1687px/1 分类；1440 全展开 11085px | 🛠 |

## 2. 未覆盖与限制

- ⏭ **成功写入类**的端到端流程（真正上传文件、创建 SSH 连接、重置口令、发布公告）未在真实账号上提交，以免修改用户数据；已验证校验、取消、错误路径与权限边界。
- ⏭ **Agent 对话生成**受上游 MiniMax 余额不足（402）限制，只验证了错误提示与界面状态，未验证成功回答。
- ⏭ **支付/充值、外部凭据**不在范围。
- 管理端移动端 Tabs 仍使用 AntD“更多”下拉（可用，未自定义）。
- 生信导航桌面端仍完整展开（移动端已折叠）。

## 3. 证据位置

- 问题矩阵与修复记录：`docs/CONSISTENCY_AUDIT_2026-12-24.md`
- 布局扫描脚本：`e2e/consistency-scan.mjs`
- 扫描结果：`e2e/shots/ux-audit/consistency-scan.json`（51 次加载）
- 前后对照清单：`e2e/shots/ux-audit/before-after-manifest.json`
- 截图：`e2e/shots/ux-audit/scan-*.png`、`before/`、`after/`
- e2e 日志：`e2e/shots/ux-audit/regression-goal3.log`、`regression-goal3-final.log`
