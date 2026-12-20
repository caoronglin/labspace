"""yetone/magpie 模型转发网关与隐私过滤（Privacy Masking）集成模块。

设计定位：
- 作为 LabSpace Agent（AgentScope）与上游模型供应商之间的统一本地转发网关：
  浏览器 → FastAPI → AgentScope → Magpie Gateway (`http://magpie:3425/v1`) → 上游模型
- 默认开启隐私过滤模式（Privacy Masking）与 Fail-Closed 保护：
  1. 在请求离开本机/内网前将密钥、口令、数据库连接串、邮箱、手机号、证件号与自定义敏感规则替换为确定性占位符 `{{KIND_xxxxxxxx}}`；
  2. 同一个敏感值在会话内始终映射为同一占位符，避免破坏 Prompt Cache 与推理签名；
  3. 仅在内存中维护还原表，审计日志只保留类型、长度与脱敏前缀，原文不落盘；
  4. 脱敏引擎不可用时返回 503 阻断外发（Fail-Closed），绝不裸奔外发；
  5. 向 Agent 系统提示词自动注入占位符保留指令，防止模型拆分、改写或猜测脱敏占位符。
"""
from __future__ import annotations

import hashlib
import re
import time
from typing import Any

import httpx
from fastapi import HTTPException

from .config import settings

MAGPIE_REPO_URL = "https://github.com/yetone/magpie"
MAGPIE_IMAGE = "ghcr.io/yetone/magpie:latest"

DEFAULT_NEVER_MASK = [
    "example.com",
    ".test",
    ".invalid",
    "portal.lab.example",
]

DEFAULT_LOCAL_UNMASKED_PROVIDERS = [
    "ollama",
    "local-vllm",
]

MAGPIE_PRIVACY_SYSTEM_HINT = (
    "【Magpie 隐私过滤代理说明】形如 {{API_KEY_xxxxxxxx}}、{{SECRET_xxxxxxxx}}、"
    "{{EMAIL_xxxxxxxx}}、{{PHONE_xxxxxxxx}}、{{DSN_xxxxxxxx}} 的占位符由本地 Magpie "
    "隐私过滤代理自动替换生成。请将其视为完整不可拆分的不透明令牌，在命令、代码或回复中"
    "原样复制保留（不要缩短、拼接、改写大小写或尝试解析其真实值）；代理会在回复返回给用户前"
    "自动还原真实内容。"
)


class PrivacyMaskingError(RuntimeError):
    """Fail-Closed 模式下隐私过滤失败时抛出，由上层映射为 HTTP 503。"""


def default_magpie_config() -> dict[str, Any]:
    return {
        "enabled": bool(settings.magpie_enabled),
        "gateway_url": settings.magpie_base,
        "web_ui_url": settings.magpie_ui_url,
        "gateway_key": settings.magpie_gateway_key,
        "routing_group": settings.magpie_routing_group,
        "privacy_masking": {
            "enabled": bool(settings.magpie_privacy_mode),
            "fail_closed": bool(settings.magpie_fail_closed),
            "mask_secrets": True,
            "mask_pii": True,
            "mask_custom_patterns": [],
            "never_mask": list(DEFAULT_NEVER_MASK),
            "local_unmasked_providers": list(DEFAULT_LOCAL_UNMASKED_PROVIDERS),
            "inject_agent_hint": True,
        },
        "telemetry_opt_out": True,
    }


def _clean_str_list(items: Any, *, max_items: int = 64, max_len: int = 160) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for raw in items if isinstance(items, list) else []:
        val = str(raw or "").strip()[:max_len]
        if not val or val in seen:
            continue
        seen.add(val)
        out.append(val)
        if len(out) >= max_items:
            break
    return out


