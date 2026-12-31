#!/usr/bin/env python3
"""教学内容种子脚本（幂等，可重复执行）。

真源是 `backend/seed/**/*.yaml`，数据库只是投影：

    backend/seed/datasets/*.yaml  ->  datasets / dataset_files / reference_genomes
    backend/seed/courses/*.yaml  ->  courses / course_modules / lessons / assignments
    backend/seed/labs/*.yaml     ->  labs（实操清单）

用法：
    .venv/bin/python scripts/seed_content.py --dry-run   # 只校验 YAML 与数据库连接
    .venv/bin/python scripts/seed_content.py             # 写入（幂等 upsert）
    .venv/bin/python scripts/seed_content.py --reset     # 先清空教学数据再重灌

--reset 只清空教学表（courses / course_modules / lessons / labs / assignments /
datasets 及其子表 / learning_progress 教学进度 / course_enrollments），
绝不触碰 users、user_roles、user_profiles、audit_events、user_sessions 等。
已有学生提交（submissions）的作业行会被保留并重新挂接，仅清空其外键。
"""
from __future__ import annotations

import argparse
import hashlib
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import yaml

BACKEND_ROOT = Path(__file__).resolve().parents[1]
SEED_ROOT = BACKEND_ROOT / "seed"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import SessionLocal
from app.models import (
    Assignment,
    Course,
    CourseEnrollment,
    CourseModule,
    Dataset,
    DatasetFile,
    DatasetPermission,
    DatasetVersion,
    Lab,
    LearningProgress,
    Lesson,
    ReferenceGenome,
    Submission,
    User,
)
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

# ------------------------------------------------------------------ 工具


def load_yaml(path: Path) -> dict:
    with path.open("r", encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    if not isinstance(data, dict):
        raise ValueError(f"{path} 顶层必须是映射")
    return data


def sha256_of(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        while True:
            block = fh.read(chunk)
            if not block:
                break
            h.update(block)
    return h.hexdigest()


def parse_dt(value: Any) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value))


def relpaths(folder: Path) -> list[Path]:
    return sorted(p for p in folder.rglob("*") if p.is_file()) if folder.exists() else []


# ------------------------------------------------------------------ 校验


def validate(doc: dict, kind: str, path: Path) -> None:
    """YAML schema 校验（与 docs/component-inventory.md 中的 schema 一致）。"""
    if doc.get("schema_version") != 1:
        raise ValueError(f"{path}: schema_version 必须为 1")
    for key in {
        "labs": ("slug", "title", "steps"),
        "courses": ("code", "title", "modules"),
        "datasets": ("slug", "name"),
    }[kind]:
        if not doc.get(key):
            raise ValueError(f"{path}: 缺少必填字段 {key}")
    if kind == "labs":
        ids = set()
        for step in doc.get("steps") or []:
            if not step.get("id") or not step.get("title"):
                raise ValueError(f"{path}: 每个 step 必须有 id 与 title")
            if step["id"] in ids:
                raise ValueError(f"{path}: 实验步骤 id 不能重复")
            ids.add(step["id"])
            check = step.get("self_check")
            if check is not None:
                if (not isinstance(check, dict) or not isinstance(check.get("question"), str)
                    or not check["question"].strip() or not isinstance(check.get("options"), list)
                    or len(check["options"]) < 2 or not all(isinstance(o, str) and o.strip() for o in check["options"])
                    or len(set(check["options"])) != len(check["options"])
                    or type(check.get("answer_index")) is not int
                    or not 0 <= check["answer_index"] < len(check["options"])
                    or not isinstance(check.get("explanation"), str) or not check["explanation"].strip()):
                    raise ValueError(f"{path}: self_check 需要问题、不重复的选项、有效答案索引和解释")
        sub = doc.get("submission") or {}
        if not sub.get("required_files"):
            raise ValueError(f"{path}: submission.required_files 不能为空")
        env = doc.get("environment") or {}
        if not env.get("id") or not env.get("version"):
            raise ValueError(f"{path}: environment.id 与 environment.version 必填")
    if kind == "courses":
        for module in doc.get("modules") or []:
            if not module.get("position") or not module.get("title"):
                raise ValueError(f"{path}: 每个 module 必须有 position 与 title")
            for lesson in module.get("lessons") or []:
                if not lesson.get("title"):
                    raise ValueError(f"{path}: 每个 lesson 必须有 title")


