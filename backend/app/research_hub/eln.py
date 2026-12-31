from __future__ import annotations
from uuid import uuid4
from fastapi import HTTPException
from psycopg2.extras import Json
from .. import labops
from . import store

ELN_TRANSITIONS={"draft":("submitted","archived"),"submitted":("approved","draft"),"approved":("draft","archived")}
# The default is the existing LabOps template, not a second copy of the entry.
GENERAL=labops.DEFAULT_TEMPLATES[0]

def get(cur,pid,eid):
    row=store.one(cur,"SELECT * FROM labspace.labops_eln_entries WHERE research_project_id=%s AND id=%s",(pid,eid))
    if not row:raise HTTPException(404,"课题实验记录不存在")
    return row

def links(cur,pid,eid):
    return store.rows(cur,"""SELECT o.id,v.snapshot->>'title' AS title,o.code,o.kind,r.object_revision,o.revision AS current_revision FROM labspace.research_eln_links r
        JOIN labspace.research_objects o ON o.project_id=r.project_id AND o.id=r.object_id
        JOIN labspace.research_object_versions v ON (v.project_id,v.object_id,v.revision)=(r.project_id,r.object_id,r.object_revision)
        WHERE r.project_id=%s AND r.entry_id=%s ORDER BY r.created_at,o.id""",(pid,eid))

def snapshot(cur,pid,actor,eid,action,note=""):
    row=get(cur,pid,eid)
    row["objects"]=links(cur,pid,eid)
    if note:row["transition_note"]=note
    cur.execute("""INSERT INTO labspace.research_eln_versions(entry_id,revision,actor,action,snapshot)
        VALUES(%s,%s,%s,%s,%s)""",(eid,row["research_revision"],actor,action,store.serialized(row)))
    store.event(cur,pid,actor,action,eid,row["title"])
    return row

def list_entries(cur,pid):
    return store.rows(cur,"""SELECT id,owner,title,status,entry_date,research_revision,template_id,updated_at,tags
        FROM labspace.labops_eln_entries WHERE research_project_id=%s ORDER BY entry_date DESC,updated_at DESC,id LIMIT 200""",(pid,))

def create(cur,pid,actor,p,b):
    store.editor(p)
    eid=uuid4().hex
    cur.execute("""INSERT INTO labspace.labops_eln_entries(id,owner,template_id,title,content,tags,status,entry_date,
        research_project_id,research_revision,research_template_snapshot) VALUES(%s,%s,%s,%s,%s,%s,'draft',%s,%s,1,%s)""",
        (eid,actor,GENERAL["id"],b.title,Json(b.content),b.tags,b.entry_date,pid,Json(GENERAL)))
    return snapshot(cur,pid,actor,eid,"eln_created")

def adopt(cur,pid,actor,p,eid):
    store.editor(p)
    old=store.one(cur,"SELECT * FROM labspace.labops_eln_entries WHERE id=%s AND owner=%s FOR UPDATE",(eid,actor))
    if not old or old["research_project_id"]:
        raise HTTPException(404,"未关联的个人实验记录不存在")
    tpl=store.one(cur,"SELECT id,name,description,fields FROM labspace.labops_eln_templates WHERE id=%s AND (builtin OR owner=%s)",(old["template_id"],actor))
    if not tpl:tpl=next((t for t in labops.DEFAULT_TEMPLATES if t["id"]==old["template_id"]),GENERAL)
    # Existing status is retained in immutable revision 1. Review begins afresh.
    cur.execute("""UPDATE labspace.labops_eln_entries SET research_project_id=%s,research_revision=1,
        research_template_snapshot=%s,updated_at=now() WHERE id=%s""",(pid,Json(tpl),eid))
    snapshot(cur,pid,actor,eid,"eln_adopted_original")
    if old["status"]!="draft":
        cur.execute("UPDATE labspace.labops_eln_entries SET status='draft',research_revision=2 WHERE id=%s",(eid,))
        return snapshot(cur,pid,actor,eid,"eln_opened_for_review")
    return get(cur,pid,eid)

def check_edit(p,row,revision):
    store.editor(p)
    if row["research_revision"]!=revision:raise HTTPException(409,"记录版本已改变，请刷新")
    if row["status"]!="draft":raise HTTPException(409,"当前记录已锁定，请先完成状态流转")

def update(cur,pid,actor,p,eid,b):
    row=get(cur,pid,eid);check_edit(p,row,b.revision)
    cur.execute("""UPDATE labspace.labops_eln_entries SET title=%s,content=%s,tags=%s,entry_date=%s,
        research_revision=research_revision+1,updated_at=now() WHERE id=%s""",(b.title,Json(b.content),b.tags,b.entry_date,eid))
    return snapshot(cur,pid,actor,eid,"eln_edited")

def status(cur,pid,actor,p,eid,b):
    row=get(cur,pid,eid)
    if row["research_revision"]!=b.revision:raise HTTPException(409,"记录版本已改变，请刷新")
    if b.state not in ELN_TRANSITIONS.get(row["status"],()):raise HTTPException(422,"实验记录状态流转无效")
    if p["status"]=="archived":raise HTTPException(409,"课题已归档")
    reviewer=row["research_reviewed_by"] if b.state=="archived" else None;submitted=row["research_submitted_by"]
    if row["status"]=="submitted":
        if p["role"] not in ("owner","reviewer"):raise HTTPException(403,"无审阅权限")
        if actor==submitted or actor==row["owner"]:raise HTTPException(409,"记录者或提交者不能审阅自己的记录")
        if b.state=="draft" and not b.note:raise HTTPException(422,"退回时须填写意见")
        if b.state=="approved":reviewer=actor
    else:
        store.editor(p)
        if b.state=="submitted":
            if not any(v.strip() for v in row["content"].values() if isinstance(v,str)):
                raise HTTPException(422,"空实验记录不能提交")
            submitted=actor
    cur.execute("""UPDATE labspace.labops_eln_entries SET status=%s,research_submitted_by=%s,research_reviewed_by=%s,
        research_revision=research_revision+1,updated_at=now() WHERE id=%s""",(b.state,submitted,reviewer,eid))
    result=snapshot(cur,pid,actor,eid,"eln_state:"+b.state,b.note)
    if b.note:store.event(cur,pid,actor,"eln_review_note",eid,b.note)
    return result

def link(cur,pid,actor,p,eid,oid,revision,remove=False):
    row=get(cur,pid,eid);check_edit(p,row,revision);obj=store.get_object(cur,pid,oid)
    if remove:
        cur.execute("DELETE FROM labspace.research_eln_links WHERE project_id=%s AND entry_id=%s AND object_id=%s",(pid,eid,oid))
        if cur.rowcount!=1:raise HTTPException(404,"关联已不存在")
    else:
        cur.execute("INSERT INTO labspace.research_eln_links(project_id,entry_id,object_id,object_revision,created_by) VALUES(%s,%s,%s,%s,%s)",(pid,eid,oid,obj["revision"],actor))
    cur.execute("UPDATE labspace.labops_eln_entries SET research_revision=research_revision+1,updated_at=now() WHERE id=%s",(eid,))
    return snapshot(cur,pid,actor,eid,"eln_link_removed" if remove else "eln_link_added")
