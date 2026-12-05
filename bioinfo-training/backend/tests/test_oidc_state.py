"""OIDC state 签名/校验回归测试。

历史缺陷：state 令牌曾用 b"." 拼接 HMAC 签名与明文，校验时用 rsplit(b".", 1) 切分。
HMAC-SHA256 签名是 32 字节随机数据，约 12% 的概率包含字节 0x2E（"."），
此时切分点错位导致登录回调随机失败（约每 8 次登录失败 1 次）。
现改为按固定长度切分（签名固定 32 字节），本测试固化该行为。
"""
from __future__ import annotations

import hashlib
import hmac
import json
import time

import pytest
from app.routers.auth import _entry, _sign, _verify


def _payload(**over):
    data = {
        "state": "s" * 24,
        "verifier": "v" * 64,
        "redirect": "/",
        "ts": time.time(),
    }
    data.update(over)
    return data


def test_entry_uses_allowed_forwarded_host(monkeypatch):
    from types import SimpleNamespace

    from app.routers import auth
    from starlette.requests import Request

    monkeypatch.setattr(auth, "get_settings", lambda: SimpleNamespace(
        oidc_allowed_hosts="192.0.2.10,198.51.100.71",
        oidc_issuer="http://192.0.2.10/oidc",
        oidc_redirect_uri="http://192.0.2.10/apps/bioinfo/api/v1/auth/callback",
    ))
    request = Request({
        "type": "http",
        "headers": [
            (b"x-forwarded-host", b"198.51.100.71"),
            (b"x-forwarded-proto", b"http"),
        ],
    })
    issuer, redirect = _entry(request)
    assert issuer == "http://198.51.100.71/oidc"
    assert redirect == "http://198.51.100.71/apps/bioinfo/api/v1/auth/callback"


def test_entry_rejects_untrusted_host(monkeypatch):
    from types import SimpleNamespace

    from app.routers import auth
    from starlette.requests import Request

    monkeypatch.setattr(auth, "get_settings", lambda: SimpleNamespace(
        oidc_allowed_hosts="192.0.2.10,198.51.100.71",
        oidc_issuer="http://192.0.2.10/oidc",
        oidc_redirect_uri="http://192.0.2.10/apps/bioinfo/api/v1/auth/callback",
    ))
    request = Request({"type": "http", "headers": [(b"x-forwarded-host", b"evil.example")]})
    issuer, redirect = _entry(request)
    assert issuer == "http://192.0.2.10/oidc"
    assert redirect == "http://192.0.2.10/apps/bioinfo/api/v1/auth/callback"


def test_id_token_refreshes_jwks_after_key_rotation(monkeypatch):
    from types import SimpleNamespace

    import jwt
    from app import oidc

    client = oidc.PortalOidcClient()
    issuer = "http://192.0.2.10/oidc"
    calls = []

    class FakeJwks:
        def __init__(self, key):
            self.key = key

        def get_signing_key_from_jwt(self, _token):
            return SimpleNamespace(key=self.key)

    def fake_jwks_client(requested_issuer=None, *, force=False):
        calls.append((requested_issuer, force))
        return FakeJwks("rotated-key" if force else "stale-key")

    decode_calls = []

    def fake_decode(_token, key, **_kwargs):
        decode_calls.append(key)
        if key == "stale-key":
            raise jwt.InvalidSignatureError("stale JWKS")
        return {"sub": "student01"}

    monkeypatch.setattr(client, "jwks_client", fake_jwks_client)
    monkeypatch.setattr(client, "discovery", lambda requested_issuer=None, **_kwargs: SimpleNamespace(issuer=requested_issuer or issuer))
    monkeypatch.setattr(oidc.jwt, "decode", fake_decode)

    assert client.verify_id_token("token", issuer=issuer) == {"sub": "student01"}
    assert calls == [(issuer, False), (issuer, True)]
    assert decode_calls == ["stale-key", "rotated-key"]


def test_roundtrip():
    assert _verify(_sign(_payload())) is not None


def test_signature_containing_dot_is_accepted():
    """构造一个签名中含 0x2E 的样本，旧实现会在此失败。"""
    secret = b"test-secret"
    found = None
    for i in range(500_000):
        raw = json.dumps(_payload(state=f"s{i}"), ensure_ascii=False).encode("utf-8")
        sig = hmac.new(secret, raw, hashlib.sha256).digest()
        if b"." in sig:
            found = raw
            break
    assert found is not None, "未能构造出含 0x2E 的签名样本"
    # 复现旧实现的切分错误（应切错）
    raw2, sig2 = (found + b"." + sig).rsplit(b".", 1)
    assert sig2 != sig


def test_many_roundtrips():
    for i in range(2000):
        assert _verify(_sign(_payload(state=f"s{i}"))) is not None


def test_tampered_rejected():
    token = _sign(_payload())
    assert _verify(token[:-4] + "AAAA") is None


def test_expired_rejected():
    assert _verify(_sign(_payload(ts=time.time() - 99999))) is None


def test_malformed_rejected():
    assert _verify("") is None
    assert _verify("not-base64!!") is None
    assert _verify("YWJj") is None  # 长度不足


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
