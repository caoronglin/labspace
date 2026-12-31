"""多维表格的领域服务。

把「谁能干什么」「数据怎么变形」「写操作留什么痕」集中在这里，
路由层只做参数校验与 HTTP 语义。

权限模型（角色取自 :data:`app.datatable.fields.ROLES`）：

============  ==================================================
角色          能力
============  ==================================================
admin         读写数据 + 管理成员 + 删工作区 / 数据库 / 表
editor        读写数据 + 改字段 / 视图（不能管成员）
viewer        只读
============  ==================================================

审计：所有写操作都进 ``labspace.audit``，与平台其它模块同一张表，
这样管理端的审计页能一处看全。
"""
from __future__ import annotations

from typing import Any
from datetime import date

from ..audit import record
from . import store
from .fields import (
    ROLE_RANK,
    FieldError,
    coerce,
    display,
    known_type,
)
from .filters import row_matches, search_matches, sorted_rows

#: 单表最大行数。防止有人把表当数据库用，把磁盘写满。
MAX_ROWS_PER_TABLE = 50_000
#: 单次批量操作的最大条数。
MAX_BATCH = 200
#: 单页最大行数。
MAX_PAGE_SIZE = 500


def user_id_of(user: dict[str, Any]) -> str:
    """取门户用户 id。

    门户会话的 claims 用 ``sub``（OIDC 标准）存用户标识；``user_id``
    只是历史别名。统一在这里收口，别让各模块各写一份。
    """
    return str(user.get("sub") or user.get("user_id") or "")


class PermissionError_(PermissionError):
    """权限不足。路由层翻译成 403。"""


class NotFoundError(LookupError):
    """对象不存在或对当前用户不可见。路由层翻译成 404。"""


# ------------------------------------------------------------------ 权限


def require_role(workspace_id: int, user_id: str, minimum: str) -> str:
    """校验用户在工作区里的权限等级，返回其角色。"""
    role = store.member_role(workspace_id, user_id)
    if role is None:
        # 对不存在的工作区不区分"无权限"和"不存在"，避免泄露工作区是否存在。
        raise NotFoundError("工作区不存在")
    if ROLE_RANK.get(role, 0) < ROLE_RANK.get(minimum, 99):
        raise PermissionError_("权限不足")
    return role


def _table_workspace(table_id: int) -> tuple[dict[str, Any], dict[str, Any]]:
    """返回 (表, 工作区)。表不存在抛 :class:`NotFoundError`。"""
    table = store.get_table(table_id)
    if table is None:
        raise NotFoundError("数据表不存在")
    database = store.get_database(table["database_id"])
    if database is None:
        raise NotFoundError("数据库不存在")
    workspace = store.get_workspace(database["workspace_id"])
    if workspace is None:
        raise NotFoundError("工作区不存在")
    return table, workspace


def workspace_of(table_id: int) -> dict[str, Any]:
    """取表所属的工作区。多数操作只需要工作区来做权限判定。"""
    _table, workspace = _table_workspace(table_id)
    return workspace


def table_workspace_id(table_id: int) -> int:
    """取表所属工作区 ID（只做归属判断，不做权限判断）。"""
    workspace = workspace_of(table_id)
    return int(workspace["id"])


# ------------------------------------------------------------------ 字段序列化


def field_payload(field: dict[str, Any], *, primary: bool = False) -> dict[str, Any]:
    """把字段转成前端约定的结构。

    字段名与 Baserow 保持一致是为了让前端表格组件零改动复用：
    ``select_options`` / ``primary`` / ``read_only`` 等键名不变。
    """
    options = field.get("options") or {}
    select_options = [
        {"id": int(o.get("id", 0)), "value": str(o.get("value", "")), "color": str(o.get("color", "blue"))}
        for o in options.get("select_options", [])
    ]
    payload: dict[str, Any] = {
        "id": int(field["id"]),
        "name": str(field["name"]),
        "type": str(field["type"]),
        "primary": bool(primary),
        "read_only": bool(field["type"] in ("people", "link_row", "file")),
        "select_options": select_options,
    }
    if field["type"] == "link_row":
        payload["link_row_table_id"] = options.get("link_row_table_id")
    if field["type"] == "people":
        payload["people"] = True
    if options.get("description"):
        payload["description"] = str(options["description"])
    return payload


