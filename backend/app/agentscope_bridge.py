"""把 AgentScope 挂成门户 Agent 的**唯一后端**（全线切换）。

设计取舍
--------
前端 `Agent.tsx` 认的是一套固定契约（会话列表 / 新建会话 / 消息列表 /
SSE 五事件），pi 网关时代就是这个形状。切换后端时**不动前端**，在本文件里
把 AgentScope 的数据映射成同一形状；这样回滚只是把开关调回 ``pi``。

多用户：AgentScope 的 credential 与 agent 都是按 user_id 存的。首次使用的用户
没有 agent，需要按平台模型配置自动配一个（``ensure_agent``），否则每个新用户
都要管理员手工 create，实际不可用。
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

# 刻意**不**重导出 adapter 的 chat/stream/list_sessions 等同名符号：
# 两个模块暴露同名函数时，调用方无法判断用的是哪一个。这里统一走 adapter.xxx。
from . import agentscope_adapter as adapter
from .agentscope_adapter import RPC_TIMEOUT, build_headers, list_credentials
from .config import settings

log = logging.getLogger("labspace.agentscope.bridge")

# 平台默认模型：取自门户 Agent 配置（管理员可改），没有就用环境默认值。
DEFAULT_MODEL = "MiniMax-M3.1-Flash"


def _model_config(credential_id: str, model: str) -> dict[str, Any]:
    return {
        "type": "openai_credential",
        "credential_id": credential_id,
        "model": model,
        "model_class": "openai_chat",
        "parameters": {},
    }


async def _create_credential(user_sub: str, model_cfg: dict[str, Any], name: str = "门户平台模型") -> str:
    payload = {
        "data": {
            "type": "openai_credential",
            "name": name,
            "api_key": model_cfg.get("api_key", ""),
            "base_url": model_cfg.get("base_url", ""),
        }
    }
    async with httpx.AsyncClient(timeout=RPC_TIMEOUT) as client:
        resp = await client.post(
            f"{settings.agentscope_base}/credential/", json=payload, headers=build_headers(user_sub)
        )
    if resp.status_code >= 400:
        raise RuntimeError(f"创建模型凭据失败（{resp.status_code}）")
    return str(resp.json().get("credential_id") or "")


async def update_credential(user_sub: str, cid: str, cfg: dict[str, Any], name: str) -> None:
    payload = {"data": {"type": "openai_credential", "name": name, "api_key": cfg.get("api_key", ""), "base_url": cfg.get("base_url", "")}}
    async with httpx.AsyncClient(timeout=RPC_TIMEOUT) as client:
        resp = await client.patch(f"{settings.agentscope_base}/credential/{cid}", json=payload, headers=build_headers(user_sub))
    if resp.status_code >= 400:
        raise RuntimeError(f"更新模型凭据失败（{resp.status_code}）")


async def own_agent_record(user_sub: str) -> dict[str, Any] | None:
    data = await adapter.list_agents(user_sub)
    records = data if isinstance(data, list) else data.get("agents") or data.get("items") or []
    return next((r for r in records if isinstance(r, dict) and r.get("user_id") == user_sub and r.get("editable") is not False), None)


async def update_own_agent(user_sub: str, aid: str, name: str, prompt: str) -> None:
    async with httpx.AsyncClient(timeout=RPC_TIMEOUT) as client:
        resp = await client.patch(f"{settings.agentscope_base}/agent/{aid}", json={"name": name, "system_prompt": prompt}, headers=build_headers(user_sub))
    if resp.status_code >= 400:
        raise RuntimeError(f"更新科研助手失败（{resp.status_code}）")
    invalidate(user_sub)


async def ensure_agent(user_sub: str, model_cfg: dict[str, Any] | None = None, *, allow_no_platform: bool = False) -> tuple[str, str, str]:
    """Resolve the owner's agent; never select a shared teacher-visible agent or custom credential as the platform default."""
    first = await own_agent_record(user_sub)
    cfg = model_cfg or {}
    model_name = cfg.get("model") or settings.agent_default_model or DEFAULT_MODEL
    credential = ""
    cred_name = str(cfg.get("credential_name") or "门户平台模型")
    if cfg.get("api_key") and cfg.get("base_url"):
        for item in await list_credentials(user_sub):
            data = item.get("data") or {}
            if item.get("user_id") != user_sub or data.get("name") != cred_name:
                continue
            credential = str(item.get("id") or item.get("credential_id") or "")
            if credential and (data.get("base_url") != cfg["base_url"] or data.get("api_key") != cfg["api_key"]):
                await update_credential(user_sub, credential, cfg, cred_name)
            if credential:
                break
        if not credential:
            credential = await _create_credential(user_sub, cfg, name=cred_name)
    if first:
        return str(first.get("id") or ""), model_name, credential
    if not credential and not allow_no_platform:
        raise RuntimeError("未配置平台模型，请添加自建 API")
    payload = {"name": "D509 科研助手", "system_prompt": "你是 D509 实验室门户的科研助手，用中文简洁回答；引用数据时说明来源。"}
    async with httpx.AsyncClient(timeout=RPC_TIMEOUT) as client:
        resp = await client.post(f"{settings.agentscope_base}/agent/", json=payload, headers=build_headers(user_sub))
    if resp.status_code >= 400:
        raise RuntimeError(f"创建助手失败（{resp.status_code}）")
    aid = str(resp.json().get("agent_id") or "")
    if not aid:
        raise RuntimeError("助手服务未返回助手 ID")
    return aid, model_name, credential


