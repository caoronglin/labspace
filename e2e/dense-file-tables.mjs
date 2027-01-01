import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const entry={id:'matrix',source:'public',path:'matrix.vcf',name:'matrix.vcf',dir:false,size:2048,created:'2026-12-01T00:00:00Z',modified:'2026-12-01T00:00:00Z'};
const rows=[['ID','Count'],...Array.from({length:300},(_,i)=>['record-'+(i+1),String(i)])];
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.route('**/*',async route=>{
 const path=new URL(route.request().url());if(path.origin!==base.origin)return route.abort();if(!path.pathname.startsWith('/api/'))return route.continue();
 const data=path.pathname==='/api/me'?{authenticated:true,id:'sample',name:'Synthetic demo',permissions:[],e2e:true}:path.pathname==='/api/features'?{labOperations:false}:path.pathname==='/api/files/sources'?{sources:[{id:'public',label:'公共文件',listable:true,writable:true,writePaths:[''],downloadPaths:['']}]}:path.pathname==='/api/files'?{source:'public',entries:[entry],dirs:[''],count:1,usage:{}}:path.pathname==='/api/files/matrix/preview'?{kind:'table',format:'VCF',rows}:path.pathname==='/api/services'?{services:[]}:{};
 return route.fulfill({json:data});
 });
 await page.goto(new URL('/files?source=public&view=list',base).href);
 await page.getByText('matrix.vcf',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'更多操作'}).first().click();await page.getByRole('dialog',{name:'文件操作'}).getByText('预览文件',{exact:true}).click();
 const dialog=page.getByRole('dialog').filter({hasText:'record-1'});await dialog.waitFor();
 assert.ok(await dialog.locator('tbody tr').count()<=51);
 assert.equal(await dialog.getByText('record-300',{exact:true}).count(),0);
 const next=dialog.locator('.ant-pagination-next button');await next.click();await dialog.getByText('record-51',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);console.log(width,'300 records; <=50 data rows mounted, next page accessible');
 }finally{await page.close();}
}}finally{await browser.close();}
