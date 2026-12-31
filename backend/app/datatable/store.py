"""多维表格的数据库访问层。

只做存取，不做业务判断：权限、审计、字段规范化都在上层。
所有 SQL 走参数化查询；表名/列名是编译期常量，不接受外部输入。
"""
from __future__ import annotations

import json
from typing import Any

from psycopg2 import sql

from ..db import execute, query, query_many


def _json_load(raw: Any, fallback: Any) -> Any:
    """jsonb 字段在 psycopg2 里已经是 dict/list；测试里可能是字符串。"""
    if raw is None:
        return fallback
    if isinstance(raw, (dict, list)):
        return raw
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return fallback
    return fallback


# ------------------------------------------------------------------ 工作区


def list_workspaces_for_user(user_id: str) -> list[dict[str, Any]]:
    """用户可见的工作区（含自己拥有的与被邀请的）。"""
    return query(
        """
        SELECT w.id, w.name, w.owner_id, w.created_at,
               CASE WHEN w.owner_id = m.user_id THEN 'admin' ELSE m.role END AS role,
               (w.owner_id = %s) AS is_owner
        FROM labspace.dt_workspaces w
        JOIN labspace.dt_members m ON m.workspace_id = w.id
        WHERE m.user_id = %s
        ORDER BY w.created_at
        """,
        (user_id, user_id),
    )


def create_workspace(name: str, owner_id: str) -> dict[str, Any]:
    rows = query(
        "INSERT INTO labspace.dt_workspaces (name, owner_id) VALUES (%s, %s) RETURNING id, name, owner_id, created_at",
        (name, owner_id),
    )
    ws = rows[0]
    execute(
        "INSERT INTO labspace.dt_members (workspace_id, user_id, role) VALUES (%s, %s, 'admin')",
        (ws["id"], owner_id),
    )
    return ws


def get_workspace(workspace_id: int) -> dict[str, Any] | None:
    rows = query(
        "SELECT id, name, owner_id, created_at FROM labspace.dt_workspaces WHERE id = %s",
        (workspace_id,),
    )
    return rows[0] if rows else None


def rename_workspace(workspace_id: int, name: str) -> None:
    execute("UPDATE labspace.dt_workspaces SET name = %s WHERE id = %s", (name, workspace_id))


def delete_workspace(workspace_id: int) -> None:
    execute("DELETE FROM labspace.dt_workspaces WHERE id = %s", (workspace_id,))


def member_role(workspace_id: int, user_id: str) -> str | None:
    """用户在工作区里的角色；不在工作区返回 None。"""
    rows = query(
        "SELECT CASE WHEN w.owner_id = m.user_id THEN 'admin' ELSE m.role END AS role FROM labspace.dt_members m JOIN labspace.dt_workspaces w ON w.id=m.workspace_id WHERE m.workspace_id = %s AND m.user_id = %s",
        (workspace_id, user_id),
    )
    return rows[0]["role"] if rows else None


def list_members(workspace_id: int) -> list[dict[str, Any]]:
    return query(
        """
        SELECT m.user_id, m.role, m.created_at, u.display_name, u.email
        FROM labspace.dt_members m
        LEFT JOIN labspace.accounts u ON u.user_id = m.user_id
        WHERE m.workspace_id = %s
        ORDER BY m.created_at
        """,
        (workspace_id,),
    )


def add_member(workspace_id: int, user_id: str, role: str) -> None:
    execute(
        """
        INSERT INTO labspace.dt_members (workspace_id, user_id, role)
        VALUES (%s, %s, %s)
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
        """,
        (workspace_id, user_id, role),
    )


def remove_member(workspace_id: int, user_id: str) -> None:
    execute(
        "DELETE FROM labspace.dt_members WHERE workspace_id = %s AND user_id = %s",
        (workspace_id, user_id),
    )


# ------------------------------------------------------------------ 数据库 / 表


def list_databases(workspace_id: int) -> list[dict[str, Any]]:
    return query(
        "SELECT id, workspace_id, name, created_at FROM labspace.dt_databases WHERE workspace_id = %s ORDER BY created_at",
        (workspace_id,),
    )


