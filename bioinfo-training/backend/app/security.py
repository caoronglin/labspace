"""认证会话、CSRF、密码学工具。

设计要点：
- Cookie 中只保存随机 token（服务端会话表 user_sessions 保存状态），支持登出、过期、空闲超时。
- CSRF 采用双提交：csrf_token 同时写 Cookie（非 HttpOnly）与服务端会话记录，写操作需带 X-CSRF-Token 头。
- 用户身份来自门户 OIDC，外部标识使用稳定的 sub；邮箱只作展示。
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import get_settings
from .db import get_db
from .models import User, UserRole, UserSession


def utcnow() -> datetime:
    return datetime.now(UTC)


def new_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a, b)


# ------------------------------------------------------------------ 会话

def create_session(db: Session, user: User, request: Request) -> tuple[UserSession, str, str]:
    """创建服务端会话，返回 (session, 明文 token, csrf token)。"""
    settings = get_settings()
    token = new_token()
    csrf = secrets.token_urlsafe(24)
    now = utcnow()
    sess = UserSession(
        user_id=user.id,
        token_hash=hash_token(token),
        csrf_token=csrf,
        expires_at=now + timedelta(minutes=settings.session_ttl_minutes),
        last_seen_at=now,
        ip_address=request.client.host if request.client else None,
        user_agent=(request.headers.get("user-agent") or "")[:512],
        is_active=True,
    )
    db.add(sess)
    db.commit()
    db.refresh(sess)
    return sess, token, csrf


def set_session_cookies(response: Response, token: str, csrf: str) -> None:
    settings = get_settings()
    max_age = settings.session_ttl_minutes * 60
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=max_age,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
    )
    response.set_cookie(
        settings.csrf_cookie_name,
        csrf,
        max_age=max_age,
        httponly=False,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
    )


def clear_session_cookies(response: Response) -> None:
    settings = get_settings()
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.delete_cookie(settings.csrf_cookie_name, path="/")


def _read_session(db: Session, request: Request) -> UserSession | None:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    sess = db.scalar(
        select(UserSession).where(UserSession.token_hash == hash_token(token), UserSession.is_active.is_(True))
    )
    if sess is None:
        return None
    now = utcnow()
    if sess.expires_at < now:
        sess.is_active = False
        db.commit()
        return None
    idle_limit = timedelta(minutes=settings.session_idle_minutes)
    if now - sess.last_seen_at > idle_limit:
        sess.is_active = False
        db.commit()
        return None
    sess.last_seen_at = now
    return sess


def current_user(
    request: Request, db: Session = Depends(get_db)
) -> User:
    sess = _read_session(db, request)
    if sess is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登录或会话已过期")
    user = db.get(User, sess.user_id)
    if user is None or user.status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="账号不可用")
    db.commit()
    return user


def current_session(request: Request, db: Session = Depends(get_db)) -> UserSession:
    sess = _read_session(db, request)
    if sess is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="未登录或会话已过期")
    return sess


def optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    sess = _read_session(db, request)
    if sess is None:
        return None
    return db.get(User, sess.user_id)


# ------------------------------------------------------------------ CSRF

def require_csrf(request: Request, session: UserSession = Depends(current_session)) -> None:
    settings = get_settings()
    origin = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin:
        allowed = {o.strip().rstrip("/") for o in (getattr(settings, "cors_origins", None) or []) if o.strip()}
        host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
        if host:
            allowed.update({f"http://{host}", f"https://{host}"})
        if allowed and origin not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="来源不被允许")
    header = request.headers.get(settings.csrf_header_name)
    if not header or not constant_time_equals(header, session.csrf_token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF 校验失败")


def revoke_session(db: Session, request: Request) -> bool:
    settings = get_settings()
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return False
    sess = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
    if sess is None:
        return False
    sess.is_active = False
    db.commit()
    return True


def roles_of(db: Session, user: User) -> list[str]:
    rows = db.scalars(select(UserRole).where(UserRole.user_id == user.id)).all()
    return sorted({r.role for r in rows})


def sync_roles(db: Session, user: User, roles: list[str]) -> None:
    """用 OIDC 组映射出的角色覆盖用户角色（管理员在后台手工授予的额外角色保留）。

    注意：granted_by="casdoor" 的角色完全由身份提供方决定 —— 组被移除时必须同步删除，
    否则在门户撤销管理员组后，用户在本平台仍然是管理员。
    """
    existing = {r.role: r for r in db.scalars(select(UserRole).where(UserRole.user_id == user.id)).all()}
    wanted = {str(r) for r in roles}
    if not wanted:
        # 没有映射到任何组：只清理 OIDC 来源的角色，手工授予的保留
        for role, row in existing.items():
            if row.granted_by == "casdoor":
                db.delete(row)
        db.commit()
        return
    for role in wanted:
        if role not in existing:
            db.add(UserRole(user_id=user.id, role=role, granted_by="casdoor"))
    # 回收 OIDC 来源但已不在组里的角色
    for role, row in existing.items():
        if row.granted_by == "casdoor" and role not in wanted:
            db.delete(row)
    db.commit()
