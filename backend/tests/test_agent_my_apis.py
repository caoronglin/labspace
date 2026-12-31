"""用户自建模型 API：校验、密钥脱敏与 owner 隔离。"""
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app import agent, db, main, security  # noqa: E402

CSRF = "csrf-token-for-test"
USER = {"sub": "student01", "name": "测试学生"}


class FakeDb:
    def __init__(self) -> None:
        self.rows: dict[str, dict[str, Any]] = {}

    def query(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        s = " ".join(sql.split())
        if "FROM labspace.agent_user_apis WHERE id=%s AND user_id=%s" in s:
            row = self.rows.get(params[0])
            return [dict(row)] if row and row["user_id"] == params[1] else []
        if "FROM labspace.agent_user_apis WHERE user_id=%s" in s:
            return [dict(r) for r in self.rows.values() if r["user_id"] == params[0]]
        if "FROM labspace.agent_config WHERE key=%s" in s:
            return []
        raise AssertionError(f"unexpected SQL: {s}")

    def execute(self, statement: str, params: tuple = ()) -> None:
        # 显式分派内存变更，绝不把 statement 传给任何查询执行器。
        normalized = " ".join(statement.split())
        if "INSERT INTO labspace.agent_user_apis" in normalized:
            api_id, uid, label, base_url, key, model = params
            self.rows[api_id] = {
                "id": api_id, "user_id": uid, "label": label,
                "base_url": base_url, "api_key": key, "model": model,
                "created_at": "2026-12-25T00:00:00Z", "updated_at": "2026-12-25T00:00:00Z",
            }
        elif "UPDATE labspace.agent_user_apis" in normalized:
            label, base_url, key, model, api_id, uid = params
            row = self.rows.get(api_id)
            if row and row["user_id"] == uid:
                row.update({"label": label, "base_url": base_url, "api_key": key, "model": model})
        elif "DELETE FROM labspace.agent_user_apis" in normalized:
            api_id, uid = params
            row = self.rows.get(api_id)
            if row and row["user_id"] == uid:
                self.rows.pop(api_id)
        else:
            raise AssertionError(f"unexpected statement: {normalized}")


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch):
    fake = FakeDb()
    monkeypatch.setattr(agent, "db", fake)
    monkeypatch.setattr(db, "query", fake.query)
    monkeypatch.setattr(db, "execute", fake.execute)
    main.app.dependency_overrides[security.require_user] = lambda: USER
    main.app.dependency_overrides[security.require_csrf] = lambda: None
    try:
        yield TestClient(main.app), fake
    finally:
        main.app.dependency_overrides.clear()


def test_validate_user_api_rejects_bad_url_and_empty_model():
    with pytest.raises(HTTPException) as e:
        agent._validate_user_api({"base_url": "ftp://example.com", "model": "m"})
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e2:
        agent._validate_user_api({"base_url": "https://api.example.com/v1", "model": ""})
    assert e2.value.status_code == 400


def test_public_user_api_never_leaks_key():
    out = agent._public_user_api({"id": "abc", "label": "L", "base_url": "https://x/v1", "api_key": "sk-secret", "model": "m"})
    assert out["api_key_set"] is True
    assert "sk-secret" not in str(out)
    assert out["model_id"] == "myapi:abc"


def test_crud_and_owner_isolation(client):
    c, fake = client
    created = c.post("/api/agent/my-apis", json={
        "label": "我的模型", "base_url": "https://api.example.com/v1/",
        "api_key": "sk-secret", "model": "demo-chat",
    })
    assert created.status_code == 200
    item = created.json()["item"]
    assert item["base_url"] == "https://api.example.com/v1"
    assert item["api_key_set"] is True
    assert "sk-secret" not in created.text

    listed = c.get("/api/agent/my-apis")
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    models = c.get("/api/agent/models").json()["models"]
    assert any(m["id"] == item["model_id"] and m["provider"] == "我的 API" for m in models)

    # 别的账号不能读写或删除
    other = dict(USER, sub="other-user")
    main.app.dependency_overrides[security.require_user] = lambda: other
    assert c.get("/api/agent/my-apis").json()["items"] == []
    assert c.put(f"/api/agent/my-apis/{item['id']}", json={"label": "窃取"}).status_code == 404
    main.app.dependency_overrides[security.require_user] = lambda: USER

    updated = c.put(f"/api/agent/my-apis/{item['id']}", json={"label": "改名", "model": "demo-2"})
    assert updated.status_code == 200
    assert updated.json()["item"]["api_key_set"] is True  # 留空保留原密钥
    assert fake.rows[item["id"]]["api_key"] == "sk-secret"

    assert c.delete(f"/api/agent/my-apis/{item['id']}").status_code == 200
    assert c.get("/api/agent/my-apis").json()["items"] == []
