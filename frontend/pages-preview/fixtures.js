// Dedicated, fictional records; never seed these from a production export.
let previewOperations=false;
export function setPreviewOperations(enabled){previewOperations=!!enabled;}
const now='2026-09-14T08:00:00Z',id='leaf-demo',who='demo-owner';
const project={id,user_id:who,name:'叶片影像与计数',description:'用一组虚构的叶片编号演示共享实验记录、样本和数据版本之间的关系。',status:'active',health:'on_track',enabled:true,role:'viewer',updated_at:now};
const people=[{id:who,name:'demo-owner',displayName:'示例负责人'},{id:'demo-reader',name:'demo-reader',displayName:'演示访客'}];
const rows=[
 ['sample','sample-demo','LS-SA-001','叶片样本 A01','stored',{slot:'示例柜 / A / 01',source:'教学用合成材料'}],
 ['dataset','data-demo','LS-DS-001','叶片计数表','ready',{version:'v2',format:'CSV',source:'合成计数：4、6、5'}],
 ['milestone','goal-demo','LS-MS-001','完成计数示例','done',{}],
 ['action','review-demo','LS-AC-001','复核版本差异','planned',{}]
].map(([kind,id,code,title,state,payload])=>({id,kind,project_id:project.id,code,title,state,payload,owner:who,revision:2,updated_at:now,created_at:now,links:[],files:[],seeds:[]}));
const eln={id:'entry-demo',owner:who,title:'叶片计数与核对记录',status:'approved',entry_date:'2026-09-14',content:{observation:'三次示例计数为 4、6、5，用于展示结果记录，不代表实测数据。'},tags:['合成记录'],research_revision:2,updated_at:now,objects:[{...rows[0],object_revision:2,current_revision:2}]};
const summary={project,members:[{member_id:who,role:'owner'},{member_id:'demo-reader',role:'viewer'}],counts:[...rows.map(r=>({kind:r.kind,state:r.state,n:1})),{kind:'eln',state:'approved',n:1}],timeline:[{id:1,actor:who,event:'update',message:'更新了叶片计数表示例版本',created_at:now}],next_steps:[]};
const kinds=Object.fromEntries([['milestone','里程碑','计划与行动'],['action','行动项','计划与行动'],['sample','样本','实验与样本'],['dataset','数据集','数据与计算'],['output','研究成果','文献与成果'],['teaching','课程材料','教学与知识']].map(([key,label,group])=>[key,{label,group,initial:'planned',prefix:key,fields:(key==='sample'?[['slot','存放位置'],['source','来源']]:key==='dataset'?[['version','版本'],['format','格式'],['source','数据来源']]:[]).map(([key,label])=>({key,label,mode:'text',required:false,choices:[]}))}]));
const history=r=>[2,1].map(n=>({revision:n,action:'updated',actor:who,changed_at:n===2?now:'2026-09-12T08:00:00Z',snapshot:{title:r.title,...(r.content?{content:n===2?r.content:{observation:'已建立示例记录'}}:{payload:{...r.payload,version:'v'+n}})}}));
const services=[['hub','科研课题','research','/research-hub'],['ops','实验室运营','research','/lab-management'],['learn','互动实训','learn','/bioinfo'],['queue','HPC 作业','dev','/ssh'],['assistant','科研助手','ai','/agent']].map(([id,name,category,url])=>({id,name,description:'公开只读样例',category,url,icon:({hub:'DatabaseOutlined',learn:'BookOutlined',queue:'CloudServerOutlined',ops:'ToolOutlined',assistant:'RobotOutlined'})[id],openMode:'link',health:{status:'up'}}));
// Scope the demo index to routes with real, synthetic content; never fetch an external index.
export function searchPreview(query=''){
 const q=String(query).trim().toLocaleLowerCase();
 const entries=[...services.filter(s=>previewOperations||s.id!=='ops').map(s=>({name:s.name,description:'预览模块',url:s.url})),
  {name:'流程图',description:'查看和下载 draw.io 示例',url:'/drawio'},
  {name:project.name,description:'示例课题',url:'/research-hub?project='+id},
  ...rows.map(r=>({name:r.title,description:r.code+' · 课题记录',url:'/research-hub?project='+id+'&kind='+r.kind+'&object='+r.id}))];
 return entries.filter(s=>!q||(s.name+' '+s.description).toLocaleLowerCase().includes(q));
}
const root='/api/research-hub/projects/'+id;
const equipment={id:'scope-demo',name:'教学显微镜 A',kind:'显微成像',description:'示例设备，不接受真实预约',location:'演示室 A',capacity:1,verified:true,active:true,qualified:true,requires_training:false,upcoming:1};
const stock={id:'stock-demo',owner:who,name:'载玻片',kind:'耗材',code:'DEMO-SLIDE',location:'演示耗材柜',batch:'DEMO-01',quantity:32,unit:'片',low_threshold:10,notes:'仅用于展示库存界面'};
const sampleJob={id:'417',name:'叶片计数示例',state:'RUNNING',elapsed:'00:12',timeLimit:'01:00',nodes:1,cpus:4,partition:'demo',exitCode:'',allocatedResources:''};
const map={
 '/api/me':{authenticated:true,id:'demo-reader',name:'演示访客',displayName:'演示访客',roles:['lab-student'],permissions:[],e2e:true,isAdmin:false},
 '/api/people':{people},'/api/services':{services},'/api/services/health':{services},'/api/favorites':{favorites:[]},'/api/recent':{recent:[]},'/api/saying':{text:'把问题写清楚，再用记录回答它。',author:'演示工作台',date:'2026-09-14',cached:true},
 '/api/announcements':{announcements:[{id:1,title:'公开体验指南',content:'用顶部导览切换科研课题、HPC 与实训。所有记录均为合成示例。',created_at:now}]},
 '/api/workbench/summary':{stats:{activeTasks:0},today:{dueToday:[],overdue:[]}},
 '/api/research-hub/catalog':{kinds,states:{stored:'已入库',ready:'可用',done:'已完成',planned:'待执行',approved:'已审核'},transitions:{},relations:{},eln_transitions:{}},
 '/api/research-hub/projects':{items:[project]},'/api/workbench/projects':{projects:[project],items:[project]},[root]:summary,[root+'/eln']:{items:[eln]},[root+'/eln/'+eln.id]:eln,[root+'/eln/'+eln.id+'/history']:{items:history(eln)},[root+'/storage']:{items:[{...rows[0],slot:rows[0].payload.slot}],total:1},
 '/api/labops/resources':{items:[equipment],canManage:false},'/api/labops/bookings':{items:[{id:'booking-demo',resource_id:equipment.id,resource_name:equipment.name,start_at:now,end_at:'2026-09-14T09:00:00Z',status:'approved',location:equipment.location,purpose:'演示观察',mine:false,canManage:false}]},
 '/api/labops/inventory/items':{items:[stock]},'/api/labops/inventory/items/stock-demo/transactions':{items:[{id:1,delta:32,kind:'in',reason:'示例入库',operator:who,created_at:now}]},'/api/labops/supplies':{items:[],canApprove:false},
 '/api/lab-management/calendar':{bookings:[],research:[],personal:[],duties:[],truncated:false},'/api/lab-management/duties':{items:[{id:'duty-demo',title:'盘点演示耗材柜',category:'日常事务',assigned_to:who,issuer:who,due_date:'2026-09-15',description:'核对示例台账',feedback:'',state:'open'}],canManage:false},
 '/api/lab-management/budgets':{items:[{id:'budget-demo',name:'教学演示经费',project_id:id,ceiling:3000,committed:300,recorded:120,fiscal_year:2026,active:true}],canManage:false},'/api/lab-management/procurements':{items:[{id:'buy-demo',budget_id:'budget-demo',budget_name:'教学演示经费',owner:who,title:'演示载玻片补充',purpose:'教学耗材',amount:120,request_type:'purchase',state:'submitted'}],canManage:false},
 '/api/lab-management/notices':{items:[],unread:0},'/ssh-api/api/sessions/demo/slurm':{checkedAt:now,account:'demo',queueStatus:'ok',accountingStatus:'ok',jobs:[sampleJob],history:[{...sampleJob,id:'416',state:'COMPLETED',elapsed:'00:10',exitCode:'0:0'}],partial:false,cached:true}
};
export function reply(url,method='GET'){if(!['GET','HEAD'].includes(method))return [403,{detail:'此操作需要正式服务，公开预览不保存任何更改。'}];const p=url.pathname;
 if(p==='/api/search/suggest'){const q=url.searchParams.get('q')||'';return [200,{suggestions:q.trim()?searchPreview(q).slice(0,6).map(x=>x.name):[],hot:[]}];}
 if(p==='/api/features')return [200,{labOperations:previewOperations}];
 if(p==='/api/services'||p==='/api/services/health')return [200,{services:services.filter(x=>previewOperations||x.id!=='ops')}];
 if(!previewOperations&&(/^\/api\/lab-management(?:\/|$)/.test(p)||/^\/api\/labops\/(inventory|bookings|resources|supplies)(?:\/|$)/.test(p)))return [403,{detail:'该示例模块已暂停。'}];
 if(p===root+'/objects'){const a=rows.filter(r=>(!url.searchParams.get('kind')||r.kind===url.searchParams.get('kind'))&&r.title.includes(url.searchParams.get('q')||''));return [200,{items:a,total:a.length}];}
 for(const r of rows){if(p===root+'/objects/'+r.id)return [200,r];if(p===root+'/objects/'+r.id+'/history')return [200,{items:history(r)}];}
 if(Object.hasOwn(map,p))return [200,map[p]];
 return [404,{detail:'此服务未包含在公开演示中。'}];}
