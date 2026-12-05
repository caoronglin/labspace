#!/usr/bin/env python3
"""bioinfo-cgroup-helper —— 受限的 systemd/cgroup 资源管理助手（root 运行）。

设计目标（来自平台安全边界要求）：
- 终端服务本身**没有任何 root 权限**，只能通过这个 unix socket 请求受限操作。
- 助手只接受固定集合的操作，不接受任意 systemd 命令、任意 argv 或任意 systemd 属性。
- 资源限额来自 root 拥有的配置文件 /etc/bioinfo-training/resource-profiles.json，
  调用方只能引用档位名称，不能直接下发 cpu.max / memory.max 等原始值。

协议：一行一个 JSON 对象。
  请求 {"op": "spawn|stop|status|list|metrics", ...}
  响应 {"ok": true, ...} 或 {"ok": false, "error": "..."}
"""
from __future__ import annotations

import contextlib
import json
import os
import re
import socketserver
import subprocess
import sys
from pathlib import Path

SOCKET_PATH = Path(os.environ.get("BIOINFO_CGROUP_SOCKET", "/run/bioinfo/cgroup.sock"))
PROFILES_FILE = Path(os.environ.get("BIOINFO_PROFILES_FILE", "/etc/bioinfo-training/resource-profiles.json"))
SLICE = os.environ.get("BIOINFO_CGROUP_SLICE", "bioinfo.slice")
UNIT_PREFIX = os.environ.get("BIOINFO_UNIT_PREFIX", "bioinfo-term-")
PTY_AGENT = os.environ.get("BIOINFO_PTY_AGENT", "/usr/lib/bioinfo/pty_agent.py")
SERVICE_USER = os.environ.get("BIOINFO_SERVICE_USER", "bioinfo")
ALLOWED_USERS_ROOT = Path(os.environ.get("BIOINFO_USERS_ROOT", "/srv/labdata/bioinfo-training/users"))
ALLOWED_SOCK_DIR = Path(os.environ.get("BIOINFO_RUN_DIR", "/run/bioinfo"))
ENV_ALLOWLIST = {
    "TERM",
    "LANG",
    "LC_ALL",
    "PATH",
    "HOME",
    "SHELL",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "MAMBA_ROOT_PREFIX",
    "CONDA_PREFIX",
    "CONDA_DEFAULT_ENV",
    "BIOINFO_ENVIRONMENT_VERSION",
}

SID_RE = re.compile(r"^[a-z0-9_-]{1,48}$")
SOCK_RE = re.compile(r"^[a-z0-9_.-]{1,64}\.sock$")


