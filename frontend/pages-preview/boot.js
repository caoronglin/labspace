import {reply} from './fixtures.js';
// Pages is a public, read-only simulation. No request may fall back to a real API.
// Browser origin storage is shared by repositories under owner.github.io: keep this preview in memory.
function transientStorage(){const data=new Map();return {get length(){return data.size},key:n=>[...data.keys()][n]??null,getItem:k=>data.get(String(k))??null,setItem:(k,v)=>data.set(String(k),String(v)),removeItem:k=>data.delete(String(k)),clear:()=>data.clear()};}
for(const kind of ['localStorage','sessionStorage'])Object.defineProperty(window,kind,{value:transientStorage()});
Object.defineProperty(document,'cookie',{get:()=>'',set:()=>{}});
window.fetch=async(input,init={})=>{
 const ref=input instanceof Request?input.url:input;
 const url=new URL(ref,location.href), method=(init.method||(input instanceof Request?input.method:'GET')).toUpperCase();
 const [status,value]=url.origin===location.origin?reply(url,method):[403,{detail:'公开预览不访问外部服务'}];
 return new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
};
window.open=()=>null;
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');if(!a)return;const u=new URL(a.href,location.href);if(u.protocol==='blob:'&&a.hasAttribute('download'))return;if(u.origin!==location.origin||u.pathname!==location.pathname){e.preventDefault();e.stopImmediatePropagation();}},true);
void import('./App');