# ------------------------------------------------------------------ 种子


class Seeder:
    def __init__(self, db: Session, shared_root: Path, dry_run: bool) -> None:
        self.db = db
        self.shared_root = shared_root
        self.dry_run = dry_run
        self.counts: dict[str, int] = {}

    def bump(self, key: str, n: int = 1) -> None:
        self.counts[key] = self.counts.get(key, 0) + n

    # ---------------- 用户 ----------------
    def user_by_username(self, username: str | None) -> User | None:
        if not username:
            return None
        return self.db.scalar(select(User).where(User.username == username))

    # ---------------- 数据集 ----------------
    def seed_datasets(self, docs: list[tuple[Path, dict]]) -> None:
        for _path, doc in docs:
            slug = doc["slug"]
            ds = self.db.scalar(select(Dataset).where(Dataset.slug == slug))
            if ds is None:
                ds = Dataset(slug=slug, name=doc["name"])
                self.db.add(ds)
                self.bump("datasets.inserted")
            else:
                self.bump("datasets.updated")
            course = self.course_by_code(doc.get("course"))
            ds.name = doc["name"]
            ds.category = doc.get("category", "raw")
            ds.organism = doc.get("organism")
            ds.technology = doc.get("technology")
            ds.file_format = doc.get("file_format")
            ds.reference_version = doc.get("reference_version")
            ds.description = doc.get("description")
            ds.path = doc.get("path", "")
            ds.visibility = doc.get("visibility", "course")
            ds.is_active = bool(doc.get("is_active", True))
            ds.course_id = course.id if course else None
            self.db.flush()

            # 文件清单：以 YAML 声明为准，大小/校验和按磁盘实际计算
            declared = doc.get("files") or []
            folder = self.shared_root / doc.get("path", "")
            on_disk = {p.name: p for p in relpaths(folder)}
            wanted = []
            for item in declared:
                fname = item["filename"]
                real = on_disk.get(fname)
                size = real.stat().st_size if real else 0
                checksum = sha256_of(real) if real else None
                wanted.append((fname, item.get("relative_path", f"{doc.get('path')}/{fname}"),
                               size, checksum, item.get("file_format")))
            existing = {
                f.filename: f
                for f in self.db.scalars(select(DatasetFile).where(DatasetFile.dataset_id == ds.id)).all()
            }
            for fname, rel, size, checksum, fmt in wanted:
                row = existing.get(fname)
                if row is None:
                    self.db.add(DatasetFile(dataset_id=ds.id, filename=fname, relative_path=rel,
                                            size_bytes=size, checksum=checksum, file_format=fmt))
                    self.bump("dataset_files.inserted")
                else:
                    row.relative_path = rel
                    row.size_bytes = size
                    row.checksum = checksum
                    row.file_format = fmt
                    self.bump("dataset_files.updated")
            ds.size_bytes = sum(w[2] for w in wanted)
            ds.file_count = len(wanted)

            rg = doc.get("reference_genome")
            if rg:
                ref = self.db.scalar(
                    select(ReferenceGenome).where(
                        ReferenceGenome.dataset_id == ds.id,
                        ReferenceGenome.name == rg["name"],
                    )
                )
                rpath = self.shared_root / rg.get("path", "")
                rsize = rpath.stat().st_size if rpath.exists() else 0
                if ref is None:
                    self.db.add(ReferenceGenome(
                        dataset_id=ds.id, name=rg["name"], organism=rg.get("organism"),
                        assembly=rg.get("assembly"), annotation=rg.get("annotation"),
                        path=rg.get("path", ""), size_bytes=rsize))
                    self.bump("reference_genomes.inserted")
                else:
                    ref.organism = rg.get("organism")
                    ref.assembly = rg.get("assembly")
                    ref.annotation = rg.get("annotation")
                    ref.path = rg.get("path", "")
                    ref.size_bytes = rsize
                    self.bump("reference_genomes.updated")

    # ---------------- 课程 ----------------
    def course_by_code(self, code: str | None) -> Course | None:
        if not code:
            return None
        return self.db.scalar(select(Course).where(Course.code == code))

    def seed_courses(self, docs: list[tuple[Path, dict]]) -> None:
        """课程与模块（课时单独在 seed_lessons 中写入，以便挂上 lab 外键）。"""
        for _path, doc in docs:
            code = doc["code"]
            course = self.course_by_code(code)
            instructor = self.user_by_username(doc.get("instructor"))
            if course is None:
                course = Course(code=code, title=doc["title"])
                self.db.add(course)
                self.bump("courses.inserted")
            else:
                self.bump("courses.updated")
            course.title = doc["title"]
            course.category = doc.get("category", "rnaseq")
            course.summary = doc.get("summary")
            course.objectives = doc.get("objectives") or []
            course.estimated_hours = float(doc.get("estimated_hours") or 0)
            course.is_public = bool(doc.get("is_public", True))
            course.status = doc.get("status", "published")
            course.instructor_id = instructor.id if instructor else None
            self.db.flush()

            for module in doc.get("modules") or []:
                mod = self.db.scalar(
                    select(CourseModule).where(
                        CourseModule.course_id == course.id,
                        CourseModule.position == module["position"],
                    )
                )
                if mod is None:
                    mod = CourseModule(course_id=course.id, position=module["position"],
                                       title=module["title"])
                    self.db.add(mod)
                    self.bump("course_modules.inserted")
                else:
                    self.bump("course_modules.updated")
                mod.title = module["title"]
                mod.description = module.get("description")
                mod.content = module.get("content")
                self.db.flush()

    def seed_lessons(self, docs: list[tuple[Path, dict]]) -> None:
        """课时：按 (course, module position, lesson position) 定位，lab 外键指向实操清单。"""
        for _path, doc in docs:
            course = self.course_by_code(doc.get("code"))
            if course is None:
                continue
            for module in doc.get("modules") or []:
                mod = self.db.scalar(
                    select(CourseModule).where(
                        CourseModule.course_id == course.id,
                        CourseModule.position == module["position"],
                    )
                )
                if mod is None:
                    continue
                for lesson in module.get("lessons") or []:
                    pos = int(lesson.get("position") or 0)
                    row = self.db.scalar(
                        select(Lesson).where(
                            Lesson.course_id == course.id,
                            Lesson.module_id == mod.id,
                            Lesson.position == pos,
                        )
                    )
                    lab = self.lab_by_slug(lesson.get("lab"))
                    if row is None:
                        row = Lesson(course_id=course.id, module_id=mod.id, position=pos,
                                     title=lesson["title"])
                        self.db.add(row)
                        self.bump("lessons.inserted")
                    else:
                        self.bump("lessons.updated")
                    row.title = lesson["title"]
                    row.content = lesson.get("content") or ""
                    row.lab_id = lab.id if lab else None

    # ---------------- 实操清单 ----------------
    def lab_by_slug(self, slug: str | None) -> Lab | None:
        if not slug:
            return None
        return self.db.scalar(select(Lab).where(Lab.slug == slug))

    def seed_labs(self, docs: list[tuple[Path, dict]]) -> None:
        for _path, doc in docs:
            slug = doc["slug"]
            lab = self.lab_by_slug(slug)
            course = self.course_by_code(doc.get("course"))
            steps = [
                {
                    "id": s["id"],
                    "title": s["title"],
                    "command": s.get("command", ""),
                    "description": s.get("description", ""),
                    "expected_output": s.get("expected_output", ""),
                    **({"self_check": s["self_check"]} if s.get("self_check") else {}),
                }
                for s in doc.get("steps") or []
            ]
            sub = doc.get("submission") or {}
            submission_requirements = {
                "required_files": sub.get("required_files", []),
                "description": sub.get("description", ""),
                "max_file_size_mb": sub.get("max_file_size_mb"),
                "accepted_formats": sub.get("accepted_formats", []),
                "notes": sub.get("notes", ""),
            }
            env = doc.get("environment") or {}
            if lab is None:
                lab = Lab(slug=slug, title=doc["title"])
                self.db.add(lab)
                self.bump("labs.inserted")
            else:
                self.bump("labs.updated")
            lab.title = doc["title"]
            lab.category = doc.get("category", "rnaseq")
            lab.summary = doc.get("summary")
            lab.introduction = doc.get("introduction")
            lab.objectives = doc.get("objectives") or []
            lab.background = doc.get("background")
            lab.steps = steps
            lab.expected_output = doc.get("expected_output")
            lab.validation_criteria = doc.get("validation_criteria") or []
            lab.submission_requirements = submission_requirements
            lab.environment_id = env.get("id", "bioinfo-base")
            lab.environment_version = str(env.get("version", "1.0.0"))
            lab.resource_profile = doc.get("resource_profile", "standard")
            lab.dataset_slugs = doc.get("datasets") or []
            lab.duration_minutes = int(doc.get("duration_minutes") or 60)
            lab.status = doc.get("status", "published")
            lab.course_id = course.id if course else None
            self.db.flush()

    # ---------------- 作业 ----------------
    def seed_assignments(self, docs: list[tuple[Path, dict]]) -> None:
        for _path, doc in docs:
            # 课程 YAML 用 code 作为主键，作业归属到同一课程
            course = self.course_by_code(doc.get("course") or doc.get("code"))
            for a in doc.get("assignments") or []:
                lab = self.lab_by_slug(a.get("lab"))
                row = self.db.scalar(
                    select(Assignment).where(
                        Assignment.title == a["title"],
                        Assignment.lab_id == (lab.id if lab else None),
                    )
                )
                if row is None:
                    row = Assignment(title=a["title"], lab_id=lab.id if lab else None)
                    self.db.add(row)
                    self.bump("assignments.inserted")
                else:
                    self.bump("assignments.updated")
                row.description = a.get("description")
                row.due_at = parse_dt(a.get("due_at"))
                row.required_files = a.get("required_files") or []
                row.max_score = int(a.get("max_score") or 100)
                row.status = a.get("status", "published")
                row.course_id = course.id if course else None
                creator = self.user_by_username(doc.get("instructor"))
                row.created_by = creator.id if creator else None

    # ---------------- 重置 ----------------
    def reset(self) -> None:
        """仅清空教学数据；users / audit / sessions 一律不动。"""
        def n(stmt) -> int:
            return self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0

        pairs = [
            (DatasetPermission, "dataset_permissions"),
            (DatasetVersion, "dataset_versions"),
            (DatasetFile, "dataset_files"),
            (ReferenceGenome, "reference_genomes"),
        ]
        for model, name in pairs:
            cnt = n(select(model.id))
            self.db.execute(delete(model))
            self.bump(f"reset.{name}", cnt)
        # 作业：已有学生提交的作业行保留（仅摘掉外键），其余删除。
        # 必须先处理 assignments，再删 labs / courses（外键约束）。
        kept_count = 0
        deleted_count = 0
        for row in self.db.scalars(select(Assignment)).all():
            sub_count = self.db.scalar(
                select(func.count()).select_from(Submission).where(
                    Submission.assignment_id == row.id
                )
            ) or 0
            if sub_count:
                row.lab_id = None
                row.course_id = None
                kept_count += 1
            else:
                self.db.execute(delete(Assignment).where(Assignment.id == row.id))
                deleted_count += 1
        self.bump("reset.assignments", deleted_count)
        self.bump("reset.assignments_kept", kept_count)

        for model, name in [
            (LearningProgress, "learning_progress"),
            (CourseEnrollment, "course_enrollments"),
            (Lesson, "lessons"),
            (CourseModule, "course_modules"),
            (Lab, "labs"),
            (Dataset, "datasets"),
        ]:
            cnt = n(select(model.id))
            self.db.execute(delete(model))
            self.bump(f"reset.{name}", cnt)

        course_count = self.db.scalar(select(func.count()).select_from(Course)) or 0
        self.db.execute(delete(Course))
        self.bump("reset.courses", course_count)
        self.db.flush()