def fields_payload(table_id: int) -> list[dict[str, Any]]:
    """返回表的字段列表，第一个字段是主字段（primary）。"""
    fields = store.list_fields(table_id)
    return [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]


def fields_by_id(table_id: int) -> dict[int, dict[str, Any]]:
    return {int(f["id"]): field_payload(f) for f in store.list_fields(table_id)}


# ------------------------------------------------------------------ 行序列化


def row_payload(row: dict[str, Any], fields: list[dict[str, Any]]) -> dict[str, Any]:
    """把行转成前端约定的结构：``{"id": 1, "<字段名>": 值}``。

    库里的键是字段 ID，这里换成字段名 —— 与 Baserow 的 API 形状一致，
    前端表格组件可以直接用。改字段名时历史数据不会丢，因为落库用的是 ID。
    """
    payload: dict[str, Any] = {"id": int(row["id"])}
    data = row.get("data") or {}
    for field in fields:
        payload[str(field["name"])] = data.get(str(field["id"]))
    return payload


def _prepare_values(
    values: dict[str, Any],
    fields: list[dict[str, Any]],
    table_id: int,
) -> dict[str, Any]:
    """把「字段名 → 值」规范化成「字段 ID → 值」。

    只接受表里真实存在的字段名；未知字段直接报错，避免拼错字段名时
    静默丢数据。
    """
    by_name = {str(f["name"]): f for f in fields}
    prepared: dict[str, Any] = {}
    for name, value in values.items():
        field = by_name.get(str(name))
        if field is None:
            raise FieldError(f"未知字段：{name}")
        if field["type"] == "password" and value in ("", None):
            # 密码字段留空表示"不改动"，由调用方决定跳过。
            continue
        prepared[str(field["id"])] = coerce(field, value)
    return prepared


def _merge_row_data(
    row: dict[str, Any],
    values: dict[str, Any],
    fields: list[dict[str, Any]],
    table_id: int,
) -> dict[str, Any]:
    """把新值合并进行内。更新接口是部分更新：只传要改的字段。"""
    current = dict(row.get("data") or {})
    for name, value in values.items():
        field = next((f for f in fields if str(f["name"]) == str(name)), None)
        if field is None:
            raise FieldError(f"未知字段：{name}")
        if field["type"] == "password" and value in ("", None):
            continue
        current[str(field["id"])] = coerce(field, value)
    return current


# ------------------------------------------------------------------ 读


def overview(user: dict[str, Any]) -> dict[str, Any]:
    """工作区总览。前端用它渲染工作区切换器。"""
    workspaces = []
    for ws in store.list_workspaces_for_user(user_id_of(user)):
        databases = [
            {"id": int(d["id"]), "name": str(d["name"])}
            for d in store.list_databases(int(ws["id"]))
        ]
        workspaces.append(
            {
                "id": int(ws["id"]),
                "name": str(ws["name"]),
                "databases": databases,
                "role": str(ws.get("role") or "viewer"),
                "is_owner": bool(ws.get("is_owner")),
            }
        )
    return {"admin": bool(user.get("is_admin")), "workspaces": workspaces}


def list_tables(database_id: int, user: dict[str, Any]) -> list[dict[str, Any]]:
    database = store.get_database(database_id)
    if database is None:
        raise NotFoundError("数据库不存在")
    require_role(int(database["workspace_id"]), user_id_of(user), "viewer")
    return [
        {"id": int(t["id"]), "name": str(t["name"]), "position": int(t["position"])}
        for t in store.list_tables(database_id)
    ]


