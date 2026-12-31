"""Learner API integration using an isolated filesystem, real ORM and an in-memory DB."""
from pathlib import Path
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import db as database
from app.models import (Assignment, AuditEvent, Course, CourseEnrollment, CourseModule, Lab,
                        LearningProgress, Lesson, Submission, SubmissionFile, SubmissionReview, User, UserRole)
from app.routers import courses, labs, submissions
from app.security import current_user, require_csrf


@compiles(JSONB, "sqlite")
def compile_jsonb_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest.fixture
def classroom(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [i.__table__ for i in (User, UserRole, Course, CourseModule, Lesson, CourseEnrollment,
                                    Lab, Assignment, Submission, SubmissionFile, SubmissionReview,
                                    AuditEvent, LearningProgress)]
    database.Base.metadata.create_all(engine, tables=tables)
    with Session(engine, expire_on_commit=False, autoflush=False) as db:
        user = User(external_id="fixture", username="learner")
        course = Course(code="fixture", title="Fixture", status="published", is_public=False)
        db.add_all([user, course]); db.flush()
        task = Assignment(title="Read the index", course_id=course.id, status="published")
        db.add(task); db.commit()
        app = FastAPI()
        for router in (courses.router, labs.router, submissions.router):
            app.include_router(router)
        app.dependency_overrides.update({database.get_db: lambda: db, current_user: lambda: user,
                                         require_csrf: lambda: None})
        monkeypatch.setattr(submissions, "get_settings", lambda: SimpleNamespace(submissions_root=tmp_path))
        with TestClient(app) as client:
            yield db, client, user, course, task, tmp_path
    engine.dispose()


def test_same_visibility_for_course_listing_detail_and_submission(classroom):
    db, client, user, course, task, _ = classroom
    def listed():
        return [x["id"] for x in client.get("/api/v1/assignments").json()["items"]]
    assert listed() == []
    assert client.get(f"/api/v1/courses/{course.id}").status_code == 404
    assert client.post(f"/api/v1/courses/{course.id}/enroll").status_code == 404
    assert client.post("/api/v1/submissions", data={"assignment_id": str(task.id)}).status_code == 404
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    assert listed() == [str(task.id)]
    assert client.get(f"/api/v1/courses/{course.id}").status_code == 200
    task.status = "draft"; db.commit()
    assert listed() == []
    assert client.post("/api/v1/submissions", data={"assignment_id": str(task.id)}).status_code == 404


def test_failed_batch_rolls_back_records_and_files_then_retry_succeeds(classroom, monkeypatch):
    db, client, user, course, task, root = classroom
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    monkeypatch.setattr(submissions, "MAX_SUBMISSION_UPLOAD", 5)
    def upload(files):
        return client.post("/api/v1/submissions", data={"assignment_id": str(task.id)},
                           files=[("files", (name, data, "text/plain")) for name, data in files])
    for parts, code in [([("a.txt", b"abc"), ("b.txt", b"xyz")], 413),
                        ([("a.txt", b"a"), ("A.txt", b"b")], 422)]:
        assert upload(parts).status_code == code
        assert db.scalar(select(func.count()).select_from(Submission)) == 0
        assert db.scalar(select(func.count()).select_from(SubmissionFile)) == 0
        assert not any(p.is_file() for p in root.rglob("*"))
    r = upload([("answer.txt", b"abc")])
    assert r.status_code == 200, r.text
    record = r.json()
    assert len(record["files"]) == 1
    f = record["files"][0]
    assert f["sizeBytes"] == 3 and len(f["checksum"]) == 64
    assert client.get(f"/api/v1/submissions/{record['id']}/files/{f['id']}").content == b"abc"


def test_teacher_score_survives_rerun_and_out_of_range_grade_is_rejected(classroom):
    db, client, user, course, task, _ = classroom
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    created = client.post("/api/v1/submissions", data={"assignment_id": str(task.id)},
                          files=[("files", ("answer.txt", b"answer", "text/plain"))]).json()
    base = f"/api/v1/submissions/{created['id']}"
    assert client.post(base+"/review", json={"status":"reviewed", "score":37}).status_code == 403
    user.primary_role = "instructor"; db.commit()
    assert client.post(base+"/review", json={"status":"reviewed", "score":101}).status_code == 422
    assert client.post(base+"/review", json={"status":"reviewed", "score":37}).status_code == 200
    assert client.post(base+"/auto-grade").json()["submission"]["score"] == 37
    assert client.get("/api/v1/submissions").json()["items"][0]["score"] == 37


def test_lab_only_assignment_obeys_parent_course_and_lab_status(classroom):
    db, client, user, course, task, _ = classroom
    lab = Lab(slug="private-lab", title="Read the fixture", course_id=course.id)
    db.add(lab); db.flush()
    task.course_id = None
    task.lab_id = lab.id
    db.commit()
    def assignment_ids():
        return [r["id"] for r in client.get("/api/v1/assignments").json()["items"]]
    assert str(task.id) not in assignment_ids()
    assert client.post("/api/v1/submissions", data={"assignment_id": str(task.id)}).status_code == 404
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    assert str(task.id) in assignment_ids()
    lab.status = "draft"; db.commit()
    assert str(task.id) not in assignment_ids()


def test_malformed_submission_link_returns_validation_error(classroom):
    _, client, *_ = classroom
    assert client.get("/api/v1/submissions/not-an-id").status_code == 422
