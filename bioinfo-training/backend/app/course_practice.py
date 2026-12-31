"""Private, optional, account-synchronized formative practice records.

The client may store answers to current static practice material, but can
never write a formal score, lesson completion or teacher review through this API.
"""
from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from .learning_access import available_course_ids
from .models import Course, CourseModule, CoursePracticeRecord, User
from .rbac import TEACHING_ROLES, effective_roles

AnswerIndex = Annotated[StrictInt, Field(ge=0, le=31)]
ReviewText = Annotated[str, Field(min_length=1, max_length=600)]


class FormativeState(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answers: Annotated[dict[str, AnswerIndex], Field(max_length=200)] = Field(default_factory=dict)
    submitted: StrictBool = False
    checkedReviews: Annotated[list[ReviewText], Field(max_length=100)] = Field(default_factory=list)

    @field_validator("answers")
    @classmethod
    def validate_answer_keys(cls, value):
        if any(not key.strip() or len(key) > 180 or any(ord(c) < 32 for c in key) for key in value):
            raise ValueError("自测题目标识无效")
        return value


class PracticeSave(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expectedRevision: Annotated[StrictInt, Field(ge=0, le=2147483646)]
    contentKey: Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")]
    state: FormativeState


def access(db: Session, user: User, course_id: uuid.UUID, module_id: uuid.UUID) -> bool:
    course = db.get(Course, course_id)
    module = db.get(CourseModule, module_id)
    if course is None or module is None or module.course_id != course.id:
        raise HTTPException(404, "章节不存在")
    if not (set(effective_roles(db, user)) & TEACHING_ROLES):
        visible = db.scalar(available_course_ids(user.id).where(Course.id == course.id))
        if visible is None:
            raise HTTPException(404, "章节不存在")
    return db.scalar(available_course_ids(user.id, joined=True).where(Course.id == course.id)) is not None


def view(db: Session, user_id: uuid.UUID, module_id: uuid.UUID, can_sync: bool) -> dict:
    if not can_sync:
        return {"canSync": False, "record": None}
    row = db.get(CoursePracticeRecord, (user_id, module_id))
    return {"canSync": True, "record": None if row is None else {
        "revision": row.revision, "contentKey": row.content_key, "state": row.state,
        "updatedAt": row.updated_at.isoformat() if row.updated_at else None,
    }}


def save(db: Session, user: User, course_id: uuid.UUID, module_id: uuid.UUID, payload: PracticeSave) -> dict:
    # Serialize per-user updates across workers, including the first insert.
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    if not access(db, user, course_id, module_id):
        raise HTTPException(403, "请先加入已发布课程")
    row = db.get(CoursePracticeRecord, (user.id, module_id))
    current = row.revision if row else 0
    if payload.expectedRevision != current:
        raise HTTPException(409, "账号自测记录已更新，请先刷新或恢复后再保存")
    if row is None:
        row = CoursePracticeRecord(user_id=user.id, module_id=module_id)
        db.add(row)
    row.revision = current + 1
    row.content_key = payload.contentKey
    row.state = payload.state.model_dump()
    db.commit()
    return view(db, user.id, module_id, True)
