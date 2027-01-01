"""Operational concurrency and policy against the same disposable DB as research hub."""
from datetime import datetime,timedelta,UTC
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
from test_research_hub import hub,create
from app import db
from app.lab_management import lab_today

import pytest

@pytest.fixture
def ops_hub(hub):
    call,_=hub
    call("PUT","/api/admin/features/lab-operations",{"enabled":True},actor="manager",raw=True)
    try:yield hub
    finally:call("PUT","/api/admin/features/lab-operations",{"enabled":False},actor="manager",raw=True)

def lab(call,method,path,body=None,actor="owner",code=200):
    return call(method,"/api/labops"+path,body,actor=actor,code=code,raw=True)

def ops(call,method,path,body=None,actor="owner",code=200):
    return call(method,"/api/lab-management"+path,body,actor=actor,code=code,raw=True)

def test_reservation_qualification_and_race(ops_hub):
    call,ids=ops_hub
    rid=lab(call,"POST","/resources",{"name":"Fixture instrument "+uuid4().hex,"kind":"instrument","requires_training":True},actor="manager")["id"]
    a=datetime.now(UTC)+timedelta(days=3);b=a+timedelta(hours=1)
    body={"resource_id":rid,"start_at":a.isoformat(),"end_at":b.isoformat(),"purpose":"private fixture purpose"}
    lab(call,"POST","/bookings",body,code=403)
    # A qualification valid today must not authorize an appointment after expiry.
    ops(call,"PUT",f"/resources/{rid}/qualifications/{ids['owner']}",{"evidence":"fixture verified","valid_until":lab_today().isoformat()},actor="manager")
    lab(call,"POST","/bookings",body,code=403)
    for who in ("owner","editor"):
        ops(call,"PUT",f"/resources/{rid}/qualifications/{ids[who]}",{"evidence":"fixture qualification"},actor="manager")
    with ThreadPoolExecutor(max_workers=2) as ex:
        codes=list(ex.map(lambda actor:lab(call,"POST","/bookings",body,actor=actor,code=None),["owner","editor"]))
    assert sorted(codes)==[200,409]
    actual=lab(call,"GET","/bookings?resource="+rid,actor="manager")["items"][0];owner=actual["owner"];bid=actual["id"]
    anonymous=lab(call,"GET","/bookings?resource="+rid,actor="viewer")["items"][0]
    assert "purpose" not in anonymous and "owner" not in anonymous
    ops(call,"POST",f"/resources/{rid}/maintenance",{"start_at":a.isoformat(),"end_at":b.isoformat(),"reason":"fixture"},actor="manager",code=409)
    lab(call,"POST",f"/bookings/{bid}/decide",{"decision":"approved"},actor="manager")
    lab(call,"POST",f"/bookings/{bid}/decide",{"decision":"approved"},actor="manager",code=409)
    ops(call,"DELETE",f"/resources/{rid}/qualifications/{owner}",actor="manager")
    assert lab(call,"GET","/bookings?resource="+rid,actor="manager")["items"][0]["status"]=="cancelled"
    ops(call,"POST",f"/resources/{rid}/maintenance",{"start_at":a.isoformat(),"end_at":b.isoformat(),"reason":"fixture service"},actor="manager")
    other="editor" if owner==ids["owner"] else "owner"
    lab(call,"POST","/bookings",body,actor=other,code=409)
    own_actor="owner" if owner==ids["owner"] else "editor"
    n=ops(call,"GET","/notices",actor=own_actor)
    assert any(x["event_key"].endswith("qualification_revoked") for x in n["items"])
    nid=next(x["id"] for x in n["items"] if x["event_key"].endswith("qualification_revoked"))
    ops(call,"POST",f"/notices/{nid}/read",actor="viewer")
    assert next(x for x in ops(call,"GET","/notices",actor=own_actor)["items"] if x["id"]==nid)["read_at"] is None
    ops(call,"POST",f"/notices/{nid}/read",actor=own_actor)
    assert next(x for x in ops(call,"GET","/notices",actor=own_actor)["items"] if x["id"]==nid)["read_at"]

def test_stock_supply_lock_and_expiry(ops_hub):
    call,ids=ops_hub
    item=lab(call,"POST","/inventory/items",{"name":"fixture stock","kind":"consumable","quantity":10,"batch":"A","low_threshold":2},actor="manager");iid=item["id"]
    delta={"kind":"out","delta":7,"reason":"fixture withdrawal"}
    lab(call,"POST",f"/inventory/items/{iid}/transactions",delta,code=403)
    with ThreadPoolExecutor(max_workers=2) as ex:
        codes=list(ex.map(lambda actor:lab(call,"POST",f"/inventory/items/{iid}/transactions",delta,actor=actor,code=None),["manager","teacher"]))
    assert sorted(codes)==[200,409]
    assert lab(call,"GET","/inventory/items/"+iid)["quantity"]==3
    sid=lab(call,"POST","/supplies",{"item_id":iid,"quantity":2,"reason":"fixture request"})["id"]
    assert not any(x["id"]==sid for x in lab(call,"GET","/supplies",actor="viewer")["items"])
    lab(call,"POST","/supplies/"+sid+"/decide",{"decision":"approved"},actor="teacher")
    lab(call,"POST","/supplies/"+sid+"/decide",{"decision":"approved"},actor="manager",code=409)
    assert lab(call,"GET","/inventory/items/"+iid)["quantity"]==1
    assert len(lab(call,"GET","/inventory/items/"+iid+"/transactions")["items"])==3
    lab(call,"PATCH","/inventory/items/"+iid,{"unit":"kg"},actor="manager",code=409)
    lab(call,"PATCH","/inventory/items/"+iid,{"quantity":20},actor="manager",code=422)
    lab(call,"PATCH","/inventory/items/"+iid,{"quantity":4,"reason":"fixture recount"},actor="manager")
    assert lab(call,"GET","/inventory/items/"+iid)["quantity"]==4
    expired=lab(call,"POST","/inventory/items",{"name":"old lot","quantity":10,"expires_on":"2020-01-01"},actor="manager")
    lab(call,"POST","/supplies",{"item_id":expired["id"],"quantity":2,"reason":"fixture"},code=409)

