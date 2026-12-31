"""视图筛选与排序的求值。

这一层是**纯函数**：输入行数据与视图配置，输出布尔判定或排序键，
不碰数据库。这样筛选逻辑可以脱离数据库单测，也不会有"一半在 SQL 一半在
Python"导致的口径不一致。

筛选条件的形态与 Baserow 一致（前端直接沿用）：
``{"id": 1, "field": 12, "type": "contains", "value": "abc", "group": null}``

``field`` 是**字段 ID**。行数据以字段 ID 为键存放（见迁移 0003），
所以求值时不需要再查字段名。
"""
from __future__ import annotations

from typing import Any

from .fields import FieldError, field_kind

#: 支持的筛选条件类型。
FILTER_TYPES = (
    "equal",
    "not_equal",
    "contains",
    "contains_not",
    "starts_with",
    "higher_than",
    "higher_than_or_equal",
    "lower_than",
    "lower_than_or_equal",
    "date_is",
    "date_is_before",
    "date_is_after",
)

#: 视图排序方向。
SORT_ORDERS = ("ASC", "DESC")


def _text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (list, tuple)):
        return ", ".join(_text(v) for v in value)
    if isinstance(value, dict):
        return str(value.get("visible_name") or value.get("name") or value.get("value") or "")
    return str(value)


def _number(value: Any) -> float | None:
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return None
    return None


def _compare(left: Any, right: Any) -> int | None:
    """按类型比较两个值；无法比较时返回 None（视为不匹配）。"""
    ln, rn = _number(left), _number(right)
    if ln is not None and rn is not None:
        return (ln > rn) - (ln < rn)
    ls, rs = _text(left), _text(right)
    if ls == rs:
        return 0
    return (ls > rs) - (ls < rs)


def _equals(value: Any, expected: Any) -> bool:
    """相等判定：数字按数值比，其余按规范化文本比。"""
    ln, rn = _number(value), _number(expected)
    if ln is not None and rn is not None:
        return ln == rn
    if isinstance(value, bool) or isinstance(expected, bool):
        return _text(value) == _text(expected)
    if isinstance(value, (list, tuple)):
        return any(_equals(v, expected) for v in value)
    return _text(value) == _text(expected)


def matches_condition(
    value: Any,
    condition_type: str,
    expected: Any,
    field: dict[str, Any] | None = None,
) -> bool:
    """判断单个筛选条件是否成立。

    语义按 Baserow 对齐：``contains`` 是子串匹配（大小写不敏感），
    ``equal`` 对单选是选项 id 相等、对多选是"含该项"。
    """
    if condition_type == "equal":
        return _equals(value, expected)
    if condition_type == "not_equal":
        return not _equals(value, expected)
    if condition_type == "contains":
        needle = _text(expected).strip().lower()
        if not needle:
            return True
        return needle in _text(value).lower()
    if condition_type == "contains_not":
        needle = _text(expected).strip().lower()
        if not needle:
            return True
        return needle not in _text(value).lower()
    if condition_type == "starts_with":
        prefix = _text(expected).strip().lower()
        if not prefix:
            return True
        return _text(value).strip().lower().startswith(prefix)
    if condition_type in ("higher_than", "higher_than_or_equal", "lower_than", "lower_than_or_equal"):
        left, right = _number(value), _number(expected)
        if left is None or right is None:
            return False
        if condition_type == "higher_than":
            return left > right
        if condition_type == "higher_than_or_equal":
            return left >= right
        if condition_type == "lower_than":
            return left < right
        return left <= right
    if condition_type in ("date_is", "date_is_before", "date_is_after"):
        left, right = _text(value)[:10], _text(expected)[:10]
        if not left or not right:
            return False
        if condition_type == "date_is":
            return left == right
        if condition_type == "date_is_before":
            return left < right
        return left > right
    raise FieldError(f"不支持的筛选类型：{condition_type}")


