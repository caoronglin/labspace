// Local built portal + deterministic API fixtures. No credentials or live files.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=process.env.LAB_PREVIEW_BASE || 'http://127.0.0.1:4487';
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) throw Error('local preview only');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN || undefined});
try {
 for(const width of [390,768,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 const file={id:'fixture',source:'public',path:'report.txt',name:'report.txt',dir:false,canEditText:true,size:50000,created:'2026-12-01T00:00:00Z',modified:'2026-12-01T00:00:00Z'};
 const requests=[];
 page.setDefaultTimeout(20000);
 await page.route('**/api/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   let payload={}; let status=200;
   if(path==='/api/me') payload={authenticated:true,id:'test',name:'本地验证',roles:['lab-student'],permissions:[],e2e:true};
   else if(path==='/api/files/sources') payload={sources:[{id:'public',label:'测试文件',listable:true,writable:true,writePaths:[''],downloadPaths:['']}]};
   else if(path==='/api/files') payload={source:'public',entries:[file],dirs:[''],count:1,usage:{}};
   else if(path.endsWith('/fixture/content')) {
     if(route.request().method()==='GET') payload={text:'line\n'.repeat(12000),etag:'v1'};
     else {requests.push(route.request().postDataJSON()); status=409;payload={error:'内容已改变'};}
   } else {status=503;payload={detail:'无关测试服务未启用'};}
   await route.fulfill({status,json:payload});
 });
 await page.goto(base+'/files?source=public&view=list', {waitUntil:'domcontentloaded'});
 await page.locator('.d509-files-table').waitFor();
 await page.getByText('report.txt',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'更多操作'}).first().click();
 const sheet=page.getByRole('dialog',{name:'文件操作'});
 await sheet.getByText('在线编辑',{exact:true}).click();
 const editor=page.getByRole('dialog',{name:/在线编辑/});
 const input=editor.getByRole('textbox',{name:'文件内容'});
 await input.waitFor();
 // Measure the exact dialog containing the editor using its actual DOM rect.
 // Headless Chromium versions can stall Playwright's protocol boundingBox
 // query on the large textarea dialog after opening; this still asserts the
 // same physical viewport boundary without involving another modal.
 const bounds=await page.evaluate(()=>{
   const element=document.querySelector('textarea[aria-label="文件内容"]');
   const dialog=element?.closest('[role="dialog"]');
   if(!dialog)return null;
   const rect=dialog.getBoundingClientRect();
   return {x:rect.x,width:rect.width,editorHeight:element.clientHeight,editors:document.querySelectorAll('textarea').length};
 });
 assert.ok(bounds && bounds.x>=-1 && bounds.x+bounds.width<=width+1,JSON.stringify(bounds));
 assert.ok(bounds.editorHeight<=610 && bounds.editors===1,'large file must use a single bounded editor '+JSON.stringify(bounds));
 assert.equal(await input.inputValue(),'line\n'.repeat(12000));
 assert.ok(await editor.locator('[aria-hidden=true] div').count()<100);
 await input.fill('changed in browser');
 await page.getByRole('button',{name:/^关\s*闭$/}).last().click();
 await page.getByRole('button',{name:'继续编辑'}).click();
 assert.equal(await input.inputValue(),'changed in browser');
 await editor.locator('button').filter({hasText:/^保\s*存$/}).click();
 const overwrite=page.getByRole('button',{name:'覆盖保存'});
 await overwrite.waitFor(); assert.ok(await overwrite.isDisabled());
 assert.deepEqual(requests,[{text:'changed in browser',etag:'v1'}]);
 file.canEditText=false;
 await page.reload();
 await page.getByText('report.txt',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'更多操作'}).first().click();
 const menu=page.getByRole('dialog',{name:'文件操作'}).getByRole('menu');
 await menu.waitFor();
 assert.equal(await menu.getByText('在线编辑',{exact:true}).count(),0);
 if(width===1440) {
   file.canEditText=true;
   await page.goto(base+'/files?source=public&view=timeline',{waitUntil:'domcontentloaded'});
   await page.getByText('report.txt',{exact:true}).first().waitFor();
   assert.equal(await page.locator('.d509-files-table').count(),0);
   await page.getByRole('button',{name:'更多操作'}).first().click();
   await page.getByRole('dialog',{name:'文件操作'}).getByText('在线编辑',{exact:true}).click();
   await page.getByRole('textbox',{name:'文件内容'}).waitFor();
 }
 console.log(width+'px Files page: 12001 lines, bounded gutter, cancel/discard dialog and ETag conflict guard passed');
 await page.close();
 }
} finally {await browser.close()}
