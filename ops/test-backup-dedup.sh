#!/usr/bin/env bash
# Isolated real-restic regression. Never use the host's backup environment or files.
set -euo pipefail
umask 077
ROOT="$(mktemp -d)"
trap 'rm -rf -- "$ROOT"' EXIT
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
unset RESTIC_PASSWORD RESTIC_PASSWORD_COMMAND
export RESTIC_REPOSITORY="$ROOT/repo"
export RESTIC_PASSWORD_FILE="$ROOT/key"
export XDG_CACHE_HOME="$ROOT/cache"
export LAB_BACKUP_LOCK="$ROOT/lock"
export LAB_BACKUP_REPO="$RESTIC_REPOSITORY" LAB_BACKUP_PASS_FILE="$RESTIC_PASSWORD_FILE"
export LAB_BACKUP_STATUS_FILE="$ROOT/status.json"
printf 'disposable fixture password only\n' >"$RESTIC_PASSWORD_FILE"
mkdir -p "$ROOT/data"
python3 - "$ROOT/data/a.bin" <<'PY'
import random,sys
with open(sys.argv[1],"wb") as f: f.write(random.Random(42).randbytes(2*1024*1024))
PY
restic init >/dev/null
restic backup --json --host fixture --tag labspace-core "$ROOT/data" >"$ROOT/first.jsonl"
cp "$ROOT/data/a.bin" "$ROOT/data/copy.bin"
restic backup --json --host fixture --tag labspace-core "$ROOT/data" >"$ROOT/second.jsonl"
restic check --read-data >/dev/null
restic restore latest --host fixture --target "$ROOT/restore" >/dev/null
cmp "$ROOT/data/a.bin" "$ROOT/restore$ROOT/data/a.bin"
cmp "$ROOT/data/copy.bin" "$ROOT/restore$ROOT/data/copy.bin"
restic snapshots --json >"$ROOT/snapshots.json"
python3 "$SCRIPT_DIR/backup-status.py" "$LAB_BACKUP_STATUS_FILE" ok "$RESTIC_REPOSITORY" 2d core "$ROOT" true "$ROOT/snapshots.json" "$ROOT/second.jsonl"
python3 - "$ROOT" <<'PY'
import json,sys
from pathlib import Path
root=Path(sys.argv[1]); data=json.loads((root/"status.json").read_text())
summary=data["latest_backup"]; assert data["snapshots_available"] and len(data["snapshots"])==2
assert summary["total_bytes_processed"]>=4*1024*1024 and summary["data_added"]<128*1024, summary
print("Real restic: duplicate 2 MiB file reused existing chunks; both files restored byte-for-byte")
PY
# A unique exact prefix is expanded to full SHA. Last recovery point is protected.
first="$(python3 -c 'import json,sys; print(sorted(json.load(open(sys.argv[1])),key=lambda x:x["time"])[0]["id"][:8])' "$ROOT/snapshots.json")"
bash "$SCRIPT_DIR/backup-forget.sh" "$first" >/dev/null
last="$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); assert len(d["snapshots"])==1; print(d["snapshots"][0]["id"])' "$LAB_BACKUP_STATUS_FILE")"
if bash "$SCRIPT_DIR/backup-forget.sh" "$last" >/dev/null 2>&1; then echo "last snapshot deletion was incorrectly accepted"; exit 1; fi
restic check --read-data >/dev/null
# Simulate a failed required database without contacting any production container.
mkdir -p "$ROOT/mock" "$ROOT/staging"
printf '#!/usr/bin/env bash\nexit 1\n' >"$ROOT/mock/podman"
chmod +x "$ROOT/mock/podman"
if PATH="$ROOT/mock:$PATH" LAB_BACKUP_STAGE="$ROOT/staging" LAB_BACKUP_CACHE="$ROOT/cache" bash "$SCRIPT_DIR/backup.sh" core >/dev/null 2>&1; then
  echo "missing required database incorrectly reported success"; exit 1
fi
python3 - "$LAB_BACKUP_STATUS_FILE" "$last" <<'PY'
import json,sys
d=json.load(open(sys.argv[1])); assert d["outcome"]=="failed" and len(d["snapshots"])==1 and d["snapshots"][0]["id"]==sys.argv[2], d
print("Required database failure leaves earlier recovery point intact and publishes failed status")
PY
