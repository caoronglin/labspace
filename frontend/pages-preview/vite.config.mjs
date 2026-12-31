import {defineConfig} from 'vite';
import {sampleChapters} from './chapter-data.mjs';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
export default defineConfig({root,base:'/labspace/',envDir:false,
 resolve:{dedupe:['react','react-dom','antd','@ant-design/icons','@tanstack/react-query']},
 plugins:[{name:'isolated-pages-assets',enforce:'pre',resolveId(id){if(id==='virtual:pages-chapters')return '\0pages-chapters'},load(id){if(id==='\0pages-chapters')return 'export default '+JSON.stringify(sampleChapters());},transform(source,id){
   if(id.includes('/node_modules/'))return;
   let s=source;
   if(id.endsWith('/content/releases.ts'))return {code:"export const CURRENT_VERSION='preview';export const CURRENT_RELEASE={version:'preview',date:'',title:'公开体验',summary:'此页面只展示合成记录。',highlights:[]};export const RELEASES=[CURRENT_RELEASE];",map:null};
   if(id.endsWith('/WorkspacePanels.tsx')){
     const expected='const {pathname,search,hash}=window.location;';if(!s.includes(expected))this.error('Review Pages hash routing before release');
     s=s.replace(expected,"const {pathname,search,hash}=new URL(window.location.hash.slice(1)||'/',window.location.origin);");
   }
   if(id.endsWith('/src/styles.css'))s=s.replace(/@font-face\s*\{[^}]*\}/g,'');
   s=s.replaceAll('/api/background/daily','/labspace/cover.svg');
   if(s!==source)return {code:s,map:null};
 }},react()],
 build:{outDir:'dist',sourcemap:false,assetsInlineLimit:0,modulePreload:{polyfill:false},chunkSizeWarningLimit:1800}
});
