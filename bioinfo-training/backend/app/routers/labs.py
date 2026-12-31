"""实验（Lab）与作业（Assignment）。"""
from __future__ import annotations

import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, StrictBool
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    Assignment,
    Lab,
    User,
)
from .. import lab_checklist
from ..learning_access import available_assignments, available_labs
from ..rbac import TEACHING_ROLES, effective_roles
from ..security import current_user, require_csrf

router = APIRouter(prefix="/api/v1", tags=["实验与作业"])


def _lab_dict(lab: Lab) -> dict:
    return {
        "id": str(lab.id),
        "slug": lab.slug,
        "title": lab.title,
        "category": lab.category,
        "summary": lab.summary,
        "introduction": lab.introduction,
        "objectives": lab.objectives or [],
        "background": lab.background,
        "steps": lab.steps or [],
        "expectedOutput": lab.expected_output,
        "validationCriteria": lab.validation_criteria or [],
        "submissionRequirements": lab.submission_requirements or {},
        "environment": {"id": lab.environment_id, "version": lab.environment_version},
        "resourceProfile": lab.resource_profile,
        "datasets": lab.dataset_slugs or [],
        "courseId": str(lab.course_id) if lab.course_id else None,
        "status": lab.status,
        "durationMinutes": lab.duration_minutes,
    }


def _assignment_dict(a: Assignment) -> dict:
    return {
        "id": str(a.id),
        "labId": str(a.lab_id) if a.lab_id else None,
        "courseId": str(a.course_id) if a.course_id else None,
        "title": a.title,
        "description": a.description,
        "dueAt": a.due_at.isoformat() if a.due_at else None,
        "requiredFiles": a.required_files or [],
        "maxScore": a.max_score,
        "status": a.status,
        "createdBy": str(a.created_by) if a.created_by else None,
    }


@router.get("/labs")
def list_labs(
    category: str | None = None,
    keyword: str | None = None,
    course_id: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    stmt = select(Lab).where(Lab.status != "archived")
    if not (set(effective_roles(db, user)) & TEACHING_ROLES):
        stmt = stmt.where(available_labs(user.id))
    if category:
        stmt = stmt.where(Lab.category == category)
    if course_id:
        stmt = stmt.where(Lab.course_id == uuid.UUID(course_id))
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(Lab.title.ilike(like) | Lab.slug.ilike(like) | Lab.summary.ilike(like))
    labs = db.scalars(stmt.order_by(Lab.created_at.desc())).all()
    return {"items": [_lab_dict(l) for l in labs]}


def _visible_lab(db: Session, user: User, lab_id: uuid.UUID) -> Lab:
    stmt = select(Lab).where(Lab.id == lab_id)
    if not (set(effective_roles(db, user)) & TEACHING_ROLES):
        stmt = stmt.where(available_labs(user.id))
    lab = db.scalar(stmt)
    if lab is None:
        raise HTTPException(status_code=404, detail="实验不存在")
    return lab


@router.get("/labs/{lab_id}")
def lab_detail(lab_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    lab = _visible_lab(db, user, lab_id)
    data = _lab_dict(lab)
    data["checklist"] = lab_checklist.checklist(db, lab, user)
    summary = lab_checklist.class_checklist(db, lab, user, set(effective_roles(db, user)))
    if summary is not None:
        data["classChecklist"] = summary
    return data


class StepProgress(BaseModel):
    completed: StrictBool


@router.put("/labs/{lab_id}/steps/{step_key}/progress")
def update_step_progress(
    lab_id: uuid.UUID, step_key: uuid.UUID, payload: StepProgress,
    db: Session = Depends(get_db), user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    lab = _visible_lab(db, user, lab_id)
    if not lab_checklist.may_record(db, lab, user):
        raise HTTPException(status_code=403, detail="请先加入已发布的课程")
    if step_key not in lab_checklist.step_keys(lab):
        raise HTTPException(status_code=404, detail="实验步骤已更新，请刷新页面")
    return lab_checklist.set_step(db, lab, user, step_key, payload.completed)


@router.post("/labs")
def create_lab(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles:
        raise HTTPException(status_code=403, detail="权限不足")
    slug = str(payload.get("slug", "")).strip()
    if not slug:
        raise HTTPException(status_code=422, detail="slug 必填")
    if db.scalar(select(Lab).where(Lab.slug == slug)):
        raise HTTPException(status_code=409, detail="实验标识已存在")
    lab = Lab(
        slug=slug,
        title=str(payload.get("title", slug)),
        category=str(payload.get("category", "rnaseq")),
        summary=payload.get("summary"),
        introduction=payload.get("introduction"),
        objectives=payload.get("objectives", []),
        background=payload.get("background"),
        steps=payload.get("steps", []),
        expected_output=payload.get("expectedOutput"),
        validation_criteria=payload.get("validationCriteria", []),
        submission_requirements=payload.get("submissionRequirements", {}),
        environment_id=str(payload.get("environment", {}).get("id", "bioinfo-base")),
        environment_version=str(payload.get("environment", {}).get("version", "1.0.0")),
        resource_profile=str(payload.get("resourceProfile", "standard")),
        dataset_slugs=payload.get("datasets", []),
        course_id=uuid.UUID(payload["courseId"]) if payload.get("courseId") else None,
        duration_minutes=int(payload.get("durationMinutes", 60) or 60),
        status=str(payload.get("status", "published")),
    )
    db.add(lab)
    db.commit()
    db.refresh(lab)
    record(db, "lab.create", actor=user, target_type="lab", target_id=lab.id, detail={"slug": slug})
    return _lab_dict(lab)


@router.get("/assignments")
def list_assignments(
    course_id: str | None = None,
    lab_id: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    roles = effective_roles(db, user)
    stmt = select(Assignment)
    if course_id:
        stmt = stmt.where(Assignment.course_id == uuid.UUID(course_id))
    if lab_id:
        stmt = stmt.where(Assignment.lab_id == uuid.UUID(lab_id))
    if ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles:
        # 学生只看到自己已选课程关联的作业
        stmt = stmt.where(available_assignments(user.id))
    items = db.scalars(stmt.order_by(Assignment.due_at.asc().nullslast())).all()
    return {"items": [_assignment_dict(a) for a in items]}


@router.post("/assignments")
def create_assignment(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles:
        raise HTTPException(status_code=403, detail="权限不足")
    due = payload.get("dueAt")
    assignment = Assignment(
        title=str(payload.get("title", "未命名作业")),
        description=payload.get("description"),
        lab_id=uuid.UUID(payload["labId"]) if payload.get("labId") else None,
        course_id=uuid.UUID(payload["courseId"]) if payload.get("courseId") else None,
        due_at=datetime.fromisoformat(due) if due else None,
        required_files=payload.get("requiredFiles", []),
        max_score=int(payload.get("maxScore", 100) or 100),
        status=str(payload.get("status", "published")),
        created_by=user.id,
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    return _assignment_dict(assignment)
