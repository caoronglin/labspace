"""Strict domain contracts shared with the frontend through /catalog."""
from __future__ import annotations
from datetime import date
from typing import Any, Literal
import math
import re
from pydantic import BaseModel, ConfigDict, Field, field_validator
from fastapi import HTTPException

Kind = Literal["sample","dataset","reference","sop","training","field_plot","observation","sequencing","result","milestone","action","handover","workflow","breeding"]
Role = Literal["viewer","editor","reviewer"]
Relation = Literal["derived_from","uses","measures","fulfills","contains"]

def field(key: str, label: str, *, required=False, mode="text", choices=(), unit=""):
    return {"key": key, "label": label, "required": required, "mode":mode, "choices":list(choices), "unit":unit}

# Runtime contracts are fixed, not arbitrary user-defined SQL or JSON field names.
CATALOG: dict[str, dict[str,Any]] = {
    "sample": {"label":"样本","group":"实验与样本","prefix":"SA","initial":"registered","fields":[
        field("material","材料/样本类型",required=True), field("origin","来源/采集标识",required=True),field("collected","采集日期",mode="date"),
        field("batch","批次"),field("quantity","数量",mode="number"),field("unit","单位"),field("slot","存放位置（设备/盒/格）"),
        field("condition","保存状态"),field("notes","备注",mode="long")]},
    "dataset":{"label":"数据集","group":"数据与计算","prefix":"DS","initial":"draft","fields":[
        field("modality","组学类别",mode="select",required=True,choices=("基因组","转录组","表观组","蛋白组","代谢组","单细胞","表型","多组学","其他")),
        field("accession","登录号/内部标识"),field("format","文件格式",required=True),field("version","数据版本",required=True),
        field("checksum","声明的 SHA-256（选填）",mode="sha256"),field("origin","来源与采集标准",mode="long",required=True),field("notes","分析/使用说明",mode="long")]},
    "reference":{"label":"参考版本","group":"数据与计算","prefix":"RF","initial":"draft","fields":[
        field("organism","物种",required=True),field("assembly","组装版本/登录号",required=True),field("annotation","注释版本"),
        field("origin","发布来源",required=True),field("checksum","SHA-256",mode="sha256"),field("notes","适用范围",mode="long")]},
    "sop":{"label":"SOP","group":"教学与知识","prefix":"SP","initial":"draft","fields":[
        field("version","版本标识",required=True),field("scope","适用范围",required=True),field("summary","规范与检查事项",mode="long",required=True),field("risk","注意事项/资质要求",mode="long")]},
    "training":{"label":"培训记录","group":"教学与知识","prefix":"TR","initial":"planned","fields":[
        field("date","培训日期",mode="date"),field("assessment","考核记录",mode="long"),field("valid_until","有效期至",mode="date")]},
    "field_plot":{"label":"田间地块","group":"实验与样本","prefix":"FP","initial":"active","fields":[
        field("site","地点/试验站",required=True),field("season","年度与季节",required=True),field("block","区组/编号",required=True),
        field("area","面积",mode="number",unit="m²"),field("notes","环境、布局与备注",mode="long")]},
    "observation":{"label":"观察与表型","group":"实验与样本","prefix":"OB","initial":"draft","fields":[
        field("date","记录日期",mode="date",required=True),field("trait","性状或环境变量",required=True),
        field("value","实测值",mode="decimal",required=True),field("unit","单位",required=True),field("method","测量依据",required=True),field("notes","异常与备注",mode="long")]},
    "sequencing":{"label":"送样跟踪","group":"实验与样本","prefix":"SQ","initial":"draft","fields":[
        field("provider","检测服务方",required=True),field("order","外部订单/接收编号"),field("sent","送样日期",mode="date"),field("received","结果接收日期",mode="date"),
        field("assay","服务/检测类别",required=True),field("notes","质控与交接备注",mode="long")]},
    "result":{"label":"科研成果","group":"文献与成果","prefix":"RS","initial":"draft","fields":[
        field("category","成果类型",mode="select",required=True,choices=("论文","软件","数据发布","会议报告","专利","其他")),
        field("identifier","DOI/登记/版本号"),field("contributors","贡献说明",mode="long"),field("venue","期刊/会议/发布渠道"),
        field("release_date","正式发布日期",mode="date"),field("notes","摘要与状态说明",mode="long")]},
    "milestone":{"label":"里程碑","group":"计划与行动","prefix":"MI","initial":"planned","fields":[field("criterion","可验收目标",mode="long",required=True),field("notes","进展",mode="long")]},
    "action":{"label":"行动项","group":"计划与行动","prefix":"AC","initial":"planned","fields":[field("source","会议/任务来源"),field("criterion","完成条件",mode="long",required=True),field("notes","进展和反馈",mode="long")]},
    "workflow":{"label":"研究工作流","group":"计划与行动","prefix":"WF","initial":"draft","fields":[
        field("version","模板版本",required=True),field("purpose","适用研究场景",required=True,mode="long"),field("steps","可复用执行步骤",required=True,mode="steps")]},
    "breeding":{"label":"种质与育种记录","group":"实验与样本","prefix":"BR","initial":"draft","fields":[
        field("material","材料/品系标识",required=True),field("generation","世代或批次",required=True),
        field("objective","研究目标",required=True,mode="long"),field("season","年度/季节"),field("notes","材料和表型记录",mode="long")]},
    "handover":{"label":"课题交接","group":"计划与行动","prefix":"HO","initial":"draft","fields":[field("scope","交接范围",mode="long",required=True),field("pending","遗留事项与风险",mode="long"),field("checklist","已核对的材料",mode="long"),field("recipient","接收人说明")]},
}
# Only these transitions are offered, and only the server decides who may take them.
TRANSITIONS = {
    "sample":{"registered":("stored","in_use","archived"),"stored":("in_use",),"in_use":("stored","consumed"),"consumed":("archived",)},
    "dataset":{"draft":("ready","archived"),"ready":("draft","archived")},
    "reference":{"draft":("ready","archived"),"ready":("draft","archived")},
    "sop":{"draft":("submitted","archived"),"submitted":("approved","draft"),"approved":("draft","archived")},
    "training":{"planned":("in_progress","archived"),"in_progress":("submitted","planned"),"submitted":("approved","in_progress"),"approved":("archived",)},
    "field_plot":{"active":("archived",)},
    "observation":{"draft":("ready","archived"),"ready":("draft","archived")},
    "sequencing":{"draft":("sent","archived"),"sent":("received","returned"),"returned":("draft","archived"),"received":("archived",)},
    "result":{"draft":("submitted","archived"),"submitted":("approved","draft"),"approved":("published","draft","archived"),"published":("archived",)},
    "milestone":{"planned":("in_progress","done","archived"),"in_progress":("planned","done","archived"),"done":("in_progress","archived")},
    "action":{"planned":("in_progress","done","archived"),"in_progress":("planned","done","archived"),"done":("in_progress","archived")},
    "workflow":{"draft":("ready","archived"),"ready":("draft","archived")},
    "breeding":{"draft":("active","archived"),"active":("ready","archived"),"ready":("draft","archived")},
    "handover":{"draft":("submitted","archived"),"submitted":("accepted","draft"),"accepted":("archived",)},
}
STATE_LABELS={"registered":"已登记","stored":"已入库","in_use":"使用中","consumed":"已耗用","archived":"已归档",
              "draft":"草稿","ready":"已确认","submitted":"待审阅","approved":"已审阅","active":"有效","planned":"待开始",
              "in_progress":"进行中","done":"已完成","sent":"已送样","received":"已接收","returned":"退回",
              "published":"已发布","accepted":"已接收交接"}
