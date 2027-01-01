from __future__ import annotations
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
import psycopg2
from psycopg2.pool import ThreadedConnectionPool
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from app import accounts, db, migrate, labops, workbench, lab_management, features
from app.research_hub import contracts, router
from app.security import require_user, require_admin

def test_contracts():
    assert contracts.normalize("observation",{"date":"2026-01-01","trait":"温度","value":-5,"unit":"℃","method":"记录"})["value"]==-5
    for value in [True,float("inf"),"4"]:
        with pytest.raises(HTTPException):
            contracts.normalize("observation",{"date":"2026-01-01","trait":"温度","value":value,"unit":"℃","method":"记录"})
    with pytest.raises(HTTPException):contracts.normalize("sample",{"material":"test","origin":"fixture","unknown":"x"})
    assert contracts.slot_key("sample","stored",{"slot":" A/ B / C "})=="a/b/c"
    with pytest.raises(HTTPException):contracts.slot_key("sample","stored",{"slot":"freezer only"})

DSN=os.environ.get("LABSPACE_DAILY_FIXTURE_DSN")
@pytest.fixture
def hub(monkeypatch):
    if not DSN:pytest.skip("requires dedicated disposable PostgreSQL fixture")
    conn=psycopg2.connect(DSN)
    try:
        conn.autocommit=True
        with conn.cursor() as c:c.execute("CREATE EXTENSION IF NOT EXISTS vector")
        conn.autocommit=False
        migrate.apply(conn)
    finally:conn.close()
    pool=ThreadedConnectionPool(1,8,dsn=DSN)
    monkeypatch.setattr(db,"get_pool",lambda:pool)
    prefix="fixture-hub-"+uuid4().hex
    ids={x:prefix+x for x in ("owner","editor","reviewer","viewer","outsider","manager","teacher")}
    monkeypatch.setattr(accounts,"directory",lambda:[{"id":x} for x in ids.values()])
    app=FastAPI();app.include_router(router.router);app.include_router(labops.router);app.include_router(workbench.router);app.include_router(lab_management.router);app.include_router(features.router)
    def fixture_user(x_test_actor:str=Header(default="")):
        if x_test_actor not in ids:raise HTTPException(401,"test requires user")
        return {"sub":ids[x_test_actor],"roles":["lab-admin"] if x_test_actor in ("outsider","manager") else ["lab-teacher"] if x_test_actor=="teacher" else []}
    app.dependency_overrides[require_user]=fixture_user
    def fixture_admin(x_test_actor:str=Header(default="")):
        user=fixture_user(x_test_actor)
        if "lab-admin" not in user["roles"]:raise HTTPException(403,"fixture administrator required")
        return user
    app.dependency_overrides[require_admin]=fixture_admin
    client=TestClient(app,cookies={"labspace_csrf":"fixture-only"})
    def call(method,path,body=None,actor="owner",code=200,csrf=True,raw=False):
        headers={"X-test-actor":actor}
        if csrf:headers["X-CSRF-Token"]="fixture-only"
        resp=client.request(method,path if raw else "/api/research-hub"+path,json=body,headers=headers)
        if code is None:return resp.status_code
        assert resp.status_code==code,(method,path,actor,resp.status_code,resp.text)
        return resp.json()
    try:yield call,ids
    finally:client.close();pool.closeall()

def create(call,name="Fixture project",actor="owner"):
    return call("POST","/projects",{"name":name},actor=actor)["id"]

def object_(call,pid,kind,title,payload,**kwargs):
    return call("POST",f"/projects/{pid}/objects",{"kind":kind,"title":title,"payload":payload,**kwargs})

