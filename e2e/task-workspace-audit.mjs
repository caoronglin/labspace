// Real production-browser layout and interaction audit; no production credentials/data.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const output=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';
const phase=process.env.AUDIT_PHASE||'before';
const auditDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const offsetDay=offset=>new Date(Date.parse(auditDay+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
const widths=(process.env.AUDIT_WIDTHS||'1845,390,768,1440').split(',').map(Number);
mkdirSync(output,{recursive:true});
// Synthetic catalogue derived from the checked-in 243 tool names. The tested
// fields below are the exact public OpenAPI contract reviewed for this release.
const tools=[...readFileSync(new URL('../frontend/src/pages/snapotterCatalog.ts',import.meta.url),'utf8').matchAll(/'([^/']+)\/([^']+)': \{ name: '([^']+)', desc: '([^']+)'/g)].map(([,section,id,name,description])=>({
 section,id,name,description,accept:section==='image'?'.png,.jpg':'.pdf',
 inputMode:id==='merge-pdf'?'multiple':id==='sign-pdf'?'unsupported':'single',
 minFiles:id==='merge-pdf'?2:id==='sign-pdf'?0:1,maxFiles:id==='merge-pdf'?20:id==='sign-pdf'?0:1,
 settingsHint:id==='ai-canvas-expand'?['extendTop','extendRight','extendBottom','extendLeft'].map((v,i)=>'- `'+v+'` (integer >=0, default 0) - Pixels to extend '+['upward','rightward','downward','leftward'][i]).join('\n')+'\n- `tier` (string, default fast) - One of: fast, high.\n- `format` (string, default auto) - One of: auto, png, jpeg, webp.\n- `quality` (integer 1-100, default 95) - Output quality':id==='compress'?'- `quality` (integer 1-100, default 80) - Output image quality':''}));
const services=['bioinfo-training','drawio','jbrowse','searxng','translate','ssh','snapotter','primer'].map((id,i)=>({id,name:['生信实验实训平台','流程图设计','公共基因组','文献检索','论文翻译','SSH 工作台','文件工坊','引物设计'][i],category:i===0?'learn':'research',description:'隔离审查服务',enabled:true,health:{status:'up'}}));
const p=(key,label,type='text',value='')=>({key,label,type,default:value});
const charts=[{id:'bar',name:'柱状图',group:'基础统计',description:'比较不同组的数值',columns:'category,value,group',library:'seaborn',params:[p('x','横轴'),p('y','纵轴'),p('group','分组')]},{id:'line',name:'折线图',group:'基础统计',description:'数值随时间变化',columns:'time,value,group',library:'seaborn',params:[p('x','横轴'),p('y','纵轴'),p('group','分组')]},{id:'tree',name:'系统发育树',group:'进化',description:'序列亲缘关系',columns:'Newick',library:'ete3 + Biopython',params:[p('newick','Newick')]}];
const samples=[{id:'bar-growth',name:'处理组生长量',chart:'bar',data:'category,value,group\nA,1,WT\nB,2,WT',params:{x:'category',y:'value',group:'group'}},{id:'line-dose',name:'剂量响应曲线',chart:'line',data:'time,value,group\n1,0.1,R1\n2,0.3,R1\n3,0.5,R1',params:{x:'time',y:'value',group:'group'}}];
const selected=new Set((process.env.AUDIT_PAGES||'home,bio,workshop,files,papers,plot').split(','));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const results=[];
try{
 for(const width of widths){
  for(const [name,path] of Object.entries({home:'/',bio:phase==='before'?'/bio-tools':'/bio-tools?mode=catalog',workshop:'/snapotter?section=image&tool=ai-canvas-expand',files:'/files?source=users',papers:'/literature?tab=daily',plot:'/plot'})){
   if(!selected.has(name))continue;
   const page=await browser.newPage({viewport:{width,height:width===390?844:927},reducedMotion:'reduce'});
   const errors=[],requests=[],uploads=[];let documentNavigations=0,poll=0;const favoriteIds=new Set();
   await page.addInitScript(()=>{window.__auditTasks=[];try{new PerformanceObserver(l=>{window.__auditTasks.push(...l.getEntries().map(e=>e.duration))}).observe({type:'longtask',buffered:true})}catch{}});
   page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{requests.push(new URL(r.url()).pathname);if(r.isNavigationRequest()&&r.frame()===page.mainFrame())documentNavigations++});
   await page.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
    const path=u.pathname;let data={},status=200;
    if(!path.startsWith('/api/'))return r.continue();
    if(path==='/api/me')data={authenticated:true,id:'workspace-audit',name:'科研测试账户',roles:['lab-student'],permissions:[],e2e:true};
    else if(path==='/api/services'||path==='/api/services/health')data={services};
    else if(path==='/api/favorites')data={favorites:[...favoriteIds]};
    else if(path.startsWith('/api/favorites/')){const id=decodeURIComponent(path.split('/').at(-1));if(r.request().method()==='DELETE')favoriteIds.delete(id);else favoriteIds.add(id);data={ok:true};}
    else if(path==='/api/search/suggest')data={suggestions:[u.searchParams.get('q')+' 示例'],hot:[]};
    else if(path==='/api/announcements')data={announcements:[{id:'a',title:'实验教学安排',content:'下周轮到第二小组分享实验记录。',created_at:'2026-12-31'}]};
    else if(path==='/api/saying')data={text:'实验需要准确记录',author:'',date:'2026-12-31'};
    else if(path==='/api/weather'||path.startsWith('/api/weather/'))data={city:'测试城市',current:{temperature:12,code:2,description:'多云'}};
    else if(path==='/api/background/daily')return r.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=','base64')});
    else if(path==='/api/workbench/summary')data={today:{dueToday:[],overdue:[]},stats:{activeTasks:0}};
    else if(path.includes('/snapotter/status'))data={configured:true,up:true,toolCount:tools.length,detail:'隔离服务'};
    else if(path.includes('/snapotter/tools'))data={tools};
    else if(path==='/api/snapotter/run'){uploads.push({tool:u.searchParams.get('tool_id'),body:r.request().postDataBuffer().toString('latin1')});poll=0;data={jobId:'workshop-'+uploads.length,status:'queued'};}
    else if(path.startsWith('/api/snapotter/jobs/'))data={jobId:path.split('/').at(-1),status:++poll>1?'completed':'running',...(poll>1?{result:{downloadUrl:'/api/v1/files/test-output.pdf'}}:{})};
    else if(path==='/api/files/sources')data={sources:[{id:'users',label:'个人文件',listable:true,writable:true,writePaths:[''],downloadPaths:['']},{id:'public',label:'公共资料',listable:true,writable:false,writePaths:[],downloadPaths:['']}]};
    else if(path==='/api/files')data={source:u.searchParams.get('source')||'users',entries:[{id:'folder',name:'drawio',path:'drawio',source:'users',dir:true,size:337,modified:'2026-12-20T17:23:43Z',access:{preview:true,download:true,modify:true,delete:true,create:true,mkdir:true}}],dirs:['drawio'],count:1,usage:{}};
    else if(path==='/api/files/trash')data={items:[],retentionDays:7};
    else if(path==='/api/daily-papers/subscriptions/run')data={ok:true,total:1,done:1,failed:0};
    else if(path.includes('/daily-papers/subscriptions'))data={subscriptions:[{topic:'RNA-seq',limit:10,enabled:true,lastRun:'2026-12-31T05:01:45Z',lastCount:1}]};
    else if(path==='/api/daily-papers')data={day:auditDay,topic:'RNA-seq',source:'openalex',count:1,total:1,windowStart:offsetDay(-6),windowEnd:auditDay,status:'ok',papers:[{title:phase==='before'?'Computation for ChIP-seq and RNA-seq studies':'RNA-seq temporal profiling (synthetic audit record)',year:phase==='before'?2009:Number(auditDay.slice(0,4)),publishedDate:phase==='before'?undefined:offsetDay(-1),doi:'10.1000/fixture',venue:'测试期刊',authors:['A. Lee'],source:'openalex',citations:5,abstract:'隔离测试摘要'}]};
    else if(path==='/api/next/v1/plot/meta')data={charts,samples,libraries:{ok:true,libs:{}},palettes:['npg']};
    else if(path==='/api/next/v1/plot/jobs')data={items:[]};
    else if(path==='/api/agent/status')data={available:true,models:[],quotas:{messages_per_hour:10,messages_per_day:30,tokens_per_day:1000,max_sessions:4}};
    else if(path==='/api/agent/models')data={models:[]};
    else if(path==='/api/agent/sessions')data={sessions:[]};
    else {status=503;data={detail:'隔离夹具未启用此 API'};}
    return r.fulfill({status,json:data});
   });
   const start=Date.now();
   try{
    await page.goto(base+path,{waitUntil:'domcontentloaded'});
    await page.locator('#d509-main').waitFor({timeout:30000});
    if(name==='bio'&&phase==='before'){
      const catalog=page.getByText(/全部工具|工具目录/).first();if(await catalog.isVisible())await catalog.click().catch(()=>{});
    }
    if(name==='papers'){const daily=page.getByRole('tab',{name:/每日论文/});if(await daily.count())await daily.first().click().catch(()=>{});}
    if(name==='plot'){const line=page.getByRole('button',{name:/折线.*趋势/});await line.first().waitFor({timeout:15000});await line.first().click();}
    if(phase!=='before'){
      if(name==='workshop')await page.getByRole('button',{name:'四周 +128px'}).waitFor();
      if(name==='bio')await page.getByText(/工具目录|按任务查找|科研工具/).first().waitFor();
      if(name==='papers')await page.getByText(/RNA-seq temporal profiling/).waitFor();
    }
    await page.waitForTimeout(850);
    const metric=await page.evaluate(()=>{const m=document.querySelector('#d509-main'),nav=performance.getEntriesByType('navigation')[0];return {dom:document.querySelectorAll('*').length,visibleText:m?.innerText.slice(0,280),longTasks:window.__auditTasks.length,longMs:Math.round(window.__auditTasks.reduce((a,b)=>a+b,0)),maxLong:Math.round(Math.max(0,...window.__auditTasks)),document:document.documentElement.scrollWidth,main:m.scrollWidth,available:m.clientWidth,paint:performance.getEntriesByType('paint').map(e=>[e.name,Math.round(e.startTime)]),resources:performance.getEntriesByType('resource').length,loaded:Math.round(nav.domContentLoadedEventEnd)}});
    if(phase==='after'){assert.ok(metric.document<=width+1,JSON.stringify({name,width,metric}));assert.deepEqual(errors,[],name+' '+width);}
    results.push({phase,width,name,ms:Date.now()-start,...metric,errors,api:requests.filter(r=>r.startsWith('/api/')),documents:requests.filter(r=>r===path||r==='/').length});
    await page.screenshot({path:`${output}/${phase}-${name}-${width}.png`});
    console.log(phase,width,name,JSON.stringify(metric),errors);
    if(phase==='after'&&process.env.AUDIT_INTERACTIONS!=='0'&&(width===1845||width===390)){
      if(name==='home'){
        const home=page.locator('.d509-original-home');
        await home.getByRole('heading',{name:/今天想做什么/}).waitFor();
        assert.equal(await home.locator('[data-tour="quick"] a').count(),6);
        assert.equal(await home.locator('[data-tour="quick"] a').filter({hasText:'生信分析'}).getAttribute('href'),'/bio-tools?mode=catalog');
        const geometry=await home.evaluate(el=>{
          const r=cls=>el.querySelector(cls).getBoundingClientRect();
          const hero=r('.home-intro'),side=r('.d509-hero-side'),quick=r('[data-tour="quick"]');
          const articles=[...el.querySelectorAll('.lab-service-card')].map(n=>n.getBoundingClientRect());
          return {contained:side.top>=hero.top&&side.bottom<=hero.bottom,ordered:quick.top>=hero.bottom,overlap:articles.some((a,i)=>articles.slice(i+1).some(b=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom))};
        });
        assert.deepEqual(geometry,{contained:true,ordered:true,overlap:false});
        await home.getByRole('button',{name:'更多入口'}).click();
        await page.getByRole('dialog',{name:'更多入口'}).getByRole('link',{name:/每日论文/}).waitFor();
        await page.keyboard.press('Escape');
        const search=home.getByRole('searchbox',{name:'搜索科研功能'});
        await search.fill('RNA');await home.getByRole('button',{name:'RNA 示例'}).waitFor();
        await search.fill('DNA');await home.getByRole('button',{name:'DNA 示例'}).waitFor();
        assert.equal(await home.getByRole('button',{name:'RNA 示例'}).count(),0);
        await search.fill('');
        await home.getByRole('button',{name:'全部服务'}).click();
        const directory=page.getByRole('dialog',{name:'应用服务目录'});
        await directory.getByRole('button',{name:'收藏 文件工坊',exact:true}).click();
        await directory.getByRole('button',{name:'取消收藏 文件工坊',exact:true}).waitFor();
        await directory.getByRole('button',{name:'我的收藏'}).click();
        assert.equal(await directory.getByRole('link').count(),1);
        await directory.getByRole('button',{name:'取消收藏 文件工坊',exact:true}).click();
        await directory.getByText('尚未收藏服务').waitFor();
        await page.keyboard.press('Escape');await directory.waitFor({state:'hidden'});
        await home.getByRole('button',{name:'更多入口'}).click();
        await page.getByRole('dialog',{name:'更多入口'}).getByRole('link',{name:/每日论文/}).click();
        await page.waitForURL(u=>u.pathname==='/literature'&&u.searchParams.get('tab')==='daily');
        assert.equal(documentNavigations,1,'home deep link performed a document reload');
        console.log('Original hero / six shortcuts / service cards / role-preserving directory / search / deep links OK',width);
      }
      if(name==='plot'){
        const svg=page.getByRole('img',{name:'折线趋势预览'});await svg.waitFor();
        await svg.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>{const svg=document.querySelector('.d509-native-plot svg');const bounds=svg?.getBoundingClientRect();return bounds&&bounds.width>0&&Math.abs(svg.viewBox.baseVal.width-bounds.width)<25;});
        await page.screenshot({path:`${output}/${phase}-plot-preview-${width}.png`});
        await page.getByLabel('图表标题',{exact:true}).fill('保留未提交科研标题');
        await page.getByRole('button',{name:'工作区首页'}).click();
        await page.getByRole('link',{name:/文件与共享/}).click();
        await page.locator('[data-workspace-active="true"]').getByText('文件空间',{exact:true}).first().waitFor();
        await page.getByRole('tablist',{name:'已打开的工作区'}).getByRole('tab',{name:'绘图工作台'}).click();
        await page.getByLabel('图表标题',{exact:true}).waitFor();
        assert.equal(await page.getByLabel('图表标题',{exact:true}).inputValue(),'保留未提交科研标题');
        assert.equal(documentNavigations,1,'workspace switching caused full document reload');
        await page.getByRole('button',{name:'关闭 绘图工作台'}).click();
        const confirm=page.getByRole('dialog');await confirm.getByRole('button',{name:'继续保留'}).click();
        assert.equal(await page.getByLabel('图表标题',{exact:true}).inputValue(),'保留未提交科研标题');
        // The category/type list cannot mix tree or renderer internals into line plots.
        await page.getByLabel('图表模板',{exact:true}).click();
        assert.equal(await page.getByRole('option',{name:'系统发育树'}).count(),0);
        await page.keyboard.press('Escape');
        console.log('workspace draft, close confirmation and independent route OK',width);
      }
      if(name==='workshop'){
        const run=page.getByRole('button',{name:'开始处理'});
        assert.ok(await run.isDisabled());
        const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2QAAAAASUVORK5CYII=','base64');
        await page.locator('input[type=file]').first().setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
        await run.click();
        await page.getByText('请至少指定一个方向的扩展像素').waitFor();
        assert.equal(uploads.length,0);
        await page.getByRole('button',{name:'四周 +128px'}).click();
        await run.click();
        await page.getByText('处理完成',{exact:true}).waitFor({timeout:20000});
        await page.getByText('处理完成',{exact:true}).scrollIntoViewIfNeeded();
        await page.screenshot({path:`${output}/${phase}-workshop-result-${width}.png`});
        assert.ok(uploads[0].body.includes('"extendTop":128')&&uploads[0].body.includes('"extendRight":128')&&uploads[0].body.includes('"quality":95')&&!uploads[0].body.includes('"prompt"'));
        assert.match(await page.getByRole('link',{name:'下载结果'}).getAttribute('href'),/api\/snapotter\/download/);
        if(width===390)await page.getByRole('button',{name:/选择处理工具/}).click();
        await page.getByLabel('搜索文件工坊工具').fill('合并 PDF');
        await page.getByRole('button',{name:/合并 PDF/}).first().click();
        await page.getByText(/选择 2–20 个文件/).waitFor();
        await page.locator('input[type=file]').first().setInputFiles([{name:'first.pdf',mimeType:'application/pdf',buffer:Buffer.from('fixture 1')},{name:'second.pdf',mimeType:'application/pdf',buffer:Buffer.from('fixture 2')}]);
        await page.getByRole('button',{name:'上移 second.pdf'}).click();
        await run.click();await page.getByText('处理完成',{exact:true}).waitFor({timeout:20000});
        assert.equal(uploads[1].tool,'merge-pdf');
        assert.ok(uploads[1].body.indexOf('filename="second.pdf"')<uploads[1].body.indexOf('filename="first.pdf"'));
        if(width===390)await page.getByRole('button',{name:/选择处理工具/}).click();
        await page.getByLabel('搜索文件工坊工具').fill('签署 PDF');
        await page.getByRole('button',{name:/签署 PDF/}).first().click();
        await page.getByText('需要专用输入流程').waitFor();
        assert.equal(await run.count(),0);
        console.log('workshop preset, clips, multi-file order, job and special input OK',width);
      }
      if(name==='bio'){
        if(width===390)await page.getByRole('button',{name:/选择生信工具/}).click();
        await page.getByLabel('搜索生信工具').fill('凝胶');
        await page.getByRole('button',{name:/DNA 虚拟琼脂糖凝胶电泳/}).first().click();
        await page.locator('[data-workspace-active="true"]').getByText(/非真实胶图定量/).last().waitFor();
        console.log('bio search and distinct gel simulation verified',width);
      }
      if(name==='papers'){
        await page.getByRole('button',{name:'抓取全部订阅'}).click();
        await page.getByText('订阅同步完成：1 个成功，0 个失败').waitFor();
        assert.equal(requests.filter(r=>r==='/api/daily-papers/subscriptions/run').length,1);
        await page.getByRole('button',{name:/管理订阅/}).click();
        await page.getByRole('dialog').getByText('RNA-seq',{exact:true}).first().waitFor();
        console.log('daily subscriptions on-demand sync and settings drawer OK',width);
      }
      if(name==='files'){
        if(width===1845)await page.getByRole('button',{name:'公共资料',exact:true}).click();
        else {await page.getByLabel('选择文件空间').click();await page.locator('.ant-select-item-option').filter({hasText:'公共资料'}).click();}
        await page.waitForURL(/source=public/);
        await page.locator('.ant-segmented-item').filter({hasText:'网格'}).first().click();
        await page.waitForURL(/view=grid/);
        for(let cycle=0;cycle<Number(process.env.FILE_SWITCH_CYCLES||5);cycle++){
          const view=cycle%2?'details':'grid';
          if(cycle>0){
            await page.locator('.ant-segmented-item').filter({hasText:cycle%2?'详情':'网格'}).first().click();
            await page.waitForURL(u=>u.searchParams.get('view')===view);
          }
          await page.getByRole('button',{name:'工作区首页'}).click();
          await page.getByRole('tablist',{name:'已打开的工作区'}).getByRole('tab',{name:'文件空间'}).click();
          try{await page.waitForURL(u=>u.searchParams.get('source')==='public'&&u.searchParams.get('view')===view,{timeout:10000});}catch(e){console.error('File tab cycle failed',cycle,view,page.url(),await page.getByRole('tablist',{name:'已打开的工作区'}).innerText());throw e;}
        }
        await page.getByRole('button',{name:'工作区首页'}).click();
        await page.locator('[data-workspace-active="true"]').getByRole('link',{name:/文件与共享/}).click();
        await page.waitForURL(u=>u.searchParams.get('source')==='public'&&u.searchParams.get('view')===(Number(process.env.FILE_SWITCH_CYCLES||5)%2?'grid':'details'),{timeout:10000});
        console.log('file source and view retained across tab and home entry',width);
      }
      assert.deepEqual(errors,[],name+' interactions '+width);
    }
   }finally{await page.close();}
  }
 }
}finally{await browser.close();writeFileSync(`${output}/${phase}.json`,JSON.stringify(results,null,2));}
