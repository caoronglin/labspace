"""多维表格的周边能力：成员、人员目录、导入导出、附件、回收站、种子台账。

这些能力在主引擎（:mod:`app.datatable.service`）之外，因为它们各自有
独立的依赖：人员目录要读账号库、Excel 要 openpyxl、附件要写文件空间。
"""
from __future__ import annotations

import csv
import hashlib
import io
import os
import time
from pathlib import Path
from typing import Any

from . import store
from .fields import FieldError, coerce, display
from .service import (
    MAX_ROWS_PER_TABLE,
    NotFoundError,
    _audit,
    _table_workspace,
    field_payload,
    require_role,
    row_payload,
    user_id_of,
    workspace_of,
)

#: 附件体积上限。与门户文件空间的限制一致。
MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024
#: 导入一次的最大行数。
MAX_IMPORT_ROWS = 5000


# ------------------------------------------------------------------ 成员


def _member_id(workspace_id: int, user_id: str) -> int:
    # Stable 48-bit numeric API handle (fits JavaScript integer precision).
    # Unlike an ordinal in a sorted list, removing another member cannot
    # cause a stale browser to edit the wrong account.
    return int.from_bytes(hashlib.sha256(f"{workspace_id}:{user_id}".encode()).digest()[:6],"big")

def list_members(workspace_id: int, user: dict[str, Any]) -> list[dict[str, Any]]:
    require_role(workspace_id, user_id_of(user), "viewer")
    members = store.list_members(workspace_id)
    out = []
    workspace=store.get_workspace(workspace_id) or {}
    for member in members:
        out.append(
            {
                "id": _member_id(workspace_id,str(member.get("user_id"))),
                "is_owner":str(member.get("user_id"))==str(workspace.get("owner_id")),
                "user_id": member.get("user_id"),
                "name": str(member.get("display_name") or member.get("user_id")),
                "email": str(member.get("email") or ""),
                "permissions": "admin" if str(member.get("user_id"))==str(workspace.get("owner_id")) else str(member.get("role") or "viewer"),
            }
        )
    return out


def invite_member(workspace_id: int, email: str, role: str, user: dict[str, Any]) -> dict[str, Any]:
    """按邮箱邀请成员。

    邮箱必须在账号目录里能查到：直接写一个邮箱进成员表会造出
    「指向不存在账号」的成员，之后谁也删不掉它。
    """
    require_role(workspace_id, user_id_of(user), "admin")
    if role not in ("admin", "editor", "viewer"):
        raise FieldError("角色必须是 admin / editor / viewer")
    target = _find_account_by_email(email)
    if target is None:
        raise FieldError("找不到该邮箱对应的账号")
    target_id=str(target["id"])
    if store.member_role(workspace_id,target_id) is not None:
        raise FieldError("该账号已是成员，请在成员列表中管理权限")
    store.add_member(workspace_id, target_id, role)
    _audit(user, "datatable.member.invite", f"workspace:{workspace_id}", {"email": email, "role": role})
    return {
        "id": _member_id(workspace_id,target_id),
        "user_id": target_id,
        "name": str(target.get("display_name") or target.get("name") or target["id"]),
        "email": str(target.get("email") or email),
        "permissions": role,
    }


def update_member(workspace_id: int, member_id: int, role: str, user: dict[str, Any]) -> dict[str, Any]:
    require_role(workspace_id, user_id_of(user), "admin")
    if role not in ("admin", "editor", "viewer"):
        raise FieldError("角色必须是 admin / editor / viewer")
    members = list_members(workspace_id, user)
    matches = [m for m in members if int(m["id"]) == int(member_id)]
    match = matches[0] if len(matches)==1 else None
    if match is None:
        raise NotFoundError("成员不存在")
    if match.get("is_owner") and role != "admin":
        raise FieldError("工作区所有者必须保留管理员权限")
    store.add_member(workspace_id, str(match["user_id"]), role)
    _audit(user, "datatable.member.update", f"workspace:{workspace_id}", {"role": role})
    return {**match, "permissions": role}


