from __future__ import annotations

from contextlib import contextmanager
from datetime import date
from typing import Any, Iterator
import json
from uuid import uuid4

from fastapi import HTTPException
from psycopg2 import errors
from psycopg2.extras import RealDictCursor, Json

from .. import db
from .contracts import CATALOG, RELATIONS, READONLY_STATES, TRANSITIONS, normalize, slot_key

@contextmanager
def transaction() -> Iterator[RealDictCursor]:
    pool=db.get_pool()
    conn=pool.getconn()
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            yield cur
        conn.commit()
    except errors.UniqueViolation as exc:
        conn.rollback()
        raise HTTPException(409,"编号、关系或样本储存位置已经存在，请刷新后核对") from exc
    except Exception:
        conn.rollback()
        raise
    finally:
        pool.putconn(conn)

def rows(cur, sql, args=()):
    cur.execute(sql,args)
    return [dict(r) for r in cur.fetchall()]

def one(cur, sql, args=()):
    cur.execute(sql,args)
    r=cur.fetchone()
    return dict(r) if r else None

def serialized(value):
    return Json(value,dumps=lambda data:json.dumps(data,ensure_ascii=False,default=lambda v:v.isoformat()))

def event(cur,pid,actor,action,oid,message):
    cur.execute("""INSERT INTO labspace.research_events(project_id,actor,event,entity_id,message)
        VALUES(%s,%s,%s,%s,%s)""",(pid,actor,action,oid,message))

def project(cur,pid,actor,*,write=False):
    # Lock the membership authority before the subsequent role lookup. A revoke
    # waits for any ongoing project transaction; queued writers recheck grants.
    lock=" FOR UPDATE" if write else " FOR SHARE"
    # Use the same lock order as enabling and the legacy project deletion.
    p=one(cur,"SELECT * FROM labspace.workbench_projects WHERE id=%s"+lock,(pid,))
    shared=one(cur,"SELECT enabled_at FROM labspace.research_hubs WHERE project_id=%s"+lock,(pid,)) if p else None
    if not p or not shared:raise HTTPException(404,"课题不存在或无访问权限")
    p.update(shared)
    role="owner" if p["user_id"]==actor else (one(cur,"SELECT role FROM labspace.research_members WHERE project_id=%s AND member_id=%s",(pid,actor)) or {}).get("role")
    if not role:raise HTTPException(404,"课题不存在或无访问权限")
    p["role"]=role
    return p

def editor(p):
    if p["role"] not in ("owner","editor"):
        raise HTTPException(403,"当前成员只有查阅/审阅权，无编辑权限")
    if p["status"]=="archived":
        raise HTTPException(409,"课题已归档，不能继续修改")

def owner(p):
    if p["role"]!="owner":raise HTTPException(403,"只有课题负责人可管理成员")

def member_subject(cur,pid,p,subject):
    if not subject:return
    if subject!=p["user_id"] and not one(cur,"SELECT 1 FROM labspace.research_members WHERE project_id=%s AND member_id=%s",(pid,subject)):
        raise HTTPException(422,"请选择当前课题成员")

def list_projects(actor):
    return db.query("""SELECT p.id,p.user_id,p.name,p.description,p.status,p.health,p.progress,p.due_date,
        p.updated_at,h.enabled_at IS NOT NULL AS enabled,
        CASE WHEN p.user_id=%s THEN 'owner' ELSE m.role END AS role
        FROM labspace.workbench_projects p LEFT JOIN labspace.research_hubs h ON h.project_id=p.id
        LEFT JOIN labspace.research_members m ON m.project_id=h.project_id AND m.member_id=%s
        WHERE p.user_id=%s OR m.member_id IS NOT NULL ORDER BY (p.status='archived'),p.updated_at DESC,p.id""",
        (actor,actor,actor))

def enable(cur,pid,actor):
    p=one(cur,"SELECT * FROM labspace.workbench_projects WHERE id=%s AND user_id=%s FOR UPDATE",(pid,actor))
    if not p:raise HTTPException(404,"个人项目不存在")
    if p["status"]=="archived":raise HTTPException(409,"历史已归档项目不能直接启用")
    got=one(cur,"INSERT INTO labspace.research_hubs(project_id) VALUES(%s) ON CONFLICT DO NOTHING RETURNING project_id",(pid,))
    if got:event(cur,pid,actor,"project_enabled",pid,"启用课题空间（仍为私有）")
    return project(cur,pid,actor,write=True)

