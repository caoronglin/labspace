import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=new URL(process.env.LAB_PREVIEW_BASE||'http://127.0.0.1:4487');assert.ok(['127.0.0.1','localhost'].includes(base.hostname));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||undefined});
try{for(const width of [390,1440]){
 const p=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});p.setDefaultTimeout(9000);
 try{
 await p.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==base.origin)return r.abort();
 if(!u.pathname.startsWith('/api/'))return r.continue();
 const data=u.pathname==='/api/me'?{authenticated:true,id:'sample',name:'演示学生',e2e:true,permissions:[],roles:['lab-student']}:u.pathname==='/api/files/sources'?{sources:[]}:u.pathname==='/api/services'?{services:[]}:{};return r.fulfill({json:data});});
 await p.goto(new URL('/files',base).href);const close=p.getByRole('button',{name:/^关闭 文件空间$/});await close.click();const dialog=p.getByRole('dialog');
 await dialog.getByRole('button',{name:'继续保留'}).waitFor();
 const box=await dialog.evaluate(e=>{const c=e.querySelector('.ant-modal-container,.ant-modal-content');let b=c.getBoundingClientRect();let icon=e.querySelector('.ant-modal-confirm-body > .anticon')?.getBoundingClientRect();let btn=Array.from(e.querySelectorAll('button')).at(-1).getBoundingClientRect();return {pad:parseFloat(getComputedStyle(c).paddingLeft),left:icon?icon.left-b.left:null,right:b.right-btn.right,bottom:b.bottom-btn.bottom,width:b.width,screen:innerWidth,mask:getComputedStyle(document.querySelector('.ant-modal-mask')).backdropFilter};});
 assert.ok(box.pad>=18&&box.right>=16&&box.bottom>=16&&box.width<=width-20,JSON.stringify(box));assert.equal(box.mask,'none');
 if(process.env.CAPTURE_WORKSPACE)await p.screenshot({path:'/tmp/labspace-close-dialog-'+width+'.png'});
 await dialog.getByRole('button',{name:'继续保留'}).click();await dialog.waitFor({state:'hidden'});await close.waitFor();
 if(width<992)await p.getByRole('button',{name:'打开导航菜单'}).click();
 const group=p.locator('.d509-navigation-menu:visible .ant-menu-submenu-title').filter({hasText:'文档工具'}).first();await group.click();
 const list=p.locator('.d509-navigation-menu:visible .ant-menu-submenu-open > .ant-menu-sub').filter({hasText:'PDF 工具箱'}).first();await list.waitFor();
 const style=await list.evaluate(x=>({radius:parseFloat(getComputedStyle(x).borderBottomLeftRadius),shadow:getComputedStyle(x).boxShadow,group:parseFloat(getComputedStyle(x.parentElement).borderTopLeftRadius)}));assert.ok(style.radius>=10&&style.group>=10&&style.shadow==='none',JSON.stringify(style));
 if(process.env.CAPTURE_WORKSPACE)await p.screenshot({path:'/tmp/labspace-rounded-directory-'+width+'.png'});
 await list.getByText('PDF 工具箱',{exact:true}).click();await p.waitForURL(u=>u.pathname==='/pdf');
 await close.click();await dialog.getByRole('button',{name:'关闭工作区',exact:true}).click();await close.waitFor({state:'hidden'});console.log(width,'dialog padding, mask, menu radius, cancel and close:',box,style);
 }finally{await p.close();}
}}finally{await browser.close();}
