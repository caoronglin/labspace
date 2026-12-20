#!/usr/bin/env bash
# ops/labgo-endpoint-sync.sh
# 从 rootful Podman 容器动态发现内网 IP，生成 /srv/labdata/labgo/endpoints.json。
# v2026.12.0：适配 Podman 容器名（lab-research），移除已下线的 lab-docling；
# 缺失容器时写空映射并记 warning，不以非零码中断巡检。
set -euo pipefail

OUT_FILE="${LABGO_ENDPOINTS_FILE:-/srv/labdata/labgo/endpoints.json}"
TMP_FILE="${OUT_FILE}.tmp.$$"

declare -A CONTAINER_MAP=(
  ["research"]="lab-research"
  ["snapotter"]="lab-snapotter"
  ["searxng"]="lab-searxng"
  ["agentscope"]="lab-agentscope"
  ["biotools"]="lab-biotools"
  ["latex"]="lab-latex"
  ["tika"]="lab-tika"
)

mkdir -p "$(dirname "$OUT_FILE")"

python3 - "$OUT_FILE" "$TMP_FILE" << 'PY'
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

out_file, tmp_file = sys.argv[1], sys.argv[2]
mapping = {
    "research": "lab-research",
    "snapotter": "lab-snapotter",
    "searxng": "lab-searxng",
    "agentscope": "lab-agentscope",
    "biotools": "lab-biotools",
    "latex": "lab-latex",
    "tika": "lab-tika",
}

endpoints = {}
warnings = []

for key, cname in mapping.items():
    try:
        res = subprocess.run(
            ["podman", "inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}", cname],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        if res.returncode != 0:
            warnings.append(f"container {cname} not found or not running")
            continue
        ips = [ip.strip() for ip in res.stdout.split() if ip.strip()]
        # 优先选择 Podman 网段 10.89.0.0/16
        podman_ip = next((ip for ip in ips if ip.startswith("10.89.")), ips[0] if ips else "")
        if podman_ip:
            endpoints[key] = podman_ip
        else:
            warnings.append(f"container {cname} has no IPv4 address")
    except FileNotFoundError:
        warnings.append("podman CLI not installed")
        break
    except Exception as exc:
        warnings.append(f"inspect {cname} failed: {exc}")

payload = {
    "endpoints": endpoints,
    "generated_at": datetime.now(timezone.utc).isoformat(),
    "warnings": warnings,
}
with open(tmp_file, "w", encoding="utf-8") as fh:
    json.dump(payload, fh, ensure_ascii=False, indent=2)
os.chmod(tmp_file, 0o644)
os.replace(tmp_file, out_file)

for w in warnings:
    print(f"[WARN] {w}", file=sys.stderr)
print(f"synced {len(endpoints)} endpoints -> {out_file}")
PY
