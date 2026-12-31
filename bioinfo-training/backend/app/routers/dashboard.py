"""学生/教师首页看板聚合数据。全部来自数据库与真实系统状态。"""
from __future__ import annotations

from datetime import UTC, datetime

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    SESSION_ACTIVE,
    Assignment,
    AuditEvent,
    Course,
    CourseEnrollment,
    LearningProgress,
    Notification,
    Submission,
    TerminalSession,
    User,
    Workspace,
)
from ..learning_access import available_assignments
from ..rbac import effective_roles
from ..security import current_user
from ..terminal import manager
from ..workspaces import human_bytes, refresh_usage

router = APIRouter(prefix="/api/v1/dashboard", tags=["看板"])


def _average_course_progress(enrollments: list[CourseEnrollment]) -> float:
    if not enrollments:
        return 0.0
    return round(sum(item.progress for item in enrollments) / len(enrollments), 1)



@router.get("")
def dashboard(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    settings = get_settings()
    roles = set(effective_roles(db, user))
    teaching = bool(roles & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA})

    enrollments = db.scalars(
        select(CourseEnrollment).where(CourseEnrollment.user_id == user.id)
    ).all()
    course_ids = [e.course_id for e in enrollments]
    progress_rows = db.scalars(
        select(LearningProgress).where(LearningProgress.user_id == user.id)
    ).all()
    completed_lesson_ids = {
        row.entity_id
        for row in progress_rows
        if row.entity_type == "lesson" and row.status == "completed"
    }
    courses = []
    for cid in course_ids:
        course = db.get(Course, cid)
        if course is None:
            continue
        lessons = course.modules or []
        course_lessons = [
            lesson
            for module in (course.modules or [])
            for lesson in (module.lessons or [])
        ]
        next_lesson = next(
            (lesson for lesson in course_lessons if lesson.id not in completed_lesson_ids),
            None,
        )
        courses.append(
            {
                "id": str(course.id),
                "code": course.code,
                "title": course.title,
                "category": course.category,
                "progress": next(
                    (e.progress for e in enrollments if e.course_id == cid), 0.0
                ),
                "moduleCount": len(lessons),
                "lessonCount": len(course_lessons),
                "nextLessonId": str(next_lesson.id) if next_lesson else None,
                "nextLessonTitle": next_lesson.title if next_lesson else None,
            }
        )

    avg_progress = _average_course_progress(enrollments)

    pending = []
    pending_stmt = select(Assignment).where(Assignment.status == "published")
    if not teaching:
        pending_stmt = pending_stmt.where(available_assignments(user.id))
    submitted = select(Submission.id).where(
        Submission.assignment_id == Assignment.id, Submission.user_id == user.id,
    ).exists()
    for assignment in db.scalars(pending_stmt.where(~submitted)).all():
        if assignment.course_id and assignment.course_id not in course_ids:
            continue
        pending.append(
            {
                "id": str(assignment.id),
                "title": assignment.title,
                "dueAt": assignment.due_at.isoformat() if assignment.due_at else None,
                "requiredFiles": assignment.required_files,
                "courseId": str(assignment.course_id) if assignment.course_id else None,
                # labId：前端「去提交」要跳到 /submissions?labId=…，
                # 而 /submissions 是按 assignment 的 labId 过滤的。
                # 之前这里只给了 courseId，前端只能传错值 → 作业列表恒为空。
                "labId": str(assignment.lab_id) if assignment.lab_id else None,
            }
        )

    ws = db.query(Workspace).filter(Workspace.user_id == user.id).one_or_none()
    if ws is not None:
        ws = refresh_usage(db, ws)

    session_row = db.scalar(
        select(TerminalSession)
        .where(TerminalSession.user_id == user.id, TerminalSession.status == SESSION_ACTIVE)
        .order_by(TerminalSession.created_at.desc())
    )
    terminal_status = {
        "active": session_row is not None,
        "sessionId": str(session_row.id) if session_row else None,
        "profile": session_row.resource_profile if session_row else None,
        "startedAt": session_row.started_at.isoformat() if session_row and session_row.started_at else None,
        "activeSessions": len(manager.active_sessions()),
        "maxSessions": settings.global_max_active_sessions,
    }

    recent = db.scalars(
        select(AuditEvent)
        .where(AuditEvent.actor_id == user.id)
        .order_by(AuditEvent.created_at.desc())
        .limit(12)
    ).all()

    notifications = db.scalars(
        select(Notification)
        .where((Notification.user_id == user.id) | (Notification.user_id.is_(None)))
        .order_by(Notification.created_at.desc())
        .limit(8)
    ).all()

    payload = {
        "user": {
            "username": user.username,
            "displayName": user.display_name,
            "roles": sorted(roles),
        },
        "courses": courses,
        "learning": {
            "averageProgress": avg_progress,
            "enrolledCourses": len(courses),
            "pendingAssignments": len(pending),
        },
        "pendingAssignments": pending,
        "workspace": {
            "slug": ws.slug if ws else None,
            "path": ws.path if ws else None,
            "sizeBytes": ws.size_bytes if ws else 0,
            "sizeText": human_bytes(ws.size_bytes) if ws else "0 B",
            "quotaBytes": ws.quota_bytes if ws else 0,
            "quotaText": human_bytes(ws.quota_bytes) if ws else "0 B",
            "usagePercent": round(ws.size_bytes / ws.quota_bytes * 100, 2)
            if ws and ws.quota_bytes
            else 0,
            "fileCount": ws.file_count if ws else 0,
        },
        "terminal": terminal_status,
        "recentActivity": [
            {
                "id": str(r.id),
                "action": r.action,
                "createdAt": r.created_at.isoformat() if r.created_at else None,
                "targetType": r.target_type,
            }
            for r in recent
        ],
        "announcements": [
            {
                "id": str(n.id),
                "level": n.level,
                "title": n.title,
                "body": n.body,
                "createdAt": n.created_at.isoformat() if n.created_at else None,
            }
            for n in notifications
        ],
        "generatedAt": datetime.now(UTC).isoformat(),
    }

    if teaching:
        pending_reviews = db.scalar(
            select(func.count())
            .select_from(Submission)
            .where(Submission.status == "submitted")
        ) or 0
        students = db.scalar(
            select(func.count()).select_from(User).where(User.primary_role == "student")
        ) or 0
        payload["teaching"] = {
            "pendingReviews": pending_reviews,
            "studentCount": students,
            "courseCount": db.scalar(select(func.count()).select_from(Course)) or 0,
        }
    return payload
