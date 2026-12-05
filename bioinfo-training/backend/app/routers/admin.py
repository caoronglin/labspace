"""管理员接口：系统概览、用户管理、审计日志、资源档与环境版本。

所有指标来自真实系统读取（/proc、cgroup、磁盘），不返回占位数据。
"""
from __future__ import annotations

import contextlib
import os
import platform
import shutil
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..audit import record
from ..config import get_settings
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    SESSION_ACTIVE,
    Assignment,
    AuditEvent,
    Course,
    CourseEnrollment,
    EnvironmentVersion,
    Notification,
    ResourceProfile,
    Submission,
    TerminalSession,
    User,
    UserRole,
    Workspace,
)
from ..rbac import effective_roles, require_admin
from ..security import current_user, require_csrf
from ..terminal import manager
from ..workspaces import dir_usage, human_bytes

router = APIRouter(prefix="/api/v1/admin", tags=["管理"])


def _cpu_percent() -> float:
    try:
        with open("/proc/stat", "r", encoding="utf-8") as fh:
            parts = fh.readline().split()
        vals = [float(x) for x in parts[1:]]
        idle = vals[3] + (vals[4] if len(vals) > 4 else 0.0)
        total = sum(vals)
        return round(100.0 * (1.0 - idle / total), 1) if total else 0.0
    except Exception:  # noqa: BLE001
        return 0.0


def _mem_info() -> dict:
    info: dict[str, int] = {}
    with open("/proc/meminfo", "r", encoding="utf-8") as fh:
        for line in fh:
            key, _, rest = line.partition(":")
            parts = rest.split()
            if parts:
                try:
                    info[key] = int(parts[0]) * 1024
                except ValueError:
                    continue
    total = info.get("MemTotal", 0)
    available = info.get("MemAvailable", 0)
    return {
        "totalBytes": total,
        "availableBytes": available,
        "usedBytes": max(total - available, 0),
        "usedPercent": round((total - available) / total * 100, 1) if total else 0.0,
    }


def _disk_info(path: Path) -> dict:
    usage = shutil.disk_usage(str(path))
    return {
        "path": str(path),
        "totalBytes": usage.total,
        "usedBytes": usage.used,
        "freeBytes": usage.free,
        "usedPercent": round(usage.used / usage.total * 100, 1) if usage.total else 0.0,
    }


def _load_systemd_errors() -> list[str]:
    with contextlib.suppress(Exception):
        out = subprocess.run(
            ["systemctl", "--failed", "--no-legend", "--plain"],
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout
        return [line.strip() for line in out.splitlines() if line.strip()][:20]
    return []


@router.get("/overview")
def overview(db: Session = Depends(get_db), user: User = Depends(require_admin)) -> dict:
    settings = get_settings()
    total_users = db.scalar(select(func.count()).select_from(User)) or 0
    active_students = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.primary_role == "student", User.status == "active")
    ) or 0
    active_sessions = db.scalar(
        select(func.count()).select_from(TerminalSession).where(TerminalSession.status == SESSION_ACTIVE)
    ) or 0
    total_courses = db.scalar(select(func.count()).select_from(Course)) or 0
    active_assignments = db.scalar(
        select(func.count()).select_from(Assignment).where(Assignment.status == "published")
    ) or 0
    pending_submissions = db.scalar(
        select(func.count()).select_from(Submission).where(Submission.status == "submitted")
    ) or 0

    workspaces = db.query(Workspace).all()
    ws_bytes = 0
    for ws in workspaces:
        size, _ = dir_usage(Path(ws.path))
        ws_bytes += size

    env = db.scalar(
        select(EnvironmentVersion)
        .where(EnvironmentVersion.environment_id == settings.mamba_env_name)
        .order_by(EnvironmentVersion.created_at.desc())
    )
    usage = manager.current_usage()

    return {
        "users": {"total": total_users, "activeStudents": active_students},
        "terminal": {
            "activeSessions": active_sessions,
            "runtimeSessions": usage["active_sessions"],
            "maxSessions": settings.global_max_active_sessions,
        },
        "courses": {"total": total_courses, "activeAssignments": active_assignments},
        "submissions": {"pending": pending_submissions},
        "workspace": {
            "count": len(workspaces),
            "usedBytes": ws_bytes,
            "usedText": human_bytes(ws_bytes),
        },
        "system": {
            "cpuPercent": _cpu_percent(),
            "cpuCores": os.cpu_count(),
            "memory": _mem_info(),
            "disk": _disk_info(settings.data_root),
            "kernel": platform.release(),
            "failedUnits": _load_systemd_errors(),
        },
        "environment": {
            "id": env.environment_id if env else settings.mamba_env_name,
            "version": env.version if env else "unknown",
            "path": str(settings.mamba_env_path),
        },
        "generatedAt": datetime.now(UTC).isoformat(),
    }


