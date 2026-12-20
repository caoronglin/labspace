"""认证路由：门户 OIDC 授权码 + PKCE 登录、服务端会话、登出。"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..config import get_settings
from ..db import get_db
from ..models import ROLE_STUDENT, User, UserProfile
from ..oidc import OidcError, client
from ..rbac import effective_roles, roles_from_claims
from ..security import (
    require_csrf,
    clear_session_cookies,
    create_session,
    current_session,
    current_user,
    revoke_session,
    set_session_cookies,
    sync_roles,
)
from ..workspaces import provision

logger = logging.getLogger("bioinfo.auth")

router = APIRouter(prefix="/api/v1/auth", tags=["认证"])

STATE_COOKIE = "bioinfo_oidc_state"
_SIG_LEN = hashlib.sha256().digest_size


def _sign(payload: dict) -> str:
    settings = get_settings()
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    sig = hmac.new(settings.oidc_state_secret.encode("utf-8"), raw, hashlib.sha256).digest()
    # 不使用分隔符拼接：HMAC 签名字节可能恰好包含 b"." (0x2E)，
    # 用 "." 切分会在约 12% 的情况下切错位置导致校验随机失败。
    return base64.urlsafe_b64encode(raw + sig).decode("ascii")


def _verify(token: str) -> dict | None:
    settings = get_settings()
    try:
        blob = base64.urlsafe_b64decode(token.encode("ascii"))
        if len(blob) <= _SIG_LEN:
            return None
        raw, sig = blob[:-_SIG_LEN], blob[-_SIG_LEN:]
        expect = hmac.new(settings.oidc_state_secret.encode("utf-8"), raw, hashlib.sha256).digest()
        if not hmac.compare_digest(sig, expect):
            return None
        data = json.loads(raw.decode("utf-8"))
    except Exception:
        return None
    if time.time() - float(data.get("ts", 0)) > settings.oidc_state_ttl_seconds:
        return None
    return data


def _entry(request: Request) -> tuple[str, str]:
    """按当前同源入口返回门户 OIDC issuer 与回调地址。

    门户同时可从 LAN 与 Tailscale 访问。若这里固定使用 LAN issuer，
    Tailscale 的会话 Cookie 不会被带到 LAN，用户会被要求重新登录。
    因此只接受运维白名单内的 Host，并在该主机上生成 ``/oidc`` 与
    ``/apps/bioinfo/api/v1/auth/callback``；非法 Host 回落到配置值。
    """
    from urllib.parse import urlsplit

    settings = get_settings()
    allowed = {h.strip().lower() for h in settings.oidc_allowed_hosts.split(',') if h.strip()}
    configured_host = (urlsplit(settings.oidc_issuer).hostname or '').lower()
    if configured_host:
        allowed.add(configured_host)
    forwarded = request.headers.get('x-forwarded-host') or request.headers.get('host') or ''
    host = forwarded.split(',')[0].strip().lower()
    hostname = host.split(':')[0]
    if hostname not in allowed:
        return settings.oidc_issuer, settings.oidc_redirect_uri
    proto = request.headers.get('x-forwarded-proto', 'http').split(',')[0].strip().lower()
    if proto not in {'http', 'https'}:
        proto = 'http'
    base = f'{proto}://{hostname}'
    return base + '/oidc', base + '/apps/bioinfo/api/v1/auth/callback'


def _upsert_user(db: Session, claims: dict[str, Any], userinfo: dict[str, Any]) -> User:
    settings = get_settings()
    external_id = str(claims.get("sub") or userinfo.get("sub") or "").strip()
    if not external_id:
        raise OidcError("OIDC 响应缺少 sub")
    username = str(userinfo.get("preferred_username") or userinfo.get("name") or claims.get("preferred_username") or external_id)
    display = str(userinfo.get("name") or claims.get("name") or username)
    email = userinfo.get("email") or claims.get("email")
    avatar = userinfo.get("picture") or claims.get("picture")

    user = db.scalar(select(User).where(User.external_id == external_id))
    if user is None:
        user = User(external_id=external_id, username=username, display_name=display)
        db.add(user)
    user.username = username
    user.display_name = display or username
    user.email = email
    user.avatar = avatar
    user.last_login_at = __import__("datetime").datetime.now(__import__("datetime").timezone.utc)
    db.commit()

    roles = roles_from_claims({**claims, **userinfo})
    if not roles:
        roles = [ROLE_STUDENT]
    user.source_roles = roles
    user.primary_role = max(roles, key=lambda r: ["student", "teaching_assistant", "instructor", "administrator"].index(r))
    db.commit()

    sync_roles(db, user, roles)
    if db.query(UserProfile).filter(UserProfile.user_id == user.id).one_or_none() is None:
        db.add(UserProfile(user_id=user.id))
        db.commit()

    # 首次登录自动创建工作区
    provision(db, user)
    return user


def _safe_redirect_target(raw: str | None) -> str:
    """只允许站内相对路径，拒绝协议相对地址、反斜杠与 ASCII 控制字符（防开放重定向与头注入）。"""
    target = (raw or "/").strip()
    if (
        not target.startswith("/")
        or target.startswith("//")
        or any(ch == "\\" or ord(ch) < 32 or ord(ch) == 127 for ch in target)
    ):
        return "/"
    return target[:2048]


@router.get("/login")
def login(request: Request, redirect: str | None = None, back: str | None = None) -> Response:
    settings = get_settings()
    state = secrets.token_urlsafe(24)
    verifier, challenge = client.make_pkce()
    issuer, redirect_uri = _entry(request)
    target = _safe_redirect_target(redirect or back)
    payload = {
        "state": state,
        "verifier": verifier,
        "redirect": target,
        "issuer": issuer,
        "redirect_uri": redirect_uri,
        "ts": time.time(),
    }
    url = client.build_authorization_url(state, challenge, redirect_uri=redirect_uri, issuer=issuer)
    resp = RedirectResponse(url, status_code=302)
    resp.set_cookie(
        STATE_COOKIE,
        _sign(payload),
        max_age=settings.oidc_state_ttl_seconds,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )
    return resp


@router.get("/callback")
def callback(request: Request, code: str | None = None, state: str | None = None, db: Session = Depends(get_db)) -> Response:
    settings = get_settings()
    raw_state = request.cookies.get(STATE_COOKIE)
    data = _verify(raw_state) if raw_state else None
    if data is None or not code or not state or state != data.get("state"):
        reason = (
            "cookie 缺失" if not raw_state
            else "cookie 签名/有效期校验失败" if data is None
            else "缺少 code" if not code
            else "缺少 state" if not state
            else "state 不匹配"
        )
        logger.warning(
            "OIDC 回调状态校验失败：%s（cookie 长度=%s，state 长度=%s，Cookie 头长度=%s）",
            reason,
            len(raw_state or ""),
            len(state or ""),
            len(request.headers.get("cookie") or ""),
        )
        raise HTTPException(status_code=400, detail="登录状态校验失败，请重新发起登录")
    issuer, redirect_uri = _entry(request)
    issuer = data.get("issuer") or issuer
    redirect_uri = data.get("redirect_uri") or redirect_uri
    try:
        tokens = client.exchange_code(code, data["verifier"], redirect_uri=redirect_uri, issuer=issuer)
        id_token = tokens.get("id_token")
        claims = client.verify_id_token(id_token, issuer=issuer) if id_token else {}
        userinfo = client.fetch_userinfo(tokens["access_token"], issuer=issuer) if tokens.get("access_token") else {}
    except OidcError as exc:
        # OIDC 的原始异常里含 issuer/客户端/令牌片段，抛给学生既没用也泄露内部结构。
        logger.exception("OIDC 校验失败 %s", request.url.path)
        raise HTTPException(
            status_code=502,
            detail="统一身份校验失败，请稍后重试；若持续失败请联系老师",
        ) from exc

    user = _upsert_user(db, claims, userinfo)
    sess, token, csrf = create_session(db, user, request)
    record(db, "auth.login", actor=user, detail={"session": str(sess.id)}, request=request)

    target = data.get("redirect") or "/"
    resp = RedirectResponse(target, status_code=302)
    set_session_cookies(resp, token, csrf)
    resp.delete_cookie(STATE_COOKIE, path="/")
    return resp


@router.post("/logout")
def logout(request: Request, db: Session = Depends(get_db), _: None = Depends(require_csrf)) -> Response:
    revoke_session(db, request)
    resp = JSONResponse({"ok": True})
    clear_session_cookies(resp)
    return resp


@router.get("/me")
def me(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    roles = effective_roles(db, user)
    profile = db.query(UserProfile).filter(UserProfile.user_id == user.id).one_or_none()
    workspace = provision(db, user)
    return {
        "id": str(user.id),
        "username": user.username,
        "displayName": user.display_name,
        "email": user.email,
        "avatar": user.avatar,
        "roles": roles,
        "primaryRole": user.primary_role,
        "status": user.status,
        "workspace": {"slug": workspace.slug, "path": workspace.path},
        "profile": {
            "studentNo": profile.student_no if profile else None,
            "major": profile.major if profile else None,
            "grade": profile.grade if profile else None,
            "institution": profile.institution if profile else None,
            "advisor": profile.advisor if profile else None,
            "bio": profile.bio if profile else None,
        },
    }


@router.get("/csrf")
def csrf(session=Depends(current_session)) -> dict:
    return {"csrfToken": session.csrf_token}
