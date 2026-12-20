"""yetone/magpie 模型转发、隐私过滤与全站 Agent 能力集成测试。"""
from __future__ import annotations

import os
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("LABSPACE_SESSION_SECRET", "test-secret-magpie-unit-2026-32bytes!")

from app import agent, magpie_gateway  # noqa: E402
from app.security import require_admin, require_csrf, require_user  # noqa: E402


def _make_client(monkeypatch: pytest.MonkeyPatch) -> tuple[TestClient, dict[str, Any]]:
    store: dict[str, Any] = {"cfg": agent._default_config()}
    monkeypatch.setattr(agent, "get_config", lambda: dict(store["cfg"]))
    monkeypatch.setattr(agent, "save_config", lambda c: store.__setitem__("cfg", dict(c)) or c)
    monkeypatch.setattr(agent.db, "query", lambda *a, **kw: [])

    async def _noop_sync(*a: Any, **kw: Any) -> dict[str, Any]:
        return {"applied": True, "version": "test"}

    monkeypatch.setattr(agent, "_sync_runtime", _noop_sync)

    app = FastAPI()
    app.include_router(agent.router)
    mock_admin = {"sub": "u-admin", "username": "admin", "roles": ["lab-admin"]}
    app.dependency_overrides[require_user] = lambda: mock_admin
    app.dependency_overrides[require_admin] = lambda: mock_admin
    app.dependency_overrides[require_csrf] = lambda: None
    return TestClient(app), store


def test_default_magpie_config_enables_privacy_masking():
    cfg = magpie_gateway.default_magpie_config()
    assert cfg["enabled"] is True
    assert cfg["gateway_url"].endswith("/v1")
    assert cfg["privacy_masking"]["enabled"] is True
    assert cfg["privacy_masking"]["fail_closed"] is True
    assert cfg["privacy_masking"]["mask_secrets"] is True
    assert cfg["privacy_masking"]["mask_pii"] is True
    assert cfg["privacy_masking"]["inject_agent_hint"] is True
    assert cfg["telemetry_opt_out"] is True


def test_privacy_masker_deterministic_roundtrip_and_never_mask():
    sample = (
        "OpenAI: sk-proj-98a7bc65de43fg21hi09jk87lm65no43\n"
        "Again: sk-proj-98a7bc65de43fg21hi09jk87lm65no43\n"
        "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0\n"
        "DSN: postgresql://labspace:LabSecret2026@192.168.10.25:5432/labspace\n"
        "Loopback: 127.0.0.1 vs LAN: 10.89.0.15\n"
        "Email: researcher@d509lab.cn, Demo: demo@example.com\n"
        "Phone: 13812345678, ID: 11010519950615432X\n"
        "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtokenpayload123456\n-----END RSA PRIVATE KEY-----\n"
    )
    masker = magpie_gateway.PrivacyMasker()
    masked, records = masker.mask(sample)

    assert "sk-proj-98a7bc65de43fg21hi09jk87lm65no43" not in masked
    assert "eyJhbGciOiJIUzI1Ni" not in masked
    assert "LabSecret2026" not in masked
    assert "10.89.0.15" not in masked
    assert "researcher@d509lab.cn" not in masked
    assert "13812345678" not in masked
    assert "11010519950615432X" not in masked
    assert "MIIEowIBAAKCAQEAtokenpayload123456" not in masked

    # example.com 在 never_mask 中，127.0.0.1 属于安全回环，均应保持原文
    assert "demo@example.com" in masked
    assert "127.0.0.1" in masked

    # 同一个 API Key 两次出现应映射为同一个确定性占位符
    api_records = [r for r in records if r["kind"] == "API_KEY"]
    assert len(api_records) == 1
    assert masked.count(api_records[0]["placeholder"]) == 2
    assert masker.unmask(masked) == sample


def test_privacy_masker_custom_regex_and_validation():
    cfg = magpie_gateway.normalize_magpie_config(
        {
            "privacy_masking": {
                "enabled": True,
                "mask_custom_patterns": [
                    {"name": "实验样品号", "pattern": r"D509-SAMPLE-\d{4}", "placeholder_prefix": "SAMPLE"}
                ],
            }
        }
    )
    masker = magpie_gateway.PrivacyMasker(cfg["privacy_masking"])
    text = "样品 D509-SAMPLE-2026 的测序结果已出"
    masked, records = masker.mask(text)
    assert "D509-SAMPLE-2026" not in masked
    assert any(r["kind"] == "SAMPLE" for r in records)
    assert masker.unmask(masked) == text

    with pytest.raises(HTTPException) as exc_info:
        magpie_gateway.normalize_magpie_config(
            {"privacy_masking": {"mask_custom_patterns": [{"name": "bad", "pattern": "[unclosed"}]}}
        )
    assert exc_info.value.status_code == 400


def test_privacy_masker_fail_closed_raises_and_maps_to_503(monkeypatch: pytest.MonkeyPatch):
    client, _ = _make_client(monkeypatch)

    def _boom(self: Any, text: str):
        raise magpie_gateway.PrivacyMaskingError("引擎模拟故障")

    monkeypatch.setattr(magpie_gateway.PrivacyMasker, "mask", _boom)
    resp = client.post("/api/agent/admin/magpie/test-mask", json={"text": "secret=abcdef123"})
    assert resp.status_code == 503
    assert "引擎模拟故障" in resp.json()["detail"]


