"""Native diagram storage uses owner-scoped DB and Go file core, never host filesystem paths."""
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app import db, security
from app.routers import drawings

XML='<mxfile host="labspace-native" version="1"><diagram name="科研图"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>'
USER={"sub":"fixture-owner","email":"fixture-owner@example.invalid","name":"other-users-home"}
OTHER={"sub":"fixture-other","email":"fixture-other@example.invalid","name":"fixture-owner"}

def test_diagram_owner_unicode_and_acl_export(monkeypatch):
 app=FastAPI();app.include_router(drawings.router)
 actor=[USER];calls=[]
 app.dependency_overrides[security.require_user]=lambda:actor[0]
 app.dependency_overrides[security.require_csrf]=lambda:None
 row={"id":"diagram1","name":"实验流程","content":XML,"size":len(XML.encode()),"updated_at":"2026-12-31"}
 monkeypatch.setattr(db,"get_drawing",lambda uid,did:dict(row) if uid==USER["sub"] and did=="diagram1" else None)
 monkeypatch.setattr(db,"save_drawing",lambda uid,name,content:dict(row,name=name,content=content))
 monkeypatch.setattr(db,"update_drawing",lambda uid,did,name,content:uid==USER["sub"])
 monkeypatch.setattr(db,"rename_drawing",lambda uid,did,name:uid==USER["sub"])
 monkeypatch.setattr(db,"delete_drawing",lambda uid,did:uid==USER["sub"])
 async def core(method,path,request,**kwargs):
  calls.append((method,path,kwargs))
  if path.endswith("/mkdir"):return 409,{"error":"exists"}
  if kwargs.get("params",{}).get("overwrite")=="0":return 409,{"error":"exists"}
  return 200,{"entry":{"path":"fixture-owner/drawio/实验流程.drawio"}}
 monkeypatch.setattr(drawings,"labgo_user_request",core)
 client=TestClient(app)
 assert client.post("/api/drawings",json={"content":XML,"name":"实验流程"}).status_code==200
 assert client.post("/api/drawings",json={"content":"<mxfile><x>", "name":"bad"}).status_code==400
 assert client.post("/api/drawings",json={"content":'<svg xmlns="http://www.w3.org/2000/svg" onload="x()"/>',"name":"bad"}).status_code==400
 download=client.get("/api/drawings/diagram1/download")
 assert download.status_code==200 and "filename*=UTF-8''" in download.headers["content-disposition"]
 assert "%E5%AE%9E%E9%AA%8C" in download.headers["content-disposition"]
 payload={"content":XML,"name":"实验流程"}
 actor[0]=OTHER
 assert client.put("/api/drawings/diagram1",json=payload).status_code==404
 assert client.post("/api/drawings/diagram1/rename",json={"name":"bad"}).status_code==404
 assert client.delete("/api/drawings/diagram1").status_code==404
 assert client.post("/api/drawings/diagram1/export",json=payload).status_code==404 and not calls
 actor[0]=USER
 response=client.post("/api/drawings/diagram1/export",json=payload)
 assert response.status_code==409 and "同名文件" in response.text
 response=client.post("/api/drawings/diagram1/export",json={**payload,"overwrite":True})
 assert response.status_code==200 and response.json()["path"]=="fixture-owner/drawio/实验流程.drawio"
 assert all(x[2].get("json_body",{}).get("path","fixture-owner/drawio")=="fixture-owner/drawio" for x in calls)
 assert calls[-1][2]["params"]=={"source":"users","dir":"fixture-owner/drawio","overwrite":"1"}
 assert calls[-1][2]["files"]["file"][1]==XML.encode()
