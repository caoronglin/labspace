"""Write the host-only backup status atomically, never expose keys or dump contents."""
import json
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def read_summary(path):
    summary = {}
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                row = json.loads(line)
                if row.get("message_type") == "summary":
                    summary = row
    except (OSError, ValueError):
        return {}
    return {k: summary[k] for k in ("total_bytes_processed", "data_added", "data_added_packed", "files_new", "files_changed", "files_unmodified", "snapshot_id", "total_duration") if k in summary}


def write_status(path, outcome, repo, keep, scope, mount, available, snapshots_path, summary_path):
    path = Path(path)
    try:
        disk = shutil.disk_usage(mount)
        disk_info = {"total": disk.total, "used": disk.used, "free": disk.free, "mount": mount}
    except OSError:
        disk_info = {}
    try:
        snapshots = json.loads(Path(snapshots_path).read_text()) if available else []
        if not isinstance(snapshots, list):
            raise ValueError("invalid snapshots")
    except (OSError, ValueError):
        snapshots, available = [], False
    items = [{k: s.get(k) for k in ("id", "time", "hostname", "tags", "paths")} for s in snapshots]
    items.sort(key=lambda s: s.get("time") or "", reverse=True)
    data = {"generated_at": datetime.now(timezone.utc).isoformat(), "outcome": outcome,
            "repo": repo, "scope": scope, "keep_within": keep, "disk": disk_info,
            "snapshots_available": available, "snapshots": items, "latest_backup": read_summary(summary_path)}
    atomic_write(path, data)


def atomic_write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fchmod(f.fileno(), 0o644)
            os.fsync(f.fileno())
        os.replace(temp, path)
        directory = os.open(path.parent, os.O_DIRECTORY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def refresh_snapshots(path, snapshots_path):
    path = Path(path)
    try:
        data = json.loads(path.read_text())
    except (OSError, ValueError):
        data = {}
    snapshots = json.loads(Path(snapshots_path).read_text())
    if not isinstance(snapshots, list):
        raise ValueError("invalid snapshots")
    data["snapshots"] = sorted(({k: s.get(k) for k in ("id", "time", "hostname", "tags", "paths")} for s in snapshots),
                               key=lambda s: s.get("time") or "", reverse=True)
    data["snapshots_available"] = True
    atomic_write(path, data)


if __name__ == "__main__" and len(sys.argv) == 4 and sys.argv[1] == "refresh":
    refresh_snapshots(sys.argv[2], sys.argv[3])
elif __name__ == "__main__":
    path, outcome, repo, keep, scope, mount, available, snapshots, summary = sys.argv[1:]
    write_status(path, outcome, repo, keep, scope, mount, available == "true", snapshots, summary)