def remove_member(workspace_id: int, member_id: int, user: dict[str, Any]) -> None:
    require_role(workspace_id, user_id_of(user), "admin")
    members = list_members(workspace_id, user)
    matches = [m for m in members if int(m["id"]) == int(member_id)]
    match = matches[0] if len(matches)==1 else None
    if match is None:
        raise NotFoundError("成员不存在")
    owner = store.get_workspace(workspace_id)
    if owner and str(owner.get("owner_id")) == str(match["user_id"]):
        raise FieldError("工作区所有者不能被移除")
    store.remove_member(workspace_id, str(match["user_id"]))
    _audit(user, "datatable.member.remove", f"workspace:{workspace_id}", {"user_id": match["user_id"]})


def _find_account_by_email(email: str) -> dict[str, Any] | None:
    """在账号目录里按邮箱找人。目录不可用时返回 None。"""
    try:
        from .. import accounts as accounts_mod

        directory = accounts_mod.directory()
    except Exception:
        return None
    needle = (email or "").strip().lower()
    for person in directory:
        if str(person.get("email") or "").strip().lower() == needle:
            return person
    return None


# ------------------------------------------------------------------ 人员目录


def list_people(table_id: int, user: dict[str, Any]) -> dict[str, Any]:
    """人员字段可选的门户账号。

    旧实现靠一张「系统人员」镜像表 + 定时同步，账号改了要等同步才生效。
    自研引擎直接读账号目录：人员指派本来就是「指一个系统账号」，
    没有必要再造一份影子数据。
    """
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    people: list[dict[str, Any]] = []
    try:
        from .. import accounts as accounts_mod

        directory = accounts_mod.directory()
    except Exception:
        directory = []
    for person in directory:
        uid = str(person.get("id") or "").strip()
        if not uid:
            continue
        people.append(
            {
                "id": uid,
                "row_id": uid,
                "name": str(person.get("name") or ""),
                "displayName": str(person.get("displayName") or person.get("name") or uid),
                "email": str(person.get("email") or ""),
                "groups": [str(g) for g in (person.get("groups") or []) if str(g).strip()],
            }
        )
    people.sort(key=lambda p: (p["displayName"], p["name"]))
    return {"table_id": int(table_id), "people": people}


# ------------------------------------------------------------------ 关联行


def link_rows(
    table_id: int,
    linked_table_id: int,
    search: str,
    user: dict[str, Any],
) -> tuple[list[dict[str, Any]], str]:
    """关联行的候选项：被关联表的主字段文本 + 行 id。

    第二个返回值是被关联表的主字段名，前端用它做显示标签。
    """
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    linked_workspace = workspace_of(linked_table_id)
    require_role(int(linked_workspace["id"]), user_id_of(user), "viewer")

    linked_fields = store.list_fields(linked_table_id)
    if not linked_fields:
        return [], ""
    primary = linked_fields[0]
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(linked_fields)]
    needle = (search or "").strip().lower()

    out: list[dict[str, Any]] = []
    for row in store.list_rows(linked_table_id):
        payload = row_payload(row, payloads)
        label = str(payload.get(str(primary["name"])) or f"#{row['id']}")
        if needle and needle not in label.lower():
            continue
        out.append({"id": int(row["id"]), "label": label})
        if len(out) >= 50:
            break
    return out, str(primary["name"])


# ------------------------------------------------------------------ 视图字段选项


def view_field_options(table_id: int, view_id: int, user: dict[str, Any]) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    view = store.get_view(view_id)
    if view is None or int(view["table_id"]) != int(table_id):
        raise NotFoundError("视图不存在")
    return view.get("field_options") or {}


def update_view_field_options(
    table_id: int,
    view_id: int,
    options: dict[str, Any],
    user: dict[str, Any],
) -> dict[str, Any]:
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    view = store.get_view(view_id)
    if view is None or int(view["table_id"]) != int(table_id):
        raise NotFoundError("视图不存在")
    merged = dict(view.get("field_options") or {})
    merged.update(options or {})
    store.update_view(view_id, field_options=merged)
    _audit(user, "datatable.view.field_options", f"view:{view_id}", {"keys": sorted(options or {})})
    return merged


