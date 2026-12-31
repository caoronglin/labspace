import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.PAGES_PREVIEW_URL||'http://127.0.0.1:4617/labspace/');
assert.equal(base.pathname,'/labspace/');assert.ok(['localhost','127.0.0.1','caoronglin.github.io','caoronglin.com'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{for(const width of [390,1440]){const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'}), errors=[],bad=[],urls=[];
page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const u=new URL(r.url());if(u.protocol==='blob:'||u.protocol==='data:')return;urls.push(u.pathname);if(u.origin!==base.origin||!u.pathname.startsWith(base.pathname)||u.pathname.includes('/api/'))bad.push(u.href);});page.on('response',r=>{if(r.status()>=400)bad.push(r.status()+':'+r.url());});
const main=page.locator('#d509-main'), nav=page.getByRole('navigation',{name:'公开预览入口'});
await page.goto(base.href);await main.getByText('文件空间',{exact:true}).first().waitFor();console.log(width,'home ok');
await nav.getByRole('link',{name:'科研课题'}).click();await main.getByRole('button',{name:'打开课题'}).click();await main.getByRole('button',{name:'查看样本'}).click();await main.getByText('叶片样本 A01',{exact:true}).first().click();
await page.getByRole('dialog',{name:/叶片样本 A01/}).waitFor();console.log(width,'sample ok');
await page.keyboard.press('Escape');await nav.getByRole('link',{name:'实验室运营'}).click();await main.getByText('仪器与预约',{exact:true}).click();await main.getByText('教学显微镜 A',{exact:true}).first().waitFor();await main.getByText('物资与领用',{exact:true}).click();await main.getByText('载玻片',{exact:true}).first().waitFor();await main.getByText('经费与采购',{exact:true}).click();await main.getByText('演示载玻片补充',{exact:true}).first().waitFor();
await nav.getByRole('link',{name:'HPC'}).click();await main.getByRole('button',{name:'读取本人作业'}).click();await main.getByText('叶片计数示例',{exact:true}).waitFor();
await nav.getByRole('link',{name:'Agent'}).click();await main.getByRole('button',{name:'查看示例数据记录'}).click();await page.getByRole('dialog',{name:/叶片计数表/}).waitFor();await page.reload();await page.getByRole('dialog',{name:/叶片计数表/}).waitFor();await page.keyboard.press('Escape');console.log(width,'deep link and refresh ok');
await nav.getByRole('link',{name:'互动实训'}).click();const lesson=main.getByRole('region',{name:'互动课件'});await lesson.waitFor();await lesson.getByRole('combobox',{name:'跳转课件页'}).click();await page.locator('.ant-select-item-option-content').filter({hasText:'终端演示'}).first().click();await lesson.getByRole('button',{name:'敲入命令'}).click();await lesson.getByRole('button',{name:/回车|运行/}).last().click();
await nav.getByRole('link',{name:'流程图'}).click();await main.getByRole('img',{name:/登记样本/}).waitFor();const [download]=await Promise.all([page.waitForEvent('download'),main.getByRole('button',{name:'下载 .drawio 示例'}).click()]);assert.ok(download.suggestedFilename().endsWith('.drawio'));assert.equal(await main.locator('iframe').count(),0);
assert.equal(await page.getByText('页面出现异常',{exact:true}).count(),0);assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);assert.ok(urls.length>6);
const dims=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);assert.ok(dims[0]<=dims[1]+1,dims.join(' / '));console.log(width,'all checks passed; resources:',urls.length);await page.close();}}finally{await browser.close();}
