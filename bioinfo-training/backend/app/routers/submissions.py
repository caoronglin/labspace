"""提交与批阅。文件存放于持久化存储，元数据入库。"""
from __future__ import annotations

import hashlib
import logging
import math
import os
import shutil
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..audit import record
from ..config import get_settings
from ..db import get_db
from ..grading import grade_submission
from ..learning_access import available_assignments
from ..models import (
    ROLE_ADMIN,
    ROLE_INSTRUCTOR,
    ROLE_TA,
    SUBMISSION_RETURNED,
    SUBMISSION_REVIEWED,
    SUBMISSION_SUBMITTED,
    Assignment,
    Lab,
    Submission,
    SubmissionFile,
    SubmissionReview,
    User,
)
from ..rbac import effective_roles
from ..security import current_user, require_csrf
from ..submission_rules import file_key, upload_rules


MAX_FILE_UPLOAD = 256 * 1024 * 1024
"""单次作业附件的单文件上限。"""

MAX_SUBMISSION_UPLOAD = 512 * 1024 * 1024
"""单次作业提交的总大小上限。"""


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/submissions", tags=["提交"])


def _submission_dict(s: Submission, db: Session, *, prefetched: bool = False) -> dict:
    files = s.files if prefetched else db.scalars(select(SubmissionFile).where(SubmissionFile.submission_id == s.id)).all()
    reviews = s.reviews if prefetched else db.scalars(select(SubmissionReview).where(SubmissionReview.submission_id == s.id)).all()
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
    # A teacher can finalize a submission while format checks are running.
    # Refresh under the row lock before changing recommendations or score,
    # including when this Session already holds an older instance.
    sub = db.scalar(select(Submission).where(Submission.id == sub.id).with_for_update()
                    .execution_options(populate_existing=True))
    if sub is None:
        raise HTTPException(404, "提交不存在")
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
    if sub.status == SUBMISSION_SUBMITTED:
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
    stmt = select(Submission).options(selectinload(Submission.files), selectinload(Submission.reviews))
    if assignment_id:
        try:
            requested = uuid.UUID(assignment_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="作业编号无效") from exc
        stmt = stmt.where(Submission.assignment_id == requested)
    if mine or (ROLE_ADMIN not in roles and ROLE_INSTRUCTOR not in roles and ROLE_TA not in roles):
        stmt = stmt.where(Submission.user_id == user.id)
    items = db.scalars(stmt.order_by(Submission.created_at.desc())).all()
    return {"items": [_submission_dict(s, db, prefetched=True) for s in items]}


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
    try:
        requested_id = uuid.UUID(assignment_id)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="作业编号无效") from exc
    stmt = select(Assignment).where(Assignment.id == requested_id, Assignment.status == "published")
    if not (set(effective_roles(db, user)) & {ROLE_ADMIN, ROLE_INSTRUCTOR}):
        stmt = stmt.where(available_assignments(user.id))
    assignment = db.scalar(stmt)
    if assignment is None:
        raise HTTPException(status_code=404, detail="作业不存在")
    lab = db.get(Lab, assignment.lab_id) if assignment.lab_id else None
    limits = upload_rules(lab, hard_file=MAX_FILE_UPLOAD, hard_total=MAX_SUBMISSION_UPLOAD)
    if len(files) > limits.maxFiles:
        raise HTTPException(422, f"单次最多提交 {limits.maxFiles} 个附件")
    names = [(upload.filename or "").strip() for upload in files]
    seen = set()
    for name in names:
        if (not name or name.startswith(".") or "/" in name or "\\" in name
                or any(ord(c) < 32 for c in name) or len(name.encode()) > 255):
            raise HTTPException(422, "附件名称无效，请选择有名称的普通文件")
        if name.casefold() in seen:
            raise HTTPException(422, "同次提交不能包含同名附件")
        seen.add(name.casefold())
        if not limits.accepts(name):
            raise HTTPException(422, f"附件格式不符合本实验要求：{', '.join(limits.acceptedFormats)}")
    submitted = {file_key(name) for name in names}
    missing = [name for name in assignment.required_files or [] if file_key(name) not in submitted]
    if missing:
        raise HTTPException(422, f"缺少必交文件：{'、'.join(missing)}")
    if not files and not notes.strip():
        raise HTTPException(422, "请至少提交附件或填写作业说明")
    sub = Submission(
        assignment_id=assignment.id,
        user_id=user.id,
        status=SUBMISSION_SUBMITTED,
        notes=notes or None,
        submitted_at=datetime.now(UTC),
    )
    # Flush assigns the ID but keeps the row invisible until *all* files persist.
    created_dir = None
    try:
        db.add(sub)
        db.flush()
        directory = settings.submissions_root / f"student_{user.id.hex[:8]}" / str(sub.id)
        directory.mkdir(parents=True, exist_ok=False, mode=0o700)
        created_dir = directory
        total_bytes = 0
        for upload, name in zip(files, names, strict=True):
            dest = directory / name
            size = 0
            digest = hashlib.sha256()
            with dest.open("xb") as fh:
                while chunk := upload.file.read(1024 * 1024):
                    size += len(chunk)
                    total_bytes += len(chunk)
                    if size > limits.maxFileBytes or total_bytes > limits.maxTotalBytes:
                        raise HTTPException(413, f"附件过大：单文件上限 {limits.maxFileBytes / 1024**2:g} MB，单次上限 {limits.maxTotalBytes / 1024**2:g} MB")
                    fh.write(chunk)
                    digest.update(chunk)
                fh.flush()
                os.fsync(fh.fileno())
            db.add(SubmissionFile(submission_id=sub.id, filename=name, stored_path=str(dest),
                                  size_bytes=size, checksum=digest.hexdigest()))
        sub.storage_path = str(directory)
        db.commit()
    except Exception:
        db.rollback()
        if created_dir is not None:
            shutil.rmtree(created_dir)
        raise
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
    submission_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict:
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    roles = effective_roles(db, user)
    if sub.user_id != user.id and not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="无权查看他人提交")
    return _submission_dict(sub, db)


