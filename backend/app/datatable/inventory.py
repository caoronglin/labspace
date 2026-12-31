"""把本地库存发布成多维表格工作区（自研引擎版）。

这一块原先写到外部表格服务。现在目标平台就是平台自己的多维表格引擎，
所以这里直接用 :mod:`app.datatable.store` 建表、建字段、增删行。

对外契约不变：前端拿到 ``{workspaceId, databaseId, tables, created}``，
然后跳到多维表格页面看数据。
"""
from __future__ import annotations

import asyncio
from typing import Any

from fastapi import HTTPException

from .. import db
from . import store

#: 工作区与数据库的名字。改了会让用户看到一个新的工作区，所以要稳。
WORKSPACE_NAME = "实验室物资"
DATABASE_NAME = "物资台账"
ITEMS_TABLE_NAME = "物品台账"
TX_TABLE_NAME = "出入库流水"

#: 表「物品台账」的字段定义。
ITEM_FIELDS: tuple[tuple[str, str], ...] = (
    ("名称", "text"),
    ("类别", "text"),
    ("规格", "text"),
    ("单位", "text"),
    ("数量", "number"),
    ("预警阈值", "number"),
    ("存放位置", "text"),
    ("负责人", "text"),
    ("备注", "long_text"),
    ("来源ID", "text"),
    ("正式编号", "text"),
    ("批次", "text"),
    ("有效期", "text"),
)

#: 表「出入库流水」的字段定义。
TX_FIELDS: tuple[tuple[str, str], ...] = (
    ("物品", "text"),
    ("类型", "text"),
    ("数量", "number"),
    ("经办人", "text"),
    ("时间", "text"),
    ("备注", "long_text"),
    ("流水ID", "text"),
)

KIND_LABELS = {"sample": "样品", "plasmid": "质粒", "strain": "菌株", "consumable": "耗材"}
TX_KIND_LABELS = {"in": "入库", "out": "出库", "loss": "损耗"}

_FIELD_SEP = "\x1f"


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    return str(value).strip()