# ------------------------------------------------------------------ 主流程


def collect(root: Path) -> dict[str, list[tuple[Path, dict]]]:
    out: dict[str, list[tuple[Path, dict]]] = {"labs": [], "courses": [], "datasets": []}
    for kind, folder in (("labs", "labs"), ("courses", "courses"), ("datasets", "datasets")):
        base = root / folder
        if not base.exists():
            continue
        for path in sorted(base.glob("*.yaml")):
            doc = load_yaml(path)
            validate(doc, kind, path)
            out[kind].append((path, doc))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="导入教学种子数据（YAML 为真源）")
    ap.add_argument("--dry-run", action="store_true", help="只校验 YAML 与数据库连接，不写入")
    ap.add_argument("--reset", action="store_true", help="先清空教学数据再重灌")
    ap.add_argument("--seed-dir", default=str(SEED_ROOT), help="种子目录（默认 backend/seed）")
    args = ap.parse_args()

    seed_root = Path(args.seed_dir).resolve()
    print(f"[seed] 种子目录: {seed_root}")

    try:
        docs = collect(seed_root)
    except Exception as exc:  # noqa: BLE001
        print(f"[seed] YAML 校验失败: {exc}", file=sys.stderr)
        return 2

    total = sum(len(v) for v in docs.values())
    print(f"[seed] YAML 校验通过: labs={len(docs['labs'])} courses={len(docs['courses'])} "
          f"datasets={len(docs['datasets'])} (共 {total} 个文件)")
    for kind in ("datasets", "courses", "labs"):
        for path, _doc in docs[kind]:
            print(f"         - {kind:8s} {path.relative_to(seed_root)}")

    from app.config import get_settings

    settings = get_settings()
    print(f"[seed] 数据库: {settings.database_url.split('@')[-1]}")

    db = SessionLocal()
    try:
        db.execute(select(1))
        print("[seed] 数据库连接正常")
        seeder = Seeder(db, settings.shared_root, args.dry_run)

        if args.reset:
            if args.dry_run:
                print("[seed] --dry-run：跳过实际清空")
            else:
                seeder.reset()
                print("[seed] 教学数据已清空（users / audit / sessions 未触碰）")

        # 顺序：课程 → 数据集 → 实操清单 → 课时与作业（依赖 lab / course）
        seeder.seed_courses(docs["courses"])
        seeder.seed_datasets(docs["datasets"])
        seeder.seed_labs(docs["labs"])
        seeder.seed_lessons(docs["courses"])
        seeder.seed_assignments(docs["courses"])

        if args.dry_run:
            db.rollback()
            print("[seed] --dry-run：已回滚，未写入任何数据")
        else:
            db.commit()
            print("[seed] 已提交")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        print(f"[seed] 失败: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()

    print("[seed] 写入统计:")
    for key in sorted(seeder.counts):
        print(f"         {key:34s} {seeder.counts[key]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
