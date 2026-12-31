import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
const base=process.env.TRAINING_PREVIEW_BASE||'http://127.0.0.1:4488/apps/bioinfo/';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'local preview only');
const origin=new URL(base).origin;
const output=process.env.AUDIT_OUTPUT||'/tmp/labspace-task-audit';mkdirSync(output,{recursive:true});
const courses=JSON.parse(execFileSync(process.env.TRAINING_PYTHON||'python3',['-c',`
import json, pathlib, yaml
root=pathlib.Path('bioinfo-training/backend/seed/courses')
out=[]
for i,path in enumerate(sorted(root.glob('*.yaml'))):
 d=yaml.safe_load(path.read_text())
 if not d.get('modules'):continue
 cid=f'10000000-0000-4000-8000-{i+1:012}'
 mods=[]
 for j,m in enumerate(d['modules']):
  mid=f'20000000-0000-4000-800{i}-{j+1:012}'
  lessons=[{'id':f'30000000-0000-4{i:03}-8{j:03}-{k+1:012}','title':l['title'],'position':k+1,'content':str(l.get('content') or ''),'completed':False,'progress':0} for k,l in enumerate(m['lessons'])]
  mods.append({'id':mid,'position':m['position'],'title':m['title'],'description':m.get('description'),'content':m.get('content'),'lessons':lessons})
 out.append({'id':cid,'code':d['code'],'title':d['title'],'description':d.get('description'),'category':d.get('category','rnaseq'),'summary':d.get('summary',''),'status':'published','isPublic':True,'enrolled':True,'moduleCount':len(mods),'lessonCount':sum(len(m['lessons']) for m in mods),'progress':0,'objectives':d.get('objectives',[]),'modules':mods,'assignments':[],'readiness':{'ready':True,'checks':[]}})
print(json.dumps(out,ensure_ascii=False))
`],{encoding:'utf8',maxBuffer:8e6}));
assert.equal(courses.length,5);assert.equal(courses.reduce((n,c)=>n+c.modules.length,0),29);
const records=JSON.parse(readFileSync('bioinfo-training/frontend/src/data/lectureRecordings.json','utf8'));
const source=readFileSync('bioinfo-training/frontend/src/data/lecture_demo.py','utf8');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
let writes=0;
async function makePage(width,reducedMotion='reduce'){
 const page=await browser.newPage({viewport:{width,height:1000},reducedMotion,acceptDownloads:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(16000);
 await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
   if(!u.pathname.includes('/api/v1/'))return route.continue();
   let data={},status=200,p=u.pathname;
   if(route.request().method()!=='GET'&&route.request().method()!=='HEAD'){writes++;return route.fulfill({status:409,json:{detail:'课件演示不得改变成绩或进度'}})}
   if(p.endsWith('/auth/me'))data={id:'lecture-fixture',username:'lecture-fixture',displayName:'演示学员',roles:['student'],primaryRole:'student',profile:{},status:'active'};
   else if(p.endsWith('/auth/csrf'))data={csrfToken:'fixture-only'};
   else if(p.endsWith('/courses/categories'))data={items:[]};
   else if(p.endsWith('/practice-state'))data={canSync:true,record:null};
   else if(p.endsWith('/assignments'))data={items:[]};
   else if(courses.some(c=>p.endsWith('/courses/'+c.id)))data=courses.find(c=>p.endsWith('/courses/'+c.id));
   else if(p.endsWith('/courses'))data={items:courses.map(({modules,...c})=>c)};
   else {status=503;data={detail:'隔离夹具未启用此服务'}}
   return route.fulfill({status,json:data});
 });
 return {page,errors};
}
function lessonURL(c,m){return base+'courses/'+c.id+'?module='+m.position}
const suite=[
 ['3123214',2,'alignment'],['BIOINFO-LAB',3,'blast'],['BIO-RNASEQ-101',1,'fastq'],['BIO-RNASEQ-201',1,'splice'],['SC-BEST-PRACTICES',8,'sc_spatial'],
];
async function chooseSlide(page,label){
 await page.getByRole('combobox',{name:'跳转课件页'}).click();
 await page.locator('.ant-select-dropdown:visible').last().locator('.ant-select-item-option-content').filter({hasText:label}).first().click();
 await page.locator('.ant-select-dropdown:visible').last().waitFor({state:'hidden'});
}
async function ensureLecture(page){const lecture=page.getByRole('region',{name:'互动课件'});if(!await lecture.isVisible()){await page.getByRole('tab',{name:'互动课件'}).click()}await lecture.waitFor();return lecture}
async function fit(page,width){const v=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,w:innerWidth,slide:document.querySelector('.bio-lecture-slide')?.scrollWidth,available:document.querySelector('.bio-lecture-slide')?.clientWidth}));assert.ok(v.doc<=width+1&&v.slide<=v.available+1,JSON.stringify(v));}
try{
 // Check every original seeded course module has its own lecture, including independently authored chapter and raw API content.
 if(process.env.LECTURE_ALL_MODULES!=='0'){
  const {page,errors}=await makePage(1440);
  try{
   for(const c of courses)for(const m of c.modules){
    await page.goto(lessonURL(c,m),{waitUntil:'domcontentloaded'});
    const deck=await ensureLecture(page);
    await chooseSlide(page,'终端演示');
    await deck.getByRole('button',{name:'敲入命令'}).waitFor();
    assert.ok(await deck.getByText('教学模拟：真实录制输出，离线重放',{exact:true}).isVisible());
   }
   assert.deepEqual(errors,[]);console.log('All 29 original seeded course modules have their own lecture and terminal.');
  }finally{await page.close()}
 }
 for(const width of (process.env.AUDIT_WIDTHS||'390,768,1440').split(',').map(Number)){
  const spec=width===390?suite[2]:width===768?suite[4]:suite[0];
  const c=courses.find(v=>v.code===spec[0]),m=c.modules.find(v=>v.position===spec[1]),record=records[spec[2]];
  const {page,errors}=await makePage(width,width===1440?'no-preference':'reduce');
  try{
   await page.goto(lessonURL(c,m),{waitUntil:'domcontentloaded'});
   const deck=await ensureLecture(page);
   await deck.getByRole('button',{name:/展开要点 1/}).click();
   assert.ok(await deck.locator('.bio-lecture-point').count()===1);
   await deck.locator('.bio-lecture-slide').focus();
   await page.keyboard.press('ArrowRight');assert.ok(await deck.locator('.bio-lecture-point').count()>=1);
   await fit(page,width);await deck.scrollIntoViewIfNeeded();await page.screenshot({animations:'disabled',path:output+'/training-lecture-intro-'+width+'.png'});
   await chooseSlide(page,'交互观察');await deck.getByText('动画讲解',{exact:true}).waitFor();
   if(spec[2]==='alignment'){
    await deck.getByRole('button',{name:'跳转到步骤 4：回溯路径'}).click();
    await deck.getByRole('img',{name:'动态规划矩阵，最优分 9'}).waitFor();
    await deck.getByText('局部 SW',{exact:true}).click();
    await deck.getByRole('img',{name:'动态规划矩阵，最优分 13'}).waitFor();
   }

   await fit(page,width);await deck.scrollIntoViewIfNeeded();await page.screenshot({animations:'disabled',path:output+'/training-lecture-mechanism-'+width+'.png'});
   await chooseSlide(page,'终端演示');
   await deck.getByRole('button',{name:'敲入命令'}).click();
   await deck.getByRole('button',{name:'回车运行'}).and(page.locator(':enabled')).waitFor();
   assert.equal(await deck.locator('[aria-label="输入的命令"]').textContent(),record.stages[0].command);
   await deck.getByRole('button',{name:'回车运行'}).click();assert.equal(await deck.locator('.bio-lecture-terminal pre').first().textContent(),record.stages[0].stdout);
   await deck.getByRole('button',{name:'对照参数'}).click();await deck.getByRole('button',{name:'敲入命令'}).click();await deck.getByRole('button',{name:'回车运行'}).and(page.locator(':enabled')).waitFor();await deck.getByRole('button',{name:'回车运行'}).click();
   assert.equal(await deck.locator('.bio-lecture-terminal pre').first().textContent(),record.stages[1].stdout);
   await fit(page,width);await page.locator('.bio-lecture-terminal').scrollIntoViewIfNeeded();await page.screenshot({animations:'disabled',path:output+'/training-lecture-terminal-'+width+'.png'});
   await deck.getByRole('button',{name:'全屏讲解'}).click();
   const focusDeck=page.getByRole('dialog',{name:'互动课件'});await focusDeck.waitFor();
   const bounds=await page.locator('body > .bio-lecture-host.is-presenting').boundingBox();assert.ok(bounds&&Math.abs(bounds.width-width)<=1&&Math.abs(bounds.height-1000)<=1&&bounds.x===0&&bounds.y===0,'focus mode must cover the viewport: '+JSON.stringify(bounds));
   assert.equal(await focusDeck.locator('.bio-lecture-terminal pre').first().textContent(),record.stages[1].stdout);
   await fit(page,width);await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector('.bio-lecture-slide')).opacity)>.98);await page.screenshot({animations:'disabled',path:output+'/training-lecture-focus-'+width+'.png'});
   await focusDeck.getByRole('button',{name:'退出专注'}).click();await deck.waitFor();

   await deck.getByRole('button',{name:'查看结果对比'}).click();const modal=page.getByRole('dialog',{name:'两组参数的真实输出'});await modal.waitFor();assert.equal(await modal.locator('pre').count(),2);
   const handle=await modal.elementHandle();await page.waitForFunction(el=>{const r=el.getBoundingClientRect();const target=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>0&&r.height>0&&el.contains(target)},handle);
   await modal.screenshot({animations:'disabled',path:output+'/training-lecture-result-dialog-'+width+'.png'});
   await page.screenshot({animations:'disabled',path:output+'/training-lecture-results-'+width+'.png'});await modal.getByRole('button',{name:'关闭',exact:true}).click();
   const downloadP=page.waitForEvent('download');await deck.getByRole('button',{name:'下载复现脚本'}).click();const download=await downloadP;assert.equal(download.suggestedFilename(),'lecture_demo.py');assert.equal(readFileSync(await download.path(),'utf8'),source);
   await chooseSlide(page,'现在能解释结果了吗');await deck.getByRole('radio').first().click();await deck.getByText(/理解正确|再想一想，可重新选择/).waitFor();
   await chooseSlide(page,'总结与适用边界');await deck.getByRole('button',{name:'进入完整随堂自测'}).click();await page.getByText('账号自测同步 · 不计分',{exact:true}).waitFor();
   await page.getByRole('tab',{name:'互动课件'}).click();
   await chooseSlide(page,'终端演示');await deck.getByRole('button',{name:'敲入命令'}).waitFor();
   await page.getByText('深',{exact:true}).first().click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');await fit(page,width);
   assert.deepEqual(errors,[]);console.log('Lecture replay, download, immediate feedback, original quiz, theme:',width,spec[0],spec[1]);
  }finally{await page.close()}
 }
 assert.equal(writes,0,'lecture interactions must not write user grades/progress');
}finally{await browser.close()}
