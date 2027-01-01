import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const files=Array.from({length:600},(_,i)=>({name:'file-'+(i+1)+'.txt',path:'/project/file-'+(i+1)+'.txt',type:'file',size:16,mtime:0,mode:420}));
const folder={name:'project',path:'/project',type:'dir',size:0,mtime:0,mode:493};
const session={id:'fixture',connectionId:'fixture',name:'Synthetic fixture',host:'test.invalid',port:22,username:'fixture',createdAt:0,lastActiveAt:0,websocketAttached:false};
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}),seen=[],errs=[];
 page.on('pageerror',e=>errs.push(e.message));
 try{
 await page.route('**/*',async route=>{
 const url=new URL(route.request().url()),p=url.pathname;
 if(url.origin!==base.origin)return route.abort();
 if(!p.startsWith('/api/')&&!p.startsWith('/ssh-api/'))return route.continue();
 if(p.endsWith('/fixture/files')){const path=url.searchParams.get('path');seen.push(path);return route.fulfill({json:{path:path==='.'?'/':path,entries:path==='/project'?files:[folder]}});}
 const data=p==='/api/me'?{authenticated:true,id:'synthetic',name:'Fixture',permissions:[],e2e:true}:p==='/api/features'?{labOperations:false}:p.endsWith('/connections')?{connections:[]}:p.endsWith('/sessions')?{sessions:[session],limits:{perUser:1,global:1}}:p.endsWith('/audit')?{entries:[]}:p==='/api/services'?{services:[]}:{};
 return route.fulfill({json:data});
 });
 await page.goto(new URL('/ssh?tab=files',base).href);
 await page.getByText('project',{exact:true}).click();
 await page.getByText('当前目录：/project · 共 600 项',{exact:true}).waitFor();
 const holder=page.locator('.ant-table-tbody-virtual-holder');await holder.waitFor();
 const items=await holder.getByText(/^file-\d+\.txt$/).count();assert.ok(items>0&&items<100,String(items));
 await holder.hover();
 for(let n=0;n<3;n++){await page.mouse.wheel(0,50000);await page.waitForTimeout(200);}
 await page.getByText('file-600.txt',{exact:true}).waitFor({timeout:5000});
 await page.getByRole('button',{name:'工作区首页'}).click();await page.locator('#d509-main').getByText('文件空间',{exact:true}).first().waitFor();
 await page.getByRole('tablist',{name:'已打开的工作区'}).getByRole('tab',{name:'SSH 工作台'}).click();
 await page.getByText('当前目录：/project · 共 600 项',{exact:true}).waitFor();
 await page.waitForFunction(()=>location.search.includes('tab=files'));
 assert.equal(seen.at(-1),'/project');assert.deepEqual(errs,[]);console.log(width,'600 files, rendered buttons',items,'directory retained after tab switch');
 }finally{await page.close();}
}}finally{await browser.close();}
