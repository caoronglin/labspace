import {Activity,Suspense,useCallback,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {App,Button,Flex,Tooltip} from 'antd';
import {CloseOutlined,HomeOutlined,PlusOutlined} from '@ant-design/icons';
import {useLocation,useNavigate,useNavigationType,type Location} from 'react-router-dom';
import {navLabel} from './navigation';
import {updateWorkspaceTabs,workspaceHref,workspaceKey,type WorkspaceTab} from './workspaceTabs';

const MAX_TABS=14;
export function useWorkspacePanels(){
  const location=useLocation(),navigate=useNavigate(),{modal}=App.useApp();
  const [tabs,setTabs]=useState<WorkspaceTab[]>(()=>[{key:workspaceKey(location),location}]);
  const activeKey=workspaceKey(location);
  const navigationType=useNavigationType();
  const previous=useRef(activeKey);
  const stored=tabs.find(t=>t.key===activeKey);
  // A plain link from the home/task directory should reopen a workspace at
  // its last location, not reset a user's directory/filter. Explicit query
  // targets and browser history are intentional navigation and still win.
  const restore=navigationType==='PUSH'&&previous.current!==activeKey&&!location.search&&!location.hash&&stored?.location.pathname===location.pathname&&Boolean(stored.location.search||stored.location.hash)?stored.location:undefined;
  const closing=useRef(false);
  useLayoutEffect(()=>{
    if(restore){navigate(workspaceHref(restore),{replace:true});return;}
    const found=tabs.some(t=>t.key===activeKey);
    if(!found&&tabs.length>=MAX_TABS){
      const target=workspaceHref(location);
      const prior=tabs.find(t=>t.key===previous.current)??tabs.at(-1)!;
      const oldest=tabs.find(t=>t.key!=='/'&&t.key!==prior.key)??tabs[0];
      navigate(workspaceHref(prior.location),{replace:true});
      if(!closing.current){
        closing.current=true;
        modal.confirm({title:`已打开 ${MAX_TABS} 个工作区`,content:`关闭「${workspaceTitle(oldest.key,oldest.location)}」再打开新工作区？未保存内容可能丢失。`,okText:'关闭并打开',cancelText:'保留当前',onOk:()=>{setTabs(v=>v.filter(t=>t.key!==oldest.key));navigate(target)},afterClose:()=>{closing.current=false}});
      }
      return;
    }
    previous.current=activeKey;
    setTabs(v=>updateWorkspaceTabs(v,location));
  },[location,activeKey,tabs.length,navigate,modal,restore]);
  const current=updateWorkspaceTabs(tabs,restore??location);
  const currentRef=useRef(current);
  currentRef.current=current;
  const open=useCallback((href:string)=>{
    const found=currentRef.current.find(t=>t.key===href);
    navigate(found&&!href.includes('?')?workspaceHref(found.location):href);
  },[navigate]);
  const close=(key:string)=>{
    const tab=current.find(t=>t.key===key);
    if(!tab)return;
    modal.confirm({title:`关闭「${workspaceTitle(key,tab.location)}」？`,content:'关闭工作区会释放页面资源。未保存的输入或修改可能丢失。',okText:'关闭工作区',cancelText:'继续保留',onOk:()=>{
      const rest=current.filter(t=>t.key!==key);
      setTabs(rest);
      if(activeKey===key)navigate(rest.length?workspaceHref(rest[Math.max(0,current.findIndex(t=>t.key===key)-1)]?.location??rest[0].location):'/',{replace:true});
    }});
  };
  return {tabs:current,activeKey,open,close};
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
  const {tabs,activeKey,open,close}=workspace;
  const strip=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});},[activeKey]);
  return <Flex align="center" className="d509-workspace-bar" gap={8}>
    <Tooltip title="打开首页"><Button type="text" aria-label="工作区首页" icon={<HomeOutlined/>} onClick={()=>open('/')}/></Tooltip>
    <div role="tablist" aria-label="已打开的工作区" className="d509-workspace-tabstrip" ref={strip}>
      {tabs.map(tab=><div key={tab.key} className={'d509-workspace-tab'+(tab.key===activeKey?' is-active':'')}>
        <button type="button" role="tab" aria-selected={tab.key===activeKey} onClick={()=>open(workspaceHref(tab.location))}>{workspaceTitle(tab.key,tab.location)}</button>
        {tab.key!=='/'&&<button type="button" className="d509-workspace-close" aria-label={'关闭 '+workspaceTitle(tab.key,tab.location)} onClick={()=>close(tab.key)}><CloseOutlined/></button>}
      </div>)}
    </div>
    <Tooltip title="打开其他工作区"><Button type="text" icon={<PlusOutlined/>} aria-label="打开其他工作区" onClick={onNew}/></Tooltip>
  </Flex>
}
export function WorkspacePanels({workspace,renderPage,fallback}:{workspace:ReturnType<typeof useWorkspacePanels>;renderPage:(location:Location)=>ReactNode;fallback:ReactNode}){
  return <>{workspace.tabs.map(tab=><Activity key={tab.key} mode={tab.key===workspace.activeKey?'visible':'hidden'}>
    <section aria-label={workspaceTitle(tab.key,tab.location)} data-workspace-active={tab.key===workspace.activeKey?'true':'false'} className="d509-workspace-panel">
      <Suspense fallback={fallback}>{renderPage(tab.location)}</Suspense>
    </section>
  </Activity>)}</>;
}
