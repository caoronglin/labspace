"""提交与批阅。文件存放于持久化存储，元数据入库。"""
from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..audit import record
from ..config import get_settings
from ..db import get_db
from ..grading import grade_submission
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    SUBMISSION_RETURNED,
    SUBMISSION_REVIEWED,
    SUBMISSION_SUBMITTED,
    Assignment,
    Submission,
    SubmissionFile,
    SubmissionReview,
    User,
)
from ..rbac import effective_roles
from ..security import current_user, require_csrf
from ..workspaces import PathViolation, safe_join

MAX_FILE_UPLOAD = 256 * 1024 * 1024
"""单次作业附件的单文件上限。"""

MAX_SUBMISSION_UPLOAD = 512 * 1024 * 1024
"""单次作业提交的总大小上限。"""


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/submissions", tags=["提交"])


def _submission_dict(s: Submission, db: Session) -> dict:
    files = db.scalars(select(SubmissionFile).where(SubmissionFile.submission_id == s.id)).all()
    reviews = db.scalars(select(SubmissionReview).where(SubmissionReview.submission_id == s.id)).all()
    return {
        "id": str(s.id),
        "assignmentId": str(s.assignment_id),
        "userId": str(s.user_id),
        "status": s.status,
        "notes": s.notes,
        "submittedAt": s.submitted_at.isoformat() if s.submitted_at else None,
        "score": s.score,
        "attempt": s.attempt,
        "files": [
            {
                "id": str(f.id),
                "filename": f.filename,
                "sizeBytes": f.size_bytes,
                "checksum": f.checksum,
                "createdAt": f.created_at.isoformat() if f.created_at else None,
            }
            for f in files
        ],
        "reviews": [
            {
                "id": str(r.id),
                "reviewerId": str(r.reviewer_id) if r.reviewer_id else None,
                "source": r.source,
                "status": r.status,
                "score": r.score,
                "feedback": r.feedback,
                "createdAt": r.created_at.isoformat() if r.created_at else None,
            }
            for r in reviews
        ],
    }


def _auto_grade(db: Session, sub: Submission, assignment: Assignment) -> dict:
    files = db.scalars(select(SubmissionFile).where(SubmissionFile.submission_id == sub.id)).all()
    result = grade_submission(
        assignment.required_files or [],
        [(f.filename, Path(f.stored_path)) for f in files],
        assignment.max_score,
    )
    if result["score"] is None:
        return result
    for old in db.scalars(
        select(SubmissionReview).where(
            SubmissionReview.submission_id == sub.id,
            SubmissionReview.source == "auto",
        )
    ).all():
        db.delete(old)
    db.add(
        SubmissionReview(
            submission_id=sub.id,
            reviewer_id=None,
            status=SUBMISSION_REVIEWED,
            score=result["score"],
            feedback=result["feedback"],
            source="auto",
        )
    )
    # 自动评分仅作为建议分，提交仍留在待批阅队列，由教师最终通过或退回。
    sub.score = result["score"]
    db.commit()
    return result