@router.get("/{submission_id}/files/{file_id}")
def download_submission_file(
    submission_id: uuid.UUID,
    file_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> FileResponse:
    sub = db.get(Submission, submission_id)
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    roles = effective_roles(db, user)
    if sub.user_id != user.id and not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="无权下载")
    sf = db.get(SubmissionFile, file_id)
    if sf is None or sf.submission_id != sub.id:
        raise HTTPException(status_code=404, detail="文件不存在")
    path = Path(sf.stored_path)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="文件已丢失")
    return FileResponse(path, filename=sf.filename)


@router.post("/{submission_id}/review")
def review_submission(
    submission_id: uuid.UUID,
    payload: dict,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="权限不足")
    sub = db.scalar(select(Submission).where(Submission.id == submission_id).with_for_update()
                    .execution_options(populate_existing=True))
    if sub is None:
        raise HTTPException(status_code=404, detail="提交不存在")
    status = str(payload.get("status", SUBMISSION_REVIEWED))
    if status not in {SUBMISSION_REVIEWED, SUBMISSION_RETURNED}:
        raise HTTPException(status_code=422, detail="请选择通过或退回")
    score = payload.get("score")
    if score is not None:
        if isinstance(score, bool):
            raise HTTPException(422, "分数必须为数值")
        assignment = db.get(Assignment, sub.assignment_id)
        maximum = assignment.max_score if assignment else None
        try:
            score = float(score)
        except (TypeError, ValueError, OverflowError) as exc:
            raise HTTPException(status_code=422, detail="分数必须为数值") from exc
        if maximum is None or not math.isfinite(score) or not 0 <= score <= maximum:
            raise HTTPException(status_code=422, detail="分数须在零分与作业满分之间")
    feedback = payload.get("feedback")
    if feedback is not None and (not isinstance(feedback, str) or len(feedback) > 20000):
        raise HTTPException(422, "反馈须为不超过 20000 字符的文本")
    review = SubmissionReview(
        submission_id=sub.id,
        reviewer_id=user.id,
        status=status,
        score=float(score) if score is not None else None,
        feedback=feedback,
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
    submission_id: uuid.UUID,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    _: None = Depends(require_csrf),
) -> dict:
    roles = effective_roles(db, user)
    if not (set(roles) & {ROLE_ADMIN, ROLE_INSTRUCTOR, ROLE_TA}):
        raise HTTPException(status_code=403, detail="权限不足")
    sub = db.get(Submission, submission_id)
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
