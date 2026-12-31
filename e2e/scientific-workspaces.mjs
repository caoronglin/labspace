import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
const plotParams=[{key:'x',label:'横轴',type:'text'},{key:'y',label:'纵轴',type:'text'},{key:'group',label:'分组',type:'text'}];
const chart=(id,name)=>({id,name,group:'基础统计',description:'按处理组比较数值',columns:'category,value,group',library:'matplotlib',params:plotParams});
const sample={id:'bar-growth',name:'处理组生长量',chart:'bar',description:'本地数据',data:'category,value,group\nA,1,WT\nB,2,WT\nA,3,MT',params:{x:'category',y:'value',group:'group'}};
const file=(id,name,path,source='genomes')=>({id,name,path,source,size:2048,modified:'2026-01-01T00:00:00Z',dir:false});
const ref=file('ref-one','Oryza_sativa_reference_very_long_assembly_name.fa','rice/reference/Oryza_sativa_reference_very_long_assembly_name.fa');
const denied=file('ref-two','readonly.fa','restricted/readonly.fa');
const demo={id:'fixture',name:'隔离演示',description:'fixture',tool:'qtlseq',defaultChrom:'Chr01',snpIndexText:'chrom\tpos\nChr01\t100',gff3Text:''};
const analysis={tool:'qtlseq',twoSided:true,totalRawVariants:3,filteredVariants:3,chroms:['Chr01'],
 chromStats:[{chrom:'Chr01',length:3000000,variantCount:3,windowCount:3,peakIndex:.3,peakPos:1000000,hasSig95:false,hasSig99:false}],
 windows:[1,2,3].map((n)=>({chrom:'Chr01',start:n*100000,end:n*100000+80000,mid:n*100000+40000,n:3,meanIndex:n/10,meanBulk1:.2,meanBulk2:.4,p95:.4,p99:.6,sig95:false,sig99:false})),
 candidates:[],variants:[],depthHistogram:[],params:{windowKb:2000,stepKb:200,minDepth:5,maxDepth:500,includeIndels:true}};