def _normalize_custom_patterns(items: Any) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for raw in items if isinstance(items, list) else []:
        if not isinstance(raw, dict):
            continue
        name = str(raw.get("name") or "").strip()[:64]
        pattern = str(raw.get("pattern") or "").strip()[:256]
        prefix = re.sub(r"[^A-Z0-9_]", "_", str(raw.get("placeholder_prefix") or "CUSTOM").strip().upper())[:24]
        if not prefix:
            prefix = "CUSTOM"
        if not pattern:
            continue
        try:
            re.compile(pattern)
        except re.error as exc:
            raise HTTPException(
                status_code=400,
                detail=f"隐私过滤自定义正则「{name or pattern}」语法错误：{exc}",
            ) from exc
        dedup_key = f"{prefix}:{pattern}"
        if dedup_key in seen:
            continue
        seen.add(dedup_key)
        out.append(
            {
                "name": name or prefix,
                "pattern": pattern,
                "placeholder_prefix": prefix,
            }
        )
        if len(out) >= 32:
            break
    return out


def normalize_magpie_config(raw: Any, existing: Any = None) -> dict[str, Any]:
    base = default_magpie_config()
    prev = existing if isinstance(existing, dict) else {}
    src = raw if isinstance(raw, dict) else {}

    gateway_url = str(src.get("gateway_url") or prev.get("gateway_url") or base["gateway_url"]).strip().rstrip("/")
    if gateway_url and not gateway_url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Magpie 网关地址必须是合法的 http(s) URL")

    web_ui_url = str(src.get("web_ui_url") or prev.get("web_ui_url") or base["web_ui_url"]).strip().rstrip("/")
    if web_ui_url and not web_ui_url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="Magpie Web UI 地址必须是合法的 http(s) URL")

    if src.get("clear_gateway_key"):
        gateway_key = ""
    elif src.get("gateway_key"):
        gateway_key = str(src["gateway_key"]).strip()
    else:
        gateway_key = str(prev.get("gateway_key") or base["gateway_key"] or "")

    routing_group = str(src.get("routing_group") if "routing_group" in src else prev.get("routing_group") or "").strip()[:120]
    if routing_group and not re.match(r"^[A-Za-z0-9._:/-]+$", routing_group):
        raise HTTPException(status_code=400, detail="Magpie 路由组或模型名包含非法字符")

    prev_pm = prev.get("privacy_masking") if isinstance(prev.get("privacy_masking"), dict) else {}
    raw_pm = src.get("privacy_masking") if isinstance(src.get("privacy_masking"), dict) else {}
    base_pm = base["privacy_masking"]

    privacy_masking = {
        "enabled": bool(raw_pm.get("enabled", prev_pm.get("enabled", base_pm["enabled"]))),
        "fail_closed": bool(raw_pm.get("fail_closed", prev_pm.get("fail_closed", base_pm["fail_closed"]))),
        "mask_secrets": bool(raw_pm.get("mask_secrets", prev_pm.get("mask_secrets", True))),
        "mask_pii": bool(raw_pm.get("mask_pii", prev_pm.get("mask_pii", True))),
        "mask_custom_patterns": _normalize_custom_patterns(
            raw_pm["mask_custom_patterns"]
            if "mask_custom_patterns" in raw_pm
            else prev_pm.get("mask_custom_patterns", [])
        ),
        "never_mask": _clean_str_list(
            raw_pm["never_mask"]
            if "never_mask" in raw_pm
            else prev_pm.get("never_mask", DEFAULT_NEVER_MASK)
        ),
        "local_unmasked_providers": _clean_str_list(
            raw_pm["local_unmasked_providers"]
            if "local_unmasked_providers" in raw_pm
            else prev_pm.get("local_unmasked_providers", DEFAULT_LOCAL_UNMASKED_PROVIDERS)
        ),
        "inject_agent_hint": bool(
            raw_pm.get("inject_agent_hint", prev_pm.get("inject_agent_hint", True))
        ),
    }

    return {
        "enabled": bool(src.get("enabled", prev.get("enabled", base["enabled"]))),
        "gateway_url": gateway_url or base["gateway_url"],
        "web_ui_url": web_ui_url or base["web_ui_url"],
        "gateway_key": gateway_key,
        "routing_group": routing_group,
        "privacy_masking": privacy_masking,
        "telemetry_opt_out": bool(src.get("telemetry_opt_out", prev.get("telemetry_opt_out", True))),
    }


