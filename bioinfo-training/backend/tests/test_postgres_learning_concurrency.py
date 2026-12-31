"""Real PostgreSQL migration/locking checks in an isolated CI database only."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from urllib.parse import urlparse
from uuid import uuid4

import os
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app import course_practice
from app.models import Assignment, Course, CourseEnrollment, CourseModule, Submission, User
from app.routers import submissions

URL = os.getenv("BIOINFO_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="requires the isolated PostgreSQL CI service")


@pytest.fixture
def pg():
    assert URL is not None
    target = urlparse(URL.replace("postgresql+psycopg", "postgresql"))
    assert target.hostname in {"127.0.0.1", "localhost"} and target.path == "/labspace_ci", "refusing any non-CI database"
    engine = create_engine(URL, pool_pre_ping=True)
    suffix = uuid4().hex[:12]
    with Session(engine, expire_on_commit=False) as db:
        learner = User(external_id=f"pg-{suffix}",username=f"pg-{suffix}",display_name="CI learner")
        course = Course(code=f"PG-{suffix}",title="CI classroom",status="published",is_public=True)
        db.add_all([learner,course]); db.flush()
        module = CourseModule(course_id=course.id,title="CI module",position=1)
        task = Assignment(course_id=course.id,title="CI assignment",status="published")
        db.add_all([module,task,CourseEnrollment(course_id=course.id,user_id=learner.id)])
        db.flush()
        sub = Submission(assignment_id=task.id,user_id=learner.id,status="submitted",score=0)
        db.add(sub); db.commit()
        ids = learner.id,course.id,module.id,task.id,sub.id
    yield engine, ids
    engine.dispose()


def test_competing_devices_same_revision_have_exactly_one_winner(pg):
    engine,(user_id,course_id,module_id,_,_) = pg
    gate=Barrier(2, timeout=10)
    def save(answer):
        with Session(engine, expire_on_commit=False, autoflush=False) as db:
            learner=db.get(User,user_id)
            gate.wait()
            payload=course_practice.PracticeSave(expectedRevision=0,contentKey="ci-v1",
                state=course_practice.FormativeState(answers={"q":answer},submitted=True))
            try:
                return course_practice.save(db,learner,course_id,module_id,payload)["record"]["revision"]
            except HTTPException as exc:
                return exc.status_code
    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes=list(pool.map(save,[0,1]))
    assert sorted(outcomes)==[1,409]


def test_automatic_suggestion_never_replaces_newly_finalized_teacher_score(pg,monkeypatch):
    engine,(_,_,_,task_id,sub_id)=pg
    monkeypatch.setattr(submissions,"grade_submission",lambda *_:{"score":99,"feedback":"CI recommendation","checks":[]})
    with Session(engine,expire_on_commit=False,autoflush=False) as stale:
        previous=stale.get(Submission,sub_id)
        task=stale.get(Assignment,task_id)
        assert previous.status=="submitted"
        with Session(engine) as reviewer:
            newest=reviewer.scalar(select(Submission).where(Submission.id==sub_id).with_for_update())
            newest.status="reviewed"; newest.score=37
            reviewer.commit()
        submissions._auto_grade(stale,previous,task)
        assert previous.status=="reviewed" and previous.score==37
