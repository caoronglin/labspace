"""共享数据集目录与受控下载。"""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    CourseEnrollment,
    Dataset,
    DatasetFile,
    DatasetPermission,
    User,
)
from ..rbac import effective_roles
from ..security import current_user, require_csrf
from ..workspaces import PathViolation, safe_shared_path

router = APIRouter(prefix="/api/v1/datasets", tags=["数据集"])


def _can_access(db: Session, user: User, dataset: Dataset) -> bool:
    roles = set(effective_roles(db, user))
    if roles & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}:
        return True
    if dataset.visibility == "public":
        return True
    perms = db.scalars(select(DatasetPermission).where(DatasetPermission.dataset_id == dataset.id)).all()
    for p in perms:
        if p.subject_type == "role" and p.subject_id in roles:
            return True
        if p.subject_type == "user" and p.subject_id == str(user.id):
            return True
        if p.subject_type == "course" and dataset.course_id:
            if p.subject_id == str(dataset.course_id):
                return True
            enrolled = db.scalar(
                select(CourseEnrollment).where(
                    CourseEnrollment.course_id == uuid.UUID(p.subject_id),
                    CourseEnrollment.user_id == user.id,
                )
            )
            if enrolled:
                return True
    if dataset.course_id:
        enrolled = db.scalar(
            select(CourseEnrollment).where(
                CourseEnrollment.course_id == dataset.course_id, CourseEnrollment.user_id == user.id
            )
        )
        if enrolled:
            return True
    return False


def _dataset_dict(d: Dataset) -> dict:
    return {
        "id": str(d.id),
        "slug": d.slug,
        "name": d.name,
        "category": d.category,
        "organism": d.organism,
        "technology": d.technology,
        "fileFormat": d.file_format,
        "referenceVersion": d.reference_version,
        "description": d.description,
        "path": d.path,
        "sizeBytes": d.size_bytes,
        "fileCount": d.file_count,
        "visibility": d.visibility,
        "courseId": str(d.course_id) if d.course_id else None,
        "isActive": d.is_active,
    }


@router.get("")
def list_datasets(
    category: str | None = None,
    keyword: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    stmt = select(Dataset).where(Dataset.is_active.is_(True))
    if category:
        stmt = stmt.where(Dataset.category == category)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(Dataset.name.ilike(like) | Dataset.slug.ilike(like) | Dataset.organism.ilike(like))
    rows = db.scalars(stmt.order_by(Dataset.category, Dataset.name)).all()
    return {"items": [_dataset_dict(d) for d in rows if _can_access(db, user, d)]}


@router.get("/{dataset_id}")
def dataset_detail(
    dataset_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    dataset = db.get(Dataset, uuid.UUID(dataset_id))
    if dataset is None:
        raise HTTPException(status_code=404, detail="数据集不存在")
    if not _can_access(db, user, dataset):
        raise HTTPException(status_code=403, detail="无权访问该数据集")
    files = db.scalars(select(DatasetFile).where(DatasetFile.dataset_id == dataset.id)).all()
    data = _dataset_dict(dataset)
    data["files"] = [
        {
            "id": str(f.id),
            "filename": f.filename,
            "relativePath": f.relative_path,
            "sizeBytes": f.size_bytes,
            "fileFormat": f.file_format,
        }
        for f in files
    ]
    return data


@router.post("")
def create_dataset(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = set(effective_roles(db, user))
    if not (roles & {ROLE_ADMIN, ROLE_INSTRUCTOR}):
        raise HTTPException(status_code=403, detail="权限不足")
    slug = str(payload.get("slug", "")).strip()
    if not slug:
        raise HTTPException(status_code=422, detail="slug 必填")
    if db.scalar(select(Dataset).where(Dataset.slug == slug)):
        raise HTTPException(status_code=409, detail="数据集标识已存在")
    dataset = Dataset(
        slug=slug,
        name=str(payload.get("name", slug)),
        category=str(payload.get("category", "raw")),
        organism=payload.get("organism"),
        technology=payload.get("technology"),
        file_format=payload.get("fileFormat"),
        reference_version=payload.get("referenceVersion"),
        description=payload.get("description"),
        path=str(payload.get("path", "")),
        size_bytes=int(payload.get("sizeBytes", 0) or 0),
        file_count=int(payload.get("fileCount", 0) or 0),
        visibility=str(payload.get("visibility", "course")),
        course_id=uuid.UUID(payload["courseId"]) if payload.get("courseId") else None,
        created_by=user.id,
    )
    db.add(dataset)
    db.commit()
    db.refresh(dataset)
    record(db, "dataset.create", actor=user, target_type="dataset", target_id=dataset.id)
    return _dataset_dict(dataset)


@router.get("/{dataset_id}/download")
def download_dataset_file(
    dataset_id: str,
    path: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> FileResponse:
    dataset = db.get(Dataset, uuid.UUID(dataset_id))
    if dataset is None:
        raise HTTPException(status_code=404, detail="数据集不存在")
    if not _can_access(db, user, dataset):
        raise HTTPException(status_code=403, detail="无权访问该数据集")
    try:
        target = safe_shared_path(path)
    except PathViolation as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not target.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    return FileResponse(target, filename=target.name)
