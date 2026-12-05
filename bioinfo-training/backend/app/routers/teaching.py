"""教学管理视图：教师/助教/管理员可访问。"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Assignment,
    Course,
    CourseEnrollment,
    Lab,
    Submission,
    User,
    UserProfile,
)
from ..rbac import require_teacher
from ..workspaces import human_bytes

router = APIRouter(prefix="/api/v1/teaching", tags=["教学管理"])


@router.get("/students")
def list_students(
    keyword: str = Query("", description="按姓名/邮箱/学号模糊匹配"),
    db: Session = Depends(get_db),
    user: User = Depends(require_teacher),
) -> dict:
    """教师查看学生名单与学习进度（只读，不含任何凭据）。"""
    q = (keyword or "").strip().lower()
    rows = db.scalars(select(User).order_by(User.created_at.desc())).all()
    items = []
    for student in rows:
        if student.primary_role != "student" and "student" not in (
            student.primary_role or ""
        ):
            # 仅列出学生角色账号；教师角色账号在课程管理中处理
            if student.primary_role not in ("student",):
                continue
        profile = (
            db.query(UserProfile)
            .filter(UserProfile.user_id == student.id)
            .one_or_none()
        )
        enrollments = db.scalars(
            select(CourseEnrollment).where(CourseEnrollment.user_id == student.id)
        ).all()
        avg = (
            round(sum(e.progress for e in enrollments) / len(enrollments), 1)
            if enrollments
            else 0.0
        )
        submissions = db.scalar(
            select(func.count())
            .select_from(Submission)
            .where(Submission.user_id == student.id)
        ) or 0
        haystack = " ".join(
            filter(
                None,
                [
                    student.username or "",
                    student.display_name or "",
                    student.email or "",
                    profile.student_no if profile else None,
                    profile.major if profile else None,
                ],
            )
        ).lower()
        if q and q not in haystack:
            continue
        items.append(
            {
                "id": str(student.id),
                "username": student.username,
                "displayName": student.display_name,
                "email": student.email,
                "status": student.status,
                "lastLoginAt": student.last_login_at.isoformat()
                if student.last_login_at
                else None,
                "studentNo": profile.student_no if profile else None,
                "major": profile.major if profile else None,
                "grade": profile.grade if profile else None,
                "institution": profile.institution if profile else None,
                "enrolledCourses": len(enrollments),
                "averageProgress": avg,
                "submissionCount": submissions,
            }
        )
    return {"items": items, "total": len(items)}


@router.get("/courses")
def teaching_courses(
    db: Session = Depends(get_db),
    user: User = Depends(require_teacher),
) -> dict:
    """课程 + 选课人数 + 作业数量。"""
    rows = db.scalars(select(Course).order_by(Course.created_at.desc())).all()
    items = []
    for course in rows:
        enrolled = db.scalar(
            select(func.count())
            .select_from(CourseEnrollment)
            .where(CourseEnrollment.course_id == course.id)
        ) or 0
        assignments = db.scalar(
            select(func.count())
            .select_from(Assignment)
            .where(Assignment.course_id == course.id)
        ) or 0
        labs = db.scalar(
            select(func.count()).select_from(Lab).where(Lab.course_id == course.id)
        ) or 0
        items.append(
            {
                "id": str(course.id),
                "code": course.code,
                "title": course.title,
                "category": course.category,
                "summary": course.summary,
                "objectives": course.objectives or [],
                "status": course.status,
                "isPublic": course.is_public,
                "estimatedHours": course.estimated_hours,
                "instructorId": str(course.instructor_id) if course.instructor_id else None,
                "enrolledCount": enrolled,
                "assignmentCount": assignments,
                "labCount": labs,
                "createdAt": course.created_at.isoformat() if course.created_at else None,
            }
        )
    return {"items": items}


@router.get("/assignments")
def teaching_assignments(
    db: Session = Depends(get_db),
    user: User = Depends(require_teacher),
) -> dict:
    """作业 + 提交统计。"""
    rows = db.scalars(
        select(Assignment).order_by(Assignment.created_at.desc())
    ).all()
    items = []
    for assignment in rows:
        submitted = db.scalar(
            select(func.count())
            .select_from(Submission)
            .where(Submission.assignment_id == assignment.id)
        ) or 0
        pending = db.scalar(
            select(func.count())
            .select_from(Submission)
            .where(
                Submission.assignment_id == assignment.id,
                Submission.status == "submitted",
            )
        ) or 0
        items.append(
            {
                "id": str(assignment.id),
                "labId": str(assignment.lab_id) if assignment.lab_id else None,
                "courseId": str(assignment.course_id) if assignment.course_id else None,
                "title": assignment.title,
                "description": assignment.description,
                "dueAt": assignment.due_at.isoformat() if assignment.due_at else None,
                "requiredFiles": assignment.required_files or [],
                "maxScore": assignment.max_score,
                "status": assignment.status,
                "submissionCount": submitted,
                "pendingReviewCount": pending,
            }
        )
    return {"items": items}


@router.get("/overview")
def teaching_overview(
    db: Session = Depends(get_db),
    user: User = Depends(require_teacher),
) -> dict:
    """教学概览统计。"""
    students = db.scalar(
        select(func.count()).select_from(User).where(User.primary_role == "student")
    ) or 0
    courses = db.scalar(select(func.count()).select_from(Course)) or 0
    labs = db.scalar(select(func.count()).select_from(Lab)) or 0
    published = db.scalar(
        select(func.count())
        .select_from(Assignment)
        .where(Assignment.status == "published")
    ) or 0
    pending = db.scalar(
        select(func.count())
        .select_from(Submission)
        .where(Submission.status == "submitted")
    ) or 0
    storage = 0
    for row in db.scalars(select(Submission)).all():
        storage += sum(f.size_bytes or 0 for f in row.files)
    return {
        "students": students,
        "courses": courses,
        "labs": labs,
        "publishedAssignments": published,
        "pendingReviews": pending,
        "submissionStorageBytes": storage,
        "submissionStorageText": human_bytes(storage),
        "generatedAt": None,
    }
