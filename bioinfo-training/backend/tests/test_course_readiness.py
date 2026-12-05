"""课程发布门禁回归。"""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from app.routers import courses
from app.routers.courses import _course_readiness
from fastapi import HTTPException


def _course(**overrides):
    values = {
        "summary": "课程简介",
        "objectives": ["掌握 FASTQ 质控"],
    }
    values.update(overrides)
    return SimpleNamespace(**values)


def test_ready_course_has_all_checks():
    readiness = _course_readiness(
        _course(),
        [SimpleNamespace(id="module-1")],
        [SimpleNamespace(id="lesson-1")],
    )
    assert readiness["ready"] is True
    assert all(check["passed"] for check in readiness["checks"])


def test_blank_objectives_block_publish():
    readiness = _course_readiness(
        _course(objectives=['', '   ']),
        [SimpleNamespace(id="module-1")],
        [SimpleNamespace(id="lesson-1")],
    )
    assert readiness["ready"] is False
    assert next(check for check in readiness["checks"] if check["key"] == "objectives")["passed"] is False


def test_published_transition_requires_publish_endpoint(monkeypatch):
    import uuid
    from types import SimpleNamespace

    course = SimpleNamespace(status="draft")
    monkeypatch.setattr(courses, "effective_roles", lambda *_args: ["administrator"])
    monkeypatch.setattr(courses, "_can_manage_course", lambda *_args: True)

    class DB:
        def get(self, _model, _id):
            return course

    with pytest.raises(HTTPException) as exc:
        courses.update_course(
            str(uuid.uuid4()),
            {"status": "published"},
            DB(),
            SimpleNamespace(id="admin-1"),
            None,
        )
    assert exc.value.status_code == 409
    assert course.status == "draft"


def test_missing_content_blocks_publish():
    readiness = _course_readiness(
        _course(summary="", objectives=[]),
        [],
        [],
    )
    assert readiness["ready"] is False
    assert [check["key"] for check in readiness["checks"] if not check["passed"]] == [
        "summary",
        "objectives",
        "modules",
        "lessons",
    ]
