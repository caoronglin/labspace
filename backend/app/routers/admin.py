"""admin 路由（由 ops/split_main_module.py 从 main.py 搬出，v2026.12.0 收口到 Podman 只读状态与 superadmin+CSRF 保护）。"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import time
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
)

from .. import audit
from ..catalog import load_catalog
from ..config import settings
from ..golink import service_health as go_service_health
from ..security import (
    require_admin,
    require_csrf,
    require_superadmin,
)

log = logging.getLogger("labspace.routers.admin")

router = APIRouter()

# 容器状态文件超过 10 分钟未刷新即标记为 stale，提醒运维排查宿主机采集 timer
_PODMAN_STATUS_STALE_SECONDS = 600


def _read_podman_status() -> tuple[list[str], dict[str, Any]]:
    """读取宿主机采集脚本写入的只读 Podman 容器状态文件。

    容器内绝不挂载 Podman/Docker socket；文件缺失时返回空列表与 available=False，
    避免把管理端信息页变成 500。
    """
    status_path = os.getenv("LABSPACE_PODMAN_STATUS_PATH") or settings.podman_status_path
    try:
        with open(status_path, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return [], {
            "available": False,
            "runtime": "podman",
            "generatedAt": None,
            "stale": False,
            "detail": "尚未生成容器状态快照（请确认宿主机 podman-status-dump 定时任务）",
        }
    except (OSError, json.JSONDecodeError) as exc:
        log.warning("读取 Podman 状态文件失败 %s: %s", status_path, exc)
        return [], {
            "available": False,
            "runtime": "podman",
            "generatedAt": None,
            "stale": True,
            "detail": f"状态文件读取失败：{exc}",
        }

    raw_items = data.get("containers") or []
    containers: list[str] = []
    for item in raw_items:
        if isinstance(item, str) and item.strip():
            containers.append(item.strip())
        elif isinstance(item, dict):
            name = str(item.get("name") or "").strip()
            status = str(item.get("status") or "").strip()
            image = str(item.get("image") or "").strip()
            if name:
                containers.append(f"{name}\t{status}\t{image}")

    gen_ts = data.get("generated_ts")
    stale = False
    if isinstance(gen_ts, (int, float)) and (time.time() - float(gen_ts)) > _PODMAN_STATUS_STALE_SECONDS:
        stale = True

    meta = {
        "available": True,
        "runtime": str(data.get("runtime") or "podman"),
        "generatedAt": data.get("generated_at"),
        "stale": stale,
        "count": len(containers),
    }
    return containers, meta


@router.get("/api/admin/info")
async def api_admin_info(user: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    import platform

    disk = shutil.disk_usage("/srv/labdata") if os.path.isdir("/srv/labdata") else shutil.disk_usage("/")
    containers, containers_meta = _read_podman_status()
    return {
        "host": {
            "platform": platform.platform(),
            "python": platform.python_version(),
            "hostname": platform.node(),
        },
        "disk": {
            "total": disk.total,
            "used": disk.used,
            "free": disk.free,
        },
        "containers": containers,
        "containersMeta": containers_meta,
        "auth": {"provider": "portal-oidc", "issuer": f"{settings.public_url}/oidc", "clientId": "bioinfo-training"},
        "roles": {
            "admin": settings.admin_roles,
            "superadmin": settings.superadmin_roles,
            "teacher": settings.teacher_roles,
        },
    }


@router.get("/api/admin/backups")
async def api_admin_backups(user: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    """备份状态由宿主机备份脚本写入只读目录，容器不接触仓库与口令。"""
    status_path = "/srv/labgo/backup-status.json"
    try:
        with open(status_path, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return {"available": False, "detail": "尚未产生备份记录", "snapshots": []}
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"备份状态读取失败：{exc}") from exc
    data["available"] = True
    return data


@router.get("/api/admin/backups/git")
async def api_admin_backup_git(user: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    """异地归档（Git LFS）的状态。

    本地 restic 仓库在同一块盘上，盘坏了一起没；异地归档是第二条腿。
    这里只读状态文件，**不接触归档口令，也不触发推送**——
    推送由每日维护在宿主机执行（见 ops/backup-git-archive.sh），
    后端不持有 git-lfs 凭据。
    """
    status_path = "/srv/labgo/backup-git-status.json"
    try:
        with open(status_path, encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError:
        return {"available": False, "detail": "尚未产生异地归档记录", "archives": []}
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=f"异地归档状态读取失败：{exc}") from exc
    data["available"] = True
    return data


@router.delete("/api/admin/backups/{snapshot}")
async def api_admin_backup_forget(
    snapshot: str,
    user: dict[str, Any] = Depends(require_superadmin),
    _csrf: None = Depends(require_csrf),
) -> dict[str, Any]:
    """删除一个备份快照（系统管理员显式操作 + 双提交 CSRF）。

    备份是最后一道恢复手段，因此权限收紧至 lab-superadmin 并强制 CSRF 校验；
    同时坚持「一次一个、必须给出完整或前缀 ID」，不做批量清空入口。
    """
    from ..golink import backup_forget

    snap = (snapshot or "").strip()
    if not snap or not all(c in "0123456789abcdefABCDEF" for c in snap):
        raise HTTPException(status_code=400, detail="快照 ID 必须是十六进制")
    if not 8 <= len(snap) <= 64:
        raise HTTPException(status_code=400, detail="快照 ID 长度应为 8–64 位")
    ok, detail = await backup_forget(snap)
    if not ok:
        raise HTTPException(status_code=502, detail=f"删除备份失败：{detail}")
    try:
        audit.record(str(user.get("sub") or ""), "backup.forget", snap, "ok")
    except Exception:  # noqa: BLE001 - 审计表未就绪不阻断已完成的删除回执
        log.debug("记录 backup.forget 审计失败", exc_info=True)
    return {"ok": True, "snapshot": snap}


@router.get("/api/admin/health")
async def api_admin_health(user: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    """全量服务健康（探测由 Go 核心执行）。"""

    services = load_catalog()
    results = await asyncio.gather(*[go_service_health(s.id) for s in services])
    return {
        "services": [
            {"id": s.id, "name": s.name, "category": s.category, "health": h} for s, h in zip(services, results, strict=True)
        ]
    }
