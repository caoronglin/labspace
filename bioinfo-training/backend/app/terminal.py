"""终端会话管理：PTY、cgroup 限额、WebSocket 广播、重连与空闲回收。

安全边界：
- 所有 shell 进程都以平台服务账号（bioinfo）运行；系统管理员可通过后端 API
  启动/停止会话，但平台**不会**向浏览器暴露任意 systemd 命令或主机管理操作。
- 会话 ID 不是 bearer 凭证：WebSocket 握手时必须携带有效会话 Cookie，
  且数据库中该会话必须属于当前用户。
"""
from __future__ import annotations

import asyncio
import contextlib
import fcntl
import os
import pty
import socket
import struct
import termios
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select

from .config import get_settings
from .db import SessionLocal
from .models import TerminalSession, TerminalSessionEvent, User, Workspace

RUN_DIR = Path("/run/bioinfo")
SHELL_ENV_BASE = {
    "TERM": "xterm-256color",
    "LANG": "zh_CN.UTF-8",
    "LC_ALL": "zh_CN.UTF-8",
    "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
    "SHELL": "/bin/bash",
    "PYTHONUNBUFFERED": "1",
}
MICROMAMBA_BIN = Path(os.environ.get("BIOINFO_MICROMAMBA_BIN", "/opt/micromamba/bin"))


def utcnow() -> datetime:
    return datetime.now(UTC)


# ------------------------------------------------------------------ 助手客户端

class TerminalCapacityError(RuntimeError):
    """终端容量已满。

    继承 RuntimeError：路由层现有的 ``except RuntimeError`` 不用改也能接住。
    extra 里带上占用数与下一步提示，前端才能告诉学生"等多久 / 要不要先关自己的"。
    """

    def __init__(self, message: str, extra: dict | None = None) -> None:
        super().__init__(message)
        self.extra = extra or {}


class CgroupHelperError(RuntimeError):
    pass


class CgroupHelper:
    def __init__(self, socket_path: Path | None = None) -> None:
        self.socket_path = socket_path or get_settings().cgroup_helper_socket

    def call(self, payload: dict, timeout: float = 30.0) -> dict:
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
                sock.settimeout(timeout)
                sock.connect(str(self.socket_path))
                sock.sendall(__import__("json").dumps(payload).encode("utf-8"))
                chunks = []
                while True:
                    data = sock.recv(65536)
                    if not data:
                        break
                    chunks.append(data)
                    if b"\n" in data:
                        break
        except OSError as exc:
            raise CgroupHelperError(f"无法连接资源助手: {exc}") from exc
        raw = b"".join(chunks).decode("utf-8").strip()
        if not raw:
            raise CgroupHelperError("资源助手无响应")
        resp = __import__("json").loads(raw)
        if not resp.get("ok"):
            raise CgroupHelperError(str(resp.get("error", "未知错误")))
        return resp

    def spawn(self, sid: str, profile: str, cwd: str, sock_path: str, env: dict) -> dict:
        return self.call(
            {"op": "spawn", "sid": sid, "profile": profile, "cwd": cwd, "sock": sock_path, "env": env}
        )

    def stop(self, sid: str) -> dict:
        return self.call({"op": "stop", "sid": sid})

    def status(self, sid: str) -> dict:
        return self.call({"op": "status", "sid": sid})

    def metrics(self, sid: str) -> dict:
        return self.call({"op": "metrics", "sid": sid})

    def list(self) -> dict:
        return self.call({"op": "list"})


helper = CgroupHelper()


# ------------------------------------------------------------------ 运行时

@dataclass
class SessionRuntime:
    session_id: str
    user_id: str
    master_fd: int
    unit: str
    # systemd 单元名用的 32 位十六进制 sid（与 session_id 的带横线 UUID 不同），
    # 停止会话时必须用它，否则 systemctl stop 会作用在不存在的单元上，pty-agent 残留常驻。
    unit_sid: str = ""
    cgroup: str = ""
    pid: int = 0
    profile: str = "standard"
    cwd: str = ""
    started_at: float = field(default_factory=time.time)
    last_activity: float = field(default_factory=time.time)
    subscribers: set[asyncio.Queue] = field(default_factory=set)
    reader_task: asyncio.Task | None = None
    sock_path: str = ""
    closed: bool = False


