"""实验（Lab）与作业（Assignment）。"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StrictBool, StrictInt
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    Assignment,
    Course,
    Lab,
    User,
)
from .. import lab_checklist
from ..learning_access import available_assignments, available_labs
from ..rbac import TEACHING_ROLES, effective_roles
from ..security import current_user, require_csrf
from ..submission_rules import file_key, upload_rules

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


def _assignment_dict(a: Assignment, lab: Lab | None = None) -> dict:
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
        "uploadRules": upload_rules(lab).as_dict(),
    }


def _managed_course(db: Session, user: User, roles: list[str], course_id: uuid.UUID | None) -> Course | None:
    if course_id is None:
        return None
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(404, "课程不存在")
    if ROLE_ADMIN not in roles and course.instructor_id != user.id:
        raise HTTPException(403, "仅课程负责人或管理员可添加实验和作业")
    return course


def _optional_uuid(value) -> uuid.UUID | None:
    if not value:
        return None
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        raise HTTPException(422, "课程或实验编号无效") from None


@router.get("/labs")
def list_labs(
    category: str | None = None,
    keyword: str | None = None,
    course_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    stmt = select(Lab).where(Lab.status != "archived")
    if not (set(effective_roles(db, user)) & TEACHING_ROLES):
        stmt = stmt.where(available_labs(user.id))
    if category:
        stmt = stmt.where(Lab.category == category)
    if course_id:
        stmt = stmt.where(Lab.course_id == course_id)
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
    course_id = _optional_uuid(payload.get("courseId"))
    _managed_course(db, user, roles, course_id)
    steps = payload.get("steps", [])
    if not isinstance(steps, list) or any(not isinstance(step, dict)
            or not isinstance(step.get("id"), str) or not step["id"].strip()
            or not isinstance(step.get("title"), str) or not step["title"].strip() for step in steps):
        raise HTTPException(422, "实验步骤需要唯一 id、标题及步骤列表")
    if len({str(step["id"]) for step in steps}) != len(steps):
        raise HTTPException(422, "实验步骤 id 不能重复")
    environment = payload.get("environment", {})
    requirements = payload.get("submissionRequirements", {})
    duration = payload.get("durationMinutes", 60)
    status = payload.get("status", "published")
    if not isinstance(environment, dict) or not isinstance(requirements, dict):
        raise HTTPException(422, "实验环境和提交要求必须为对象")
    if type(duration) is not int or duration <= 0 or duration > 10080:
        raise HTTPException(422, "实验时长须为 1 至 10080 分钟的整数")
    if not isinstance(status, str) or status not in {"draft", "published", "archived"}:
        raise HTTPException(422, "实验发布状态无效")
    for prop in ("objectives", "validationCriteria", "datasets"):
        value = payload.get(prop, [])
        if not isinstance(value, list) or any(not isinstance(item, str) for item in value):
            raise HTTPException(422, f"{prop} 必须为文本列表")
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
        steps=steps,
        expected_output=payload.get("expectedOutput"),
        validation_criteria=payload.get("validationCriteria", []),
        submission_requirements=requirements,
        environment_id=str(environment.get("id", "bioinfo-base")),
        environment_version=str(environment.get("version", "1.0.0")),
        resource_profile=str(payload.get("resourceProfile", "standard")),
        dataset_slugs=payload.get("datasets", []),
        course_id=course_id,
        duration_minutes=duration,
        status=status,
    )
    db.add(lab)
    db.commit()
    db.refresh(lab)
    record(db, "lab.create", actor=user, target_type="lab", target_id=lab.id, detail={"slug": slug})
    return _lab_dict(lab)


@router.get("/assignments")
def list_assignments(
    course_id: uuid.UUID | None = None,
    lab_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    roles = effective_roles(db, user)
    stmt = select(Assignment)
    if course_id:
        stmt = stmt.where(Assignment.course_id == course_id)
    if lab_id:
        stmt = stmt.where(Assignment.lab_id == lab_id)
    if not (set(roles) & TEACHING_ROLES):
        # 学生只看到自己已选课程关联的作业
        stmt = stmt.where(available_assignments(user.id))
    items = db.scalars(stmt.order_by(Assignment.due_at.asc().nullslast())).all()
    lab_ids = {a.lab_id for a in items if a.lab_id}
    labs = {lab.id: lab for lab in db.scalars(select(Lab).where(Lab.id.in_(lab_ids)))} if lab_ids else {}
    return {"items": [_assignment_dict(a, labs.get(a.lab_id)) for a in items]}


class AssignmentCreate(BaseModel):
    title: Annotated[str, Field(min_length=1, max_length=255)] = "未命名作业"
    description: Annotated[str | None, Field(max_length=20000)] = None
    courseId: uuid.UUID | None = None
    labId: uuid.UUID | None = None
    dueAt: datetime | None = None
    requiredFiles: Annotated[list[Annotated[str, Field(min_length=1, max_length=255)]], Field(max_length=20)] = Field(default_factory=list)
    maxScore: Annotated[StrictInt, Field(ge=1, le=1000)] = 100
    status: str = "published"


@router.post("/assignments")
def create_assignment(
    payload: AssignmentCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles:
        raise HTTPException(status_code=403, detail="权限不足")
    lab = db.get(Lab, payload.labId) if payload.labId else None
    if payload.labId and lab is None:
        raise HTTPException(404, "实验不存在")
    course_id = payload.courseId or (lab.course_id if lab else None)
    if lab and lab.course_id is not None and course_id != lab.course_id:
        raise HTTPException(422, "作业所属课程必须和实验所属课程一致")
    _managed_course(db, user, roles, course_id)
    if payload.status not in {"draft", "published", "archived"} or not payload.title.strip():
        raise HTTPException(422, "作业标题或发布状态无效")
    required_names = [file_key(name) for name in payload.requiredFiles]
    if any(not name or name.startswith(".") for name in required_names) or len(set(required_names)) != len(required_names):
        raise HTTPException(422, "必交文件名不能为空或重复")
    if any(not upload_rules(lab).accepts(name) for name in required_names):
        raise HTTPException(422, "必交文件格式与关联实验的上传限制冲突")
    due = payload.dueAt
    if due is not None and due.tzinfo is None:
        due = due.replace(tzinfo=UTC)
    assignment = Assignment(
        title=payload.title.strip(),
        description=payload.description,
        lab_id=payload.labId,
        course_id=course_id,
        due_at=due,
        required_files=payload.requiredFiles,
        max_score=payload.maxScore,
        status=payload.status,
        created_by=user.id,
    )
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    return _assignment_dict(assignment, lab)