def test_project_permissions_and_canonical_eln(hub):
    call,ids=hub;pid=create(call)
    path=f"/projects/{pid}"
    call("GET",path,actor="outsider",code=404)
    call("PUT",path+"/members/"+ids["viewer"],{"role":"viewer"})
    call("PUT",path+"/members/"+ids["editor"],{"role":"editor"})
    call("PUT",path+"/members/"+ids["reviewer"],{"role":"reviewer"})
    assert call("GET",path,actor="viewer")["project"]["name"]=="Fixture project"
    call("POST",path+"/objects",{"kind":"sample","title":"sample","payload":{"material":"test","origin":"fixture"}},actor="viewer",code=403)
    call("POST",path+"/objects",{"kind":"sample","title":"sample","payload":{"material":"test","origin":"fixture"}},csrf=False,code=403)
    private=call("POST","/api/labops/eln/entries",{"title":"existing","content":{"results":"fixture result"},"entry_date":"2026-12-31"},raw=True)
    eid=private["id"]
    call("POST",path+"/eln/adopt/"+eid,actor="editor",code=404)
    record=call("POST",path+"/eln/adopt/"+eid)
    assert record["id"]==eid
    assert call("GET","/api/labops/eln/entries/"+eid,raw=True)["research_project_id"]==pid
    call("PATCH","/api/labops/eln/entries/"+eid,{"title":"bypass"},raw=True,code=409)
    call("DELETE","/api/labops/eln/entries/"+eid,raw=True,code=409)
    body={"title":"reviewable","content":{"results":"observed"},"entry_date":"2026-12-31","revision":record["research_revision"]}
    record=call("PATCH",path+"/eln/"+eid,body,actor="editor")
    call("PATCH",path+"/eln/"+eid,body,actor="editor",code=409)
    state=call("POST",path+"/eln/"+eid+"/state",{"revision":record["research_revision"],"state":"submitted"},actor="editor")
    call("POST",path+"/eln/"+eid+"/state",{"revision":state["research_revision"],"state":"approved"},actor="owner",code=409)
    signed=call("POST",path+"/eln/"+eid+"/state",{"revision":state["research_revision"],"state":"approved"},actor="reviewer")
    assert signed["research_reviewed_by"]==ids["reviewer"]
    assert len(call("GET",path+"/eln/"+eid+"/history",actor="viewer")["items"])==4
    call("DELETE",path+"/members/"+ids["viewer"])
    call("GET",path+"/eln/"+eid,actor="viewer",code=404)
    assert not call("GET","/projects",actor="viewer")["items"]
    call("DELETE","/api/workbench/projects/"+pid,raw=True,code=409)

def test_objects_provenance_flow_and_review(hub):
    call,ids=hub;pid=create(call);other=create(call,"Other",actor="outsider");p=f"/projects/{pid}/objects"
    call("PUT",f"/projects/{pid}/members/"+ids["reviewer"],{"role":"reviewer"})
    a=object_(call,pid,"sample","Sample A",{"material":"plant sample","origin":"fixture","slot":"A/B/"+uuid4().hex})
    b=object_(call,pid,"sample","Sample B",{"material":"plant sample","origin":"fixture"})
    x=call("POST",f"/projects/{other}/objects",{"kind":"sample","title":"other","payload":{"material":"fixture","origin":"fixture"}},actor="outsider")
    assert a["code"].startswith("LS-SA-")
    link=call("POST",p+"/"+a["id"]+"/links",{"target_id":b["id"],"relation":"derived_from","revision":1})
    assert link["links"][0]["target_revision"]==1
    call("POST",p+"/"+b["id"]+"/links",{"target_id":a["id"],"relation":"derived_from","revision":1},code=422)
    call("POST",p+"/"+a["id"]+"/links",{"target_id":x["id"],"relation":"derived_from","revision":2},code=404)
    stored=call("POST",p+"/"+a["id"]+"/state",{"revision":2,"state":"stored"});assert stored["state"]=="stored"
    d=object_(call,pid,"dataset","Dataset",{"modality":"基因组","format":"CSV","version":"v1","origin":"fixture","accession":"lab-fixture-01"})
    d=call("POST",p+"/"+d["id"]+"/links",{"target_id":a["id"],"relation":"derived_from","revision":1})
    d=call("POST",p+"/"+d["id"]+"/state",{"revision":2,"state":"ready"})
    assert len(call("GET",p+"/"+d["id"]+"/history")["items"])==3
    assert d["links"][0]["target_revision"]==3  # snapshot, not latest mutable label
    assert call("GET",p+"?kind=dataset&q=Dataset")["total"]==1
    obs=object_(call,pid,"observation","temperature",{"date":"2026-12-31","trait":"温度","value":1.2,"unit":"℃","method":"fixture"})
    call("POST",p+"/"+obs["id"]+"/state",{"revision":1,"state":"ready"},code=422)
    obs=call("POST",p+"/"+obs["id"]+"/links",{"target_id":a["id"],"relation":"measures","revision":1})
    call("POST",p+"/"+obs["id"]+"/state",{"revision":2,"state":"ready"})
    sop=object_(call,pid,"sop","Policy SOP",{"version":"v1","scope":"fixture","summary":"documentation only"})
    submitted=call("POST",p+"/"+sop["id"]+"/state",{"revision":1,"state":"submitted"})
    call("POST",p+"/"+sop["id"]+"/state",{"revision":2,"state":"approved"},code=409)
    call("POST",p+"/"+sop["id"]+"/state",{"revision":2,"state":"approved"},actor="reviewer")
    assert submitted["state"]=="submitted"

