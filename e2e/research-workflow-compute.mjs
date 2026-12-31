import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487').origin, api=new URL(process.env.LAB_RESEARCH_FIXTURE_BASE||'http://127.0.0.1:4498').origin;
for(const origin of [base,api])assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const output=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';mkdirSync(output,{recursive:true});
const meta=await fetch(api+'/fixture/people').then(r=>r.json()),headers={'x-fixture-actor':'owner','cookie':'labspace_csrf=fixture-only','x-csrf-token':'fixture-only','content-type':'application/json'};
async function call(method,path,body){
 const r=await fetch(api+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});assert.ok(r.ok,method+' '+path+' '+r.status+' '+await r.clone().text());return r.json();
}
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
async function fit(page,width){const v=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,main:document.querySelector('#d509-main')?.scrollWidth,available:document.querySelector('#d509-main')?.clientWidth}));assert.ok(v.doc<=width+1&&v.main<=v.available+1,JSON.stringify(v));}
async function state(page,drawer,value){
 await drawer.getByText('选择下一状态',{exact:true}).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ant-select ")][1]').getByRole('combobox').click();
 await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:value}).first().click();
 await drawer.getByRole('button',{name:'确认流转'}).click();
}
try{
 for(const width of (process.env.AUDIT_WIDTHS||'390,768,1440').split(',').map(Number)){
  const unique=randomUUID().slice(0,8),root='/api/research-hub/projects';
  const project=await call('POST',root,{name:'Workflow fixture '+unique}),pid=project.id,path=root+'/'+pid+'/objects';
  let wf=await call('POST',path,{kind:'workflow',title:'Workflow '+unique,payload:{version:'1',purpose:'isolated simulation',steps:[{title:'Check input',criterion:'Input validated'},{title:'Review result',criterion:'Review acknowledged',depends_on:[1]}]}});
  wf=await call('POST',path+'/'+wf.id+'/state',{revision:1,state:'ready'});
  const seed=await call('POST','/api/datatable/seed/rows',{values:{名称:'Seed '+unique,物种:'fixture',数量:1,批次:'batch-'+unique}});
  const breed=await call('POST',path,{kind:'breeding',title:'Breeding '+unique,payload:{material:'fixture',generation:'F1',objective:'trace source'}});
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});page.setDefaultTimeout(14000);let slurmRequests=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{
   await page.route('**/*',async route=>{
    const u=new URL(route.request().url()),p=u.pathname;
    if(u.origin!==base)return route.abort();
    if(p.startsWith('/ssh-api/api/')){
      let data={};if(p.endsWith('/sessions'))data={sessions:[{id:'fixture-session',connectionId:'fixture-connection',name:'Fixture cluster',host:'fixture.invalid',port:22,username:'researcher',createdAt:Date.now(),lastActiveAt:Date.now(),websocketAttached:false}],limits:{perUser:4,global:16}};
      else if(p.endsWith('/connections'))data={connections:[]};
      else if(p.endsWith('/slurm')){slurmRequests++;data={checkedAt:new Date().toISOString(),cached:false,nextRefreshSeconds:60,account:'researcher',queueStatus:'ok',accountingStatus:'unsupported',jobs:[{id:'417',name:'Fixture analysis',state:'RUNNING',elapsed:'00:12',timeLimit:'01:00',nodes:1,cpus:4,partition:'fixture',exitCode:'',allocatedResources:''}],history:[],queueTruncated:false,historyTruncated:false,partial:false,message:'模拟调度器'};}
      else if(p.endsWith('/audit'))data={entries:[]};else return route.abort();
      return route.fulfill({status:200,json:data});
    }
    if(!p.startsWith('/api/'))return route.continue();
    if(p.startsWith('/api/research-hub/')||p.startsWith('/api/datatable/')||p.startsWith('/api/labops/')||p.startsWith('/api/workbench/projects')){
      const h={...route.request().headers(),...headers};delete h.origin;delete h.host;delete h.referer;
      const response=await route.fetch({url:api+p+u.search,headers:h});return route.fulfill({response});
    }
    let data={};if(p==='/api/me')data={authenticated:true,id:meta.actors.owner,email:'fixture@fixture.test',name:'owner fixture',roles:['lab-student'],e2e:true};
    else if(p==='/api/people')data={people:meta.people};else if(p==='/api/services'||p==='/api/services/health')data={services:[]};else if(p==='/api/favorites')data={favorites:[]};else if(p==='/api/recent')data={recent:[]};
    return route.fulfill({status:200,json:data});
   });
   const link=(kind,id)=>base+'/research-hub?project='+pid+'&kind='+kind+'&object='+id;
   await page.goto(link('workflow',wf.id));
   let drawer=page.getByRole('dialog',{name:'研究工作流 · '+wf.title});
   await drawer.getByText('1. Check input',{exact:true}).waitFor();
   await drawer.getByRole('button',{name:'运行模板'}).click();
   const modal=page.getByRole('dialog',{name:'按此版本生成工作流行动'});await modal.getByRole('button',{name:/确\s*定/}).click();
   await drawer.getByRole('button',{name:/2\. .*Review result/}).waitFor();
   await drawer.getByRole('button',{name:/2\. .*Review result/}).click();
   drawer=page.getByRole('dialog',{name:/行动项 · /});await state(page,drawer,'已完成');await drawer.getByText(/前置/).last().waitFor();
   const runs=(await call('GET',path+'/'+wf.id+'/runs')).items;
   assert.equal(runs[0].steps[1].state,'planned');
   await page.goto(link('action',runs[0].steps[0].id));drawer=page.getByRole('dialog',{name:/行动项 · /});await state(page,drawer,'已完成');await drawer.getByText('已完成',{exact:true}).first().waitFor();
   await page.goto(link('action',runs[0].steps[1].id));drawer=page.getByRole('dialog',{name:/行动项 · /});await state(page,drawer,'已完成');await drawer.getByText('已完成',{exact:true}).first().waitFor();
   assert.equal((await call('GET',path+'/'+wf.id+'/runs')).items[0].steps.filter(s=>s.state==='done').length,2);
   await page.goto(link('workflow',wf.id));await page.getByRole('progressbar').and(page.locator('[aria-valuenow="100"]')).waitFor();await fit(page,width);await page.screenshot({path:output+'/workflow-complete-'+width+'.png'});
   await page.goto(link('breeding',breed.id));drawer=page.getByRole('dialog',{name:/种质与育种记录 · /});await drawer.getByRole('button',{name:'关联种子来源'}).click();
   await drawer.getByText('搜索种子名称或品系',{exact:true}).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ant-select ")][1]').getByRole('combobox').fill('Seed '+unique);
   await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:'Seed '+unique}).click();
   await drawer.getByRole('button',{name:'保存种子引用'}).click();
   await drawer.getByRole('link',{name:'Seed '+unique}).click();await page.waitForURL(u=>u.pathname==='/seeds'&&u.searchParams.get('row')===String(seed.id));await page.getByRole('dialog').getByText('Seed '+unique,{exact:true}).first().waitFor();await fit(page,width);
   await page.goto(base+'/ssh?tab=slurm');await page.getByRole('button',{name:'读取本人作业'}).waitFor();assert.equal(slurmRequests,0);await page.getByRole('button',{name:'读取本人作业'}).click();await page.getByText('Fixture analysis',{exact:true}).waitFor();await page.getByText('CPU 4 · 节点 1',{exact:true}).waitFor();await fit(page,width);
   await page.screenshot({path:output+'/slurm-queue-'+width+'.png'});await page.getByText('作业历史 · 0',{exact:true}).click();await page.getByText('会计记录不可用',{exact:true}).waitFor();assert.equal(slurmRequests,1);
   assert.deepEqual(errors,[]);console.log('Workflow dependency, exact seed lineage and simulated Slurm UI passed:',width);
  }finally{await page.close();}
 }
}finally{await browser.close();}
