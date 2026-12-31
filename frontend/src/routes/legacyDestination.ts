/** Use only registry-owned destinations; its fixed mode takes precedence.
 * Other query keys and repeated values keep the context of copied bookmarks. */
export function legacyDestination(to: string, search: string, hash: string) {
  const [path, fixed] = to.split('?');
  const params = new URLSearchParams(search);
  for (const [k,v] of new URLSearchParams(fixed)) params.set(k,v);
  const query = params.toString();
  return path + (query ? '?' + query : '') + hash;
}

/**
 * 历史重定向债的**唯一登记处**。
 *
 * 这些旧路径曾经是真实入口（收藏夹、Agent 回复、文档、别人的书签里都还在），
 * 删掉就会 404，用户只会说「门户坏了」。但把它们散落在 `routes/index.tsx` 里
 * 又有两个问题：
 *
 *   1. 没人清得掉 —— 不知道哪条还在被访问，也就没人敢删；
 *   2. 路由表越读越长，真正的页面关系被淹没在转发里。
 *
 * 所以集中登记 + 埋点：每条命中都打一次 `/api/legacy-hit`，攒够 30 天零命中
 * 就可以从这张表里删掉。**删的时候只删这张表的一行**，路由表不动。
 */
export interface LegacyRedirect {
  /** 旧路径 */
  from: string;
  /** 新路径（可带 query） */
  to: string;
  /** 为什么还留着 —— 写清楚来源，将来才敢删 */
  note: string;
}

export const LEGACY_REDIRECTS: LegacyRedirect[] = [
  { from: '/services', to: '/start', note: '服务目录与「全部服务」合并为 /start' },
  { from: '/nav', to: '/start', note: '老的导航页并进 /start' },
  { from: '/favorites', to: '/start', note: '收藏与最近访问并入 /start 首屏' },
  { from: '/drawings', to: '/drawio?panel=drawings', note: '我的图形并入 /drawio 右侧面板' },
  { from: '/baserow', to: '/lab?tab=tables', note: '多维表格并入 /lab' },
  { from: '/translation', to: '/translate?mode=text', note: '文本翻译并入翻译中心页签' },
  { from: '/agent/hub', to: '/agent?mode=hub', note: '能力中心并入 /agent' },
  { from: '/network', to: '/start', note: '网络自检并入 /start 的服务状态区' },
  { from: '/colors', to: '/plot?panel=colors', note: '配色搭配并入 PlotStudio 配色弹窗' },
  { from: '/papers', to: '/literature?tab=daily', note: '每日论文直达订阅与最新论文' },
  { from: '/index.html', to: '/', note: '静态站点时代的首屏地址' },
];


/** A single canonical destination for both route matching and the workspace identity.
 * Only fixed local paths may be targets; external input is always query data. */
export function resolveWorkspaceAlias(pathname:string, search:string, hash='') {
  const path=pathname.replace(/\/$/, '') || '/';
  const item=LEGACY_REDIRECTS.find(a=>a.from===path);
  const params=new URLSearchParams(search);
  let target=item?.to;
  if(path==='/tools'){
    const tool=params.get('tool');
    target=tool==='plot'?'/plot':tool==='genomes'?'/genome-browser?tab=reference':'/drawio';
    params.delete('tool');
  }else if(path==='/genomes'){
    target='/genome-browser?tab=reference';
  }
  if(!target)return null;
  const href=legacyDestination(target,params.toString(),hash);
  const url=new URL(href,'https://workspace.invalid');
  return {href,pathname:url.pathname,search:url.search,hash:url.hash,tracked:item?.from};
}
