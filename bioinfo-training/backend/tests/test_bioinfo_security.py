"""生信实训平台安全回归测试（v2026.12.0）：开放重定向、CSRF 与 Origin 校验。"""
from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.routers.auth import _safe_redirect_target
from app.security import require_csrf


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("/courses/BIO-RNASEQ-101", "/courses/BIO-RNASEQ-101"),
        ("//evil.com/phish", "/"),
        ("https://evil.com/phish", "/"),
        ("/\\evil.com", "/"),
        ("/\t/evil.com", "/"),
        ("/\r\nSet-Cookie: a=b", "/"),
        ("/\x00/evil.com", "/"),
        ("javascript:alert(1)", "/"),
        ("", "/"),
        (None, "/"),
    ],
)
def test_safe_redirect_target(raw: str | None, expected: str):
    assert _safe_redirect_target(raw) == expected


def test_require_csrf_checks_token_and_origin():
    sess = SimpleNamespace(csrf_token="tok-abc-123")

    # 正确 Token + 同源 Origin -> 通过
    req_ok = SimpleNamespace(
        headers={"X-CSRF-Token": "tok-abc-123", "origin": "http://192.0.2.10", "host": "192.0.2.10"}
    )
    require_csrf(req_ok, sess)

    # 缺失 Token -> 403
    req_missing = SimpleNamespace(headers={"host": "192.0.2.10"})
    with pytest.raises(HTTPException) as exc:
        require_csrf(req_missing, sess)
    assert exc.value.status_code == 403

    # 恶意 Origin -> 403
    req_evil_origin = SimpleNamespace(
        headers={"X-CSRF-Token": "tok-abc-123", "origin": "https://evil.example", "host": "192.0.2.10"}
    )
    with pytest.raises(HTTPException) as exc2:
        require_csrf(req_evil_origin, sess)
    assert exc2.value.status_code == 403
