"""细粒度 RBAC 权限注册表与资源级 ACL 引擎。

将原本散落在 /api/me 与各路由里的角色字符串判断收敛为单一数据源：
- 5 级标准角色（lab-guest / lab-student / lab-researcher / lab-teacher / lab-admin / lab-superadmin）
- 100% 兼容存量课题组角色别名（lab-postdoc / lab-phd / lab-master / lab-undergrad -> lab-researcher）
- 细粒度 `domain:action` 能力域校验（require_permission）
- 资源级 ACL（所有者 / 显式共享名单 / 管理员越权审计隔离）
"""
from __future__ import annotations

from typing import Any, Callable, Iterable

from fastapi import Depends, HTTPException

from .config import settings
from .security import require_user

# 存量细碎学段角色自动映射为标准科研员角色，降低账号管理复杂度且保持向后兼容
ROLE_ALIASES: dict[str, str] = {
    "lab-postdoc": "lab-researcher",
    "lab-phd": "lab-researcher",
    "lab-master": "lab-researcher",
    "lab-undergrad": "lab-researcher",
}

ROLE_PERMISSIONS: dict[str, set[str]] = {
    "lab-guest": {
        "knowledge:read",
        "bioinfo:learn",
    },
    "lab-student": {
        "files:personal",
        "files:read",
        "files:write",
        "files:delete",
        "files:dedup",
        "files:encrypt",
        "files:decrypt",
        "biotools:run",
        "biotools:queue",
        "bioinfo:learn",
        "agent:use",
        "knowledge:read",
        "workbench:use",
    },
    "lab-researcher": {
        "files:personal",
        "files:read",
        "files:write",
        "files:delete",
        "files:dedup",
        "files:encrypt",
        "files:decrypt",
        "files:share",
        "biotools:run",
        "biotools:queue",
        "bioinfo:learn",
        "agent:use",
        "knowledge:read",
        "workbench:use",
        "workbench:dispatch",
    },
    "lab-teacher": {
        "files:personal",
        "files:read",
        "files:write",
        "files:delete",
        "files:dedup",
        "files:encrypt",
        "files:decrypt",
        "files:share",
        "biotools:run",
        "biotools:queue",
        "bioinfo:learn",
        "bioinfo:teach",
        "agent:use",
        "agent:readonly_cross_user",
        "knowledge:read",
        "workbench:use",
        "workbench:dispatch",
        "teacher:research",
        "teacher:meetings",
        "storage:stats",
    },
    "lab-admin": {
        "files:personal",
        "files:read",
        "files:write",
        "files:delete",
        "files:dedup",
        "files:encrypt",
        "files:decrypt",
        "files:share",
        "biotools:run",
        "biotools:queue",
        "bioinfo:learn",
        "agent:use",
        "agent:readonly_cross_user",
        "knowledge:read",
        "workbench:use",
        "workbench:dispatch",
        "storage:stats",
        "storage:gc",
        "admin:users",
        "admin:announcements",
        "admin:agent",
        "admin:backups:read",
        "admin:audit",
    },
    "lab-superadmin": {
        "files:personal",
        "files:read",
        "files:write",
        "files:delete",
        "files:dedup",
        "files:encrypt",
        "files:decrypt",
        "files:share",
        "biotools:run",
        "biotools:queue",
        "bioinfo:learn",
        "bioinfo:teach",
        "agent:use",
        "agent:readonly_cross_user",
        "knowledge:read",
        "workbench:use",
        "workbench:dispatch",
        "storage:stats",
        "storage:gc",
        "admin:users",
        "admin:announcements",
        "admin:agent",
        "admin:backups:read",
        "admin:backups:delete",
        "admin:audit",
        "admin:ops",
        "admin:debug",
        "admin:system_config",
    },
}


def normalize_roles(roles: Iterable[str] | None) -> list[str]:
    """将用户角色归一化为标准角色列表，同时保留原始角色。"""
    raw = [str(r).strip().lower() for r in (roles or []) if str(r).strip()]
    out: set[str] = set()
    admin_set = {str(r).lower() for r in settings.admin_roles}
    super_set = {str(r).lower() for r in settings.superadmin_roles}
    teacher_set = {str(r).lower() for r in settings.teacher_roles}

    for r in raw:
        if r in super_set:
            out.add("lab-superadmin")
        if r in admin_set:
            out.add("lab-admin")
        if r in teacher_set:
            out.add("lab-teacher")
        canonical = ROLE_ALIASES.get(r, r)
        if canonical in ROLE_PERMISSIONS:
            out.add(canonical)
    if not out:
        out.add("lab-student")
    return sorted(out)


def effective_permissions(roles: Iterable[str] | None) -> list[str]:
    """根据用户角色集合计算去重排序后的全部细粒度权限。"""
    perms: set[str] = set()
    for role in normalize_roles(roles):
        perms.update(ROLE_PERMISSIONS.get(role, set()))
    return sorted(perms)


def has_permission(user: dict[str, Any] | None, scope: str) -> bool:
    if not user:
        return False
    return scope in effective_permissions(user.get("roles"))


def require_permission(scope: str) -> Callable[..., Any]:
    """FastAPI 依赖：要求当前登录用户具备指定 `domain:action` 细粒度权限。"""

    async def _dep(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
        if not has_permission(user, scope):
            raise HTTPException(
                status_code=403,
                detail=f"权限不足：需要能力域 `{scope}`",
            )
        return user

    return _dep


def check_resource_acl(
    user: dict[str, Any],
    owner_id: str,
    *,
    shared_with: Iterable[str] | None = None,
    action: str = "read",
) -> None:
    """资源级 ACL 防越权校验（Anti-IDOR）。"""
    actor = str(user.get("sub") or "").strip()
    perms = set(effective_permissions(user.get("roles")))
    is_admin = "admin:users" in perms or "admin:ops" in perms
    if is_admin or (actor and actor == owner_id):
        return
    if action == "read" and shared_with:
        allowed = {str(x).strip() for x in shared_with if str(x).strip()}
        if actor in allowed or "*" in allowed:
            return
    raise HTTPException(status_code=403, detail="无权访问该资源（ACL 隔离）")