def test_sanitize_and_export_settings_json():
    existing = magpie_gateway.normalize_magpie_config(
        {
            "enabled": True,
            "gateway_url": "http://magpie:3425/v1",
            "gateway_key": "sk-magpie-key-supersecret1234567890",
            "routing_group": "group/lab-default",
        }
    )
    sanitized = magpie_gateway.sanitize_magpie_config(existing)
    assert "gateway_key" not in sanitized
    assert sanitized["gateway_key_set"] is True

    kept = magpie_gateway.normalize_magpie_config({"gateway_key": ""}, existing=existing)
    assert kept["gateway_key"] == "sk-magpie-key-supersecret1234567890"
    cleared = magpie_gateway.normalize_magpie_config({"clear_gateway_key": True}, existing=existing)
    assert cleared["gateway_key"] == ""

    exported = magpie_gateway.export_magpie_settings_json(existing)
    assert exported["redact"] is True
    assert exported["redactFailClosed"] is True
    assert exported["noStats"] is True
    assert exported["noUsageStats"] is True
    assert exported["noAutoUpdate"] is True


def test_agent_platform_model_and_system_prompt_use_magpie(monkeypatch: pytest.MonkeyPatch):
    fake_cfg = agent._default_config()
    fake_cfg["magpie"] = magpie_gateway.normalize_magpie_config(
        {
            "enabled": True,
            "gateway_url": "http://magpie:3425/v1",
            "gateway_key": "sk-magpie-key-test1234567890",
            "routing_group": "group/lab-coding",
            "privacy_masking": {"enabled": True, "inject_agent_hint": True},
        }
    )
    monkeypatch.setattr(agent, "get_config", lambda: fake_cfg)
    monkeypatch.setattr(agent.db, "query", lambda *a, **kw: [])

    pm = agent._platform_model()
    assert pm["base_url"] == "http://magpie:3425/v1"
    assert pm["api_key"] == "sk-magpie-key-test1234567890"
    assert pm["model"] == "group/lab-coding"
    assert pm["via_magpie"] is True
    assert pm["privacy_masking"] is True

    sp = agent._system_prompt("u1", fake_cfg)
    assert "Magpie 隐私过滤代理说明" in sp
    assert "{{API_KEY_xxxxxxxx}}" in sp


def test_site_context_and_admin_magpie_api_contract(monkeypatch: pytest.MonkeyPatch):
    client, store = _make_client(monkeypatch)

    # 1. GET /api/agent/site-context
    r_ctx = client.get("/api/agent/site-context")
    assert r_ctx.status_code == 200
    body = r_ctx.json()
    assert body["copilot_shortcut"] == "Mod+J"
    assert body["magpie"]["enabled"] is True
    assert body["magpie"]["privacy_masking_enabled"] is True
    assert len(body["skills"]) >= 5
    assert any(m["path"] == "/genome-browser" for m in body["modules"])

    # 2. PUT /api/agent/admin/config updates magpie without leaking key
    r_put = client.put(
        "/api/agent/admin/config",
        json={
            "magpie": {
                "enabled": True,
                "gateway_url": "http://magpie:3425/v1",
                "gateway_key": "sk-magpie-key-secret999999999",
                "routing_group": "group/d509-research",
                "privacy_masking": {"enabled": True, "fail_closed": True},
            }
        },
    )
    assert r_put.status_code == 200
    put_data = r_put.json()
    assert put_data["magpie"]["gateway_key_set"] is True
    assert "gateway_key" not in put_data["magpie"]
    assert store["cfg"]["magpie"]["gateway_key"] == "sk-magpie-key-secret999999999"

    # 3. GET /api/agent/admin/magpie/settings-export
    r_exp = client.get("/api/agent/admin/magpie/settings-export")
    assert r_exp.status_code == 200
    assert r_exp.json()["settings"]["redact"] is True
    assert r_exp.json()["target_path"] == "/config/magpie/settings.json"

    # 4. POST /api/agent/admin/magpie/test-mask
    r_mask = client.post(
        "/api/agent/admin/magpie/test-mask",
        json={"text": "password=SuperSecret99, email=alice@d509.org"},
    )
    assert r_mask.status_code == 200
    md = r_mask.json()
    assert md["redaction_count"] == 2
    assert md["roundtrip_ok"] is True
    assert "SuperSecret99" not in md["masked_text"]
    assert "alice@d509.org" not in md["masked_text"]


def test_create_session_upstream_unreachable_returns_503(monkeypatch: pytest.MonkeyPatch):
    import httpx
    from app import agentscope_bridge as bridge

    client, _ = _make_client(monkeypatch)

    async def _raise_connect(*a: Any, **kw: Any):
        raise httpx.ConnectError("upstream offline")

    monkeypatch.setattr(bridge, "resolved_agent", _raise_connect)
    resp = client.post("/api/agent/sessions", params={"title": "测试自动建会话"})
    assert resp.status_code == 503
    assert "助手服务不可达" in resp.json()["detail"]


def test_golink_circuit_breaker_short_circuits_after_connect_error(monkeypatch: pytest.MonkeyPatch):
    import asyncio
    import httpx
    from app import golink

    golink.reset_circuit_breaker()
    calls = {"n": 0}

    class _FailClient:
        def __init__(self, *a: Any, **kw: Any) -> None:
            pass
        async def __aenter__(self) -> "_FailClient":
            return self
        async def __aexit__(self, *a: Any) -> None:
            return None
        async def get(self, *a: Any, **kw: Any) -> Any:
            calls["n"] += 1
            raise httpx.ConnectError("labgo offline")

    monkeypatch.setattr(golink.httpx, "AsyncClient", _FailClient)
    try:
        assert asyncio.run(golink.corpus_query("volcano", 10)) is None
        assert asyncio.run(golink.corpus_query("volcano2", 10)) is None
        # 第二次调用应在冷却窗口内直接短路，不再触发网络探测
        assert calls["n"] == 1
    finally:
        golink.reset_circuit_breaker()
