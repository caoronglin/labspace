import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487').origin;
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  const requests=[],errors=[],subs=['Fixture A','Fixture B'].map(topic=>({topic,limit:10,enabled:true}));
  page.on('pageerror',err=>errors.push(err.message));
  let failSubs=true,release,started;
  const pending=new Promise(done=>release=done),observed=new Promise(done=>started=done);
  const day='2025-06-02',title=t=>'受控测试 '+t;
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(u.origin!==base)return route.abort();
   if(!p.startsWith('/api/'))return route.continue();
   let data={},status=200;
   if(p==='/api/me')data={authenticated:true,id:'fixture',name:'测试学生',roles:['lab-student'],e2e:true};
   else if(p==='/api/favorites')data={favorites:[]};
   else if(p==='/api/services'||p==='/api/services/health')data={services:[]};
   else if(p==='/api/daily-papers/subscriptions'&&route.request().method()==='GET'){status=failSubs?503:200;data=failSubs?{detail:'demo unavailable'}:{subscriptions:subs};}
   else if(p==='/api/daily-papers/subscriptions'&&route.request().method()==='PUT'){const payload=route.request().postDataJSON();requests.push(payload);const row=subs.find(r=>r.topic===payload.topic);if(row)row.enabled=payload.enabled;data={ok:true};}
   else if(p==='/api/daily-papers/refresh'){const body=route.request().postDataJSON();requests.push(body);started();await pending;data={day:body.day,topic:body.topic,status:'empty',count:0,source:'fixture',papers:[]};}
   else if(p==='/api/daily-papers'){
    const day=u.searchParams.get('day'),topic=u.searchParams.get('topic'),pg=Number(u.searchParams.get('page'));
    data={day,topic,status:'ok',source:'fixture',count:pg===1?1:0,total:1,papers:pg===1?[{title:title(topic),year:2025,publishedDate:day,source:'fixture',authors:[]}]:[]};
   }return route.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/papers?day='+day+'&topic=Fixture%20A&paperPage=8&keep=1');
   const pageOne=page.getByRole('button',{name:'返回论文第一页'});await pageOne.click();
   await page.getByText(title('Fixture A'),{exact:true}).waitFor();
   assert.equal(new URL(page.url()).searchParams.get('keep'),'1');
   await page.getByText('订阅列表暂时不可用').waitFor();
   failSubs=false;await page.getByRole('button',{name:'重试订阅列表'}).click();
   const second=page.getByRole('button',{name:'Fixture B',exact:true});await second.waitFor();
   await page.getByRole('button',{name:'抓取当前主题'}).click();await observed;
   await second.click();await page.getByText(title('Fixture B'),{exact:true}).waitFor();release();
   await page.waitForResponse(r=>new URL(r.url()).pathname==='/api/daily-papers/refresh');
   await page.getByText(title('Fixture B'),{exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('topic'),'Fixture B');
   assert.equal(await page.getByText(/抓取完成：此时段没有/).count(),0);
   assert.ok(requests.some(x=>x.topic==='Fixture A'&&x.day===day));
   await page.reload();await page.getByText(title('Fixture B'),{exact:true}).waitFor();
   await page.getByRole('button',{name:/管理订阅/}).click();
   const drawer=page.getByRole('dialog',{name:'每日论文订阅'});await drawer.waitFor();
   const draft=drawer.getByPlaceholder('例如：水稻耐旱 / single-cell RNA-seq');await draft.fill('尚未添加的草稿');
   await drawer.getByRole('switch',{name:'启用订阅 Fixture A'}).click();
   await page.waitForFunction(()=>document.querySelector('[aria-label="启用订阅 Fixture A"]')?.getAttribute('aria-checked')==='false');
   assert.equal(await draft.inputValue(),'尚未添加的草稿');assert.deepEqual(errors,[]);
   console.log(width+'px: saved filters, historical date, empty page, retry, racing topics, retained subscription draft');
  }finally{release();await page.close();}
 }
}finally{await browser.close();}