def list_rows(
    table_id: int,
    user: dict[str, Any],
    *,
    page: int = 1,
    size: int = 50,
    search: str = "",
    view_id: int | None = None,
    order_by: str = "",
    date_field: int | None = None,
    date_from: str = "",
    date_to: str = "",
) -> dict[str, Any]:
    """Permission-scoped view, calendar range, sorting and pagination."""
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    fields = store.list_fields(table_id)
    field_payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    by_id = {int(f["id"]): p for f, p in zip(fields, field_payloads, strict=True)}
    view = store.get_view(view_id) if view_id else None
    if view_id and (view is None or int(view["table_id"]) != int(table_id)):
        raise NotFoundError("当前工作表没有这个视图")
    active_filters = (view.get("filters") or []) if view and not view.get("filters_disabled") else []
    sorts = (view.get("sortings") or []) if view else []
    if not view and order_by:
        desc = order_by.startswith("-")
        name = order_by[1:] if desc else order_by
        field = next((f for f in field_payloads if f["name"] == name), None)
        if not field or field["type"] in ("file", "password"):
            raise FieldError("不支持的排序字段")
        sorts = [{"field":field["id"],"order":"DESC" if desc else "ASC"}]
    if date_field is not None or date_from or date_to:
        if date_field not in by_id or by_id[date_field]["type"] != "date":
            raise FieldError("请选择当前表的日期字段")
        try:
            start_date, end_date = date.fromisoformat(date_from), date.fromisoformat(date_to)
        except ValueError as exc:
            raise FieldError("日历日期范围不合法") from exc
        if start_date > end_date or (end_date-start_date).days > 366:
            raise FieldError("日历日期范围无效或超过一年")
    page = max(1, int(page))
    size = max(1, min(int(size), MAX_PAGE_SIZE))
    start = (page - 1) * size
    if not active_filters and not search.strip() and not sorts and date_field is None:
        total, window = store.list_rows_page(table_id, start, size)
    else:
        rows = store.list_rows(table_id)
        if active_filters:
            rows = [r for r in rows if row_matches(r.get("data") or {}, active_filters,
                    str(view.get("filter_type") or "AND"), view.get("filter_groups") or [], by_id)]
        if search.strip():
            rows = [r for r in rows if search_matches(r.get("data") or {}, search, by_id)]
        if date_field is not None:
            def in_range(row):
                raw = (row.get("data") or {}).get(str(date_field))
                try: value = date.fromisoformat(str(raw)[:10])
                except ValueError: return False
                return start_date <= value <= end_date
            rows = [r for r in rows if in_range(r)]
        if sorts:
            rows = sorted_rows(rows, sorts, by_id)
        total = len(rows)
        window = rows[start:start+size]
    return {"count":total, "next":f"?page={page+1}" if start+size<total else None,
            "previous":f"?page={page-1}" if page>1 else None,
            "results":[row_payload(r,field_payloads) for r in window]}


def list_views(table_id: int, user: dict[str, Any]) -> list[dict[str, Any]]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    return [view_payload(v) for v in store.list_views(table_id)]


def view_payload(view: dict[str, Any]) -> dict[str, Any]:
    """视图序列化：键名与 Baserow 的 view 资源一致。"""
    return {
        "id": int(view["id"]),
        "name": str(view["name"]),
        "type": str(view["type"]),
        "order": int(view.get("position") or 0),
        "filter_type": str(view.get("filter_type") or "AND"),
        "filters_disabled": bool(view.get("filters_disabled")),
        "filters": [
            {
                "id": int(f.get("id", 0)),
                "field": int(f.get("field", 0)),
                "type": str(f.get("type", "")),
                "value": f.get("value", ""),
                "group": f.get("group"),
            }
            for f in view.get("filters") or []
        ],
        "sortings": [
            {
                "id": int(s.get("id", 0)),
                "field": int(s.get("field", 0)),
                "order": str(s.get("order") or "ASC"),
                "type": str(s.get("type") or "manual"),
            }
            for s in view.get("sortings") or []
        ],
        "filter_groups": [
            {
                "id": int(g.get("id", 0)),
                "filter_type": str(g.get("filter_type") or "AND"),
                "parent_group": g.get("parent_group"),
            }
            for g in view.get("filter_groups") or []
        ],
    }


# ------------------------------------------------------------------ 写


def _audit(user: dict[str, Any], action: str, target: str, detail: dict[str, Any] | None = None) -> None:
    record(
        actor=str(user.get("user_id") or ""),
        action=action,
        target=target,
        detail=detail or {},
    )


def create_workspace(name: str, user: dict[str, Any]) -> dict[str, Any]:
    ws = store.create_workspace(name, user_id_of(user))
    _audit(user, "datatable.workspace.create", f"workspace:{ws['id']}", {"name": name})
    return {"id": int(ws["id"]), "name": str(ws["name"])}


def create_database(workspace_id: int, name: str, user: dict[str, Any]) -> dict[str, Any]:
    require_role(workspace_id, user_id_of(user), "editor")
    db = store.create_database(workspace_id, name)
    _audit(user, "datatable.database.create", f"database:{db['id']}", {"name": name})
    return {"id": int(db["id"]), "name": str(db["name"])}


