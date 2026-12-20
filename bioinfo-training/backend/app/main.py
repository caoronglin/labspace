"""生物信息学实习实训平台 —— 后端入口。

模块化单体（modular monolith）：单一 FastAPI 进程 + 独立终端网关进程，
共享同一套 SQLAlchemy 模型与配置。终端网关通过窄权限 unix socket 助手
与 cgroups v2 交互，浏览器端永远拿不到 systemd / 主机管理接口。
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import subprocess
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import get_settings, validate_startup
from .db import SessionLocal
from .routers import (
    admin,
    auth,
    courses,
    dashboard,
    datasets,
    labs,
    submissions,
    teaching,
    users,
    workspaces,
)

logger = logging.getLogger("bioinfo")

FRONTEND_DIST = Path(os.environ.get("BIOINFO_FRONTEND_DIST", "/opt/bioinfo-training/frontend/dist"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    # 安全配置缺失时拒绝启动（密钥仍是示例默认值 = 登录可被伪造）
    validate_startup()
    with contextlib.suppress(Exception):
        _ensure_directories()
    with contextlib.suppress(Exception):
        _seed_resource_profiles()
    with contextlib.suppress(Exception):
        _record_environment_version()
    with contextlib.suppress(Exception):
        _cleanup_stale_units()
    reaper = asyncio.create_task(_idle_reaper())
    try:
        yield
    finally:
        reaper.cancel()
        with contextlib.suppress(asyncio.CancelledError, Exception):
            await reaper


app = FastAPI(
    title="生物信息学实习实训平台 API",
    version="2026.12.0",
    description="原生 Debian 部署的生物信息学实习实训后端",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[],  # 同源部署，不开放跨域
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(users.router)
app.include_router(courses.router)
app.include_router(labs.router)
app.include_router(datasets.router)
app.include_router(submissions.router)
app.include_router(workspaces.router)
app.include_router(admin.router)
app.include_router(teaching.router)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("未处理异常 %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "服务器内部错误"})


@app.get("/api/v1/health")
def health() -> dict:
    settings = get_settings()
    db_ok = True
    try:
        from sqlalchemy import text

        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    return {
        "status": "ok" if db_ok else "degraded",
        "database": db_ok,
        "app": settings.app_name,
        "time": datetime.now(UTC).isoformat(),
    }


@app.get("/api/v1/meta")
def meta() -> dict:
    """前端启动所需的静态元信息（不含任何机密）。"""
    settings = get_settings()
    return {
        "appName": settings.app_name,
        "version": "2026.12.0",
        "locale": "zh-CN",
        "environment": {
            "id": settings.mamba_env_name,
            "version": _current_env_version(),
        },
        "paths": {
            "dataRoot": str(settings.data_root),
            "sharedRoot": str(settings.shared_root),
            "raw": str(settings.raw_dir),
            "reference": str(settings.reference_dir),
            "annotation": str(settings.annotation_dir),
            "databases": str(settings.databases_dir),
        },
    }


# ------------------------------------------------------------------ 启动钩子

def _ensure_directories() -> None:
    settings = get_settings()
    for path in (
        settings.shared_root,
        settings.raw_dir,
        settings.reference_dir,
        settings.annotation_dir,
        settings.databases_dir,
        settings.users_root,
        settings.submissions_root,
        settings.system_root,
        settings.system_root / "logs",
        settings.system_root / "backups",
        settings.system_root / "metadata",
    ):
        path.mkdir(parents=True, exist_ok=True)


def _seed_resource_profiles() -> None:
    from .models import ResourceProfile

    defaults = [
        {
            "key": "standard",
            "name": "标准",
            "cpu_quota": "100%",
            "memory_max": "1536M",
            "memory_swap_max": "0",
            "tasks_max": 256,
            "workspace_quota_bytes": 10 * 1024**3,
            "is_default": True,
            "description": "1 核 / 1.5 GiB 内存 / 256 任务 / 10 GiB 工作区配额",
        },
        {
            "key": "advanced",
            "name": "进阶",
            "cpu_quota": "200%",
            "memory_max": "3072M",
            "memory_swap_max": "0",
            "tasks_max": 512,
            "workspace_quota_bytes": 20 * 1024**3,
            "is_default": False,
            "description": "2 核 / 3 GiB 内存 / 512 任务 / 20 GiB 工作区配额",
        },
    ]
    with SessionLocal() as db:
        for item in defaults:
            row = db.query(ResourceProfile).filter(ResourceProfile.key == item["key"]).one_or_none()
            if row is None:
                db.add(ResourceProfile(**item))
            else:
                for key, value in item.items():
                    if key != "key":
                        setattr(row, key, value)
        db.commit()


def _current_env_version() -> str:
    try:
        with SessionLocal() as db:
            from sqlalchemy import select

            from .models import EnvironmentVersion

            row = db.scalar(
                select(EnvironmentVersion)
                .where(EnvironmentVersion.environment_id == get_settings().mamba_env_name)
                .order_by(EnvironmentVersion.created_at.desc())
            )
            return row.version if row else "unknown"
    except Exception:  # noqa: BLE001
        return "unknown"


def _record_environment_version() -> None:
    """记录共享 Mamba 环境的版本与包清单（真实读取 env 内的包列表）。"""
    from .models import EnvironmentVersion

    settings = get_settings()
    packages: dict[str, str] = {}
    conda_meta = settings.mamba_env_path / "conda-meta"
    if conda_meta.is_dir():
        for meta in sorted(conda_meta.glob("*.json")):
            try:
                data = json.loads(meta.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            name = data.get("name")
            version = data.get("version")
            if name and version:
                packages[name] = version
    if not packages:
        return
    version = _compute_env_version(packages)
    with SessionLocal() as db:
        from sqlalchemy import select

        row = db.scalar(
            select(EnvironmentVersion)
            .where(
                EnvironmentVersion.environment_id == settings.mamba_env_name,
                EnvironmentVersion.version == version,
            )
        )
        if row is None:
            db.add(
                EnvironmentVersion(
                    environment_id=settings.mamba_env_name,
                    version=version,
                    path=str(settings.mamba_env_path),
                    manifest_checksum=_compute_env_version(packages),
                    packages=packages,
                    status="active",
                    installed_by="system",
                )
            )
        else:
            row.packages = packages
            row.status = "active"
        db.commit()


def _compute_env_version(packages: dict[str, str]) -> str:
    import hashlib

    digest = hashlib.sha256(
        "\n".join(f"{k}={packages[k]}" for k in sorted(packages)).encode("utf-8")
    ).hexdigest()
    return f"2026.11.24+{digest[:8]}"


def _cleanup_stale_units() -> None:
    """清理上次运行残留的终端单元（服务重启后它们的 cgroup 已无意义）。"""
    settings = get_settings()
    with contextlib.suppress(Exception):
        out = subprocess.run(
            ["systemctl", "list-units", "--all", "--no-legend", "--plain", f"{settings.cgroup_unit_prefix}*"],
            capture_output=True,
            text=True,
            timeout=10,
        ).stdout
        for line in out.splitlines():
            unit = line.split()[0] if line.split() else ""
            if unit.startswith(settings.cgroup_unit_prefix):
                with contextlib.suppress(Exception):
                    subprocess.run(["systemctl", "stop", unit], timeout=20, capture_output=True)
                with contextlib.suppress(Exception):
                    subprocess.run(["systemctl", "reset-failed", unit], timeout=20, capture_output=True)


async def _idle_reaper() -> None:
    """空闲会话回收（默认 60 分钟），只停止会话，不删除任何工作区文件。"""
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
                    from sqlalchemy import select

                    from .models import TerminalSession

                    row = db.scalar(
                        select(TerminalSession).where(TerminalSession.id == uuid.UUID(sid))
                    )
                    if row is not None:
                        row.status = "stopped"
                        row.stopped_at = datetime.now(UTC)
                        row.exit_reason = "idle-timeout"
                        db.commit()
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("空闲回收任务异常")


# ------------------------------------------------------------------ 前端静态资源

if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