@router.get("")
def list_submissions(
    assignment_id: str | None = None,
    mine: bool = False,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    roles = effective_roles(db, user)
    stmt = select(Submission)
    if assignment_id:
        stmt = stmt.where(Submission.assignment_id == uuid.UUID(assignment_id))
    if mine or (ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles and ROLE_TA not in roles):
        stmt = stmt.where(Submission.user_id == user.id)
    items = db.scalars(stmt.order_by(Submission.created_at.desc())).all()
    return {"items": [_submission_dict(s, db) for s in items]}


@router.post("")
def create_submission(
    assignment_id: str = Form(...),
    notes: str = Form(""),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    settings = get_settings()
    assignment = db.get(Assignment, uuid.UUID(assignment_id))
    if assignment is None:
        raise HTTPException(status_code=404, detail="作业不存在")
    sub = Submission(
        assignment_id=assignment.id,
        user_id=user.id,
        status=SUBMISSION_SUBMITTED,
        notes=notes or None,
        submitted_at=datetime.now(UTC),
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)

    target_dir = settings.submissions_root / f"student_{user.id.hex[:8]}"
    target_dir.mkdir(parents=True, exist_ok=True)
    sub_dir = target_dir / str(sub.id)
    sub_dir.mkdir(parents=True, exist_ok=True)

    total_bytes = 0
    for upload in files or []:
        name = Path(upload.filename or "file.bin").name
        if not name or name.startswith("."):
            continue
        try:
            safe_join(sub_dir, name)
        except PathViolation:
            continue
        dest = sub_dir / name
        # 分块写入并累计大小：防止单个作业把磁盘写满
        size = 0
        with dest.open("wb") as fh:
            while True:
                chunk = upload.file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                total_bytes += len(chunk)
                if size > MAX_FILE_UPLOAD or total_bytes > MAX_SUBMISSION_UPLOAD:
                    fh.close()
                    dest.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=413,
                        detail=f"作业附件超过上限（单文件 {MAX_FILE_UPLOAD // (1024 * 1024)} MB / "
                        f"单次提交 {MAX_SUBMISSION_UPLOAD // (1024 * 1024)} MB）",
                    )
                fh.write(chunk)
        db.add(
            SubmissionFile(
                submission_id=sub.id,
                filename=name,
                stored_path=str(dest),
                size_bytes=dest.stat().st_size,
            )
        )
    sub.storage_path = str(sub_dir)
    db.commit()
    try:
        _auto_grade(db, sub, assignment)
    except Exception:
        logger.exception("自动批改失败 sub=%s", sub.id)
        db.rollback()
        sub = db.get(Submission, sub.id) or sub
    record(db, "submission.create", actor=user, target_type="submission", target_id=sub.id)
    return _submission_dict(sub, db)


@router.get("/{submission_id}")
def submission_detail(
    submission_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    sub = db.get(Submission, uuid.UUID(submission_id))
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    roles = effective_roles(db, user)
    if sub.user_id != user.id and not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="无权查看他人提交")
    return _submission_dict(sub, db)


@router.get("/{submission_id}/files/{file_id}")
def download_submission_file(
    submission_id: str,
    file_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> FileResponse:
    sub = db.get(Submission, uuid.UUID(submission_id))
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    roles = effective_roles(db, user)
    if sub.user_id != user.id and not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="无权下载")
    sf = db.get(SubmissionFile, uuid.UUID(file_id))
    if sf is None or sf.submission_id != sub.id:
        raise HTTPException(status_code=404, detail="文件不存在")
    path = Path(sf.stored_path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="文件已丢失")
    return FileResponse(path, filename=sf.filename)


@router.post("/{submission_id}/review")
def review_submission(
    submission_id: str,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="权限不足")
    sub = db.get(Submission, uuid.UUID(submission_id))
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    status = str(payload.get("status", SUBMISSION_REVIEWED))
    score = payload.get("score")
    review = SubmissionReview(
        submission_id=sub.id,
        reviewer_id=user.id,
        status=status,
        score=float(score) if score is not None else None,
        feedback=payload.get("feedback"),
    )
    db.add(review)
    sub.status = SUBMISSION_RETURNED if status == "returned" else SUBMISSION_REVIEWED
    if score is not None:
        sub.score = float(score)
    db.commit()
    record(db, "submission.review", actor=user, target_type="submission", target_id=sub.id, detail={"score": score})
    return _submission_dict(sub, db)


@router.post("/{submission_id}/auto-grade")
def auto_grade_submission(
    submission_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="权限不足")
    sub = db.get(Submission, uuid.UUID(submission_id))
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    assignment = db.get(Assignment, sub.assignment_id)
    if assignment is None:
        raise HTTPException(status_code=404, detail="作业不存在")
    result = _auto_grade(db, sub, assignment)
    if result["score"] is None:
        raise HTTPException(status_code=422, detail=result["feedback"])
    record(
        db,
        "submission.autograde",
        actor=user,
        target_type="submission",
        target_id=sub.id,
        detail={"score": result["score"]},
    )
    return {"submission": _submission_dict(sub, db), "grading": result}
