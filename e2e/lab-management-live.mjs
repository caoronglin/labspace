// Real operations UI against an isolated PostgreSQL/FastAPI fixture, never production.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487').origin, fixture=new URL(process.env.LAB_RESEARCH_FIXTURE_BASE||'http://127.0.0.1:4498').origin;
for(const o of [base,fixture])assert.ok(['127.0.0.1','localhost'].includes(new URL(o).hostname));
const meta=await fetch(fixture+'/fixture/people').then(r=>r.json()), output=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';
mkdirSync(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
async function person(width,actor){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[];
 page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(u.origin!==base)return route.abort();if(!p.startsWith('/api/'))return route.continue();
  if(p==='/api/features')return route.fulfill({json:{labOperations:true}});
  if(p.startsWith('/api/lab-management/')||p.startsWith('/api/research-hub/')||p.startsWith('/api/labops/')){
   const headers={...route.request().headers(),'x-fixture-actor':actor,'cookie':'labspace_csrf=fixture-only','x-csrf-token':'fixture-only'};
   for(const k of ['origin','host','referer'])delete headers[k];
   const response=await route.fetch({url:fixture+p+u.search,headers});return route.fulfill({response});
  }
  let json={};
  if(p==='/api/me')json={authenticated:true,id:meta.actors[actor],email:actor+'@test.invalid',name:actor+' fixture',roles:actor==='manager'?['lab-admin']:['lab-student'],e2e:true};
  else if(p==='/api/people')json={people:meta.people};
  else if(p==='/api/services'||p==='/api/services/health')json={services:[]};
  else if(p==='/api/favorites')json={favorites:[]};
  else if(p==='/api/meetings/weeks')json={weeks:[],storageAvailable:true,currentWeek:'2026-W53'};
  return route.fulfill({status:200,json});
 });
 return {page,errors};
}
const open=(page,tab)=>page.goto(base+'/lab-management?tab='+tab);
async function select(page,form,label,value){
 await form.getByLabel(label,{exact:true}).click();
 await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:value}).first().click();
}
const save=form=>form.getByRole('button',{name:'确认保存'}).click();
const dialog=(page,name)=>page.getByRole('dialog',{name,exact:true});
const close=form=>form.locator('.ant-drawer-close').click();
const card=(page,title)=>page.locator('#d509-main .ant-card').filter({has:page.getByText(title,{exact:true})}).last();
async function fits(page,width){const x=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,main:document.querySelector('#d509-main')?.scrollWidth,available:document.querySelector('#d509-main')?.clientWidth}));assert.ok(x.doc<=width+1&&x.main<=x.available+1,JSON.stringify(x));}
try{
 for(const width of (process.env.AUDIT_WIDTHS||'390,768,1440').split(',').map(Number)){
  const manager=await person(width,'manager'),member=await person(width,'owner'),mp=manager.page,up=member.page;
  const key=width+'-'+Date.now(),instrument='仪器 fixture '+key,stock='物资 fixture '+key,budget='经费 fixture '+key,duty='事务 fixture '+key;
  try{
   await open(mp,'resources');await mp.getByRole('button',{name:'登记资源'}).click();
   let form=dialog(mp,'登记真实资源');await form.getByLabel('资源名称').fill(instrument);await form.getByLabel('位置',{exact:true}).fill('隔离实验室');await form.getByRole('switch').first().click();await save(form);await form.waitFor({state:'hidden'});
   await card(mp,instrument).getByRole('button',{name:'预约与维护'}).click();
   let detail=dialog(mp,instrument);await detail.getByText('培训资格',{exact:true}).click();await detail.getByRole('button',{name:'授予资格'}).click();form=dialog(mp,'核验并登记培训资格');await select(mp,form,'受训成员','owner fixture');await form.getByLabel('培训记录或核验依据').fill('隔离考核凭证');await save(form);await form.waitFor({state:'hidden'});
   await open(up,'resources');await card(up,instrument).getByRole('button',{name:'预约与维护'}).click();detail=dialog(up,instrument);await detail.getByRole('button',{name:'申请预约'}).click();form=dialog(up,'预约 · '+instrument);
   const start=new Date(Date.now()+259200000),end=new Date(start.getTime()+3600000);
   const local=s=>new Date(s.getTime()-s.getTimezoneOffset()*60000).toISOString().slice(0,16);
   await form.getByLabel('开始时间').fill(local(start));await form.getByLabel('结束时间').fill(local(end));await form.getByLabel('预约用途').fill('fixture reservation');await save(form);await form.waitFor({state:'hidden'});await detail.getByText('待审批',{exact:true}).waitFor();
   await open(mp,'resources');await card(mp,instrument).getByRole('button',{name:'预约与维护'}).click();detail=dialog(mp,instrument);await detail.getByRole('button',{name:'批准预约'}).click();await detail.getByText('已批准',{exact:true}).waitFor();
   await close(detail);await fits(mp,width);await mp.screenshot({path:output+'/operations-resources-'+width+'.png'});
   await open(mp,'inventory');await mp.getByRole('button',{name:'登记物资'}).click();form=dialog(mp,'新增库存批次');await form.getByLabel('物品名称').fill(stock);await form.getByLabel('物品批次').fill('lot-'+key);await form.getByLabel('初始入库数量').fill('5');await save(form);await form.waitFor({state:'hidden'});
   await open(up,'inventory');await card(up,stock).getByRole('button',{name:'物资详情'}).click();detail=dialog(up,stock);await detail.getByRole('button',{name:'申请领用'}).click();form=dialog(up,'耗材领用申请');await form.getByLabel(/领用数量/).fill('2');await form.getByLabel('领用用途').fill('fixture request');await save(form);await form.waitFor({state:'hidden'});
   await open(mp,'inventory');await mp.getByText('领用审批',{exact:true}).click();const supply=mp.locator('#d509-main .ant-card').filter({hasText:stock}).last();await supply.getByRole('button',{name:'批准领用'}).click();await mp.getByRole('button',{name:/确\s*定/}).click();await supply.getByText('已批准',{exact:true}).waitFor();
   await mp.getByText('正式物资',{exact:true}).click();await card(mp,stock).getByText(/3\s*份/).waitFor();await fits(mp,width);await mp.screenshot({path:output+'/operations-stock-'+width+'.png'});
   await open(mp,'finance');await mp.getByText('经费账户',{exact:true}).click();await mp.getByRole('button',{name:'新增账户'}).click();form=dialog(mp,'建立经费账户');await form.getByLabel('账户名称').fill(budget);await form.getByLabel('年度预算（元）').fill('100');await save(form);await form.waitFor({state:'hidden'});
   await open(up,'finance');await up.getByRole('button',{name:'发起采购/报销申请'}).click();form=dialog(up,'登记采购/报销申请');await select(up,form,'经费账户',budget);await form.getByLabel('采购事由').fill('purchase '+key);await form.getByLabel('预计金额（人民币元）').fill('30');await form.getByLabel('详细用途').fill('fixture no real purchase');await save(form);await form.waitFor({state:'hidden'});
   await open(mp,'finance');const req=mp.locator('#d509-main .ant-card').filter({hasText:'purchase '+key}).last();await req.getByRole('button',{name:/^批\s*准$/}).click();form=dialog(mp,'批准采购预算');await save(form);await form.waitFor({state:'hidden'});
   await req.getByRole('button',{name:'登记凭证'}).click();form=dialog(mp,'登记实际凭证');await form.getByLabel('账目或凭证编号').fill('fixture-only-'+key);await save(form);await form.waitFor({state:'hidden'});await req.getByText('已登记凭证',{exact:true}).waitFor();
   await mp.getByText('经费账户',{exact:true}).click();const account=mp.locator('#d509-main .ant-card').filter({hasText:budget}).last();await account.getByText(/70\.00/).waitFor();
   await open(mp,'schedule');await mp.getByRole('button',{name:'安排事务'}).click();form=dialog(mp,'安排实验室事务');await form.getByLabel('事务名称').fill(duty);await select(mp,form,'负责人','owner fixture');await save(form);await form.waitFor({state:'hidden'});
   await open(up,'schedule');const task=up.getByText(duty,{exact:true}).last().locator('xpath=../../..');await task.getByRole('button',{name:'记录完成'}).click();form=dialog(up,'完成事务');await form.getByLabel('完成情况').fill('fixture completed');await save(form);await form.waitFor({state:'hidden'});await up.getByText('已完成',{exact:true}).last().waitFor();
   await open(up,'notices');await up.getByText('收到实验室事务',{exact:true}).first().waitFor();await fits(up,width);assert.deepEqual(manager.errors,[]);assert.deepEqual(member.errors,[]);
   console.log(width+'px: real qualification, reservation approvals, stock ledger, procurement, budget and duty notifications');
  }catch(e){console.error('manager',mp.url(),(await mp.locator('#d509-main').innerText().catch(()=>'' )).slice(0,1400));console.error('member',up.url(),(await up.locator('#d509-main').innerText().catch(()=>'' )).slice(0,1400));throw e;}
  finally{await mp.close();await up.close();}
 }
}finally{await browser.close();}