def new_project(actor,body):
    pid=str(uuid4())
    with transaction() as cur:
        cur.execute("""INSERT INTO labspace.workbench_projects(id,user_id,name,description,due_date)
            VALUES(%s,%s,%s,%s,%s)""",(pid,actor,body.name,body.description,body.due_date))
        return enable(cur,pid,actor)

def project_summary(cur,pid,actor,p):
    members=rows(cur,"SELECT member_id,role,added_at FROM labspace.research_members WHERE project_id=%s ORDER BY added_at,member_id",(pid,))
    counts=rows(cur,"SELECT kind,state,count(*)::integer AS n FROM labspace.research_objects WHERE project_id=%s GROUP BY kind,state",(pid,))
    for r in rows(cur,"SELECT status AS state,count(*)::integer AS n FROM labspace.labops_eln_entries WHERE research_project_id=%s GROUP BY status",(pid,)):
        counts.append({"kind":"eln",**r})
    timeline=rows(cur,"SELECT id,actor,event,entity_id,message,created_at FROM labspace.research_events WHERE project_id=%s ORDER BY id DESC LIMIT 50",(pid,))
    # Do not promise personal task counts: summary is based only on shared objects.
    next_steps=rows(cur,"""SELECT id,kind,title,state,due_date,assigned_to FROM labspace.research_objects
        WHERE project_id=%s AND kind IN ('action','milestone') AND state NOT IN ('done','archived')
        ORDER BY due_date NULLS LAST,created_at LIMIT 20""",(pid,))
    return {"project":p,"members":[{"member_id":p["user_id"],"role":"owner"},*members],
        "counts":counts,"timeline":timeline,"next_steps":next_steps}

def get_object(cur,pid,oid):
    obj=one(cur,"SELECT * FROM labspace.research_objects WHERE project_id=%s AND id=%s",(pid,oid))
    if not obj:raise HTTPException(404,"课题对象不存在")
    obj.pop("slot_key",None)
    return obj

def require_revision(obj,revision):
    if obj["revision"]!=revision:raise HTTPException(409,"记录已被修改，请刷新后再编辑")

def editable(p,obj):
    editor(p)
    if obj["state"] in READONLY_STATES or obj["kind"]=="sample" and obj["state"]=="stored":
        raise HTTPException(409,"此版本已确认/入库，请先按状态流转再调整")

def get_links(cur,pid,oid):
    return rows(cur,"""SELECT r.origin_id,r.target_id,r.relation,r.target_revision,
        t.kind,v.snapshot->>'title' AS title,t.code,t.revision AS current_revision FROM labspace.research_relations r
        JOIN labspace.research_objects t ON t.project_id=r.project_id AND t.id=r.target_id
        JOIN labspace.research_object_versions v ON (v.project_id,v.object_id,v.revision)=(r.project_id,r.target_id,r.target_revision)
        WHERE r.project_id=%s AND r.origin_id=%s ORDER BY r.created_at,r.target_id""",(pid,oid))

def snapshot(cur,pid,oid,actor,action,note=""):
    obj=get_object(cur,pid,oid)
    obj["links"]=get_links(cur,pid,oid)
    obj["files"]=file_refs(cur,pid,oid)
    obj["seeds"]=seed_refs(cur,pid,oid)
    if note:obj["transition_note"]=note
    cur.execute("""INSERT INTO labspace.research_object_versions(project_id,object_id,revision,actor,action,snapshot)
        VALUES(%s,%s,%s,%s,%s,%s)""",(pid,oid,obj["revision"],actor,action,serialized(obj)))
    event(cur,pid,actor,action,oid,obj["title"])
    return obj

