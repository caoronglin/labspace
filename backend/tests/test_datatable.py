"""自研多维表格引擎的测试。

三层：

1. **字段类型系统**：取值规范化、类型白名单、密码不可逆。
2. **筛选 / 排序**：纯函数，不碰数据库。
3. **领域服务 + 路由**：用内存 store 替换 PostgreSQL 访问层，
   验证权限隔离、字段改名不丢数据、视图筛选生效、导出 CSV 正确。
"""
from __future__ import annotations

import copy
import io
from typing import Any

import pytest

from app.datatable import extras, fields, filters, inventory, service

# ------------------------------------------------------------------ 字段类型


def test_text_field_trims_and_limits():
    field = {"type": "text", "name": "名称"}
    assert fields.coerce(field, "  hello  ") == "  hello  "
    with pytest.raises(fields.FieldError):
        fields.coerce(field, "x" * (fields.MAX_TEXT + 1))


def test_email_and_url_are_validated():
    assert fields.coerce({"type": "email"}, "a@b.com") == "a@b.com"
    with pytest.raises(fields.FieldError):
        fields.coerce({"type": "email"}, "not-an-email")
    assert fields.coerce({"type": "url"}, "https://x.dev") == "https://x.dev"
    with pytest.raises(fields.FieldError):
        fields.coerce({"type": "url"}, "javascript:alert(1)")


def test_number_accepts_numeric_strings_and_rejects_junk():
    field = {"type": "number"}
    assert fields.coerce(field, "12") == 12
    assert fields.coerce(field, 1.5) == 1.5
    with pytest.raises(fields.FieldError):
        fields.coerce(field, "abc")


def test_boolean_accepts_common_spellings():
    field = {"type": "boolean"}
    assert fields.coerce(field, "是") is True
    assert fields.coerce(field, "false") is False
    assert fields.coerce(field, 1) is True


def test_single_select_normalizes_id_name_and_object():
    field = {
        "type": "single_select",
        "select_options": [{"id": 1, "value": "进行中"}, {"id": 2, "value": "已完成"}],
    }
    assert fields.coerce(field, 1) == 1
    assert fields.coerce(field, "2") == 2
    assert fields.coerce(field, "已完成") == 2
    assert fields.coerce(field, {"id": 1}) == 1
    with pytest.raises(fields.FieldError):
        fields.coerce(field, 99)


def test_multiple_select_dedupes_and_drops_unknown():
    field = {
        "type": "multiple_select",
        "select_options": [{"id": 1, "value": "A"}, {"id": 2, "value": "B"}],
    }
    assert fields.coerce(field, [1, 1, 2]) == [1, 2]
    with pytest.raises(fields.FieldError):
        fields.coerce(field, [7])


def test_unknown_field_type_is_rejected():
    with pytest.raises(fields.FieldError):
        fields.coerce({"type": "formula"}, "x")


def test_password_is_stored_as_irreversible_digest():
    field = {"type": "password"}
    stored = fields.coerce(field, "s3cret")
    assert stored != "s3cret"
    assert stored.startswith("pbkdf2$")
    assert fields.secret_verify(stored, "s3cret") is True
    assert fields.secret_verify(stored, "wrong") is False
    assert fields.display(field, stored) == "已设置"


def test_display_renders_select_labels():
    field = {
        "type": "single_select",
        "select_options": [{"id": 1, "value": "进行中"}],
    }
    assert fields.display(field, 1) == "进行中"


# ------------------------------------------------------------------ 筛选 / 排序


def test_filter_contains_is_case_insensitive():
    assert filters.matches_condition("Hello World", "contains", "hello") is True
    assert filters.matches_condition("Hello World", "contains_not", "hello") is False
    assert filters.matches_condition("Hello World", "starts_with", "hel") is True


def test_filter_numeric_comparisons():
    assert filters.matches_condition(10, "higher_than", 5) is True
    assert filters.matches_condition(10, "higher_than_or_equal", 10) is True
    assert filters.matches_condition(3, "lower_than", 5) is True
    assert filters.matches_condition("abc", "higher_than", 5) is False


def test_filter_date_comparisons_use_iso_prefix():
    assert filters.matches_condition("2026-11-30", "date_is", "2026-11-30") is True
    assert filters.matches_condition("2026-11-30", "date_is_before", "2026-12-01") is True
    assert filters.matches_condition("2026-11-30", "date_is_after", "2026-11-01") is True


