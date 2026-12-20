"""极端安全测试套件（v2026.12.0）：覆盖账号越权、邮箱路径穿越、JWT 伪造、
CSRF Bearer 混用绕过、强制改密闸门与开放重定向向量。
"""
from __future__ import annotations

import base64
import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app import accounts, account_security, security
from app.config import settings
from app.main import app
from app.routers.auth import _safe_back


def _ensure_secret(monkeypatch: pytest.MonkeyPatch) -> str:
    return settings.session_secret


def _make_user(name: str, roles: list[str]) -> dict:
    return {
        "id": f"lab/{name}",
        "sub": f"lab/{name}",
        "name": name,
        "email": f"{name}@local",
        "roles": roles,
    }


# ---------------------------------------------------------------------------
# 1. 账号权限边界与纵深提权防护（accounts.py）
# ---------------------------------------------------------------------------

def test_regular_admin_cannot_grant_or_touch_superadmin():
    reg_admin = _make_user("admin01", ["lab-admin"])
    super_admin = _make_user("root01", ["lab-admin", "lab-superadmin"])

    # 普通管理员尝试授予 lab-superadmin → 403
    with pytest.raises(HTTPException) as exc:
        accounts._enforce_superadmin_boundary(reg_admin, [], ["lab-student", "lab-superadmin"])
    assert exc.value.status_code == 403

    # 普通管理员尝试操作现有超级管理员账号 → 403
    with pytest.raises(HTTPException) as exc:
        accounts._enforce_superadmin_boundary(reg_admin, ["lab-admin", "lab-superadmin"])
    assert exc.value.status_code == 403

    # 超级管理员允许授予和操作
    accounts._enforce_superadmin_boundary(
        super_admin,
        ["lab-admin", "lab-superadmin"],
        ["lab-admin", "lab-superadmin"],
    )


@pytest.mark.parametrize(
    "bad_email",
    [
        "../../etc/passwd@local",
        "foo/bar@local",
        "foo\\bar@local",
        "a..b@local",
        "user\x00@local",
        "not-an-email",
        "@local",
        "user@",
    ],
)
def test_email_validation_blocks_path_traversal_and_malformed(bad_email: str):
    with pytest.raises(HTTPException) as exc:
        accounts._validate_email(bad_email)
    assert exc.value.status_code == 400


def test_email_validation_accepts_clean_addresses():
    assert accounts._validate_email("Alice.Lab_01@local") == "alice.lab_01@local"
    assert accounts._validate_email("student-2026@uni.edu.cn") == "student-2026@uni.edu.cn"


@pytest.mark.anyio
async def test_create_account_defaults_email_and_rolls_back_must_change(monkeypatch: pytest.MonkeyPatch):
    """provision_user 失败时必须清理已写入的 must_change_password 标记，且空邮箱自动补全。"""
    cleared: list[str] = []
    marked: list[str] = []
    inserted_params: list[tuple] = []

    monkeypatch.setattr(accounts, "_query", lambda sql, params=(): [])
    monkeypatch.setattr(accounts, "_validate_groups", lambda groups: list(groups))
    monkeypatch.setattr(accounts, "_hash_password", lambda pw, allow_weak=False: "$2b$12$fakehash")

    def _fake_execute(sql, params=()):
        inserted_params.append(tuple(params))
        return 1

    monkeypatch.setattr(accounts, "_execute", _fake_execute)
    monkeypatch.setattr(account_security, "mark_must_change", lambda name: marked.append(name))
    monkeypatch.setattr(account_security, "clear_must_change", lambda name: cleared.append(name))
    monkeypatch.setattr(
        accounts,
        "provision_user",
        AsyncMock(return_value=(False, "disk full")),
    )

    body = accounts.AccountCreate(
        name="newstudent01",
        displayName="新同学",
        email="",  # 空邮箱应自动补全为 newstudent01@local
        password="StrongPassword!2026",
        groups=["lab-student"],
    )
    req = SimpleNamespace(client=SimpleNamespace(host="127.0.0.1"), headers={})
    admin = _make_user("admin01", ["lab-admin"])

    with pytest.raises(HTTPException) as exc:
        await accounts.create_account(body, admin=admin)
    assert exc.value.status_code == 502
    assert marked == ["newstudent01"]
    assert cleared == ["newstudent01"]
    # 验证写入 INSERT 的邮箱参数已自动补全为 newstudent01@local
    assert any("newstudent01@local" in p for p in inserted_params)


# ---------------------------------------------------------------------------
# 2. JWT 伪造与算法降级攻击
# ---------------------------------------------------------------------------

