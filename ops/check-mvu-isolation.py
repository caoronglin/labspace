#!/usr/bin/env python3
"""静态守卫：校验 LabSpace 严格 MVU 分层与前后端隔离约束。

检查项：
1. 前端纯 MVU 状态机（frontend/src/mvu/*.ts）严禁直接调用 fetch / document.cookie / sessionStorage / localStorage。
2. 已迁移的 MVU 视图层（BioTools.tsx / PlotStudio.tsx）严禁直接调用 fetch / document.cookie / sessionStorage。
3. 桌面端纯 Update（desktop/internal/mvu/model.go, update.go）严禁导入 net/http、os/exec 或启动 goroutine。
4. 桌面端 View（desktop/cmd/labspace-desktop/main.go）严禁导入 net/http 或 sync.RWMutex。
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

CHECKS: list[tuple[str, list[Path], list[tuple[str, str]]]] = [
    (
        "Frontend MVU pure layer",
        sorted((ROOT / "frontend/src/mvu").glob("*.ts")),
        [
            (r"\bfetch\s*\(", "MVU 层禁止直接调用 fetch()"),
            (r"\bdocument\.cookie\b", "MVU 层禁止直接读取 document.cookie"),
            (r"\bsessionStorage\b", "MVU 层禁止直接访问 sessionStorage"),
            (r"\blocalStorage\b", "MVU 层禁止直接访问 localStorage"),
        ],
    ),
    (
        "Frontend MVU migrated Views",
        [
            ROOT / "frontend/src/pages/BioTools.tsx",
            ROOT / "frontend/src/pages/PlotStudio.tsx",
            ROOT / "frontend/src/components/OpenFilePreview.tsx",
            ROOT / "frontend/src/components/PdfViewer.tsx",
            ROOT / "frontend/src/pages/PdfTools.tsx",
            ROOT / "frontend/src/pages/GenomeBrowser.tsx",
            ROOT / "frontend/src/pages/Bioinfo.tsx",
            ROOT / "frontend/src/components/bio/BioToolsVisualizers.tsx",
        ],
        [
            (r"\bfetch\s*\(", "View 层禁止直接调用 fetch()，必须经 Gateway"),
            (r"\bdocument\.cookie\b", "View 层禁止直接读取 document.cookie"),
            (r"\bsessionStorage\b", "View 层禁止直接访问 sessionStorage，必须经 Gateway"),
        ],
    ),
    (
        "Desktop MVU pure Model/Update",
        [
            ROOT / "desktop/internal/mvu/model.go",
            ROOT / "desktop/internal/mvu/update.go",
        ],
        [
            (r'"net/http"', "Desktop Model/Update 禁止导入 net/http"),
            (r'"os/exec"', "Desktop Model/Update 禁止导入 os/exec"),
            (r"\bgo\s+func\s*\(", "Desktop Update 禁止直接启动 goroutine"),
        ],
    ),
    (
        "Desktop View isolation",
        [ROOT / "desktop/cmd/labspace-desktop/main.go"],
        [
            (r'"net/http"', "Desktop View 禁止直接导入 net/http"),
            (r"\bsync\.RWMutex\b", "Desktop View 禁止直接持有并发锁，状态归属 mvu.Store"),
            (r"\bgo\s+func\s*\(", "Desktop View 禁止直接启动后台 goroutine，副作用归属 mvu.Cmd"),
        ],
    ),
]


def main() -> int:
    violations: list[str] = []
    scanned = 0
    for scope, files, rules in CHECKS:
        for f in files:
            if not f.exists():
                violations.append(f"[{scope}] 缺少预期文件: {f.relative_to(ROOT)}")
                continue
            scanned += 1
            text = f.read_text(encoding="utf-8")
            # Strip single-line comments to avoid false positives in docstrings
            code_only = "\n".join(
                ln for ln in text.splitlines() if not ln.lstrip().startswith(("//", "*", "/*"))
            )
            for pattern, reason in rules:
                if re.search(pattern, code_only):
                    violations.append(f"[{scope}] {f.relative_to(ROOT)}: {reason} (匹配 {pattern})")

    if violations:
        print("✗ MVU 与前后端隔离守卫发现违例：", file=sys.stderr)
        for v in violations:
            print("  -", v, file=sys.stderr)
        return 1

    print(f"✓ MVU 与前后端隔离守卫通过：扫描 {scanned} 个核心分层文件，0 条违例")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