READONLY_STATES={"archived","approved","accepted","published","ready","submitted","consumed"}
RELATIONS: dict[str, dict[str, tuple[str, ...]]] = {
    "sample":{"derived_from":("sample",),"uses":("field_plot",)},
    "dataset":{"derived_from":("dataset","sample","observation"),"uses":("reference","sop","sequencing")},
    "reference":{"derived_from":("reference",)},
    "sop":{"derived_from":("sop",)},
    "training":{"uses":("sop",)},
    "observation":{"measures":("sample","field_plot"),"uses":("sop",)},
    "sequencing":{"uses":("sample",),"contains":("dataset",)},
    "result":{"derived_from":("dataset","observation","result"),"uses":("reference","sop")},
    "milestone":{"contains":("action","result")},
    "action":{"fulfills":("milestone","workflow"),"uses":("sample","dataset","sop","sequencing","result")},
    "workflow":{"uses":("sop","reference","dataset")},
    "breeding":{"derived_from":("breeding",),"uses":("sample","field_plot"),"contains":("observation",)},
    "handover":{"contains":("sample","dataset","sop","result","action","breeding","workflow")},
}

class Strict(BaseModel):
    model_config=ConfigDict(extra="forbid",str_strip_whitespace=True)

class ProjectCreate(Strict):
    name:str=Field(min_length=1,max_length=160)
    description:str=Field(default="",max_length=4000)
    due_date:date|None=None

class MemberChange(Strict):
    role:Role

class ObjectCreate(Strict):
    kind:Kind
    title:str=Field(min_length=1,max_length=160)
    payload:dict[str,Any]=Field(default_factory=dict)
    due_date:date|None=None
    assigned_to:str|None=Field(default=None,max_length=200)

class ObjectEdit(Strict):
    revision:int=Field(ge=1)
    title:str=Field(min_length=1,max_length=160)
    payload:dict[str,Any]=Field(default_factory=dict)
    due_date:date|None=None
    assigned_to:str|None=Field(default=None,max_length=200)