class TerminalManager:
    def __init__(self) -> None:
        self._sessions: dict[str, SessionRuntime] = {}
        self._lock = asyncio.Lock()

    # ------------------------------------------------------------ 内部
    async def _read_loop(self, rt: SessionRuntime) -> None:
        loop = asyncio.get_running_loop()
        fd = rt.master_fd
        try:
            while not rt.closed:
                try:
                    data = await loop.run_in_executor(None, os.read, fd, 65536)
                except OSError:
                    break
                if not data:
                    break
                rt.last_activity = time.time()
                text = data.decode("utf-8", errors="replace")
                for q in list(rt.subscribers):
                    q.put_nowait({"type": "output", "data": text})
        finally:
            for q in list(rt.subscribers):
                q.put_nowait({"type": "exit", "data": ""})
            rt.closed = True

    # ------------------------------------------------------------ 创建
    async def create_session(
        self,
        *,
        user: User,
        workspace: Workspace,
        profile: str,
        cols: int = 120,
        rows: int = 30,
        admission_check=None,
    ) -> SessionRuntime:
        settings = get_settings()
        # 会话 ID 必须是完整 UUID：terminal_sessions.id 是 UUID 列，
        # WebSocket 路径 /ws/v1/terminal/{session_id} 也会按 UUID 解析。
        # systemd 单元名用 32 位十六进制（符合 SID_RE 的长度与字符限制）。
        session_uuid = uuid.uuid4()
        sid = str(session_uuid)
        unit_sid = session_uuid.hex

        if not self._can_admit(admission_check):
            # 光说"容量已满"没用：学生不知道要等多久、也不知道是不是自己占的。
            # 把**当前占用 / 总容量**和**别人的占用**说出来，并给出可执行的下一步。
            settings = get_settings()
            active = self.active_sessions()
            total = settings.global_max_active_sessions
            mine = sum(1 for s in active if getattr(s, "user_id", None) == getattr(user, "id", None))
            raise TerminalCapacityError(
                f"终端容量已满（{len(active)}/{total}）。"
                f"其中你自己占用 {mine} 个。",
                extra={
                    "active": len(active),
                    "max": total,
                    "mine": mine,
                    "per_user_max": settings.terminal_max_sessions_per_user,
                    # 单人上限为 1 时，自己已经有会话就不是"等"的问题，
                    # 而是"先关掉自己那个"的问题 —— 提示要分开，否则用户白等。
                    "hint": (
                        "你已经有一个终端会话了，先关闭它再新建。"
                        if mine >= settings.terminal_max_sessions_per_user
                        else "请稍后重试，或联系老师释放其它会话。"
                    ),
                },
            )

        master_fd, slave_fd = pty.openpty()
        try:
            fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        except OSError:
            pass

        RUN_DIR.mkdir(parents=True, exist_ok=True)
        sock_path = RUN_DIR / f"pty-{unit_sid}.sock"
        if sock_path.exists():
            sock_path.unlink()
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(str(sock_path))
        server.listen(1)
        # accept() 会在线程池中执行，必须保持阻塞模式：
        # 若设为非阻塞，accept() 会立刻抛 BlockingIOError(EAGAIN)，
        # 导致终端会话创建 500（2026-11-02 实测）。
        # 这里用 settimeout 兜底，避免异常时线程永久阻塞。
        server.settimeout(25)

        env = dict(SHELL_ENV_BASE)
        env["HOME"] = str(Path(workspace.path) / "workspace")
        env["USER"] = settings.terminal_service_user
        env["LOGNAME"] = settings.terminal_service_user
        env["PWD"] = str(Path(workspace.path) / "workspace")
        env["MAMBA_ROOT_PREFIX"] = str(settings.mamba_root)
        env["CONDA_PREFIX"] = str(settings.mamba_env_path)
        env["CONDA_DEFAULT_ENV"] = settings.mamba_env_name
        env["BIOINFO_ENVIRONMENT_VERSION"] = ""

        extra_path = [str(settings.mamba_env_path / "bin")]
        if MICROMAMBA_BIN.is_dir():
            extra_path.append(str(MICROMAMBA_BIN))
        env["PATH"] = ":".join(extra_path + [env["PATH"]])
        try:
            result = helper.spawn(
                unit_sid,
                profile,
                str(Path(workspace.path) / "workspace"),
                str(sock_path),
                env,
            )
        except Exception:
            os.close(master_fd)
            os.close(slave_fd)
            server.close()
            with contextlib.suppress(OSError):
                sock_path.unlink()
            raise

        # 接受 pty-agent 连接并把 slave fd 传过去
        loop = asyncio.get_running_loop()
        try:
            conn, _ = await asyncio.wait_for(
                loop.run_in_executor(None, server.accept), timeout=15
            )
            await loop.run_in_executor(None, _send_fd, conn, slave_fd)
        except Exception:
            with contextlib.suppress(Exception):
                helper.stop(unit_sid)
            os.close(master_fd)
            os.close(slave_fd)
            server.close()
            with contextlib.suppress(OSError):
                sock_path.unlink()
            raise
        finally:
            with contextlib.suppress(Exception):
                server.close()
            with contextlib.suppress(OSError):
                sock_path.unlink()

        os.close(slave_fd)

        rt = SessionRuntime(
            session_id=sid,
            user_id=str(user.id),
            master_fd=master_fd,
            unit=result.get("unit", f"bioinfo-term-{unit_sid}"),
            unit_sid=unit_sid,
            cgroup=result.get("cgroup", ""),
            pid=int(result.get("pid", 0) or 0),
            profile=profile,
            cwd=str(Path(workspace.path) / "workspace"),
        )
        self._sessions[sid] = rt
        rt.reader_task = asyncio.create_task(self._read_loop(rt))
        return rt

    # ------------------------------------------------------------ 停止
    async def stop_session(self, rt: SessionRuntime, reason: str = "stopped") -> None:
        if rt.closed and rt.master_fd < 0:
            return
        rt.closed = True
        # 用 unit_sid（无横线）停止单元：session_id 是带横线 UUID，
        # 直接传给它会 stop 不到真实单元，导致 pty-agent 进程残留。
        with contextlib.suppress(Exception):
            helper.stop(rt.unit_sid or rt.session_id.replace("-", ""))
        with contextlib.suppress(OSError):
            os.close(rt.master_fd)
        rt.master_fd = -1
        if rt.reader_task:
            rt.reader_task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await rt.reader_task
        self._sessions.pop(rt.session_id, None)
        self._record_event(rt.session_id, "stopped", {"reason": reason})

    # ------------------------------------------------------------ 写入
    def write(self, rt: SessionRuntime, data: str) -> None:
        if rt.master_fd < 0:
            return
        payload = data.encode("utf-8")
        with contextlib.suppress(OSError):
            os.write(rt.master_fd, payload)
        rt.last_activity = time.time()

    def resize(self, rt: SessionRuntime, cols: int, rows: int) -> None:
        if rt.master_fd < 0:
            return
        with contextlib.suppress(OSError):
            fcntl.ioctl(rt.master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    # ------------------------------------------------------------ 容量
    def active_sessions(self) -> list[SessionRuntime]:
        return [rt for rt in self._sessions.values() if not rt.closed]

    def _can_admit(self, admission_check=None) -> bool:
        settings = get_settings()
        if len(self.active_sessions()) >= settings.global_max_active_sessions:
            return False
        if admission_check is not None and not admission_check():
            return False
        return True

    def current_usage(self) -> dict:
        total_mem = 0
        total_cpu = 0.0
        for rt in self.active_sessions():
            try:
                m = helper.metrics(rt.unit_sid or rt.session_id.replace("-", ""))
                total_mem += int(m.get("memory_current", 0) or 0)
            except Exception:
                continue
        return {
            "active_sessions": len(self.active_sessions()),
            "memory_bytes": total_mem,
            "max_sessions": get_settings().global_max_active_sessions,
        }

    # ------------------------------------------------------------ 数据库
    def _record_event(self, session_id: str, event_type: str, detail: dict) -> None:
        with SessionLocal() as db:
            row = db.scalar(select(TerminalSession).where(TerminalSession.id == uuid.UUID(session_id)))
            if row is None:
                return
            db.add(
                TerminalSessionEvent(
                    session_id=row.id,
                    event_type=event_type,
                    detail=detail,
                )
            )
            db.commit()

    def reap_idle(self, minutes: int | None = None) -> list[str]:
        settings = get_settings()
        limit = minutes if minutes is not None else settings.terminal_idle_timeout_minutes
        cutoff = time.time() - limit * 60
        reaped = []
        for rt in list(self.active_sessions()):
            if rt.last_activity < cutoff:
                reaped.append(rt.session_id)
        return reaped


def _send_fd(conn: socket.socket, fd: int) -> None:
    import array

    fds = array.array("i", [fd])
    conn.sendmsg([b"FD"], [(socket.SOL_SOCKET, socket.SCM_RIGHTS, fds.tobytes())])
    conn.close()


manager = TerminalManager()
