"""Shared submission constraints for the API, grading names and UI."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .models import Lab

MAX_FILE_UPLOAD = 256 * 1024 * 1024
MAX_SUBMISSION_UPLOAD = 512 * 1024 * 1024
MAX_SUBMISSION_FILES = 20


def file_key(name: str) -> str:
    return PurePosixPath(str(name).strip().replace("\\", "/")).name.lower()


@dataclass(frozen=True)
class UploadRules:
    maxFileBytes: int
    maxTotalBytes: int
    maxFiles: int
    acceptedFormats: tuple[str, ...]

    def accepts(self, name: str) -> bool:
        return not self.acceptedFormats or any(name.lower().endswith(ext) for ext in self.acceptedFormats)

    def as_dict(self) -> dict:
        return {"maxFileBytes": self.maxFileBytes, "maxTotalBytes": self.maxTotalBytes,
                "maxFiles": self.maxFiles, "acceptedFormats": list(self.acceptedFormats)}


def upload_rules(lab: Lab | None, *, hard_file=MAX_FILE_UPLOAD, hard_total=MAX_SUBMISSION_UPLOAD) -> UploadRules:
    configured = lab.submission_requirements if lab and isinstance(lab.submission_requirements, dict) else {}
    limit = configured.get("max_file_size_mb")
    maximum = min(hard_file, limit * 1024 * 1024) if type(limit) is int and limit > 0 else hard_file
    formats = configured.get("accepted_formats")
    accepted = tuple(sorted({
        x.strip().lower() for x in formats
        if isinstance(x, str) and x.strip().startswith(".") and 2 <= len(x.strip()) <= 32
        and "/" not in x and "\\" not in x
    })) if isinstance(formats, list) else ()
    return UploadRules(maximum, hard_total, MAX_SUBMISSION_FILES, accepted)
