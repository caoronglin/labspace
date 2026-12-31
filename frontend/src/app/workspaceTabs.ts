import type { Location } from 'react-router-dom';

/** A route is a workspace; query/deep links address a view within it. */
export function workspaceKey(location:Pick<Location,'pathname'|'search'>):string {
  const path=location.pathname.replace(/\/$/,'')||'/';
  if(path==='/tools'){
    const tool=new URLSearchParams(location.search).get('tool');
    return tool==='plot'?'/plot':tool==='genomes'?'/genome-browser':'/drawio';
  }
  const aliases:Record<string,string>={
    '/genomes':'/genome-browser','/drawings':'/drawio','/papers':'/literature','/baserow':'/lab',
    '/translation':'/translate','/agent/hub':'/agent','/colors':'/plot','/favorites':'/start',
    '/services':'/start','/nav':'/start','/network':'/start','/index.html':'/',
  };
  return aliases[path]??path;
}

export const workspaceHref=(location:Pick<Location,'pathname'|'search'|'hash'>)=>location.pathname+location.search+location.hash;
export type WorkspaceTab={key:string;location:Location};
export function updateWorkspaceTabs(tabs:WorkspaceTab[],location:Location):WorkspaceTab[]{
  const key=workspaceKey(location),next={key,location};
  const found=tabs.find(t=>t.key===key);
  if(found?.location.key===location.key&&workspaceHref(found.location)===workspaceHref(location))return tabs;
  return found?tabs.map(t=>t.key===key?next:t):[...tabs,next];
}