def test_row_matches_and_or_semantics():
    fields_map = {1: {"id": 1, "type": "text", "name": "a"}}
    data = {"1": "alpha"}
    only = [{"id": 1, "field": 1, "type": "contains", "value": "alp"}]
    missing = [{"id": 2, "field": 1, "type": "contains", "value": "zzz"}]
    assert filters.row_matches(data, only, "AND", [], fields_map) is True
    assert filters.row_matches(data, missing, "AND", [], fields_map) is False
    assert filters.row_matches(data, only + missing, "OR", [], fields_map) is True
    assert filters.row_matches(data, only + missing, "AND", [], fields_map) is False


def test_empty_filter_list_matches_everything():
    assert filters.row_matches({}, [], "AND", [], {}) is True


def test_sorted_rows_puts_empty_values_last():
    field_map = {1: {"id": 1, "type": "number", "name": "n"}}
    rows = [{"data": {"1": None}}, {"data": {"1": 5}}, {"data": {"1": 1}}]
    out = filters.sorted_rows(rows, [{"id": 1, "field": 1, "order": "ASC"}], field_map)
    assert [r["data"]["1"] for r in out] == [1, 5, None]


def test_sorted_rows_multi_level():
    field_map = {
        1: {"id": 1, "type": "text", "name": "a"},
        2: {"id": 2, "type": "number", "name": "b"},
    }
    rows = [
        {"data": {"1": "x", "2": 2}},
        {"data": {"1": "x", "2": 1}},
        {"data": {"1": "a", "2": 9}},
    ]
    out = filters.sorted_rows(
        rows,
        [{"id": 1, "field": 1, "order": "ASC"}, {"id": 2, "field": 2, "order": "ASC"}],
        field_map,
    )
    assert [(r["data"]["1"], r["data"]["2"]) for r in out] == [("a", 9), ("x", 1), ("x", 2)]


# ------------------------------------------------------------------ 内存 store