def rename_workspace(workspace_id: int, name: str, user: dict[str, Any]) -> dict[str, Any]:
    require_role(workspace_id, user_id_of(user), "admin")
    store.rename_workspace(workspace_id, name)
    _audit(user, "datatable.workspace.rename", f"workspace:{workspace_id}", {"name": name})
    return {"id": int(workspace_id), "name": name}


def rename_database(database_id: int, name: str, user: dict[str, Any]) -> dict[str, Any]:
    database = store.get_database(database_id)
    if database is None:
        raise NotFoundError("数据库不存在")
    require_role(int(database["workspace_id"]), user_id_of(user), "editor")
    store.rename_database(database_id, name)
    _audit(user, "datatable.database.rename", f"database:{database_id}", {"name": name})
    return {"id": int(database_id), "name": name}


def create_table(database_id: int, name: str, user: dict[str, Any]) -> dict[str, Any]:
    database = store.get_database(database_id)
    if database is None:
        raise NotFoundError("数据库不存在")
    require_role(int(database["workspace_id"]), user_id_of(user), "editor")
    position = len(store.list_tables(database_id))
    table = store.create_table(database_id, name, position)
    # 每张表都要有主字段，否则表格没法显示行名。
    store.create_field(int(table["id"]), "名称", "text", {}, 0)
    _audit(user, "datatable.table.create", f"table:{table['id']}", {"name": name})
    return {"id": int(table["id"]), "name": str(table["name"])}


def create_field(
    table_id: int,
    name: str,
    field_type: str,
    options: dict[str, Any] | None,
    user: dict[str, Any],
) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if not known_type(field_type):
        raise FieldError(f"不支持的字段类型：{field_type}")
    if not str(name).strip():
        raise FieldError("字段名不能为空")
    existing = store.list_fields(table_id)
    if any(str(f["name"]) == str(name) for f in existing):
        raise FieldError(f"字段名已存在：{name}")
    field = store.create_field(
        table_id,
        str(name).strip(),
        field_type,
        _clean_options(field_type, options or {}),
        len(existing),
    )
    _audit(user, "datatable.field.create", f"field:{field['id']}", {"name": name, "type": field_type})
    return field_payload(field, primary=not existing)


def _clean_options(field_type: str, options: dict[str, Any]) -> dict[str, Any]:
    """清洗字段选项：只保留该类型用得到的键。"""
    cleaned: dict[str, Any] = {}
    if options.get("description"):
        cleaned["description"] = str(options["description"])[:500]
    if field_type in ("single_select", "multiple_select"):
        options_list = []
        seen_ids: set[int] = set()
        for index, raw in enumerate(options.get("select_options") or []):
            if not isinstance(raw, dict):
                continue
            value = str(raw.get("value") or "").strip()
            if not value:
                continue
            try:
                option_id = int(raw.get("id") or (index + 1))
            except (TypeError, ValueError):
                option_id = index + 1
            if option_id in seen_ids:
                continue
            seen_ids.add(option_id)
            options_list.append(
                {"id": option_id, "value": value, "color": str(raw.get("color") or "blue")}
            )
            if len(options_list) >= 200:
                break
        cleaned["select_options"] = options_list
    if field_type == "link_row" and options.get("link_row_table_id"):
        cleaned["link_row_table_id"] = int(options["link_row_table_id"])
    return cleaned


