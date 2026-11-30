#!/usr/bin/env python3
"""从 compose 文件里取出某个服务的构建参数。

用法：ops/_build_spec.py <compose.yaml> <service>

输出三行：context、dockerfile、target（都可能是空）。
"""
from __future__ import annotations

import re
import sys


def main() -> int:
    if len(sys.argv) != 3:
        print("用法: _build_spec.py <compose.yaml> <service>", file=sys.stderr)
        return 2
    compose_path, service = sys.argv[1], sys.argv[2]
    with open(compose_path, encoding="utf-8") as handle:
        lines = handle.read().splitlines()

    found: dict[str, str] = {}
    current = ""
    for line in lines:
        match = re.match(r"^  ([a-zA-Z0-9_-]+):\s*$", line)
        if match:
            current = match.group(1)
            continue
        if current != service:
            continue
        for key in ("context", "dockerfile", "target"):
            hit = re.match(r"^\s+" + key + r":\s*(.+)$", line)
            if hit:
                found[key] = hit.group(1).strip().strip("'\"")
    print(found.get("context", ""))
    print(found.get("dockerfile", "Dockerfile"))
    print(found.get("target", ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
