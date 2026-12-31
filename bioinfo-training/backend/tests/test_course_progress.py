"""课程进度回归：autoflush=False 时也必须把本次课时计入总进度。"""
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

from app.routers.courses import LessonProgress, complete_lesson


class _FakeSession:
    """只实现 complete_lesson 用到的会话接口，并模拟 autoflush=False。"""

    def __init__(self, course, lesson, enrollment):
        self.course = course
        self.lesson = lesson
        self.enrollment = enrollment
        self.flushed = False

    def get(self, model, key):
        name = model.__name__
        if name == "Course":
            return self.course
        if name == "Lesson":
            return self.lesson
        return None

    def scalar(self, stmt):
        sql = str(stmt).lower()
        if "count" in sql and "learning_progress" in sql:
            # autoflush=False：未 flush 时看不到本次新增的进度行
            return 1 if self.flushed else 0
        if "count" in sql and "lessons" in sql:
            return 8
        if "course_enrollments" in sql:
            return self.enrollment
        if "learning_progress" in sql:
            return None
        return None

    def add(self, obj):
        self.pending = obj

    def flush(self):
        self.flushed = True

    def commit(self):
        pass


def test_complete_lesson_counts_current_progress():
    course = SimpleNamespace(id=uuid4(), status="published")
    lesson = SimpleNamespace(id=uuid4(), course_id=course.id)
    enrollment = SimpleNamespace(progress=0.0)
    user = SimpleNamespace(id=uuid4(), roles=["student"])
    db = _FakeSession(course, lesson, enrollment)

    result = complete_lesson(
        course.id,
        lesson.id,
        LessonProgress(completed=True),
        db=db,
        user=user,
        _=Mock(),
    )

    assert result["progress"] == 12.5
    assert enrollment.progress == 12.5
