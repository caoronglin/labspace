import {request} from '../../services/api-http';
const management='/api/lab-management',labops='/api/labops';
export type Resource={id:string;name:string;kind:string;description:string;location:string;capacity:number;verified:boolean;requires_training:boolean;qualified:boolean;active:boolean;qualification_until?:string;upcoming:number};
export type Booking={id:string;resource_id:string;resource_name:string;location:string;start_at:string;end_at:string;status:string;purpose?:string;owner?:string;mine:boolean;canManage:boolean;feedback?:string;research_project_id?:string};
export type Maintenance={id:string;resource_id:string;start_at:string;end_at:string;reason:string;state:string};
export type Qualification={user_id:string;valid_until?:string;verifier:string;evidence:string};
export type Stock={id:string;owner:string;name:string;kind:string;code:string;location:string;batch:string;expires_on?:string|null;quantity:number;unit:string;low_threshold:number;notes:string};
export type StockTx={id:number;delta:number;kind:string;reason:string;operator:string;created_at:string};
export type Supply={id:string;item_id:string;item_name:string;owner:string;quantity:number;unit:string;stock:number;status:string;reason:string;feedback:string};
export type Budget={id:string;name:string;project_id?:string;ceiling?:number;committed?:number;recorded?:number;fiscal_year:number;active:boolean};
export type Purchase={id:string;budget_id:string;budget_name:string;owner:string;title:string;purpose:string;amount:number;request_type?:'purchase'|'reimbursement';state:string;due_date?:string;feedback?:string;invoice_ref?:string};
export type Duty={id:string;title:string;category:string;assigned_to:string;issuer:string;due_date:string;description:string;feedback:string;state:string};
export type Notice={id:number;title:string;body:string;category:string;location:string;created_at:string;read_at?:string};
export type Calendar={bookings:{id:string;name:string;start_at:string;end_at:string;status:string}[];research:{id:string;project_id:string;kind:string;title:string;due_date:string;state:string}[];personal:{id:string;title:string;due_date:string;status:string}[];duties:{id:string;title:string;due_date:string;state:string}[];truncated:boolean};
export const requestOps=<T,>(path:string,method:string,body?:unknown)=>request<T>(path,{method,...(body===undefined?{}:{body:JSON.stringify(body)})});
export const ops={
 resources:()=>request<{items:Resource[];canManage:boolean}>(labops+'/resources'),
 resource:(body:unknown,id?:string)=>requestOps(id?management+'/resources/'+id:labops+'/resources',id?'PATCH':'POST',body),
 bookings:(rid:string)=>request<{items:Booking[]}>(labops+'/bookings?'+new URLSearchParams({resource:rid})),
 book:(body:unknown)=>requestOps(labops+'/bookings','POST',body),
 bookingState:(id:string,state:string,feedback?:string)=>requestOps(labops+'/bookings/'+id+'/'+(state==='cancelled'?'cancel':'decide'),'POST',state==='cancelled'?{}:{decision:state,feedback}),
 maintenance:(rid:string)=>request<{items:Maintenance[]}>(management+'/resources/'+rid+'/maintenance'),
 maintain:(rid:string,body:unknown)=>requestOps(management+'/resources/'+rid+'/maintenance','POST',body),
 maintainState:(rid:string,mid:string,state:string)=>requestOps(management+'/resources/'+rid+'/maintenance/'+mid+'/state','POST',{state}),
 qualifications:(rid:string)=>request<{items:Qualification[]}>(management+'/resources/'+rid+'/qualifications'),
 qualify:(rid:string,uid:string,body?:unknown)=>requestOps(management+'/resources/'+rid+'/qualifications/'+encodeURIComponent(uid),body?'PUT':'DELETE',body),
 stocks:(q:string)=>request<{items:Stock[]}>(labops+'/inventory/items?'+new URLSearchParams({q})),
 stock:(body:unknown,id?:string)=>requestOps(id?labops+'/inventory/items/'+id:labops+'/inventory/items',id?'PATCH':'POST',body),
 ledger:(id:string)=>request<{items:StockTx[]}>(labops+'/inventory/items/'+id+'/transactions'),
 transaction:(id:string,body:unknown)=>requestOps(labops+'/inventory/items/'+id+'/transactions','POST',body),
 supplies:()=>request<{items:Supply[];canApprove:boolean}>(labops+'/supplies'),
 supply:(body:unknown)=>requestOps(labops+'/supplies','POST',body),
 supplyState:(id:string,decision:string,feedback:string)=>requestOps(labops+'/supplies/'+id+'/decide','POST',{decision,feedback}),
 budgets:()=>request<{items:Budget[];canManage:boolean}>(management+'/budgets'),
 budget:(body:unknown,id?:string)=>requestOps(management+'/budgets'+(id?'/'+id:''),id?'PATCH':'POST',body),
 procurements:()=>request<{items:Purchase[];canManage:boolean}>(management+'/procurements'),
 procure:(body:unknown)=>requestOps(management+'/procurements','POST',body),
 purchaseState:(id:string,body:unknown)=>requestOps(management+'/procurements/'+id+'/state','POST',body),
 duties:()=>request<{items:Duty[];canManage:boolean}>(management+'/duties'),
 duty:(body:unknown)=>requestOps(management+'/duties','POST',body),
 dutyState:(id:string,body:unknown)=>requestOps(management+'/duties/'+id+'/state','POST',body),
 notices:()=>request<{items:Notice[];unread:number}>(management+'/notices'),
 mark:(id?:number)=>requestOps(management+'/notices/'+(id===undefined?'read-all':id+'/read'),'POST'),
 calendar:(start:string,end:string)=>request<Calendar>(management+'/calendar?'+new URLSearchParams({start,end})),
};
