import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const legacy='<mxfile host="app.diagrams.net"><diagram name="Legacy">compressed-existing-file</diagram></mxfile>';
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  page.setDefaultTimeout(15000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let drawings=[{id:'legacy',name:'历史复杂图形',content:legacy,size:legacy.length,updated_at:'2026-12-31'}],embedLoads=0,exported=0,savedXml='';
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());if(u.origin!==new URL(base).origin)return route.abort();
   const p=u.pathname,m=route.request().method();
   if(p==='/apps/drawio/'){
    embedLoads++;return route.fulfill({status:200,contentType:'text/html',body:'<body><h1>Compatibility fixture</h1><script>parent.postMessage(JSON.stringify({event:"init"}),location.origin);addEventListener("message",e=>{if(e.origin===location.origin){document.body.dataset.xml=JSON.parse(e.data).xml}})</script></body>'});
   }
   if(!p.startsWith('/api/'))return route.continue();
   let data={},status=200;
   if(p==='/api/me')data={authenticated:true,id:'diagram-fixture',email:'fixture@example.invalid',name:'实验账户',roles:['lab-student'],permissions:[],e2e:true};
   else if(p==='/api/drawings'&&m==='GET')data={drawings};
   else if(p==='/api/drawings'&&m==='POST'){const v=route.request().postDataJSON();savedXml=v.content;const row={...v,id:'native',size:v.content.length,updated_at:'2027-01-01'};drawings=[row,...drawings.filter(x=>x.id!=='native')];data=row;}
   else if(p==='/api/drawings/native'&&m==='PUT'){const v=route.request().postDataJSON();savedXml=v.content;drawings[0]={...drawings[0],...v};data={ok:true};}
   else if(p==='/api/drawings/native/export'){exported++;data={path:'fixture/drawio/流程实验.drawio',ok:true};}
   else if(p.startsWith('/api/drawings/'))data=drawings.find(x=>x.id===p.split('/')[3])||{};
   else if(p==='/api/files/sources')data={sources:[{id:'users',label:'个人文件',listable:true,shared:false}]};
   else if(p==='/api/files')data={source:'users',entries:[{id:'exported',source:'users',name:'流程实验.drawio',path:'fixture/drawio/流程实验.drawio',dir:false,size:12,modified:'2026-12-31',access:{preview:true,download:true,modify:true,delete:true,create:true,mkdir:true}}],dirs:['fixture','fixture/drawio'],count:1};
   else if(p==='/api/files/trash')data={items:[],retentionDays:7};
   else{status=503;data={detail:'fixture unavailable'};}
   return route.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/drawio',{waitUntil:'domcontentloaded'});
   await page.frameLocator('iframe[title="draw.io 流程图编辑器"]').getByText('Compatibility fixture').waitFor();
   if(width<992)await page.getByRole('button',{name:'更多图形操作',exact:true}).click();
   await page.getByRole('button',{name:'切换到轻量画布',exact:true}).click();
   await page.getByLabel('原生流程图画布').waitFor({timeout:25000});
   assert.equal(embedLoads,1);
   await page.getByText('适应',{exact:true}).click();
   await page.waitForFunction(()=>{const svg=document.querySelector('svg[aria-label="原生流程图画布"]');return svg&&svg.getBoundingClientRect().width<=svg.parentElement.clientWidth+2;});
   await page.getByText('100%',{exact:true}).click();
   await page.getByRole('button',{name:/^步\s*骤$/}).click();
   await page.getByLabel('节点名称',{exact:true}).fill('样本采集');
   await page.getByRole('button',{name:/^判\s*断$/}).click();
   await page.getByLabel('节点名称',{exact:true}).fill('质量合格？');
   await page.getByRole('button',{name:'连接节点',exact:true}).click();
   await page.getByRole('button',{name:'节点 样本采集',exact:true}).click();
   await page.getByRole('button',{name:'节点 质量合格？',exact:true}).click();
   await page.getByRole('button',{name:'连接 样本采集 至 质量合格？',exact:true}).waitFor();
   await page.getByRole('button',{name:/^撤\s*销$/}).click();
   assert.equal(await page.getByRole('button',{name:'连接 样本采集 至 质量合格？',exact:true}).count(),0);
   await page.getByRole('button',{name:/^重\s*做$/}).click();
   await page.getByRole('button',{name:'连接 样本采集 至 质量合格？',exact:true}).waitFor();
   const node=page.getByRole('button',{name:'节点 样本采集',exact:true});
   const before=await node.getAttribute('transform');await node.focus();await page.keyboard.press('ArrowRight');
   assert.notEqual(await node.getAttribute('transform'),before);
   await node.scrollIntoViewIfNeeded();
   const box=await node.boundingBox(),moved=await node.getAttribute('transform');
   assert.ok(box);
   await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
   await page.mouse.down();await page.mouse.move(box.x+box.width/2+5,box.y+box.height/2+22,{steps:6});await page.mouse.up();
   assert.notEqual(await node.getAttribute('transform'),moved);
   await page.getByPlaceholder('图形名称').fill('流程实验');
   await page.getByRole('button',{name:'保存图形',exact:true}).click();
   await page.getByText("已就绪",{exact:true}).waitFor();
   assert.ok(savedXml.includes('labspace-native')&&savedXml.includes('样本采集')&&savedXml.includes('质量合格？'));
   if(width<992)await page.getByRole('button',{name:'更多图形操作',exact:true}).click();
   await page.getByRole('button',{name:'预览图片',exact:true}).click();
   await page.getByRole('dialog').getByRole('img',{name:'流程实验'}).waitFor();
   await page.keyboard.press('Escape');
   if(width<992)await page.getByRole('button',{name:'更多图形操作',exact:true}).click();
   await page.getByRole('button',{name:'导出到个人目录',exact:true}).click();
   await page.getByRole('button',{name:'定位导出文件',exact:true}).waitFor();
   assert.equal(exported,1);
   const dims=await page.locator('#d509-main').evaluate(e=>({scroll:e.scrollWidth,client:e.clientWidth,doc:document.documentElement.scrollWidth,width:innerWidth}));
   assert.ok(dims.doc<=width+1&&dims.scroll<=dims.client+2,JSON.stringify(dims));
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-native-diagram-'+width+'.png'});
   await page.getByRole('button',{name:'定位导出文件',exact:true}).click();
   await page.waitForURL('**/files?*source=users*');
   await page.getByText('流程实验.drawio',{exact:true}).first().waitFor();
   await page.goto(base+'/drawio?engine=native&drawing=native',{waitUntil:'domcontentloaded'});
   await page.getByRole('button',{name:'节点 样本采集',exact:true}).waitFor();
   assert.equal(embedLoads,1);
   await page.goto(base+'/drawio?drawing=legacy',{waitUntil:'domcontentloaded'});
   const frame=page.frameLocator('iframe[title="draw.io 流程图编辑器"]');
   await frame.getByText('Compatibility fixture').waitFor();
   await frame.locator('body[data-xml]').waitFor();const transferred=await frame.locator('body').getAttribute('data-xml');
   assert.equal(transferred,legacy);
   assert.equal(embedLoads,2);assert.deepEqual(errors,[]);
   console.log(width+'px: native diagram nodes, link, undo/redo, keyboard movement, XML roundtrip, SVG preview, file export and untouched legacy handoff passed');
  }catch(e){console.error('diagram fixture',width,await page.locator('body').innerText());throw e}
  finally{await page.close()}
 }
}finally{await browser.close()}
