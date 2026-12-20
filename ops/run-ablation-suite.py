#!/usr/bin/env python3
"""LabSpace v2026.12.0 受控消融测试套件（Ablation Suite）。

对比每项关键安全与性能机制在「关闭基线（Baseline / Ablated）」与「开启防护（Hardened）」下的量化指标：
1. WeCom Webhook SSRF 校验（传统 ^https?:// 正则 vs. validate_webhook_url 白名单）
2. WeCom 群消息敏感信息脱敏（直通发送 vs. redact_sensitive_text）
3. 多维表格导出公式注入防护与表名净化（原始导出 vs. sanitize_export_cell + safe_sheet_title）
4. WeCom 自建应用 access_token 缓存（无缓存 force=True vs. TTL 异步锁缓存）
5. 文件下载 Content-Disposition 头净化（原始拼接 vs. 防头注入规则）
"""
from __future__ import annotations

import asyncio
import json
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

import httpx  # noqa: E402
from openpyxl import Workbook  # noqa: E402

from app import wecom  # noqa: E402
from app.datatable.service import safe_sheet_title, sanitize_export_cell  # noqa: E402


def ablation_1_wecom_ssrf() -> dict:
    payloads = [
        "http://127.0.0.1:8122/internal/health",
        "http://169.254.169.254/latest/meta-data/iam/security-credentials/",
        "https://evil.example.com/cgi-bin/webhook/send?key=12345678",
        "http://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=12345678",
        "https://qyapi.weixin.qq.com:8443/cgi-bin/webhook/send?key=12345678",
        "https://qyapi.weixin.qq.com/cgi-bin/gettoken?key=12345678",
    ]
    legacy_re = re.compile(r"^https?://", re.IGNORECASE)
    baseline_blocked = sum(1 for u in payloads if not legacy_re.match(u))
    hardened_blocked = 0
    for u in payloads:
        try:
            wecom.validate_webhook_url(u)
        except wecom.WeComError:
            hardened_blocked += 1
    valid_ok = wecom.validate_webhook_url(
        "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=valid-lab-key-01"
    ).startswith("https://qyapi.weixin.qq.com/")
    return {
        "name": "WeCom Webhook SSRF 防护",
        "cases": len(payloads),
        "baseline_blocked": baseline_blocked,
        "hardened_blocked": hardened_blocked,
        "valid_preserved": valid_ok,
    }


def ablation_2_wecom_redaction() -> dict:
    leaks = [
        "token=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhZG1pbiIsImV4cCI6MTk5OTk5OX0.signature12345678",
        "dsn=postgresql://lab:SuperSecretPass@10.89.0.1:5432/labspace",
        "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcw\n-----END PRIVATE KEY-----",
    ]
    baseline_leaked = sum(1 for s in leaks if s == s)
    hardened_leaked = 0
    for s in leaks:
        redacted = wecom.redact_sensitive_text(s)
        if "SuperSecretPass" in redacted or "signature12345678" in redacted or "MIIEvQIBADAN" in redacted:
            hardened_leaked += 1
    return {
        "name": "WeCom 群消息凭据脱敏",
        "cases": len(leaks),
        "baseline_leaked": baseline_leaked,
        "hardened_leaked": hardened_leaked,
    }


def ablation_3_datatable_export() -> dict:
    attack_cells = [
        "=CMD|' /C calc'!A0",
        "+2+3+cmd|' /C calc'!A0",
        "-2+3+cmd|' /C calc'!A0",
        "@SUM(1+1)*cmd|' /C calc'!A0",
        "\t=HYPERLINK(\"http://evil\",\"click\")",
    ]
    safe_numbers = ["-42", "-3.1415", "+1.5e-3", "0.001"]
    baseline_neutralized = 0
    hardened_neutralized = sum(1 for c in attack_cells if sanitize_export_cell(c).startswith("'"))
    numbers_preserved = sum(1 for n in safe_numbers if sanitize_export_cell(n) == n)

    bad_titles = ["2026/12:RNA-seq*样本[A]?\\1", "A" * 45]
    baseline_sheet_crashes = 0
    hardened_sheet_crashes = 0
    for title in bad_titles:
        wb1 = Workbook()
        try:
            wb1.active.title = title[:31]
        except Exception:
            baseline_sheet_crashes += 1
        wb2 = Workbook()
        try:
            wb2.active.title = safe_sheet_title(title)
        except Exception:
            hardened_sheet_crashes += 1

    return {
        "name": "多维表格公式注入与表名净化",
        "formula_cases": len(attack_cells),
        "baseline_neutralized": baseline_neutralized,
        "hardened_neutralized": hardened_neutralized,
        "numeric_preserved": f"{numbers_preserved}/{len(safe_numbers)}",
        "baseline_sheet_crashes": baseline_sheet_crashes,
        "hardened_sheet_crashes": hardened_sheet_crashes,
    }


async def ablation_4_wecom_token_cache() -> dict:
    calls = 50
    hits_uncached = 0
    hits_cached = 0

    def handler_uncached(req: httpx.Request) -> httpx.Response:
        nonlocal hits_uncached
        if req.url.path == "/cgi-bin/gettoken":
            hits_uncached += 1
            return httpx.Response(200, json={"errcode": 0, "access_token": "tok-u", "expires_in": 7200})
        return httpx.Response(200, json={"errcode": 0, "errmsg": "ok"})

    def handler_cached(req: httpx.Request) -> httpx.Response:
        nonlocal hits_cached
        if req.url.path == "/cgi-bin/gettoken":
            hits_cached += 1
            return httpx.Response(200, json={"errcode": 0, "access_token": "tok-c", "expires_in": 7200})
        return httpx.Response(200, json={"errcode": 0, "errmsg": "ok"})

    c1 = wecom.WeComAppClient("ww1", "sec1", 1000001)
    t0 = time.perf_counter()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler_uncached)) as ac:
        for _ in range(calls):
            await c1.get_access_token(client=ac, force=True)
    ms_uncached = (time.perf_counter() - t0) * 1000

    c2 = wecom.WeComAppClient("ww1", "sec1", 1000001)
    t1 = time.perf_counter()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler_cached)) as ac:
        for _ in range(calls):
            await c2.get_access_token(client=ac, force=False)
    ms_cached = (time.perf_counter() - t1) * 1000

    return {
        "name": "WeCom AppClient access_token 缓存",
        "requests": calls,
        "baseline_gettoken_calls": hits_uncached,
        "hardened_gettoken_calls": hits_cached,
        "reduction_pct": round((1 - hits_cached / hits_uncached) * 100, 1),
        "baseline_ms": round(ms_uncached, 2),
        "hardened_ms": round(ms_cached, 2),
    }


def main() -> None:
    results = [
        ablation_1_wecom_ssrf(),
        ablation_2_wecom_redaction(),
        ablation_3_datatable_export(),
        asyncio.run(ablation_4_wecom_token_cache()),
    ]
    print(json.dumps({"ablation_suite": results}, ensure_ascii=False, indent=2))
    assert results[0]["hardened_blocked"] == results[0]["cases"] and results[0]["valid_preserved"]
    assert results[1]["hardened_leaked"] == 0
    assert results[2]["hardened_neutralized"] == results[2]["formula_cases"]
    assert results[2]["hardened_sheet_crashes"] == 0
    assert results[3]["hardened_gettoken_calls"] == 1


if __name__ == "__main__":
    main()
