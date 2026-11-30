"""多维表格的字段类型系统。

参照 Baserow 的字段语义自研，但**不复制它的实现**：这里只有一份类型登记表
和一个取值规范化函数，行数据最终就落在 PostgreSQL 的 jsonb 里。

三条硬约束：

1. **取值规范化是唯一的写入口。** 任何写入行的值都必须先过 :func:`coerce`，
   否则库里会出现 "是"/1/"true" 这种同义不同形的值，筛选和排序立刻失真。
2. **类型是白名单。** 未登记的类型一律拒绝，不能让前端传什么就存什么。
3. **密码字段不可逆。** 存的是不可逆摘要，不是明文；明文只在创建那一刻返回一次。
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
from typing import Any

#: 字段类型的存储形态。
KIND_TEXT = "text"        # 单行字符串
KIND_LONG = "long_text"   # 多行字符串
KIND_NUMBER = "number"    # 数值
KIND_BOOL = "boolean"     # 布尔
KIND_DATE = "date"        # 日期 / 时间戳
KIND_SELECT = "select"    # 单选：存选项 id
KIND_MULTI = "multi"      # 多选：存选项 id 数组
KIND_PEOPLE = "people"    # 人员：存门户账号 id 数组
KIND_LINK = "link"        # 关联行：存行 id 数组
KIND_FILE = "file"        # 附件：存附件对象数组
KIND_MASKED = "masked"    # 密码字段：存不可逆摘要

#: 视图类型。渲染方式由前端决定，这里只保证取值合法。
VIEW_TYPES = ("grid", "gallery", "kanban", "calendar", "form", "timeline")

#: 成员角色。admin 可管成员与删工作区，editor 可写数据，viewer 只读。
ROLES = ("admin", "editor", "viewer")
ROLE_RANK = {"viewer": 1, "editor": 2, "admin": 3}

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_DATETIME_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?")
_URL_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9+.-]*://[^\s]+$")

#: 字段名上限。数据库列名不参与，但 UI 与导出都要能显示。
MAX_FIELD_NAME = 255
MAX_TEXT = 100_000
MAX_OPTIONS = 200


class FieldError(ValueError):
    """字段取值不合法。由路由层翻译成 400。"""


def _err(message: str) -> FieldError:
    return FieldError(message)


# ------------------------------------------------------------------ 类型登记表


def _spec(kind: str, *, number: bool = False, multiple: bool = False) -> dict[str, Any]:
    return {"kind": kind, "number": number, "multiple": multiple}


#: 字段类型登记表。新增类型必须同时给出取值规范化规则。
FIELD_TYPES: dict[str, dict[str, Any]] = {
    "text": _spec(KIND_TEXT),
    "long_text": _spec(KIND_LONG),
    "number": _spec(KIND_NUMBER, number=True),
    "rating": _spec(KIND_NUMBER, number=True),
    "boolean": _spec(KIND_BOOL),
    "date": _spec(KIND_DATE),
    "url": _spec(KIND_TEXT),
    "email": _spec(KIND_TEXT),
    "phone_number": _spec(KIND_TEXT),
    "duration": _spec(KIND_NUMBER, number=True),
    "password": _spec(KIND_MASKED),
    "single_select": _spec(KIND_SELECT),
    "multiple_select": _spec(KIND_MULTI, multiple=True),
    "people": _spec(KIND_PEOPLE, multiple=True),
    "link_row": _spec(KIND_LINK, multiple=True),
    "file": _spec(KIND_FILE, multiple=True),
}


def field_kind(field_type: str) -> str:
    """返回字段类型的存储形态；未登记的类型抛错。"""
    spec = FIELD_TYPES.get(field_type)
    if spec is None:
        raise _err(f"不支持的字段类型：{field_type}")
    return spec["kind"]


def known_type(field_type: str) -> bool:
    return field_type in FIELD_TYPES


# ------------------------------------------------------------------ 取值规范化


def _as_text(value: Any, limit: int = MAX_TEXT) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        text = str(value)
    elif isinstance(value, str):
        text = value
    else:
        raise _err("文本字段只接受字符串")
    text = text.replace("\x00", "")
    if len(text) > limit:
        raise _err(f"文本超出上限（{limit} 字符）")
    return text


def _as_number(value: Any) -> float | int:
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        number = value
    elif isinstance(value, str):
        try:
            number = float(value.strip())
        except ValueError as exc:
            raise _err("数字字段只接受数值") from exc
    else:
        raise _err("数字字段只接受数值")
    if number != number or number in (float("inf"), float("-inf")):
        raise _err("数字字段不接受 NaN / Inf")
    return int(number) if float(number).is_integer() else number


def _as_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        low = value.strip().lower()
        if low in ("true", "1", "yes", "是", "on"):
            return True
        if low in ("false", "0", "no", "否", "off", ""):
            return False
    raise _err("布尔字段只接受 true / false")


def _as_date(value: Any) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # 前端传毫秒时间戳，统一转成 ISO 字符串。
        import datetime as _dt

        return (
            _dt.datetime.fromtimestamp(float(value) / 1000.0, tz=_dt.UTC)
            .astimezone()
            .isoformat(timespec="seconds")
        )
    if not isinstance(value, str):
        raise _err("日期字段只接受日期字符串")
    text = value.strip()
    if _DATE_RE.match(text) or _DATETIME_RE.match(text):
        return text
    raise _err("日期字段只接受 YYYY-MM-DD 或 ISO 时间戳")


def _as_option_ids(value: Any, options: list[dict[str, Any]], *, multiple: bool) -> Any:
    """把选项取值规范成 id（多选为 id 数组）。

    前端可能传 id、传选项名、或传 ``{"id": ..}`` / ``{"value": ..}`` 对象
    （people / link_row 字段也是同样的形态），这里统一收敛成 id。
    """
    allowed = {int(o["id"]) for o in options if o.get("id") is not None}
    names = {str(o.get("value", "")): int(o["id"]) for o in options if o.get("id") is not None}

    def one(raw: Any) -> int | None:
        if raw is None or raw == "":
            return None
        if isinstance(raw, bool):
            return None
        if isinstance(raw, dict):
            raw = raw.get("id", raw.get("value"))
        if isinstance(raw, int):
            return raw
        if isinstance(raw, float) and float(raw).is_integer():
            return int(raw)
        if isinstance(raw, str):
            text = raw.strip()
            if text.isdigit():
                return int(text)
            return names.get(text)
        return None

    if not multiple:
        chosen = one(value)
        if chosen is None:
            return None
        if allowed and chosen not in allowed:
            raise _err("选项不属于该字段")
        return chosen

    if value is None:
        return []
    if not isinstance(value, (list, tuple)):
        value = [value]
    out: list[int] = []
    for raw in value:
        chosen = one(raw)
        if chosen is None:
            continue
        if allowed and chosen not in allowed:
            raise _err("选项不属于该字段")
        if chosen not in out:
            out.append(chosen)
    return out


def _as_id_list(value: Any) -> list[Any]:
    """人员 / 关联行：收敛成去重后的 id 数组。"""
    if value is None or value == "":
        return []
    if not isinstance(value, (list, tuple)):
        value = [value]
    out: list[Any] = []
    for raw in value:
        if isinstance(raw, dict):
            raw = raw.get("id")
        if raw is None or raw == "":
            continue
        if isinstance(raw, bool):
            continue
        if isinstance(raw, float) and float(raw).is_integer():
            raw = int(raw)
        if raw not in out:
            out.append(raw)
    return out


def _as_files(value: Any) -> list[dict[str, Any]]:
    """附件：只保留可展示的元数据，不保留二进制。"""
    if value is None or value == "":
        return []
    if not isinstance(value, (list, tuple)):
        value = [value]
    out: list[dict[str, Any]] = []
    for raw in value:
        if not isinstance(raw, dict):
            continue
        url = str(raw.get("url") or "")
        if not url:
            continue
        item: dict[str, Any] = {"url": url, "name": str(raw.get("name") or "")}
        if raw.get("visible_name"):
            item["visible_name"] = str(raw["visible_name"])
        if isinstance(raw.get("size"), int):
            item["size"] = raw["size"]
        if raw.get("mime_type"):
            item["mime_type"] = str(raw["mime_type"])
        out.append(item)
    return out


def secret_digest(value: str, salt: bytes | None = None) -> str:
    """密码字段的存储形式：PBKDF2-HMAC-SHA256 摘要 + 随机盐。

    摘要不可逆：门户管理员也无法从库里读回用户设置的密码。
    """
    salt = salt or os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", value.encode("utf-8"), salt, 120_000)
    return f"pbkdf2$120000${base64.b64encode(salt).decode()}${base64.b64encode(digest).decode()}"


def secret_verify(stored: str, candidate: str) -> bool:
    try:
        algo, rounds, salt_b64, digest_b64 = stored.split("$")
        if algo != "pbkdf2":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(digest_b64)
    except (ValueError, TypeError):
        return False
    actual = hashlib.pbkdf2_hmac("sha256", candidate.encode("utf-8"), salt, int(rounds))
    return hmac.compare_digest(actual, expected)


def coerce(field: dict[str, Any], value: Any) -> Any:
    """把外部传入的值规范化成该字段的存储形态。

    ``field`` 至少包含 ``type``；单选/多选还需要 ``select_options``。
    规范化失败抛 :class:`FieldError`。
    """
    field_type = str(field.get("type") or "text")
    kind = field_kind(field_type)
    options = field.get("select_options") or []

    if kind == KIND_TEXT:
        text = _as_text(value)
        if field_type == "email" and text and not _EMAIL_RE.match(text):
            raise _err("邮箱格式不正确")
        if field_type == "url" and text and not _URL_RE.match(text):
            raise _err("链接格式不正确")
        return text
    if kind == KIND_MASKED:
        # 密码字段只存不可逆摘要；明文不会落库。
        text = _as_text(value)
        return secret_digest(text) if text else ""
    if kind == KIND_LONG:
        return _as_text(value)
    if kind == KIND_NUMBER:
        return _as_number(value)
    if kind == KIND_BOOL:
        return _as_bool(value)
    if kind == KIND_DATE:
        return _as_date(value)
    if kind == KIND_SELECT:
        return _as_option_ids(value, options, multiple=False)
    if kind == KIND_MULTI:
        return _as_option_ids(value, options, multiple=True)
    if kind in (KIND_PEOPLE, KIND_LINK):
        return _as_id_list(value)
    if kind == KIND_FILE:
        return _as_files(value)
    raise _err(f"不支持的字段类型：{field_type}")


def is_empty(value: Any) -> bool:
    """空值判定：筛选条件的 is_empty / is_not_empty 依赖它。"""
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, (list, tuple, dict)):
        return len(value) == 0
    if isinstance(value, bool):
        return not value
    return False


def display(field: dict[str, Any], value: Any) -> str:
    """给人看的取值文本（导出 CSV、通知、审计摘要都用它）。"""
    field_type = str(field.get("type") or "text")
    kind = field_kind(field_type)
    if is_empty(value):
        return ""
    if kind == KIND_BOOL:
        return "是" if value else "否"
    if kind == KIND_SELECT:
        options = {int(o["id"]): str(o.get("value", "")) for o in field.get("select_options") or [] if o.get("id") is not None}
        return options.get(int(value), str(value)) if isinstance(value, (int, float)) else str(value)
    if kind == KIND_MULTI:
        options = {int(o["id"]): str(o.get("value", "")) for o in field.get("select_options") or [] if o.get("id") is not None}
        ids = value if isinstance(value, (list, tuple)) else [value]
        return ", ".join(options.get(int(i), str(i)) for i in ids if isinstance(i, (int, float)))
    if kind == KIND_MASKED:
        return "已设置"
    if isinstance(value, (list, tuple)):
        return ", ".join(str(v) for v in value)
    if isinstance(value, dict):
        return str(value.get("visible_name") or value.get("name") or "")
    return str(value)
