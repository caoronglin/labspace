# 多维表格（自研引擎）

多维表格是平台里「结构化记录实验数据」的那一块：数据表、字段、视图、
筛选排序、批量操作、共享、附件、回收站、种子台账。

**它不再依赖任何外部表格服务。** 数据落在平台自己的 PostgreSQL
（`labspace` 库的 `dt_*` 表），权限按门户账号，���操作进审计。

## 为什么自己实现

外部表格服务（当年的 Baserow）在这个实验室里暴露过几个硬伤：

| 问题 | 自研后的做法 |
| --- | --- |
| 部署依赖外部实例，实验室离线就不可用 | 数据在平台自己的 PostgreSQL 里 |
| 行级隔离只能靠上游的 token 语义 | 门户会话 → 工作区成员角色 → 表/行 |
| 人员指派要靠一张影子表 + 定时同步 | 直接读账号目录，永远是最新的 |
| 想加一个字段类型得等上游支持 | 字段类型是一份本地登记表 |
| 数据在别人的库里，备份与审计都要绕 | 备份、审计、导出都在平台内闭环 |

## 模块

```
backend/app/datatable/
├── fields.py    字段类型系统：类型登记表 + 取值规范化
├── filters.py   视图筛选 / 排序求值（纯函数，可脱离数据库单测）
├── store.py     数据库访问（只存取，不做业务判断）
├── service.py   领域服务：权限、审计、字段/行/视图编排
├── extras.py    周边能力：成员、人员目录、导入导出、附件、回收站、种子台账
└── router.py    HTTP 接口，前缀 /api/datatable
```

前端在 `frontend/src/services/api-datatable.ts` 与
`frontend/src/pages/datatable/`，页面组件是 `frontend/src/pages/TablePage.tsx`。

## 数据模型

迁移文件：`backend/migrations/0003_datatable.sql`（主体）与
`0004_datatable_trash.sql`（回收站）。

```
dt_workspaces  工作区（权限边界）
  ├─ dt_members   成员与角色 admin / editor / viewer
  └─ dt_databases 数据库
       └─ dt_tables 数据表
            ├─ dt_fields  字段
            ├─ dt_rows    行
            └─ dt_views   视图（筛选 / 排序 / 字段选项整体存 jsonb）
dt_trash      回收站（行与表的整份快照）
```

**行数据按字段 ID 存，对外按字段名返回。** 这样改字段名不会丢历史数据，
而前端拿到的仍然是「字段名 → 值」这种直观的结构。

## 字段类型

`text` `long_text` `number` `rating` `boolean` `date` `url` `email`
`phone_number` `duration` `password` `single_select` `multiple_select`
`people` `link_row` `file`

三条硬约束：

1. **取值规范化是唯一的写入口**（`fields.coerce`）。库里不会出现
   "是" / 1 / "true" 这种同义不同形的值，否则筛选和排序立刻失真。
2. **类型是白名单**。未登记的类型一律拒绝。
3. **密码字段只存 PBKDF2 摘要**，明文不落库。

## 权限

角色取自 `fields.ROLES`：

| 角色 | 能力 |
| --- | --- |
| admin | 读写数据 + 管理成员 + 删工作区 / 数据库 / 表 |
| editor | 读写数据 + 改字段 / 视图（不能管成员） |
| viewer | 只读 |

不在工作区里的用户，对该工作区的所有表一律 404 —— 不区分
「无权限」和「不存在」，避免泄露工作区是否存在。

## 筛选与排序

筛选条件与视图配置一一对应，形如
`{"id": 1, "field": 12, "type": "contains", "value": "abc", "group": null}`。

支持的筛选类型：`equal` `not_equal` `contains` `contains_not` `starts_with`
`higher_than` `higher_than_or_equal` `lower_than` `lower_than_or_equal`
`date_is` `date_is_before` `date_is_after`。

求值是**纯函数**（`filters.py`），不碰数据库，因此可以脱离数据库单测，
也不会出现「一半在 SQL 一半在 Python」的口径不一致。

空值恒排在最后（无论升降序）——否则未填值的行会顶在最前面。

## 回收站

删除不是物理删除：行与表先整份快照进 `dt_trash`，管理员可以恢复。

- 删行：快照该行，恢复时按原 id 插回。
- 删表：快照表 + 字段 + 行 + 视图，恢复后结构与数据都回来。

## 审计

所有写操作都进 `labspace.account_audit`（`service._audit`），
与管理端审计页是同一张表，一处能看全。

## 相关文档

- `docs/USER_GUIDE.md` —— 用户视角的操作说明
- `docs/PLATFORM-ARCHITECTURE.md` —— 服务与端口
- `AGENTS.md` —— 硬约束与验证顺序
