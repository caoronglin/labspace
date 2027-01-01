import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{for(const width of [390,768,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 const errors=[],writes=[];let enabled=false;
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==base.origin)return route.abort();
   if(!u.pathname.startsWith('/api/'))return route.continue();
   if(u.pathname==='/api/admin/features/lab-operations'&&req.method()==='PUT'){enabled=req.postDataJSON().enabled;writes.push(enabled);return route.fulfill({json:{labOperations:enabled}});}
   const json=u.pathname==='/api/me'?{authenticated:true,id:'fixture-admin',name:'Fixture administrator',isAdmin:true,roles:['lab-admin'],permissions:[],e2e:true}:u.pathname==='/api/features'?{labOperations:enabled}:u.pathname==='/api/admin/info'?{disk:{total:100,used:50,free:50},containers:[],host:{},auth:{}}:u.pathname==='/api/admin/health'?{services:[]}:u.pathname==='/api/lab-management/calendar'?{bookings:[],research:[],personal:[],duties:[]}:u.pathname==='/api/lab-management/duties'?{items:[],canManage:true}:u.pathname==='/api/services'?{services:[]}:u.pathname==='/api/lab-management/notices'?{items:[],unread:0}:{};
   return route.fulfill({json});
  });
  await page.goto(new URL('/admin/settings',base).href);
  const toggle=page.getByRole('switch',{name:'实验室运营'});
  await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');await toggle.click();
  await page.getByText('实验室运营已启用',{exact:true}).waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await page.reload();await toggle.waitFor();await page.waitForFunction(()=>document.querySelector('[role=switch][aria-label="实验室运营"]')?.getAttribute('aria-checked')==='true');
  await toggle.click();await page.getByRole('button',{name:'保留启用'}).click();
  assert.deepEqual(writes,[true]);await toggle.click();await page.getByRole('button',{name:'暂停运营',exact:true}).click();
  await page.getByText('实验室运营已暂停',{exact:true}).first().waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await page.goto(new URL('/lab-management',base).href);await page.getByLabel('实验室运营已暂停').waitFor();
  assert.equal(await page.getByRole('button',{name:'管理功能开关'}).count(),1);assert.deepEqual(writes,[true,false]);assert.deepEqual(errors,[]);
  console.log(width,'admin enable/reload/cancel/disable and disabled deep link passed');
 }finally{await page.close();}
}}finally{await browser.close();}
