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

from app import agent, db, main, security, agent_user_api as user_api, agentscope_adapter, agentscope_bridge, accounts  # noqa: E402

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
        if "FROM labspace.agent_user_apis WHERE id=%s" in s:
            row = self.rows.get(params[0])
            return [dict(row)] if row else []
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
        elif "UPDATE labspace.agent_user_apis SET api_key=%s" in normalized:
            key, aid, uid, original = params
            if aid in self.rows and self.rows[aid]["user_id"] == uid and self.rows[aid]["api_key"] == original:
                self.rows[aid]["api_key"] = key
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
    monkeypatch.setenv("LABSPACE_AGENT_USER_API_SECRET", "fixture-only-strong-secret-do-not-use")
    monkeypatch.setattr(accounts,"_query",lambda *args:[{"id":USER["sub"],"groups":["lab-student"]}])
    async def empty_credentials(_uid): return []
    monkeypatch.setattr(agentscope_adapter, "list_credentials", empty_credentials)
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
    stored = fake.rows[item["id"]]["api_key"]
    assert stored.startswith(user_api.PREFIX) and stored != "sk-secret"
    assert user_api.open_key(stored, USER["sub"], item["id"]) == "sk-secret"
    with pytest.raises(HTTPException): user_api.open_key(stored, "other-user", item["id"])
    assert c.put(f"/api/agent/my-apis/{item['id']}", json={"base_url": "https://another.example.com/v1"}).status_code == 400

    assert c.delete(f"/api/agent/my-apis/{item['id']}").status_code == 200
    assert c.get("/api/agent/my-apis").json()["items"] == []


@pytest.mark.parametrize("url",[
    "http://api.example.com/v1", "https://127.0.0.1/v1", "https://[::1]/v1",
    "https://169.254.169.254/v1","https://10.0.0.1/v1","https://user:password@example.com/v1",
    "https://api.example.com/v1?key=secret","https://api.example.com/a/../v1",
    "https://api.example.com/%2e%2e/v1","https://backend/v1","https://localhost./v1",
])
def test_validate_denies_unsafe_origins(url):
    with pytest.raises(HTTPException):
        user_api.normalize_base(url)


@pytest.mark.asyncio
async def test_dns_pinning_and_mixed_private_rebinding(monkeypatch):
    import socket
    def answer(ip): return (socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip,443))
    monkeypatch.setattr(user_api.socket,"getaddrinfo",lambda *a:[answer("93.184.216.34")])
    target, host, sni = await user_api.pinned_target("https://api.example.com/v1")
    assert str(target)=="https://93.184.216.34/v1/chat/completions"
    assert host==sni=="api.example.com"
    monkeypatch.setattr(user_api.socket,"getaddrinfo",lambda *a:[answer("93.184.216.34"),answer("10.1.2.3")])
    with pytest.raises(HTTPException): await user_api.pinned_target("https://api.example.com/v1")
    monkeypatch.setenv("LABSPACE_AGENT_USER_API_ALLOWED_ORIGINS","http://ollama.lab.internal:11434")
    monkeypatch.setattr(user_api.socket,"getaddrinfo",lambda *a:[answer("192.168.1.21")])
    target, host, sni = await user_api.pinned_target("http://ollama.lab.internal:11434/v1")
    assert str(target)=="http://192.168.1.21:11434/v1/chat/completions" and host=="ollama.lab.internal:11434"


