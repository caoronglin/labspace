#!/usr/bin/env python3
"""宿主机运维代理（后台任务 / 备份快照删除）。

门户后端运行在容器里，看不到宿主机的 systemd 与 restic 仓库；本服务在宿主机
以 root 运行，只暴露一个带令牌鉴权的极小 HTTP 接口，供门户后端调用：

  POST /ops/tasks        列出受管单元状态
  POST /ops/tasks/logs   某个单元最近日志（journalctl）
  POST /ops/tasks/run    立即执行一次性任务（systemctl start --no-block）
  POST /ops/tasks/reset  清除失败状态（systemctl reset-failed）
  POST /ops/backup/forget 删除一个 restic 快照（调用 ops/backup-forget.sh）

安全约束：
  * 监听地址由 LAB_OPS_LISTEN 指定（默认 10.89.0.1:8111，podman 网桥网关）；
  * 所有 POST 必须携带 X-Ops-Token，令牌来自 LABSPACE_SERVICE_TOKEN 环境变量；
  * systemd 单元名硬编码白名单，绝不接受请求里的任意 unit；
  * 备份快照 ID 只允许 8–64 位十六进制；
  * 所有 systemctl/journalctl 调用使用固定参数列表，不拼 shell 字符串。
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_LISTEN = "10.89.0.1:8111"

MANAGED_UNITS = {
    "lab-daily-maintenance.timer",
    "lab-daily-maintenance.service",
    "lab-backup.timer",
    "lab-backup.service",
    "lab-backup-core.timer",
    "lab-backup-core.service",
    "lab-health.timer",
    "lab-health.service",
    "lab-rag.service",
    "lab-sandbox.service",
    "lab-ops.service",
    "labops-worker.service",
    "primer-workbench.service",
}
TRIGGERABLE_UNITS = {
    "lab-daily-maintenance.service",
    "lab-backup.service",
    "lab-backup-core.service",
    "lab-health.service",
}


def log(msg: str) -> None:
    print(f"[ops-agent] {msg}", flush=True)


def listen_addr() -> tuple[str, int]:
    raw = os.environ.get("LAB_OPS_LISTEN", DEFAULT_LISTEN).strip() or DEFAULT_LISTEN
    host, _, port_s = raw.rpartition(":")
    if not host:
        host = "10.89.0.1"
    try:
        port = int(port_s)
    except ValueError:
        port = 8111
    return host, port


def run(cmd: list[str], timeout: int = 30) -> tuple[int, str]:
    try:
        proc = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout, check=False
        )
    except subprocess.TimeoutExpired:
        return 124, "命令超时"
    except OSError as exc:
        return 127, f"{type(exc).__name__}: {exc}"
    return proc.returncode, (proc.stdout or "") + (proc.stderr or "")


def epoch_us_to_iso(value: object) -> str:
    """systemd 的 `list-timers --output=json` 使用微秒时间戳。"""
    if value in (None, "", 0):
        return ""
    try:
        micros = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return str(value)
    try:
        return datetime.fromtimestamp(micros / 1_000_000, tz=UTC).astimezone().isoformat()
    except (OverflowError, OSError, ValueError):
        return ""


def timer_schedule() -> dict[str, dict]:
    code, out = run(
        ["systemctl", "list-timers", "--all", "--output=json", "--no-pager"], timeout=20
    )
    if code != 0:
        return {}
    try:
        rows = json.loads(out or "[]")
    except json.JSONDecodeError:
        return {}
    result: dict[str, dict] = {}
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        unit = str(row.get("unit") or "")
        if unit:
            result[unit] = {
                "next": epoch_us_to_iso(row.get("next")),
                "last": epoch_us_to_iso(row.get("last")),
                "activates": str(row.get("activates") or ""),
            }
    return result


def unit_state(unit: str) -> dict[str, str]:
    code, out = run(
        [
            "systemctl", "show", unit, "--no-pager",
            "--property=Id,LoadState,ActiveState,SubState,Result,UnitFileState,"
            "ExecMainStartTimestamp,ExecMainExitTimestamp,ActiveEnterTimestamp,InactiveEnterTimestamp",
        ],
        timeout=20,
    )
    info: dict[str, str] = {}
    if code == 0:
        for line in (out or "").splitlines():
            if "=" in line:
                k, _, v = line.partition("=")
                info[k] = v
    return info


class Handler(BaseHTTPRequestHandler):
    server_version = "lab-ops-agent/1.0"

    def _reply(self, code: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") in ("/health", "/"):
            self._reply(200, {"ok": True, "service": "lab-ops"})
        else:
            self._reply(404, {"ok": False, "error": "not found"})

    def _authorized(self) -> bool:
        token = self.headers.get("X-Ops-Token", "")
        accepted = {os.environ.get("LABSPACE_SERVICE_TOKEN", "")}
        accepted.discard("")
        return bool(token) and token in accepted

    def _backup_forget(self, payload: dict) -> None:
        snapshot = str(payload.get("snapshot", "")).strip()
        if not re.fullmatch(r"[0-9a-fA-F]{8,64}", snapshot):
            self._reply(400, {"ok": False, "error": "快照 ID 必须是 8–64 位十六进制"})
            return
        script = SCRIPT_DIR / "backup-forget.sh"
        if not script.is_file():
            self._reply(500, {"ok": False, "error": "宿主机删除脚本不存在"})
            return
        try:
            code, out = run(["/bin/sh", str(script), snapshot], timeout=900)
        except Exception as exc:  # noqa: BLE001
            self._reply(500, {"ok": False, "error": f"{type(exc).__name__}: {exc}"})
            return
        if code != 0:
            detail = (out or "").strip().splitlines()[-1:] or ["未知错误"]
            log(f"backup forget failed: {detail[0]}")
            self._reply(500, {"ok": False, "error": detail[0]})
            return
        log(f"backup forget: {snapshot}")
        self._reply(200, {"ok": True, "snapshot": snapshot})

    def _tasks_list(self) -> None:
        timers = timer_schedule()
        units = []
        for unit in sorted(MANAGED_UNITS):
            info = unit_state(unit)
            schedule = timers.get(unit, {})
            kind = "timer" if unit.endswith(".timer") else "service"
            # 一次性任务执行完会回到 inactive；常驻服务则是 running。
            if kind == "service" and info.get("ActiveState") == "inactive":
                kind = "oneshot"
            last = schedule.get("last") or info.get("ExecMainExitTimestamp") or info.get("ExecMainStartTimestamp") or ""
            units.append(
                {
                    "unit": unit,
                    "kind": kind,
                    "active": info.get("ActiveState", "unknown"),
                    "result": info.get("Result", ""),
                    "sub": info.get("SubState", ""),
                    "enabled": info.get("UnitFileState", ""),
                    "last": last,
                    "next": schedule.get("next", ""),
                    "activates": schedule.get("activates", ""),
                    "triggerable": unit in TRIGGERABLE_UNITS,
                }
            )
        self._reply(200, {"ok": True, "units": units})

    def _task_action(self, payload: dict, action: str, allowed: set[str]) -> None:
        unit = str(payload.get("unit", "")).strip()
        if unit not in allowed:
            self._reply(400, {"ok": False, "error": "该单元不允许此操作"})
            return
        args = ["systemctl", action]
        if action == "start":
            args.append("--no-block")
        args.append(unit)
        code, out = run(args, timeout=30)
        if code != 0:
            detail = (out or "").strip().splitlines()[-1:] or ["未知错误"]
            self._reply(500, {"ok": False, "error": detail[0]})
            return
        log(f"task {action}: {unit}")
        self._reply(200, {"ok": True, "unit": unit})

    def _task_logs(self, payload: dict) -> None:
        unit = str(payload.get("unit", "")).strip()
        if unit not in MANAGED_UNITS:
            self._reply(400, {"ok": False, "error": "未知的后台任务"})
            return
        try:
            lines = int(payload.get("lines", 60))
        except (TypeError, ValueError):
            lines = 60
        lines = max(10, min(lines, 200))
        code, out = run(
            ["journalctl", "-u", unit, "-n", str(lines), "--no-pager", "--output=short-iso"],
            timeout=25,
        )
        if code != 0 and not (out or "").strip():
            self._reply(500, {"ok": False, "error": (out or "读取日志失败").strip()[:200]})
            return
        self._reply(200, {"ok": True, "unit": unit, "lines": (out or "").splitlines()})

    def do_POST(self) -> None:  # noqa: N802
        if not self._authorized():
            self._reply(401, {"ok": False, "error": "令牌无效"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0") or 0)
        except (TypeError, ValueError):
            length = 0
        try:
            payload = json.loads(self.rfile.read(length) or b"{}")
        except json.JSONDecodeError:
            self._reply(400, {"ok": False, "error": "请求体不是 JSON"})
            return
        if not isinstance(payload, dict):
            payload = {}
        path = self.path.rstrip("/")

        if path == "/ops/backup/forget":
            self._backup_forget(payload)
            return
        if path == "/ops/tasks":
            self._tasks_list()
            return
        if path == "/ops/tasks/run":
            self._task_action(payload, "start", TRIGGERABLE_UNITS)
            return
        if path == "/ops/tasks/reset":
            self._task_action(payload, "reset-failed", MANAGED_UNITS)
            return
        if path == "/ops/tasks/logs":
            self._task_logs(payload)
            return
        self._reply(404, {"ok": False, "error": "not found"})

    def log_message(self, format: str, *args) -> None:  # noqa: A002,A003
        log(format % args)


def main() -> None:
    host, port = listen_addr()
    server = ThreadingHTTPServer((host, port), Handler)
    log(f"监听 http://{host}:{port}（X-Ops-Token 鉴权）")
    server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
