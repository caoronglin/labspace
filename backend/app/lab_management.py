"""Operations transactions using the existing LabOps stock and reservation tables.

Never reads hosts, sends messages externally, or spends money. All state changes
serialize on the authoritative resource/stock/budget row and keep history.
"""
from __future__ import annotations
from datetime import date, datetime, timedelta, UTC
from decimal import Decimal, InvalidOperation
from uuid import uuid4
from typing import Any
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg2.extras import Json
from . import db, accounts
from .research_hub import store
from .security import has_role, require_csrf, require_user

from .features import require_operations

router=APIRouter(prefix="/api/lab-management",tags=["lab-management"],dependencies=[Depends(require_operations)])

def manager(user):return has_role(user,["lab-admin","lab-teacher"])
def require_manager(user):
    if not manager(user):raise HTTPException(403,"仅实验室老师或管理员可执行")

def text(value,label,limit=160,required=False):
    if value is None:value=""
    if not isinstance(value,str) or len(value)>limit or (required and not value.strip()):
        raise HTTPException(422,f"{label}格式或长度不正确")
    return value.strip()

def number(value,label="数量",*,positive=False,money=False):
    try:
        if isinstance(value,bool):raise InvalidOperation
        n=Decimal(str(value))
        if not n.is_finite() or n<0 or n>Decimal("9999999999") or (positive and n==0) or n.as_tuple().exponent<(-2 if money else -6):raise InvalidOperation
        return n
    except (InvalidOperation,ValueError):raise HTTPException(422,f"{label}必须是有效的{'正' if positive else '非负'}数值")

def day(value,label="日期"):
    if value in (None,""):return None
    try:return date.fromisoformat(value)
    except (TypeError,ValueError):raise HTTPException(422,f"{label}格式错误")

def lab_today():return datetime.now(ZoneInfo("Asia/Shanghai")).date()

def interval(start,end,max_days=1,*,future=True):
    try:
        a=datetime.fromisoformat(str(start).replace("Z","+00:00"));b=datetime.fromisoformat(str(end).replace("Z","+00:00"))
        if a.tzinfo is None or b.tzinfo is None:raise ValueError
        a,b=a.astimezone(UTC),b.astimezone(UTC)
    except ValueError as exc:raise HTTPException(422,"请提供带时区的有效开始、结束时间") from exc
    if b<=a or b-a>timedelta(days=max_days) or (future and a<=datetime.now(UTC)):
        raise HTTPException(422,f"请选择未来有效时段，最长 {max_days} 天")
    return a,b

def notice(cur,uid,key,category,title,body="",location=None):
    location=location or "/lab-management?tab="+{"booking":"resources","supply":"inventory&view=supplies","finance":"finance","duty":"schedule"}.get(category,"notices")
    cur.execute("""INSERT INTO labspace.lab_notices(user_id,event_key,category,title,body,location)
        VALUES(%s,%s,%s,%s,%s,%s) ON CONFLICT(user_id,event_key) DO NOTHING""",(uid,key,category,title,body,location))

def enabled_member(cur,pid,actor):
    if pid:
        p=store.project(cur,pid,actor);store.editor(p)
    return pid or None

def clean_resource_payload(payload):
    capacity=number(payload.get("capacity",1),"人数容量",positive=True)
    kind=text(payload.get("kind","instrument"),"资源类型",30,True)
    if capacity>1000 or capacity!=capacity.to_integral_value() or kind not in {"instrument","room","workstation","compute","other"}:
        raise HTTPException(422,"资源类型或容量不正确")
    active=payload.get("active",True);training=payload.get("requires_training",False);verified=payload.get("verified",True)
    if any(type(v) is not bool for v in (active,training,verified)):raise HTTPException(422,"资源设置格式错误")
    return (kind,text(payload.get("name"),"名称",160,True),text(payload.get("description"),"说明",2000),text(payload.get("location"),"位置",180),int(capacity),active,training,verified)

def resources(user):
    return {"canManage":manager(user),"items":db.query("""SELECT r.*,
      (SELECT count(*) FROM labspace.labops_bookings b WHERE b.resource_id=r.id AND b.status='approved' AND b.end_at>now()) AS upcoming,
      (SELECT valid_until FROM labspace.lab_resource_qualifications q WHERE q.resource_id=r.id AND q.user_id=%s) AS qualification_until,
      EXISTS(SELECT 1 FROM labspace.lab_resource_qualifications q WHERE q.resource_id=r.id AND q.user_id=%s AND (q.valid_until IS NULL OR q.valid_until>=(now() AT TIME ZONE 'Asia/Shanghai')::date)) AS qualified
      FROM labspace.labops_resources r WHERE r.active OR %s ORDER BY r.verified DESC,r.kind,r.name LIMIT 500""",(user["sub"],user["sub"],manager(user)))}

