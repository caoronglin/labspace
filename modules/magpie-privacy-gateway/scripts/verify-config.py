#!/usr/bin/env python3
import json, re, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
cfg = json.loads((root / "settings.example.json").read_text(encoding="utf-8"))
for k in ("redact", "redactFailClosed", "redactSecrets", "redactPersonalData"):
    if cfg.get(k) is not True:
        print(f"FAIL: {k} must be true", file=sys.stderr)
        sys.exit(1)

for f in root.rglob("*"):
    if f.is_file() and f.suffix in {".json", ".yml", ".yaml", ".conf", ".md"}:
        txt = f.read_text(encoding="utf-8", errors="ignore")
        for pat in (r"sk-[A-Za-z0-9]{24,}", r"ghp_[A-Za-z0-9]{30,}", r"AKIA[0-9A-Z]{16}"):
            if re.search(pat, txt):
                print(f"FAIL: secret pattern found in {f}", file=sys.stderr)
                sys.exit(1)

print("OK: magpie-privacy-gateway config verified (fail-closed + zero secrets)")
