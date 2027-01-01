import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const month=new Date().toISOString().slice(0,7);
const date=month+'-15';
const fields=[{id:1,name:'实验名称',type:'text',primary:true,read_only:false,select_options:[]},{id:2,name:'进度',type:'single_select',primary:false,read_only:false,select_options:[{id:1,value:'待处理',color:'blue'},{id:2,value:'已完成',color:'green'}]},{id:3,name:'日期',type:'date',primary:false,read_only:false,select_options:[]}];
const views=['grid','gallery','kanban','calendar','form'].map((type,i)=>({id:i+11,type,name:['表格','画廊','看板','日历','表单'][i],order:i,filter_type:'AND',filters_disabled:false,filters:[],sortings:[],filter_groups:[]}));
const rows=Array.from({length:65},(_,i)=>({id:i+1,实验名称:'实验记录 '+String(i+1).padStart(2,'0'),进度:{id:i%2+1,value:i%2?'已完成':'待处理',color:'blue'},日期:date}));
const readOnly={preview:true,download:false,modify:false,delete:false,create:false,mkdir:false};
const writable={preview:true,download:true,modify:true,delete:true,create:true,mkdir:true};
const files=[{id:'readonly',source:'public',path:'00-view-only.txt',name:'00-view-only.txt',dir:false,size:24,created:date+'T12:00:00Z',modified:date+'T12:00:00Z',access:readOnly},
 ...Array.from({length:60},(_,i)=>({id:'file-'+i,source:'public',path:'file-'+String(i).padStart(2,'0')+'.txt',name:'file-'+String(i).padStart(2,'0')+'.txt',dir:false,size:24,created:date+'T12:00:00Z',modified:date+'T12:00:00Z',canEditText:true,access:writable}))];
