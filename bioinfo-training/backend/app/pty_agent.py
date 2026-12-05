#!/usr/bin/env python3
"""bioinfo pty-agent —— 由 systemd-run 在受限 cgroup 内启动的 PTY 引导进程。

职责：从网关拿到 PTY 的 slave 文件描述符（SCM_RIGHTS 传递），把它接到
stdin/stdout/stderr，建立控制终端，然后 exec 用户 shell。

由于本进程由 systemd-run 启动，资源限额（cpu.max / memory.max / pids.max）
在 exec 之前就已生效，因此 shell 及其所有子进程天然继承限额，不存在竞态窗口。

注意：systemd 启动的主进程本身已经是进程组组长，直接 os.setsid() 会返回
EPERM。因此这里先 fork，由子进程 setsid() 并成为会话首进程，父进程负责
等待子进程结束（保持 unit 存活，便于 systemd 回收整个 cgroup）。
"""
from __future__ import annotations

import array
import contextlib
import fcntl
import os
import signal
import socket
import struct
import sys
import termios


def recv_fd(sock: socket.socket) -> int:
    """接收一个文件描述符（SCM_RIGHTS）。"""
    msg, ancdata, _flags, _addr = sock.recvmsg(4, socket.CMSG_SPACE(64))
    if not ancdata:
        raise RuntimeError("未收到文件描述符")
    level, type_, data = ancdata[0]
    if level != socket.SOL_SOCKET or type_ != socket.SCM_RIGHTS:
        raise RuntimeError("收到非法的辅助数据")
    fds = array.array("i")
    fds.frombytes(data[: len(data) - (len(data) % fds.itemsize)])
    return fds[0]


def set_winsize(fd: int, cols: int, rows: int) -> None:
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def parse_args(argv: list[str]) -> tuple[str | None, str, int, int]:
    sock_path = None
    shell = "/bin/bash"
    cols, rows = 120, 30
    i = 0
    while i < len(argv):
        if argv[i] == "--sock" and i + 1 < len(argv):
            sock_path = argv[i + 1]
            i += 2
        elif argv[i] == "--shell" and i + 1 < len(argv):
            shell = argv[i + 1]
            i += 2
        elif argv[i] == "--cols" and i + 1 < len(argv):
            cols = int(argv[i + 1])
            i += 2
        elif argv[i] == "--rows" and i + 1 < len(argv):
            rows = int(argv[i + 1])
            i += 2
        else:
            i += 1
    return sock_path, shell, cols, rows


def main() -> int:
    sock_path, shell, cols, rows = parse_args(sys.argv[1:])
    if not sock_path:
        print("缺少 --sock", file=sys.stderr)
        return 2

    client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    client.connect(sock_path)
    client.send(b"FD")
    slave_fd = recv_fd(client)
    client.close()

    with contextlib.suppress(OSError):
        set_winsize(slave_fd, cols, rows)

    pid = os.fork()
    if pid == 0:
        # ---- 子进程：成为会话首进程，把 pty 作为控制终端 ----
        try:
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
        except OSError as exc:
            print(f"无法建立控制终端: {exc}", file=sys.stderr)
            os._exit(1)
        os.dup2(slave_fd, 0)
        os.dup2(slave_fd, 1)
        os.dup2(slave_fd, 2)
        if slave_fd > 2:
            os.close(slave_fd)
        signal.signal(signal.SIGHUP, signal.SIG_DFL)
        signal.signal(signal.SIGPIPE, signal.SIG_DFL)
        signal.signal(signal.SIGINT, signal.SIG_DFL)
        try:
            # 用交互式非登录 shell：Debian 的 /etc/profile 会重置 PATH，
            # 导致共享 Mamba 环境的 bin 丢失。交互式 shell 只读工作区的 ~/.bashrc。
            # SAFETY: 此处刻意以 shell 作为 execv 目标（`shell -i`），且 shell 来自
            # 服务端配置而非请求参数；规则 S606 的「无 shell 启动进程」告警属误报。
            os.execv(shell, [shell, "-i"])  # noqa: S606
        except OSError as exc:
            print(f"无法启动 shell: {exc}", file=sys.stderr)
        os._exit(127)

    # ---- 父进程：等待 shell 结束，保持 unit 存活 ----
    os.close(slave_fd)
    try:
        _, status = os.waitpid(pid, 0)
    except KeyboardInterrupt:
        os._exit(130)
    except ChildProcessError:
        os._exit(0)
    if os.WIFEXITED(status):
        os._exit(os.WEXITSTATUS(status))
    os._exit(0)


if __name__ == "__main__":
    sys.exit(main())