class FakeStore:
    """内存版 store，接口与 :mod:`app.datatable.store` 一致。"""

    def __init__(self) -> None:
        self.workspaces: dict[int, dict[str, Any]] = {}
        self.members: dict[tuple[int, str], str] = {}
        self.databases: dict[int, dict[str, Any]] = {}
        self.tables: dict[int, dict[str, Any]] = {}
        self.fields: dict[int, dict[str, Any]] = {}
        self.rows: dict[int, dict[str, Any]] = {}
        self.views: dict[int, dict[str, Any]] = {}
        self.comments: dict[int, dict[str, Any]] = {}
        self.trash: dict[int, dict[str, Any]] = {}
        self._seq = 0

    def _next(self) -> int:
        self._seq += 1
        return self._seq

    # -- 工作区
    def list_workspaces_for_user(self, user_id: str):
        out = []
        for ws in self.workspaces.values():
            role = self.members.get((int(ws["id"]), user_id))
            if role:
                out.append({**ws, "role": role, "is_owner": ws["owner_id"] == user_id})
        return out

    def create_workspace(self, name: str, owner_id: str):
        ws = {"id": self._next(), "name": name, "owner_id": owner_id}
        self.workspaces[ws["id"]] = ws
        self.members[(ws["id"], owner_id)] = "admin"
        return ws

    def get_workspace(self, workspace_id: int):
        return self.workspaces.get(int(workspace_id))

    def member_role(self, workspace_id: int, user_id: str):
        return self.members.get((int(workspace_id), user_id))

    def list_databases(self, workspace_id: int):
        return [d for d in self.databases.values() if int(d["workspace_id"]) == int(workspace_id)]

    def create_database(self, workspace_id: int, name: str):
        db = {"id": self._next(), "workspace_id": int(workspace_id), "name": name}
        self.databases[db["id"]] = db
        return db

    def get_database(self, database_id: int):
        return self.databases.get(int(database_id))

    def list_tables(self, database_id: int):
        return [t for t in self.tables.values() if int(t["database_id"]) == int(database_id)]

    def create_table(self, database_id: int, name: str, position: int = 0):
        table = {"id": self._next(), "database_id": int(database_id), "name": name, "position": position}
        self.tables[table["id"]] = table
        return table

    def get_table(self, table_id: int):
        return self.tables.get(int(table_id))

    def list_all_tables(self):
        return list(self.tables.values())

    def delete_table(self, table_id: int):
        self.tables.pop(int(table_id), None)

    # -- 字段
    def list_fields(self, table_id: int):
        return [f for f in self.fields.values() if int(f["table_id"]) == int(table_id)]

    def get_field(self, field_id: int):
        return self.fields.get(int(field_id))

    def create_field(self, table_id: int, name: str, field_type: str, options=None, position: int = 0):
        field = {
            "id": self._next(),
            "table_id": int(table_id),
            "name": name,
            "type": field_type,
            "options": copy.deepcopy(options or {}),
            "position": position,
        }
        self.fields[field["id"]] = field
        return field

    def update_field(self, field_id: int, *, name=None, options=None):
        field = self.fields.get(int(field_id))
        if field is None:
            return None
        if name is not None:
            field["name"] = name
        if options is not None:
            field["options"] = copy.deepcopy(options)
        return field

    def delete_field(self, field_id: int):
        self.fields.pop(int(field_id), None)

    def strip_field_values(self, table_id: int, field_id: int):
        for row in self.rows.values():
            if int(row["table_id"]) == int(table_id):
                row["data"].pop(str(field_id), None)

    # -- 行
    def list_rows(self, table_id: int):
        return [r for r in self.rows.values() if int(r["table_id"]) == int(table_id)]

    def list_rows_page(self, table_id: int, offset: int, limit: int):
        rows=self.list_rows(table_id)
        return len(rows), rows[offset:offset+limit]

    def count_rows(self, table_id: int):
        return len(self.list_rows(table_id))

    def get_row(self, row_id: int):
        return self.rows.get(int(row_id))

    def create_row(self, table_id: int, data: dict, user_id: str, position: int = 0):
        row = {
            "id": self._next(),
            "table_id": int(table_id),
            "data": copy.deepcopy(data),
            "position": position,
            "created_by": user_id,
        }
        self.rows[row["id"]] = row
        return row

    def update_row(self, row_id: int, data: dict, user_id: str):
        row = self.rows.get(int(row_id))
        if row is None:
            return None
        row["data"] = copy.deepcopy(data)
        row["updated_by"] = user_id
        return row

    def delete_row(self, row_id: int):
        self.rows.pop(int(row_id), None)

    def next_row_position(self, table_id: int):
        return len(self.list_rows(table_id)) + 1

    # -- 视图
    def list_views(self, table_id: int):
        return [v for v in self.views.values() if int(v["table_id"]) == int(table_id)]

    def get_view(self, view_id: int):
        return self.views.get(int(view_id))

    def create_view(self, table_id: int, name: str, view_type: str = "grid", position: int = 0):
        view = {
            "id": self._next(),
            "table_id": int(table_id),
            "name": name,
            "type": view_type,
            "filter_type": "AND",
            "filters_disabled": False,
            "filters": [],
            "filter_groups": [],
            "sortings": [],
            "field_options": {},
            "position": position,
        }
        self.views[view["id"]] = view
        return view

    def update_view(self, view_id: int, **changes):
        view = self.views.get(int(view_id))
        if view is None:
            return None
        for key, value in changes.items():
            if value is not None:
                view[key] = copy.deepcopy(value)
        return view

    def delete_view(self, view_id: int):
        self.views.pop(int(view_id), None)

    # -- 评论
    def list_comments(self, row_id: int):
        return [c for c in self.comments.values() if int(c["row_id"]) == int(row_id)]

    def add_comment(self, row_id: int, user_id: str, body: str):
        comment = {"id": self._next(), "row_id": int(row_id), "user_id": user_id, "body": body}
        self.comments[comment["id"]] = comment
        return comment

    # -- 成员
    def list_members(self, workspace_id: int):
        out = []
        for (ws_id, user_id), role in self.members.items():
            if ws_id == int(workspace_id):
                out.append({"user_id": user_id, "role": role, "display_name": user_id, "email": f"{user_id}@lab.local"})
        return out

    def add_member(self, workspace_id: int, user_id: str, role: str) -> None:
        self.members[(int(workspace_id), user_id)] = role

    def remove_member(self, workspace_id: int, user_id: str) -> None:
        self.members.pop((int(workspace_id), user_id), None)

    # -- 回收站
    def list_trash(self, workspace_id: int):
        return [t for t in self.trash.values() if int(t["workspace_id"]) == int(workspace_id)]

    def get_trash(self, trash_id: int):
        return self.trash.get(int(trash_id))

    def push_trash(self, workspace_id, item_type, item_id, name, parent_name, payload, user_id) -> int:
        trash_id = self._next()
        self.trash[trash_id] = {
            "id": trash_id,
            "workspace_id": int(workspace_id),
            "item_type": item_type,
            "item_id": int(item_id),
            "name": name,
            "parent_name": parent_name,
            "payload": copy.deepcopy(payload),
            "user_id": user_id,
            "trashed_at": "2026-11-30T00:00:00",
        }
        return trash_id

    def drop_trash(self, trash_id: int) -> None:
        self.trash.pop(int(trash_id), None)

    def soft_delete_row(self, table_id, row_id, workspace_id, name, parent_name, user_id) -> int:
        row = self.get_row(row_id)
        if row is None:
            return 0
        trash_id = self.push_trash(
            workspace_id, "row", int(row_id), name, parent_name,
            {"row": copy.deepcopy(row), "table_id": int(table_id)}, user_id,
        )
        self.delete_row(int(row_id))
        return trash_id

    def soft_delete_table(self, table_id, workspace_id, name, user_id) -> int:
        table = self.get_table(table_id)
        if table is None:
            return 0
        payload = {
            "table": copy.deepcopy(table),
            "fields": copy.deepcopy(self.list_fields(table_id)),
            "rows": copy.deepcopy(self.list_rows(table_id)),
            "views": copy.deepcopy(self.list_views(table_id)),
        }
        trash_id = self.push_trash(workspace_id, "table", int(table_id), name, "", payload, user_id)
        self.delete_table(int(table_id))
        return trash_id

    def restore_trash(self, trash_id: int) -> bool:
        item = self.get_trash(trash_id)
        if item is None:
            return False
        payload = item["payload"]
        if item["item_type"] == "row":
            row = payload["row"]
            self.rows[int(row["id"])] = copy.deepcopy(row)
        elif item["item_type"] == "table":
            table = payload["table"]
            self.tables[int(table["id"])] = copy.deepcopy(table)
            for field in payload["fields"]:
                self.fields[int(field["id"])] = copy.deepcopy(field)
            for row in payload["rows"]:
                self.rows[int(row["id"])] = copy.deepcopy(row)
            for view in payload["views"]:
                self.views[int(view["id"])] = copy.deepcopy(view)
        self.drop_trash(trash_id)
        return True

    # -- 共享模板
    def ensure_workspace(self, name: str, owner_id: str, shared: bool = False) -> int:
        for ws in self.workspaces.values():
            if ws["name"] == name:
                if self.member_role(ws["id"], owner_id) is None:
                    self.members[(ws["id"], owner_id)] = "viewer" if shared else "admin"
                return int(ws["id"])
        return int(self.create_workspace(name, owner_id)["id"])

    def ensure_database(self, workspace_id: int, name: str) -> int:
        for db in self.databases.values():
            if int(db["workspace_id"]) == int(workspace_id) and db["name"] == name:
                return int(db["id"])
        return int(self.create_database(workspace_id, name)["id"])

    def ensure_table(self, database_id: int, name: str) -> int:
        for table in self.tables.values():
            if int(table["database_id"]) == int(database_id) and table["name"] == name:
                return int(table["id"])
        return int(self.create_table(database_id, name, 0)["id"])


