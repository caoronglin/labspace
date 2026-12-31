"""Self-reported lab-step progress. It is not a grade or execution proof.

Step UUIDs are derived from the immutable lab UUID and the current instructional
content. Rewording or changing a task does not silently inherit a completion
for a materially different task. Existing course and submission records remain
untouched; LearningProgress already has a per-user/entity unique constraint.
"""
from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .learning_access import available_course_ids
from .models import Course, CourseEnrollment, Lab, LearningProgress, ROLE_ADMIN, ROLE_INSTRUCTOR, User

ENTITY = "lab_step"


def step_keys(lab: Lab) -> list[uuid.UUID]:
    return [
        uuid.uuid5(lab.id, json.dumps([i, step], sort_keys=True, ensure_ascii=False))
        for i, step in enumerate(lab.steps or [])
    ]


def may_record(db: Session, lab: Lab, user: User) -> bool:
    if lab.status != "published":
        return False
    if lab.course_id is None:
        return True
    return db.scalar(available_course_ids(user.id, joined=True).where(Course.id == lab.course_id)) is not None


def checklist(db: Session, lab: Lab, user: User) -> dict:
    keys = step_keys(lab)
    completed = set(db.scalars(select(LearningProgress.entity_id).where(
        LearningProgress.user_id == user.id, LearningProgress.entity_type == ENTITY,
        LearningProgress.status == "completed", LearningProgress.entity_id.in_(keys)
    ))) if keys else set()
    return {"canRecord": may_record(db, lab, user),
            "items": [{"key": str(key), "completed": key in completed} for key in keys]}


def set_step(db: Session, lab: Lab, user: User, key: uuid.UUID, completed: bool) -> dict:
    # Serialize first-time progress inserts for this user across application
    # workers sharing PostgreSQL, rather than racing the unique constraint.
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
    row = db.scalar(select(LearningProgress).where(
        LearningProgress.user_id == user.id, LearningProgress.entity_type == ENTITY,
        LearningProgress.entity_id == key
    ))
    if row is None:
        row = LearningProgress(user_id=user.id, entity_type=ENTITY, entity_id=key, started_at=datetime.now(UTC))
        db.add(row)
    row.status = "completed" if completed else "in_progress"
    row.progress = 100.0 if completed else 0.0
    row.completed_at = datetime.now(UTC) if completed else None
    db.commit()
    return checklist(db, lab, user)


def class_checklist(db: Session, lab: Lab, user: User, roles: set[str]) -> dict | None:
    if lab.course_id is None:
        return None
    course = db.get(Course, lab.course_id)
    if not course or not (ROLE_ADMIN in roles or (ROLE_INSTRUCTOR in roles and course.instructor_id == user.id)):
        return None
    enrolled = select(CourseEnrollment.user_id).where(CourseEnrollment.course_id == course.id)
    total = db.scalar(select(func.count()).select_from(CourseEnrollment).where(CourseEnrollment.course_id == course.id)) or 0
    keys = step_keys(lab)
    rows = db.execute(select(LearningProgress.entity_id, func.count()).where(
        LearningProgress.entity_type == ENTITY, LearningProgress.status == "completed",
        LearningProgress.user_id.in_(enrolled), LearningProgress.entity_id.in_(keys)
    ).group_by(LearningProgress.entity_id))
    counts = dict(rows.all())
    return {"enrolled": total, "completed": [counts.get(key, 0) for key in keys]}
