"""工作区管理：稳定内部 ID、目录供给、路径安全、配额与用量。

重要边界：所有终端会话以同一个 Unix 账号（bioinfo）运行，目录分离是**组织性**隔离，
不是操作系统级安全隔离。任何应用层文件接口都必须自行校验归属与授权。
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import get_settings
from .models import User, Workspace

WORKSPACE_SUBDIRS = ("workspace", "scripts", "results", "notebooks", "logs")


class PathViolation(ValueError):
    """请求的路径越出了允许的根目录。"""


def _next_slug(db: Session) -> str:
    """使用数据库序列分配 student_XXX 序号，保证并发安全且不回用。"""
    # SAFETY: 语句是完全固定的常量 SQL，不含任何外部输入，不存在注入面。
    row = db.execute(text("SELECT nextval('workspace_slug_seq')")).scalar_one()  # noqa: S608
    return f"student_{int(row):03d}"


def ensure_slug_sequence(db: Session) -> None:
    db.execute(
        text(
            "CREATE SEQUENCE IF NOT EXISTS workspace_slug_seq "
            "START WITH 1 MINVALUE 1 OWNED BY NONE"
        )
    )
    db.commit()


def provision(db: Session, user: User, quota_bytes: int | None = None) -> Workspace:
    """为用户创建（幂等）工作区目录与数据库记录。"""
    settings = get_settings()
    ws = db.query(Workspace).filter(Workspace.user_id == user.id).one_or_none()
    if ws is not None:
        ensure_dirs(Path(ws.path))
        return ws

    ensure_slug_sequence(db)
    slug = _next_slug(db)
    root = settings.users_root / slug
    ensure_dirs(root)
    ws = Workspace(
        user_id=user.id,
        slug=slug,
        path=str(root),
        quota_bytes=quota_bytes or 10 * 1024**3,
    )
    db.add(ws)
    try:
        db.commit()
    except Exception:
        db.rollback()
        # 序列号已被占用（极端并发）→ 重新分配
        ensure_slug_sequence(db)
        slug = _next_slug(db)
        root = settings.users_root / slug
        ensure_dirs(root)
        ws = Workspace(user_id=user.id, slug=slug, path=str(root), quota_bytes=quota_bytes or 10 * 1024**3)
        db.add(ws)
        db.commit()
    db.refresh(ws)
    return ws


def ensure_dirs(root: Path) -> None:
    for name in WORKSPACE_SUBDIRS:
        (root / name).mkdir(parents=True, exist_ok=True)
    root.mkdir(parents=True, exist_ok=True)
    _write_bashrc(root / "workspace")


def _write_bashrc(workspace_home: Path) -> None:
    """生成学生工作区的 ~/.bashrc：把共享 Mamba 环境接入 PATH。

    说明：所有学生的 shell 以同一个 Unix 账号运行，此文件只是环境接入，
    不提供任何额外的访问控制。
    """
    settings = get_settings()
    env_path = settings.mamba_env_path
    mamba_bin = Path(os.environ.get("BIOINFO_MICROMAMBA_BIN", "/opt/micromamba/bin"))
    content = f"""# 生物信息学实习实训平台 —— 工作区 shell 配置（自动生成，可自行修改）
export MAMBA_ROOT_PREFIX="{settings.mamba_root}"
export CONDA_PREFIX="{env_path}"
export CONDA_DEFAULT_ENV="{settings.mamba_env_name}"
export PATH="{env_path}/bin:{mamba_bin}:$PATH"

# 常用别名
alias ll='ls -lh'
alias bioinfo-env='echo "环境 $CONDA_DEFAULT_ENV @ $CONDA_PREFIX"'
alias ws-root='echo "$HOME"'
"""
    try:
        target = workspace_home / ".bashrc"
        if target.exists():
            return
        workspace_home.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")
        target.chmod(0o644)
    except OSError:
        pass


def safe_join(base: Path, relative: str) -> Path:
    """把用户提供的相对路径解析到 base 内，拒绝任何越界（含符号链接）。"""
    base = base.resolve()
    rel = (relative or "").strip()
    if rel.startswith("/"):
        raise PathViolation("只允许相对路径")
    if ".." in Path(rel).parts:
        raise PathViolation("路径包含上级引用")
    candidate = (base / rel).resolve() if rel else base
    if candidate != base and base not in candidate.parents:
        raise PathViolation("路径越界")
    return candidate


def safe_shared_path(relative: str) -> Path:
    """解析共享数据路径（只读区）。"""
    settings = get_settings()
    return safe_join(settings.shared_root, relative)


def dir_usage(path: Path) -> tuple[int, int]:
    """返回 (总字节, 文件数)。跳过符号链接与不可读目录。"""
    total = 0
    count = 0
    for dirpath, dirnames, filenames in os.walk(path, onerror=lambda e: None):
        dirnames[:] = [d for d in dirnames if not (Path(dirpath) / d).is_symlink()]
        for name in filenames:
            fp = Path(dirpath) / name
            try:
                if fp.is_symlink():
                    continue
                total += fp.stat().st_size
                count += 1
            except OSError:
                continue
    return total, count


def refresh_usage(db: Session, ws: Workspace) -> Workspace:
    size, count = dir_usage(Path(ws.path))
    ws.size_bytes = size
    ws.file_count = count
    db.commit()
    return ws


def human_bytes(num: int) -> str:
    units = ["B", "KB", "MB", "GB", "TB"]
    value = float(num)
    for unit in units:
        if value < 1024 or unit == units[-1]:
            return f"{value:.1f} {unit}" if unit != "B" else f"{int(value)} B"
        value /= 1024
    return f"{value:.1f} TB"


def disk_free(path: Path) -> int:
    usage = shutil.disk_usage(path)
    return usage.free


def du_bytes(path: Path) -> int:
    try:
        out = subprocess.run(
            ["du", "-sb", "--apparent-size", str(path)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if out.returncode == 0 and out.stdout.strip():
            return int(out.stdout.split()[0])
    except (OSError, subprocess.SubprocessError, ValueError):
        pass
    return dir_usage(path)[0]
