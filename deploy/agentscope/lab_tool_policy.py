"""Local workspace path policy for the portal's native AgentScope tools."""
from __future__ import annotations
import os


def contained(workdir: str | None, value: str, cwd: str | None = None) -> bool:
    if not (workdir and value) or "\x00" in value:
        return False
    root = os.path.realpath(workdir)
    if not os.path.isabs(value) and not cwd:
        return False
    candidate = os.path.realpath(value if os.path.isabs(value) else os.path.join(cwd or root, value))
    try:
        return os.path.commonpath((root, candidate)) == root
    except ValueError:
        return False


def safe_search_pattern(value: str) -> bool:
    return not value.startswith(("/", "\\")) and ".." not in value.replace("\\", "/").split("/") and "\x00" not in value
