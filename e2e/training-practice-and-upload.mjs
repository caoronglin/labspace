// Public built route with fixture APIs; no real account, files or grades.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base=process.env.TRAINING_PREVIEW_BASE || 'http://127.0.0.1:4488/apps/bioinfo/';
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) throw Error('local preview only');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN || undefined});
const course='365278a3-d18f-4f36-a9ce-6ef20feb3c13', module='06da2cb5-4c8e-49ba-ad4f-d8d2a923fa66';
const assignment='7c3a9125-24a0-43fa-8c85-975f3e662bb1';
const snapshotPath=`/courses/${course}/modules/${module}/practice-state`;
const states=new Map();
let uploaded=0;
async function createPage(userId='learner-a'){
 const page=await browser.newPage({viewport:{width:768,height:900},reducedMotion:'reduce'});
 page.setDefaultTimeout(12000);
 await page.route('**/api/v1/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   let body={};let status=200;
   if(path.endsWith('/auth/me')) body={id:userId,username:userId,displayName:'本地学员',roles:['student'],primaryRole:'student',profile:{},status:'active'};
   else if(path.endsWith('/auth/csrf')) body={csrfToken:'fixture-csrf'};
   else if(path.endsWith('/courses/categories')) body={items:[{value:'rnaseq',label:'RNA-seq',count:1}]};
   else if(path.endsWith(snapshotPath)){
    if(route.request().method()==='PUT'){
      assert.equal(route.request().headers()['x-csrf-token'],'fixture-csrf');
      const req=route.request().postDataJSON();const prior=states.get(userId);
      assert.ok(!('score' in req.state));
      if(req.expectedRevision!==(prior?.revision??0)) {status=409;body={detail:'账号自测记录已更新'};}
      else {states.set(userId,{revision:(prior?.revision??0)+1,contentKey:req.contentKey,state:req.state});body={canSync:true,record:states.get(userId)};}
    } else body={canSync:true,record:states.get(userId)??null};
   }
   else if(path.endsWith('/courses/'+course)) body={
      id:course,code:'BIO-RNASEQ-101',title:'测试课程学习路径',category:'rnaseq',summary:'本地夹具',
      status:'published',isPublic:true,enrolled:true,moduleCount:1,lessonCount:1,progress:0,
      objectives:['理解结果的质量'],modules:[{id:module,title:'第一模块',position:1,lessons:[{
        id:'4f1b1728-5ebb-4c44-a3ae-0dc2b28baeda',title:'质量基础',position:1,content:'本地夹具',completed:false,progress:0}]}],
      assignments:[],readiness:{ready:true,checks:[]},
   };
   else if(path.endsWith('/assignments')) body={items:[{id:assignment,title:'测试结果提交',requiredFiles:['report.txt'],maxScore:100,status:'published',
      uploadRules:{maxFileBytes:1048576,maxTotalBytes:2097152,maxFiles:2,acceptedFormats:['.txt']}}]};
   else if(path.endsWith('/submissions')){
    if(route.request().method()==='POST'){
      assert.ok(route.request().postData().includes('filename="REPORT.TXT"'));
      uploaded++;body={id:'fixture-submission',assignmentId:assignment,userId,status:'submitted',files:[],reviews:[]};
    }
    else body={items:[]};
   } else {status=503;body={detail:'未启用测试服务'};}
   await route.fulfill({status,json:body});
 });
 return page;
}
async function openQuiz(page){
 await page.goto(base+'courses/'+course,{waitUntil:'domcontentloaded'});
 await page.getByRole('tab',{name:/随堂自测/}).click({timeout:30000});
 await page.getByText('账号自测同步 · 不计分',{exact:true}).waitFor();
}
const question=(page)=>page.locator('.bio-quiz-question').first();
try {
 const first=await createPage();
 await openQuiz(first);
 await question(first).getByText('B. 0.1%',{exact:true}).click();
 await first.getByRole('button',{name:'同步本机记录'}).click();
 await first.getByText('本机与账号记录一致',{exact:true}).waitFor();
 assert.equal(states.get('learner-a').revision,1);
 assert.equal(states.get('learner-a').state.answers['q101-1-1'],1);
 await first.close();

 const fresh=await createPage();
 await openQuiz(fresh);
 await fresh.getByText('本机与账号记录一致',{exact:true}).waitFor();
 assert.ok(await question(fresh).locator('input[type=radio]').nth(1).isChecked());
 const prior=states.get('learner-a');
 states.set('learner-a',{...prior,revision:2,state:{...prior.state,answers:{'q101-1-1':2}}});
 await question(fresh).getByText('A. 1%',{exact:true}).click();
 await fresh.getByRole('button',{name:'同步本机记录'}).click();
 await fresh.getByRole('button',{name:'同步本机版本'}).click();
 await fresh.getByText('其他设备更新了记录，请恢复或确认同步本机版本',{exact:true}).waitFor();
 assert.ok(await question(fresh).locator('input[type=radio]').nth(0).isChecked());
 assert.equal(states.get('learner-a').revision,2);
 await fresh.getByRole('button',{name:'恢复账号记录'}).click();
 await fresh.getByRole('dialog').getByRole('button',{name:'恢复账号版本'}).click();
 await fresh.getByText('本机与账号记录一致',{exact:true}).waitFor();
 assert.ok(await question(fresh).locator('input[type=radio]').nth(2).isChecked());
 await fresh.close();

 const another=await createPage('learner-b');
 await openQuiz(another);
 await another.getByText(/当前尚无账号记录/).waitFor();
 assert.equal(await question(another).locator('input[type=radio]:checked').count(),0);
 await another.goto(base+'submissions?assignmentId='+assignment,{waitUntil:'domcontentloaded'});
 const fileInput=another.locator('input[type=file]');
 await fileInput.waitFor({state:'attached',timeout:30000});
 await fileInput.setInputFiles({name:'not-report.txt',mimeType:'text/plain',buffer:Buffer.from('fixture')});
 await another.getByText(/缺少：report.txt/).waitFor();
 assert.equal(uploaded,0);
 await fileInput.setInputFiles({name:'REPORT.TXT',mimeType:'text/plain',buffer:Buffer.from('fixture')});
 await another.getByText('还缺少 1 个必交文件',{exact:true}).waitFor({state:'hidden'});
 assert.ok(await another.getByText('已上传',{exact:true}).count()>0);
 await another.locator('button').filter({hasText:/^提\s*交$/}).click();
 await another.getByText(/提交成功/).waitFor();
 assert.equal(uploaded,1);
 await another.close();
 console.log('Training practice: account restore, stale revision conflict, local retention, account isolation and exact attachment names verified');
} finally { await browser.close(); }