@router.get("/users")
def list_users(
    keyword: str | None = None,
    role: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict:
    stmt = select(User)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(
            User.username.ilike(like) | User.display_name.ilike(like) | User.email.ilike(like)
        )
    rows = db.scalars(stmt.order_by(User.created_at.desc())).all()
    items = []
    for row in rows:
        roles = effective_roles(db, row)
        if role and role not in roles:
            continue
        ws = db.query(Workspace).filter(Workspace.user_id == row.id).one_or_none()
        items.append(
            {
                "id": str(row.id),
                "username": row.username,
                "displayName": row.display_name,
                "email": row.email,
                "primaryRole": row.primary_role,
                "roles": roles,
                "status": row.status,
                "locale": row.locale,
                "lastLoginAt": row.last_login_at.isoformat() if row.last_login_at else None,
                "workspace": ws.slug if ws else None,
                "createdAt": row.created_at.isoformat() if row.created_at else None,
            }
        )
    return {"items": items}


@router.post("/users/{user_id}/status")
def set_user_status(
    user_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
    _: None = Depends(require_csrf),
) -> dict:
    target = db.get(User, uuid.UUID(user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    status = str(payload.get("status", "active"))
    if status not in {"active", "suspended", "disabled"}:
        raise HTTPException(status_code=422, detail="非法状态")
    target.status = status
    db.commit()
    record(db, "admin.user.status", actor=user, target_type="user", target_id=target.id, detail={"status": status})
    return {"ok": True, "status": status}


@router.post("/users/{user_id}/roles")
def set_user_roles(
    user_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
    _: None = Depends(require_csrf),
) -> dict:
    target = db.get(User, uuid.UUID(user_id))
    if target is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    roles = [str(r) for r in payload.get("roles", [])]
    valid = {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA, "student"}
    roles = [r for r in roles if r in valid]
    if not roles:
        raise HTTPException(status_code=422, detail="至少保留一个角色")
    existing = {r.role: r for r in db.query(UserRole).filter(UserRole.user_id == target.id).all()}
    for role in roles:
        if role not in existing:
            db.add(UserRole(user_id=target.id, role=role, granted_by=str(user.username)))
    for role, row in existing.items():
        if role not in roles:
            db.delete(row)
    from ..models import ROLE_LEVEL

    target.primary_role = max(roles, key=lambda r: ROLE_LEVEL.get(r, 0))
    db.commit()
    record(db, "admin.user.roles", actor=user, target_type="user", target_id=target.id, detail={"roles": roles})
    return {"ok": True, "roles": roles}


@router.get("/audit")
def audit_logs(
    action: str | None = None,
    limit: int = Query(default=100, le=500),
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
) -> dict:
    stmt = select(AuditEvent)
    if action:
        # 转义 LIKE 通配符，避免 "%" / "_" 被当作通配符放大查询范围
        escaped = action.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        stmt = stmt.where(AuditEvent.action.like(f"{escaped}%", escape="\\"))
    rows = db.scalars(stmt.order_by(AuditEvent.created_at.desc()).limit(limit)).all()
    return {
        "items": [
            {
                "id": str(r.id),
                "createdAt": r.created_at.isoformat() if r.created_at else None,
                "actor": r.actor_name,
                "action": r.action,
                "targetType": r.target_type,
                "targetId": r.target_id,
                "detail": r.detail,
                "ipAddress": r.ip_address,
            }
            for r in rows
        ]
    }


@router.get("/resource-profiles")
def resource_profiles(
    db: Session = Depends(get_db), user: User = Depends(require_admin)
) -> dict:
    rows = db.scalars(select(ResourceProfile).order_by(ResourceProfile.key)).all()
    return {
        "items": [
            {
                "key": r.key,
                "name": r.name,
                "cpuQuota": r.cpu_quota,
                "memoryMax": r.memory_max,
                "memorySwapMax": r.memory_swap_max,
                "tasksMax": r.tasks_max,
                "workspaceQuotaBytes": r.workspace_quota_bytes,
                "isDefault": r.is_default,
                "description": r.description,
            }
            for r in rows
        ]
    }


@router.get("/environments")
def environments(
    db: Session = Depends(get_db), user: User = Depends(require_admin)
) -> dict:
    rows = db.scalars(
        select(EnvironmentVersion).order_by(EnvironmentVersion.created_at.desc())
    ).all()
    return {
        "items": [
            {
                "id": str(r.id),
                "environmentId": r.environment_id,
                "version": r.version,
                "path": r.path,
                "manifestChecksum": r.manifest_checksum,
                "packages": r.packages,
                "status": r.status,
                "installedBy": r.installed_by,
                "createdAt": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@router.get("/terminal-sessions")
def terminal_sessions(
    db: Session = Depends(get_db), user: User = Depends(require_admin)
) -> dict:
    rows = db.scalars(
        select(TerminalSession).order_by(TerminalSession.created_at.desc()).limit(200)
    ).all()
    items = []
    for r in rows:
        owner = db.get(User, r.user_id)
        items.append(
            {
                **_session_payload(r),
                "user": owner.username if owner else None,
                "displayName": owner.display_name if owner else None,
            }
        )
    return {"items": items}


def _session_payload(r: TerminalSession) -> dict:
    return {
        "id": str(r.id),
        "status": r.status,
        "resourceProfile": r.resource_profile,
        "unitName": r.unit_name,
        "cgroupPath": r.cgroup_path,
        "pid": r.pid,
        "cwd": r.cwd,
        "clientCount": r.client_count,
        "startedAt": r.started_at.isoformat() if r.started_at else None,
        "lastActivityAt": r.last_activity_at.isoformat() if r.last_activity_at else None,
        "stoppedAt": r.stopped_at.isoformat() if r.stopped_at else None,
        "exitReason": r.exit_reason,
    }


@router.post("/terminal-sessions/{session_id}/stop")
async def admin_stop_session(
    session_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(require_admin),
    _: None = Depends(require_csrf),
) -> dict:
    rt = manager._sessions.get(session_id)
    if rt is not None:
        await manager.stop_session(rt, reason="admin-stop")
    row = db.get(TerminalSession, uuid.UUID(session_id))
    if row is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    row.status = "stopped"
    row.stopped_at = datetime.now(UTC)
    row.exit_reason = "admin-stop"
    db.commit()
    record(db, "admin.terminal.stop", actor=user, target_type="terminal_session", target_id=row.id)
    return {"ok": True}


@router.get("/notifications")
def list_notifications(
    db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    rows = db.scalars(
        select(Notification)
        .where((Notification.user_id == user.id) | (Notification.user_id.is_(None)))
        .order_by(Notification.created_at.desc())
        .limit(50)
    ).all()
    return {
        "items": [
            {
                "id": str(r.id),
                "level": r.level,
                "title": r.title,
                "body": r.body,
                "link": r.link,
                "isRead": r.is_read,
                "createdAt": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@router.post("/notifications/read")
def mark_notifications_read(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    ids = payload.get("ids")
    stmt = select(Notification).where(Notification.user_id == user.id)
    if ids:
        stmt = stmt.where(Notification.id.in_([uuid.UUID(i) for i in ids]))
    for row in db.scalars(stmt).all():
        row.is_read = True
    db.commit()
    return {"ok": True}


@router.get("/enrollments")
def list_enrollments(
    db: Session = Depends(get_db), user: User = Depends(require_admin)
) -> dict:
    rows = db.scalars(select(CourseEnrollment)).all()
    items = []
    for row in rows:
        student = db.get(User, row.user_id)
        course = db.get(Course, row.course_id)
        items.append(
            {
                "id": str(row.id),
                "userId": str(row.user_id),
                "student": student.username if student else None,
                "displayName": student.display_name if student else None,
                "courseId": str(row.course_id),
                "course": course.title if course else None,
                "status": row.status,
                "progress": row.progress,
            }
        )
    return {"items": items}
