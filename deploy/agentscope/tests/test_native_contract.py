"""Run the exact installed native AgentScope service with disposable SQLite and a mock local LLM."""
import hashlib
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from threading import Thread
import time

from fastapi.testclient import TestClient
from agentscope.app import create_app
from agentscope.app.message_bus import InMemoryMessageBus
from agentscope.app.storage import AsyncSQLAlchemyStorage
from agentscope.app.workspace_manager import LocalWorkspaceManager

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from lab_portal_boundary import install_portal_boundary

SECRET="disposable-native-fixture-secret-not-production"


def headers(uid):
    stamp=str(int(time.time()))
    signature=hmac.new(SECRET.encode(),f"labspace-native-v1\0{uid}\0{stamp}".encode(),hashlib.sha256).hexdigest()
    return {"X-User-ID":uid,"X-Lab-Portal-Proof":stamp+"."+signature}


def test_native_credential_agent_session_chat_and_file_boundary(tmp_path,monkeypatch):
    # The fixture never uses the host's HTTP/SOCKS proxies or real providers.
    for key in ("HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","http_proxy","https_proxy","all_proxy"):
        monkeypatch.delenv(key,raising=False)
    monkeypatch.setenv("NO_PROXY","127.0.0.1,localhost")
    monkeypatch.setenv("no_proxy","127.0.0.1,localhost")
    calls=[]
    class ModelHandler(BaseHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_POST(self):
            body=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            calls.append((self.path,self.headers.get("Authorization"),body["model"]))
            now=int(time.time())
            if body.get("stream"):
                common={"id":"chatcmpl-fixture","object":"chat.completion.chunk","created":now,"model":body["model"]}
                frames=[{**common,"choices":[{"index":0,"delta":{"role":"assistant","content":"Native fixture reply"},"finish_reason":None}]},
                        {**common,"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]},
                        {**common,"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}]
                raw=("".join("data: "+json.dumps(f)+"\n\n" for f in frames)+"data: [DONE]\n\n").encode()
                ctype="text/event-stream"
            else:
                raw=json.dumps({"id":"fixture","object":"chat.completion","created":now,"model":body["model"],"choices":[{"index":0,"message":{"role":"assistant","content":"Native fixture reply"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}).encode()
                ctype="application/json"
            self.send_response(200);self.send_header("Content-Type",ctype);self.send_header("Content-Length",str(len(raw)));self.end_headers();self.wfile.write(raw)
    model=ThreadingHTTPServer(("127.0.0.1",0),ModelHandler)
    thread=Thread(target=model.serve_forever,daemon=True);thread.start()
    app=create_app(storage=AsyncSQLAlchemyStorage("sqlite+aiosqlite:///"+str(tmp_path/"native.sqlite")),
                   message_bus=InMemoryMessageBus(),workspace_manager=LocalWorkspaceManager(str(tmp_path/"work")),
                   enable_scheduler=False,enable_channel_worker=False)
    install_portal_boundary(app,SECRET)
    try:
        with TestClient(app) as client:
            a,b=headers("fixture-a"),headers("fixture-b")
            assert client.get("/credential/",headers={"X-User-ID":"fixture-a"}).status_code==401
            invalid={**a,"X-User-ID":"fixture-b"}
            assert client.get("/credential/",headers=invalid).status_code==401
            endpoint=f"http://127.0.0.1:{model.server_port}/v1"
            old={"type":"openai_credential","name":"myapi:test","api_key":"old-local-fixture","base_url":endpoint}
            res=client.post("/credential/",headers=a,json={"data":old});assert res.status_code==201,res.text;cid=res.json()["credential_id"]
            new={**old,"name":"portal-myapi-v2:test","api_key":"opaque-relay-fixture"}
            res=client.patch("/credential/"+cid,headers=a,json={"data":new});assert res.status_code==200,res.text
            assert client.get("/credential/",headers=b).json()["credentials"]==[]
            assert client.patch("/credential/"+cid,headers=b,json={"data":new}).status_code==404
            res=client.post("/agent/",headers=a,json={"name":"Native workspace","system_prompt":"Answer briefly"});assert res.status_code in (200,201),res.text;aid=res.json()["agent_id"]
            res=client.patch("/agent/"+aid,headers=a,json={"name":"Personalized","system_prompt":"Fixture instruction"});assert res.status_code==200,res.text
            assert res.json()["data"]["system_prompt"]=="Fixture instruction"
            cfg={"type":"openai_credential","credential_id":cid,"model":"gpt-4o-mini","model_class":"openai_chat","parameters":{}}
            res=client.post("/sessions/",headers=a,json={"agent_id":aid,"name":"Fixture chat","chat_model_config":cfg})
            assert res.status_code in (200,201),res.text;sid=res.json()["session_id"]
            res=client.patch("/sessions/"+sid,headers=a,params={"agent_id":aid},json={"chat_model_config":cfg,"fallback_chat_model_config":None})
            assert res.status_code==200,res.text
            qs={"agent_id":aid,"session_id":sid}
            res=client.get("/workspace/directories",headers=a,params=qs);assert res.status_code==200,res.text
            workspace=Path(res.json()["path"]);(workspace/"inside.txt").write_text("native fixture only")
            outside=tmp_path/"other.txt";outside.write_text("outside fixture must not leak")
            (workspace/"link").symlink_to(outside)
            assert client.get("/workspace/files",headers=a,params={**qs,"path":"inside.txt"}).text=="native fixture only"
            assert client.get("/workspace/files",headers=a,params={**qs,"path":str(outside)}).status_code==403
            assert client.get("/workspace/files",headers=a,params={**qs,"path":"link"}).status_code==403
            assert client.get("/workspace/files",headers=b,params={**qs,"path":"inside.txt"}).status_code==404
            chat=client.post("/chat/",headers=a,json={"agent_id":aid,"session_id":sid,"input":{"name":"fixture","role":"user","content":[{"type":"text","text":"fixture question"}]}})
            assert chat.status_code in (200,201,202),chat.text
            for _ in range(100):
                result=client.get("/sessions/"+sid+"/messages",headers=a,params={"agent_id":aid})
                if "Native fixture reply" in result.text:break
                time.sleep(.15)
            else: raise AssertionError(f"Native model reply missing, last message payload: {result.text}")
            assert calls and all(p.endswith("/chat/completions") and auth=="Bearer opaque-relay-fixture" for p,auth,m in calls)
            assert client.get("/sessions/"+sid+"/messages",headers=b,params={"agent_id":aid}).status_code==404
    finally:
        model.shutdown();model.server_close();thread.join(timeout=3)


def test_explicit_knowledge_share_pairs_and_private_agents(monkeypatch):
    import asyncio
    from agentscope.app.access import ResourceKind
    from lab_access import LabResourceAccessPolicy
    policy=LabResourceAccessPolicy()
    class Storage:
        async def get_knowledge_base(self,owner,rid):
            return object() if (owner,rid)==("owner","published-kb") else None
    async def teacher(_uid): return frozenset({"lab-teacher"})
    monkeypatch.setattr(policy,"_viewer_roles",teacher)
    monkeypatch.setenv("LABSPACE_AGENT_SHARED_KBS","owner:published-kb,owner:missing")
    data=asyncio.run(policy.list_accessible("viewer",ResourceKind.KNOWLEDGE_BASE,Storage()))
    assert len(data)==1 and data[0].owner_id=="owner" and data[0].resource_id=="published-kb"
    assert asyncio.run(policy.list_accessible("viewer",ResourceKind.AGENT,Storage()))==[]
    assert asyncio.run(policy.list_accessible("viewer",ResourceKind.CREDENTIAL,Storage()))==[]
    monkeypatch.delenv("LABSPACE_AGENT_SHARED_KBS")
    assert asyncio.run(policy.list_accessible("viewer",ResourceKind.KNOWLEDGE_BASE,Storage()))==[]
