import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const date='2026-W48';
const access={preview:true,download:true,modify:true,delete:false};
const materials=[{name:'高温胁迫实验结果及本次组会汇报非常长的文件名.pptx',path:date+'/高温胁迫实验结果及本次组会汇报非常长的文件名.pptx',category:'presentation',size:4320,modified:'2026-11-24T10:00:00Z',access},{name:'结果表.csv',path:date+'/结果表.csv',category:'data',size:360,modified:'2026-11-24T10:00:00Z',access}];
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  let teacher=false,available=true,newFile=false; const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==new URL(base).origin)return route.abort();
   if(!u.pathname.startsWith('/api/'))return route.continue();
   let data={},status=200;
   const entries=newFile?[...materials,{...materials[0],name:'新同步材料.pdf',path:date+'/新同步材料.pdf',category:'document'}]:materials;
   if(u.pathname==='/api/me')data={authenticated:true,id:teacher?'meeting-teacher':'meeting-student',name:'测试账号',isTeacher:teacher,isAdmin:false,roles:teacher?['lab-teacher']:['lab-student'],permissions:[],e2e:true};
   else if(u.pathname==='/api/meetings/weeks')data={weeks:[{yearWeek:date,grants:[],fileCount:entries.length,sizeBytes:4680,compressed:false,compressedAt:''}],currentWeek:'2026-W49',total:1,storageAvailable:available};
   else if(u.pathname.includes('/api/meetings/weeks/'))data={yearWeek:date,files:available?entries:[],total:entries.length,storageAvailable:available,categories:{presentation:1,data:1,document:newFile?1:0}};
   else if(u.pathname==='/api/files/trash')data={items:[],retentionDays:7};
   else if(u.pathname==='/api/files/sources')data={sources:[{id:'meeting',label:'组会汇报',listable:true,shared:true}]};
   else if(u.pathname==='/api/files')data={entries:entries.map((e,i)=>({...e,source:'meeting',dir:false,id:String(i)})),source:'meeting',dirs:[date],count:entries.length};
   else if(u.pathname==='/api/lab-shared/mine')data={granted:false};
   else{status=503;data={detail:'fixture unavailable'};}
   return route.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/meetings',{waitUntil:'domcontentloaded'});
   await page.getByText('结果表.csv',{exact:true}).waitFor({timeout:20000});
   const dims=()=>page.locator('#d509-main').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,doc:document.documentElement.scrollWidth,width:innerWidth}));
   let d=await dims();assert.ok(d.scroll<=d.client+2&&d.doc<=d.width+1,JSON.stringify(d));
   assert.equal(await page.getByRole('button',{name:'管理授权',exact:true}).count(),0);
   assert.equal(await page.getByRole('button',{name:/删除 .*文件名/}).count(),0);
   await page.getByLabel('搜索组会材料').fill('结果表');
   await page.getByText('结果表.csv',{exact:true}).waitFor();
   assert.equal(await page.getByText(materials[0].name,{exact:true}).count(),0);
   await page.getByLabel('搜索组会材料').fill('');
   newFile=true; await page.getByRole('button',{name:/刷\s*新/,exact:true}).click();
   await page.getByText('新同步材料.pdf',{exact:true}).waitFor();
   await page.getByRole('button',{name:'定位文件',exact:true}).first().click();
   await page.waitForURL('**/files?*source=meeting*');
   assert.equal(new URL(page.url()).searchParams.get('dir'),date);
   available=false;
   await page.goto(base+'/meetings',{waitUntil:'domcontentloaded'});
   await page.getByText('材料尚未同步',{exact:true}).waitFor();
   available=true;teacher=true;
   await page.goto(base+'/meetings?teacher-fixture=1',{waitUntil:'domcontentloaded'});
   await page.getByText('管理授权',{exact:true}).waitFor();
   await page.getByRole('button',{name:/2026-W49/}).waitFor();
   assert.deepEqual(errors,[]);
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-meetings-'+width+'.png'});
   console.log(width+'px: classification, search, live file refresh, cross-page link, denied actions and teacher new-week entry verified');
  }catch(e){console.error('meeting fixture',width,await page.locator('body').innerText());throw e}finally{await page.close()}
 }
}finally{await browser.close()}