def load_profiles() -> dict[str, dict]:
    try:
        data = json.loads(PROFILES_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return {str(k): dict(v) for k, v in (data.get("profiles") or {}).items()}


def unit_name(sid: str) -> str:
    return f"{UNIT_PREFIX}{sid}"


def run(cmd: list[str], timeout: int = 20) -> tuple[int, str, str]:
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def systemd_show(unit: str, props: list[str]) -> dict:
    code, out, _ = run(["systemctl", "show", unit, "--no-pager", "--property=" + ",".join(props)])
    if code != 0:
        return {}
    result = {}
    for line in out.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            result[k] = v
    return result


def cgroup_dir(unit: str) -> Path:
    cg = systemd_show(unit, ["ControlGroup"]).get("ControlGroup", "")
    return Path("/sys/fs/cgroup") / cg.lstrip("/") if cg else Path("/sys/fs/cgroup")


def read_cgroup_value(path: Path, default: str = "") -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return default


def validate_cwd(cwd: str) -> str:
    if not cwd:
        raise ValueError("cwd 不能为空")
    p = Path(cwd).resolve()
    root = ALLOWED_USERS_ROOT.resolve()
    if p != root and root not in p.parents:
        raise ValueError("cwd 不在工作区根目录内")
    if not p.exists() or not p.is_dir():
        raise ValueError("cwd 不存在")
    return str(p)


def validate_sock(sock: str) -> str:
    if not sock:
        raise ValueError("sock 不能为空")
    p = Path(sock)
    if p.parent != ALLOWED_SOCK_DIR or not SOCK_RE.match(p.name):
        raise ValueError("sock 路径非法")
    return str(p)


def validate_env(env: dict | None) -> dict:
    out = {}
    for key, value in (env or {}).items():
        if key in ENV_ALLOWLIST and isinstance(value, str):
            out[key] = value
    return out


def op_spawn(req: dict) -> dict:
    sid = str(req.get("sid", ""))
    if not SID_RE.match(sid):
        raise ValueError("sid 非法")
    profiles = load_profiles()
    profile_key = str(req.get("profile", ""))
    if profile_key not in profiles:
        raise ValueError(f"未知资源档位: {profile_key}")
    profile = profiles[profile_key]
    cwd = validate_cwd(str(req.get("cwd", "")))
    sock = validate_sock(str(req.get("sock", "")))
    env = validate_env(req.get("env"))

    unit = unit_name(sid)
    # 幂等：先停掉同名残留单元
    run(["systemctl", "stop", unit], timeout=15)

    cmd = [
        "systemd-run",
        f"--unit={unit}",
        f"--slice={SLICE}",
        f"--property=User={SERVICE_USER}",
        f"--property=WorkingDirectory={cwd}",
        f"--property=MemoryMax={profile['memory_max']}",
        f"--property=MemorySwapMax={profile.get('memory_swap_max', '0')}",
        f"--property=CPUQuota={profile['cpu_quota']}",
        f"--property=TasksMax={int(profile.get('tasks_max', 256))}",
        "--property=MemoryAccounting=yes",
        "--property=CPUAccounting=yes",
        "--property=TasksAccounting=yes",
        "--property=IOAccounting=yes",
        "--property=KillMode=control-group",
        "--property=KillSignal=SIGTERM",
        "--property=TimeoutStopSec=10",
        "--property=Restart=no",
        "--property=StandardOutput=journal",
        "--property=StandardError=journal",
    ]
    if profile.get("io_weight"):
        cmd.append(f"--property=IOWeight={profile['io_weight']}")
    env_args: list[str] = []
    for key, value in env.items():
        env_args.append(f"--setenv={key}={value}")
    cmd.extend(env_args)
    cmd.extend([sys.executable, PTY_AGENT, "--sock", sock])

    code, out, err = run(cmd, timeout=30)
    if code != 0:
        raise RuntimeError(f"systemd-run 失败: {err or out}")
    info = systemd_show(unit, ["ActiveState", "SubState", "MainPID", "ControlGroup", "User"])
    return {
        "unit": unit,
        "pid": int(info.get("MainPID", 0) or 0),
        "cgroup": info.get("ControlGroup", ""),
        "state": info.get("ActiveState", ""),
        "profile": profile_key,
    }


def op_stop(req: dict) -> dict:
    sid = str(req.get("sid", ""))
    if not SID_RE.match(sid):
        raise ValueError("sid 非法")
    unit = unit_name(sid)
    run(["systemctl", "stop", unit], timeout=20)
    run(["systemctl", "reset-failed", unit], timeout=10)
    return {"unit": unit, "stopped": True}


def op_status(req: dict) -> dict:
    sid = str(req.get("sid", ""))
    if not SID_RE.match(sid):
        raise ValueError("sid 非法")
    unit = unit_name(sid)
    props = ["ActiveState", "SubState", "MainPID", "ControlGroup", "User", "MemoryCurrent", "CPUUsageNSec", "TasksCurrent"]
    return {"unit": unit, "properties": systemd_show(unit, props)}


def op_metrics(req: dict) -> dict:
    sid = str(req.get("sid", ""))
    if not SID_RE.match(sid):
        raise ValueError("sid 非法")
    unit = unit_name(sid)
    cg = cgroup_dir(unit)
    cpu_stat = {}
    try:
        for line in read_cgroup_value(cg / "cpu.stat").splitlines():
            if " " in line:
                k, v = line.split(" ", 1)
                cpu_stat[k] = v.strip()
    except OSError:
        pass
    return {
        "unit": unit,
        "cgroup": str(cg),
        "memory_current": int(read_cgroup_value(cg / "memory.current", "0") or 0),
        "memory_max": read_cgroup_value(cg / "memory.max", "max"),
        "memory_swap_max": read_cgroup_value(cg / "memory.swap.max", "max"),
        "pids_current": int(read_cgroup_value(cg / "pids.current", "0") or 0),
        "pids_max": read_cgroup_value(cg / "pids.max", "max"),
        "cpu_max": read_cgroup_value(cg / "cpu.max", ""),
        "cpu_stat": cpu_stat,
        "io_stat": read_cgroup_value(cg / "io.stat", "")[:4000],
    }


def op_list(req: dict) -> dict:
    code, out, _ = run(["systemctl", "list-units", f"{UNIT_PREFIX}*", "--all", "--no-pager", "--plain"])
    units = []
    for line in out.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 4:
            units.append({"unit": parts[0], "active": parts[2], "sub": parts[3]})
    return {"units": units}


OPS = {
    "spawn": op_spawn,
    "stop": op_stop,
    "status": op_status,
    "metrics": op_metrics,
    "list": op_list,
}


class Handler(socketserver.BaseRequestHandler):
    def handle(self) -> None:
        raw = self.request.recv(65536)
        if not raw:
            return
        try:
            req = json.loads(raw.decode("utf-8"))
            op = str(req.get("op", ""))
            if op not in OPS:
                raise ValueError(f"未知操作: {op}")
            result = OPS[op](req)
            payload = {"ok": True, **result}
        except Exception as exc:  # noqa: BLE001
            payload = {"ok": False, "error": f"{type(exc).__name__}: {exc}"}
        with contextlib.suppress(OSError):
            self.request.sendall((json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8"))


class Server(socketserver.ThreadingUnixStreamServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> None:
    SOCKET_PATH.parent.mkdir(parents=True, exist_ok=True)
    gid = None
    try:
        import grp

        gid = grp.getgrnam("bioinfo").gr_gid
    except (KeyError, OSError):
        gid = None
    if gid is not None:
        # 运行目录需要让 bioinfo 组可写：终端网关要在这里创建 PTY 控制套接字
        with contextlib.suppress(OSError):
            os.chown(SOCKET_PATH.parent, 0, gid)
        # SAFETY: 目录必须让 bioinfo 组可写——终端网关要在此创建 PTY 控制套接字。
        # 0o644 会移除组写位，直接破坏该能力；权限范围已由属主 0 + 单一 bioinfo 组收敛。
        with contextlib.suppress(OSError):
            os.chmod(SOCKET_PATH.parent, 0o770)
    if SOCKET_PATH.exists():
        SOCKET_PATH.unlink()
    server = Server(str(SOCKET_PATH), Handler)
    os.chmod(SOCKET_PATH, 0o660)
    if gid is not None:
        with contextlib.suppress(OSError):
            os.chown(SOCKET_PATH, 0, gid)
    print(f"bioinfo-cgroup-helper listening on {SOCKET_PATH}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
