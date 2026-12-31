import {Flex,Segmented} from 'antd';
import {useSearchParams} from 'react-router-dom';
import PageShell from '../components/PageShell';
import Schedule from './labManagement/Schedule';
import Resources from './labManagement/Resources';
import Inventory from './labManagement/Inventory';
import Finance from './labManagement/Finance';
import Notices from './labManagement/Notices';
const tabs=[{value:'schedule',label:'日历与事务'},{value:'resources',label:'仪器与预约'},{value:'inventory',label:'物资与领用'},{value:'finance',label:'经费与采购'},{value:'notices',label:'站内通知'}];
export default function LabManagement(){
 const [params,setParams]=useSearchParams(),tab=tabs.find(t=>t.value===params.get('tab'))?.value||'schedule';
 return <PageShell title="实验室运营" description="真实资源、预约、物资、采购与实验室事务，统一管理且按权限执行。">
 <Flex vertical gap={12}>
 <div style={{overflowX:'auto',maxWidth:'100%',paddingBottom:3}}><Segmented value={tab} onChange={v=>setParams({tab:String(v)})} options={tabs}/></div>
 {tab==='schedule'?<Schedule/>:tab==='resources'?<Resources/>:tab==='inventory'?<Inventory/>:tab==='finance'?<Finance/>:<Notices/>}
 </Flex></PageShell>
}
