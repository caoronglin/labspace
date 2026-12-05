"""终端网关服务 —— 独立 FastAPI 进程（bioinfo-terminal.service）。

职责边界：
- 只负责终端会话生命周期（PTY）与 WebSocket 通道。
- 不提供任何主机管理、systemd 或文件系统管理接口。
- 与 bioinfo-api.service 共享同一套数据库模型与配置。
"""
from __future__ import annotations

import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from .db import SessionLocal
from .routers import terminal

logger = logging.getLogger("bioinfo-terminal")


@asynccontextmanager
async def lifespan(app: FastAPI):
    reaper = asyncio.create_task(_idle_reaper())
    reconciler = asyncio.create_task(_reconcile_orphan_units())
    try:
        yield
    finally:
        for task in (reaper, reconciler):
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task


app = FastAPI(
    title="生物信息学实训平台 终端网关",
    version="1.0.0",
    lifespan=lifespan,
)

app.include_router(terminal.router)
app.include_router(terminal.ws_router)


@app.get("/api/v1/terminal/health")
def health() -> dict:
    from .terminal import manager

    return {
        "status": "ok",
        "activeSessions": len(manager.active_sessions()),
        "time": datetime.now(UTC).isoformat(),
    }


@app.exception_handler(Exception)
async def unhandled(request, exc):
    logger.exception("终端网关异常")
    return JSONResponse(status_code=500, content={"detail": "服务器内部错误"})


async def _idle_reaper() -> None:
    from .terminal import manager

    while True:
        try:
            await asyncio.sleep(60)
            for sid in manager.reap_idle():
                rt = manager._sessions.get(sid)
                if rt is None:
                    continue
                await manager.stop_session(rt, reason="idle-timeout")
                with SessionLocal() as db:
                    import uuid

                    from sqlalchemy import select

                    from .models import TerminalSession

                    try:
                        row = db.scalar(
                            select(TerminalSession).where(TerminalSession.id == uuid.UUID(sid))
                        )
                    except ValueError:
                        continue
                    if row is not None:
                        row.status = "stopped"
                        row.stopped_at = datetime.now(UTC)
                        row.exit_reason = "idle-timeout"
                        db.commit()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("空闲回收异常")


async def _reconcile_orphan_units() -> None:
    """网关启动后清理孤儿终端单元。

    场景：网关进程重启后内存里的会话状态丢失，但宿主机上 `bioinfo-term-*`
    单元（pty-agent）仍在运行；历史版本停止会话时传错了 sid（带横线 UUID），
    也会导致单元不被停止。这些残留会一直占用内存，且让容量统计失真。

    策略：启动后延迟几秒执行，列出宿主机上的全部终端单元，凡是不在当前
    内存会话表里的，一律停止并清理对应 socket 文件。
    """
    from .terminal import helper, manager

    await asyncio.sleep(5)
    try:
        units = (helper.list() or {}).get("units", [])
    except Exception:
        logger.exception("清理孤儿终端单元失败：无法列出单元")
        return
    live = {rt.unit_sid for rt in manager.active_sessions() if rt.unit_sid}
    cleaned = 0
    for item in units:
        unit = str(item.get("unit", ""))
        if not unit:
            continue
        sid = unit.removeprefix("bioinfo-term-").removesuffix(".service")
        if sid in live:
            continue
        try:
            helper.stop(sid)
        except Exception:  # noqa: BLE001
            logger.warning("停止孤儿终端单元失败: %s", unit)
            continue
        with contextlib.suppress(OSError):
            Path(f"/run/bioinfo/pty-{sid}.sock").unlink()
        cleaned += 1
    if cleaned:
        logger.info("已清理 %d 个孤儿终端单元", cleaned)