def rename_field(field_id: int, name: str, user: dict[str, Any]) -> dict[str, Any]:
    field = store.get_field(field_id)
    if field is None:
        raise NotFoundError("字段不存在")
    workspace = workspace_of(int(field["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if not str(name).strip():
        raise FieldError("字段名不能为空")
    for other in store.list_fields(int(field["table_id"])):
        if int(other["id"]) != int(field_id) and str(other["name"]) == str(name).strip():
            raise FieldError(f"字段名已存在：{name}")
    updated = store.update_field(field_id, name=str(name).strip())
    _audit(user, "datatable.field.rename", f"field:{field_id}", {"name": name})
    return field_payload(updated or field)


def update_field_options(
    field_id: int,
    options: dict[str, Any],
    user: dict[str, Any],
) -> dict[str, Any]:
    """改字段选项（主要是单选/多选的选项表）。

    删掉一个已被行使用的选项会让那些行留下悬空取值，因此这里把
    仍然被引用的选项保留，并在行数据里把被删选项的取值置空。
    """
    field = store.get_field(field_id)
    if field is None:
        raise NotFoundError("字段不存在")
    workspace = workspace_of(int(field["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    cleaned = _clean_options(str(field["type"]), options)
    kept_ids = {int(o["id"]) for o in cleaned.get("select_options", [])}
    if kept_ids:
        rows = store.list_rows(int(field["table_id"]))
        for row in rows:
            data = dict(row.get("data") or {})
            current = data.get(str(field_id))
            if current is None:
                continue
            changed = False
            if str(field["type"]) == "single_select" and int(current) not in kept_ids:
                data[str(field_id)] = None
                changed = True
            elif str(field["type"]) == "multiple_select" and isinstance(current, list):
                filtered = [v for v in current if int(v) in kept_ids]
                if filtered != current:
                    data[str(field_id)] = filtered
                    changed = True
            if changed:
                store.update_row(int(row["id"]), data, user_id_of(user))
    updated = store.update_field(field_id, options=cleaned)
    _audit(user, "datatable.field.update", f"field:{field_id}", {"options": cleaned})
    return field_payload(updated or field)


def delete_field(field_id: int, user: dict[str, Any]) -> None:
    field = store.get_field(field_id)
    if field is None:
        raise NotFoundError("字段不存在")
    workspace = workspace_of(int(field["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if len(store.list_fields(int(field["table_id"]))) <= 1:
        raise FieldError("至少要保留一个字段")
    store.strip_field_values(int(field["table_id"]), field_id)
    store.delete_field(field_id)
    _audit(user, "datatable.field.delete", f"field:{field_id}", {"name": field["name"]})


def create_row(table_id: int, values: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if store.count_rows(table_id) >= MAX_ROWS_PER_TABLE:
        raise FieldError(f"单表最多 {MAX_ROWS_PER_TABLE} 行")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    data = _prepare_values(values, payloads, table_id)
    row = store.create_row(table_id, data, user_id_of(user), store.next_row_position(table_id))
    _audit(user, "datatable.row.create", f"row:{row['id']}", {"table": table_id})
    return row_payload(row, payloads)


def update_row(table_id: int, row_id: int, values: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    row = store.get_row(row_id)
    if row is None or int(row["table_id"]) != int(table_id):
        raise NotFoundError("记录不存在")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    data = _merge_row_data(row, values, payloads, table_id)
    updated = store.update_row(row_id, data, user_id_of(user))
    _audit(user, "datatable.row.update", f"row:{row_id}", {"table": table_id})
    return row_payload(updated or row, payloads)


def delete_row(table_id: int, row_id: int, user: dict[str, Any]) -> None:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    row = store.get_row(row_id)
    if row is None or int(row["table_id"]) != int(table_id):
        raise NotFoundError("记录不存在")
    # 删除进回收站：先快照再删，管理员可以恢复。
    fields = store.list_fields(table_id)
    primary = str(fields[0]["name"]) if fields else "记录"
    payload = row.get("data") or {}
    label = str(payload.get(str(fields[0]["id"])) if fields else "") or f"#{row_id}"
    store.soft_delete_row(
        table_id,
        row_id,
        int(workspace["id"]),
        label,
        primary,
        user_id_of(user),
    )
    _audit(user, "datatable.row.delete", f"row:{row_id}", {"table": table_id})


def batch_update_rows(
    table_id: int,
    items: list[dict[str, Any]],
    user: dict[str, Any],
) -> dict[str, Any]:
    """批量改行：所有行同改一个字段。"""
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if not items:
        raise FieldError("没有要更新的记录")
    if len(items) > MAX_BATCH:
        raise FieldError(f"一次最多更新 {MAX_BATCH} 行")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    updated = 0
    for item in items:
        row_id = int(item.get("id") or 0)
        raw_values = item.get("values")
        values: dict[str, Any] = {}
        if isinstance(raw_values, dict):
            for key, value in raw_values.items():
                values[str(key)] = value
        row = store.get_row(row_id)
        if row is None or int(row["table_id"]) != int(table_id):
            continue
        data = _merge_row_data(row, values, payloads, table_id)
        store.update_row(row_id, data, user_id_of(user))
        updated += 1
    _audit(user, "datatable.row.batch_update", f"table:{table_id}", {"count": updated})
    return {"updated": updated}


def batch_delete_rows(table_id: int, row_ids: list[int], user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if not row_ids:
        raise FieldError("没有要删除的记录")
    if len(row_ids) > MAX_BATCH:
        raise FieldError(f"一次最多删除 {MAX_BATCH} 行")
    deleted = 0
    for row_id in row_ids:
        row = store.get_row(int(row_id))
        if row is None or int(row["table_id"]) != int(table_id):
            continue
        store.delete_row(int(row_id))
        deleted += 1
    _audit(user, "datatable.row.batch_delete", f"table:{table_id}", {"count": deleted})
    return {"deleted": deleted}


def create_view(table_id: int, name: str, view_type: str, user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    view = store.create_view(table_id, name, view_type, len(store.list_views(table_id)))
    _audit(user, "datatable.view.create", f"view:{view['id']}", {"name": name, "type": view_type})
    return view_payload(view)


def update_view(view_id: int, changes: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    updated = store.update_view(view_id, **changes)
    _audit(user, "datatable.view.update", f"view:{view_id}", {"changes": sorted(changes)})
    return view_payload(updated or view)


def delete_view(view_id: int, user: dict[str, Any]) -> None:
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    store.delete_view(view_id)
    _audit(user, "datatable.view.delete", f"view:{view_id}", {})


def add_view_filter(view_id: int, payload: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    """给视图加筛选条件。筛选条件是视图的一部分，不是独立资源。"""
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    filters = list(view.get("filters") or [])
    next_id = max([int(f.get("id", 0)) for f in filters], default=0) + 1
    filters.append(
        {
            "id": next_id,
            "field": int(payload.get("field") or 0),
            "type": str(payload.get("type") or ""),
            "value": payload.get("value", ""),
            "group": payload.get("group"),
        }
    )
    store.update_view(view_id, filters=filters)
    _audit(user, "datatable.view.filter.add", f"view:{view_id}", {"type": payload.get("type")})
    return view_payload(store.get_view(view_id) or view)


def delete_view_filter(view_id: int, filter_id: int, user: dict[str, Any]) -> dict[str, Any]:
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    filters = [f for f in (view.get("filters") or []) if int(f.get("id", 0)) != int(filter_id)]
    store.update_view(view_id, filters=filters)
    _audit(user, "datatable.view.filter.delete", f"view:{view_id}", {"filter": filter_id})
    return view_payload(store.get_view(view_id) or view)


def update_view_filter(
    view_id: int,
    filter_id: int,
    changes: dict[str, Any],
    user: dict[str, Any],
) -> dict[str, Any]:
    """改一条筛选条件的取值或类型。"""
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    filters = []
    for cond in view.get("filters") or []:
        if int(cond.get("id", 0)) != int(filter_id):
            filters.append(cond)
            continue
        updated = dict(cond)
        if changes.get("value") is not None:
            updated["value"] = changes["value"]
        if changes.get("type"):
            updated["type"] = str(changes["type"])
        filters.append(updated)
    store.update_view(view_id, filters=filters)
    _audit(user, "datatable.view.filter.update", f"view:{view_id}", {"filter": filter_id})
    return view_payload(store.get_view(view_id) or view)


def update_view_sorting(
    view_id: int,
    sorting_id: int,
    changes: dict[str, Any],
    user: dict[str, Any],
) -> dict[str, Any]:
    """改一条排序的方向。"""
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    sortings = []
    for sorting in view.get("sortings") or []:
        if int(sorting.get("id", 0)) != int(sorting_id):
            sortings.append(sorting)
            continue
        updated = dict(sorting)
        order = str(changes.get("order") or sorting.get("order") or "ASC").upper()
        if order not in ("ASC", "DESC"):
            raise FieldError("排序方向只能是 ASC 或 DESC")
        updated["order"] = order
        sortings.append(updated)
    store.update_view(view_id, sortings=sortings)
    _audit(user, "datatable.view.sort.update", f"view:{view_id}", {"sorting": sorting_id})
    return view_payload(store.get_view(view_id) or view)


def add_view_sorting(view_id: int, payload: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    sortings = list(view.get("sortings") or [])
    next_id = max([int(s.get("id", 0)) for s in sortings], default=0) + 1
    sortings.append(
        {
            "id": next_id,
            "field": int(payload.get("field") or 0),
            "order": str(payload.get("order") or "ASC"),
            "type": str(payload.get("type") or "manual"),
        }
    )
    store.update_view(view_id, sortings=sortings)
    _audit(user, "datatable.view.sort.add", f"view:{view_id}", {"field": payload.get("field")})
    return view_payload(store.get_view(view_id) or view)


def delete_view_sorting(view_id: int, sorting_id: int, user: dict[str, Any]) -> dict[str, Any]:
    view = store.get_view(view_id)
    if view is None:
        raise NotFoundError("视图不存在")
    workspace = workspace_of(int(view["table_id"]))
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    sortings = [s for s in (view.get("sortings") or []) if int(s.get("id", 0)) != int(sorting_id)]
    store.update_view(view_id, sortings=sortings)
    _audit(user, "datatable.view.sort.delete", f"view:{view_id}", {"sorting": sorting_id})
    return view_payload(store.get_view(view_id) or view)


def _iso(value: Any) -> str:
    """时间转 ISO 字符串；缺失时给空串而不是抛错。"""
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return str(value.isoformat())
    return str(value)


def list_row_comments(table_id: int, row_id: int, user: dict[str, Any]) -> list[dict[str, Any]]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    return [
        {
            "id": int(c["id"]),
            "message": str(c["body"]),
            "first_name": str(c.get("display_name") or c["user_id"]),
            "created_on": _iso(c.get("created_at")),
            "updated_on": _iso(c.get("updated_at")),
            "edited": False,
        }
        for c in store.list_comments(row_id)
    ]


def add_row_comment(table_id: int, row_id: int, body: str, user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    row = store.get_row(row_id)
    if row is None or int(row["table_id"]) != int(table_id):
        raise NotFoundError("记录不存在")
    comment = store.add_comment(row_id, user_id_of(user), body)
    _audit(user, "datatable.comment.create", f"row:{row_id}", {})
    return {
        "id": int(comment["id"]),
        "message": str(comment["body"]),
        "first_name": str(user.get("display_name") or user_id_of(user)),
        "created_on": _iso(comment.get("created_at")),
        "updated_on": _iso(comment.get("updated_at")),
        "edited": False,
    }


def delete_workspace(workspace_id: int, user: dict[str, Any]) -> None:
    require_role(workspace_id, user_id_of(user), "admin")
    store.delete_workspace(workspace_id)
    _audit(user, "datatable.workspace.delete", f"workspace:{workspace_id}", {})


def delete_database(database_id: int, user: dict[str, Any]) -> None:
    database = store.get_database(database_id)
    if database is None:
        raise NotFoundError("数据库不存在")
    require_role(int(database["workspace_id"]), user_id_of(user), "admin")
    store.delete_database(database_id)
    _audit(user, "datatable.database.delete", f"database:{database_id}", {})


def delete_table(table_id: int, user: dict[str, Any]) -> None:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "admin")
    table = store.get_table(table_id)
    name = str(table["name"]) if table else ""
    # 删表进回收站：表、字段、行、视图整份快照，可完整恢复。
    store.soft_delete_table(table_id, int(workspace["id"]), name, user_id_of(user))
    _audit(user, "datatable.table.delete", f"table:{table_id}", {})


def export_rows(table_id: int, user: dict[str, Any]) -> str:
    """导出为 CSV 文本。"""
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    rows = store.list_rows(table_id)
    lines = [",".join(_csv_cell(str(p["name"])) for p in payloads)]
    for row in rows:
        payload = row_payload(row, payloads)
        lines.append(",".join(_csv_cell(display(p, payload.get(str(p["name"])))) for p in payloads))
    return "\n".join(lines)


_NUMERIC_RE_STR = r"^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$"


def sanitize_export_cell(value: Any) -> str:
    """防 CSV / Excel 公式注入：对以 =/+/-/@/\t/\r 开头的非纯数字文本加前导单引号。"""
    import re as _re

    text = str(value if value is not None else "")
    if not text:
        return ""
    stripped = text.lstrip(" ")
    if stripped and stripped[0] in ("=", "+", "-", "@", "\t", "\r"):
        if _re.match(_NUMERIC_RE_STR, text.strip()):
            return text
        return "'" + text
    return text


def safe_sheet_title(name: str) -> str:
    """清理 openpyxl 禁止的工作表字符（[ ] : * ? / \\）并截断至 31 字符。"""
    import re as _re

    cleaned = _re.sub(r"[\[\]:*?\\/]", "_", str(name or "")).strip().strip("'")
    return cleaned[:31] or "Sheet1"


def _csv_cell(value: str) -> str:
    text = sanitize_export_cell(value)
    if any(ch in text for ch in (",", '"', "\n", "\r")):
        return '"' + text.replace('"', '""') + '"'
    return text