# ------------------------------------------------------------------ 导入导出


def import_csv(table_id: int, content: str, user: dict[str, Any]) -> dict[str, Any]:
    """从 CSV 文本导入行。

    表头按**字段名**匹配列；表里没有的列忽略，有���没有的字段留空。
    已有行不会被覆盖 —— 导入是追加语义。
    """
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    by_name = {str(p["name"]): p for p in payloads}

    reader = csv.reader(io.StringIO(content))
    try:
        header = next(reader)
    except StopIteration:
        raise FieldError("CSV 为空") from None
    header = [h.strip() for h in header]
    unknown = [h for h in header if h and h not in by_name]
    if unknown:
        raise FieldError(f"CSV 表头含未知字段：{', '.join(unknown)}")

    if store.count_rows(table_id) >= MAX_ROWS_PER_TABLE:
        raise FieldError(f"单表最多 {MAX_ROWS_PER_TABLE} 行")
    position = store.next_row_position(table_id)
    imported = 0
    skipped = 0
    for raw in reader:
        if not any(str(cell).strip() for cell in raw):
            continue
        if imported >= MAX_IMPORT_ROWS:
            break
        values: dict[str, Any] = {}
        for index, column in enumerate(header):
            if not column:
                continue
            cell = raw[index] if index < len(raw) else ""
            values[column] = cell
        try:
            data = _coerce_by_name(values, payloads)
        except FieldError:
            skipped += 1
            continue
        store.create_row(table_id, data, user_id_of(user), position)
        position += 1
        imported += 1
    _audit(user, "datatable.row.import", f"table:{table_id}", {"count": imported, "skipped": skipped})
    return {"imported": imported, "skipped": skipped}


def _coerce_by_name(values: dict[str, Any], payloads: list[dict[str, Any]]) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for name, value in values.items():
        field = next((p for p in payloads if str(p["name"]) == str(name)), None)
        if field is None:
            continue
        data[str(field["id"])] = coerce(field, value)
    return data


def export_excel(table_id: int, user: dict[str, Any]) -> bytes:
    """导出为 .xlsx。"""
    table, workspace = _table_workspace(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "viewer")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]

    try:
        from openpyxl import Workbook
    except ImportError as exc:  # pragma: no cover - 依赖缺失时给出明确错误
        raise FieldError("服务端缺少 openpyxl，无法导出 Excel") from exc

    workbook = Workbook()
    sheet = workbook.active
    if sheet is None:
        sheet = workbook.create_sheet("Sheet1")
    from .service import safe_sheet_title, sanitize_export_cell

    sheet.title = safe_sheet_title(str(table["name"]))
    sheet.append([sanitize_export_cell(str(p["name"])) for p in payloads])
    for row in store.list_rows(table_id):
        payload = row_payload(row, payloads)
        sheet.append([sanitize_export_cell(display(p, payload.get(str(p["name"])))) for p in payloads])
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def import_excel(table_id: int, content: bytes, user: dict[str, Any]) -> dict[str, Any]:
    """从 .xlsx 导入行（第一行当表头）。"""
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    fields = store.list_fields(table_id)
    payloads = [field_payload(f, primary=(i == 0)) for i, f in enumerate(fields)]
    by_name = {str(p["name"]): p for p in payloads}

    try:
        from openpyxl import load_workbook
    except ImportError as exc:  # pragma: no cover
        raise FieldError("服务端缺少 openpyxl，无法导入 Excel") from exc

    try:
        workbook = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise FieldError("Excel 文件无法解析") from exc
    sheet = workbook.active
    if sheet is None:
        raise FieldError("Excel 文件里没有工作表")
    rows = sheet.iter_rows(values_only=True)
    try:
        header = next(rows)
    except StopIteration:
        raise FieldError("Excel 为空") from None
    header = [str(h).strip() if h is not None else "" for h in header]
    unknown = [h for h in header if h and h not in by_name]
    if unknown:
        raise FieldError(f"Excel 表头含未知字段：{', '.join(unknown)}")

    if store.count_rows(table_id) >= MAX_ROWS_PER_TABLE:
        workbook.close()
        raise FieldError(f"单表最多 {MAX_ROWS_PER_TABLE} 行")
    position = store.next_row_position(table_id)
    imported = 0
    skipped = 0
    for raw in rows:
        if not any(cell is not None and str(cell).strip() for cell in raw):
            continue
        if imported >= MAX_IMPORT_ROWS:
            break
        values: dict[str, Any] = {}
        for index, column in enumerate(header):
            if not column:
                continue
            cell = raw[index] if index < len(raw) else None
            values[column] = "" if cell is None else cell
        try:
            data = _coerce_by_name(values, payloads)
        except FieldError:
            skipped += 1
            continue
        store.create_row(table_id, data, user_id_of(user), position)
        position += 1
        imported += 1
    workbook.close()
    _audit(user, "datatable.row.import_excel", f"table:{table_id}", {"count": imported, "skipped": skipped})
    return {"imported": imported, "fields_added": [], "skipped": skipped}