def row_matches(
    data: dict[str, Any],
    filters: list[dict[str, Any]],
    filter_type: str = "AND",
    filter_groups: list[dict[str, Any]] | None = None,
    fields: dict[int, dict[str, Any]] | None = None,
) -> bool:
    """按视图配置判定一行是否可见。

    ``filter_groups`` 支持嵌套分组：组内用 ``filter_type`` 合并，
    子条件通过 ``group`` 指向所属分组（``None`` 表示顶层）。
    """
    fields = fields or {}
    # Passwords are represented by salted digests in storage; filters and
    # search must never act as an oracle over that hidden representation.
    conditions = [f for f in filters if f.get("type") in FILTER_TYPES
                  and fields.get(int(f.get("field") or 0),{}).get("type") != "password"]
    if not conditions:
        return True
    groups = {g.get("id"):g for g in filter_groups or [] if g.get("id") is not None}
    def evaluate(group_id, mode, path):
        if group_id in path:
            return False
        def parent_for(c):
            gid=c.get("group")
            return gid if gid in groups else None
        results=[]
        for cond in conditions:
            if parent_for(cond)!=group_id:
                continue
            field=fields.get(int(cond.get("field") or 0),{})
            try:results.append(matches_condition(data.get(str(cond.get("field"))), str(cond["type"]),cond.get("value"),field))
            except FieldError:results.append(False)
        for gid,group in groups.items():
            parent=group.get("parent_group")
            if parent not in groups: parent=None
            if parent==group_id:
                results.append(evaluate(gid,str(group.get("filter_type") or "AND"),path|{group_id}))
        if not results: return True
        return all(results) if mode.upper()=="AND" else any(results)
    return evaluate(None,filter_type,set())


def sort_key(data: dict[str, Any], field_id: int, kind: str) -> Any:
    """返回排序键。

    空值恒排在最后（无论升降序），否则"未填值的行"会顶在最前面，
    这是表格里最常见的困惑来源。
    """
    value = data.get(str(field_id))
    if kind == "number":
        number = _number(value)
        return (1, 0.0) if number is None else (0, number)
    if kind == "date":
        text = _text(value)
        return (1, "") if not text else (0, text)
    if kind == "boolean":
        if value is None:
            return (1, 0)
        return (0, 1 if value else 0)
    text = _text(value).lower()
    return (1, "") if not text else (0, text)


def sorted_rows(
    rows: list[dict[str, Any]],
    sortings: list[dict[str, Any]],
    fields: dict[int, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """按视图排序配置给行排序。

    多级排序按配置顺序逐级比较；配置为空时保持原有顺序（插入序）。
    """
    fields = fields or {}
    active = [s for s in sortings if s.get("order") in SORT_ORDERS and fields.get(int(s.get("field") or 0),{}).get("type") != "password"]
    if not active:
        return rows

    def key_of(row: dict[str, Any], sorting: dict[str, Any]) -> Any:
        field_id = int(sorting.get("field") or 0)
        field = fields.get(field_id, {})
        kind = field_kind(str(field.get("type") or "text"))
        return sort_key(row.get("data") or {}, field_id, kind)

    out = list(rows)
    # Python 的排序是稳定的，多级排序从最后一级往前排即可。
    for sorting in reversed(active):
        descending = str(sorting.get("order")) == "DESC"
        # Stable two-pass sort keeps missing values at the end even for DESC.
        out.sort(key=lambda row, s=sorting: key_of(row, s)[1], reverse=descending)
        out.sort(key=lambda row, s=sorting: key_of(row, s)[0])
    return out


def search_matches(data: dict[str, Any], needle: str, fields: dict[int, dict[str, Any]]) -> bool:
    """行内搜索：任一字段命中关键词即算命中（大小写不敏感）。"""
    if not needle:
        return True
    low = needle.strip().lower()
    if not low:
        return True
    for field_id, field in fields.items():
        if field.get("type") == "password":
            continue
        value = data.get(str(field_id))
        if value is None:
            continue
        if low in _text(value).lower():
            return True
    return False
