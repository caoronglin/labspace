"""当前用户资料与学习记录。"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..db import get_db
from ..models import (
    CourseEnrollment,
    LearningProgress,
    Submission,
    User,
    UserProfile,
    Workspace,
)
from ..rbac import effective_roles
from ..security import current_user, require_csrf

router = APIRouter(prefix="/api/v1/users", tags=["用户"])


@router.get("/me")
def me(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    profile = db.query(UserProfile).filter(UserProfile.user_id == user.id).one_or_none()
    ws = db.query(Workspace).filter(Workspace.user_id == user.id).one_or_none()
    return {
        "id": str(user.id),
        "username": user.username,
        "displayName": user.display_name,
        "email": user.email,
        "avatar": user.avatar,
        "primaryRole": user.primary_role,
        "roles": effective_roles(db, user),
        "status": user.status,
        "locale": user.locale,
        "lastLoginAt": user.last_login_at.isoformat() if user.last_login_at else None,
        "profile": {
            "studentNo": profile.student_no if profile else None,
            "major": profile.major if profile else None,
            "grade": profile.grade if profile else None,
            "institution": profile.institution if profile else None,
            "advisor": profile.advisor if profile else None,
            "phone": profile.phone if profile else None,
            "bio": profile.bio if profile else None,
            "interests": profile.interests if profile else None,
        },
        "workspace": {"slug": ws.slug, "path": ws.path} if ws else None,
    }


@router.put("/me/profile")
def update_profile(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    profile = db.query(UserProfile).filter(UserProfile.user_id == user.id).one_or_none()
    if profile is None:
        profile = UserProfile(user_id=user.id)
        db.add(profile)
    mapping = {
        "studentNo": "student_no",
        "major": "major",
        "grade": "grade",
        "institution": "institution",
        "advisor": "advisor",
        "phone": "phone",
        "bio": "bio",
        "interests": "interests",
    }
    for key, column in mapping.items():
        if key in payload:
            setattr(profile, column, payload[key])
    if payload.get("displayName"):
        user.display_name = str(payload["displayName"])
    db.commit()
    record(db, "user.profile.update", actor=user, target_type="user", target_id=user.id)
    return {"ok": True}


@router.get("/me/progress")
def my_progress(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    rows = db.scalars(
        select(LearningProgress).where(LearningProgress.user_id == user.id)
    ).all()
    enrollments = db.scalars(
        select(CourseEnrollment).where(CourseEnrollment.user_id == user.id)
    ).all()
    return {
        "progress": [
            {
                "id": str(p.id),
                "entityType": p.entity_type,
                "entityId": str(p.entity_id),
                "status": p.status,
                "progress": p.progress,
                "score": p.score,
                "completedAt": p.completed_at.isoformat() if p.completed_at else None,
            }
            for p in rows
        ],
        "enrollments": [
            {
                "courseId": str(e.course_id),
                "status": e.status,
                "progress": e.progress,
                "enrolledAt": e.created_at.isoformat() if e.created_at else None,
            }
            for e in enrollments
        ],
    }


@router.get("/me/submissions")
def my_submissions(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    rows = db.scalars(
        select(Submission)
        .where(Submission.user_id == user.id)
        .order_by(Submission.created_at.desc())
    ).all()
    return {
        "items": [
            {
                "id": str(s.id),
                "assignmentId": str(s.assignment_id),
                "status": s.status,
                "score": s.score,
                "attempt": s.attempt,
                "submittedAt": s.submitted_at.isoformat() if s.submitted_at else None,
            }
            for s in rows
        ]
    }
