import {lazy,Suspense} from 'react';
import {Skeleton,Tabs} from 'antd';
import AnnouncementsPanel from './AnnouncementsPanel';
const Notices=lazy(()=>import('../pages/labManagement/Notices'));
export default function LabMessagePopover(){
 return <div style={{width:'min(320px,calc(100vw - 42px))',maxHeight:420,overflowY:'auto'}}><Tabs size="small" items={[{key:'announcements',label:'公告',children:<AnnouncementsPanel/>},{key:'notices',label:'站内通知',children:<Suspense fallback={<Skeleton active/>}><Notices compact/></Suspense>}]}/></div>;
}