async function viewport(page){
 const result=await page.locator('#d509-main').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,page:document.documentElement.scrollWidth,width:innerWidth}));
 assert.ok(result.page<=result.width+1&&result.scroll<=result.client+2,JSON.stringify(result));
}
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  let account='data-owner',role='admin';
  const errors=[],queries=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==new URL(base).origin)return r.abort();
   const p=u.pathname;if(!p.startsWith('/api/'))return r.continue();
   let data={},status=200;
   if(p==='/api/me')data={authenticated:true,id:account,name:account,roles:['lab-student'],permissions:[],e2e:true};
   else if(p==='/api/datatable/overview')data={admin:false,workspaces:[{id:1,name:'科研协作',role,is_owner:role==='admin',databases:[{id:2,name:'实验数据'}]}]};
   else if(p==='/api/datatable/databases/2/tables')data={tables:[{id:3,name:'实验记录'}]};
   else if(p==='/api/datatable/tables/3/fields')data={fields};
   else if(p==='/api/datatable/tables/3/views')data={views};
   else if(p.includes('/field-options'))data={field_options:{}};
   else if(p==='/api/datatable/tables/3/rows'){
    const pageNum=Number(u.searchParams.get('page')||1),size=Number(u.searchParams.get('size')||50);queries.push(Object.fromEntries(u.searchParams));
    data={count:rows.length,next:pageNum*size<rows.length?'next':null,previous:pageNum>1?'prev':null,results:rows.slice((pageNum-1)*size,pageNum*size)};
   }else if(p==='/api/datatable/workspaces/1/members')data={members:[{id:110,user_id:'owner',name:'所有者',email:'owner@invalid.local',permissions:'admin',is_owner:true},{id:111,user_id:'viewer',name:'查看者',email:'viewer@invalid.local',permissions:'viewer'}]};
   else if(p.endsWith('/comments'))data={comments:[]};
   else if(p==='/api/files/sources')data={sources:[{id:'public',label:'公共文件',shared:true,listable:true,writable:true,writePaths:[''],mkdirPaths:[''],deletePaths:[''],downloadPaths:['']}]};
   else if(p==='/api/files')data={source:'public',entries:files,dirs:[''],count:files.length,usage:{}};
   else if(p==='/api/files/trash')data={items:[],retentionDays:7};
   else if(p==='/api/agent/status')data={available:true,models:[],quotas:{messages_per_hour:10,messages_per_day:30,tokens_per_day:1000,max_sessions:4}};
   else {status=503;data={detail:'fixture API unavailable'};}
   return r.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/lab?tab=tables',{waitUntil:'domcontentloaded'});
   await page.getByText('实验记录 01',{exact:true}).first().waitFor({timeout:25000});
   await viewport(page);
   for(const label of ['画廊','看板','日历','表单']){
    await page.getByRole('tab',{name:label,exact:true}).click();
    if(label==='画廊')await page.locator('.d509-data-gallery').waitFor();
    if(label==='看板')await page.getByLabel('看板分组',{exact:true}).waitFor();
    if(label==='日历'){await page.getByLabel('日历日期字段').waitFor();await page.getByText(/当前月 · 65 条/).waitFor();assert.ok(queries.some(q=>q.date_field==='3'&&q.date_from.startsWith(month)));}
    if(label==='表单'){await page.getByLabel('表单记录').waitFor();await page.getByRole('button',{name:'下一条',exact:true}).click();await page.getByText('实验记录 02',{exact:true}).first().waitFor();}
    await viewport(page);
    if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-data-'+label+'-'+width+'.png'});
   }
   // Returning to a different view queries the new view and still pages beyond the old cap.
   await page.getByRole('tab',{name:'画廊',exact:true}).click();
   await page.locator('.d509-data-gallery').waitFor();
   await page.locator('.ant-pagination').getByTitle('2').click();
   await page.getByText('实验记录 51',{exact:true}).first().waitFor();
   assert.ok(queries.some(q=>q.page==='2'&&q.view_id==='12'));
   // Same exact per-entry permission in every file view; source-level grant is broader.
   for(const mode of ['list','grid','details','timeline']){
    await page.goto(base+'/files?source=public&view='+mode,{waitUntil:'domcontentloaded'});
    await page.getByText('00-view-only.txt',{exact:true}).first().waitFor({timeout:25000});await viewport(page);
    assert.ok(await page.getByText('仅预览',{exact:true}).first().isVisible());
    if(mode==='list'){
     const row=page.getByRole('row').filter({hasText:'00-view-only.txt'});
     await row.getByRole('button',{name:'更多操作'}).click();
     const dialog=page.getByRole('dialog');await dialog.getByText('预览文件',{exact:true}).waitFor();
     assert.equal(await dialog.getByText('下载文件',{exact:true}).count(),0);
     assert.equal(await dialog.getByText('重命名',{exact:true}).count(),0);
     await page.keyboard.press('Escape');
    }else if(mode==='grid'){await page.getByText(/共 61 项 · 每页 48 项/).waitFor();await page.locator('.ant-pagination').getByTitle('2').click();await page.getByText(/file-59.txt/).first().waitFor();}
   }
   await page.getByRole('button',{name:'账户菜单'}).click();
   await page.getByText('外观与字体',{exact:true}).click();
   const appearance=page.getByRole('dialog');
   await appearance.getByText('选择本地图片').waitFor();
   await appearance.getByText('深色',{exact:true}).click();
   await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
   // Both themes must honor the account's configured background tint. Exercise
   // the stylesheet contract without depending on ColorPicker's internal DOM.
   const tintStyles=await page.evaluate(()=>{
     const root=document.documentElement,main=document.getElementById('d509-main');
     const old=root.style.getPropertyValue('--d509-page-tint'),transition=main.style.transition;main.style.transition='none';
     root.style.setProperty('--d509-page-tint','#19406c');const a=getComputedStyle(main).backgroundColor;
     root.style.setProperty('--d509-page-tint','#6c4019');const b=getComputedStyle(main).backgroundColor;
     root.style.setProperty('--d509-page-tint',old);main.style.transition=transition;
     return [a,b];
   });
   assert.notEqual(tintStyles[0],tintStyles[1],'dark workspace must honor custom background tint');

   await appearance.getByText('大字 16',{exact:true}).click();
   const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=20;c.height=20;const ctx=c.getContext('2d');ctx.fillStyle='#336699';ctx.fillRect(0,0,20,20);return c.toDataURL('image/png').split(',')[1];});
   await appearance.locator('input[type=file]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
   await page.waitForFunction(()=>document.documentElement.dataset.wallpaper==='true');
   await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark'&&document.documentElement.style.getPropertyValue('--d509-font-size')==='16px');
   await appearance.getByRole('button',{name:/完\s*成/}).click();
   // Simulate second account on same browser, retain only its own preferences.
   account='data-viewer';role='viewer';
   await page.goto(base+'/lab?tab=tables',{waitUntil:'domcontentloaded'});
   await page.getByText('实验记录 01',{exact:true}).first().waitFor({timeout:25000});
   assert.equal(await page.evaluate(()=>document.documentElement.dataset.wallpaper),undefined);
   assert.notEqual(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--d509-font-size')),'16px');
   const newRows=page.getByRole('button',{name:/新增记录/});assert.ok(await newRows.first().isDisabled());
   assert.equal(await page.getByRole('button',{name:'删除记录'}).count(),0);
   await page.getByRole('button',{name:/成员与权限/}).click();
   const share=page.getByRole('dialog');await share.getByText('所有者',{exact:true}).first().waitFor();
   assert.equal(await share.getByRole('button',{name:/邀请/}).count(),0);
   assert.deepEqual(errors,[]);
   console.log(width+'px: five table views and paging, exact file permissions across four views, local appearance/account isolation verified');
  }finally{await page.close();}
 }
}finally{await browser.close()}