def sanitize_magpie_config(cfg: Any) -> dict[str, Any]:
    """返回给管理端前剔除明文 gateway_key，只返回 gateway_key_set。"""
    normalized = normalize_magpie_config(cfg, existing=cfg)
    out = {k: v for k, v in normalized.items() if k != "gateway_key"}
    out["gateway_key_set"] = bool(normalized.get("gateway_key"))
    out["repo_url"] = MAGPIE_REPO_URL
    out["image"] = MAGPIE_IMAGE
    return out


def export_magpie_settings_json(cfg: Any) -> dict[str, Any]:
    """导出与 yetone/magpie `/config/magpie/settings.json` 兼容的完整配置。"""
    norm = normalize_magpie_config(cfg, existing=cfg)
    pm = norm["privacy_masking"]
    telemetry_off = bool(norm.get("telemetry_opt_out", True))
    return {
        "redact": bool(pm["enabled"]),
        "redactModelAuto": bool(pm["enabled"]),
        "redactFailClosed": bool(pm["fail_closed"]),
        "redactSecrets": bool(pm["mask_secrets"]),
        "redactPersonalData": bool(pm["mask_pii"]),
        "noStats": telemetry_off,
        "noUsageStats": telemetry_off,
        "noAutoUpdate": telemetry_off,
        "neverMask": list(pm["never_mask"]),
        "unmaskedProviders": list(pm["local_unmasked_providers"]),
        "maskingRules": [
            {
                "name": item["name"],
                "pattern": item["pattern"],
                "placeholder": item["placeholder_prefix"],
            }
            for item in pm["mask_custom_patterns"]
        ],
    }


# ------------------------------------------------------------------ 可逆隐私脱敏引擎（与 Magpie 占位符协议对齐）

_SECRET_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "PRIVATE_KEY",
        re.compile(
            r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]+?-----END [A-Z0-9 ]*PRIVATE KEY-----"
        ),
    ),
    (
        "DSN",
        re.compile(
            r"\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqp)://[^/\s:@]+:[^/\s@]+@[^\s'\"`]+"
        ),
    ),
    (
        "API_KEY",
        re.compile(
            r"\b(?:sk-(?:proj-|ant-|magpie-key-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|"
            r"AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})\b"
        ),
    ),
    (
        "BEARER",
        re.compile(r"(?<=\bBearer\s)[A-Za-z0-9._~+/=-]{20,}"),
    ),
    (
        "SECRET",
        re.compile(
            r"(?i)(\b(?:password|passwd|pwd|api_key|apikey|secret|access_token|refresh_token)\s*[:=]\s*['\"]?)"
            r"([^\s'\",;}{]{6,})"
        ),
    ),
]

_PII_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "EMAIL",
        re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
    ),
    (
        "PHONE",
        re.compile(r"(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)"),
    ),
    (
        "ID_CARD",
        re.compile(r"(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?!\d)"),
    ),
    (
        "IPV4",
        re.compile(
            r"\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b"
        ),
    ),
]

_SAFE_LOOPBACK_IPS = {"127.0.0.1", "0.0.0.0", "255.255.255.255"}


