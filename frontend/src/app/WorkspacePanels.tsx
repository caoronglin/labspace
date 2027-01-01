import {LegacyRedirectRoute} from '../routes/legacyRedirects';
import {resolveWorkspaceAlias} from '../routes/legacyDestination';
import {Activity,Suspense,useCallback,useInsertionEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {App,Button,Flex,Tooltip} from 'antd';
import {CloseOutlined,HomeOutlined,PlusOutlined} from '@ant-design/icons';
import {createPortal} from 'react-dom';
import {useHref,useLocation,useNavigate,useNavigationType,type Location} from 'react-router-dom';
import {navLabel} from './navigation';
import {useAuth} from './AuthContext';
import {updateWorkspaceTabs,workspaceHref,workspaceKey,type WorkspaceTab} from './workspaceTabs';

const MAX_TABS=14;
// The public AntD semantic slots work for both modal.confirm and the context holder.
const workspaceConfirm = {
  rootClassName:'d509-workspace-dialog', width:440, centered:true, style:{maxWidth:'calc(100vw - 32px)'},
  focusable:{autoFocusButton:'cancel' as const},
  mask:{closable:false,blur:false},
  styles:{container:{padding:'clamp(18px, 4vw, 24px)',borderRadius:16,background:'var(--d509-surface)',backdropFilter:'none'},
    body:{padding:0},mask:{backgroundColor:'rgba(22, 35, 49, .28)',backdropFilter:'none'}},
};
// BrowserRouter updates window.history synchronously but commits its React
// location in a transition. Capture the actual URL before leaving a workspace
// so a quick click cannot reopen the previous query/filter.
function browserLocation(hashRouter:boolean):Location{
  const {pathname,search,hash}=window.location;
  const state=window.history.state;
  const actual=hashRouter?new URL(hash.slice(1)||'/',window.location.origin):{pathname,search,hash};
  return {pathname:actual.pathname,search:actual.search,hash:actual.hash,key:state?.key??'default',state:state?.usr??null};
}
export function useWorkspacePanels(){
  const location=useLocation(),navigate=useNavigate(),{modal}=App.useApp(),hashRouter=useHref("/").includes("#/");
  const activeKey=workspaceKey(location),navigationType=useNavigationType();
  const {labOperationsEnabled,featureLoading}=useAuth();
  const [tabs,setTabs]=useState<WorkspaceTab[]>(()=>[{key:activeKey,location}]);
  const registry=useRef(tabs),previous=useRef(activeKey),closing=useRef(false);
  const commit=useCallback((next:WorkspaceTab[])=>{
    if(next===registry.current)return;
    registry.current=next;setTabs(next);
  },[]);
  const capture=useCallback(()=>{
    const live=browserLocation(hashRouter),key=workspaceKey(live);
    if(registry.current.some(t=>t.key===key)){
      commit(updateWorkspaceTabs(registry.current,live));
    }
    return registry.current;
  },[commit,hashRouter]);
  const stored=registry.current.find(t=>t.key===activeKey);
  const restore=navigationType==='PUSH'&&previous.current!==activeKey&&!location.search&&!location.hash&&stored?.location.pathname===location.pathname&&Boolean(stored.location.search||stored.location.hash)?stored.location:undefined;
  useLayoutEffect(()=>{
    const live=browserLocation(hashRouter);
    // An intermediate transition may commit after history has moved again.
    // Never allow it to replace the more recent route saved by capture().
    if(workspaceHref(live)!==workspaceHref(location)||live.key!==location.key)return;
    if(restore){navigate(workspaceHref(restore),{replace:true,state:restore.state});return;}
    const saved=registry.current,found=saved.some(t=>t.key===activeKey);
    if(!found&&saved.length>=MAX_TABS){
      const target=workspaceHref(location),prior=saved.find(t=>t.key===previous.current)??saved.at(-1)!;
      const oldest=saved.find(t=>t.key!=='/'&&t.key!==prior.key)??saved[0];
      navigate(workspaceHref(prior.location),{replace:true,state:prior.location.state});
      if(!closing.current){
        closing.current=true;
        modal.confirm({...workspaceConfirm,title:`已打开 ${MAX_TABS} 个工作区`,content:`关闭「${workspaceTitle(oldest.key,oldest.location)}」再打开新工作区？未保存内容可能丢失。`,okText:'关闭并打开',cancelText:'保留当前',onOk:()=>{commit(registry.current.filter(t=>t.key!==oldest.key));navigate(target)},afterClose:()=>{closing.current=false}});
      }
      return;
    }
    previous.current=activeKey;
    commit(updateWorkspaceTabs(saved,location));
  },[location,activeKey,navigate,modal,restore,commit,hashRouter]);
  // Remove suspended operations tabs after the user leaves the disabled deep link.
  useLayoutEffect(()=>{if(!featureLoading&&!labOperationsEnabled&&activeKey!=='/lab-management'&&registry.current.some(t=>t.key==='/lab-management'))commit(registry.current.filter(t=>t.key!=='/lab-management'));},[activeKey,featureLoading,labOperationsEnabled,commit]);
  // Normal in-page links and buttons can also navigate before a transition
  // commits. Only read the current in-app URL, not other browser history.
  useLayoutEffect(()=>{
    document.addEventListener('click',capture,true);
    return()=>document.removeEventListener('click',capture,true);
  },[capture]);
  // Do not mount a new page or fire its effects behind the tab-limit confirmation.
  const blocked=!tabs.some(t=>t.key===activeKey)&&tabs.length>=MAX_TABS;
  const current=blocked?tabs:updateWorkspaceTabs(tabs,restore??location);
  const open=useCallback((href:string)=>{
    const saved=capture(),found=saved.find(t=>t.key===href);
    if(found&&!href.includes('?'))navigate(workspaceHref(found.location),{state:found.location.state});
    else navigate(href);
  },[capture,navigate]);
  const activate=useCallback((key:string)=>{
    const found=capture().find(t=>t.key===key);
    if(found)navigate(workspaceHref(found.location),{state:found.location.state});
  },[capture,navigate]);
  const close=(key:string)=>{
    const saved=capture(),tab=saved.find(t=>t.key===key);
    if(!tab)return;
    modal.confirm({...workspaceConfirm,title:`关闭「${workspaceTitle(key,tab.location)}」？`,content:'未保存的输入或修改可能丢失。要保留当前页面，请选择「继续保留」。',okText:'关闭工作区',cancelText:'继续保留',onOk:()=>{
      const latest=capture(),rest=latest.filter(t=>t.key!==key),wasActive=workspaceKey(browserLocation(hashRouter))===key;
      commit(rest);
      if(wasActive){const target=rest[Math.max(0,latest.findIndex(t=>t.key===key)-1)]??rest[0];navigate(target?workspaceHref(target.location):'/',{replace:true,state:target?.location.state});}
    }});
  };
  return {tabs:current,activeKey:blocked?previous.current:activeKey,blocked,open,activate,close};
}

function workspaceTitle(key:string,location:Location):string{
  const params=new URLSearchParams(location.search);
  if(key==='/literature')return '文献与论文';
  if(key==='/lab')return '多维表格';
  if(key==='/bio-tools'&&params.get('mode')==='plasmid')return '生信与质粒';
  if(key==='/start')return '服务与检索';
  if(key.startsWith('/embed/'))return '应用 · '+key.split('/').at(-1);
  if(key.startsWith('/services/'))return '服务 · '+key.split('/').at(-1);
  return navLabel(key)||'工作区';
}

export function WorkspaceTabBar({workspace,onNew}:{workspace:ReturnType<typeof useWorkspacePanels>;onNew:()=>void}){
  const {tabs,activeKey,open,activate,close}=workspace;
  const strip=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});},[activeKey]);
  return <Flex align="center" className="d509-workspace-bar" gap={8}>
    <Tooltip title="打开首页"><Button type="text" aria-label="工作区首页" icon={<HomeOutlined/>} onClick={()=>open('/')}/></Tooltip>
    <div role="tablist" aria-label="已打开的工作区" className="d509-workspace-tabstrip" ref={strip}>
      {tabs.map(tab=><div key={tab.key} className={'d509-workspace-tab'+(tab.key===activeKey?' is-active':'')}>
        <button type="button" role="tab" aria-selected={tab.key===activeKey} tabIndex={tab.key===activeKey?0:-1}
          onKeyDown={event=>{
            const index=tabs.indexOf(tab), last=tabs.length-1;
            const target=event.key==='Home'?0:event.key==='End'?last:event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+last)%tabs.length:-1;
            if(target<0)return;
            event.preventDefault();strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target]?.focus();
            activate(tabs[target].key);
          }} onClick={()=>activate(tab.key)}>{workspaceTitle(tab.key,tab.location)}</button>
        {tab.key!=='/'&&<button type="button" className="d509-workspace-close" aria-label={'关闭 '+workspaceTitle(tab.key,tab.location)} onClick={()=>close(tab.key)}><CloseOutlined/></button>}
      </div>)}
    </div>
    <Tooltip title="打开其他工作区"><Button type="text" icon={<PlusOutlined/>} aria-label="打开其他工作区" onClick={onNew}/></Tooltip>
  </Flex>
}
// Detaching a browsing context resets it on reinsert (draw.io, external embeds,
// media and graphics/terminal surfaces); preserve those in their hidden Activity.
// For ordinary forms/tables, React continues to own a stable portal target while
// the inactive target is parked outside the live document. Local state, inputs
// and the per-workspace location survive; hidden nodes don't enter DOM queries,
// document layout, or CSS selector work. Activity still pauses effects.
function keepConnectedDOM(target:HTMLElement,key:string){
  return (key==='/drawio'&&!!target.querySelector('iframe'))||key==='/plot'||key==='/genome-browser'||key.startsWith('/embed/')||
    !!target.querySelector('iframe,video,audio,canvas,object,embed');
}
function WorkspacePanel({tab,active,renderPage,fallback}:{tab:WorkspaceTab;active:boolean;renderPage:(location:Location)=>ReactNode;fallback:ReactNode}){
 const host=useRef<HTMLElement|null>(null),[target]=useState(()=>document.createElement('div'));
 const [ready,setReady]=useState(false);
 const attach=useCallback((node:HTMLElement|null)=>{
   host.current=node;
   setReady(!!node);
 },[]);
 // Insertion effects run before descendants' layout effects reconnect.
 // The first render has no host, so attach once the section ref is available.
 useInsertionEffect(()=>{
   if(active||keepConnectedDOM(target,tab.key)){if(host.current&&target.parentElement!==host.current)host.current.append(target);}
   else if(target.parentNode)target.remove();
 },[active,target,tab.key,ready]);
 useLayoutEffect(()=>{
   if(active&&host.current&&!target.parentNode)host.current.append(target);
 },[active,target,ready]);
 const alias=resolveWorkspaceAlias(tab.location.pathname,tab.location.search,tab.location.hash);
 const at=alias?{...tab.location,pathname:alias.pathname,search:alias.search,hash:alias.hash}:tab.location;
 return <section ref={attach} aria-label={workspaceTitle(tab.key,at)} data-workspace-active={active?'true':'false'} className="d509-workspace-panel" hidden={!active}>
   {ready&&createPortal(<Activity mode={active?'visible':'hidden'}><Suspense fallback={fallback}>{renderPage(at)}</Suspense></Activity>,target)}
 </section>;
}
export function WorkspacePanels({workspace,renderPage,fallback}:{workspace:ReturnType<typeof useWorkspacePanels>;renderPage:(location:Location)=>ReactNode;fallback:ReactNode}){
  return <>{!workspace.blocked&&<LegacyRedirectRoute/>}{workspace.tabs.map(tab=>
    <WorkspacePanel key={tab.key} tab={tab} active={tab.key===workspace.activeKey} renderPage={renderPage} fallback={fallback}/>
  )}</>;
}
