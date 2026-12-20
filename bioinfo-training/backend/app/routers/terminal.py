"""终端会话 REST API 与 WebSocket 网关。

安全边界：
- 会话 ID 不是 bearer 凭证：WebSocket 握手必须携带有效会话 Cookie，
  且数据库中该 terminal_session 必须属于当前用户；否则拒绝。
- 后端从不接受任意命令、任意 argv 或任意主机路径作为管理参数。
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import uuid
from datetime import UTC, datetime

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    WebSocket,
    WebSocketDisconnect,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..config import get_settings
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    SESSION_ACTIVE,
    SESSION_STOPPED,
    TerminalSession,
    User,
)
from ..rbac import effective_roles
from ..security import current_user, require_csrf
from ..terminal import CgroupHelperError, TerminalCapacityError, manager
from ..workspaces import provision

logger = logging.getLogger("bioinfo")
router = APIRouter(prefix="/api/v1/terminal", tags=["终端"])
ws_router = APIRouter()


def _session_dict(row: TerminalSession, extra: dict | None = None) -> dict:
    data = {
        "id": str(row.id),
        "userId": str(row.user_id),
        "status": row.status,
        "resourceProfile": row.resource_profile,
        "unitName": row.unit_name,
        "cgroupPath": row.cgroup_path,
        "pid": row.pid,
        "shell": row.shell,
        "cwd": row.cwd,
        "clientCount": row.client_count,
        "lastActivityAt": row.last_activity_at.isoformat() if row.last_activity_at else None,
        "startedAt": row.started_at.isoformat() if row.started_at else None,
        "stoppedAt": row.stopped_at.isoformat() if row.stopped_at else None,
        "exitReason": row.exit_reason,
        "environmentVersion": row.environment_version,
    }
    if extra:
        data.update(extra)
    return data


def _runtime_for(user: User, row: TerminalSession):
    rt = manager._sessions.get(str(row.id))
    return rt


def _own_session(db: Session, user: User, session_id: str, allow_admin: bool = True) -> TerminalSession:
    try:
        sid = uuid.UUID(session_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="会话不存在") from exc
    row = db.get(TerminalSession, sid)
    if row is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    if row.user_id != user.id:
        roles = set(effective_roles(db, user))
        if not (allow_admin and roles & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
            raise HTTPException(status_code=403, detail="无权访问该终端会话")
    return row


@router.get("/sessions")
def list_sessions(
    db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    roles = set(effective_roles(db, user))
    stmt = select(TerminalSession)
    if not (roles & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        stmt = stmt.where(TerminalSession.user_id == user.id)
    rows = db.scalars(stmt.order_by(TerminalSession.created_at.desc()).limit(200)).all()
    return {"items": [_session_dict(r) for r in rows]}


@router.get("/sessions/current")
def current_session(
    db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    row = db.scalar(
        select(TerminalSession)
        .where(TerminalSession.user_id == user.id, TerminalSession.status == SESSION_ACTIVE)
        .order_by(TerminalSession.created_at.desc())
    )
    if row is None:
        return {"session": None}
    return {"session": _session_dict(row)}


@router.post("/sessions")
async def start_session(
    payload: dict | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    settings = get_settings()
    payload = payload or {}
    profile = str(payload.get("resourceProfile") or settings.default_resource_profile)
    cols = int(payload.get("cols") or 120)
    rows = int(payload.get("rows") or 30)

    # 每用户一个活动会话：已有则直接返回（多标签页重连）
    existing = db.scalar(
        select(TerminalSession)
        .where(TerminalSession.user_id == user.id, TerminalSession.status == SESSION_ACTIVE)
        .order_by(TerminalSession.created_at.desc())
    )
    if existing is not None and manager._sessions.get(str(existing.id)) is not None:
        return {"session": _session_dict(existing), "reused": True}

    workspace = provision(db, user)
    try:
        rt = await manager.create_session(
            user=user,
            workspace=workspace,
            profile=profile,
            cols=cols,
            rows=rows,
        )
    except TerminalCapacityError as exc:
        # 容量已满：把占用数与下一步提示一起给前端（503 + 结构化 detail）。
        raise HTTPException(
            status_code=503,
            detail=str(exc),
            headers={"Retry-After": "60"},
        ) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CgroupHelperError as exc:
        # 内部异常原文（路径、命令、库版本）不要直接抛给学生：
        # 它既帮不上学生，又会把内部结构暴露出去。记日志、给学生一句能行动的提示。
        logger.exception("资源限制器异常 %s", request.url.path)
        raise HTTPException(
            status_code=500,
            detail="终端资源限制器异常，请联系老师处理（管理员可查日志定位）",
        ) from exc
    except Exception as exc:
        logger.exception("终端启动失败 %s", request.url.path)
        raise HTTPException(
            status_code=500,
            detail="终端启动失败，请稍后重试；若持续失败请联系老师",
        ) from exc

    now = datetime.now(UTC)
    row = TerminalSession(
        id=uuid.UUID(rt.session_id),
        user_id=user.id,
        workspace_id=workspace.id,
        status=SESSION_ACTIVE,
        resource_profile=profile,
        unit_name=rt.unit,
        cgroup_path=rt.cgroup,
        pid=rt.pid or None,
        shell=settings.terminal_shell,
        cwd=rt.cwd,
        client_count=0,
        last_activity_at=now,
        started_at=now,
    )
    db.add(row)
    db.commit()
    record(db, "terminal.start", actor=user, target_type="terminal_session", target_id=rt.session_id)
    return {"session": _session_dict(row), "reused": False}


@router.get("/sessions/{session_id}")
def session_detail(
    session_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    row = _own_session(db, user, session_id)
    extra: dict = {}
    rt = _runtime_for(user, row)
    if rt is not None:
        with contextlib.suppress(Exception):
            extra["metrics"] = manager.helper.metrics(rt.unit_sid or rt.session_id.replace("-", ""))
    return {"session": _session_dict(row, extra)}


@router.post("/sessions/{session_id}/stop")
async def stop_session(
    session_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    row = _own_session(db, user, session_id)
    rt = _runtime_for(user, row)
    if rt is not None:
        await manager.stop_session(rt, reason="user-stop")
    row.status = SESSION_STOPPED
    row.stopped_at = datetime.now(UTC)
    row.exit_reason = "user-stop"
    db.commit()
    record(db, "terminal.stop", actor=user, target_type="terminal_session", target_id=row.id)
    return {"ok": True}


@router.post("/sessions/{session_id}/resize")
def resize_session(
    _: None = Depends(require_csrf),
    session_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    row = _own_session(db, user, session_id)
    rt = _runtime_for(user, row)
    if rt is None:
        raise HTTPException(status_code=409, detail="会话未在运行")
    manager.resize(rt, int(payload.get("cols") or 120), int(payload.get("rows") or 30))
    return {"ok": True}


@router.get("/capacity")
def capacity(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    settings = get_settings()
    usage = manager.current_usage()
    return {
        "activeSessions": usage["active_sessions"],
        "maxSessions": settings.global_max_active_sessions,
        "memoryBytes": usage["memory_bytes"],
        "totalMemoryMb": settings.global_total_memory_mb,
        "reservedMemoryMb": settings.global_reserved_memory_mb,
        "totalCpus": settings.global_total_cpus,
        "idleTimeoutMinutes": settings.terminal_idle_timeout_minutes,
        "maxSessionsPerUser": settings.terminal_max_sessions_per_user,
    }


# ------------------------------------------------------------------ WebSocket

@ws_router.websocket("/ws/v1/terminal/{session_id}")
async def terminal_socket(websocket: WebSocket, session_id: str) -> None:
    """真实 PTY 通道。握手时校验会话 Cookie 与会话归属。"""
    from ..db import SessionLocal

    user: User | None = None
    db: Session | None = None
    try:
        db = SessionLocal()
        token = websocket.cookies.get(get_settings().session_cookie_name)
        if not token:
            await websocket.close(code=4401, reason="未登录")
            return
        from ..security import _read_session

        sess = _read_session(db, websocket)
        if sess is None:
            await websocket.close(code=4401, reason="会话已过期")
            return
        user = db.get(User, sess.user_id)
        if user is None or user.status != "active":
            await websocket.close(code=4403, reason="账号不可用")
            return
        try:
            sid = uuid.UUID(session_id)
        except ValueError:
            await websocket.close(code=4404, reason="会话不存在")
            return
        row = db.get(TerminalSession, sid)
        if row is None:
            await websocket.close(code=4404, reason="会话不存在")
            return
        if row.user_id != user.id:
            await websocket.close(code=4403, reason="无权访问该会话")
            return

        rt = manager._sessions.get(str(row.id))
        if rt is None:
            await websocket.close(code=4409, reason="会话未在运行")
            return

        await websocket.accept()
        queue: asyncio.Queue = asyncio.Queue()
        rt.subscribers.add(queue)
        row.client_count = len(rt.subscribers)
        db.commit()

        async def pump_output() -> None:
            while True:
                msg = await queue.get()
                if msg.get("type") == "exit":
                    await websocket.send_json({"type": "exit"})
                    return
                await websocket.send_json({"type": "output", "data": msg.get("data", "")})

        async def pump_input() -> None:
            while True:
                raw = await websocket.receive_text()
                try:
                    msg = json.loads(raw)
                except json.JSONDecodeError:
                    manager.write(rt, raw)
                    continue
                kind = msg.get("type")
                if kind == "input":
                    manager.write(rt, str(msg.get("data", "")))
                elif kind == "resize":
                    manager.resize(rt, int(msg.get("cols") or 120), int(msg.get("rows") or 30))
                elif kind == "ping":
                    await websocket.send_json({"type": "pong"})

        out_task = asyncio.create_task(pump_output())
        in_task = asyncio.create_task(pump_input())
        try:
            done, pending = await asyncio.wait(
                {out_task, in_task}, return_when=asyncio.FIRST_COMPLETED
            )
            for task in pending:
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
            for task in done:
                with contextlib.suppress(Exception):
                    task.result()
        except WebSocketDisconnect:
            pass
        finally:
            rt.subscribers.discard(queue)
            row.client_count = len(rt.subscribers)
            db.commit()
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        with contextlib.suppress(Exception):
            await websocket.close(code=1011, reason="内部错误")
    finally:
        if db is not None:
            db.close()