def resource_create(payload,user):
    require_manager(user);rid=uuid4().hex
    values=clean_resource_payload(payload)
    with store.transaction() as cur:
        cur.execute("""INSERT INTO labspace.labops_resources(id,owner,kind,name,description,location,capacity,active,requires_training,verified)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",(rid,user["sub"],*values))
    return {"id":rid}

def resource_row(cur,rid,user=None):
    r=store.one(cur,"SELECT * FROM labspace.labops_resources WHERE id=%s FOR UPDATE",(rid,))
    if not r:raise HTTPException(404,"资源不存在")
    if user is not None and not (manager(user) or r["owner"]==user["sub"]):raise HTTPException(403,"无资源管理权限")
    return r

@router.patch("/resources/{rid}")
def resource_update(rid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user)
    with store.transaction() as cur:
        r=resource_row(cur,rid,user)
        values=clean_resource_payload({**r,**payload})
        cur.execute("""UPDATE labspace.labops_resources SET kind=%s,name=%s,description=%s,location=%s,capacity=%s,active=%s,
            requires_training=%s,verified=%s,updated_at=now() WHERE id=%s""",(*values,rid))
        return store.one(cur,"SELECT * FROM labspace.labops_resources WHERE id=%s",(rid,))

def booking_conflict(cur,rid,a,b,*,exclude=None):
    return store.one(cur,"""SELECT 1 FROM labspace.labops_bookings WHERE resource_id=%s AND status IN ('pending','approved')
        AND start_at<%s AND end_at>%s AND (%s::text IS NULL OR id<>%s) LIMIT 1""",(rid,b,a,exclude,exclude))

def maintenance_conflict(cur,rid,a,b):
    return store.one(cur,"""SELECT 1 FROM labspace.lab_resource_maintenance WHERE resource_id=%s AND state='scheduled'
        AND start_at<%s AND end_at>%s LIMIT 1""",(rid,b,a))

def qualification(cur,rid,uid,required,end_at):
    if required and not store.one(cur,"""SELECT 1 FROM labspace.lab_resource_qualifications
        WHERE resource_id=%s AND user_id=%s AND (valid_until IS NULL OR valid_until>=%s)""",(rid,uid,end_at.astimezone(ZoneInfo('Asia/Shanghai')).date())):
        raise HTTPException(403,"这台资源需要有效培训资格，请联系管理员")

def booking_create(payload,user):
    a,b=interval(payload.get("start_at"),payload.get("end_at"));actor=user["sub"]
    purpose=text(payload.get("purpose"),"预约事由",1000,True);rid=text(payload.get("resource_id"),"资源",100,True);bid=uuid4().hex
    with store.transaction() as cur:
        pid=enabled_member(cur,text(payload.get("research_project_id"),"课题",100),actor)
        r=resource_row(cur,rid)
        if not r["active"] or not r["verified"]:raise HTTPException(409,"资源尚未确认或已停用，暂不能预约")
        qualification(cur,rid,actor,r["requires_training"],b)
        if booking_conflict(cur,rid,a,b) or maintenance_conflict(cur,rid,a,b):raise HTTPException(409,"该时段已预约或维护，请重新选择")
        # Exclusive booking even for rooms with several attendee seats.
        status="approved" if manager(user) or actor==r["owner"] else "pending"
        cur.execute("""INSERT INTO labspace.labops_bookings(id,resource_id,owner,start_at,end_at,purpose,status,approver,decided_at,research_project_id)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s,CASE WHEN %s='approved' THEN now() END,%s)""",
            (bid,rid,actor,a,b,purpose,status,actor if status=="approved" else None,status,pid))
        notice(cur,actor,"booking:"+bid+":created","booking","预约已登记",r["name"]+" · "+("已确认" if status=="approved" else "等待器材管理员审批"))
    return {"id":bid,"status":status}

def booking_rows(user,resource="",start=None,end=None,limit=300):
    if bool(start)!=bool(end):raise HTTPException(422,"必须同时提供开始和结束时间")
    a,b=interval(start,end,max_days=370,future=False) if start else (datetime.now(UTC)-timedelta(days=30),datetime.now(UTC)+timedelta(days=180))
    result=db.query("""SELECT b.*,r.name AS resource_name,r.location,r.owner AS resource_owner
        FROM labspace.labops_bookings b JOIN labspace.labops_resources r ON r.id=b.resource_id
        WHERE (%s='' OR b.resource_id=%s) AND b.start_at<%s AND b.end_at>%s
        ORDER BY b.start_at,b.id LIMIT %s""",(resource,resource,b,a,limit))
    for row in result:
        full=manager(user) or user["sub"] in (row["owner"],row["resource_owner"])
        row["canManage"]=manager(user) or user["sub"]==row["resource_owner"]
        row["mine"]=row["owner"]==user["sub"]
        if not full:
            # Shared availability; private reason and person are not exposed.
            for k in ("owner","approver","feedback","purpose","research_project_id","resource_owner"):row.pop(k,None)
        else:row.pop("resource_owner",None)
    return {"items":result,"canApprove":manager(user)}

def booking_decide(bid,payload,user):
    decision=payload.get("decision")
    if decision not in ("approved","rejected"):raise HTTPException(422,"不支持的预约审批状态")
    feedback=text(payload.get("feedback"),"审批说明",1200)
    with store.transaction() as cur:
        row=store.one(cur,"SELECT * FROM labspace.labops_bookings WHERE id=%s",(bid,))
        if not row:raise HTTPException(404,"预约不存在")
        r=resource_row(cur,row["resource_id"],user)
        row=store.one(cur,"SELECT * FROM labspace.labops_bookings WHERE id=%s FOR UPDATE",(bid,))
        if row["status"]!="pending":raise HTTPException(409,"只能审批待处理预约")
        if decision=="approved":
            if not r["active"] or not r["verified"] or row["start_at"]<=datetime.now(UTC):raise HTTPException(409,"该预约已过期或资源不可用")
            qualification(cur,r["id"],row["owner"],r["requires_training"],row["end_at"])
            if booking_conflict(cur,r["id"],row["start_at"],row["end_at"],exclude=bid) or maintenance_conflict(cur,r["id"],row["start_at"],row["end_at"]):raise HTTPException(409,"该时段存在冲突")
        cur.execute("UPDATE labspace.labops_bookings SET status=%s,approver=%s,feedback=%s,decided_at=now() WHERE id=%s",(decision,user["sub"],feedback,bid))
        notice(cur,row["owner"],f"booking:{bid}:{decision}","booking","预约已审批",r["name"]+" · "+("已通过" if decision=="approved" else "未通过"))
    return {"ok":True,"status":decision}

def booking_cancel(bid,user):
    with store.transaction() as cur:
        row=store.one(cur,"SELECT * FROM labspace.labops_bookings WHERE id=%s",(bid,))
        if not row:raise HTTPException(404,"预约不存在")
        r=resource_row(cur,row["resource_id"])
        row=store.one(cur,"SELECT * FROM labspace.labops_bookings WHERE id=%s FOR UPDATE",(bid,))
        if user["sub"] not in (row["owner"],r["owner"]) and not manager(user):raise HTTPException(403,"不能取消他人预约")
        if row["status"] not in ("pending","approved") or row["end_at"]<=datetime.now(UTC):raise HTTPException(409,"不能取消已经结束的预约")
        cur.execute("UPDATE labspace.labops_bookings SET status='cancelled',decided_at=now() WHERE id=%s",(bid,))
        notice(cur,row["owner"],f"booking:{bid}:cancelled","booking","预约已取消",r["name"])
    return {"ok":True}

@router.get("/resources/{rid}/maintenance")
def list_maintenance(rid:str,user:dict=Depends(require_user)):
    r=db.query("SELECT owner FROM labspace.labops_resources WHERE id=%s",(rid,))
    if not r:raise HTTPException(404,"资源不存在")
    rows=db.query("""SELECT id,resource_id,start_at,end_at,state,reason,owner,updated_at FROM labspace.lab_resource_maintenance
       WHERE resource_id=%s ORDER BY start_at DESC LIMIT 100""",(rid,))
    if not manager(user) and r[0]["owner"]!=user["sub"]:
        for row in rows:row.pop("owner",None)
    return {"items":rows}

@router.post("/resources/{rid}/maintenance")
def add_maintenance(rid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user);a,b=interval(payload.get("start_at"),payload.get("end_at"),30)
    reason=text(payload.get("reason"),"维护原因",1000,True);mid=uuid4().hex
    with store.transaction() as cur:
        resource_row(cur,rid,user)
        if booking_conflict(cur,rid,a,b) or maintenance_conflict(cur,rid,a,b):raise HTTPException(409,"与现有预约或维护时段冲突，不能覆盖")
        cur.execute("""INSERT INTO labspace.lab_resource_maintenance(id,resource_id,start_at,end_at,reason,owner)
            VALUES(%s,%s,%s,%s,%s,%s)""",(mid,rid,a,b,reason,user["sub"]))
    return {"id":mid}

@router.post("/resources/{rid}/maintenance/{mid}/state")
def finish_maintenance(rid:str,mid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user);s=payload.get("state")
    if s not in ("completed","cancelled"):raise HTTPException(422,"维护状态错误")
    with store.transaction() as cur:
        resource_row(cur,rid,user)
        r=store.one(cur,"SELECT * FROM labspace.lab_resource_maintenance WHERE resource_id=%s AND id=%s",(rid,mid))
        if not r:raise HTTPException(404,"维护记录不存在")
        if r["state"]!="scheduled":raise HTTPException(409,"维护时段已经关闭")
        if s=="completed" and r["start_at"]>datetime.now(UTC):raise HTTPException(409,"未来维护不能标为已完成")
        cur.execute("UPDATE labspace.lab_resource_maintenance SET state=%s,updated_at=now() WHERE id=%s",(s,mid))
    return {"ok":True}

def person_exists(uid):
    if not uid or not any(p["id"]==uid for p in accounts.directory()):raise HTTPException(422,"没有找到启用的实验室账号")

@router.get("/resources/{rid}/qualifications")
def qualifications(rid:str,user:dict=Depends(require_user)):
    require_manager(user)
    return {"items":db.query("SELECT * FROM labspace.lab_resource_qualifications WHERE resource_id=%s ORDER BY verified_at DESC",(rid,))}

@router.put("/resources/{rid}/qualifications/{uid}")
def grant_qualification(rid:str,uid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user);person_exists(uid)
    evidence=text(payload.get("evidence"),"资格核验依据",1000,True);until=day(payload.get("valid_until"),"有效期")
    if until and until<lab_today():raise HTTPException(422,"资格有效期不能已过")
    with store.transaction() as cur:
        r=resource_row(cur,rid,user)
        cur.execute("""INSERT INTO labspace.lab_resource_qualifications(resource_id,user_id,valid_until,evidence,verifier)
            VALUES(%s,%s,%s,%s,%s) ON CONFLICT(resource_id,user_id)
            DO UPDATE SET valid_until=excluded.valid_until,evidence=excluded.evidence,verifier=excluded.verifier,verified_at=now()""",
            (rid,uid,until,evidence,user["sub"]))
        notice(cur,uid,f"qualification:{rid}:{uuid4().hex}","booking","仪器资格已更新",r["name"])
    return {"ok":True}

@router.delete("/resources/{rid}/qualifications/{uid}")
def revoke_qualification(rid:str,uid:str,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user)
    with store.transaction() as cur:
        r=resource_row(cur,rid,user)
        cur.execute("DELETE FROM labspace.lab_resource_qualifications WHERE resource_id=%s AND user_id=%s",(rid,uid))
        # Do not silently cancel historical appointments; revoke future approval.
        if cur.rowcount:
            future=store.rows(cur,"SELECT id FROM labspace.labops_bookings WHERE resource_id=%s AND owner=%s AND status IN ('approved','pending') AND start_at>now()",(rid,uid))
            for b in future:
                # Reservation relinquished explicitly by manager revoking required qualification.
                if r["requires_training"]:
                    cur.execute("UPDATE labspace.labops_bookings SET status='cancelled',feedback='仪器资格已撤回',decided_at=now() WHERE id=%s",(b["id"],))
                    notice(cur,uid,f"booking:{b['id']}:qualification_revoked","booking","预约资格已撤回",r["name"])
    return {"ok":True}

def stock_row(cur,iid,user=None):
    r=store.one(cur,"SELECT * FROM labspace.labops_inventory_items WHERE id=%s FOR UPDATE",(iid,))
    if not r:raise HTTPException(404,"库存条目不存在")
    if user is not None and user["sub"]!=r["owner"] and not manager(user):raise HTTPException(403,"请提交领用申请，不能直接改共享库存")
    return r

def stock_delta(cur,r,delta,kind,reason,actor,operator):
    if delta<0 and r["quantity"]+delta<0:raise HTTPException(409,"库存不足")
    if r["quantity"]+delta<0:raise HTTPException(409,"调整后库存仍不足")
    if delta<0 and kind=="out" and r["expires_on"] and r["expires_on"]<lab_today():raise HTTPException(409,"该批库存已过有效期，不能继续发放")
    cur.execute("""INSERT INTO labspace.labops_inventory_tx(item_id,owner,delta,kind,reason,operator)
        VALUES(%s,%s,%s,%s,%s,%s)""",(r["id"],actor,delta,kind,reason,operator))
    cur.execute("UPDATE labspace.labops_inventory_items SET quantity=quantity+%s,updated_at=now() WHERE id=%s",(delta,r["id"]))

def inventory_create(payload,user):
    require_manager(user);iid=uuid4().hex
    kind=text(payload.get("kind","consumable"),"物品类别",30,True)
    code=text(payload.get("code") or "I-"+iid[:16].upper(),"编号",120,True)
    qty=number(payload.get("quantity",0));low=number(payload.get("low_threshold",0),"预警阈值")
    meta=payload.get("metadata",{})
    if not isinstance(meta,dict) or len(str(meta))>6000:raise HTTPException(422,"元数据无效")
    with store.transaction() as cur:
        cur.execute("""INSERT INTO labspace.labops_inventory_items(id,owner,kind,name,code,location,quantity,unit,low_threshold,metadata,notes,batch,expires_on)
        VALUES(%s,%s,%s,%s,%s,%s,0,%s,%s,%s,%s,%s,%s)""",(iid,user["sub"],kind,text(payload.get("name"),"名称",160,True),code,
            text(payload.get("location"),"位置",200),text(payload.get("unit") or "份","单位",30,True),low,Json(meta),text(payload.get("notes"),"说明",2000),
            text(payload.get("batch"),"批次",120),day(payload.get("expires_on"),"有效期")))
        r=stock_row(cur,iid)
        if qty:stock_delta(cur,r,qty,"in","初始入库",user["sub"],user.get("name") or user["sub"])
        return stock_row(cur,iid)

def inventory_update(iid,payload,user):
    with store.transaction() as cur:
        r=stock_row(cur,iid,user)
        # Quantity is never replaced without the corresponding signed ledger transaction.
        if "quantity" in payload:
            target=number(payload["quantity"])
            delta=target-r["quantity"]
            if delta:stock_delta(cur,r,delta,"adjust",text(payload.get("reason"),"库存调整原因",1000,True),user["sub"],user.get("name") or user["sub"])
        if "unit" in payload and payload["unit"]!=r["unit"] and store.one(cur,"SELECT 1 FROM labspace.labops_inventory_tx WHERE item_id=%s LIMIT 1",(iid,)):
            raise HTTPException(409,"已有流水的计量单位不能更改，请创建新物品")
        if "batch" in payload and r["batch"] and payload["batch"]!=r["batch"]:
            raise HTTPException(409,"原批次不可替换，请另建批次台账")
        fields=[];args=[]
        for k,l,n in (("name","名称",160),("location","位置",200),("unit","单位",30),("kind","物品类别",30),("notes","说明",2000),("batch","批次",120)):
            if k in payload:fields.append(k+"=%s");args.append(text(payload[k],l,n,k in ("name","unit","kind")))
        if "expires_on" in payload:fields.append("expires_on=%s");args.append(day(payload["expires_on"]))
        if "low_threshold" in payload:fields.append("low_threshold=%s");args.append(number(payload["low_threshold"],"预警阈值"))
        if "metadata" in payload:
            if not isinstance(payload["metadata"],dict) or len(str(payload["metadata"]))>6000:raise HTTPException(422,"元数据无效")
            fields.append("metadata=%s");args.append(Json(payload["metadata"]))
        if fields:cur.execute("UPDATE labspace.labops_inventory_items SET "+",".join(fields)+",updated_at=now() WHERE id=%s",(*args,iid))
        return stock_row(cur,iid)

def inventory_tx(iid,payload,user):
    kind=payload.get("kind","out")
    if kind not in ("in","out","loss","adjust"):raise HTTPException(422,"出入库类型无效")
    raw=payload.get("delta",0)
    if kind=="adjust":
        try:sign=-1 if Decimal(str(raw))<0 else 1;qty=number(abs(Decimal(str(raw))),positive=True)
        except InvalidOperation as exc:raise HTTPException(422,"库存调整数量无效") from exc
    else:
        try:qty=number(abs(Decimal(str(raw))),positive=True)
        except InvalidOperation as exc:raise HTTPException(422,"库存数量无效") from exc
        sign=-1 if kind in ("out","loss") else 1
    reason=text(payload.get("reason"),"出入库原因",1000,True)
    with store.transaction() as cur:
        r=stock_row(cur,iid,user);stock_delta(cur,r,qty*sign,kind,reason,user["sub"],user.get("name") or user["sub"])
        return stock_row(cur,iid)

def supply_create(payload,user):
    qty=number(payload.get("quantity",1),"申领数量",positive=True);sid=uuid4().hex;actor=user["sub"]
    reason=text(payload.get("reason"),"申领用途",1000,True)
    with store.transaction() as cur:
        pid=enabled_member(cur,text(payload.get("research_project_id"),"课题",100),actor)
        item=stock_row(cur,text(payload.get("item_id"),"物品",100,True))
        if item["expires_on"] and item["expires_on"]<lab_today():raise HTTPException(409,"该批库存已过有效期")
        cur.execute("""INSERT INTO labspace.labops_supply_requests(id,item_id,owner,quantity,reason,research_project_id)
           VALUES(%s,%s,%s,%s,%s,%s)""",(sid,item["id"],actor,qty,reason,pid))
        notice(cur,actor,"supply:"+sid+":created","supply","领用申请已登记",item["name"])
    return {"id":sid,"status":"pending"}

def supply_decide(sid,payload,user):
    require_manager(user);decision=payload.get("decision")
    if decision not in ("approved","rejected"):raise HTTPException(422,"申领审批状态无效")
    actor=user["sub"]
    with store.transaction() as cur:
        row=store.one(cur,"SELECT * FROM labspace.labops_supply_requests WHERE id=%s",(sid,))
        if not row:raise HTTPException(404,"领用申请不存在")
        item=stock_row(cur,row["item_id"])
        row=store.one(cur,"SELECT * FROM labspace.labops_supply_requests WHERE id=%s FOR UPDATE",(sid,))
        if row["status"]!="pending":raise HTTPException(409,"该申请已经处理")
        if row["owner"]==actor:raise HTTPException(409,"请由另一位管理员审批本人申请")
        if decision=="approved":stock_delta(cur,item,-row["quantity"],"out","申领 "+sid,row["owner"],user.get("name") or actor)
        cur.execute("""UPDATE labspace.labops_supply_requests SET status=%s,approver=%s,feedback=%s,decided_at=now()
            WHERE id=%s""",(decision,actor,text(payload.get("feedback"),"审批意见",1200),sid))
        notice(cur,row["owner"],f"supply:{sid}:{decision}","supply","领用申请已审批",item["name"]+" · "+("通过" if decision=="approved" else "未通过"))
    return {"ok":True,"status":decision}

def supply_list(user):
    return {"canApprove":manager(user),"items":db.query("""SELECT s.*,i.name AS item_name,i.code,i.unit,i.quantity::float8 AS stock
      FROM labspace.labops_supply_requests s LEFT JOIN labspace.labops_inventory_items i ON i.id=s.item_id
      WHERE s.owner=%s OR %s ORDER BY s.created_at DESC LIMIT 300""",(user["sub"],manager(user)))}

# Financial records allocate and record money only; no payment integrations.
def budget_row(cur,bid):
    b=store.one(cur,"SELECT * FROM labspace.lab_budget_accounts WHERE id=%s FOR UPDATE",(bid,))
    if not b:raise HTTPException(404,"经费账户不存在")
    return b

def budget_access(cur,b,user):
    if b["project_id"] and not manager(user):
        store.project(cur,b["project_id"],user["sub"])

@router.get("/budgets")
def budgets(user:dict=Depends(require_user)):
    actor=user["sub"];can_manage=manager(user)
    data=db.query("""SELECT a.*,COALESCE((SELECT SUM(amount) FROM labspace.lab_procurement_requests r
        WHERE r.budget_id=a.id AND r.state IN ('approved','recorded')),0) AS committed,
        COALESCE((SELECT SUM(amount) FROM labspace.lab_procurement_requests r WHERE r.budget_id=a.id AND r.state='recorded'),0) AS recorded
        FROM labspace.lab_budget_accounts a WHERE (%s OR a.active) AND
        (%s OR a.project_id IS NULL OR EXISTS(SELECT 1 FROM labspace.workbench_projects p WHERE p.id=a.project_id AND p.user_id=%s)
        OR EXISTS(SELECT 1 FROM labspace.research_members m WHERE m.project_id=a.project_id AND m.member_id=%s))
        ORDER BY a.fiscal_year DESC,a.name LIMIT 300""",(can_manage,can_manage,actor,actor))
    if not can_manage:
        for b in data:
            for k in ("ceiling","committed","recorded","owner"):b.pop(k,None)
    return {"items":data,"canManage":can_manage}

@router.post("/budgets")
def create_budget(payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user);fiscal=payload.get("fiscal_year",lab_today().year)
    if type(fiscal) is not int or not 2000<=fiscal<=2200:raise HTTPException(422,"财务年度无效")
    uid=user["sub"];bid=uuid4().hex
    with store.transaction() as cur:
        pid=text(payload.get("project_id"),"课题",100) or None
        if pid:store.project(cur,pid,uid)
        cur.execute("""INSERT INTO labspace.lab_budget_accounts(id,name,project_id,ceiling,fiscal_year,owner)
            VALUES(%s,%s,%s,%s,%s,%s)""",(bid,text(payload.get("name"),"经费账户",160,True),pid,number(payload.get("ceiling"),"预算金额",money=True),fiscal,uid))
    return {"id":bid}

@router.patch("/budgets/{bid}")
def budget_update(bid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user)
    with store.transaction() as cur:
        b=budget_row(cur,bid)
        ceiling=number(payload.get("ceiling",b["ceiling"]),"预算金额",money=True)
        spent=store.one(cur,"SELECT COALESCE(SUM(amount),0) AS n FROM labspace.lab_procurement_requests WHERE budget_id=%s AND state IN ('approved','recorded')",(bid,))["n"]
        if ceiling<spent:raise HTTPException(409,"预算不能低于已经承诺或入账金额")
        active=payload.get("active",b["active"])
        if type(active) is not bool:raise HTTPException(422,"账户状态无效")
        cur.execute("UPDATE labspace.lab_budget_accounts SET ceiling=%s,active=%s,name=%s WHERE id=%s",(ceiling,active,text(payload.get("name",b["name"]),"名称",160,True),bid))
    return {"ok":True}

@router.get("/procurements")
def procurements(user:dict=Depends(require_user)):
    return {"canManage":manager(user),"items":db.query("""SELECT r.*,b.name AS budget_name,b.project_id FROM labspace.lab_procurement_requests r
        JOIN labspace.lab_budget_accounts b ON b.id=r.budget_id WHERE r.owner=%s OR %s
        ORDER BY r.created_at DESC LIMIT 300""",(user["sub"],manager(user)))}

@router.post("/procurements")
def request_purchase(payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    actor=user["sub"];bid=text(payload.get("budget_id"),"预算账户",100,True);rid=uuid4().hex
    request_type=payload.get("request_type","purchase")
    if request_type not in ("purchase","reimbursement"):raise HTTPException(422,"申请类别无效")
    with store.transaction() as cur:
        b=budget_row(cur,bid);budget_access(cur,b,user)
        if not b["active"]:raise HTTPException(409,"预算账户已停用")
        cur.execute("""INSERT INTO labspace.lab_procurement_requests(id,budget_id,owner,title,purpose,amount,due_date,request_type)
            VALUES(%s,%s,%s,%s,%s,%s,%s,%s)""",(rid,bid,actor,text(payload.get("title"),"采购项目",160,True),
            text(payload.get("purpose"),"采购用途",2000,True),number(payload.get("amount"),"申请金额（元）",positive=True,money=True),day(payload.get("due_date")),request_type))
        notice(cur,actor,"procure:"+rid+":created","finance",("报销" if request_type=="reimbursement" else "采购")+"申请已登记",b["name"])
    return {"id":rid}

@router.post("/procurements/{rid}/state")
def purchase_state(rid:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    target=payload.get("state");actor=user["sub"]
    with store.transaction() as cur:
        r=store.one(cur,"SELECT * FROM labspace.lab_procurement_requests WHERE id=%s",(rid,))
        if not r or (r["owner"]!=actor and not manager(user)):raise HTTPException(404,"采购申请不存在")
        b=budget_row(cur,r["budget_id"])
        r=store.one(cur,"SELECT * FROM labspace.lab_procurement_requests WHERE id=%s FOR UPDATE",(rid,))
        is_approval=target in ("approved","rejected") and r["state"]=="pending"
        if is_approval:
            require_manager(user)
            if r["owner"]==actor:raise HTTPException(409,"必须由另一位老师或管理员审批")
            if target=="approved":
                if not b["active"]:raise HTTPException(409,"预算已停止使用")
                committed=store.one(cur,"SELECT COALESCE(SUM(amount),0) AS n FROM labspace.lab_procurement_requests WHERE budget_id=%s AND state IN ('approved','recorded')",(b["id"],))["n"]
                if committed+r["amount"]>b["ceiling"]:raise HTTPException(409,"可用预算不足，不能批准")
        elif target=="recorded" and r["state"]=="approved":
            require_manager(user);text(payload.get("invoice_ref"),"账目或凭证编号",160,True)
        elif target=="cancelled" and r["state"] in ("pending","approved"):
            if r["state"]=="approved":require_manager(user)
        else:raise HTTPException(409,"不允许的采购状态变化")
        feedback=text(payload.get("feedback"),"处理说明",1500)
        if target in ("rejected","cancelled") and not feedback:raise HTTPException(422,"必须提供处理原因")
        invoice=text(payload.get("invoice_ref"),"凭证编号",160) if target=="recorded" else r["invoice_ref"]
        cur.execute("""UPDATE labspace.lab_procurement_requests SET state=%s,approver=%s,feedback=%s,invoice_ref=%s,updated_at=now()
            WHERE id=%s""",(target,actor if is_approval else r["approver"],feedback,invoice,rid))
        status_label={"approved":"已批准","rejected":"未批准","recorded":"已登记凭证","cancelled":"已撤回"}
        notice(cur,r["owner"],f"procure:{rid}:{target}","finance",("报销" if r["request_type"]=="reimbursement" else "采购")+"申请"+status_label[target],r["title"])
    return {"ok":True,"state":target}

@router.get("/duties")
def duties(user:dict=Depends(require_user)):
    return {"canManage":manager(user),"items":db.query("""SELECT * FROM labspace.lab_duties WHERE assigned_to=%s OR %s
        ORDER BY due_date,created_at DESC LIMIT 300""",(user["sub"],manager(user)))}

@router.post("/duties")
def create_duty(payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    require_manager(user);uid=text(payload.get("assigned_to"),"负责人",200,True);person_exists(uid)
    category=payload.get("category")
    if category not in ("cleaning","safety","equipment","onboarding","other"):raise HTTPException(422,"事务分类错误")
    due=day(payload.get("due_date"))
    if due is None:raise HTTPException(422,"请填写截止日期")
    ident=uuid4().hex;title=text(payload.get("title"),"事务名称",160,True)
    with store.transaction() as cur:
        cur.execute("""INSERT INTO labspace.lab_duties(id,title,category,assigned_to,issuer,due_date,description)
            VALUES(%s,%s,%s,%s,%s,%s,%s)""",(ident,title,category,uid,user["sub"],due,text(payload.get("description"),"要求",2000)))
        notice(cur,uid,"duty:"+ident+":created","duty","收到实验室事务",title)
    return {"id":ident}

@router.post("/duties/{did}/state")
def duty_state(did:str,payload:dict,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    target=payload.get("state");actor=user["sub"]
    with store.transaction() as cur:
        row=store.one(cur,"SELECT * FROM labspace.lab_duties WHERE id=%s FOR UPDATE",(did,))
        if not row or (actor!=row["assigned_to"] and not manager(user)):raise HTTPException(404,"事务不存在")
        if target=="done" and row["state"]=="open":
            pass
        elif target in ("open","cancelled") and manager(user) and row["state"]!=target:
            pass
        else:raise HTTPException(409,"不能变更当前事务状态")
        feedback=text(payload.get("feedback"),"处理反馈",1500,target in ("done","cancelled"))
        cur.execute("UPDATE labspace.lab_duties SET state=%s,feedback=%s,updated_at=now() WHERE id=%s",(target,feedback,did))
        notice(cur,row["issuer"] if target=="done" else row["assigned_to"],f"duty:{did}:{uuid4().hex}","duty","事务状态已更新",row["title"])
    return {"ok":True}

@router.get("/notices")
def notices(user:dict=Depends(require_user)):
    return {"items":db.query("SELECT * FROM labspace.lab_notices WHERE user_id=%s ORDER BY id DESC LIMIT 100",(user["sub"],)),
            "unread":db.query("SELECT count(*)::integer AS n FROM labspace.lab_notices WHERE user_id=%s AND read_at IS NULL",(user["sub"],))[0]["n"]}

@router.post("/notices/{nid}/read")
def read_notice(nid:int,user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    db.execute("UPDATE labspace.lab_notices SET read_at=COALESCE(read_at,now()) WHERE id=%s AND user_id=%s",(nid,user["sub"]))
    return {"ok":True}

@router.post("/notices/read-all")
def read_all_notices(user:dict=Depends(require_user),csrf:None=Depends(require_csrf)):
    db.execute("UPDATE labspace.lab_notices SET read_at=now() WHERE user_id=%s AND read_at IS NULL",(user["sub"],))
    return {"ok":True}

@router.get("/calendar")
def calendar(start:date,end:date,user:dict=Depends(require_user)):
    if end<start or (end-start).days>100:raise HTTPException(422,"日历区间不能超过 100 天")
    uid=user["sub"];zone=ZoneInfo("Asia/Shanghai")
    a=datetime.combine(start,datetime.min.time(),zone);b=datetime.combine(end+timedelta(days=1),datetime.min.time(),zone)
    booking=db.query("""SELECT b.id,r.name,b.start_at,b.end_at,b.status FROM labspace.labops_bookings b
        JOIN labspace.labops_resources r ON b.resource_id=r.id
        WHERE b.start_at<%s AND b.end_at>%s AND b.status IN ('pending','approved') AND (b.owner=%s OR %s) ORDER BY b.start_at LIMIT 300""",(b,a,uid,manager(user)))
    project_events=db.query("""SELECT o.id,o.project_id,o.kind,o.title,o.due_date,o.state FROM labspace.research_objects o
        JOIN labspace.workbench_projects p ON p.id=o.project_id WHERE o.due_date BETWEEN %s AND %s
        AND o.state NOT IN ('archived','done') AND (p.user_id=%s OR EXISTS(SELECT 1 FROM labspace.research_members m
        WHERE m.project_id=p.id AND m.member_id=%s)) ORDER BY o.due_date LIMIT 300""",(start,end,uid,uid))
    personal=db.query("""SELECT id,title,due_date,status FROM labspace.workbench_items
        WHERE user_id=%s AND due_date BETWEEN %s AND %s AND status NOT IN ('done','archived') ORDER BY due_date LIMIT 300""",(uid,start,end))
    tasks=db.query("SELECT id,title,due_date,state FROM labspace.lab_duties WHERE assigned_to=%s AND due_date BETWEEN %s AND %s AND state='open' ORDER BY due_date LIMIT 300",(uid,start,end))
    return {"bookings":booking,"research":project_events,"personal":personal,"duties":tasks,"start":start,"end":end,
            "truncated":any(len(v)>=300 for v in (booking,project_events,personal,tasks))}
