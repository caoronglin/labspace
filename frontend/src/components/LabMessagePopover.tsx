import {useAuth} from '../app/AuthContext';
import {lazy,Suspense} from 'react';
import {Skeleton,Tabs} from 'antd';
import AnnouncementsPanel from './AnnouncementsPanel';
const Notices=lazy(()=>import('../pages/labManagement/Notices'));
export default function LabMessagePopover(){
 const {labOperationsEnabled}=useAuth();
 return <div style={{width:'min(320px,calc(100vw - 42px))',maxHeight:420,overflowY:'auto'}}><Tabs size="small" items={[{key:'announcements',label:'公告',children:<AnnouncementsPanel/>},...(labOperationsEnabled?[{key:'notices',label:'站内通知',children:<Suspense fallback={<Skeleton active/>}><Notices compact/></Suspense>}]:[])]}/></div>;
}