@pytest.fixture()
def dt(monkeypatch):
    """把 service / extras 里的 store 换成内存实现，并清掉审计副作用。"""
    fake = FakeStore()
    monkeypatch.setattr(service, "store", fake)
    monkeypatch.setattr(extras, "store", fake)
    monkeypatch.setattr(service, "_audit", lambda *a, **k: None)
    monkeypatch.setattr(extras, "_audit", lambda *a, **k: None)
    return fake


def _user(user_id: str = "u1", **extra: Any) -> dict[str, Any]:
    return {"user_id": user_id, "is_admin": False, **extra}


def _seed_table(dt_store: FakeStore, owner: str = "u1"):
    """建工作区 → 数据库 → 表 → 主字段，返回 (workspace_id, table_id)。"""
    ws = dt_store.create_workspace("实验空间", owner)
    db = dt_store.create_database(ws["id"], "实验库")
    table = dt_store.create_table(db["id"], "样品表")
    dt_store.create_field(table["id"], "名称", "text", {}, 0)
    return ws["id"], table["id"]


# ------------------------------------------------------------------ 服务层


def test_create_table_always_gets_primary_field(dt):
    _, table_id = _seed_table(dt)
    fields_list = service.fields_payload(table_id)
    assert len(fields_list) == 1
    assert fields_list[0]["primary"] is True
    assert fields_list[0]["name"] == "名称"


