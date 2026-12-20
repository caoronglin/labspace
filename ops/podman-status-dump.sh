#!/usr/bin/env bash
# ops/podman-status-dump.sh
# 宿主机定时任务脚本：将 rootful Podman 容器状态写入只读文件 /srv/labgo/podman-status.json，
# 供管理端 /api/admin/info 读取，无需向任何业务容器挂载 Podman/Docker socket。
set -euo pipefail

OUT_FILE="${LABSPACE_PODMAN_STATUS_PATH:-/srv/labgo/podman-status.json}"
TMP_FILE="${OUT_FILE}.tmp.$$"

mkdir -p "$(dirname "$OUT_FILE")"

python3 - "$OUT_FILE" "$TMP_FILE" << 'PY'
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone

out_file, tmp_file = sys.argv[1], sys.argv[2]
containers = []
error = ""

try:
    res = subprocess.run(
        ["podman", "ps", "-a", "--format", "{{.Names}}\t{{.Status}}\t{{.Image}}"],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    if res.returncode == 0:
        for line in res.stdout.splitlines():
            parts = line.split("\t")
            if len(parts) >= 3 and parts[0].strip():
                containers.append({
                    "name": parts[0].strip(),
                    "status": parts[1].strip(),
                    "image": parts[2].strip(),
                })
    else:
        error = (res.stderr or "").strip()[:200]
except Exception as exc:
    error = str(exc)

payload = {
    "runtime": "podman",
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "generated_ts": time.time(),
    "containers": containers,
    "error": error,
}
with open(tmp_file, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, ensure_ascii=False, indent=2)
os.chmod(tmp_file, 0o644)
os.replace(tmp_file, out_file)
print(f"wrote {len(containers)} containers -> {out_file}")
PY
