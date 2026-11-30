-- 多维表格（自研引擎）的数据模型。
--
-- 为什么不用 Baserow：Baserow 是外部服务，实验室要能离线部署、要能按门户账号
-- 做行级隔离、要能被审计，还要能和文件空间 / Agent / 生信台账打通。
-- 这里用 PostgreSQL 原生表自研，数据全部留在 labspace 库里，不依赖外部实例。
--
-- 设计要点：
--   * 工作区（workspace）是权限边界，成员角色 admin/editor/viewer。
--   * 行数据存在 data jsonb 里，键是**字段 ID 的字符串**而不是字段名，
--     这样改字段名不会丢历史数据；对外仍按字段名返回（前端契约）。
--   * 视图（view）把筛选 / 排序 / 字段选项整体存成 jsonb，
--     与 Baserow 的 view 子资源一一对应，但不需要额外几张子表。

CREATE TABLE IF NOT EXISTS labspace.dt_workspaces (
    id          bigserial PRIMARY KEY,
    name        text NOT NULL,
    owner_id    text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_members (
    workspace_id bigint NOT NULL REFERENCES labspace.dt_workspaces(id) ON DELETE CASCADE,
    user_id      text NOT NULL,
    role         text NOT NULL DEFAULT 'viewer',
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS labspace.dt_databases (
    id           bigserial PRIMARY KEY,
    workspace_id bigint NOT NULL REFERENCES labspace.dt_workspaces(id) ON DELETE CASCADE,
    name         text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_tables (
    id          bigserial PRIMARY KEY,
    database_id bigint NOT NULL REFERENCES labspace.dt_databases(id) ON DELETE CASCADE,
    name        text NOT NULL,
    position    integer NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_fields (
    id         bigserial PRIMARY KEY,
    table_id   bigint NOT NULL REFERENCES labspace.dt_tables(id) ON DELETE CASCADE,
    name       text NOT NULL,
    type       text NOT NULL,
    options    jsonb NOT NULL DEFAULT '{}'::jsonb,
    position   integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_rows (
    id         bigserial PRIMARY KEY,
    table_id   bigint NOT NULL REFERENCES labspace.dt_tables(id) ON DELETE CASCADE,
    data       jsonb NOT NULL DEFAULT '{}'::jsonb,
    position   bigint NOT NULL DEFAULT 0,
    created_by text,
    updated_by text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_views (
    id               bigserial PRIMARY KEY,
    table_id         bigint NOT NULL REFERENCES labspace.dt_tables(id) ON DELETE CASCADE,
    name             text NOT NULL,
    type             text NOT NULL DEFAULT 'grid',
    filter_type      text NOT NULL DEFAULT 'AND',
    filters_disabled boolean NOT NULL DEFAULT false,
    filters          jsonb NOT NULL DEFAULT '[]'::jsonb,
    filter_groups    jsonb NOT NULL DEFAULT '[]'::jsonb,
    sortings         jsonb NOT NULL DEFAULT '[]'::jsonb,
    field_options    jsonb NOT NULL DEFAULT '{}'::jsonb,
    position         integer NOT NULL DEFAULT 0,
    created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS labspace.dt_comments (
    id         bigserial PRIMARY KEY,
    row_id     bigint NOT NULL REFERENCES labspace.dt_rows(id) ON DELETE CASCADE,
    user_id    text NOT NULL,
    body       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dt_members_user_idx ON labspace.dt_members (user_id);
CREATE INDEX IF NOT EXISTS dt_databases_ws_idx ON labspace.dt_databases (workspace_id);
CREATE INDEX IF NOT EXISTS dt_tables_db_idx ON labspace.dt_tables (database_id);
CREATE INDEX IF NOT EXISTS dt_fields_table_idx ON labspace.dt_fields (table_id, position);
CREATE INDEX IF NOT EXISTS dt_rows_table_idx ON labspace.dt_rows (table_id, position);
CREATE INDEX IF NOT EXISTS dt_views_table_idx ON labspace.dt_views (table_id, position);
CREATE INDEX IF NOT EXISTS dt_comments_row_idx ON labspace.dt_comments (row_id);
