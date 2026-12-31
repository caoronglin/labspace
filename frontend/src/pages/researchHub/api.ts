import {request} from '../../services/api-http';
export type Role='owner'|'editor'|'reviewer'|'viewer';
export type Field={key:string;label:string;required:boolean;mode:'text'|'long'|'number'|'decimal'|'date'|'select'|'sha256'|'steps';choices:string[];unit?:string};
export type KindConfig={label:string;group:string;initial:string;prefix:string;fields:Field[]};
export type Catalog={kinds:Record<string,KindConfig>;states:Record<string,string>;transitions:Record<string,Record<string,string[]>>;relations:Record<string,Record<string,string[]>>;eln_transitions:Record<string,string[]>};
export type Project={id:string;user_id:string;name:string;description:string;status:string;health:string;due_date?:string|null;enabled?:boolean;role:Role;updated_at:string};
export type Member={member_id:string;role:Role;added_at?:string};
export type Count={kind:string;state:string;n:number};
export type Event={id:number;actor:string;event:string;entity_id?:string;message:string;created_at:string};
export type ObjectLink={origin_id:string;target_id:string;relation:string;target_revision:number;current_revision:number;kind:string;title:string;code:string};
export type FileRef={file_id:string;source:string;path:string;byte_size:number;modified:string;added_at:string};
export type WorkflowStep={title:string;criterion:string;due_after?:number|null;depends_on:number[]};
export type SeedRef={seed_row_id:number;seed_table_id:number;label:string;material:string;batch:string};
export type WorkflowRun={id:string;title:string;template_revision:number;started_on:string;steps:{id:string;step_no:number;title:string;state:string;due_date:string|null;prerequisites:number[]}[]};
export type Payload=Record<string,string|number|WorkflowStep[]>;
export type Item={id:string;project_id:string;kind:string;code:string;title:string;payload:Payload;state:string;owner:string;revision:number;due_date?:string|null;assigned_to?:string|null;reviewer?:string|null;updated_at:string;created_at:string;links?:ObjectLink[];files?:FileRef[];seeds?:SeedRef[]};
export type Summary={project:Project;members:Member[];counts:Count[];timeline:Event[];next_steps:Pick<Item,'id'|'kind'|'title'|'state'|'due_date'|'assigned_to'>[]};
export type Eln={id:string;owner:string;title:string;status:string;entry_date:string;content:Record<string,string>;tags:string[];research_revision:number;research_submitted_by?:string;research_reviewed_by?:string;research_template_snapshot?:{name:string;fields:{key:string;label:string;type:string}[]};objects?:(Pick<Item,'id'|'title'|'code'|'kind'>&{object_revision:number;current_revision:number})[];updated_at:string};
export type Version={revision:number;actor:string;action:string;changed_at:string;snapshot:Record<string,unknown>};
const root='/api/research-hub', project=(id:string)=>root+'/projects/'+encodeURIComponent(id), object=(id:string,oid:string)=>project(id)+'/objects/'+encodeURIComponent(oid), eln=(id:string,eid:string)=>project(id)+'/eln/'+encodeURIComponent(eid);
const action=<T>(path:string,method:string,body?:unknown)=>request<T>(path,{method,...(body!==undefined?{body:JSON.stringify(body)}:{})});
export const hub={
 catalog:()=>request<Catalog>(root+'/catalog'),
 projects:()=>request<{items:Project[]}>(root+'/projects'),
 createProject:(body:{name:string;description:string;due_date?:string|null})=>action<Project>(root+'/projects','POST',body),
 enable:(pid:string)=>action<Project>(project(pid)+'/enable','POST'),
 summary:(pid:string)=>request<Summary>(project(pid)),
 archive:(pid:string)=>action(project(pid)+'/archive','POST'),
 storage:(pid:string)=>request<{items:{id:string;title:string;code:string;slot:string}[];total:number}>(project(pid)+'/storage'),
 member:(pid:string,uid:string,role?:Exclude<Role,'owner'>)=>action(project(pid)+'/members/'+encodeURIComponent(uid),role?'PUT':'DELETE',role?{role}:undefined),
 objects:(pid:string,kind='',q='',offset=0,limit=30)=>request<{items:Item[];total:number}>(project(pid)+'/objects?'+new URLSearchParams({...(kind?{kind}:{}),q,offset:String(offset),limit:String(limit)})),
 object:(pid:string,oid:string)=>request<Item>(object(pid,oid)),
 createObject:(pid:string,body:unknown)=>action<Item>(project(pid)+'/objects','POST',body),
 editObject:(pid:string,oid:string,body:unknown)=>action<Item>(object(pid,oid),'PATCH',body),
 state:(pid:string,oid:string,body:unknown)=>action<Item>(object(pid,oid)+'/state','POST',body),
 link:(pid:string,oid:string,body:unknown,remove=false)=>action<Item>(object(pid,oid)+'/links',remove?'DELETE':'POST',body),
 file:(pid:string,oid:string,body:unknown,remove=false)=>action<Item>(object(pid,oid)+'/files',remove?'DELETE':'POST',body),
 seed:(pid:string,oid:string,body:unknown,remove=false)=>action<Item>(object(pid,oid)+'/seeds',remove?'DELETE':'POST',body),
 runs:(pid:string,oid:string)=>request<{items:WorkflowRun[]}>(object(pid,oid)+'/runs'),
 run:(pid:string,oid:string,body:unknown)=>action<{id:string;steps:number}>(object(pid,oid)+'/runs','POST',body),
 history:(pid:string,oid:string,before=2147483647)=>request<{items:Version[]}>(object(pid,oid)+'/history?before='+before),
 privateEln:()=>request<{items:Pick<Eln,'id'|'title'|'entry_date'|'status'>[]}>(root+'/private-eln'),
 elns:(pid:string)=>request<{items:Eln[]}>(project(pid)+'/eln'),
 eln:(pid:string,eid:string)=>request<Eln>(eln(pid,eid)),
 createEln:(pid:string,body:unknown)=>action<Eln>(project(pid)+'/eln','POST',body),
 adoptEln:(pid:string,eid:string)=>action<Eln>(project(pid)+'/eln/adopt/'+encodeURIComponent(eid),'POST'),
 editEln:(pid:string,eid:string,body:unknown)=>action<Eln>(eln(pid,eid),'PATCH',body),
 elnState:(pid:string,eid:string,body:unknown)=>action<Eln>(eln(pid,eid)+'/state','POST',body),
 elnLink:(pid:string,eid:string,body:unknown,remove=false)=>action<Eln>(eln(pid,eid)+'/links',remove?'DELETE':'POST',body),
 elnHistory:(pid:string,eid:string,before=2147483647)=>request<{items:Version[]}>(eln(pid,eid)+'/history?before='+before),
};