class PrivacyMasker:
    """对齐 yetone/magpie `{{KIND_xxxxxxxx}}` 确定性可逆占位符引擎。

    仅在内存中维护原文到占位符的映射，不落盘；支持 mask / unmask 往返校验。
    """

    def __init__(self, privacy_cfg: dict[str, Any] | None = None) -> None:
        cfg = privacy_cfg or default_magpie_config()["privacy_masking"]
        self.enabled = bool(cfg.get("enabled", True))
        self.fail_closed = bool(cfg.get("fail_closed", True))
        self.mask_secrets = bool(cfg.get("mask_secrets", True))
        self.mask_pii = bool(cfg.get("mask_pii", True))
        self.never_mask = [s.lower() for s in (cfg.get("never_mask") or []) if str(s).strip()]
        self.custom_rules: list[tuple[str, re.Pattern[str]]] = []
        for item in cfg.get("mask_custom_patterns") or []:
            if isinstance(item, dict) and item.get("pattern"):
                prefix = str(item.get("placeholder_prefix") or "CUSTOM").upper()
                self.custom_rules.append((prefix, re.compile(str(item["pattern"]))))
        self._val_to_token: dict[str, str] = {}
        self._token_to_val: dict[str, str] = {}
        self._records: list[dict[str, Any]] = []

    def _is_excluded(self, value: str, kind: str) -> bool:
        low = value.lower()
        if kind == "IPV4" and value in _SAFE_LOOPBACK_IPS:
            return True
        if value.startswith("{{") and value.endswith("}}"):
            return True
        for item in self.never_mask:
            if item in low:
                return True
        return False

    def _token_for(self, kind: str, value: str) -> str:
        existing = self._val_to_token.get(value)
        if existing:
            return existing
        digest = hashlib.sha256(f"{kind}:{value}".encode("utf-8")).hexdigest()[:8]
        token = f"{{{{{kind}_{digest}}}}}"
        self._val_to_token[value] = token
        self._token_to_val[token] = value
        preview = (value[:3] + "…" + value[-2:]) if len(value) > 8 else (value[:2] + "…")
        self._records.append(
            {
                "kind": kind,
                "placeholder": token,
                "length": len(value),
                "preview": preview,
            }
        )
        return token

    def mask(self, text: str) -> tuple[str, list[dict[str, Any]]]:
        if not self.enabled or not text:
            return text, []
        try:
            rules: list[tuple[str, re.Pattern[str]]] = []
            if self.mask_secrets:
                rules.extend(_SECRET_RULES)
            if self.mask_pii:
                rules.extend(_PII_RULES)
            rules.extend(self.custom_rules)

            masked = text
            for kind, pattern in rules:
                def _repl(match: re.Match[str], _kind: str = kind) -> str:
                    if match.lastindex and match.lastindex >= 2:
                        prefix, val = match.group(1), match.group(2)
                        if self._is_excluded(val, _kind):
                            return match.group(0)
                        return prefix + self._token_for(_kind, val)
                    val = match.group(0)
                    if self._is_excluded(val, _kind):
                        return val
                    return self._token_for(_kind, val)

                masked = pattern.sub(_repl, masked)
            return masked, list(self._records)
        except Exception as exc:  # noqa: BLE001
            if self.fail_closed:
                raise PrivacyMaskingError(f"隐私过滤执行失败（Fail-Closed 已阻断请求）：{exc}") from exc
            return text, []

    def unmask(self, text: str) -> str:
        if not text or not self._token_to_val:
            return text
        out = text
        for token, original in self._token_to_val.items():
            out = out.replace(token, original)
        return out


async def probe_magpie_gateway(cfg: dict[str, Any]) -> dict[str, Any]:
    """探测 Magpie 转发网关连通性与可用模型目录。"""
    norm = normalize_magpie_config(cfg, existing=cfg)
    gateway_url = norm["gateway_url"].rstrip("/")
    pm = norm["privacy_masking"]
    headers: dict[str, str] = {}
    if norm.get("gateway_key"):
        headers["Authorization"] = f"Bearer {norm['gateway_key']}"

    t0 = time.perf_counter()
    reachable = False
    status_code = 0
    models: list[str] = []
    error = ""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{gateway_url}/models", headers=headers)
        status_code = resp.status_code
        if resp.status_code == 200:
            reachable = True
            body = resp.json()
            data = body.get("data") if isinstance(body, dict) else []
            if isinstance(data, list):
                models = [str(m.get("id")) for m in data if isinstance(m, dict) and m.get("id")][:60]
        elif resp.status_code == 401:
            error = "网关鉴权失败（401）：请检查 Magpie Gateway Key 是否已启用"
        else:
            error = f"网关返回 HTTP {resp.status_code}"
    except httpx.HTTPError as exc:
        error = f"无法连接 Magpie 网关（{type(exc).__name__}）"

    latency_ms = round((time.perf_counter() - t0) * 1000, 1)
    return {
        "enabled": norm["enabled"],
        "reachable": reachable,
        "status_code": status_code,
        "latency_ms": latency_ms,
        "gateway_url": gateway_url,
        "web_ui_url": norm["web_ui_url"],
        "routing_group": norm["routing_group"],
        "model_count": len(models),
        "models": models,
        "privacy_masking_enabled": bool(pm["enabled"]),
        "fail_closed": bool(pm["fail_closed"]),
        "telemetry_opt_out": bool(norm.get("telemetry_opt_out", True)),
        "error": error,
    }