def test_sample_slots_are_unique_across_projects(hub):
    call,ids=hub;pid=create(call);other=create(call,"Second");slot="F/B/"+uuid4().hex
    a=object_(call,pid,"sample","A",{"material":"fixture","origin":"fixture","slot":slot})
    b=object_(call,other,"sample","B",{"material":"fixture","origin":"fixture","slot":slot.upper()})
    def reserve(pair):
        project,oid=pair
        # use the route's real transaction with separate threads
        return call("POST",f"/projects/{project}/objects/{oid}/state",{"revision":1,"state":"stored"},code=None)
    with ThreadPoolExecutor(max_workers=2) as ex:
        outcomes=list(ex.map(reserve,[(pid,a["id"]),(other,b["id"])]))
    assert sorted(outcomes)==[200,409]
    win=(pid,a["id"]) if outcomes[0]==200 else (other,b["id"])
    lose=(other,b["id"]) if outcomes[0]==200 else (pid,a["id"])
    call("POST",f"/projects/{win[0]}/objects/{win[1]}/state",{"revision":2,"state":"in_use"})
    call("POST",f"/projects/{lose[0]}/objects/{lose[1]}/state",{"revision":1,"state":"stored"})


def test_extended_domain_workflows_with_versioned_eln(hub):
    call,ids=hub;pid=create(call);p=f"/projects/{pid}/objects"
    call("PUT",f"/projects/{pid}/members/"+ids["editor"],{"role":"editor"})
    call("PUT",f"/projects/{pid}/members/"+ids["reviewer"],{"role":"reviewer"})
    def state(o,s,actor="owner",note=""):
        return call("POST",p+"/"+o["id"]+"/state",{"revision":o["revision"],"state":s,"note":note},actor=actor)
    def link(o,t,relation):
        return call("POST",p+"/"+o["id"]+"/links",{"revision":o["revision"],"target_id":t["id"],"relation":relation})
    sop=object_(call,pid,"sop","Guide",{"version":"1","scope":"fixture","summary":"documentation only"})
    sop=state(state(sop,"submitted"),"approved",actor="reviewer")
    t=object_(call,pid,"training","Training",{"date":"2026-12-31","assessment":"document read and verified"},assigned_to=ids["editor"])
    t=state(link(t,sop,"uses"),"in_progress")
    t=state(t,"submitted",actor="editor")
    assert state(t,"approved",actor="reviewer")["state"]=="approved"
    plot=object_(call,pid,"field_plot","Plot",{"site":"fixture","season":"2026","block":"B","area":2})
    obs=object_(call,pid,"observation","Field measurement",{"date":"2026-12-31","trait":"height","value":3,"unit":"cm","method":"fixture"})
    obs=state(link(obs,plot,"measures"),"ready")
    sample=object_(call,pid,"sample","Sample",{"material":"fixture","origin":"fixture"})
    seq=object_(call,pid,"sequencing","Order",{"provider":"fixture","order":"demo","sent":"2026-12-31","assay":"fixture"})
    seq=state(link(seq,sample,"uses"),"sent")
    seq=state(seq,"received",note="fixture received, no external communication")
    ref=object_(call,pid,"reference","Reference",{"organism":"fixture","assembly":"A1","origin":"fixture"})
    ref=state(ref,"ready")
    result=object_(call,pid,"result","Paper",{"category":"论文","identifier":"fixture-doi"})
    result=link(result,obs,"derived_from")
    result=state(state(result,"submitted"),"approved",actor="reviewer")
    assert state(result,"published")["state"]=="published"
    h=object_(call,pid,"handover","Handover",{"scope":"fixture project"},assigned_to=ids["editor"])
    h=state(link(h,result,"contains"),"submitted")
    assert state(h,"accepted",actor="editor")["state"]=="accepted"
    m=object_(call,pid,"milestone","Milestone",{"criterion":"verified fixture"});a=object_(call,pid,"action","Action",{"criterion":"done"})
    state(link(a,m,"fulfills"),"done");state(m,"done")
    e=call("POST",f"/projects/{pid}/eln",{"title":"Editor record","entry_date":"2026-12-31","content":{"results":"fixture"}},actor="editor")
    e=call("POST",f"/projects/{pid}/eln/{e['id']}/links",{"object_id":ref["id"],"revision":1},actor="editor")
    assert e["objects"][0]["object_revision"]==2
    state(ref,"draft")
    now=call("GET",f"/projects/{pid}/eln/{e['id']}",actor="editor")
    assert now["objects"][0]["object_revision"]==2 and now["objects"][0]["current_revision"]==3
    call("DELETE",f"/projects/{pid}/members/"+ids["editor"])
    call("GET","/api/labops/eln/entries/"+e["id"],actor="editor",raw=True,code=404)
    assert call("GET",f"/projects/{pid}/eln/{e['id']}")["id"]==e["id"]