def _num(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _as_id(value: Any) -> int:
    """把数据库返回的主键转成 int。

    bigserial 正常就是 int，但驱动/测试替身可能给字符串或 None；
    这里显式收敛，避免一个脏值把整个同步流程抛崩。
    """
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


async def _read_items() -> list[dict[str, Any]]:
    """读取本地库存条目（只读）。"""
    rows = await asyncio.to_thread(
        db.query,
        "SELECT id, owner, kind, name, code, location, quantity::float8 AS quantity, unit, "
        "low_threshold::float8 AS low_threshold, metadata, notes, batch, expires_on "
        "FROM labspace.labops_inventory_items ORDER BY created_at",
    )
    return [dict(r) for r in rows]


async def _read_txs() -> list[dict[str, Any]]:
    """读取本地出入库流水（只读）。"""
    rows = await asyncio.to_thread(
        db.query,
        "SELECT t.id, t.item_id, i.name AS item_name, t.delta::float8 AS delta, t.kind, "
        "t.reason, t.operator, t.created_at "
        "FROM labspace.labops_inventory_tx t "
        "LEFT JOIN labspace.labops_inventory_items i ON i.id = t.item_id ORDER BY t.id",
    )
    return [dict(r) for r in rows]


def _item_values(row: dict[str, Any]) -> dict[str, Any]:
    raw_meta = row.get("metadata")
    metadata: dict[str, Any] = raw_meta if isinstance(raw_meta, dict) else {}
    code = _text(row.get("code")).strip()
    spec = _text(metadata.get("spec")).strip() or code
    return {
        "来源ID": _text(row.get("id")).strip(),
        "正式编号": code,
        "批次": _text(row.get("batch")).strip(),
        "有效期": _text(row.get("expires_on")).strip(),
        "名称": _text(row.get("name")).strip(),
        "类别": KIND_LABELS.get(_text(row.get("kind")).strip(), _text(row.get("kind")).strip()),
        "规格": spec,
        "单位": _text(row.get("unit")).strip(),
        "数量": _num(row.get("quantity")),
        "预警阈值": _num(row.get("low_threshold")),
        "存放位置": _text(row.get("location")).strip(),
        "负责人": _text(row.get("owner")).strip(),
        "备注": _text(row.get("notes")).strip(),
    }


def _tx_values(row: dict[str, Any]) -> dict[str, Any]:
    item_name = _text(row.get("item_name")).strip() or _text(row.get("item_id")).strip()
    return {
        "流水ID": _text(row.get("id")).strip(),
        "物品": item_name,
        "类型": TX_KIND_LABELS.get(_text(row.get("kind")).strip(), _text(row.get("kind")).strip()),
        "数量": _num(row.get("delta")),
        "经办人": _text(row.get("operator")).strip(),
        "时间": _text(row.get("created_at")),
        "备注": _text(row.get("reason")).strip(),
    }


def _item_key(values: dict[str, Any]) -> str:
    return _text(values.get("来源ID")).strip()

def _tx_key(values: dict[str,Any])->str:
    return _text(values.get("流水ID")).strip()


def _ensure_fields(table_id: int, spec: tuple[tuple[str, str], ...]) -> bool:
    """补齐缺失的字段。返回是否新建过字段。

    自研引擎的数值字段原生支持小数与负数，不需要 Baserow 那个
    ``number_decimal_places`` / ``number_negative`` 参数。
    """
    existing = {str(f["name"]) for f in store.list_fields(table_id)}
    created = False
    position = len(existing)
    for name, field_type in spec:
        if name in existing:
            continue
        store.create_field(table_id, name, field_type, {}, position)
        position += 1
        created = True
    return created


def _sync_table(
    table_id: int,
    source_rows: list[dict[str, Any]],
    values_fn,
    key_fn,
    user_id: str,
) -> dict[str, Any]:
    """按来源 ID 增量刷新快照；保留用户自定义行和列。

    返回 ``{inserted, updated, removed}``。
    """
    fields = store.list_fields(table_id)
    by_name = {str(f["name"]): f for f in fields}
    primary = fields[0] if fields else None
    if primary is None:
        return {"inserted": 0, "updated": 0, "removed": 0}

    existing: dict[str, dict[str, Any]] = {}
    for row in store.list_rows(table_id):
        values = row.get("data") or {}
        key = key_fn({str(f["name"]): values.get(str(f["id"])) for f in fields})
        if key:
            existing[key] = row

    inserted = 0
    updated = 0
    for source in source_rows:
        values = values_fn(source)
        key = key_fn(values)
        data: dict[str, Any] = {}
        for name, value in values.items():
            field = by_name.get(name)
            if field is None:
                continue
            data[str(field["id"])] = value
        row = existing.get(key)
        if row is None:
            store.create_row(table_id, data, user_id, store.next_row_position(table_id))
            inserted += 1
            continue
        merged={**(row.get("data") or {}),**data}
        if row.get("data") != merged:
            store.update_row(_as_id(row.get("id")), merged, user_id)
            updated += 1

    # Historical and manually added rows belong to the table user. A snapshot
    # refresh updates only rows carrying an authoritative source identifier.
    return {"inserted": inserted, "updated": updated, "removed": 0}


async def publish(user: dict[str, Any]) -> dict[str, Any]:
    """把本地库存发布成多维表格工作区；重复调用只补齐缺失的数据。"""
    from ..config import settings
    from ..security import has_role

    # 角色名由配置决定（默认 lab-admin），不能写死 "admin"。
    if not has_role(user, settings.admin_roles):
        raise HTTPException(status_code=403, detail="只有管理员可以同步库存到多维表格")

    user_id = str(user.get("sub") or user.get("user_id") or "")
    items = await _read_items()
    txs = await _read_txs()

    workspace_id = await asyncio.to_thread(store.ensure_workspace, WORKSPACE_NAME, user_id, True)
    database_id = await asyncio.to_thread(store.ensure_database, workspace_id, DATABASE_NAME)

    tables: list[dict[str, Any]] = []
    created = False

    # 注意：不能写 `created = created or await ...`。`or` 会短路，
    # 一旦 created 已经是 True，后面的建字段调用根本不会执行，
    # 第二张表就会变成「有表无字段」。必须先算出来再合并。
    item_table_id = await asyncio.to_thread(store.ensure_table, database_id, ITEMS_TABLE_NAME)
    item_fields_created = await asyncio.to_thread(_ensure_fields, item_table_id, ITEM_FIELDS)
    created = created or item_fields_created
    item_stats = await asyncio.to_thread(_sync_table, item_table_id, items, _item_values, _item_key, user_id)
    tables.append({"id": item_table_id, "name": ITEMS_TABLE_NAME, **item_stats})

    tx_table_id = await asyncio.to_thread(store.ensure_table, database_id, TX_TABLE_NAME)
    tx_fields_created = await asyncio.to_thread(_ensure_fields, tx_table_id, TX_FIELDS)
    created = created or tx_fields_created
    tx_stats = await asyncio.to_thread(_sync_table, tx_table_id, txs, _tx_values, _tx_key, user_id)
    tables.append({"id": tx_table_id, "name": TX_TABLE_NAME, **tx_stats})

    return {
        "workspaceId": workspace_id,
        "workspaceName": WORKSPACE_NAME,
        "databaseId": database_id,
        "databaseName": DATABASE_NAME,
        "tables": tables,
        "created": created,
    }


def scrub_user(user_id: str) -> int:
    """账号被硬删除时，把它从所有人员字段的取值里抹掉。

    自研引擎的人员字段直接存门户账号 id，删账号后这些 id 就成了悬空引用。
    这里把含该 id 的行改掉（不是删行 —— 行里的其他数据要留着）。

    返回被改动的行数。
    """
    target = (user_id or "").strip()
    if not target:
        return 0

    touched = 0
    for table in store.list_all_tables():
        people_fields = [f for f in store.list_fields(_as_id(table.get("id"))) if str(f["type"]) == "people"]
        if not people_fields:
            continue
        for row in store.list_rows(_as_id(table.get("id"))):
            data = dict(row.get("data") or {})
            changed = False
            for field in people_fields:
                value = data.get(str(field["id"]))
                if not isinstance(value, list):
                    continue
                filtered = [v for v in value if str(v) != target]
                if filtered != value:
                    data[str(field["id"])] = filtered
                    changed = True
            if changed:
                store.update_row(_as_id(row.get("id")), data, target)
                touched += 1
    return touched
