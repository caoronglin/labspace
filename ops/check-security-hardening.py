#!/usr/bin/env python3
"""静态守卫：校验 LabSpace 全栈安全加固约束（防解压炸弹、限流、防 IDOR、安全响应头、脱敏、零硬编码密钥）。"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    violations: list[str] = []
    checked = 0

    # 1. Python 后端严禁无上限 gzip.decompress()
    for py_file in sorted((ROOT / "backend/app").glob("*.py")):
        checked += 1
        text = py_file.read_text(encoding="utf-8")
        if re.search(r"\bgzip\.decompress\s*\(", text):
            violations.append(f"[GzipBomb] {py_file.relative_to(ROOT)}: 发现无上限 gzip.decompress()，必须改用有界 GzipFile.read(limit+1)")

    # 2. Go FASTQ 解压必须有 64MB 显式超限报错（不能静默截断）
    ngs_go = ROOT / "go-core/internal/biotools/cloning_ngs.go"
    checked += 1
    ngs_txt = ngs_go.read_text(encoding="utf-8")
    if "maxFastqDecompressedBytes" not in ngs_txt or "防解压炸弹保护" not in ngs_txt:
        violations.append("[GzipBomb] go-core/internal/biotools/cloning_ngs.go: 缺少 64MB 解压炸弹显式拦截")

    # 3. Go httpapi 安全响应头 + BioTools 逐用户限流 + 防 IDOR 隔离
    httpapi_go = ROOT / "go-core/internal/httpapi/httpapi.go"
    checked += 1
    httpapi_txt = httpapi_go.read_text(encoding="utf-8")
    for hdr in ("X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Cache-Control"):
        if f'"{hdr}"' not in httpapi_txt:
            violations.append(f"[SecHeaders] go-core/internal/httpapi/httpapi.go: jsonResponse 缺少安全响应头 {hdr}")

    bio_go = ROOT / "go-core/internal/httpapi/biotools.go"
    checked += 1
    bio_txt = bio_go.read_text(encoding="utf-8")
    for req_token, msg in [
        ("BioLimiter.Allow", "缺少逐用户令牌桶限流检查"),
        ("Retry-After", "429 响应缺少 Retry-After 头"),
        ("jobqueue.ErrForbidden", "性能队列缺少防 IDOR 403 越权拦截"),
    ]:
        if req_token not in bio_txt:
            violations.append(f"[BioSecurity] go-core/internal/httpapi/biotools.go: {msg}")

    # 4. FastAPI 代理层不得在 429/413 时静默回退绕过限流或体积保护，且写操作必须带 require_csrf
    proxy_py = ROOT / "backend/app/biotools_proxy.py"
    checked += 1
    proxy_txt = proxy_py.read_text(encoding="utf-8")
    for req_token, msg in [
        ("(400, 413, 429)", "缺少 413/429 严格透传防绕过"),
        ("X-Lab-Actor-ID", "缺少门户用户身份透传（用于防 IDOR 与逐用户限流）"),
        ("biotools_jobs_submit", "缺少性能队列提交代理路由"),
        ("require_csrf", "缺少 CSRF 双提交守卫"),
    ]:
        if req_token not in proxy_txt:
            violations.append(f"[ProxySecurity] backend/app/biotools_proxy.py: {msg}")

    # 5. Magpie 隐私脱敏网关必须开启 fail-closed 与密钥/个人数据脱敏
    magpie_cfg = ROOT / "deploy/magpie/settings.json"
    if magpie_cfg.exists():
        checked += 1
        cfg = json.loads(magpie_cfg.read_text(encoding="utf-8"))
        for key in ("redact", "redactFailClosed", "redactSecrets", "redactPersonalData"):
            if cfg.get(key) is not True:
                violations.append(f"[Privacy] deploy/magpie/settings.json: {key} 必须为 true")

    # 6. 子仓库与配置目录零真实密钥泄漏扫描
    secret_patterns = [
        (r"sk-[A-Za-z0-9]{24,}", "疑似 OpenAI/LLM 真实 API Key"),
        (r"ghp_[A-Za-z0-9]{30,}", "疑似 GitHub Personal Access Token"),
        (r"AKIA[0-9A-Z]{16}", "疑似 AWS Access Key"),
    ]
    subrepos_dir = ROOT / "subrepos"
    if subrepos_dir.exists():
        for f in sorted(subrepos_dir.rglob("*")):
            if f.is_file() and f.suffix in {".go", ".ts", ".tsx", ".js", ".mjs", ".json", ".yml", ".yaml", ".md", ".conf", ".sh"}:
                checked += 1
                content = f.read_text(encoding="utf-8", errors="ignore")
                for pat, desc in secret_patterns:
                    if re.search(pat, content):
                        violations.append(f"[SecretScan] {f.relative_to(ROOT)}: {desc}")

    if violations:
        print("✗ 安全加固静态守卫发现违例：", file=sys.stderr)
        for v in violations:
            print("  -", v, file=sys.stderr)
        return 1

    print(f"✓ 安全加固静态守卫通过：检查 {checked} 个安全控制点与文件，0 条违例")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
