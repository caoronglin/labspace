import { isHexColor, readPreference } from './contrast.ts';

export type ThemeMode = 'light' | 'dark' | 'auto';
export type Appearance = {mode:ThemeMode;primary:string;accent:string;surface:string;font:'system'|'honor';fontSize:14|15|16;image:string|null};
export const DEFAULT_APPEARANCE: Appearance={mode:'auto',primary:'#2B5CE6',accent:'#12A594',surface:'#f2f5f8',font:'system',fontSize:14,image:null};
const MAX_IMAGE_CHARS=900000;
export function safeImage(value:unknown): value is string {
  return typeof value==='string'&&value.length<=MAX_IMAGE_CHARS&&/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(value);
}
export function appearanceKey(account:string) {return 'labspace.appearance.v1.'+(account?'user.'+encodeURIComponent(account):'guest');}
export function normalizeAppearance(value:unknown, fallback=DEFAULT_APPEARANCE):Appearance {
  const v=value&&typeof value==='object'?value as Partial<Appearance>:{};
  return {
    mode:v.mode==='light'||v.mode==='dark'||v.mode==='auto'?v.mode:fallback.mode,
    primary:isHexColor(v.primary)?v.primary:fallback.primary,
    accent:isHexColor(v.accent)?v.accent:fallback.accent,
    surface:isHexColor(v.surface)?v.surface:fallback.surface,
    font:v.font==='system'||v.font==='honor'?v.font:fallback.font,
    fontSize:v.fontSize===14||v.fontSize===15||v.fontSize===16?v.fontSize:fallback.fontSize,
    image:safeImage(v.image)?v.image:null,
  };
}
export function readAppearance(account:string):Appearance {
  // Old global preferences were non-private mode/color device defaults.
  // Never migrate background images or write back another account's preferences.
  const fallback=normalizeAppearance({mode:readPreference('labspace.theme'),primary:readPreference('labspace.primary')});
  try{return normalizeAppearance(JSON.parse(readPreference(appearanceKey(account))||'null'),fallback);}
  catch{return fallback;}
}
export function persistAppearance(account:string,value:Appearance):boolean {
  try{localStorage.setItem(appearanceKey(account),JSON.stringify(value));return true;}
  catch{return false;}
}

/** Decode only a local raster image, strip metadata, constrain resolution and storage. */
export async function prepareBackground(file:File):Promise<string> {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8*1024*1024)throw new Error('请选择不超过 8 MiB 的 JPG / PNG / WebP 图片');
  const image=await createImageBitmap(file);
  try {
    if(!image.width||!image.height||image.width*image.height>36_000_000)throw new Error('图片像素过大，请先缩小');
    const ratio=Math.min(1,1600/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('当前浏览器无法处理图片');
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.83,.70,.55,.40]){
      const url=canvas.toDataURL('image/jpeg',quality);
      if(safeImage(url))return url;
    }
    throw new Error('图片压缩后仍过大，请选择较小的图片');
  } finally {image.close();}
}

export function mixPageTint(pref:string,dark:boolean):string {
 const base=dark?'#101821':'#f2f5f8';
 return '#'+[1,3,5].map(i=>Math.round(parseInt(base.slice(i,i+2),16)*.80+parseInt(pref.slice(i,i+2),16)*.20).toString(16).padStart(2,'0')).join('');
}
