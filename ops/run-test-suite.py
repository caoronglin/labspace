#!/usr/bin/env python3
"""LabSpace 统一全栈自动化测试编排器（7 阶段端到端回归 + JSON 报告）。

用法：
  python3 ops/run-test-suite.py [--with-e2e] [--report /path/to/report.json]
"""
from __future__ import annotations

import argparse
import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_stage(name: str, cmd: list[str], cwd: Path, env: dict[str, str]) -> dict:
    t0 = time.perf_counter()
    proc = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=True)
    elapsed = round(time.perf_counter() - t0, 2)
    ok = proc.returncode == 0
    tail = (proc.stdout + "\n" + proc.stderr).strip().splitlines()[-8:]
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {name:42s} ({elapsed:5.2f}s)")
    if not ok:
        print("\n".join(f"  | {ln}" for ln in tail), file=sys.stderr)
    return {
        "name": name,
        "ok": ok,
        "elapsed_s": elapsed,
        "returncode": proc.returncode,
        "tail": tail,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="LabSpace Unified Full-Stack Test Suite")
    parser.add_argument("--with-e2e", action="store_true", help="Include live headless Chromium CDP E2E stage")
    parser.add_argument("--report", default="", help="Write structured JSON test report to path")
    args = parser.parse_args()

    env = os.environ.copy()
    home = os.path.expanduser("~")
    env["PATH"] = f"{home}/.local/node/bin:{home}/.local/go/bin:{env.get('PATH', '')}"
    env["PYTHONPATH"] = f"/usr/local/lib/python3.11/site-packages:{home}/.local/lib/python3.11/site-packages:{ROOT / 'backend'}"
    env.setdefault("LABSPACE_SESSION_SECRET", secrets.token_urlsafe(32))

    stages: list[tuple[str, list[str], Path]] = [
        ("1. Guard: MVU & Isolation", ["python3", "ops/check-mvu-isolation.py"], ROOT),
        ("2. Guard: Permission & CSRF Matrix", ["python3", "ops/check-permission-matrix.py"], ROOT),
        ("3. Guard: Route Wiring", ["python3", "ops/check-route-wiring.py"], ROOT),
        ("4. Guard: Docs & Links", ["python3", "ops/check-docs-links.py"], ROOT),
        ("5. Guard: Security Hardening", ["python3", "ops/check-security-hardening.py"], ROOT),
        ("6. Go Core: go test -race ./...", ["go", "test", "-race", "-count=1", "./..."], ROOT / "go-core"),
        (
            "7. Module: biotools-engine (-race)",
            ["go", "test", "-race", "-count=1", "./..."],
            ROOT / "modules/biotools-engine",
        ),
        ("8. Module: mvu-runtime (node --test)", ["node", "--test", "test/mvu.test.mjs"], ROOT / "modules/mvu-runtime"),
        (
            "9. Module: magpie-privacy-gateway",
            ["python3", "scripts/verify-config.py"],
            ROOT / "modules/magpie-privacy-gateway",
        ),
        ("10. Backend: pytest (Full Suite)", ["pytest", "-q", "backend/tests"], ROOT),
        ("11. Frontend: MVU Unit Tests", ["node", "--test", "tests/biotoolsMvu.test.ts", "tests/genomeBrowserMvu.test.ts"], ROOT / "frontend"),
        ("12. Frontend: AntD v6 Lint", ["npx", "antd", "lint", "./src"], ROOT / "frontend"),
        ("13. Frontend: tsc -b && vite build", ["npm", "run", "build"], ROOT / "frontend"),
    ]

    if args.with_e2e:
        e2e_cmd = ["node", "ops/e2e-live-cdp.mjs"]
        stages.append(("14. Live Full-Stack Chromium CDP E2E", e2e_cmd, ROOT))

    t_start = time.perf_counter()
    results = []
    for name, cmd, cwd in stages:
        results.append(run_stage(name, cmd, cwd, env))

    total_s = round(time.perf_counter() - t_start, 2)
    passed = sum(1 for r in results if r["ok"])
    failed = len(results) - passed

    print(f"\nSummary: {passed}/{len(results)} stages passed in {total_s:.2f}s (failed={failed})")

    if args.report:
        Path(args.report).write_text(
            json.dumps(
                {
                    "passed": failed == 0,
                    "stages_passed": passed,
                    "stages_total": len(results),
                    "total_elapsed_s": total_s,
                    "results": results,
                },
                indent=2,
                ensure_ascii=False,
            )
            + "\n",
            encoding="utf-8",
        )

    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
