// Production bundle and local UI smoke; no external APIs, credentials or data.
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
const base=process.env.LAB_PREVIEW_BASE || 'http://127.0.0.1:4487';
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) throw Error('local preview only');
const entry=await (await fetch(base)).text();
const assets=[...new Set([...entry.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map(x=>x[1]))];
assert.ok(assets.length>0);
assert.ok(!assets.some(x=>x.includes('vendor-conversation')), 'optional chat library entered document preloads');
let gzipBytes=0;
for(const file of assets){
 const response=await fetch(new URL(file,base));
 assert.ok(response.ok);
 gzipBytes+=gzipSync(Buffer.from(await response.arrayBuffer()),{level:9}).length;
}
assert.ok(gzipBytes<480000,'document eager JS gzip budget exceeded: '+gzipBytes);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN || undefined});
async function fixturePage(width){
 const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
 page.setDefaultTimeout(12000);
 const errors=[], requests=[];
 if(width===768) await page.addInitScript(()=>{
   localStorage.setItem('labspace.theme','dark');
   localStorage.setItem('labspace.primary','#ffff00');
 });
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',r=>requests.push(r.url()));
 await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   const path=url.pathname;
   if(url.origin!==new URL(base).origin) return route.abort();
   if(path.startsWith('/apps/')) return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture embed</title><p>本地嵌入夹具</p>'});
   if(!path.startsWith('/api/')) return route.continue();
   let payload;let status=200;
   if(path==='/api/me') payload={authenticated:true,id:'shell-fixture',name:'本地验证',roles:['lab-student'],permissions:[],e2e:true};
   else if(path==='/api/agent/status') payload={available:true,models:[],quotas:{messages_per_hour:10,messages_per_day:30,tokens_per_day:1000,max_sessions:4}};
   else if(path==='/api/drawings') payload={drawings:[]};
   else if(path==='/api/agent/models') payload={models:[]};
   else if(path==='/api/agent/sessions') payload={sessions:[]};
   else if(path==='/api/files/sources') payload={sources:[{id:'public',label:'本地文件',listable:true,writable:false,writePaths:[],downloadPaths:[]}]};
   else if(path==='/api/files') payload={source:'public',entries:[],dirs:[''],count:0,usage:{}};
   else if(path.endsWith('/parse-gjson')) payload={gjson:{name:'本地浏览记录',sequence:'AAAA',length:4,topology:'linear',features:[],enzymes:[]}};
   else {status=503;payload={detail:'此服务未在隔离夹具中启用'};}
   return route.fulfill({status,json:payload});
 });
 return {page, errors, requests};
}
const routes=[
 ['/',/工作台|实验室|D509/],
 ['/drawio',null],
 ['/translate',/翻译/],
 ['/literature',/文献|检索/],
 ['/workbench',/工作台|工作空间|科研/],
 ['/knowledge',/知识库|知识/],
 ['/files?source=public&view=list',/文件|目录/],
 ['/bio-tools',/质粒|序列|生物/],
 ['/agent',/助手|Agent|对话/],
];
try {
 for(const width of [390,768,1440]){
  const {page,errors}=await fixturePage(width);
  try{
   for(const [path,expected] of routes){
    await page.goto(base+path,{waitUntil:'domcontentloaded'});
    const main=page.locator('#d509-main');
    if(path==='/drawio'){
      await main.getByTitle('draw.io 流程图编辑器',{exact:true}).waitFor({timeout:25000});
      await main.getByRole('button',{name:'保存图形',exact:true}).waitFor();
      assert.equal(await main.locator('iframe').count(),1,'draw.io is the default editor');
    }else await main.getByText(expected).first().waitFor({timeout:25000});
    assert.equal(await page.getByText('页面出现异常',{exact:true}).count(),0,path);
    assert.deepEqual(errors,[],path);
    const bounds=await page.evaluate(()=>{
      const main=document.querySelector('#d509-main');
      return {doc:document.documentElement.scrollWidth,view:innerWidth,main:main.scrollWidth,available:main.clientWidth};
    });
    assert.ok(bounds.doc<=bounds.view,path+JSON.stringify(bounds));
    assert.ok(bounds.main<=bounds.available+1,path+' content overflow '+JSON.stringify(bounds));
    if(width===768) {
      await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
      const brand=await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--d509-primary').trim());
      assert.ok(/^#[0-9a-f]{6}$/i.test(brand),brand);
    }
   }
   console.log(width+'px: 9 built portal routes loaded without uncaught runtime errors');
  } finally {await page.close();}
 }
 const {page,errors,requests}=await fixturePage(1440);
 try{
  await page.goto(base+'/drawio',{waitUntil:'domcontentloaded'});
  await page.locator('#d509-main').getByTitle('draw.io 流程图编辑器',{exact:true}).waitFor();
  assert.ok(!requests.some(url=>url.includes('vendor-conversation') && url.endsWith('.js')), 'chat bundle fetched on ordinary route');
  await page.getByRole('button',{name:'打开全站 AI 助手'}).click();
  await page.getByText('D509 全站 AI 助手已就绪',{exact:true}).waitFor({timeout:25000});
  assert.ok(requests.some(url=>url.includes('vendor-conversation') && url.endsWith('.js')), 'assistant did not request optional chunk');
  await page.keyboard.press('Escape');
  await page.getByText('D509 全站 AI 助手已就绪',{exact:true}).waitFor({state:'hidden'});
  await page.keyboard.press('Control+j');
  await page.getByText('D509 全站 AI 助手已就绪',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Global assistant: initial route deferred chat bundle, button and shortcut opened it; eager gzip JS '+gzipBytes+' bytes');
 } finally {await page.close();}
} finally {await browser.close()}
