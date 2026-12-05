"""工作区文件浏览、上传、下载、删除与用量。所有路径都在服务端解析并校验归属。"""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import ROLE_ADMIN, User, Workspace
from ..rbac import effective_roles
from ..security import current_user, require_csrf
from ..workspaces import (
    PathViolation,
    dir_usage,
    human_bytes,
    provision,
    refresh_usage,
    safe_join,
)

router = APIRouter(prefix="/api/v1/workspaces", tags=["工作区"])

MAX_UPLOAD = 512 * 1024 * 1024


def _my_workspace(db: Session, user: User) -> Workspace:
    return provision(db, user)


@router.get("/me")
def workspace_info(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    ws = _my_workspace(db, user)
    ws = refresh_usage(db, ws)
    settings = get_settings()
    return {
        "slug": ws.slug,
        "path": ws.path,
        "subdirs": ["workspace", "scripts", "results", "notebooks", "logs"],
        "sizeBytes": ws.size_bytes,
        "sizeText": human_bytes(ws.size_bytes),
        "quotaBytes": ws.quota_bytes,
        "quotaText": human_bytes(ws.quota_bytes),
        "fileCount": ws.file_count,
        "usagePercent": round(ws.size_bytes / ws.quota_bytes * 100, 2) if ws.quota_bytes else 0,
        "lastActiveAt": ws.last_active_at.isoformat() if ws.last_active_at else None,
        "sharedRoot": str(settings.shared_root),
        "sharedDirs": {
            "raw": str(settings.raw_dir),
            "reference": str(settings.reference_dir),
            "annotation": str(settings.annotation_dir),
            "databases": str(settings.databases_dir),
        },
        "mambaEnv": {
            "name": settings.mamba_env_name,
            "path": str(settings.mamba_env_path),
        },
    }


@router.get("/me/tree")
def workspace_tree(
    path: str = "",
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    ws = _my_workspace(db, user)
    root = Path(ws.path)
    try:
        target = safe_join(root, path)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not target.exists():
        return {"path": path, "entries": []}
    if target.is_file():
        return {
            "path": path,
            "entries": [
                {
                    "name": target.name,
                    "path": str(target.relative_to(root)),
                    "isDir": False,
                    "sizeBytes": target.stat().st_size,
                    "sizeText": human_bytes(target.stat().st_size),
                    "modifiedAt": target.stat().st_mtime,
                }
            ],
        }
    entries = []
    for child in sorted(target.iterdir(), key=lambda p: (p.is_file(), p.name.lower())):
        try:
            st = child.stat()
        except OSError:
            continue
        entries.append(
            {
                "name": child.name,
                "path": str(child.relative_to(root)),
                "isDir": child.is_dir(),
                "sizeBytes": st.st_size,
                "sizeText": human_bytes(st.st_size),
                "modifiedAt": st.st_mtime,
            }
        )
    return {"path": str(target.relative_to(root)) if target != root else "", "entries": entries}


@router.get("/me/download")
def download(
    path: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> FileResponse:
    ws = _my_workspace(db, user)
    try:
        target = safe_join(Path(ws.path), path)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not target.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    return FileResponse(target, filename=target.name)


@router.get("/me/preview")
def preview(
    path: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    """工作区文件的内联预览（代码 / 文本）。

    源码类文件返回 ``kind="code"`` 并带语言标识，前端据此渲染等宽 + 行号；
    二进制只回大小，不回内容。路径走 safe_join 防越界。
    """
    from ..preview import preview_file

    ws = _my_workspace(db, user)
    try:
        target = safe_join(Path(ws.path), path)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not target.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    return preview_file(target).as_dict()


@router.post("/me/upload")
def upload(
    path: str = Form(""),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    ws = _my_workspace(db, user)
    root = Path(ws.path)
    filename = Path(file.filename or "upload.bin").name
    rel = str(Path(path) / filename) if path else filename
    try:
        target = safe_join(root, rel)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    target.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with target.open("wb") as fh:
        while True:
            chunk = file.file.read(1024 * 1024)
            if not chunk:
                break
            written += len(chunk)
            if written > MAX_UPLOAD:
                fh.close()
                target.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="文件超过上传上限")
            fh.write(chunk)
    return {"ok": True, "path": str(target.relative_to(root)), "sizeBytes": written}


@router.delete("/me/files")
def delete_file(
    path: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    ws = _my_workspace(db, user)
    try:
        target = safe_join(Path(ws.path), path)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if target.is_dir():
        shutil.rmtree(target)
    elif target.exists():
        target.unlink()
    else:
        raise HTTPException(status_code=404, detail="文件不存在")
    refresh_usage(db, ws)
    return {"ok": True}


@router.get("")
def all_workspaces(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    roles = set(effective_roles(db, user))
    if ROLE_ADMIN not in roles:
        raise HTTPException(status_code=403, detail="权限不足")
    rows = db.query(Workspace).all()
    items = []
    for ws in rows:
        size, count = dir_usage(Path(ws.path))
        items.append(
            {
                "slug": ws.slug,
                "path": ws.path,
                "sizeBytes": size,
                "sizeText": human_bytes(size),
                "quotaBytes": ws.quota_bytes,
                "fileCount": count,
                "isActive": ws.is_active,
                "lastActiveAt": ws.last_active_at.isoformat() if ws.last_active_at else None,
            }
        )
    return {"items": items}
