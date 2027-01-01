// Runs on a local Pages artifact or the verified public demo; synthetic data only.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.PAGES_PREVIEW_URL||'http://127.0.0.1:4618/labspace/');
assert.ok(['127.0.0.1','localhost','caoronglin.github.io'].includes(base.hostname)&&base.pathname==='/labspace/');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{for(const width of [390,768,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 await page.addInitScript(()=>{window.domLongTasks=[];new PerformanceObserver(l=>window.domLongTasks.push(...l.getEntries().map(e=>e.duration))).observe({type:'longtask',buffered:true});});
 try{
  const nav=page.getByRole('navigation',{name:'公开预览入口'}),main=page.locator('#d509-main');
  const rows=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base.href);await main.getByText('文件空间',{exact:true}).first().waitFor();
  const measure=async name=>rows.push(await page.evaluate(label=>({label,nodes:document.querySelectorAll('*').length,active:document.querySelector('[data-workspace-active="true"]')?.querySelectorAll('*').length??0,hidden:[...document.querySelectorAll('[data-workspace-active="false"]')].reduce((n,x)=>n+x.querySelectorAll('*').length,0),tabs:document.querySelectorAll('[role="tablist"][aria-label="已打开的工作区"] [role=tab]').length,overflow:document.documentElement.scrollWidth>innerWidth+1,longTasks:window.domLongTasks.length}),name));
  await measure('首页');
  for(const [link,ready] of [['科研课题','打开课题'],['HPC','读取本人作业'],['Agent','查看示例数据记录'],['互动实训','跳转课件页'],['流程图','下载 .drawio 示例']]){
   const start=Date.now();await nav.getByRole('link',{name:link,exact:true}).click();await main.getByRole(link==='互动实训'?'combobox':'button',{name:ready}).first().waitFor();await measure(link);rows.at(-1).switchMs=Date.now()-start;
  }
  await nav.getByRole('link',{name:'首页',exact:true}).click();await main.getByText('文件空间',{exact:true}).first().waitFor();await measure('返回首页');
  // Local draft/search state must survive switching away, not merely the tab label.
  const tabs=page.getByRole('tablist',{name:'已打开的工作区'});
  await tabs.getByRole('tab',{name:'科研课题',exact:true}).click();
  await main.getByRole('button',{name:'打开课题'}).click();
  await main.getByRole('button',{name:'查看样本'}).click();
  const search=main.getByPlaceholder('名称、编号、字段');
  await search.fill('叶片');
  const savedHash=await page.evaluate(()=>location.hash);
  await tabs.getByRole('tab',{name:'流程图设计'}).click();
  await main.getByRole('button',{name:'下载 .drawio 示例'}).waitFor();
  await tabs.getByRole('tab',{name:'科研课题',exact:true}).click();
  await search.waitFor();
  assert.equal(await search.inputValue(),'叶片');
  assert.equal(await page.evaluate(()=>location.hash),savedHash);
  console.log(JSON.stringify({width,rows,errors,statePreserved:true}));
  assert.deepEqual(errors,[]);assert.ok(rows.every(r=>!r.overflow));
  if(process.env.STRICT_DOM==='1')assert.ok(rows.at(-1).hidden===0&&rows.at(-1).tabs===6,'inactive workspaces left connected DOM');
 }finally{await page.close();}
}}finally{await browser.close();}
