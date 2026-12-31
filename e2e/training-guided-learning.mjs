// Built training portal; deterministic local fixtures, no credentials or live lab.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.env.TRAINING_PREVIEW_BASE || 'http://127.0.0.1:4488/apps/bioinfo/';
if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) throw Error('local preview only');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN || undefined });
const id='2badc49d-f803-4452-86ab-d9a2f97d8190';
const key='f37c8757-348b-4c56-8cea-93182ba4af4e';
const defaultUser={id:'student-fixture',username:'learner',displayName:'学习者',roles:['student'],primaryRole:'student',profile:{},status:'active'};
try {
 for (const width of [390,768,1440]) {
  const page=await browser.newPage({viewport:{width,height:920},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  const errors=[]; page.on('pageerror', e=>errors.push(e.message));
  let complete=false, allow=true, teacher=false, writes=0;
  await page.route('**/api/v1/**',async route=>{
   const path=new URL(route.request().url()).pathname;
   let body={}; let status=200;
   const items=()=>[{key,completed:complete},{key:'d4fb8644-7aa6-4bbd-be39-c4450b285d2b',completed:false}];
   if(path.endsWith('/auth/me')) body=teacher?{...defaultUser,id:'teacher-fixture',roles:['instructor'],primaryRole:'instructor'}:defaultUser;
   else if(path.endsWith('/auth/csrf')) body={csrfToken:'fixture-token'};
   else if(path.endsWith('/steps/'+key+'/progress')) {
      assert.equal(route.request().headers()['x-csrf-token'],'fixture-token');
      complete=route.request().postDataJSON().completed;
      writes++; body={canRecord:allow,items:items()};
   } else if(path.endsWith('/labs/'+id)) body={id,slug:'guided-fixture',title:'索引原理互动实验',category:'genome',status:'published',summary:'从目标到结果自检',objectives:['理解索引与原始文件的关系'],background:'练习数据不包含真实研究数据。',steps:[{id:'read',title:'读取文件结构',command:'printf "sample\\n"',description:'先观察再对照',expected_output:'sample',self_check:{question:'如何判断记录一致？',options:['核对记录','忽略记录'],answer_index:0,explanation:'应比较记录身份。'}},{id:'record',title:'记录观察'}],environment:{id:'bioinfo-base',version:'1'},resourceProfile:'standard',durationMinutes:30,datasets:[],submissionRequirements:{required_files:['report.txt']},checklist:{canRecord:allow,items:items()},...(teacher?{classChecklist:{enrolled:3,completed:[2,1]}}:{})};
   else {status=503;body={detail:'隔离测试未启用此服务'};}
   await route.fulfill({status,json:body});
  });
  try {
   await page.goto(base+'labs/'+id,{waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'索引原理互动实验'}).waitFor({timeout:30000});
   if(width===390) {
    await page.getByRole('button',{name:'打开导航'}).click();
    await page.getByRole('dialog',{name:'D509 生信实训 · 导航'}).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog',{name:'D509 生信实训 · 导航'}).waitFor({state:'hidden'});
   }
   await page.getByRole('button',{name:'查看预期结果与自检提示'}).click();
   await page.locator('.bio-guided-output').filter({hasText:'sample'}).waitFor();
   await page.getByText('忽略记录',{exact:true}).click();
   await page.getByText('再想一想，可以重新选择',{exact:true}).waitFor();
   await page.getByText('核对记录',{exact:true}).click();
   await page.getByText('理解正确',{exact:true}).waitFor();
   const step=page.getByRole('checkbox',{name:'我已完成并对照第 1 步'});
   await step.click();
   await page.getByText('已自检 1 / 2 步',{exact:true}).waitFor();
   assert.equal(writes,1);
   await page.reload({waitUntil:'domcontentloaded'});
   await step.waitFor(); assert.ok(await step.isChecked());
   await page.getByText('深',{exact:true}).click();
   await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
   const bounds=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,view:innerWidth,
     main:document.querySelector('.bio-lab-main').getBoundingClientRect().width,
     text:getComputedStyle(document.documentElement).getPropertyValue('--bio-brand').trim()}));
   assert.ok(bounds.doc <= bounds.view,JSON.stringify(bounds));
   if(width===390) assert.ok(bounds.main>=320, JSON.stringify(bounds));
   assert.ok(/^#[0-9a-f]{6}$/i.test(bounds.text));
   if (width !== 390) {
     await page.waitForFunction(()=>getComputedStyle(document.querySelector('.bio-shell-sider .ant-menu-item:not(.ant-menu-item-selected) a')).color==='rgb(169, 185, 202)');
     const menuContrast = await page.evaluate(()=>{
       const text=document.querySelector('.bio-shell-sider .ant-menu-item:not(.ant-menu-item-selected) a');
       const channels=getComputedStyle(text).color.match(/\d+(?:\.\d+)?/g).slice(0,3).map(Number);
       const L=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
          .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
       return (L(channels)+.05)/(L([32,45,59])+.05);
     });
     assert.ok(menuContrast>=4.5,'dark sidebar text contrast '+menuContrast);
   }
   assert.deepEqual(errors,[]);
   if (process.env.LAB_QA_SCREENSHOT_DIR) {
     await page.screenshot({path:`${process.env.LAB_QA_SCREENSHOT_DIR}/training-${width}.png`,fullPage:false});
   }
   allow=false;
   await page.reload({waitUntil:'domcontentloaded'});
   await step.waitFor(); assert.ok(await step.isDisabled());
   assert.equal(writes,1);
   if(width===1440) {
     teacher=true;
     await page.reload({waitUntil:'domcontentloaded'});
     await page.getByRole('region',{name:'教师班级进度'}).waitFor();
     await page.getByText('读取文件结构 · 2/3',{exact:true}).waitFor();
   }
   console.log(width+'px: lab self-check persistence, preview permission, expected output, dark mode and layout verified');
  } finally {await page.close();}
 }
} finally {await browser.close()}
