"""V2026.12.0 安全、基座收口、Agent 适配与 OpenAPI 回归测试。"""
from __future__ import annotations

import json
import time
import warnings
from pathlib import Path

from fastapi.testclient import TestClient

from app.agentscope_adapter import translate
from app.config import settings
from app.main import app
from app.security import issue_session


def _auth_cookies(roles: list[str], sub: str = "tester01", csrf: str = "csrf-tok-12345") -> dict[str, str]:
    tok = issue_session({"id": sub, "name": sub, "email": f"{sub}@example.local", "roles": roles})
    return {
        "labspace_session": tok,
        settings.csrf_cookie: csrf,
    }


def test_podman_default_gateway_no_docker_bridge() -> None:
    """A1: 默认网关不再指向旧 Docker 网桥 172.28.0.1。"""
    assert "172.28.0.1" not in settings.labgo_base
    assert "172.28.0.1" not in settings.rag_base
    assert "172.28.0.1" not in settings.agent_gateway


def test_openapi_has_no_duplicate_operation_ids() -> None:
    """C1: OpenAPI schema 不再出现重复 operationId 告警。"""
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        schema = app.openapi()
    dup_warnings = [w for w in caught if "Duplicate Operation ID" in str(w.message)]
    assert not dup_warnings, f"Unexpected duplicate operationId warnings: {dup_warnings}"
    assert schema["info"]["version"] == "2026.12.0"


def test_backup_forget_requires_superadmin_and_csrf() -> None:
    """B1 + B3: DELETE /api/admin/backups/{snapshot} 要求 lab-superadmin 且强制 CSRF。"""
    client = TestClient(app)

    # 1. 普通 lab-admin 即使带 CSRF 也被 403 拒绝
    c_admin = _auth_cookies(["lab-admin"], sub="admin_only")
    resp = client.delete(
        "/api/admin/backups/abcdef12",
        cookies=c_admin,
        headers={"X-CSRF-Token": "csrf-tok-12345"},
    )
    assert resp.status_code == 403

    # 2. lab-superadmin 缺少 CSRF 头被 403 拒绝
    c_super = _auth_cookies(["lab-admin", "lab-superadmin"], sub="super01")
    resp_no_csrf = client.delete(
        "/api/admin/backups/abcdef12",
        cookies=c_super,
    )
    assert resp_no_csrf.status_code == 403

    # 3. lab-superadmin 带合法 CSRF 头但非法快照 ID 返回 400（证明通过了鉴权与 CSRF）
    resp_bad_id = client.delete(
        "/api/admin/backups/not-hex!",
        cookies=c_super,
        headers={"X-CSRF-Token": "csrf-tok-12345"},
    )
    assert resp_bad_id.status_code == 400


def test_admin_info_reads_podman_status_file(tmp_path: Path, monkeypatch) -> None:
    """A3: /api/admin/info 从只读状态文件读取 Podman 容器，缺失时不 500。"""
    client = TestClient(app)
    cookies = _auth_cookies(["lab-admin"], sub="admin01")

    missing = tmp_path / "missing.json"
    monkeypatch.setenv("LABSPACE_PODMAN_STATUS_PATH", str(missing))
    r1 = client.get("/api/admin/info", cookies=cookies)
    assert r1.status_code == 200
    body1 = r1.json()
    assert body1["containers"] == []
    assert body1["containersMeta"]["available"] is False
    assert body1["containersMeta"]["runtime"] == "podman"

    status_file = tmp_path / "podman-status.json"
    status_file.write_text(
        json.dumps(
            {
                "runtime": "podman",
                "generated_at": "2026-12-05T16:00:00Z",
                "generated_ts": time.time(),
                "containers": [
                    {"name": "lab-backend", "status": "Up 2 hours", "image": "lab/labspace-backend:latest"},
                    {"name": "lab-agentscope", "status": "Up 2 hours", "image": "lab/agentscope:2.0.12"},
                ],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("LABSPACE_PODMAN_STATUS_PATH", str(status_file))
    r2 = client.get("/api/admin/info", cookies=cookies)
    assert r2.status_code == 200
    body2 = r2.json()
    assert len(body2["containers"]) == 2
    assert body2["containersMeta"]["available"] is True
    assert body2["containersMeta"]["stale"] is False


def test_agentscope_adapter_translates_thinking_blocks() -> None:
    """Phase C: AgentScope 2.0.12 思考链增量翻译为 think SSE 帧。"""
    usage: dict[str, int] = {}
    frame = translate({"type": "THINKING_BLOCK_DELTA", "delta": "分析实验数据…"}, usage)
    assert frame is not None
    assert frame.startswith("event: think\n")
    assert "分析实验数据…" in frame


def test_me_returns_granular_permissions(monkeypatch) -> None:
    from app import account_security
    monkeypatch.setattr(account_security, "must_change_password", lambda _name: False)
    """B3: /api/me 返回按角色细分的 permissions 权限列表。"""
    client = TestClient(app)
    r_student = client.get("/api/me", cookies=_auth_cookies(["lab-student"], sub="stu01"))
    assert r_student.status_code == 200
    perms_stu = set(r_student.json().get("permissions") or [])
    assert "agent:use" in perms_stu
    assert "admin:backups:delete" not in perms_stu

    r_super = client.get("/api/me", cookies=_auth_cookies(["lab-admin", "lab-superadmin"], sub="sup01"))
    assert r_super.status_code == 200
    perms_sup = set(r_super.json().get("permissions") or [])
    assert "admin:backups:delete" in perms_sup
    assert "admin:ops" in perms_sup