def test_jwt_extreme_forgery_vectors(monkeypatch: pytest.MonkeyPatch):
    secret = _ensure_secret(monkeypatch)
    now = int(time.time())

    # (a) alg: none 攻击
    h_none = base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    p_adm = base64.urlsafe_b64encode(
        json.dumps({"sub": "lab/root", "roles": ["lab-superadmin"], "exp": now + 3600}).encode()
    ).rstrip(b"=").decode()
    assert security.read_session(f"{h_none}.{p_adm}.") is None

    # (b) 错误密钥签名
    wrong_tok = jwt.encode(
        {"sub": "lab/root", "roles": ["lab-superadmin"], "exp": now + 3600},
        "wrong-secret-key-0123456789abcdef",
        algorithm="HS256",
    )
    assert security.read_session(wrong_tok) is None

    # (c) 已过期令牌
    expired_tok = jwt.encode(
        {"sub": "lab/u1", "roles": ["lab-student"], "exp": now - 10},
        secret,
        algorithm="HS256",
    )
    assert security.read_session(expired_tok) is None

    # (d) 缺少 exp 声明的永不过期令牌 → 必须拒绝（与 Go 侧保持一致）
    no_exp_tok = jwt.encode(
        {"sub": "lab/u1", "roles": ["lab-student"], "iat": now},
        secret,
        algorithm="HS256",
    )
    assert security.read_session(no_exp_tok) is None

    # (e) 篡改 payload 中的 roles 后签名失效
    good_tok = security.issue_session(_make_user("stu1", ["lab-student"]))
    parts = good_tok.split(".")
    tampered_payload = base64.urlsafe_b64encode(
        json.dumps({"sub": "lab/stu1", "roles": ["lab-superadmin"], "exp": now + 3600}).encode()
    ).rstrip(b"=").decode()
    assert security.read_session(f"{parts[0]}.{tampered_payload}.{parts[2]}") is None


# ---------------------------------------------------------------------------
# 3. CSRF 绕过向量（含 Bearer dummy + Cookie 混用攻击）
# ---------------------------------------------------------------------------

def test_csrf_blocks_bearer_dummy_with_cookie(monkeypatch: pytest.MonkeyPatch):
    _ensure_secret(monkeypatch)
    monkeypatch.setattr(security.db, "revoked_before", lambda sub: None)

    admin_tok = security.issue_session(_make_user("boss", ["lab-admin", "lab-superadmin"]))
    client = TestClient(app)

    # 攻击：携带有效 Cookie，但不带 X-CSRF-Token，试图用伪造的 Authorization: Bearer dummy 绕过 CSRF
    resp = client.delete(
        "/api/admin/backups/abcdef12",
        cookies={settings.cookie_name: admin_tok, settings.csrf_cookie: "real-csrf"},
        headers={"Authorization": "Bearer dummy-forged-token"},
    )
    # 必须被拦在 401（伪造 Bearer 不得回退 Cookie）或 403（CSRF 拒绝）
    assert resp.status_code in (401, 403)

    # 攻击：缺失 X-CSRF-Token
    resp2 = client.delete(
        "/api/admin/backups/abcdef12",
        cookies={settings.cookie_name: admin_tok, settings.csrf_cookie: "real-csrf"},
    )
    assert resp2.status_code == 403

    # 攻击：恶意 Origin 头
    resp3 = client.delete(
        "/api/admin/backups/abcdef12",
        cookies={settings.cookie_name: admin_tok, settings.csrf_cookie: "real-csrf"},
        headers={"X-CSRF-Token": "real-csrf", "Origin": "https://evil.example.com"},
    )
    assert resp3.status_code == 403


# ---------------------------------------------------------------------------
# 4. 强制改密闸门（pwd_reset=True 会话不得访问业务接口）
# ---------------------------------------------------------------------------

def test_pwd_reset_session_blocked_on_protected_endpoints(monkeypatch: pytest.MonkeyPatch):
    _ensure_secret(monkeypatch)
    monkeypatch.setattr(security.db, "revoked_before", lambda sub: None)
    monkeypatch.setattr(account_security, "must_change_password", lambda name: True)

    reset_tok = security.issue_session(_make_user("fresh01", ["lab-admin"]), pwd_reset=True)
    client = TestClient(app)

    # 访问管理接口必须返回 428 Precondition Required
    r = client.get("/api/admin/info", cookies={settings.cookie_name: reset_tok})
    assert r.status_code == 428

    # 访问 /api/me 豁免（前端需要读取 mustChangePassword 状态）
    r_me = client.get("/api/me", cookies={settings.cookie_name: reset_tok})
    assert r_me.status_code == 200
    assert r_me.json()["mustChangePassword"] is True


# ---------------------------------------------------------------------------
# 5. 开放重定向与控制字符注入（_safe_back）
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "evil_url",
    [
        "//evil.com",
        "///evil.com",
        "https://evil.com/phish",
        "http://evil.com@192.0.2.10/ok",  # userinfo 欺骗仍会被规整或拒绝，测试其不跳外域
        "/\\evil.com",
        "/\t/evil.com",
        "/\n/evil.com",
        "/\r\nSet-Cookie: a=b",
        "/\x00/evil.com",
        "javascript:alert(1)",
        "http://192.0.2.10:99999/boom",
    ],
)
def test_safe_back_blocks_open_redirect_and_control_chars(evil_url: str):
    fake_req = MagicMock()
    fake_req.headers = {"host": "192.0.2.10:8088"}
    fake_req.url = SimpleNamespace(hostname="192.0.2.10")

    res = _safe_back(evil_url, fake_req)
    if evil_url == "http://evil.com@192.0.2.10/ok":
        # 若允许同主机，必须已剥离 userinfo，不得包含 evil.com
        assert "evil.com" not in res
    else:
        assert res == ""
