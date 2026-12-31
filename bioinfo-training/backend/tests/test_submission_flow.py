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
from app.models import (Assignment, AuditEvent, Course, CourseEnrollment, CourseModule, CoursePracticeRecord, Lab,
                        LearningProgress, Lesson, Submission, SubmissionFile, SubmissionReview, User, UserRole)
from app.routers import courses, labs, submissions
from app.security import current_user, require_csrf


@compiles(JSONB, "sqlite")
def compile_jsonb_sqlite(_type, _compiler, **_kw):
    return "JSON"


@pytest.fixture
def classroom(tmp_path, monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [i.__table__ for i in (User, UserRole, Course, CourseModule, Lesson, CourseEnrollment, CoursePracticeRecord,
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


def test_interactive_lab_steps_are_private_idempotent_and_content_bound(classroom):
    db, client, user, course, _, _ = classroom
    from app.lab_checklist import ENTITY
    course.is_public = True
    lab = Lab(slug="guided", title="Guided", course_id=course.id,
              steps=[{"id":"read", "title":"Read"}, {"id":"check", "title":"Check", "expected_output":"2 rows"}])
    db.add(lab); db.commit()
    endpoint = f"/api/v1/labs/{lab.id}"
    data = client.get(endpoint).json()
    assert not data["checklist"]["canRecord"]
    assert "classChecklist" not in data
    key = data["checklist"]["items"][0]["key"]
    step = f"{endpoint}/steps/{key}/progress"
    assert client.put(step, json={"completed":True}).status_code == 403
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    assert client.put(step,json={"completed":"false"}).status_code == 422
    for _ in range(2):
        updated = client.put(step, json={"completed": True})
        assert updated.status_code == 200, updated.text
    assert client.get(endpoint).json()["checklist"]["items"][0]["completed"]
    assert db.scalar(select(func.count()).select_from(LearningProgress).where(LearningProgress.entity_type == ENTITY)) == 1
    assert client.put(step, json={"completed":False}).json()["items"][0]["completed"] is False
    client.put(step, json={"completed":True})
    learner2 = User(external_id="other-learner", username="other")
    db.add(learner2); db.flush()
    db.add(CourseEnrollment(user_id=learner2.id, course_id=course.id)); db.commit()
    client.app.dependency_overrides[current_user] = lambda: learner2
    assert not client.get(endpoint).json()["checklist"]["items"][0]["completed"]
    learner2.primary_role="instructor"; db.commit()
    assert "classChecklist" not in client.get(endpoint).json()
    course.instructor_id=learner2.id; db.commit()
    assert client.get(endpoint).json()["classChecklist"] == {"enrolled":2,"completed":[1,0]}
    client.app.dependency_overrides[current_user] = lambda: user
    lab.steps=[{"id":"read","title":"Changed task"}]; db.commit()
    assert client.put(step,json={"completed":True}).status_code == 404
    assert not client.get(endpoint).json()["checklist"]["items"][0]["completed"]


def test_course_category_counts_respect_visibility(classroom):
    db, client, user, course, *_ = classroom
    before = client.get("/api/v1/courses/categories").json()["items"]
    assert sum(i["count"] for i in before) == 0
    course.is_public = True; db.commit()
    assert sum(i["count"] for i in client.get("/api/v1/courses/categories").json()["items"]) == 1


def test_catalogue_summary_is_batched_and_uses_real_counts(classroom):
    from sqlalchemy import event
    db, client, user, course, *_ = classroom
    course.is_public = True
    module=CourseModule(course_id=course.id,title="Module",position=1)
    db.add(module); db.flush()
    db.add(Lesson(course_id=course.id,module_id=module.id,title="Lesson",position=1))
    db.add(CourseEnrollment(course_id=course.id,user_id=user.id,progress=12.5))
    for i in range(9):
        db.add(Course(code=f"more-{i}",title=f"Course {i}",status="published",is_public=True))
    db.commit()
    queries=[]
    def count(_conn,_cursor,statement,_params,_ctx,_many):
        if statement.lstrip().upper().startswith("SELECT"): queries.append(statement)
    event.listen(db.bind,"before_cursor_execute",count)
    try:
        result = client.get("/api/v1/courses").json()["items"]
    finally:
        event.remove(db.bind,"before_cursor_execute",count)
    assert len(result)==10
    item=next(x for x in result if x["id"]==str(course.id))
    assert (item["moduleCount"],item["lessonCount"],item["enrolled"],item["progress"]) == (1,1,True,12.5)
    assert len(queries) <= 7


def test_dashboard_omits_archived_courses_and_keeps_next_lesson(classroom):
    from app.routers.dashboard import _enrolled_learning
    db, _, user, course, *_ = classroom
    db.add(CourseEnrollment(user_id=user.id,course_id=course.id))
    module=CourseModule(course_id=course.id,title="Module",position=1)
    db.add(module); db.flush()
    lesson=Lesson(course_id=course.id,module_id=module.id,title="Next lesson",position=1)
    db.add(lesson); db.flush()
    archive=Course(code="archive",title="Archive",status="archived")
    db.add(archive); db.flush()
    db.add(CourseEnrollment(user_id=user.id,course_id=archive.id))
    db.commit()
    enrollments, cards=_enrolled_learning(db,user,teaching=False)
    assert len(enrollments)==len(cards)==1
    assert cards[0]["nextLessonId"]==str(lesson.id)
    assert cards[0]["nextLessonTitle"]=="Next lesson"
    assert len(_enrolled_learning(db,user,teaching=True)[1])==2


def test_formative_snapshot_is_private_versioned_and_never_a_grade(classroom):
    db, client, user, course, *_ = classroom
    course.is_public = True
    module = CourseModule(course_id=course.id, title="Formative", position=1)
    db.add(module); db.commit()
    path = f"/api/v1/courses/{course.id}/modules/{module.id}/practice-state"
    data = {"expectedRevision":0,"contentKey":"quiz-v1","state":{"answers":{"q1":1},"submitted":True,"checkedReviews":["复习"]}}
    assert client.get(path).json() == {"canSync":False,"record":None}
    assert client.put(path,json=data).status_code == 403
    db.add(CourseEnrollment(course_id=course.id,user_id=user.id)); db.commit()
    assert client.put(path,json={**data,"state":{**data["state"],"score":100}}).status_code == 422
    saved = client.put(path,json=data)
    assert saved.status_code == 200, saved.text
    assert saved.json()["record"]["revision"] == 1
    assert client.put(path,json=data).status_code == 409
    assert client.get(path).json()["record"]["state"] == data["state"]
    assert db.scalar(select(func.count()).select_from(SubmissionReview)) == 0
    assert db.scalar(select(func.count()).select_from(LearningProgress)) == 0
    other = User(external_id="other-practice",username="other")
    db.add(other); db.flush()
    db.add(CourseEnrollment(course_id=course.id,user_id=other.id)); db.commit()
    client.app.dependency_overrides[current_user] = lambda: other
    assert client.get(path).json() == {"canSync":True,"record":None}
    assert client.put(path,json={**data,"expectedRevision":1}).status_code == 409
    assert client.put(path,json=data).status_code == 200
    client.app.dependency_overrides[current_user] = lambda: user
    assert client.get(path).json()["record"]["revision"] == 1
    assert client.put(path,json={**data,"expectedRevision":1}).json()["record"]["revision"] == 2
    course.status = "archived"; db.commit()
    assert client.get(path).status_code == 404


def test_teacher_assignment_creation_respects_course_owner_and_lab_parent(classroom):
    db, client, user, course, *_ = classroom
    assert client.post("/api/v1/assignments", json={"title":"Task","courseId":str(course.id)}).status_code == 403
    user.primary_role = "instructor"
    db.commit()
    assert client.post("/api/v1/assignments", json={"title":"Task","courseId":str(course.id)}).status_code == 403
    assert client.post("/api/v1/labs", json={"slug":"bad","title":"Bad","courseId":str(course.id)}).status_code == 403
    course.instructor_id = user.id
    other = Course(code="other", title="Other", instructor_id=user.id, status="published")
    db.add(other); db.flush()
    lab = Lab(slug="for-course", title="Lab", course_id=course.id)
    db.add(lab); db.commit()
    assert client.post("/api/v1/assignments",json={"title":"Task","labId":str(lab.id),"courseId":str(other.id)}).status_code == 422
    assert client.post("/api/v1/assignments",json={"title":"Task","maxScore":0}).status_code == 422
    assert client.get("/api/v1/assignments?lab_id=invalid").status_code == 422
    created=client.post("/api/v1/assignments",json={"title":"Task","labId":str(lab.id)})
    assert created.status_code == 200, created.text
    assert created.json()["courseId"] == str(course.id)


def test_assignment_upload_contract_validates_before_committing(classroom):
    db, client, user, course, task, root = classroom
    lab = Lab(slug="limit", title="Limited", course_id=course.id,
              submission_requirements={"accepted_formats":[".txt"],"max_file_size_mb":1})
    db.add(lab); db.flush()
    task.lab_id = lab.id
    task.required_files = ["results/report.txt"]
    db.add(CourseEnrollment(user_id=user.id, course_id=course.id)); db.commit()
    result = client.get("/api/v1/assignments").json()["items"][0]
    assert result["uploadRules"]["maxFileBytes"] == 1024*1024
    assert result["uploadRules"]["acceptedFormats"] == [".txt"]
    def upload(parts):
        return client.post("/api/v1/submissions",data={"assignment_id":str(task.id)},
                           files=[("files",(name,data,"text/plain")) for name,data in parts])
    for parts, code in [([("my-report.txt",b"x")],422),
                        ([("report.txt",b"x"),("other.md",b"y")],422),
                        ([("report.txt",b"x"*(1024*1024+1))],413)]:
        assert upload(parts).status_code==code
        assert db.scalar(select(func.count()).select_from(Submission))==0
        assert not any(p.is_file() for p in root.rglob("*"))
    good = upload([("REPORT.TXT",b"valid report")])
    assert good.status_code == 200, good.text
    assert db.scalar(select(func.count()).select_from(Submission)) == 1
