// Browser against an actual isolated FastAPI + PostgreSQL fixture.
// Static assets come from the production build. The test refuses nonlocal URLs.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487').origin, api=new URL(process.env.LAB_RESEARCH_FIXTURE_BASE||'http://127.0.0.1:4498').origin;
for(const origin of [base,api])assert.ok(['127.0.0.1','localhost'].includes(new URL(origin).hostname));
const output=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';mkdirSync(output,{recursive:true});
const meta=await fetch(api+'/fixture/people').then(r=>r.json());
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
async function fixturePage(width,actor){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(12000);
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url()),p=u.pathname;
  if(u.origin!==base)return route.abort();
  if(!p.startsWith('/api/'))return route.continue();
  if(p.startsWith('/api/research-hub/')||p.startsWith('/api/labops/')||p.startsWith('/api/workbench/projects')){
   const headers={...route.request().headers(),'x-fixture-actor':actor,'cookie':'labspace_csrf=fixture-only','x-csrf-token':'fixture-only'};
   delete headers.origin;delete headers.host;delete headers.referer;
   const response=await route.fetch({url:api+p+u.search,headers});return route.fulfill({response});
  }
  let data={};
  if(p==='/api/me')data={authenticated:true,id:meta.actors[actor],email:actor+'@fixture.test',name:actor+' fixture',roles:['lab-student'],e2e:true};
  else if(p==='/api/people')data={people:meta.people};
  else if(p==='/api/services'||p==='/api/services/health')data={services:[]};
  else if(p==='/api/favorites')data={favorites:[]};
  else if(p==='/api/recent')data={recent:[]};
  return route.fulfill({status:200,json:data});
 });
 return {page,errors};
}
async function select(page,container,placeholder,value){
 const field=container.getByText(placeholder,{exact:true}).last();
 await field.locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ant-select ")][1]').getByRole('combobox').click();await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:value}).first().click();
}
async function fit(page,width){
 const v=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,view:innerWidth,main:document.querySelector('#d509-main')?.scrollWidth,available:document.querySelector('#d509-main')?.clientWidth}));
 assert.ok(v.doc<=width+1,'document overflow '+JSON.stringify(v));
 assert.ok(v.main<=v.available+1,'main overflow '+JSON.stringify(v));
}
try{
 for(const width of (process.env.AUDIT_WIDTHS||'390,768,1440').split(',').map(Number)){
  const {page,errors}=await fixturePage(width,'owner');
  try{
   await page.goto(base+'/research-hub');
   await page.getByRole('button',{name:'新建课题'}).click();
   let drawer=page.getByRole('dialog',{name:'建立科研课题'});
   await drawer.getByLabel('课题名称').fill('Browser fixture '+width);
   await drawer.getByLabel('研究问题与目标').fill('隔离数据联动验证');
   await drawer.getByRole('button',{name:'创建课题'}).click();
   await page.waitForURL(u=>!!u.searchParams.get('project'));
   const pid=new URL(page.url()).searchParams.get('project');
   await page.getByText('已完成里程碑 0 / 0').waitFor();
   await fit(page,width);
   await page.getByRole('button',{name:'查看样本'}).click();
   await page.getByRole('button',{name:'登记样本'}).click();
   drawer=page.getByRole('dialog',{name:'登记样本'});
   await drawer.getByLabel('名称',{exact:true}).fill('样本-'+width);
   await drawer.getByLabel('材料/样本类型').fill('合成台账');
   await drawer.getByLabel('来源/采集标识').fill('isolated fixture');
   await drawer.getByLabel('存放位置（设备/盒/格）').fill('设备-'+pid+'/盒1/A1');
   await drawer.getByRole('button',{name:'保存',exact:true}).click();
   drawer=page.getByRole('dialog',{name:'样本 · 样本-'+width});
   await drawer.waitFor();const sample=new URL(page.url()).searchParams.get('object');
   await drawer.getByRole('button',{name:'样本标签'}).click();
   const qr=page.getByRole('dialog',{name:'样本编号与二维码'});await qr.waitFor();
   await qr.getByText(/LS-SA-/).first().waitFor();
   await qr.getByRole('button',{name:'关闭',exact:true}).click();await qr.waitFor({state:'hidden'});
   await select(page,drawer,'选择下一状态','已入库');
   await drawer.getByRole('button',{name:'确认流转'}).click();
   await drawer.getByText('已入库',{exact:true}).first().waitFor();
   await drawer.locator('.ant-drawer-close').click();await drawer.waitFor({state:'hidden'});
   await page.getByText('存放位置',{exact:true}).click();await page.getByRole('button',{name:/A1.*样本/}).waitFor();
   await page.screenshot({path:output+'/research-hub-storage-'+width+'.png'});await fit(page,width);
   await page.getByText('数据与计算',{exact:true}).click();
   await page.getByRole('button',{name:'登记数据集'}).click();
   drawer=page.getByRole('dialog',{name:'登记数据集'});
   await drawer.getByLabel('名称',{exact:true}).fill('数据集-'+width);
   await drawer.getByLabel('组学类别').click();
   await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:'转录组'}).first().click();
   await drawer.getByLabel('登录号/内部标识').fill('fixture-record');
   await drawer.getByLabel('文件格式').fill('CSV');await drawer.getByLabel('数据版本').fill('v1');await drawer.getByLabel('来源与采集标准').fill('隔离合成数据');
   await drawer.getByRole('button',{name:'保存',exact:true}).click();
   drawer=page.getByRole('dialog',{name:'数据集 · 数据集-'+width});await drawer.waitFor();
   const ds=new URL(page.url()).searchParams.get('object');
   await drawer.getByRole('button',{name:'关联对象'}).click();
   await select(page,drawer,'关联方式','来源于');
   await drawer.getByText('搜索本课题对象',{exact:true}).locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ant-select ")][1]').getByRole('combobox').click();
   await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:'样本-'+width}).first().click();
   await drawer.getByRole('button',{name:'建立版本关联'}).click();
   await drawer.getByRole('button',{name:'样本-'+width,exact:true}).waitFor();
   await select(page,drawer,'选择下一状态','已确认');
   await drawer.getByRole('button',{name:'确认流转'}).click();
   await drawer.getByText('已确认',{exact:true}).first().waitFor();
   await drawer.getByRole('button',{name:'查看对象历史',exact:true}).click();await drawer.getByText('v3',{exact:true}).first().waitFor();
   await page.screenshot({path:output+'/research-hub-provenance-'+width+'.png'});
   await drawer.getByRole('button',{name:'样本-'+width,exact:true}).click();await page.waitForURL(u=>u.searchParams.get('object')===sample);
   await page.getByRole('dialog',{name:'样本 · 样本-'+width}).locator('.ant-drawer-close').click();
   await page.getByText('实验与样本',{exact:true}).click();await page.getByRole('button',{name:'实验记录 ELN'}).click();
   await page.getByRole('button',{name:'新建实验记录'}).click();drawer=page.getByRole('dialog',{name:'新建实验记录'});
   await drawer.getByLabel('记录名称').fill('记录-'+width);await drawer.getByLabel('结果（含失败与异常）').fill('fixture observation');
   await drawer.getByRole('button',{name:'保存草稿'}).click();
   drawer=page.getByRole('dialog',{name:'实验记录 · 记录-'+width});await drawer.waitFor();const eid=new URL(page.url()).searchParams.get('eln');
   await select(page,drawer,'选择下一状态','待审阅');await drawer.getByRole('button',{name:'确认状态'}).click();await drawer.getByText('待审阅',{exact:true}).first().waitFor();
   await drawer.locator('.ant-drawer-close').click();
   await page.getByText('成员与权限',{exact:true}).click();
   await select(page,page.locator('#d509-main'),'选择实验室成员','reviewer fixture');
   await page.locator('#d509-main').getByText('只读',{exact:true}).last().locator('xpath=ancestor::*[contains(concat(" ",normalize-space(@class)," ")," ant-select ")][1]').getByRole('combobox').click();
   await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:'审阅员'}).click();
   await page.getByRole('button',{name:'添加成员'}).click();await page.getByRole('button',{name:/确\s*定/}).click();await page.getByText('reviewer fixture',{exact:true}).first().waitFor();
   const reviewer=await fixturePage(width,'reviewer');
   try{
    await reviewer.page.goto(base+'/research-hub?'+new URLSearchParams({project:pid,kind:'eln',eln:eid}));
    const d=reviewer.page.getByRole('dialog',{name:'实验记录 · 记录-'+width});await d.waitFor();
    assert.equal(await d.getByRole('button',{name:'修订记录'}).count(),0);
    await select(reviewer.page,d,'选择下一状态','已审阅');await d.getByRole('button',{name:'确认状态'}).click();
    await d.getByText(/该版本由/).waitFor();assert.deepEqual(reviewer.errors,[]);
    await reviewer.page.screenshot({path:output+'/research-hub-reviewed-'+width+'.png'});
   }finally{await reviewer.page.close();}
   await page.reload();await page.getByText('reviewer fixture',{exact:true}).waitFor();
   await fit(page,width);assert.deepEqual(errors,[]);
   console.log(width+'px: actual database project, slot, QR, data provenance, cross-object link, ELN review by separate identity, reload');
  }catch(e){console.error('At '+page.url(),(await page.locator('#d509-main').innerText().catch(()=>'' )).slice(0,1500));throw e;}
  finally{await page.close();}
 }
}finally{await browser.close();}