async function bounds(page,selector='#d509-main'){
 const result=await page.locator(selector).evaluate(e=>{
  const r=e.getBoundingClientRect();return {x:r.x,right:r.right,width:r.width,scroll:e.scrollWidth,client:e.clientWidth,view:innerWidth};
 });
 assert.ok(result.x>=-1 && result.right<=result.view+1,JSON.stringify(result));
 assert.ok(result.scroll<=result.client+2,JSON.stringify(result));
}
try{
 for(const width of [390,768,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  const errors=[],requests=[],posts=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==new URL(base).origin)return r.abort();
   const p=u.pathname;
   if(p.startsWith('/jbrowse/'))return r.fulfill({contentType:'text/html',body:'<h2>Compatibility fixture</h2>'});
   if(!p.startsWith('/api/'))return r.continue();
   let data={},status=200;
   if(p==='/api/me')data={authenticated:true,id:'science-fixture',name:'本地科研验证',roles:['lab-student'],permissions:[],e2e:true};
   else if(p==='/api/files/sources')data={sources:[{id:'genomes',label:'公共基因组',listable:true,writable:false,writePaths:[],downloadPaths:['rice']},{id:'users',label:'个人空间',listable:true,writable:true,writePaths:[''],downloadPaths:['']}]};
   else if(p==='/api/files')data={source:u.searchParams.get('source'),entries:u.searchParams.get('source')==='users'?[file('csv','data.csv','data.csv','users')]:[ref,denied],dirs:[''],count:2,usage:{}};
   else if(p==='/api/files/ref-one/reference')data=u.searchParams.has('contig')?{contig:u.searchParams.get('contig'),start:Number(u.searchParams.get('start')),end:Number(u.searchParams.get('end')),sequence:'A'.repeat(Number(u.searchParams.get('end'))-Number(u.searchParams.get('start'))+1),version:'mock-v1'}:{name:ref.name,version:'mock-v1',contigs:[{name:'Chr01',length:2500},{name:'Chr02',length:800}],totalBases:3300,maxWindow:20000};
   else if(p==='/api/files/csv/download')return r.fulfill({contentType:'text/csv',body:'category,value,group\nfixture,7,WT'});
   else if(p==='/api/next/v1/plot/meta')data={charts:[chart('bar','柱状图'),chart('line','折线图')],samples:[sample],libraries:{ok:true,python:'test',libs:{}},palettes:['npg']};
   else if(p==='/api/next/v1/plot/jobs'&&r.request().method()==='POST'){posts.push(r.request().postDataJSON());data={id:'plot1',title:'fixture',chart:'bar',status:'succeeded',message:'',params:{},outputs:[],created_at:1,updated_at:1};}
   else if(p==='/api/next/v1/plot/jobs')data={items:[]};
   else if(p==='/api/next/v1/plot/jobs/plot1')data={id:'plot1',title:'fixture',chart:'bar',status:'succeeded',message:'',params:{},outputs:[],created_at:1,updated_at:1};
   else if(p==='/api/genome-browser/demos')data={demos:[demo]};
   else if(p==='/api/genome-browser/demos/fixture')data=demo;
   else if(p==='/api/genome-browser/snpindex/analyze')data=analysis;
   else if(p==='/api/agent/status')data={available:true,models:[],quotas:{messages_per_hour:10,messages_per_day:30,tokens_per_day:1000,max_sessions:4}};
   else if(p==='/api/agent/models')data={models:[]};
   else if(p==='/api/agent/sessions')data={sessions:[]};
   else {status=503;data={detail:'fixture API unavailable'};}
   return r.fulfill({status,json:data});
  });
  try{
   await page.goto(base+'/plot',{waitUntil:'domcontentloaded'});
   await page.getByText('处理组生长量',{exact:true}).first().waitFor({timeout:25000});
   await bounds(page);
   const preview=page.locator('#plot-preview-panel');
   assert.ok(await preview.isVisible());
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-new-plot-'+width+'.png'});
   const rect=await preview.boundingBox();assert.ok(rect.y<850,'preview starts below first screen '+JSON.stringify(rect));
   await page.getByRole('button',{name:/从文件空间选择/}).click();
   const modal=page.getByRole('dialog');await modal.getByRole('button',{name:'选择 data.csv'}).waitFor();
   await bounds(page,'.ant-modal');await modal.getByRole('button',{name:'选择 data.csv'}).click();
   await page.getByText(/1 行 × 3 列/).waitFor();
   await page.getByRole('button',{name:/渲染并保存/}).click();
   await page.getByText('已完成',{exact:true}).first().waitFor();
   assert.equal(posts.length,1);assert.match(posts[0].data,/fixture,7,WT/);
   await page.goto(base+'/genomes',{waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'基因组工作台'}).waitFor({timeout:25000});
   assert.match(page.url(),/genome-browser\?tab=reference/);
   assert.equal(await page.locator('iframe[title*="JBrowse"]').count(),0);
   await page.getByRole('button',{name:/选择公共.*个人基因组/}).click();
   const picker=page.getByRole('dialog');await picker.getByRole('button',{name:'选择 '+ref.name}).waitFor();
   assert.ok(await picker.getByRole('button',{name:'选择 '+denied.name}).isDisabled());
   await bounds(page,'.ant-modal');
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-new-picker-'+width+'.png'});
   await picker.getByRole('button',{name:'选择 '+ref.name}).click();
   const seq=page.getByLabel('原生参考序列');await seq.waitFor({timeout:25000});
   assert.equal(await seq.locator('code').count(),20);
   assert.equal(requests.filter(x=>x.includes('/ref-one/download')).length,0);
   await page.getByRole('button',{name:'下一页',exact:true}).click();
   await page.getByText(/Chr01 · 1,201–2,400/).waitFor();
   await bounds(page);
   if(process.env.CAPTURE_WORKSPACE)await page.screenshot({path:'/tmp/lab-new-reference-'+width+'.png'});
   await page.getByRole('tab',{name:'SNP-index 与注释分析'}).click();
   const plotButton=page.getByRole('button',{name:/绘制滑窗曲线/});await plotButton.waitFor({timeout:25000});await plotButton.click();
   const drawer=page.getByRole('dialog');await drawer.getByText(/3 行 × 4 列/).waitFor({timeout:25000});
   assert.match(page.url(),/tab=analysis/);
   await drawer.getByRole('button',{name:/Close|关闭/}).click();
   await page.getByRole('button',{name:/AI 解读候选基因/}).click();
   await page.getByText('全站 AI 助手',{exact:true}).last().waitFor();
   await page.keyboard.press('Escape');
   await page.getByRole('tab',{name:'公共基因组 · 参考序列'}).click();
   await page.getByText(/Chr01 · 1,201–2,400/).waitFor();
   await page.getByRole('button',{name:/JBrowse 兼容视图/}).click();
   await page.frameLocator('iframe[title*="JBrowse"]').getByText('Compatibility fixture').waitFor();
   assert.deepEqual(errors,[]);
   console.log(width+'px: real plot input/render, responsive reference selector, native window/ACL, legacy route, preserved tab state, in-place plot/assistant handoffs passed');
  } finally {await page.close();}
 }
} finally {await browser.close();}