def test_budget_no_double_commit_and_duty_scope(ops_hub):
    call,ids=ops_hub
    bid=ops(call,"POST","/budgets",{"name":"fixture budget","ceiling":100,"fiscal_year":2026},actor="manager")["id"]
    a=ops(call,"POST","/procurements",{"budget_id":bid,"amount":70,"title":"purchase A","purpose":"fixture only"})["id"]
    b=ops(call,"POST","/procurements",{"budget_id":bid,"request_type":"reimbursement","amount":60,"title":"purchase B","purpose":"fixture only"},actor="editor")["id"]
    with ThreadPoolExecutor(max_workers=2) as ex:
        codes=list(ex.map(lambda rid:ops(call,"POST",f"/procurements/{rid}/state",{"state":"approved"},actor="manager",code=None),[a,b]))
    assert sorted(codes)==[200,409]
    winner=a if codes[0]==200 else b
    ops(call,"POST",f"/procurements/{winner}/state",{"state":"recorded","invoice_ref":"fixture-only"},actor="teacher")
    budget=next(x for x in ops(call,"GET","/budgets",actor="manager")["items"] if x["id"]==bid)
    assert float(budget["recorded"]) in (60,70) and float(budget["recorded"])==float(budget["committed"])
    ops(call,"PATCH",f"/budgets/{bid}",{"ceiling":10},actor="manager",code=409)
    assert "ceiling" not in next(x for x in ops(call,"GET","/budgets")["items"] if x["id"]==bid)
    assert all(x["id"]!=b for x in ops(call,"GET","/procurements")["items"])
    self_r=ops(call,"POST","/procurements",{"budget_id":bid,"amount":1,"title":"self","purpose":"fixture"},actor="manager")["id"]
    ops(call,"POST",f"/procurements/{self_r}/state",{"state":"approved"},actor="manager",code=409)
    did=ops(call,"POST","/duties",{"title":"fixture lab duty","category":"cleaning","assigned_to":ids["owner"],"due_date":"2026-12-31"},actor="manager")["id"]
    assert any(r["id"]==did for r in ops(call,"GET","/calendar?start=2026-12-28&end=2027-01-03")["duties"])
    ops(call,"POST",f"/duties/{did}/state",{"state":"done","feedback":"fixture complete"},actor="viewer",code=404)
    ops(call,"POST",f"/duties/{did}/state",{"state":"done","feedback":"fixture complete"})
    assert not any(r["id"]==did for r in ops(call,"GET","/calendar?start=2026-12-28&end=2027-01-03")["duties"])

def test_default_off_permission_and_history(hub):
    call,ids=hub
    path="/api/admin/features/lab-operations"
    feature=lambda: call("GET","/api/features",raw=True)["labOperations"]
    try:
        call("PUT",path,{"enabled":False},actor="manager",raw=True)
        assert not feature()
        for who in ("owner","teacher"):
            call("PUT",path,{"enabled":True},actor=who,raw=True,code=403)
        call("PUT",path,{"enabled":True},actor="manager",csrf=False,raw=True,code=403)
        call("PUT",path,{"enabled":"true"},actor="manager",raw=True,code=422)
        for method,url,body in (("GET","/api/labops/resources",None),("POST","/api/labops/resources",{"name":"blocked"}),("GET","/api/labops/inventory/items",None),("GET","/api/labops/supplies",None),("GET","/api/lab-management/notices",None),("POST","/api/lab-management/budgets",{})):
            call(method,url,body,actor="manager",raw=True,code=403)
        assert "items" in call("GET","/api/labops/eln/entries",raw=True)
        assert "items" in call("GET","/projects")
        call("PUT",path,{"enabled":True},actor="manager",raw=True)
        assert feature()
        rid=lab(call,"POST","/resources",{"name":"Feature toggle fixture"},actor="manager")["id"]
        call("PUT",path,{"enabled":False},actor="manager",raw=True)
        assert not feature()
        lab(call,"GET","/resources",actor="manager",code=403)
        assert db.query("SELECT id FROM labspace.labops_resources WHERE id=%s",(rid,))
        call("PUT",path,{"enabled":True},actor="manager",raw=True)
        assert any(r["id"]==rid for r in lab(call,"GET","/resources",actor="manager")["items"])
        assert len(db.query("SELECT id FROM labspace.account_audit WHERE actor=%s AND action='feature.update' AND target='lab_operations'",(ids["manager"],)))>=3
    finally:
        call("PUT",path,{"enabled":False},actor="manager",raw=True)