def object_create(cur,pid,actor,p,b):
    editor(p);member_subject(cur,pid,p,b.assigned_to)
    payload=normalize(b.kind,b.payload)
    oid=uuid4().hex
    code=f"LS-{CATALOG[b.kind]['prefix']}-{oid[:16].upper()}"
    cur.execute("""INSERT INTO labspace.research_objects(id,project_id,kind,code,title,payload,state,owner,due_date,assigned_to)
        VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",(oid,pid,b.kind,code,b.title,Json(payload),CATALOG[b.kind]["initial"],actor,b.due_date,b.assigned_to))
    return snapshot(cur,pid,oid,actor,"object_created")

def object_edit(cur,pid,actor,p,oid,b):
    obj=get_object(cur,pid,oid);editable(p,obj);require_revision(obj,b.revision);member_subject(cur,pid,p,b.assigned_to)
    payload=normalize(obj["kind"],b.payload)
    cur.execute("""UPDATE labspace.research_objects SET title=%s,payload=%s,due_date=%s,assigned_to=%s,
        revision=revision+1,updated_at=now() WHERE project_id=%s AND id=%s""",
        (b.title,Json(payload),b.due_date,b.assigned_to,pid,oid))
    return snapshot(cur,pid,oid,actor,"object_edited")

def object_list(cur,pid,kind,q,offset,limit):
    # q used as parameter; '%' and '_' treated literally.
    pattern="%"+q.replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"
    args=(pid,kind,kind,pattern,pattern,pattern)
    cond="""project_id=%s AND (%s='' OR kind=%s)
        AND (title ILIKE %s OR code ILIKE %s OR payload::text ILIKE %s)"""
    total=one(cur,"SELECT count(*)::integer AS n FROM labspace.research_objects WHERE "+cond,args)["n"]
    items=rows(cur,"""SELECT id,project_id,kind,code,title,state,owner,revision,due_date,assigned_to,
        payload,updated_at,created_at FROM labspace.research_objects WHERE """+cond+" ORDER BY updated_at DESC,id LIMIT %s OFFSET %s",(*args,limit,offset))
    return {"items":items,"total":total}

def prior_actor(cur,pid,oid,rev):
    return one(cur,"""SELECT actor FROM labspace.research_object_versions
        WHERE project_id=%s AND object_id=%s AND revision=%s""",(pid,oid,rev))["actor"]

def transition(cur,pid,actor,p,oid,b):
    obj=get_object(cur,pid,oid)
    require_revision(obj,b.revision)
    current=obj["state"];target=b.state;kind=obj["kind"];data=obj["payload"]
    if target not in TRANSITIONS[kind].get(current,()):
        raise HTTPException(422,"不允许的状态流转")
    is_review=current=="submitted" and target in ("approved","accepted","draft","in_progress")
    if is_review:
        if p["role"] not in ("owner","reviewer") and not (kind=="handover" and actor==obj["assigned_to"] and target=="accepted"):raise HTTPException(403,"需要课题负责人或审阅员")
        if prior_actor(cur,pid,oid,obj["revision"])==actor or obj["owner"]==actor:raise HTTPException(409,"提交者不能审阅自己的版本")
        if target in ("draft","in_progress") and not b.note:raise HTTPException(422,"退回须填写原因")
        if p["status"]=="archived":raise HTTPException(409,"课题已归档")
    else:
        editor(p)
        if kind=="training" and target=="submitted" and actor!=obj["assigned_to"]:raise HTTPException(403,"培训记录须由指定受训人提交")
        if kind=="handover" and target=="submitted" and not obj["assigned_to"]:raise HTTPException(422,"请指定交接接收人")
    if kind=="action":
        from .workflows import guard_action
        guard_action(cur,pid,oid,target,current)
    if kind=="breeding" and target=="ready" and not seed_refs(cur,pid,oid):
        raise HTTPException(422,"确认前请关联原种子台账材料")
    links=get_links(cur,pid,oid)
    has=lambda k,r=None: any(x["kind"]==k and (r is None or r==x["relation"]) for x in links)
    if kind=="dataset" and target=="ready" and not (data.get("checksum") or data.get("accession")):
        raise HTTPException(422,"确认数据集前需登记校验值或可追溯登录号")
    if kind=="observation" and target=="ready" and not (has("sample","measures") or has("field_plot","measures")):
        raise HTTPException(422,"观察记录必须关联实测样本或地块")
    if kind=="training" and target=="submitted":
        if not (data.get("date") and data.get("assessment") and has("sop","uses")):raise HTTPException(422,"需要日期、考核和关联 SOP")
        if data.get("valid_until") and data["valid_until"]<data["date"]:raise HTTPException(422,"有效期须晚于培训日期")
        valid=one(cur,"""SELECT 1 FROM labspace.research_relations r
            JOIN labspace.research_object_versions v ON (v.project_id,v.object_id,v.revision)=(r.project_id,r.target_id,r.target_revision)
            WHERE r.project_id=%s AND r.origin_id=%s AND r.relation='uses' AND v.snapshot->>'kind'='sop' AND v.snapshot->>'state'='approved' LIMIT 1""",(pid,oid))
        if not valid:raise HTTPException(422,"培训须关联已经审阅的 SOP 版本")
    if kind=="sequencing" and target=="sent" and not (has("sample","uses") and data.get("sent") and data.get("order")):
        raise HTTPException(422,"请填写送样日期、订单编号并关联样本")
    if kind=="sequencing" and target=="received" and not (data.get("received") or b.note):
        raise HTTPException(422,"请记录实际接收日期或接收说明")
    if kind=="result" and target=="published" and not (data.get("identifier") or data.get("release_date")):
        raise HTTPException(422,"请记录正式发布标识或发布日期")
    if kind=="handover" and target=="accepted" and actor!=obj["assigned_to"]:
        raise HTTPException(403,"只有指定接收人能确认交接")
    slot=slot_key(kind,target,data)
    cur.execute("""UPDATE labspace.research_objects SET state=%s,slot_key=%s,reviewer=%s,revision=revision+1,updated_at=now()
        WHERE project_id=%s AND id=%s""",(target,slot,actor if is_review else None,pid,oid))
    action=f"state:{current}->{target}"
    result=snapshot(cur,pid,oid,actor,action,b.note)
    if b.note:event(cur,pid,actor,"state_note",oid,b.note)
    return result

def change_link(cur,pid,actor,p,oid,b,remove=False):
    obj=get_object(cur,pid,oid);editable(p,obj);require_revision(obj,b.revision)
    target=get_object(cur,pid,b.target_id)
    if target["id"]==oid or target["kind"] not in RELATIONS.get(obj["kind"],{}).get(b.relation,()):
        raise HTTPException(422,"对象关系类型不匹配")
    if not remove:
        if b.relation=="derived_from":
            cycle=one(cur,"""WITH RECURSIVE ancestors(id) AS (
                SELECT target_id FROM labspace.research_relations WHERE project_id=%s AND relation='derived_from' AND origin_id=%s
                UNION SELECT r.target_id FROM labspace.research_relations r JOIN ancestors a ON r.origin_id=a.id
                WHERE r.project_id=%s AND r.relation='derived_from')
                SELECT 1 FROM ancestors WHERE id=%s LIMIT 1""",(pid,b.target_id,pid,oid))
            if cycle:raise HTTPException(422,"来源关系不能形成循环")
        cur.execute("""INSERT INTO labspace.research_relations(project_id,origin_id,target_id,target_revision,relation,created_by)
            VALUES(%s,%s,%s,%s,%s,%s)""",(pid,oid,b.target_id,target["revision"],b.relation,actor))
    else:
        cur.execute("""DELETE FROM labspace.research_relations WHERE project_id=%s AND origin_id=%s AND target_id=%s AND relation=%s""",(pid,oid,b.target_id,b.relation))
        if cur.rowcount!=1:raise HTTPException(404,"关联已不存在")
    cur.execute("UPDATE labspace.research_objects SET revision=revision+1,updated_at=now() WHERE project_id=%s AND id=%s",(pid,oid))
    return snapshot(cur,pid,oid,actor,"link_removed" if remove else "link_added")

def file_refs(cur,pid,oid):
    return rows(cur,"SELECT file_id,source,path,byte_size,modified,added_by,added_at FROM labspace.research_file_refs WHERE project_id=%s AND object_id=%s ORDER BY added_at,file_id",(pid,oid))

def file_change(cur,pid,actor,p,oid,b,file=None):
    obj=get_object(cur,pid,oid);editable(p,obj);require_revision(obj,b.revision)
    if obj["kind"] not in ("sample","dataset","reference","sop","observation","sequencing","result","action","handover"):
        raise HTTPException(422,"此类记录不接受文件关联")
    if file is not None:
        cur.execute("""INSERT INTO labspace.research_file_refs(project_id,object_id,file_id,source,path,byte_size,modified,added_by)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s)""",(pid,oid,b.file_id,file["source"],file["path"],file["size"],file["modified"],actor))
    else:
        cur.execute("DELETE FROM labspace.research_file_refs WHERE project_id=%s AND object_id=%s AND file_id=%s",(pid,oid,b.file_id))
        if cur.rowcount!=1:raise HTTPException(404,"文件关联已不存在")
    cur.execute("UPDATE labspace.research_objects SET revision=revision+1,updated_at=now() WHERE project_id=%s AND id=%s",(pid,oid))
    return snapshot(cur,pid,oid,actor,"file_link_added" if file else "file_link_removed")

def search_hits(q:str,actor:str,limit:int=12):
    """Search caller-visible shared content only; return metadata, not private file contents."""
    from urllib.parse import urlencode
    q=q.strip()
    if not q:return []
    pattern="%"+q.replace("\\","\\\\").replace("%","\\%").replace("_","\\_")+"%"
    found=db.query("""WITH visible AS (
        SELECT p.id,p.name,p.description,p.updated_at FROM labspace.research_hubs h
        JOIN labspace.workbench_projects p ON p.id=h.project_id
        WHERE p.user_id=%s OR EXISTS(SELECT 1 FROM labspace.research_members m WHERE m.project_id=p.id AND m.member_id=%s)
    ), hits AS (
        SELECT v.id AS project_id,v.name AS project_name,''::text AS oid,'project'::text AS kind,''::text AS code,v.name AS title,v.updated_at
        FROM visible v WHERE v.name ILIKE %s OR v.description ILIKE %s
        UNION ALL SELECT v.id,v.name,o.id,o.kind,o.code,o.title,o.updated_at
        FROM visible v JOIN labspace.research_objects o ON o.project_id=v.id
        WHERE o.title ILIKE %s OR o.code ILIKE %s OR o.payload::text ILIKE %s
        UNION ALL SELECT v.id,v.name,e.id,'eln','',e.title,e.updated_at
        FROM visible v JOIN labspace.labops_eln_entries e ON e.research_project_id=v.id
        WHERE e.title ILIKE %s OR e.content::text ILIKE %s
    )
    SELECT * FROM hits ORDER BY (lower(title)=lower(%s)) DESC,updated_at DESC,oid LIMIT %s""",
        (actor,actor,pattern,pattern,pattern,pattern,pattern,pattern,pattern,q,min(limit,24)))
    hits=[]
    for r in found:
        params={"project":r["project_id"]}
        if r["kind"]=="eln":params.update(kind="eln",eln=r["oid"])
        elif r["kind"]!="project":params.update(kind=r["kind"],object=r["oid"])
        path="/research-hub?"+urlencode(params)
        hits.append({"title":r["title"],"url":path,"path":path,"content":r["project_name"]+(" · "+r["code"] if r["code"] else ""),
            "engine":"科研课题","category":"research","kind":"local","project_id":r["project_id"],"object_id":r["oid"],"object_kind":r["kind"]})
    return hits


def seed_refs(cur,pid,oid):
    return rows(cur,"SELECT seed_row_id,seed_table_id,label,material,batch,added_by,added_at FROM labspace.research_seed_refs WHERE project_id=%s AND object_id=%s ORDER BY added_at,seed_row_id",(pid,oid))

def seed_change(cur,pid,actor,p,oid,b,seed=None):
    obj=get_object(cur,pid,oid);editable(p,obj);require_revision(obj,b.revision)
    if obj["kind"] not in ("sample","breeding"):
        raise HTTPException(422,"只允许样本与种质记录关联原种子台账")
    if seed is not None:
        cur.execute("""INSERT INTO labspace.research_seed_refs(project_id,object_id,seed_row_id,seed_table_id,label,material,batch,added_by)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s)""",(pid,oid,b.row_id,seed["table_id"],seed["label"],seed["material"],seed["batch"],actor))
    else:
        cur.execute("DELETE FROM labspace.research_seed_refs WHERE project_id=%s AND object_id=%s AND seed_row_id=%s",(pid,oid,b.row_id))
        if cur.rowcount!=1:raise HTTPException(404,"种子关联已不存在")
    cur.execute("UPDATE labspace.research_objects SET revision=revision+1,updated_at=now() WHERE project_id=%s AND id=%s",(pid,oid))
    return snapshot(cur,pid,oid,actor,"seed_ref_added" if seed else "seed_ref_removed")
