"""课程 / 章节 / 选课 / 学习进度。"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from pydantic import BaseModel, StrictBool
from sqlalchemy.orm import Session

from ..db import get_db
from .. import course_practice
from ..learning_access import available_assignments, available_course_ids, enrolled_ids
from ..models import (
    Assignment,
    Course,
    CourseEnrollment,
    CourseModule,
    Lab,
    LearningProgress,
    Lesson,
    User,
)
from ..rbac import ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_STUDENT, ROLE_TA, effective_roles
from ..security import current_user, require_csrf

router = APIRouter(prefix="/api/v1/courses", tags=["课程"])

COURSE_STATUSES = {"draft", "published", "archived"}
TEACHING_ROLES = {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}


def _teaching_roles(db: Session, user: User) -> set[str]:
    return set(effective_roles(db, user)) & TEACHING_ROLES


def _can_manage_course(db: Session, user: User, course: Course) -> bool:
    roles = set(effective_roles(db, user))
    if ROLE_ADMIN in roles:
        return True
    return ROLE_INSTRUCTOR in roles and course.instructor_id == user.id


def _course_readiness(course: Course, modules: list[CourseModule], lessons: list[Lesson]) -> dict:
    checks = [
        {"key": "summary", "label": "课程简介", "passed": bool((course.summary or "").strip())},
        {"key": "objectives", "label": "学习目标", "passed": any(str(item).strip() for item in (course.objectives or []))},
        {"key": "modules", "label": "至少一个章节", "passed": bool(modules)},
        {"key": "lessons", "label": "至少一个课时", "passed": bool(lessons)},
    ]
    return {"ready": all(item["passed"] for item in checks), "checks": checks}


def _course_dict(course: Course, db: Session, user: User) -> dict:
    module_count = db.scalar(select(func.count()).select_from(CourseModule).where(CourseModule.course_id == course.id)) or 0
    lesson_count = db.scalar(select(func.count()).select_from(Lesson).where(Lesson.course_id == course.id)) or 0
    enrollment = db.scalar(select(CourseEnrollment).where(
        CourseEnrollment.course_id == course.id, CourseEnrollment.user_id == user.id
    ))
    return _course_summary(course, module_count, lesson_count, enrollment)


def _course_summary(course: Course, module_count: int, lesson_count: int, enrollment: CourseEnrollment | None) -> dict:
    return {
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
        "moduleCount": module_count,
        "lessonCount": lesson_count,
        "enrolled": enrollment is not None,
        "progress": enrollment.progress if enrollment else 0.0,
        "createdAt": course.created_at.isoformat() if course.created_at else None,
    }


@router.get("")
def list_courses(
    category: str | None = None,
    keyword: str | None = None,
    mine: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    stmt = select(Course)
    if category:
        stmt = stmt.where(Course.category == category)
    if keyword:
        like = f"%{keyword}%"
        stmt = stmt.where(Course.title.ilike(like) | Course.code.ilike(like))
    if mine:
        stmt = stmt.where(Course.id.in_(enrolled_ids(user.id)))
    if not _teaching_roles(db, user):
        stmt = stmt.where(Course.id.in_(available_course_ids(user.id)))
    courses = db.scalars(stmt.order_by(Course.created_at.desc())).all()
    ids = [course.id for course in courses]
    if not ids:
        return {"items": []}
    # Three batched queries instead of loading course modules and per-course
    # enrollment/count queries for every catalogue card.
    module_counts = dict(db.execute(select(CourseModule.course_id, func.count()).where(
        CourseModule.course_id.in_(ids)
    ).group_by(CourseModule.course_id)).all())
    lesson_counts = dict(db.execute(select(Lesson.course_id, func.count()).where(
        Lesson.course_id.in_(ids)
    ).group_by(Lesson.course_id)).all())
    enrollment_by_course = {row.course_id: row for row in db.scalars(select(CourseEnrollment).where(
        CourseEnrollment.user_id == user.id, CourseEnrollment.course_id.in_(ids)
    ))}
    return {"items": [_course_summary(c, module_counts.get(c.id, 0), lesson_counts.get(c.id, 0),
                                      enrollment_by_course.get(c.id)) for c in courses]}


@router.get("/categories")
def categories(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    stmt = select(Course.category, func.count(Course.id))
    if not _teaching_roles(db, user):
        stmt = stmt.where(Course.id.in_(available_course_ids(user.id)))
    rows = db.execute(stmt.group_by(Course.category)).all()
    labels = {
        "linux": "Linux 基础",
        "fastq": "FASTQ 质控",
        "rnaseq": "RNA-seq",
        "bsaseq": "BSA-seq",
        "snp": "SNP Calling",
        "genome": "基因组比较",
        "pacbio": "PacBio HiFi",
        "ont": "ONT 测序",
        "methylation": "DNA 甲基化",
        "singlecell": "单细胞转录组",
        "bioinformatics": "生物信息学",
    }
    return {
        "items": [{"value": value, "label": labels.get(value, value), "count": count} for value, count in rows]
    }


@router.post("")
def create_course(
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles:
        raise HTTPException(status_code=403, detail="权限不足")
    code = str(payload.get("code", "")).strip()
    title = str(payload.get("title", "")).strip()
    if not code or not title:
        raise HTTPException(status_code=422, detail="code 与 title 必填")
    if db.scalar(select(Course).where(Course.code == code)):
        raise HTTPException(status_code=409, detail="课程编号已存在")
    course = Course(
        code=code,
        title=title,
        category=str(payload.get("category", "linux")),
        summary=payload.get("summary"),
        objectives=payload.get("objectives", []),
        instructor_id=user.id,
        is_public=bool(payload.get("isPublic", False)),
        estimated_hours=float(payload.get("estimatedHours", 0) or 0),
        status="draft",
    )
    db.add(course)
    db.commit()
    db.refresh(course)
    return _course_dict(course, db, user)


@router.patch("/{course_id}")
def update_course(
    course_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    if not _can_manage_course(db, user, course):
        raise HTTPException(status_code=403, detail="仅课程负责人或管理员可修改")

    if "code" in payload:
        code = str(payload.get("code") or "").strip()
        if not code:
            raise HTTPException(status_code=422, detail="课程编号不能为空")
        if code != course.code and db.scalar(select(Course).where(Course.code == code)):
            raise HTTPException(status_code=409, detail="课程编号已存在")
        course.code = code
    if "title" in payload:
        title = str(payload.get("title") or "").strip()
        if not title:
            raise HTTPException(status_code=422, detail="课程标题不能为空")
        course.title = title
    if "category" in payload:
        course.category = str(payload.get("category") or "linux")
    if "summary" in payload:
        course.summary = payload.get("summary")
    if "objectives" in payload:
        objectives = payload.get("objectives") or []
        if not isinstance(objectives, list):
            raise HTTPException(status_code=422, detail="objectives 必须为数组")
        course.objectives = [str(item).strip() for item in objectives if str(item).strip()][:50]
    if "isPublic" in payload:
        course.is_public = bool(payload.get("isPublic"))
    if "estimatedHours" in payload:
        course.estimated_hours = max(0.0, float(payload.get("estimatedHours") or 0))
    if "status" in payload:
        course_status = str(payload.get("status") or "")
        if course_status not in COURSE_STATUSES:
            raise HTTPException(status_code=422, detail="status 只能为 draft / published / archived")
        if course_status == "published" and course.status != "published":
            raise HTTPException(status_code=409, detail="请使用发布接口完成发布检查")
        course.status = course_status

    db.commit()
    db.refresh(course)
    return _course_dict(course, db, user)


@router.post("/{course_id}/publish")
def publish_course(
    course_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    if not _can_manage_course(db, user, course):
        raise HTTPException(status_code=403, detail="仅课程负责人或管理员可发布")
    modules = db.scalars(
        select(CourseModule).where(CourseModule.course_id == course.id).order_by(CourseModule.position)
    ).all()
    lessons = db.scalars(select(Lesson).where(Lesson.course_id == course.id)).all()
    readiness = _course_readiness(course, modules, lessons)
    if not readiness["ready"]:
        missing = "、".join(item["label"] for item in readiness["checks"] if not item["passed"])
        raise HTTPException(status_code=409, detail=f"发布前请完善：{missing}")
    course.status = "published"
    db.commit()
    db.refresh(course)
    return _course_dict(course, db, user)


@router.delete("/{course_id}")
def delete_course(
    course_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    if not _can_manage_course(db, user, course):
        raise HTTPException(status_code=403, detail="仅课程负责人或管理员可删除")
    assignment_count = (
        db.scalar(select(func.count()).select_from(Assignment).where(Assignment.course_id == course.id))
        or 0
    )
    lab_count = (
        db.scalar(select(func.count()).select_from(Lab).where(Lab.course_id == course.id)) or 0
    )
    if assignment_count or lab_count:
        raise HTTPException(
            status_code=409,
            detail=f"课程仍关联 {assignment_count} 个作业、{lab_count} 个实验，请先解除关联或归档课程",
        )
    db.delete(course)
    db.commit()
    return {"ok": True}


@router.get("/{course_id}")
def course_detail(
    course_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    teaching_roles = _teaching_roles(db, user)
    if not teaching_roles and not db.scalar(available_course_ids(user.id).where(Course.id == course.id)):
        raise HTTPException(status_code=404, detail="课程不存在")
    data = _course_dict(course, db, user)
    modules = db.scalars(
        select(CourseModule).where(CourseModule.course_id == course.id).order_by(CourseModule.position)
    ).all()
    lessons = db.scalars(select(Lesson).where(Lesson.course_id == course.id).order_by(Lesson.position)).all()
    progress_rows = db.scalars(
        select(LearningProgress).where(
            LearningProgress.user_id == user.id,
            LearningProgress.entity_type == "lesson",
            LearningProgress.entity_id.in_([lesson.id for lesson in lessons]),
        )
    ).all()
    progress_map = {str(row.entity_id): row for row in progress_rows}
    data["readiness"] = _course_readiness(course, modules, lessons)
    assignment_stmt = select(Assignment).where(Assignment.course_id == course.id)
    if not teaching_roles:
        assignment_stmt = assignment_stmt.where(available_assignments(user.id))
    data["assignments"] = [
        {
            "id": str(item.id),
            "title": item.title,
            "dueAt": item.due_at.isoformat() if item.due_at else None,
            "requiredFiles": item.required_files or [],
            "maxScore": item.max_score,
            "status": item.status,
        }
        for item in db.scalars(
            assignment_stmt.order_by(Assignment.due_at.asc().nullslast())
        ).all()
    ]
    data["modules"] = [
        {
            "id": str(m.id),
            "title": m.title,
            "position": m.position,
            "description": m.description,
            "content": m.content,
            "lessons": [
                {
                    "id": str(l.id),
                    "title": l.title,
                    "position": l.position,
                    "content": l.content,
                    "labId": str(l.lab_id) if l.lab_id else None,
                    "completed": bool(progress_map.get(str(l.id)) and progress_map[str(l.id)].status == "completed"),
                    "progress": progress_map[str(l.id)].progress if progress_map.get(str(l.id)) else 0.0,
                }
                for l in lessons
                if l.module_id == m.id
            ],
        }
        for m in modules
    ]
    next_lesson = next(
        (
            lesson
            for module in data["modules"]
            for lesson in module["lessons"]
            if not lesson["completed"]
        ),
        None,
    )
    data["nextLessonId"] = next_lesson["id"] if next_lesson else None
    return data


@router.post("/{course_id}/modules")
def create_module(
    course_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="课程不存在")
    title = str(payload.get("title") or "").strip()
    if not title:
        raise HTTPException(status_code=422, detail="章节标题不能为空")
    position = db.scalar(
        select(func.max(CourseModule.position)).where(CourseModule.course_id == course.id)
    )
    module = CourseModule(
        course_id=course.id,
        title=title,
        description=payload.get("description"),
        content=payload.get("content"),
        position=int(position or 0) + 1,
    )
    db.add(module)
    db.commit()
    db.refresh(module)
    return {"id": str(module.id), "title": module.title, "position": module.position}


@router.patch("/{course_id}/modules/{module_id}")
def update_module(
    course_id: str,
    module_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    module = db.get(CourseModule, uuid.UUID(module_id))
    if course is None or module is None or module.course_id != course.id or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="章节不存在")
    if "title" in payload:
        title = str(payload.get("title") or "").strip()
        if not title:
            raise HTTPException(status_code=422, detail="章节标题不能为空")
        module.title = title
    if "description" in payload:
        module.description = payload.get("description")
    if "content" in payload:
        module.content = payload.get("content")
    db.commit()
    return {"id": str(module.id), "title": module.title, "position": module.position}


@router.delete("/{course_id}/modules/{module_id}")
def delete_module(
    course_id: str,
    module_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    module = db.get(CourseModule, uuid.UUID(module_id))
    if course is None or module is None or module.course_id != course.id or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="章节不存在")
    db.delete(module)
    db.commit()
    return {"ok": True}


@router.post("/{course_id}/modules/{module_id}/lessons")
def create_lesson(
    course_id: str,
    module_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    module = db.get(CourseModule, uuid.UUID(module_id))
    if course is None or module is None or module.course_id != course.id or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="章节不存在")
    title = str(payload.get("title") or "").strip()
    if not title:
        raise HTTPException(status_code=422, detail="课时标题不能为空")
    position = db.scalar(
        select(func.max(Lesson.position)).where(Lesson.module_id == module.id)
    )
    lesson = Lesson(
        course_id=course.id,
        module_id=module.id,
        title=title,
        content=str(payload.get("content") or ""),
        lab_id=uuid.UUID(payload["labId"]) if payload.get("labId") else None,
        position=int(position or 0) + 1,
    )
    db.add(lesson)
    db.commit()
    db.refresh(lesson)
    return {"id": str(lesson.id), "title": lesson.title, "position": lesson.position}


@router.patch("/{course_id}/lessons/{lesson_id}")
def update_lesson(
    course_id: str,
    lesson_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    lesson = db.get(Lesson, uuid.UUID(lesson_id))
    if course is None or lesson is None or lesson.course_id != course.id or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="课时不存在")
    if "title" in payload:
        title = str(payload.get("title") or "").strip()
        if not title:
            raise HTTPException(status_code=422, detail="课时标题不能为空")
        lesson.title = title
    if "content" in payload:
        lesson.content = str(payload.get("content") or "")
    if "labId" in payload:
        lesson.lab_id = uuid.UUID(payload["labId"]) if payload.get("labId") else None
    db.commit()
    return {"id": str(lesson.id), "title": lesson.title, "position": lesson.position}


@router.delete("/{course_id}/lessons/{lesson_id}")
def delete_lesson(
    course_id: str,
    lesson_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    lesson = db.get(Lesson, uuid.UUID(lesson_id))
    if course is None or lesson is None or lesson.course_id != course.id or not _can_manage_course(db, user, course):
        raise HTTPException(status_code=404, detail="课时不存在")
    db.delete(lesson)
    db.commit()
    return {"ok": True}


@router.post("/{course_id}/enroll")
def enroll(
    course_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    if course.status != "published" and not _teaching_roles(db, user):
        raise HTTPException(status_code=404, detail="课程未发布")
    existing = db.scalar(
        select(CourseEnrollment).where(
            CourseEnrollment.course_id == course.id, CourseEnrollment.user_id == user.id
        )
    )
    if existing is None:
        if not course.is_public and not _teaching_roles(db, user):
            raise HTTPException(status_code=404, detail="课程不存在")
        db.add(CourseEnrollment(course_id=course.id, user_id=user.id))
        db.commit()
    return {"ok": True, "courseId": str(course.id)}


@router.get("/{course_id}/modules/{module_id}/practice-state")
def practice_state(course_id: uuid.UUID, module_id: uuid.UUID, db: Session = Depends(get_db),
                   user: User = Depends(current_user)) -> dict:
    can_sync = course_practice.access(db, user, course_id, module_id)
    return course_practice.view(db, user.id, module_id, can_sync)


@router.put("/{course_id}/modules/{module_id}/practice-state")
def save_practice_state(course_id: uuid.UUID, module_id: uuid.UUID, payload: course_practice.PracticeSave,
                        db: Session = Depends(get_db), user: User = Depends(current_user),
                        _: None = Depends(require_csrf)) -> dict:
    return course_practice.save(db, user, course_id, module_id, payload)


class LessonProgress(BaseModel):
    completed: StrictBool = True


@router.post("/{course_id}/lessons/{lesson_id}/progress")
def complete_lesson(
    course_id: uuid.UUID,
    lesson_id: uuid.UUID,
    payload: LessonProgress,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, course_id)
    lesson = db.get(Lesson, lesson_id)
    if course is None or lesson is None or lesson.course_id != course.id:
        raise HTTPException(status_code=404, detail="课时不存在")
    if course.status != "published" and not _teaching_roles(db, user):
        raise HTTPException(status_code=404, detail="课程未发布")
    enrollment = db.scalar(
        select(CourseEnrollment).where(
            CourseEnrollment.course_id == course.id, CourseEnrollment.user_id == user.id
        ).with_for_update()
    )
    if enrollment is None:
        raise HTTPException(status_code=403, detail="请先加入课程")
    completed = payload.completed
    progress = db.scalar(
        select(LearningProgress).where(
            LearningProgress.user_id == user.id,
            LearningProgress.entity_type == "lesson",
            LearningProgress.entity_id == lesson.id,
        )
    )
    if progress is None:
        progress = LearningProgress(
            user_id=user.id, entity_type="lesson", entity_id=lesson.id
        )
        db.add(progress)
    progress.status = "completed" if completed else "in_progress"
    progress.progress = 100.0 if completed else 0.0
    progress.completed_at = datetime.now(UTC) if completed else None
    # 会话配置 autoflush=False：先落库本次进度，后面的 completed_count
    # 才能看到刚写入的这一条，否则课程总进度永远慢一个课时。
    db.flush()
    lesson_count = db.scalar(
        select(func.count()).select_from(Lesson).where(Lesson.course_id == course.id)
    ) or 0
    completed_count = db.scalar(
        select(func.count()).select_from(LearningProgress).where(
            LearningProgress.user_id == user.id,
            LearningProgress.entity_type == "lesson",
            LearningProgress.status == "completed",
            LearningProgress.entity_id.in_(select(Lesson.id).where(Lesson.course_id == course.id)),
        )
    ) or 0
    enrollment.progress = round(completed_count * 100.0 / lesson_count, 1) if lesson_count else 0.0
    db.commit()
    return {"ok": True, "completed": completed, "progress": enrollment.progress}


@router.post("/{course_id}/progress")
def update_progress(
    course_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    course = db.get(Course, uuid.UUID(course_id))
    if course is None:
        raise HTTPException(status_code=404, detail="课程不存在")
    if course.status != "published" and not _teaching_roles(db, user):
        raise HTTPException(status_code=404, detail="课程未发布")
    enrollment = db.scalar(
        select(CourseEnrollment).where(
            CourseEnrollment.course_id == course.id, CourseEnrollment.user_id == user.id
        )
    )
    if enrollment is None:
        raise HTTPException(status_code=403, detail="请先加入课程")
    lesson_count = db.scalar(
        select(func.count()).select_from(Lesson).where(Lesson.course_id == course.id)
    ) or 0
    if lesson_count:
        raise HTTPException(status_code=409, detail="课程进度由课时完成情况自动计算，请在课程中完成课时")
    enrollment.progress = max(0.0, min(100.0, float(payload.get("progress", 0) or 0)))
    db.commit()
    return {"ok": True, "progress": enrollment.progress}


@router.get("/progress/mine")
def my_progress(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    rows = db.scalars(select(LearningProgress).where(LearningProgress.user_id == user.id)).all()
    return {
        "items": [
            {
                "entityType": r.entity_type,
                "entityId": str(r.entity_id),
                "status": r.status,
                "progress": r.progress,
                "score": r.score,
                "updatedAt": r.updated_at.isoformat() if r.updated_at else None,
                "completedAt": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in rows
        ]
    }