def test_real_relay_route_token_isolation_streaming_and_revocation(client,monkeypatch):
    import httpx, json, socket
    c, fake = client
    item=c.post("/api/agent/my-apis",json={"base_url":"https://api.example.com/v1","api_key":"fixture-provider-secret","model":"demo"}).json()["item"]
    aid=item["id"]; token=user_api.relay_token(USER["sub"],aid)
    class Content(httpx.AsyncByteStream):
        def __init__(self,body): self.body=body
        async def __aiter__(self): yield self.body
        async def aclose(self): pass
    requests=[]
    def handler(req):
        requests.append(req)
        assert req.url.host=="93.184.216.34" and req.headers["host"]=="api.example.com"
        assert req.extensions["sni_hostname"]=="api.example.com"
        assert req.headers["authorization"]=="Bearer fixture-provider-secret"
        payload=json.loads(req.content)
        if payload.get("stream"):
            return httpx.Response(200,headers={"content-type":"text/event-stream"},stream=Content(b'data: {"choices":[]}\n\ndata: [DONE]\n\n'))
        return httpx.Response(200,headers={"content-type":"application/json"},stream=Content(b'{"choices":[{"message":{"content":"OK"}}]}'))
    monkeypatch.setattr(user_api.socket,"getaddrinfo",lambda *args:[(socket.AF_INET,socket.SOCK_STREAM,6,"",("93.184.216.34",443))])
    monkeypatch.setattr(user_api,"_client",lambda:httpx.AsyncClient(transport=httpx.MockTransport(handler),trust_env=False))
    path=f"/api/agent/internal/model-relay/{aid}/chat/completions"
    payload={"model":"demo","messages":[{"role":"user","content":"fixture"}]}
    assert c.post(path,json=payload).status_code==401
    assert c.post(path,headers={"Authorization":"Bearer "+user_api.relay_token("other",aid)},json=payload).status_code==401
    hdr={"Authorization":"Bearer "+token}
    assert c.post(path,headers=hdr,json={**payload,"model":"wrong"}).status_code==400
    result=c.post(path,headers=hdr,json={**payload,"stream":True})
    assert result.status_code==200 and "[DONE]" in result.text and "fixture-provider-secret" not in result.text
    checked=c.post(f"/api/agent/my-apis/{aid}/test")
    assert checked.status_code==200 and checked.json()["reply"]=="模型响应格式正常"
    assert c.delete(f"/api/agent/my-apis/{aid}").status_code==200
    assert c.post(path,headers=hdr,json=payload).status_code==401
    assert len(requests)==2


@pytest.mark.asyncio
async def test_legacy_credentials_migrate_in_place_without_provider_key(monkeypatch):
    monkeypatch.setenv("LABSPACE_AGENT_USER_API_SECRET","fixture-secret-for-native-agent")
    uid,aid="fixture-user","a"*32
    async def entries(_uid):
        return [{"id":"legacy","user_id":uid,"editable":True,"data":{"name":"myapi:"+aid,"base_url":"https://old.example","api_key":"legacy-secret"}}]
    called=[]
    async def update(uid,cid,cfg,name): called.append((uid,cid,cfg,name))
    monkeypatch.setattr(agentscope_adapter,"list_credentials",entries)
    monkeypatch.setattr(agentscope_bridge,"update_credential",update)
    cid=await agent._my_api_credential(uid,{"id":aid,"user_id":uid,"api_key":"raw-provider-key"})
    assert cid=="legacy" and called[0][2]["base_url"].endswith(aid)
    assert called[0][2]["api_key"]==user_api.relay_token(uid,aid)
    assert "raw-provider-key" not in str(called)


def test_platform_model_selection_respects_admin_whitelist_and_gateway(monkeypatch):
    config={"default_model":"vendor/a","models":[{"id":"vendor/a","provider":"vendor","enabled":True},{"id":"vendor/b","provider":"vendor","enabled":True},{"id":"vendor/no","enabled":False}],
            "magpie":{"enabled":True,"gateway_url":"https://gateway.example.com/v1","routing_group":"group/lab-default"}}
    monkeypatch.setattr(agent,"get_config",lambda:config)
    assert agent._platform_model()["model"]=="group/lab-default"
    assert agent._platform_model("vendor/b")["model"]=="vendor/b"
    with pytest.raises(HTTPException): agent._platform_model("vendor/no")
    with pytest.raises(HTTPException): agent._platform_model("unlisted")
