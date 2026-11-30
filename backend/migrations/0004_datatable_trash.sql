-- 多维表格的回收站。
--
-- 删除不是物理删除：行与表先整份快照进 dt_trash，管理员可以从回收站恢复。
-- 表的快照含字段、行与视图，恢复后结构与数据都回来。

CREATE TABLE IF NOT EXISTS labspace.dt_trash (
    id           bigserial PRIMARY KEY,
    workspace_id bigint NOT NULL REFERENCES labspace.dt_workspaces(id) ON DELETE CASCADE,
    item_type    text NOT NULL,
    item_id      bigint NOT NULL,
    name         text NOT NULL,
    parent_name  text NOT NULL DEFAULT '',
    payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
    user_id      text NOT NULL,
    trashed_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS dt_trash_ws_idx ON labspace.dt_trash (workspace_id, trashed_at DESC);