def test_row_roundtrip_uses_field_names(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    row = service.create_row(table_id, {"名称": "样品 A"}, user)
    assert row["id"] > 0
    assert row["名称"] == "样品 A"
    # 库里按字段 ID 存，对外按字段名返回
    stored = dt.get_row(row["id"])
    assert list(stored["data"].values()) == ["样品 A"]


def test_renaming_field_keeps_existing_values(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_row(table_id, {"名称": "样品 A"}, user)
    field_id = dt.list_fields(table_id)[0]["id"]
    service.rename_field(field_id, "样品编号", user)
    again = service.list_rows(table_id, user)["results"][0]
    assert again["样品编号"] == "样品 A"


def test_partial_update_only_touches_given_fields(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    dt.create_field(table_id, "备注", "text", {}, 1)
    row = service.create_row(table_id, {"名称": "A", "备注": "原备注"}, user)
    service.update_row(table_id, row["id"], {"备注": "新备注"}, user)
    updated = service.list_rows(table_id, user)["results"][0]
    assert updated["名称"] == "A"
    assert updated["备注"] == "新备注"


def test_unknown_field_name_is_rejected(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    with pytest.raises(fields.FieldError):
        service.create_row(table_id, {"不存在的字段": "x"}, user)


def test_view_filter_narrows_rows(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    field_id = dt.list_fields(table_id)[0]["id"]
    service.create_row(table_id, {"名称": "alpha"}, user)
    service.create_row(table_id, {"名称": "beta"}, user)
    view = service.create_view(table_id, "只看 a", "grid", user)
    service.add_view_filter(view["id"], {"field": field_id, "type": "contains", "value": "alp"}, user)
    result = service.list_rows(table_id, user, view_id=view["id"])
    assert result["count"] == 1
    assert result["results"][0]["名称"] == "alpha"


def test_view_sorting_orders_rows(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    field_id = dt.list_fields(table_id)[0]["id"]
    service.create_row(table_id, {"名称": "c"}, user)
    service.create_row(table_id, {"名称": "a"}, user)
    service.create_row(table_id, {"名称": "b"}, user)
    view = service.create_view(table_id, "排序", "grid", user)
    service.add_view_sorting(view["id"], {"field": field_id, "order": "ASC"}, user)
    names = [r["名称"] for r in service.list_rows(table_id, user, view_id=view["id"])["results"]]
    assert names == ["a", "b", "c"]


def test_pagination_envelope(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    for i in range(5):
        service.create_row(table_id, {"名称": f"r{i}"}, user)
    page = service.list_rows(table_id, user, page=1, size=2)
    assert page["count"] == 5
    assert len(page["results"]) == 2
    assert page["next"] is not None
    last = service.list_rows(table_id, user, page=3, size=2)
    assert last["next"] is None
    assert last["previous"] is not None


def test_search_matches_row_content(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_row(table_id, {"名称": "alpha"}, user)
    service.create_row(table_id, {"名称": "beta"}, user)
    assert service.list_rows(table_id, user, search="alp")["count"] == 1


def test_viewer_cannot_write(dt):
    ws_id, table_id = _seed_table(dt, owner="owner")
    dt.members[(ws_id, "viewer")] = "viewer"
    with pytest.raises(service.PermissionError_):
        service.create_row(table_id, {"名称": "x"}, _user("viewer"))


def test_non_member_sees_nothing(dt):
    ws_id, table_id = _seed_table(dt, owner="owner")
    with pytest.raises(service.NotFoundError):
        service.list_rows(table_id, _user("outsider"))


def test_editor_cannot_manage_members(dt):
    ws_id, table_id = _seed_table(dt, owner="owner")
    dt.members[(ws_id, "editor")] = "editor"
    with pytest.raises(service.PermissionError_):
        service.delete_workspace(ws_id, _user("editor"))
    # 但可以写数据
    service.create_row(table_id, {"名称": "x"}, _user("editor"))


def test_deleting_select_option_clears_row_value(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_field(
        table_id,
        "状态",
        "single_select",
        {"select_options": [{"id": 1, "value": "进行中"}, {"id": 2, "value": "已完成"}]},
        user,
    )
    row = service.create_row(table_id, {"名称": "A", "状态": 2}, user)
    field_id = dt.list_fields(table_id)[1]["id"]
    service.update_field_options(field_id, {"select_options": [{"id": 1, "value": "进行中"}]}, user)
    refreshed = dt.get_row(row["id"])
    assert refreshed["data"][str(field_id)] is None


def test_export_csv_escapes_quotes(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_row(table_id, {"名称": 'a,"b"'}, user)
    csv_text = service.export_rows(table_id, user)
    assert '"a,""b"""' in csv_text
    assert csv_text.splitlines()[0] == "名称"


def test_batch_update_and_delete(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    rows = [service.create_row(table_id, {"名称": f"r{i}"}, user) for i in range(3)]
    items = [{"id": r["id"], "values": {"名称": "批量"}} for r in rows[:2]]
    assert service.batch_update_rows(table_id, items, user)["updated"] == 2
    names = sorted(r["名称"] for r in service.list_rows(table_id, user)["results"])
    assert names == ["r2", "批量", "批量"]
    assert service.batch_delete_rows(table_id, [rows[0]["id"]], user)["deleted"] == 1
    assert service.list_rows(table_id, user)["count"] == 2


def test_comments_are_recorded(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    row = service.create_row(table_id, {"名称": "A"}, user)
    comment = service.add_row_comment(table_id, row["id"], "看一下", user)
    assert comment["message"] == "看一下"
    assert len(service.list_row_comments(table_id, row["id"], user)) == 1


def test_overview_lists_workspaces_and_databases(dt):
    _seed_table(dt)
    result = service.overview(_user())
    assert len(result["workspaces"]) == 1
    assert result["workspaces"][0]["databases"][0]["name"] == "实验库"


def test_table_workspace_id_lookup(dt):
    _, table_id = _seed_table(dt)
    assert service.table_workspace_id(table_id) > 0


# ------------------------------------------------------------------ 导入导出


def test_import_csv_appends_rows_by_field_name(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    dt.create_field(table_id, "备注", "text", {}, 1)
    result = extras.import_csv(table_id, "名称,备注\n样品 A,第一行\n样品 B,第二行\n", user)
    assert result["imported"] == 2
    names = [r["名称"] for r in service.list_rows(table_id, user)["results"]]
    assert names == ["样品 A", "样品 B"]


def test_import_csv_rejects_unknown_header(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    with pytest.raises(fields.FieldError):
        extras.import_csv(table_id, "名称,不存在的列\nx,y\n", user)


def test_import_csv_skips_rows_with_invalid_values(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    dt.create_field(table_id, "数量", "number", {}, 1)
    result = extras.import_csv(table_id, "名称,数量\n好,3\n坏,不是数字\n", user)
    assert result["imported"] == 1


def test_export_excel_produces_readable_workbook(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_row(table_id, {"名称": "样品 A"}, user)
    blob = extras.export_excel(table_id, user)
    assert blob[:2] == b"PK"  # xlsx 是 zip

    from openpyxl import load_workbook

    sheet = load_workbook(io.BytesIO(blob)).active
    assert sheet is not None
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0][0] == "名称"
    assert rows[1][0] == "样品 A"


def test_import_excel_roundtrip(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_row(table_id, {"名称": "样品 A"}, user)
    blob = extras.export_excel(table_id, user)
    result = extras.import_excel(table_id, blob, user)
    assert result["imported"] == 1
    assert service.list_rows(table_id, user)["count"] == 2


def test_export_csv_resolves_select_labels(dt):
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_field(
        table_id,
        "状态",
        "single_select",
        {"select_options": [{"id": 1, "value": "进行中"}]},
        user,
    )
    service.create_row(table_id, {"名称": "A", "状态": 1}, user)
    csv_text = service.export_rows(table_id, user)
    assert "进行中" in csv_text


# ------------------------------------------------------------------ 回收站


def test_delete_row_goes_to_trash_and_can_be_restored(dt):
    ws_id, table_id = _seed_table(dt)
    user = _user()
    row = service.create_row(table_id, {"名称": "待删"}, user)
    service.delete_row(table_id, row["id"], user)
    assert service.list_rows(table_id, user)["count"] == 0

    items = extras.list_trash(ws_id, user)
    assert len(items) == 1
    assert items[0]["trash_item_type"] == "row"

    extras.restore_trash(items[0]["id"], user)
    restored = service.list_rows(table_id, user)
    assert restored["count"] == 1
    assert restored["results"][0]["名称"] == "待删"


def test_viewer_cannot_restore_trash(dt):
    ws_id, table_id = _seed_table(dt, owner="owner")
    dt.members[(ws_id, "viewer")] = "viewer"
    with pytest.raises(service.PermissionError_):
        extras.list_trash(ws_id, _user("viewer"))


# ------------------------------------------------------------------ 成员


def test_members_are_listed_with_roles(dt):
    ws_id, _ = _seed_table(dt, owner="owner")
    dt.members[(ws_id, "editor")] = "editor"
    members = extras.list_members(ws_id, _user("owner"))
    roles = sorted(m["permissions"] for m in members)
    assert roles == ["admin", "editor"]


def test_owner_cannot_be_removed(dt):
    ws_id, _ = _seed_table(dt, owner="owner")
    members = extras.list_members(ws_id, _user("owner"))
    owner_entry = next(m for m in members if m["permissions"] == "admin")
    with pytest.raises(fields.FieldError):
        extras.remove_member(ws_id, owner_entry["id"], _user("owner"))


def test_invite_rejects_unknown_email(dt):
    ws_id, _ = _seed_table(dt, owner="owner")
    with pytest.raises(fields.FieldError):
        extras.invite_member(ws_id, "nobody@example.invalid", "viewer", _user("owner"))


# ------------------------------------------------------------------ 关联行


def test_link_rows_returns_candidates(dt):
    _, table_id = _seed_table(dt)
    _, other = _seed_table(dt, owner="u1")
    user = _user()
    service.create_row(other, {"名称": "候选一"}, user)
    service.create_row(other, {"名称": "候选二"}, user)
    candidates, primary = extras.link_rows(table_id, other, "候选一", user)
    assert [c["label"] for c in candidates] == ["候选一"]
    assert primary == "名称"


# ------------------------------------------------------------------ 库存发布


def test_inventory_publish_creates_tables_and_rows(dt, monkeypatch):
    """库存发布到自研引擎：建工作区/库/表，字段与去重键都按预期。"""
    monkeypatch.setattr(inventory, "store", dt)
    items = [
        {
            "id": 1,
            "owner": "张三",
            "kind": "sample",
            "name": "拟南芥种子",
            "code": "AR-001",
            "location": "4℃ 冰箱 A",
            "quantity": 12.5,
            "unit": "g",
            "low_threshold": 2.0,
            "metadata": {"spec": "Col-0"},
            "notes": "2026 春",
        }
    ]
    txs = [
        {
            "id": 1,
            "item_id": 1,
            "item_name": "拟南芥种子",
            "delta": -0.5,
            "kind": "out",
            "reason": "取样",
            "operator": "李四",
            "created_at": "2026-11-30T10:00:00",
        }
    ]

    async def fake_items():
        return items

    async def fake_txs():
        return txs

    monkeypatch.setattr(inventory, "_read_items", fake_items)
    monkeypatch.setattr(inventory, "_read_txs", fake_txs)

    import asyncio

    admin = {"user_id": "admin-1", "roles": ["lab-admin"]}
    result = asyncio.run(inventory.publish(admin))

    assert result["workspaceName"] == inventory.WORKSPACE_NAME
    assert result["databaseName"] == inventory.DATABASE_NAME
    names = [t["name"] for t in result["tables"]]
    assert names == [inventory.ITEMS_TABLE_NAME, inventory.TX_TABLE_NAME]
    assert result["tables"][0]["inserted"] == 1
    assert result["tables"][1]["inserted"] == 1

    item_table = result["tables"][0]["id"]
    fields = service.fields_payload(item_table)
    assert [f["name"] for f in fields] == [name for name, _ in inventory.ITEM_FIELDS]
    row = service.list_rows(item_table, admin)["results"][0]
    assert row["名称"] == "拟南芥种子"
    assert row["数量"] == 12.5
    assert row["类别"] == "样品"


def test_inventory_publish_is_idempotent(dt, monkeypatch):
    """重复发布只补齐缺失数据，不重复插行。"""
    monkeypatch.setattr(inventory, "store", dt)

    async def one_item():
        return [
            {
                "id": 1,
                "owner": "张三",
                "kind": "sample",
                "name": "样品 A",
                "code": "A-1",
                "location": "",
                "quantity": 1.0,
                "unit": "份",
                "low_threshold": 0.0,
                "metadata": {},
                "notes": "",
            }
        ]

    async def no_txs():
        return []

    monkeypatch.setattr(inventory, "_read_items", one_item)
    monkeypatch.setattr(inventory, "_read_txs", no_txs)

    import asyncio

    admin = {"user_id": "admin-1", "roles": ["lab-admin"]}
    first = asyncio.run(inventory.publish(admin))
    second = asyncio.run(inventory.publish(admin))

    assert first["tables"][0]["inserted"] == 1
    assert second["tables"][0]["inserted"] == 0
    assert second["tables"][0]["removed"] == 0
    assert service.list_rows(first["tables"][0]["id"], admin)["count"] == 1


def test_inventory_publish_requires_admin(monkeypatch):
    import asyncio

    with pytest.raises(Exception) as exc:
        asyncio.run(inventory.publish({"user_id": "u1", "roles": ["student"]}))
    assert "admin" in str(exc.value).lower() or "403" in str(exc.value)


def test_scrub_user_removes_dangling_people_ids(dt, monkeypatch):
    """账号被硬删除后，人员字段里的悬空 id 要被抹掉，行本身保留。"""
    monkeypatch.setattr(inventory, "store", dt)
    _, table_id = _seed_table(dt)
    user = _user()
    service.create_field(table_id, "负责人", "people", {}, user)
    row = service.create_row(table_id, {"名称": "样品 A", "负责人": ["u1", "u2"]}, user)

    touched = inventory.scrub_user("u1")
    assert touched == 1
    refreshed = dt.get_row(row["id"])
    people_field = next(f for f in dt.list_fields(table_id) if f["type"] == "people")
    assert refreshed["data"][str(people_field["id"])] == ["u2"]


def test_datatable_export_formula_sanitization_and_sheet_title():
    from app.datatable.service import _csv_cell, safe_sheet_title, sanitize_export_cell

    # Formula payloads must be neutralized with leading single quote
    assert sanitize_export_cell("=CMD|' /C calc'!A0").startswith("'")
    assert sanitize_export_cell("+2+3").startswith("'")
    assert sanitize_export_cell("-2+3").startswith("'")
    assert sanitize_export_cell("@SUM(A1:A2)").startswith("'")
    assert _csv_cell("=1+1").startswith("'")

    # Valid scientific/negative numbers must remain untouched
    assert sanitize_export_cell("-42") == "-42"
    assert sanitize_export_cell("-3.1415") == "-3.1415"
    assert sanitize_export_cell("+1.5e-3") == "+1.5e-3"
    assert sanitize_export_cell("normal text") == "normal text"

    # openpyxl forbidden characters and 31-char limit
    title = safe_sheet_title("2026/12:RNA-seq*样本[A]?\\123456789012345")
    assert len(title) <= 31
    assert not any(ch in title for ch in "[]:*?/\\")
    assert safe_sheet_title("///") == "___"
    assert safe_sheet_title("") == "Sheet1"

def test_descending_sort_keeps_missing_last():
    fieldmap={1:{"type":"number"}}
    rows=[{"data":{"1":None}},{"data":{"1":1}},{"data":{"1":5}}]
    assert [r["data"]["1"] for r in filters.sorted_rows(rows,[{"field":1,"order":"DESC"}],fieldmap)]==[5,1,None]

def test_password_search_is_not_digest_oracle():
    assert not filters.search_matches({"1":"pbkdf2$secret"},"pbkdf2",{1:{"type":"password"}})

def test_stable_member_handle_and_owner_protection(dt):
    ws,_table=_seed_table(dt,"owner")
    dt.members[(ws,"a")]="viewer"
    dt.members[(ws,"b")]="editor"
    old=extras.list_members(ws,_user("owner"))
    member=next(m for m in old if m["user_id"]=="b")
    owner=next(m for m in old if m["user_id"]=="owner")
    dt.remove_member(ws,"a")
    extras.update_member(ws,member["id"],"viewer",_user("owner"))
    assert dt.member_role(ws,"b")=="viewer"
    with pytest.raises(fields.FieldError):
        extras.update_member(ws,owner["id"],"viewer",_user("owner"))

def test_calendar_range_sort_and_foreign_view(dt):
    ws,table=_seed_table(dt)
    user=_user()
    d=service.create_field(table,"日期","date",{},user)
    for n,date_value in [("B","2026-01-01"),("A","2026-01-10"),("C","2026-02-01")]:
        service.create_row(table,{"名称":n,"日期":date_value},user)
    result=service.list_rows(table,user,date_field=d["id"],date_from="2026-01-01",date_to="2026-01-31",order_by="名称")
    assert [r["名称"] for r in result["results"]]==["A","B"]
    with pytest.raises(service.NotFoundError):
        service.list_rows(table,user,view_id=99999)