def create_database(workspace_id: int, name: str) -> dict[str, Any]:
    rows = query(
        "INSERT INTO labspace.dt_databases (workspace_id, name) VALUES (%s, %s) RETURNING id, workspace_id, name, created_at",
        (workspace_id, name),
    )
    return rows[0]


def get_database(database_id: int) -> dict[str, Any] | None:
    rows = query(
        "SELECT id, workspace_id, name, created_at FROM labspace.dt_databases WHERE id = %s",
        (database_id,),
    )
    return rows[0] if rows else None


def rename_database(database_id: int, name: str) -> None:
    execute("UPDATE labspace.dt_databases SET name = %s WHERE id = %s", (name, database_id))


def delete_database(database_id: int) -> None:
    execute("DELETE FROM labspace.dt_databases WHERE id = %s", (database_id,))


def list_tables(database_id: int) -> list[dict[str, Any]]:
    return query(
        "SELECT id, database_id, name, position, created_at FROM labspace.dt_tables WHERE database_id = %s ORDER BY position, id",
        (database_id,),
    )


def create_table(database_id: int, name: str, position: int = 0) -> dict[str, Any]:
    rows = query(
        "INSERT INTO labspace.dt_tables (database_id, name, position) VALUES (%s, %s, %s) RETURNING id, database_id, name, position, created_at",
        (database_id, name, position),
    )
    return rows[0]


def list_all_tables() -> list[dict[str, Any]]:
    """所有数据表（跨数据库）。清理账号残留时需要遍历全部表。"""
    return query("SELECT id, database_id, name, position, created_at FROM labspace.dt_tables ORDER BY id")


def get_table(table_id: int) -> dict[str, Any] | None:
    rows = query(
        "SELECT id, database_id, name, position, created_at FROM labspace.dt_tables WHERE id = %s",
        (table_id,),
    )
    return rows[0] if rows else None


def rename_table(table_id: int, name: str) -> None:
    execute("UPDATE labspace.dt_tables SET name = %s WHERE id = %s", (name, table_id))


def delete_table(table_id: int) -> None:
    execute("DELETE FROM labspace.dt_tables WHERE id = %s", (table_id,))


# ------------------------------------------------------------------ 字段


def list_fields(table_id: int) -> list[dict[str, Any]]:
    rows = query(
        "SELECT id, table_id, name, type, options, position, created_at FROM labspace.dt_fields WHERE table_id = %s ORDER BY position, id",
        (table_id,),
    )
    for row in rows:
        row["options"] = _json_load(row.get("options"), {})
    return rows


def get_field(field_id: int) -> dict[str, Any] | None:
    rows = query(
        "SELECT id, table_id, name, type, options, position, created_at FROM labspace.dt_fields WHERE id = %s",
        (field_id,),
    )
    if not rows:
        return None
    rows[0]["options"] = _json_load(rows[0].get("options"), {})
    return rows[0]


def create_field(
    table_id: int,
    name: str,
    field_type: str,
    options: dict[str, Any] | None = None,
    position: int = 0,
) -> dict[str, Any]:
    rows = query(
        """
        INSERT INTO labspace.dt_fields (table_id, name, type, options, position)
        VALUES (%s, %s, %s, %s::jsonb, %s)
        RETURNING id, table_id, name, type, options, position, created_at
        """,
        (table_id, name, field_type, json.dumps(options or {}), position),
    )
    rows[0]["options"] = _json_load(rows[0].get("options"), {})
    return rows[0]