class StateChange(Strict):
    revision:int=Field(ge=1)
    state:str=Field(min_length=1,max_length=30)
    note:str=Field(default="",max_length=1200)

class LinkChange(Strict):
    target_id:str=Field(min_length=1,max_length=100)
    relation:Relation
    revision:int=Field(ge=1)

class FileChange(Strict):
    file_id:str=Field(pattern=r"^f_[0-9a-f]{24}$")
    revision:int=Field(ge=1)

class WorkflowRun(Strict):
    title:str=Field(min_length=1,max_length=160)
    started_on:date
    run_key:str=Field(pattern=r"^[A-Za-z0-9_-]{12,100}$")
    revision:int=Field(ge=1)

class SeedRef(Strict):
    row_id:int=Field(ge=1)
    revision:int=Field(ge=1)

class WorkflowStep(Strict):
    title:str=Field(min_length=1,max_length=160)
    criterion:str=Field(min_length=1,max_length=3000)
    due_after:int|None=Field(default=None,ge=0,le=3650)
    depends_on:list[int]=Field(default_factory=list,max_length=25)

def workflow_steps(value):
    if not isinstance(value,list) or not 1<=len(value)<=25:
        raise HTTPException(422,"工作流必须包含 1–25 个实际步骤")
    try: steps=[WorkflowStep.model_validate(x).model_dump() for x in value]
    except ValueError as exc:raise HTTPException(422,"工作流步骤的名称、验收条件或日期无效") from exc
    edges={i:set(s["depends_on"]) for i,s in enumerate(steps,1)}
    if any(i in deps or any(d<1 or d>len(steps) for d in deps) for i,deps in edges.items()):
        raise HTTPException(422,"步骤依赖不存在或指向自身")
    remaining=set(edges)
    while remaining:
        ready={i for i in remaining if not (edges[i]&remaining)}
        if not ready:raise HTTPException(422,"工作流依赖存在循环")
        remaining-=ready
    for s in steps:s["depends_on"]=sorted(set(s["depends_on"]))
    return steps

class ElnWrite(Strict):
    title:str=Field(min_length=1,max_length=160)
    entry_date:date
    content:dict[str,str]
    tags:list[str]=Field(default_factory=list,max_length=12)
    revision:int|None=Field(default=None,ge=1)
    @field_validator("content")
    @classmethod
    def valid_content(cls,value):
        if len(value)>40 or len(str(value))>60_000 or any(len(k)>80 or len(v)>16000 for k,v in value.items()):
            raise ValueError("记录超出字段限制")
        return value
    @field_validator("tags")
    @classmethod
    def valid_tags(cls,value):
        if any(not s.strip() or len(s)>40 for s in value) or len(set(value))!=len(value):
            raise ValueError("标签无效或重复")
        return value

def normalize(kind:str, payload:dict[str,Any])->dict[str,Any]:
    fields = {f["key"]:f for f in CATALOG[kind]["fields"]}
    if set(payload)-set(fields):
        raise HTTPException(422,"存在不支持的字段")
    clean:dict[str,Any]={}
    for key,f in fields.items():
        value=payload.get(key)
        if value is None or value=="":
            if f["required"]: raise HTTPException(422,f"请填写{f['label']}")
            continue
        mode=f["mode"]
        if mode=="steps":
            value=workflow_steps(value)
        elif mode in ("number","decimal"):
            if type(value) not in (int,float) or not math.isfinite(value) or abs(value)>1e15 or (mode=="number" and value<0):
                raise HTTPException(422,f"{f['label']}不是有效数值")
        else:
            if not isinstance(value,str): raise HTTPException(422,f"{f['label']}格式不正确")
            value=value.strip()
            if not value or len(value)>(6000 if mode=="long" else 300):
                raise HTTPException(422,f"{f['label']}长度不正确")
            if mode=="date":
                try: value=date.fromisoformat(value).isoformat()
                except ValueError as exc: raise HTTPException(422,f"{f['label']}不是有效日期") from exc
            elif mode=="sha256":
                if not re.fullmatch(r"[0-9a-fA-F]{64}",value): raise HTTPException(422,"SHA-256 格式无效")
                value=value.lower()
            elif mode=="select" and value not in f["choices"]:
                raise HTTPException(422,f"{f['label']}取值无效")
        clean[key]=value
    return clean

def slot_key(kind,state,payload):
    if kind!="sample" or state!="stored": return None
    parts=[p.strip().casefold() for p in str(payload.get("slot","")).split("/")]
    if len(parts)!=3 or any(not p or p in {".",".."} for p in parts):
        raise HTTPException(422,"入库前填写设备/盒/格三段唯一位置，例如 A01/B03/C2")
    return "/".join(parts)