async def resolved_agent(user_sub: str, model_cfg: dict[str, Any] | None = None, *, allow_no_platform: bool = False) -> tuple[str, str, str]:
    """Bounded cache; config changes invalidate the lookup, not native session history."""
    import time
    import hashlib
    cfg = model_cfg or {}
    signature = hashlib.sha256(str((cfg.get("base_url"), cfg.get("api_key"), cfg.get("model"), cfg.get("credential_name"))).encode()).hexdigest()
    now = time.monotonic()
    cached = _AGENT_CACHE.get(user_sub)
    if cached and cached[0] == signature and now - cached[1] < 60:
        return cached[2]
    value = await ensure_agent(user_sub, model_cfg, allow_no_platform=allow_no_platform)
    if len(_AGENT_CACHE) >= 1024:
        _AGENT_CACHE.pop(next(iter(_AGENT_CACHE)))
    _AGENT_CACHE[user_sub] = (signature, now, value)
    return value


_AGENT_CACHE: dict[str, tuple[str, float, tuple[str, str, str]]] = {}


def invalidate(user_sub: str) -> None:
    _AGENT_CACHE.pop(user_sub, None)


# --------------------------------------------------------------- 形状映射


def map_session(raw: dict[str, Any], model: str) -> dict[str, Any]:
    """AgentScope 的 session 记录 → 门户前端认的 session 形状。

    列表接口返回的每一项是 ``{"session": {...}, ...}``，真正字段在里层；
    这里先解包再映射，否则前端拿到的 id 恒为空。
    """
    nested = raw.get("session")
    inner: dict[str, Any] = nested if isinstance(nested, dict) else raw
    raw_cfg = inner.get("config")
    cfg: dict[str, Any] = raw_cfg if isinstance(raw_cfg, dict) else {}
    session_id = str(inner.get("id") or inner.get("session_id") or "")
    return {
        "id": session_id,
        "title": cfg.get("name") or inner.get("name") or "新会话",
        "model": model,
        "status": "running" if inner.get("is_running") else "idle",
        "message_count": int(inner.get("message_count") or 0),
        "tokens_in": int(inner.get("input_tokens") or 0),
        "tokens_out": int(inner.get("output_tokens") or 0),
        "created_at": inner.get("created_at"),
        "updated_at": inner.get("updated_at") or inner.get("created_at"),
    }


def map_message(raw: dict[str, Any]) -> dict[str, Any]:
    parts = [c.get("text") for c in (raw.get("content") or []) if isinstance(c, dict) and c.get("text")]
    err = raw.get("error") or {}
    return {
        "id": str(raw.get("id") or ""),
        "role": str(raw.get("role") or "assistant"),
        "content": "\n".join(p for p in parts if p) or (err.get("message") or ""),
        "meta": raw.get("metadata") or {},
        "created_at": raw.get("created_at"),
    }


__all__ = [
    "ensure_agent",
    "invalidate",
    "map_message",
    "map_session",
    "resolved_agent",
]