# ------------------------------------------------------------------ 附件


def upload_file(table_id: int, filename: str, content: bytes, mime: str, user: dict[str, Any]) -> dict[str, Any]:
    """把附件存进门户文件空间，返回可写进附件字段的元数据。

    文件落在 ``/srv/lab/users/<user_id>/`` 下，走门户自己的 ACL，
    不另开一套权限。
    """
    workspace = workspace_of(table_id)
    require_role(int(workspace["id"]), user_id_of(user), "editor")
    if not content:
        raise FieldError("附件内容为空")
    if len(content) > MAX_ATTACHMENT_BYTES:
        raise FieldError(f"附件超过 {MAX_ATTACHMENT_BYTES // (1024 * 1024)} MiB 上限")
    raw_name = (filename or "attachment.bin").replace("\\", "/").replace("\x00", "").replace("\r", "").replace("\n", "")
    safe = os.path.basename(raw_name).replace("..", "_").lstrip(".")[:120] or "attachment.bin"

    from ..config import settings
    from ..routers.deps import safe_component

    # 用户 id 进路径前必须过白名单，否则 user_id 里的 ../ 会写到别人目录。
    user_dir = Path(settings.users_root) / safe_component(user_id_of(user))
    user_dir.mkdir(parents=True, exist_ok=True)
    stored = user_dir / f"dt-{int(time.time() * 1000)}-{safe}"
    stored.write_bytes(content)
    stored.chmod(0o600)

    _audit(user, "datatable.file.upload", f"table:{table_id}", {"name": safe, "size": len(content)})
    return {
        "url": f"/api/files/{stored.name}",
        "name": stored.name,
        "visible_name": safe,
        "size": len(content),
        "mime_type": mime or "application/octet-stream",
    }


# ------------------------------------------------------------------ 回收站


def list_trash(workspace_id: int, user: dict[str, Any]) -> list[dict[str, Any]]:
    """回收站：被删掉的表与行。

    自研引擎不做「影子副本」那套：删表 / 删行时把元数据记进
    ``labspace.dt_trash``，恢复时按记录重建。字段与数据仍在原处，
    删表时数据一并删除（表是级联的），因此只支持恢复行。
    """
    require_role(workspace_id, user_id_of(user), "admin")
    rows = store.list_trash(workspace_id)
    return [
        {
            "id": int(r["id"]),
            "trash_item_id": int(r["id"]),
            "trash_item_type": str(r["item_type"]),
            "parent_trash_item_id": None,
            "trashed_at": r["trashed_at"].isoformat() if hasattr(r["trashed_at"], "isoformat") else str(r["trashed_at"]),
            "name": str(r["name"]),
            "names": [str(r["name"])],
            "parent_name": str(r.get("parent_name") or ""),
            "user_who_trashed": str(r.get("user_id") or ""),
        }
        for r in rows
    ]


