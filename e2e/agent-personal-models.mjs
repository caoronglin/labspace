import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let prefs={name:'D509 科研助手',system_prompt:'初始科研习惯',configured:true};
  let list=[],nativeSessions=[{id:'old',title:'原始科研会话',model:'platform',status:'idle',updated_at:'2026-11-01'}],tested=0,newModel='';
  const platform={id:'platform',label:'平台模型',provider:'平台',enabled:true};
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==new URL(base).origin)return route.abort();
   const p=u.pathname,m=route.request().method();if(!p.startsWith('/api/'))return route.continue();
   let data={},status=200;
   if(p==='/api/me')data={authenticated:true,id:'agent-fixture',name:'模型测试',roles:['lab-student'],permissions:[],e2e:true};
   else if(p==='/api/agent/status')data={available:true,model:'platform',models:[platform],quotas:{messages_per_hour:10,messages_per_day:30,tokens_per_day:1000,max_sessions:4},skills:[]};
   else if(p==='/api/agent/models')data={models:[platform,...list.map(r=>({id:r.model_id,provider:'我的 API',label:r.label,enabled:true}))]};
   else if(p==='/api/agent/quota')data={quotas:{messages_per_day:30},used:{messagesDay:1,tokensToday:5}};
   else if(p==='/api/agent/my-apis'&&m==='GET')data={items:list};
   else if(p==='/api/agent/my-apis'&&m==='POST'){
    const v=route.request().postDataJSON();assert.equal(v.api_key,'fixture-only-password');
    const item={id:'fixture',model_id:'myapi:fixture',label:v.label,base_url:v.base_url,model:v.model,api_key_set:true};list=[item];data={item};
   } else if(p==='/api/agent/my-apis/fixture/test'){tested++;data={ok:true,reply:'模型响应格式正常',elapsed:0.03};}
   else if(p==='/api/agent/preferences'){if(m==='PUT')prefs={...route.request().postDataJSON(),configured:true};data=prefs;}
   else if(p==='/api/agent/sessions'&&m==='POST'){
    newModel=u.searchParams.get('model');const session={id:'new',title:'自建模型会话',model:newModel,status:'idle',updated_at:'2026-12-31'};
    nativeSessions=[session,...nativeSessions];data={session};
   }else if(p==='/api/agent/sessions')data={sessions:nativeSessions};
   else if(p.startsWith('/api/agent/sessions/'))data={session:nativeSessions.find(s=>s.id===p.split('/')[4]),messages:[]};
   else {status=503;data={detail:'fixture unavailable'};}
   return route.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/agent',{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'添加我的模型 API'}).waitFor({timeout:30000});
   await page.getByRole('button',{name:'个性化科研助手'}).click();
   let dialog=page.getByRole('dialog');await dialog.getByLabel('助手名称',{exact:true}).fill('我的遗传学导师');
   await dialog.getByLabel('系统提示词',{exact:true}).fill('回答注明数据来源，不虚构实验结果。');
   await dialog.getByRole('button',{name:'保存设置',exact:true}).click();
   await page.waitForFunction(()=>!document.querySelector('.ant-modal-root [role=dialog]'));
   assert.equal(prefs.name,'我的遗传学导师');
   await page.getByRole('button',{name:'添加我的模型 API'}).click();
   dialog=page.getByRole('dialog');
   await dialog.getByLabel('显示名称',{exact:true}).fill('实验室自建模型');
   await dialog.getByLabel('模型名称',{exact:true}).fill('fixture-chat');
   await dialog.getByLabel('接口地址（Base URL）',{exact:true}).fill('https://model.example.com/v1');
   await dialog.getByLabel(/API Key/).fill('fixture-only-password');
   await dialog.getByRole('button',{name:/添加\s*API/}).click();
   await dialog.getByText('实验室自建模型',{exact:true}).waitFor();
   assert.equal(await dialog.getByText('密钥已设置',{exact:true}).count(),1);
   assert.ok(!(await dialog.innerText()).includes('fixture-only-password'));
   await dialog.getByRole('button',{name:/测\s*试/,exact:true}).click();
   await dialog.getByText(/模型响应格式正常/).waitFor();
   assert.equal(tested,1);
   const rect=await dialog.boundingBox();assert.ok(rect&&rect.x>=-1&&rect.x+rect.width<=width+1,JSON.stringify(rect));
   await dialog.getByRole('button',{name:/使\s*用/,exact:true}).click();
   await page.getByText('自建模型会话',{exact:true}).first().waitFor();
   assert.equal(newModel,'myapi:fixture');
   assert.equal(nativeSessions.length,2);
   const dims=await page.locator('#d509-main').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,doc:document.documentElement.scrollWidth,width:innerWidth}));
   assert.ok(dims.doc<=width+1&&dims.scroll<=dims.client+2,JSON.stringify(dims));
   assert.deepEqual(errors,[]);
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-agent-personal-'+width+'.png'});
   console.log(width+'px: native preferences, API key entry/test, explicit new-model session and responsive modal verified');
  }catch(e){console.error('Agent fixture',width,await page.locator('body').innerText());throw e}
  finally{await page.close()}
 }
}finally{await browser.close()}