def test_legacy_delete_shared_never_removes_tasks(hub):
    call,ids=hub;pid=create(call);taskid=uuid4().hex
    db.execute("INSERT INTO labspace.workbench_items(id,user_id,kind,title,project_id) VALUES(%s,%s,'task','fixture',%s)",(taskid,ids["owner"],pid))
    call("DELETE","/api/workbench/projects/"+pid+"?cascade_tasks=true",raw=True,code=409)
    assert db.query("SELECT id FROM labspace.workbench_items WHERE id=%s",(taskid,))[0]["id"]==taskid


def test_workflow_runs_dependency_and_seed_reference(hub):
    from app.datatable import extras,service
    call,ids=hub;pid=create(call);p=f"/projects/{pid}/objects";actor={"sub":ids["owner"]}
    wf=object_(call,pid,"workflow","Analysis checklist",{"version":"v1","purpose":"fixture","steps":[{"title":"A","criterion":"input check","due_after":1},{"title":"B","criterion":"review data","depends_on":[1]}]})
    call("POST",p,{"kind":"workflow","title":"cyclic","payload":{"version":"1","purpose":"fixture","steps":[{"title":"A","criterion":"fixture","depends_on":[2]},{"title":"B","criterion":"fixture","depends_on":[1]}]}},code=422)
    wf=call("POST",p+"/"+wf["id"]+"/state",{"revision":1,"state":"ready"})
    body={"title":"fixture run","started_on":"2026-12-31","run_key":uuid4().hex,"revision":2}
    run=call("POST",p+"/"+wf["id"]+"/runs",body)
    again=call("POST",p+"/"+wf["id"]+"/runs",body)
    assert run==again
    runs=call("GET",p+"/"+wf["id"]+"/runs")["items"]
    assert len(runs)==1 and len(runs[0]["steps"])==2 and runs[0]["steps"][0]["due_date"]=="2027-01-01"
    a,b=[x["id"] for x in runs[0]["steps"]]
    call("POST",p+"/"+b+"/state",{"revision":2,"state":"done"},code=409)
    call("POST",p+"/"+a+"/state",{"revision":2,"state":"done"})
    call("POST",p+"/"+b+"/state",{"revision":2,"state":"done"})
    call("POST",p+"/"+a+"/state",{"revision":3,"state":"in_progress"},code=409)
    # Same seed row/table exists; reference rather than copying material data.
    tpl=extras.ensure_seed_template(actor)
    from app.datatable import store as seed_store
    seed_store.add_member(tpl["workspaceId"],ids["owner"],"editor")
    row=extras.seed_create_row({"名称":"Fixture seed "+uuid4().hex,"物种":"fixture","数量":1,"批次":"fixture"},actor)
    br=object_(call,pid,"breeding","Seed plan",{"material":"fixture","generation":"F1","objective":"tracking only"})
    r=call("POST",p+"/"+br["id"]+"/seeds",{"row_id":row["id"],"revision":1})
    assert r["seeds"][0]["seed_row_id"]==row["id"] and r["seeds"][0]["seed_table_id"]==tpl["tableId"]
    br=call("POST",p+"/"+br["id"]+"/state",{"state":"active","revision":2})
    call("POST",p+"/"+br["id"]+"/state",{"state":"ready","revision":3})
    assert service.store.get_row(row["id"])["table_id"]==tpl["tableId"]
    hits=call("GET","/search?q="+r["code"])["hits"]
    assert hits[0]["project_id"]==pid
    assert call("GET","/search?q="+r["code"],actor="outsider")["hits"]==[]
    call("PUT",f"/projects/{pid}/members/"+ids["viewer"],{"role":"viewer"})
    assert call("GET","/search?q="+r["code"],actor="viewer")["hits"]
    call("DELETE",f"/projects/{pid}/members/"+ids["viewer"])
    assert call("GET","/search?q="+r["code"],actor="viewer")["hits"]==[]