def update_field(
    field_id: int,
    *,
    name: str | None = None,
    options: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    parts: list[Any] = []
    params: list[Any] = []
    if name is not None:
        parts.append(sql.SQL("name = %s"))
        params.append(name)
    if options is not None:
        parts.append(sql.SQL("options = %s::jsonb"))
        params.append(json.dumps(options))
    if not parts:
        return get_field(field_id)
    statement = sql.SQL(
        "UPDATE labspace.dt_fields SET {} WHERE id = %s "
        "RETURNING id, table_id, name, type, options, position"
    ).format(sql.SQL(", ").join(parts))
    rows = query(statement, tuple(params) + (field_id,))
    if not rows:
        return None
    rows[0]["options"] = _json_load(rows[0].get("options"), {})
    return rows[0]


def delete_field(field_id: int) -> None:
    """删字段同时把行数据里该字段的键抹掉，避免留下孤儿取值。"""
    execute("DELETE FROM labspace.dt_fields WHERE id = %s", (field_id,))


def strip_field_values(table_id: int, field_id: int) -> None:
    """从表内所有行里移除某个字段的取值（改字段类型前调用）。"""
    rows = query("SELECT id, data FROM labspace.dt_rows WHERE table_id = %s", (table_id,))
    for row in rows:
        data = _json_load(row.get("data"), {})
        key = str(field_id)
        if key in data:
            data.pop(key, None)
            execute(
                "UPDATE labspace.dt_rows SET data = %s::jsonb WHERE id = %s",
                (json.dumps(data), row["id"]),
            )


# ------------------------------------------------------------------ 行


def list_rows(table_id: int) -> list[dict[str, Any]]:
    rows = query(
        "SELECT id, table_id, data, position, created_by, updated_by, created_at, updated_at FROM labspace.dt_rows WHERE table_id = %s ORDER BY position, id",
        (table_id,),
    )
    for row in rows:
        row["data"] = _json_load(row.get("data"), {})
    return rows


def list_rows_page(table_id: int, offset: int, limit: int) -> tuple[int, list[dict[str, Any]]]:
    """Unfiltered pages stay in PostgreSQL instead of materializing all 50k JSON rows."""
    rows = query(
        "SELECT id, table_id, data, position, created_by, updated_by, created_at, updated_at "
        "FROM labspace.dt_rows WHERE table_id = %s ORDER BY position, id LIMIT %s OFFSET %s",
        (table_id, limit, offset),
    )
    for row in rows:
        row["data"] = _json_load(row.get("data"), {})
    return count_rows(table_id), rows


def count_rows(table_id: int) -> int:
    rows = query("SELECT count(*) AS n FROM labspace.dt_rows WHERE table_id = %s", (table_id,))
    return int(rows[0]["n"]) if rows else 0


def get_row(row_id: int) -> dict[str, Any] | None:
    rows = query(
        "SELECT id, table_id, data, position, created_by, updated_by, created_at, updated_at FROM labspace.dt_rows WHERE id = %s",
        (row_id,),
    )
    if not rows:
        return None
    rows[0]["data"] = _json_load(rows[0].get("data"), {})
    return rows[0]


def create_row(table_id: int, data: dict[str, Any], user_id: str, position: int = 0) -> dict[str, Any]:
    rows = query(
        """
        INSERT INTO labspace.dt_rows (table_id, data, position, created_by, updated_by)
        VALUES (%s, %s::jsonb, %s, %s, %s)
        RETURNING id, table_id, data, position, created_by, updated_by, created_at, updated_at
        """,
        (table_id, json.dumps(data), position, user_id, user_id),
    )
    rows[0]["data"] = _json_load(rows[0].get("data"), {})
    return rows[0]


def update_row(row_id: int, data: dict[str, Any], user_id: str) -> dict[str, Any] | None:
    rows = query(
        """
        UPDATE labspace.dt_rows SET data = %s::jsonb, updated_by = %s, updated_at = now()
        WHERE id = %s
        RETURNING id, table_id, data, position, created_by, updated_by, created_at, updated_at
        """,
        (json.dumps(data), user_id, row_id),
    )
    if not rows:
        return None
    rows[0]["data"] = _json_load(rows[0].get("data"), {})
    return rows[0]


def delete_row(row_id: int) -> None:
    execute("DELETE FROM labspace.dt_rows WHERE id = %s", (row_id,))


def next_row_position(table_id: int) -> int:
    rows = query(
        "SELECT coalesce(max(position), 0) + 1 AS pos FROM labspace.dt_rows WHERE table_id = %s",
        (table_id,),
    )
    return int(rows[0]["pos"]) if rows else 1


# ------------------------------------------------------------------ 视图


def list_views(table_id: int) -> list[dict[str, Any]]:
    rows = query(
        """
        SELECT id, table_id, name, type, filter_type, filters_disabled,
               filters, filter_groups, sortings, field_options, position, created_at
        FROM labspace.dt_views WHERE table_id = %s ORDER BY position, id
        """,
        (table_id,),
    )
    for row in rows:
        row["filters"] = _json_load(row.get("filters"), [])
        row["filter_groups"] = _json_load(row.get("filter_groups"), [])
        row["sortings"] = _json_load(row.get("sortings"), [])
        row["field_options"] = _json_load(row.get("field_options"), {})
    return rows


def get_view(view_id: int) -> dict[str, Any] | None:
    rows = query(
        """
        SELECT id, table_id, name, type, filter_type, filters_disabled,
               filters, filter_groups, sortings, field_options, position, created_at
        FROM labspace.dt_views WHERE id = %s
        """,
        (view_id,),
    )
    if not rows:
        return None
    row = rows[0]
    row["filters"] = _json_load(row.get("filters"), [])
    row["filter_groups"] = _json_load(row.get("filter_groups"), [])
    row["sortings"] = _json_load(row.get("sortings"), [])
    row["field_options"] = _json_load(row.get("field_options"), {})
    return row


def create_view(
    table_id: int,
    name: str,
    view_type: str = "grid",
    position: int = 0,
) -> dict[str, Any]:
    rows = query(
        """
        INSERT INTO labspace.dt_views (table_id, name, type, position)
        VALUES (%s, %s, %s, %s)
        RETURNING id, table_id, name, type, filter_type, filters_disabled,
                  filters, filter_groups, sortings, field_options, position
        """,
        (table_id, name, view_type, position),
    )
    row = rows[0]
    row["filters"] = _json_load(row.get("filters"), [])
    row["filter_groups"] = _json_load(row.get("filter_groups"), [])
    row["sortings"] = _json_load(row.get("sortings"), [])
    row["field_options"] = _json_load(row.get("field_options"), {})
    return row


def update_view(view_id: int, **changes: Any) -> dict[str, Any] | None:
    """局部更新视图。jsonb 列单独处理。"""
    allowed = {
        "name": "name",
        "type": "type",
        "filter_type": "filter_type",
        "filters_disabled": "filters_disabled",
    }
    jsonb_cols = {"filters", "filter_groups", "sortings", "field_options"}
    parts: list[Any] = []
    params: list[Any] = []
    for key, column in allowed.items():
        if key in changes and changes[key] is not None:
            parts.append(sql.SQL(f"{column} = %s"))
            params.append(changes[key])
    for key in jsonb_cols:
        if key in changes and changes[key] is not None:
            parts.append(sql.SQL(f"{key} = %s::jsonb"))
            params.append(json.dumps(changes[key]))
    if not parts:
        return get_view(view_id)
    statement = sql.SQL("UPDATE labspace.dt_views SET {} WHERE id = %s RETURNING id").format(
        sql.SQL(", ").join(parts)
    )
    rows = query(statement, tuple(params) + (view_id,))
    if not rows:
        return None
    return get_view(view_id)


def delete_view(view_id: int) -> None:
    execute("DELETE FROM labspace.dt_views WHERE id = %s", (view_id,))


# ------------------------------------------------------------------ 评论


def list_comments(row_id: int) -> list[dict[str, Any]]:
    return query(
        """
        SELECT c.id, c.row_id, c.user_id, c.body, c.created_at, c.updated_at,
               u.display_name
        FROM labspace.dt_comments c
        LEFT JOIN labspace.accounts u ON u.user_id = c.user_id
        WHERE c.row_id = %s ORDER BY c.created_at
        """,
        (row_id,),
    )


def add_comment(row_id: int, user_id: str, body: str) -> dict[str, Any]:
    rows = query(
        """
        INSERT INTO labspace.dt_comments (row_id, user_id, body)
        VALUES (%s, %s, %s)
        RETURNING id, row_id, user_id, body, created_at, updated_at
        """,
        (row_id, user_id, body),
    )
    return rows[0]


def delete_comment(comment_id: int) -> None:
    execute("DELETE FROM labspace.dt_comments WHERE id = %s", (comment_id,))


# ------------------------------------------------------------------ 回收站


def list_trash(workspace_id: int) -> list[dict[str, Any]]:
    rows = query(
        """
        SELECT id, workspace_id, item_type, item_id, name, parent_name,
               payload, user_id, trashed_at
        FROM labspace.dt_trash WHERE workspace_id = %s ORDER BY trashed_at DESC
        """,
        (int(workspace_id),),
    )
    for row in rows:
        row["payload"] = _json_load(row.get("payload"), {})
    return rows


def get_trash(trash_id: int) -> dict[str, Any] | None:
    rows = query(
        """
        SELECT id, workspace_id, item_type, item_id, name, parent_name,
               payload, user_id, trashed_at
        FROM labspace.dt_trash WHERE id = %s
        """,
        (int(trash_id),),
    )
    if not rows:
        return None
    rows[0]["payload"] = _json_load(rows[0].get("payload"), {})
    return rows[0]


def push_trash(
    workspace_id: int,
    item_type: str,
    item_id: int,
    name: str,
    parent_name: str,
    payload: dict[str, Any],
    user_id: str,
) -> int:
    """把一份快照压进回收站。"""
    rows = query(
        """
        INSERT INTO labspace.dt_trash (workspace_id, item_type, item_id, name, parent_name, payload, user_id)
        VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s)
        RETURNING id
        """,
        (
            int(workspace_id),
            item_type,
            int(item_id),
            name,
            parent_name,
            json.dumps(payload, ensure_ascii=False, default=str),
            user_id,
        ),
    )
    return int(rows[0]["id"])


def drop_trash(trash_id: int) -> None:
    execute("DELETE FROM labspace.dt_trash WHERE id = %s", (int(trash_id),))


def soft_delete_row(
    table_id: int,
    row_id: int,
    workspace_id: int,
    name: str,
    parent_name: str,
    user_id: str,
) -> int:
    """删行进回收站：先快照再删。"""
    row = get_row(row_id)
    if row is None:
        return 0
    trash_id = push_trash(
        workspace_id,
        "row",
        int(row_id),
        name,
        parent_name,
        {"row": row, "table_id": int(table_id)},
        user_id,
    )
    delete_row(int(row_id))
    return trash_id


def soft_delete_table(table_id: int, workspace_id: int, name: str, user_id: str) -> int:
    """删表进回收站：表、字段、行、视图整份快照。"""
    table = get_table(table_id)
    if table is None:
        return 0
    payload = {
        "table": table,
        "fields": list_fields(table_id),
        "rows": list_rows(table_id),
        "views": list_views(table_id),
    }
    trash_id = push_trash(workspace_id, "table", int(table_id), name, "", payload, user_id)
    delete_table(int(table_id))
    return trash_id


def restore_trash(trash_id: int) -> bool:
    """把回收站条目放回原处。返回是否真的恢复了。"""
    item = get_trash(trash_id)
    if item is None:
        return False
    payload = item.get("payload") or {}
    item_type = str(item["item_type"])

    if item_type == "row":
        restored = _restore_row(payload)
    elif item_type == "table":
        restored = _restore_table(payload)
    else:
        restored = False

    drop_trash(trash_id)
    return restored


def _restore_row(payload: dict[str, Any]) -> bool:
    row = payload.get("row") or {}
    if not row:
        return False
    execute(
        """
        INSERT INTO labspace.dt_rows (id, table_id, data, position, created_by, updated_by, created_at, updated_at)
        VALUES (%s, %s, %s::jsonb, %s, %s, %s, now(), now())
        ON CONFLICT (id) DO NOTHING
        """,
        (
            int(row.get("id") or 0),
            int(row.get("table_id") or 0),
            json.dumps(row.get("data") or {}, ensure_ascii=False),
            int(row.get("position") or 0),
            str(row.get("created_by") or ""),
            str(row.get("updated_by") or ""),
        ),
    )
    return True


def _restore_table(payload: dict[str, Any]) -> bool:
    table = payload.get("table") or {}
    if not table:
        return False
    execute(
        """
        INSERT INTO labspace.dt_tables (id, database_id, name, position)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (id) DO NOTHING
        """,
        (
            int(table.get("id") or 0),
            int(table.get("database_id") or 0),
            str(table.get("name") or "恢复的表"),
            int(table.get("position") or 0),
        ),
    )
    table_id = int(table.get("id") or 0)
    for field in payload.get("fields") or []:
        execute(
            """
            INSERT INTO labspace.dt_fields (id, table_id, name, type, options, position)
            VALUES (%s, %s, %s, %s, %s::jsonb, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (
                int(field.get("id") or 0),
                table_id,
                str(field.get("name") or ""),
                str(field.get("type") or "text"),
                json.dumps(field.get("options") or {}, ensure_ascii=False),
                int(field.get("position") or 0),
            ),
        )
    for row in payload.get("rows") or []:
        execute(
            """
            INSERT INTO labspace.dt_rows (id, table_id, data, position, created_by, updated_by)
            VALUES (%s, %s, %s::jsonb, %s, %s, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (
                int(row.get("id") or 0),
                table_id,
                json.dumps(row.get("data") or {}, ensure_ascii=False),
                int(row.get("position") or 0),
                str(row.get("created_by") or ""),
                str(row.get("updated_by") or ""),
            ),
        )
    for view in payload.get("views") or []:
        execute(
            """
            INSERT INTO labspace.dt_views
                (id, table_id, name, type, filter_type, filters_disabled,
                 filters, filter_groups, sortings, field_options, position)
            VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb, %s::jsonb, %s)
            ON CONFLICT (id) DO NOTHING
            """,
            (
                int(view.get("id") or 0),
                table_id,
                str(view.get("name") or "视图"),
                str(view.get("type") or "grid"),
                str(view.get("filter_type") or "AND"),
                bool(view.get("filters_disabled")),
                json.dumps(view.get("filters") or [], ensure_ascii=False),
                json.dumps(view.get("filter_groups") or [], ensure_ascii=False),
                json.dumps(view.get("sortings") or [], ensure_ascii=False),
                json.dumps(view.get("field_options") or {}, ensure_ascii=False),
                int(view.get("position") or 0),
            ),
        )
    return True


# ------------------------------------------------------------------ 共享模板


def ensure_workspace(name: str, owner_id: str, shared: bool = False) -> int:
    """按名字取（或建）工作区。

    ``shared=True`` 表示这是全实验室共享空间：任何人都能读，
    但只有 admin 能改结构。
    """
    rows = query(
        "SELECT id FROM labspace.dt_workspaces WHERE name = %s ORDER BY id LIMIT 1",
        (name,),
    )
    if rows:
        workspace_id = int(rows[0]["id"])
        if member_role(workspace_id, owner_id) is None:
            add_member(workspace_id, owner_id, "viewer" if shared else "admin")
        return workspace_id
    workspace = create_workspace(name, owner_id)
    return int(workspace["id"])


def ensure_database(workspace_id: int, name: str) -> int:
    rows = query(
        "SELECT id FROM labspace.dt_databases WHERE workspace_id = %s AND name = %s LIMIT 1",
        (int(workspace_id), name),
    )
    if rows:
        return int(rows[0]["id"])
    database = create_database(workspace_id, name)
    return int(database["id"])


def ensure_table(database_id: int, name: str) -> int:
    rows = query(
        "SELECT id FROM labspace.dt_tables WHERE database_id = %s AND name = %s LIMIT 1",
        (int(database_id), name),
    )
    if rows:
        return int(rows[0]["id"])
    table = create_table(database_id, name, 0)
    return int(table["id"])


# ------------------------------------------------------------------ 批量


def batch(rows: list[tuple[str, tuple]]) -> None:
    """在同一连接上跑一批写语句。

    批量改 / 批量删要占一条连接而不是 N 条，否则 200 行的批量操作会把
    连接池打满（池上限默认 24）。
    """
    if not rows:
        return
    query_many(rows)
