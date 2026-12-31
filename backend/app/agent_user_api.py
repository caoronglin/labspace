"""Account-scoped transport for native AgentScope OpenAI-compatible credentials.

The native engine gets an opaque, revocable bearer credential, not the user's provider key.
Each request revalidates DNS and connects to the validated numeric address with original TLS SNI.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import socket
import time
from collections import OrderedDict, deque
from typing import Any
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import HTTPException, Request
from fastapi.responses import Response, StreamingResponse
from starlette.background import BackgroundTask

from . import db
from .config import settings

MAX_REQUEST = 2 * 1024 * 1024
MAX_RESPONSE = 16 * 1024 * 1024
MAX_TOKENS = 32768
PREFIX = "enc:v1:"
RELAY_CREDENTIAL_PREFIX = "portal-myapi-v2:"
RELAY_BASE = "http://backend:8080/api/agent/internal/model-relay"
MAX_CALLS_PER_MINUTE = 90
MAX_INFLIGHT = 4
MAX_GLOBAL_INFLIGHT = 32


def _secret(domain: bytes) -> bytes:
    secret = os.getenv("LABSPACE_AGENT_USER_API_SECRET") or settings.session_secret
    if not secret or len(secret) < 24:
        raise HTTPException(503, "自建 API 加密密钥未配置，请联系管理员")
    return hmac.new(secret.encode(), b"labspace-user-api/" + domain, hashlib.sha256).digest()


def _aad(user_id: str, api_id: str) -> bytes:
    return (user_id + "\0" + api_id).encode()


def seal_key(value: str, user_id: str, api_id: str) -> str:
    if not value:
        return ""
    nonce = os.urandom(12)
    encrypted = AESGCM(_secret(b"aes-gcm")).encrypt(nonce, value.encode(), _aad(user_id, api_id))
    return PREFIX + base64.urlsafe_b64encode(nonce + encrypted).decode()


def open_key(value: str, user_id: str, api_id: str) -> str:
    if not value.startswith(PREFIX):
        return value  # existing installations are migrated only on authorized use
    try:
        raw = base64.urlsafe_b64decode(value[len(PREFIX):])
        return AESGCM(_secret(b"aes-gcm")).decrypt(raw[:12], raw[12:], _aad(user_id, api_id)).decode()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(503, "无法解密该 API 密钥，请重新填写或联系管理员") from None


def row_key(row: dict[str, Any]) -> str:
    stored = str(row.get("api_key") or "")
    uid, aid = str(row["user_id"]), str(row["id"])
    key = open_key(stored, uid, aid)
    if stored and not stored.startswith(PREFIX):
        encrypted = seal_key(key, uid, aid)
        db.execute("UPDATE labspace.agent_user_apis SET api_key=%s WHERE id=%s AND user_id=%s AND api_key=%s",
                   (encrypted, aid, uid, stored))
    return key


def relay_token(user_id: str, api_id: str) -> str:
    return hmac.new(_secret(b"relay-token"), _aad(user_id, api_id), hashlib.sha256).hexdigest()


def _origin(parts) -> str:
    host = parts.hostname or ""
    return f"{parts.scheme}://{('['+host+']') if ':' in host else host}" + (f":{parts.port}" if parts.port and parts.port != (443 if parts.scheme == "https" else 80) else "")


def _private_approved(parts) -> bool:
    allowed = {v.strip().rstrip("/").lower() for v in os.getenv("LABSPACE_AGENT_USER_API_ALLOWED_ORIGINS", "").split(",") if v.strip()}
    return _origin(parts).lower() in allowed


def _address_allowed(address: ipaddress.IPv4Address | ipaddress.IPv6Address, approved: bool) -> bool:
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    if isinstance(address, ipaddress.IPv6Address) and (address.teredo or address.sixtofour):
        return False
    if address.is_multicast or address.is_unspecified or address.is_loopback or address.is_link_local or address.is_reserved:
        return False
    if address.is_global:
        return True
    # Exact administrator-approved RFC1918 or IPv6 ULA origin, never link-local metadata etc.
    private = tuple(ipaddress.ip_network(v) for v in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7"))
    return approved and any(address.version == n.version and address in n for n in private)


def normalize_base(value: str) -> str:
    raw = value.strip().rstrip("/")
    try:
        parts = urlsplit(raw)
        if len(raw) > 500 or any(c.isspace() or ord(c) < 32 for c in raw) or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
            raise ValueError
        if parts.scheme not in ("http", "https") or parts.port == 0 or not re.fullmatch(r"[A-Za-z0-9.:-]+", parts.hostname):
            raise ValueError
        if not re.fullmatch(r"[/A-Za-z0-9._~-]*", parts.path) or any(p in (".", "..") for p in parts.path.split("/")):
            raise ValueError
        approved = _private_approved(parts)
        if parts.scheme != "https" and not approved:
            raise ValueError
        hostname = parts.hostname.rstrip(".")
        if hostname.lower() in {"localhost", "backend", "agentscope", "qdrant", "magpie", "postgres", "redis"} or hostname.lower().endswith(".localhost"):
            raise ValueError
        try:
            address = ipaddress.ip_address(hostname)
        except ValueError:
            if not approved and ("." not in hostname or hostname.lower().endswith((".local", ".internal", ".lan", ".onion"))):
                raise ValueError
        else:
            if not _address_allowed(address, approved):
                raise ValueError
        path = parts.path.removesuffix("/chat/completions").rstrip("/")
        return _origin(parts) + path
    except (ValueError, TypeError):
        raise HTTPException(400, "请填写合法的 HTTPS 模型地址；内网服务需管理员批准，禁止回环、查询参数或用户名密码") from None


async def pinned_target(base: str) -> tuple[httpx.URL, str, str]:
    url = httpx.URL(normalize_base(base) + "/chat/completions")
    host = url.host
    parts = urlsplit(str(url))
    approved = _private_approved(parts)
    port = url.port or (443 if url.scheme == "https" else 80)
    try:
        resolved = await asyncio.wait_for(asyncio.to_thread(socket.getaddrinfo, host, port, socket.AF_UNSPEC, socket.SOCK_STREAM), timeout=5)
        addresses = list(dict.fromkeys(ipaddress.ip_address(item[4][0]) for item in resolved))
    except (OSError, ValueError, TimeoutError):
        raise HTTPException(502, "模型服务域名无法解析") from None
    if not addresses or any(not _address_allowed(addr, approved) for addr in addresses):
        raise HTTPException(400, "模型地址解析到禁止访问的网络")
    # No second DNS lookup, no configured forward proxy, no redirects.
    authority = ("[" + host + "]") if ":" in host else host
    if url.port is not None:
        authority += f":{url.port}"
    return url.copy_with(host=str(addresses[0])), authority, host


_usage: OrderedDict[str, deque[float]] = OrderedDict()
_active: dict[str, int] = {}
_lock = asyncio.Lock()


async def acquire(uid: str, *, testing: bool = False) -> None:
    key = uid + (":test" if testing else ":relay")
    now = time.monotonic()
    async with _lock:
        for old in list(_usage):
            if _usage[old] and now - _usage[old][-1] >= 60:
                del _usage[old]
        if key not in _usage and len(_usage) >= 4096:
            raise HTTPException(429, "模型接入服务繁忙")
        calls = _usage.setdefault(key, deque())
        while calls and now - calls[0] >= 60:
            calls.popleft()
        if len(calls) >= (5 if testing else MAX_CALLS_PER_MINUTE) or _active.get(uid, 0) >= MAX_INFLIGHT or sum(_active.values()) >= MAX_GLOBAL_INFLIGHT:
            raise HTTPException(429, "模型接入调用过于频繁，请稍后重试")
        calls.append(now)
        _active[uid] = _active.get(uid, 0) + 1


async def release(uid: str) -> None:
    async with _lock:
        count = _active.get(uid, 1) - 1
        if count:
            _active[uid] = count
        else:
            _active.pop(uid, None)


async def request_payload(request: Request) -> dict[str, Any]:
    size = 0
    chunks = []
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_REQUEST:
            raise HTTPException(413, "模型请求超过 2 MiB")
        chunks.append(chunk)
    try:
        payload = json.loads(b"".join(chunks))
    except (ValueError, UnicodeError):
        raise HTTPException(400, "无效的模型请求") from None
    if not isinstance(payload, dict):
        raise HTTPException(400, "无效的模型请求")
    return payload


def validate_payload(payload: dict[str, Any], model: str) -> dict[str, Any]:
    if payload.get("model") != model or not isinstance(payload.get("messages"), list) or not payload["messages"]:
        raise HTTPException(400, "会话模型与当前自建 API 不匹配，请新建会话")
    result = dict(payload)
    if result.get("n", 1) != 1:
        raise HTTPException(400, "每轮仅允许生成一个答复")
    for field in ("max_tokens", "max_completion_tokens"):
        if field in result and (type(result[field]) is not int or not 1 <= result[field] <= MAX_TOKENS):
            raise HTTPException(400, "模型输出 token 限额超出允许范围")
    if not any(k in result for k in ("max_tokens", "max_completion_tokens")):
        result["max_tokens"] = 8192
    return result


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=httpx.Timeout(120, connect=8), trust_env=False, follow_redirects=False)


async def _open(row: dict[str, Any], payload: dict[str, Any]) -> tuple[httpx.AsyncClient, httpx.Response]:
    url, authority, hostname = await pinned_target(str(row["base_url"]))
    key = await asyncio.to_thread(row_key, row)
    headers = {"Host": authority, "Accept-Encoding": "identity", "Content-Type": "application/json", "Accept": "text/event-stream, application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    client = _client()
    try:
        req = client.build_request("POST", url, headers=headers, json=validate_payload(payload, str(row["model"])), extensions={"sni_hostname": hostname})
        response = await client.send(req, stream=True)
        if response.status_code != 200:
            code = response.status_code
            await response.aclose()
            raise HTTPException(502, f"模型服务拒绝请求（HTTP {code}）")
        if response.headers.get("content-encoding", "identity").lower() != "identity":
            await response.aclose()
            raise HTTPException(502, "模型响应使用了不支持的压缩编码")
        return client, response
    except BaseException:
        await client.aclose()
        raise


async def require_model_relay(api_id: str, request: Request) -> dict[str, Any]:
    if not re.fullmatch(r"[a-f0-9]{32}", api_id):
        raise HTTPException(401, "无效的模型凭据")
    auth = request.headers.get("authorization", "")
    if not re.fullmatch(r"Bearer [a-f0-9]{64}", auth):
        raise HTTPException(401, "无效的模型凭据")
    rows = await asyncio.to_thread(db.query, "SELECT * FROM labspace.agent_user_apis WHERE id=%s", (api_id,))
    if not rows or not hmac.compare_digest(auth[7:], relay_token(str(rows[0]["user_id"]), api_id)):
        raise HTTPException(401, "无效的模型凭据")
    # A deactivated user must not keep a previously scheduled or leaked relay token alive.
    from . import accounts
    try:
        active = await asyncio.to_thread(accounts._query, 'SELECT id FROM public."user" WHERE owner=%s AND id=%s AND is_deleted=false AND is_forbidden=false', (accounts.OWNER, str(rows[0]["user_id"])))
    except Exception:
        raise HTTPException(503, "账号状态暂不可核验，未调用模型") from None
    if not active:
        raise HTTPException(401, "模型凭据所属账号已不可用")
    return dict(rows[0])


async def forward(row: dict[str, Any], payload: dict[str, Any], *, testing: bool = False) -> Response:
    uid = str(row["user_id"])
    await acquire(uid, testing=testing)
    try:
        client, resp = await _open(row, payload)
    except HTTPException:
        await release(uid)
        raise
    except BaseException as exc:
        await release(uid)
        if isinstance(exc, httpx.HTTPError):
            raise HTTPException(502, "模型连接失败或超时") from None
        raise
    closed = False
    async def close():
        nonlocal closed
        if not closed:
            closed = True
            try:
                await resp.aclose()
                await client.aclose()
            finally:
                await release(uid)
    async def chunks():
        total = 0
        try:
            async with asyncio.timeout(180):
                async for chunk in resp.aiter_raw():
                    total += len(chunk)
                    if total > MAX_RESPONSE:
                        raise HTTPException(502, "模型响应超过大小限制")
                    yield chunk
        finally:
            await close()
    content_type = resp.headers.get("content-type", "").split(";")[0].lower()
    if payload.get("stream") is True and content_type == "text/event-stream":
        return StreamingResponse(chunks(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"}, background=BackgroundTask(close))
    try:
        content = b"".join([chunk async for chunk in chunks()])
    except (httpx.HTTPError, TimeoutError):
        raise HTTPException(502, "读取模型响应失败") from None
    if content_type != "application/json":
        raise HTTPException(502, "模型服务未返回兼容 JSON/SSE 响应")
    return Response(content, media_type="application/json", headers={"Cache-Control": "no-store"})
