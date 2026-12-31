"""RBAC：角色映射与后端强制。

门户/OIDC 组 → 平台角色映射在此集中定义。前端传入的任何角色都不可信，
所有授权判定都在服务端基于会话中的 user + 数据库角色完成。
"""
from __future__ import annotations

from fastapi import Depends, HTTPException, status
from sqlalchemy.orm import Session

from .db import get_db
from .models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_STUDENT,
    ROLE_TA,
    User,
)
from .security import current_user, roles_of

# 门户/OIDC 组名 → 平台角色。第一个匹配到的组按优先级授予角色。
GROUP_ROLE_MAP: dict[str, str] = {
    "bioinfo-admin": ROLE_ADMIN,
    "bioinfo-instructor": ROLE_INSTRUCTOR,
    "bioinfo-teacher": ROLE_INSTRUCTOR,
    "bioinfo-ta": ROLE_TA,
    "bioinfo-assistant": ROLE_TA,
    "bioinfo-student": ROLE_STUDENT,
    # 复用既有实验室组，便于统一身份
    "lab-admin": ROLE_ADMIN,
    "lab-teacher": ROLE_INSTRUCTOR,
    "lab-student": ROLE_STUDENT,
}

# 角色权限等级（越大权限越高）
ROLE_LEVEL: dict[str, int] = {
    ROLE_STUDENT: 1,
    ROLE_TA: 2,
    ROLE_INSTRUCTOR: 3,
    ROLE_ADMIN: 4,
}

TEACHING_ROLES = {ROLE_INSTRUCTOR, ROLE_TA, ROLE_ADMIN}


def roles_from_claims(claims: dict) -> list[str]:
    """从 OIDC claims（groups / roles）解析平台角色。"""
    raw: list[str] = []
    for key in ("groups", "roles", "group"):
        value = claims.get(key)
        if isinstance(value, str):
            raw.append(value)
        elif isinstance(value, (list, tuple)):
            raw.extend(str(v) for v in value)
    mapped: list[str] = []
    for group in raw:
        role = GROUP_ROLE_MAP.get(group.strip())
        if role and role not in mapped:
            mapped.append(role)
    return mapped


def effective_roles(db: Session, user: User) -> list[str]:
    roles = roles_of(db, user)
    if not roles:
        roles = [user.primary_role or ROLE_STUDENT]
    return roles


def has_role(db: Session, user: User, *allowed: str) -> bool:
    return any(r in allowed for r in effective_roles(db, user))


def require_roles(*allowed: str):
    """依赖：要求当前用户具备指定角色之一。"""

    def _dep(user: User = Depends(current_user), db: Session = Depends(get_db)) -> User:
        if not has_role(db, user, *allowed):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="权限不足")
        return user

    return _dep


require_admin = require_roles(ROLE_ADMIN)
require_teacher = require_roles(ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA)
require_reviewer = require_roles(ROLE_INSTRUCTOR, ROLE_TA, ROLE_ADMIN)
require_any = require_roles(ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA, ROLE_STUDENT)


def is_admin(db: Session, user: User) -> bool:
    return ROLE_ADMIN in effective_roles(db, user)


def can_review(db: Session, user: User) -> bool:
    return bool(set(effective_roles(db, user)) & TEACHING_ROLES)
