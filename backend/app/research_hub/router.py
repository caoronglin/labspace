from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from .. import accounts, db
from ..admin_research import labgo_user_request
from ..security import require_csrf, require_user
from . import store, eln, workflows
from .contracts import (CATALOG, STATE_LABELS, TRANSITIONS, RELATIONS, Kind, ProjectCreate,
    MemberChange, ObjectCreate, ObjectEdit, StateChange, LinkChange, ElnWrite, FileChange, Strict, WorkflowRun, SeedRef)

router=APIRouter(prefix="/api/research-hub",tags=["research-hub"])

@router.get("/catalog")
def catalog(user:dict=Depends(require_user)):
    return {"kinds":CATALOG,"states":STATE_LABELS,"transitions":TRANSITIONS,"relations":RELATIONS,"eln_transitions":eln.ELN_TRANSITIONS}

@router.get("/search")
def research_search(q:str=Query(...,min_length=1,max_length=200),limit:int=Query(12,ge=1,le=24),user:dict=Depends(require_user)):
    return {"hits":store.search_hits(q,user["sub"],limit)}

@router.get("/projects")
def projects(user:dict=Depends(require_user)):
    return {"items":store.list_projects(user["sub"])}

@router.post("/projects")
def create_project(body:ProjectCreate,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    return store.new_project(user["sub"],body)

@router.post("/projects/{pid}/enable")
def enable_project(pid:str,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    with store.transaction() as cur:return store.enable(cur,pid,user["sub"])

@router.get("/projects/{pid}")
def summary(pid:str,user:dict=Depends(require_user)):
    actor=user["sub"]
    with store.transaction() as cur:return store.project_summary(cur,pid,actor,store.project(cur,pid,actor))

@router.post("/projects/{pid}/archive")
def archive(pid:str,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:
        p=store.project(cur,pid,actor,write=True);store.owner(p)
        if p["status"]!="archived":
            cur.execute("UPDATE labspace.workbench_projects SET status='archived',updated_at=now() WHERE id=%s",(pid,))
            store.event(cur,pid,actor,"project_archived",pid,"课题已归档（保留历史）")
        return {"ok":True}

@router.get("/projects/{pid}/storage")
def storage(pid:str,user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"])
        total=store.one(cur,"SELECT count(*)::integer AS n FROM labspace.research_objects WHERE project_id=%s AND kind='sample' AND state='stored'",(pid,))["n"]
        items=store.rows(cur,"""SELECT id,title,code,payload->>'slot' AS slot
            FROM labspace.research_objects WHERE project_id=%s AND kind='sample' AND state='stored'
            ORDER BY slot_key,id LIMIT 1000""",(pid,))
        return {"items":items,"total":total}

@router.put("/projects/{pid}/members/{member_id}")
def put_member(pid:str,member_id:str,body:MemberChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:
        p=store.project(cur,pid,actor);store.owner(p)
    if member_id==actor or len(member_id)>200:raise HTTPException(422,"负责人不需要设为普通成员")
    # Directory lookup outside the database lock; permission rechecked before write.
    if not any(x["id"]==member_id for x in accounts.directory()):
        raise HTTPException(422,"没有找到启用的实验室账号")
    with store.transaction() as cur:
        p=store.project(cur,pid,actor,write=True);store.owner(p);store.editor(p)
        cur.execute("""INSERT INTO labspace.research_members(project_id,member_id,role,added_by)
            VALUES(%s,%s,%s,%s) ON CONFLICT(project_id,member_id) DO UPDATE SET role=EXCLUDED.role,added_by=EXCLUDED.added_by""",(pid,member_id,body.role,actor))
        store.event(cur,pid,actor,"member_granted",None,"更新课题成员权限")
        return {"member_id":member_id,"role":body.role}

@router.delete("/projects/{pid}/members/{member_id}")
def revoke_member(pid:str,member_id:str,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:
        p=store.project(cur,pid,actor,write=True);store.owner(p)
        cur.execute("DELETE FROM labspace.research_members WHERE project_id=%s AND member_id=%s",(pid,member_id))
        if cur.rowcount:store.event(cur,pid,actor,"member_revoked",None,"已撤回课题访问（历史贡献保留）")
    return {"ok":True}

@router.get("/projects/{pid}/objects")
def objects(pid:str,kind:Kind|None=None,q:str=Query("",max_length=200),offset:int=Query(0,ge=0,le=100000),limit:int=Query(30,ge=1,le=100),user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"])
        return store.object_list(cur,pid,kind or "",q.strip(),offset,limit)

@router.post("/projects/{pid}/objects")
def create_object(pid:str,body:ObjectCreate,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.object_create(cur,pid,actor,store.project(cur,pid,actor,write=True),body)

@router.get("/projects/{pid}/objects/{oid}")
def get_object(pid:str,oid:str,user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"])
        return {**store.get_object(cur,pid,oid),"links":store.get_links(cur,pid,oid),"files":store.file_refs(cur,pid,oid),"seeds":store.seed_refs(cur,pid,oid)}

@router.patch("/projects/{pid}/objects/{oid}")
def edit_object(pid:str,oid:str,body:ObjectEdit,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.object_edit(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.post("/projects/{pid}/objects/{oid}/state")
def transition(pid:str,oid:str,body:StateChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.transition(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.get("/projects/{pid}/objects/{oid}/history")
def object_history(pid:str,oid:str,before:int=Query(2147483647,ge=1),user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"]);store.get_object(cur,pid,oid)
        return {"items":store.rows(cur,"""SELECT revision,actor,action,snapshot,changed_at FROM labspace.research_object_versions
            WHERE project_id=%s AND object_id=%s AND revision<%s ORDER BY revision DESC LIMIT 30""",(pid,oid,before))}

@router.post("/projects/{pid}/objects/{oid}/links")
def add_link(pid:str,oid:str,body:LinkChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.change_link(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.delete("/projects/{pid}/objects/{oid}/links")
def remove_link(pid:str,oid:str,body:LinkChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.change_link(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body,True)

@router.post("/projects/{pid}/objects/{oid}/files")
async def add_file(pid:str,oid:str,body:FileChange,request:Request,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    import asyncio
    def validate():
        with store.transaction() as cur:
            p=store.project(cur,pid,actor);obj=store.get_object(cur,pid,oid);store.editable(p,obj);store.require_revision(obj,body.revision)
    await asyncio.to_thread(validate)
    status,file=await labgo_user_request("GET","/v1/files/"+body.file_id,request)
    if status!=200 or not isinstance(file,dict) or file.get("dir") or file.get("id")!=body.file_id:
        raise HTTPException(503 if status>=500 else 404,"文件暂不可定位或你没有访问权")
    def save():
        with store.transaction() as cur:return store.file_change(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body,file)
    return await asyncio.to_thread(save)

@router.delete("/projects/{pid}/objects/{oid}/files")
def remove_file(pid:str,oid:str,body:FileChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.file_change(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.get("/projects/{pid}/objects/{oid}/runs")
def workflow_runs(pid:str,oid:str,user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"]);return {"items":workflows.list_runs(cur,pid,oid)}

@router.post("/projects/{pid}/objects/{oid}/runs")
def run_workflow(pid:str,oid:str,body:WorkflowRun,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return workflows.instantiate(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.post("/projects/{pid}/objects/{oid}/seeds")
def add_seed_ref(pid:str,oid:str,body:SeedRef,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:
        p=store.project(cur,pid,actor);obj=store.get_object(cur,pid,oid);store.editable(p,obj);store.require_revision(obj,body.revision)
    from ..datatable.extras import seed_reference
    from ..datatable.service import NotFoundError, PermissionError_
    try:seed=seed_reference(body.row_id,user)
    except (NotFoundError,PermissionError_) as exc:raise HTTPException(404,"种子记录不存在或无访问权") from exc
    with store.transaction() as cur:return store.seed_change(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body,seed)

@router.delete("/projects/{pid}/objects/{oid}/seeds")
def drop_seed_ref(pid:str,oid:str,body:SeedRef,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return store.seed_change(cur,pid,actor,store.project(cur,pid,actor,write=True),oid,body)

@router.get("/private-eln")
def private_eln(user:dict=Depends(require_user)):
    return {"items":db.query("""SELECT id,title,entry_date,status FROM labspace.labops_eln_entries
        WHERE owner=%s AND research_project_id IS NULL ORDER BY updated_at DESC LIMIT 200""",(user["sub"],))}

@router.get("/projects/{pid}/eln")
def list_eln(pid:str,user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"]);return {"items":eln.list_entries(cur,pid)}

@router.post("/projects/{pid}/eln")
def create_eln(pid:str,body:ElnWrite,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.create(cur,pid,actor,store.project(cur,pid,actor,write=True),body)

@router.post("/projects/{pid}/eln/adopt/{eid}")
def adopt_eln(pid:str,eid:str,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.adopt(cur,pid,actor,store.project(cur,pid,actor,write=True),eid)

@router.get("/projects/{pid}/eln/{eid}")
def get_eln(pid:str,eid:str,user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"]);return {**eln.get(cur,pid,eid),"objects":eln.links(cur,pid,eid)}

@router.patch("/projects/{pid}/eln/{eid}")
def edit_eln(pid:str,eid:str,body:ElnWrite,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.update(cur,pid,actor,store.project(cur,pid,actor,write=True),eid,body)

@router.post("/projects/{pid}/eln/{eid}/state")
def eln_state(pid:str,eid:str,body:StateChange,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.status(cur,pid,actor,store.project(cur,pid,actor,write=True),eid,body)

@router.get("/projects/{pid}/eln/{eid}/history")
def eln_history(pid:str,eid:str,before:int=Query(2147483647,ge=1),user:dict=Depends(require_user)):
    with store.transaction() as cur:
        store.project(cur,pid,user["sub"]);eln.get(cur,pid,eid)
        return {"items":store.rows(cur,"""SELECT revision,actor,action,snapshot,changed_at FROM labspace.research_eln_versions
            WHERE entry_id=%s AND revision<%s ORDER BY revision DESC LIMIT 30""",(eid,before))}

class ElnLink(Strict):
    object_id:str=Field(min_length=1,max_length=100)
    revision:int=Field(ge=1)

@router.post("/projects/{pid}/eln/{eid}/links")
def eln_link(pid:str,eid:str,body:ElnLink,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.link(cur,pid,actor,store.project(cur,pid,actor,write=True),eid,body.object_id,body.revision)

@router.delete("/projects/{pid}/eln/{eid}/links")
def eln_unlink(pid:str,eid:str,body:ElnLink,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"]
    with store.transaction() as cur:return eln.link(cur,pid,actor,store.project(cur,pid,actor,write=True),eid,body.object_id,body.revision,True)
