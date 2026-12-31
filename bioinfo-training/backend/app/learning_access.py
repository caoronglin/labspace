"""Shared student visibility predicates. Keep navigation and mutations in agreement."""
from sqlalchemy import or_, select

from .models import Assignment, Course, CourseEnrollment, Lab


def enrolled_ids(user_id):
    return select(CourseEnrollment.course_id).where(CourseEnrollment.user_id == user_id)


def available_course_ids(user_id, *, joined=False):
    visible = Course.id.in_(enrolled_ids(user_id))
    if not joined:
        visible = or_(Course.is_public.is_(True), visible)
    return select(Course.id).where(Course.status == "published", visible)


def available_labs(user_id, *, joined=False):
    return (Lab.status == "published") & (
        Lab.course_id.is_(None) | Lab.course_id.in_(available_course_ids(user_id, joined=joined))
    )


def available_assignments(user_id):
    joined = available_course_ids(user_id, joined=True)
    labs = select(Lab.id).where(available_labs(user_id, joined=True))
    return (
        (Assignment.status == "published")
        & (Assignment.course_id.is_(None) | Assignment.course_id.in_(joined))
        & (Assignment.lab_id.is_(None) | Assignment.lab_id.in_(labs))
    )
