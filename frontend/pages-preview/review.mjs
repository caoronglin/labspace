// Fail closed: publish only browser assets, never source archives or backend material.
import assert from 'node:assert/strict';import {readdirSync,readFileSync,statSync} from 'node:fs';import {join,relative} from 'node:path';import {fileURLToPath} from 'node:url';
const dir=fileURLToPath(new URL('./dist/',import.meta.url));
function walk(root){return readdirSync(root,{withFileTypes:true}).flatMap(e=>{assert.ok(!e.isSymbolicLink());return e.isDirectory()?walk(join(root,e.name)):[join(root,e.name)]});}
const files=walk(dir);assert.ok(files.length>5);let size=0;
for(const f of files){const name=relative(dir,f);assert.ok(/^(?:\.nojekyll|index\.html|cover\.svg|assets\/[\w.-]+\.(?:js|css))$/.test(name),name);size+=statSync(f).size;const s=readFileSync(f,'utf8');
for(const pattern of [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,/\bgh[pousr]_[A-Za-z0-9]{20,}/,/\bAKIA[A-Z0-9]{16}/,/\bsk-[A-Za-z0-9_-]{25,}/,/\/(?:home|media)\/rlcao\//,/sourceMappingURL=.+\.map/,/@[a-z\d.-]+\.edu(?:\.[a-z]+)?\b/i,/10\.89\.0\.1/,/instructorEmail/])assert.ok(!pattern.test(s),name+': disallowed deployment content');}
assert.ok(size<8*1024*1024);const html=readFileSync(join(dir,'index.html'),'utf8');assert.ok(html.includes("connect-src 'none'")&&html.includes('/labspace/assets/'));console.log(files.length+' preview assets, '+size+' bytes checked');
