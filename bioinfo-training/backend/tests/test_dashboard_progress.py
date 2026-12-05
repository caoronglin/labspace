"""工作台学习进度口径回归。"""
from types import SimpleNamespace

from app.routers.dashboard import _average_course_progress


def test_average_progress_uses_enrolled_courses():
    enrollments = [SimpleNamespace(progress=25.0), SimpleNamespace(progress=75.0)]
    assert _average_course_progress(enrollments) == 50.0


def test_average_progress_empty_is_zero():
    assert _average_course_progress([]) == 0.0