def restore_trash(trash_item_id: int, user: dict[str, Any]) -> dict[str, Any]:
    item = store.get_trash(int(trash_item_id))
    if item is None:
        raise NotFoundError("回收站条目不存在")
    workspace_id = int(item["workspace_id"])
    require_role(workspace_id, user_id_of(user), "admin")
    restored = store.restore_trash(int(trash_item_id))
    _audit(user, "datatable.trash.restore", f"trash:{trash_item_id}", {"type": item["item_type"]})
    return {"restored": bool(restored)}


# ------------------------------------------------------------------ 种子台账


#: 种子管理模板的固定字段。幂等创建：已存在就复用。
SEED_TEMPLATE_FIELDS = (
    ("名称", "text", {}),
    ("物种", "text", {}),
    ("品种/材料", "text", {}),
    ("批次", "text", {}),
    ("来源", "text", {}),
    ("入库日期", "date", {}),
    ("数量", "number", {}),
    ("存放位置", "text", {}),
    ("状态", "single_select", {"select_options": [
        {"id": 1, "value": "在库"},
        {"id": 2, "value": "已用完"},
        {"id": 3, "value": "待检测"},
    ]}),
    ("备注", "long_text", {}),
)


def ensure_seed_template(user: dict[str, Any]) -> dict[str, Any]:
    """幂等地准备种子管理模板（工作区 + 数据库 + 表 + 字段）。

    模板是全实验室共享的：放在一个固定名字的工作区里，任何人进来都能用，
    但只有 admin 能改结构。
    """
    workspace_id = store.ensure_workspace("种子管理台账", user_id_of(user), shared=True)
    database_id = store.ensure_database(workspace_id, "种子台账")
    table_id = store.ensure_table(database_id, "种子资源")
    existing = {str(f["name"]) for f in store.list_fields(table_id)}
    for index, (name, field_type, options) in enumerate(SEED_TEMPLATE_FIELDS):
        if name in existing:
            continue
        store.create_field(table_id, name, field_type, options, index)
    fields = store.list_fields(table_id)
    return {
        "workspaceId": int(workspace_id),
        "databaseId": int(database_id),
        "tableId": int(table_id),
        "fields": [
            {
                "id": int(f["id"]),
                "name": str(f["name"]),
                "type": str(f["type"]),
                "required": str(f["name"]) in ("名称", "物种", "数量"),
                "primary": index == 0,
                "select_options": (f.get("options") or {}).get("select_options", []),
            }
            for index, f in enumerate(fields)
        ],
    }


def seed_rows(user: dict[str, Any], page: int = 1, size: int = 50, search: str = "", order_by: str = "") -> dict[str, Any]:
    """种子台账的行（共享只读视图）。"""
    template = ensure_seed_template(user)
    from .service import list_rows

    return list_rows(int(template["tableId"]), user, page=page, size=size,search=search,order_by=order_by)


def seed_row(row_id:int,user:dict[str,Any])->dict[str,Any]:
    template=ensure_seed_template(user)
    from .service import row_payload,require_role,user_id_of
    require_role(int(template["workspaceId"]),user_id_of(user),"viewer")
    row=store.get_row(row_id)
    if not row or int(row["table_id"])!=int(template["tableId"]):
        raise NotFoundError("种子记录不存在")
    return row_payload(row,store.list_fields(int(template["tableId"])))

def seed_reference(row_id:int,user:dict[str,Any])->dict[str,Any]:
    row=seed_row(row_id,user);template=ensure_seed_template(user)
    return {"row_id":row_id,"table_id":template["tableId"],"label":str(row.get("名称") or "未命名材料")[:160],
        "material":str(row.get("品种/材料") or "")[:200],"batch":str(row.get("批次") or "")[:120]}

def seed_create_row(values: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    template = ensure_seed_template(user)
    from .service import create_row

    return create_row(int(template["tableId"]), values, user)


def seed_update_row(row_id: int, values: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
    template = ensure_seed_template(user)
    from .service import update_row

    return update_row(int(template["tableId"]), row_id, values, user)
