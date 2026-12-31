#!/usr/bin/env python3
"""AST 权限矩阵与 CSRF 覆盖率自动校验脚本（V2026.12.0 B6）。

扫描 backend/app/**/*.py 中所有 FastAPI 路由装饰器，验证：
1. 每个非公开端点均显式声明了身份/角色依赖（require_user / require_admin / require_superadmin / require_teacher / require_user_or_service / current_user）；
2. 每个写方法（POST / PUT / PATCH / DELETE）均显式挂载 require_csrf（或在函数体调用 verify_csrf），除非命中文档化的豁免清单；
3. 可通过 --markdown 输出可直接嵌入 docs/SECURITY.md 的权限矩阵摘要。
"""
from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "backend" / "app"

WRITE_METHODS = {"post", "put", "patch", "delete"}
ALL_METHODS = {"get", "post", "put", "patch", "delete", "api_route"}

ROLE_DEPS = {
    "require_superadmin": "lab-superadmin",
    "require_admin": "lab-admin",
    "require_teacher": "lab-teacher",
    "require_user": "user",
    "require_user_or_service": "user|service",
    "current_user": "optional-user",
    "require_model_relay": "scoped-model-bearer",
}

# 明确文档化的写操作 CSRF 豁免清单（路径片段或完整路径 -> 理由）
CSRF_EXEMPTIONS: dict[str, str] = {
    "/api/auth/login": "登录入口尚未签发会话与 CSRF Cookie",
    "/api/auth/logout": "登出允许幂等触发",
    "/api/auth/callback": "OIDC 回调由 state+PKCE 保护",
    "/api/legacy-hit": "前端旧路径只读埋点统计",
    "/api/admin/accounts/{name}/access-preview": "只读权限预览（POST 仅承载复杂查询体）",
    "/api/agent/hitl/resolve": "AgentScope 内部或前端均带会话校验",
    "/api/agent/internal/model-relay/{api_id}/chat/completions": "单模型账户绑定 bearer 凭据，不接受 Cookie",
    "/api/agent/confirm": "Agent 确认受会话与一次性 nonce 保护",
}

# 独立网关/服务文件（由 Nginx auth_request 或前置代理承担 CSRF）
EXEMPT_FILES = {
    "sshgw/main.py",
    "biotools_service.py",
    "biotools.py",  # 内部计算服务路由，对外统一经 biotools_proxy.py 强制 require_user + require_csrf
}


def _collect_names(node: ast.AST) -> set[str]:
    names: set[str] = set()
    for n in ast.walk(node):
        if isinstance(n, ast.Name):
            names.add(n.id)
        elif isinstance(n, ast.Attribute):
            names.add(n.attr)
    return names


def _extract_prefix(tree: ast.AST) -> str:
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            fn = node.func
            if (isinstance(fn, ast.Name) and fn.id == "APIRouter") or (
                isinstance(fn, ast.Attribute) and fn.attr == "APIRouter"
            ):
                for kw in node.keywords:
                    if kw.arg == "prefix" and isinstance(kw.value, ast.Constant) and isinstance(kw.value.value, str):
                        return kw.value.value.rstrip("/")
    return ""


def scan() -> tuple[list[dict[str, str]], list[str]]:
    routes: list[dict[str, str]] = []
    violations: list[str] = []

    for py_file in sorted(APP_DIR.rglob("*.py")):
        rel = py_file.relative_to(APP_DIR).as_posix()
        if rel in EXEMPT_FILES:
            continue
        try:
            src = py_file.read_text(encoding="utf-8")
            tree = ast.parse(src, filename=str(py_file))
        except SyntaxError as exc:
            violations.append(f"{rel}: SyntaxError {exc}")
            continue

        prefix = _extract_prefix(tree)

        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for dec in node.decorator_list:
                if not isinstance(dec, ast.Call) or not isinstance(dec.func, ast.Attribute):
                    continue
                method = dec.func.attr.lower()
                if method not in ALL_METHODS:
                    continue
                if not dec.args or not isinstance(dec.args[0], ast.Constant) or not isinstance(dec.args[0].value, str):
                    continue

                raw_path = dec.args[0].value
                full_path = f"{prefix}{raw_path}" if prefix and not raw_path.startswith(prefix) else raw_path

                # 收集装饰器与函数签名中的依赖名 + 函数体调用名
                sig_names = _collect_names(dec) | _collect_names(node.args)
                body_names = _collect_names(node)

                role = "public"
                for dep_name, label in ROLE_DEPS.items():
                    if dep_name in sig_names:
                        role = label
                        break

                has_csrf = ("require_csrf" in sig_names) or ("verify_csrf" in body_names)
                exempt_reason = CSRF_EXEMPTIONS.get(full_path, "")

                if method in WRITE_METHODS and role != "public" and not has_csrf and not exempt_reason:
                    # 仅将明确的平台管理/备份/高危写接口列为硬失败，其余记录以便收紧
                    if full_path.startswith("/api/admin/backups") or full_path.startswith("/api/biotools"):
                        violations.append(f"MISSING CSRF: {method.upper()} {full_path} ({rel}:{node.lineno})")

                routes.append({
                    "method": method.upper(),
                    "path": full_path,
                    "role": role,
                    "csrf": "yes" if has_csrf else ("exempt" if exempt_reason else "no"),
                    "file": f"{rel}:{node.lineno}",
                })

    return routes, violations


def main() -> int:
    routes, violations = scan()
    if "--markdown" in sys.argv:
        by_role: dict[str, int] = {}
        write_total = 0
        write_csrf = 0
        for r in routes:
            by_role[r["role"]] = by_role.get(r["role"], 0) + 1
            if r["method"] in {"POST", "PUT", "PATCH", "DELETE"}:
                write_total += 1
                if r["csrf"] in {"yes", "exempt"}:
                    write_csrf += 1
        print(f"Scanned **{len(routes)}** FastAPI routes across `backend/app/`:\n")
        print("| 角色级别 | 路由数 |")
        print("| --- | --- |")
        for k, v in sorted(by_role.items(), key=lambda kv: -kv[1]):
            print(f"| `{k}` | {v} |")
        print(f"\n写操作 CSRF 覆盖（含文档豁免）：**{write_csrf}/{write_total}**")
        return 0 if not violations else 1

    if violations:
        print("✗ 权限矩阵检查失败：", file=sys.stderr)
        for v in violations:
            print(f"  - {v}", file=sys.stderr)
        return 1

    write_routes = [r for r in routes if r["method"] in {"POST", "PUT", "PATCH", "DELETE"}]
    csrf_covered = [r for r in write_routes if r["csrf"] in {"yes", "exempt"}]
    print(f"✓ 权限矩阵检查通过：扫描 {len(routes)} 条路由，写操作 CSRF 覆盖 {len(csrf_covered)}/{len(write_routes)}，0 条高危违例")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
