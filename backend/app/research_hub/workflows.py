"""Reusable declarative research templates; instantiation only creates local actions.
No shell snippets, scheduler submissions or agent-executed operations."""
from datetime import timedelta
from uuid import uuid4
from fastapi import HTTPException
from . import store
from .contracts import ObjectCreate,LinkChange,workflow_steps

def list_runs(cur,pid,oid):
    store.get_object(cur,pid,oid)
    out=store.rows(cur,"SELECT * FROM labspace.research_workflow_runs WHERE project_id=%s AND template_id=%s ORDER BY created_at DESC LIMIT 50",(pid,oid))
    if not out:return out
    steps=store.rows(cur,"""SELECT s.run_id,s.step_no,s.prerequisites,o.id,o.title,o.state,o.due_date
        FROM labspace.research_workflow_steps s JOIN labspace.research_objects o ON (o.project_id,o.id)=(s.project_id,s.action_id)
        WHERE s.project_id=%s AND s.run_id=ANY(%s) ORDER BY s.run_id,s.step_no""",(pid,[r["id"] for r in out]))
    grouped={}
    for s in steps:grouped.setdefault(s["run_id"],[]).append(s)
    for r in out:r["steps"]=grouped.get(r["id"],[])
    return out

def instantiate(cur,pid,actor,p,oid,b):
    store.editor(p);obj=store.get_object(cur,pid,oid)
    if not 2000<=b.started_on.year<=2200:raise HTTPException(422,"运行日期超出支持范围")
    if obj["kind"]!="workflow":raise HTTPException(422,"请选择工作流模板")
    prior=store.one(cur,"SELECT * FROM labspace.research_workflow_runs WHERE project_id=%s AND run_key=%s",(pid,b.run_key))
    if prior:
        if prior["template_id"]!=oid or prior["template_revision"]!=b.revision or prior["title"]!=b.title or prior["started_on"]!=b.started_on:
            raise HTTPException(409,"同一运行标识不能用于不同模板或参数")
        count=store.one(cur,"SELECT count(*)::int AS n FROM labspace.research_workflow_steps WHERE project_id=%s AND run_id=%s",(pid,prior["id"]))["n"]
        return {"id":prior["id"],"steps":count}
    store.require_revision(obj,b.revision)
    if obj["state"]!="ready":raise HTTPException(409,"请先确认工作流模板版本")
    steps=workflow_steps(obj["payload"]["steps"])
    runid=uuid4().hex
    cur.execute("""INSERT INTO labspace.research_workflow_runs(id,project_id,template_id,template_revision,run_key,title,started_on,owner)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s)""",(runid,pid,oid,obj["revision"],b.run_key,b.title,b.started_on,actor))
    for index,s in enumerate(steps,1):
        due=b.started_on+timedelta(days=s["due_after"]) if s["due_after"] is not None else None
        action=store.object_create(cur,pid,actor,p,ObjectCreate(kind="action",title=f"{b.title[:50]} · {s['title'][:100]}",
            payload={"source":f"工作流 {obj['code']} v{obj['revision']} / 步骤 {index}","criterion":s["criterion"]},due_date=due,assigned_to=actor))
        store.change_link(cur,pid,actor,p,action["id"],LinkChange(target_id=oid,relation="fulfills",revision=1))
        cur.execute("""INSERT INTO labspace.research_workflow_steps(project_id,run_id,step_no,action_id,prerequisites)
            VALUES(%s,%s,%s,%s,%s)""",(pid,runid,index,action["id"],s["depends_on"]))
    store.event(cur,pid,actor,"workflow_run_created",oid,b.title)
    return {"id":runid,"steps":len(steps)}

def guard_action(cur,pid,oid,target,current):
    step=store.one(cur,"SELECT * FROM labspace.research_workflow_steps WHERE project_id=%s AND action_id=%s",(pid,oid))
    if not step:return
    if target in ("in_progress","done"):
        missing=store.one(cur,"""SELECT 1 FROM labspace.research_workflow_steps s JOIN labspace.research_objects o
          ON (o.project_id,o.id)=(s.project_id,s.action_id) WHERE s.project_id=%s AND s.run_id=%s
          AND s.step_no=ANY(%s) AND o.state<>'done' LIMIT 1""",(pid,step["run_id"],step["prerequisites"]))
        if missing:raise HTTPException(409,"必须先完成此工作流步骤的前置行动")
    if current=="done" and target!="done":
        used=store.one(cur,"""SELECT 1 FROM labspace.research_workflow_steps s JOIN labspace.research_objects o
          ON (o.project_id,o.id)=(s.project_id,s.action_id) WHERE s.project_id=%s AND s.run_id=%s
          AND %s=ANY(s.prerequisites) AND o.state IN ('done','in_progress') LIMIT 1""",(pid,step["run_id"],step["step_no"]))
        if used:raise HTTPException(409,"后续行动已经开始；请先恢复其状态再重开这个前置行动")
    if target=="archived":
        used=store.one(cur,"SELECT 1 FROM labspace.research_workflow_steps WHERE project_id=%s AND run_id=%s AND %s=ANY(prerequisites) LIMIT 1",(pid,step["run_id"],step["step_no"]))
        if used:raise HTTPException(409,"不能归档尚未完成的必需前置行动")
