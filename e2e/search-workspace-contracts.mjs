// Built-browser checks. All API responses are local synthetic fixtures.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487').origin;
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const phase=process.env.AUDIT_PHASE||'after', before=phase==='before', dataDir=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';
mkdirSync(dataDir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const audits=[];
const key='typedkey', target='批次 A/报告 #1.csv', filename='报告 #1.csv';
const toFile='/files?'+new URLSearchParams({source:'public',dir:'批次 A',focus:target});
const local=(title,url)=>({title,url,kind:'local',engine:'d509',category:'page'});
const hit=(q,results=[],extra={})=>({query:q,results,databases:[],count:results.length,webTotal:0,localTotal:results.length,page:1,pageSize:30,hasMore:false,...extra});
const auth={authenticated:true,id:'student',email:'student@local',name:'演示学生',roles:['lab-student'],permissions:[],e2e:true};
const entries=[target,'批次 B/'+filename,'批次 A/同目录对照.txt'].map((path,i)=>({id:'f'+i,name:path.split('/').at(-1),source:'public',path,dir:false,size:1024+i,modified:'2026-12-26T17:23:43Z',access:{preview:true,download:true,modify:false,delete:false,create:false,mkdir:false}}));
try{
 for(const width of (process.env.AUDIT_WIDTHS||'390,768,1440').split(',').map(Number)){
  const page=await browser.newPage({viewport:{width,height:width===390?844:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(8000);
  const req=[],inputQueries=[],events=[],errors=[];
  let errorOn=true;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===page.mainFrame())req.push(r.url());});
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()), p=u.pathname;
   if(u.origin!==base)return route.abort();
   if(!p.startsWith('/api/'))return route.continue();
   let data={},status=200;
   if(p==='/api/me')data=auth;
   else if(p==='/api/legacy-hit'){events.push(route.request().postDataJSON()?.path);return route.fulfill({status:204});}
   else if(p==='/api/search/categories')data={categories:[]};
   else if(p==='/api/search/suggest'){const q=u.searchParams.get('q')||'';inputQueries.push(q);data={suggestions:q?[q+' suggestion']:[],hot:[]};}
   else if(p==='/api/search'){
     const q=u.searchParams.get('q');
     if(q===key)data=hit(q,[local('正式文本入口','/translate?mode=text'),local('历史文本入口','/translation?campaign=test#raw'),local('精确文件',toFile)]);
     else if(q==='dbonly')data=hit(q,[],{databases:[{id:'fixture',source:'fixture',type:'species',title:'数据库独立命中',url:'https://example.test/example',snippet:'fixture'}]});
     else if(q==='degraded')data=hit(q,[],{databaseWarnings:['fixture temporarily unavailable']});
     else if(q==='retryme' && errorOn){status=503;data={detail:'fixture temporarily unavailable'};}
     else if(q==='retryme')data=hit(q,[local('恢复后的搜索结果','/start')]);
     else data=hit(q);
   }else if(p==='/api/files/sources')data={sources:[{id:'public',label:'公共资料',listable:true,writable:false,downloadPaths:[''],writePaths:[]}]};
   else if(p==='/api/files')data={source:'public',entries,dirs:['批次 A','批次 B'],count:entries.length,usage:{}};
   else if(p==='/api/next/v1/plot/meta')data={charts:[],samples:[],palettes:['npg'],libraries:{ok:true,libs:{}}};
   else if(p==='/api/next/v1/plot/jobs')data={items:[]};
   else if(p==='/api/services'||p==='/api/services/health')data={services:[]};
   else if(p==='/api/favorites')data={favorites:[]};
   else if(p==='/api/recent')data={recent:[]};
   else if(p.includes('/translate'))data={models:[],providers:[]};
   else if(p.includes('/shares'))data={shares:[],recipients:[]};
   else if(p.includes('/trash'))data={items:[]};
   return route.fulfill({status,json:data});
  });
  try{
   const t=Date.now();await page.goto(base+'/search');const box=page.getByPlaceholder(/搜索网页、论文/);await box.waitFor();
   const mountMs=Date.now()-t;
   await box.pressSequentially(key,{delay:18});
   const pop=page.locator('.ant-select-dropdown:visible').last();
   if(before)await page.waitForTimeout(500);else await pop.locator('.ant-select-item-option-content').filter({hasText:key+' suggestion'}).waitFor();
   if(!before)await page.waitForFunction(()=>{
     const popup=document.querySelector('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
     const rect=popup?.getBoundingClientRect();return rect && rect.y>=0 && rect.y<window.innerHeight;
   });
   const typedSuggestCallsBeforeSubmit=inputQueries.filter(q=>q===key).length;
   const popup=await pop.count()?await pop.boundingBox():null;
   const inViewport=Boolean(popup && popup.x>=-1 && popup.x+popup.width<=width+1);
   if(!before){assert.deepEqual(inputQueries.filter(Boolean),[key]);assert.ok(inViewport,'suggestion must fit '+width+' '+JSON.stringify({popup,input:await box.boundingBox(),body:await page.evaluate(()=>document.documentElement.scrollWidth)}));}
   await page.screenshot({path:dataDir+'/search-'+phase+'-'+width+'.png'});
   await page.locator('#d509-main').getByRole('button',{name:'搜索',exact:true}).click();
   await page.waitForURL(u=>u.searchParams.has('categories'));
   const submitsTyped=new URL(page.url()).searchParams.get('q')===key;
   if(before && !submitsTyped)await page.goto(base+'/search?q='+key);
   else assert.ok(submitsTyped,'the button must submit the current draft');
   const initialLoads=req.length;
   await page.getByRole('link',{name:'正式文本入口'}).click();
   const draft=page.getByPlaceholder('粘贴需要翻译的中文或英文内容');
   await draft.fill('原页面尚未保存的草稿');
   await page.goBack();await page.getByRole('link',{name:'历史文本入口'}).click();
   await page.waitForURL(/\/translate[?#]?/);
   const url=new URL(page.url()), draftKept=await draft.isVisible()&&await draft.inputValue()==='原页面尚未保存的草稿';
   if(!before){assert.equal(url.searchParams.get('mode'),'text');assert.equal(url.searchParams.get('campaign'),'test');assert.equal(url.hash,'#raw');assert.ok(draftKept,'alias navigation must not unmount the active page');}
   await page.goBack();await page.getByRole('link',{name:'精确文件'}).click();
   await page.getByText(filename,{exact:true}).first().waitFor();
   if(!before){
    await page.getByText('按完整路径定位').waitFor();
    assert.equal(await page.getByText(filename,{exact:true}).count(),1);
    assert.equal(await page.getByText('同目录对照.txt',{exact:true}).count(),0);
    await page.getByRole('button',{name:'显示目录'}).click();await page.getByText('同目录对照.txt',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('dir'),'批次 A');
    assert.equal(await page.getByText(filename,{exact:true}).count(),1);
   }
   const routeLoads=req.length;assert.equal(routeLoads,initialLoads,'internal result links must not reload the document');
   if(!before){
    const strip=page.getByRole('tablist',{name:'已打开的工作区'});await strip.getByRole('tab',{selected:true}).press('Home');
    await page.waitForURL(u=>u.pathname==='/search');
    assert.equal(await strip.getByRole('tab',{selected:true}).getAttribute('tabindex'),'0');
    await box.fill('dbonly');await box.press('Enter');await page.waitForURL(u=>u.searchParams.get('q')==='dbonly');
   }else await page.goto(base+'/search?q=dbonly');
   await page.locator('#d509-main').waitFor();
   if(!before){await page.getByRole('link',{name:'数据库独立命中'}).waitFor();assert.equal(await page.getByText(/没有找到与/).count(),0);}
   await page.goto(base+'/search?q=degraded');if(!before){await page.getByText('部分数据库未响应').waitFor();assert.equal(await page.getByText(/没有找到与/).count(),0);}
   if(!before){
    await page.goto(base+'/search?q=retryme');const retry=page.getByRole('button',{name:'重新搜索'});await retry.waitFor({timeout:15000});errorOn=false;await retry.click();await page.getByRole('link',{name:'恢复后的搜索结果'}).waitFor();
    await page.goto(base+'/colors?campaign=test#palette');const modal=page.getByRole('dialog',{name:'选择配色'});await modal.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('campaign'),'test');await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).searchParams.has('panel'),false);
    assert.deepEqual(events.filter(v=>v==='/translation'),['/translation']);
    assert.deepEqual(errors,[]);
   }
   audits.push({phase,width,mountMs,typedSuggestCallsBeforeSubmit,submitsTyped,popupFits:inViewport,draftKept,routeLoads});
  }catch(e){console.error('failed at',page.url(),await page.locator('#d509-main').innerText().then(v=>v.slice(0,1000)).catch(()=>''));throw e;}finally{await page.close();}
 }
}finally{await browser.close();}
writeFileSync(dataDir+'/search-'+phase+'.json',JSON.stringify(audits,null,2));console.log(JSON.stringify(audits));
