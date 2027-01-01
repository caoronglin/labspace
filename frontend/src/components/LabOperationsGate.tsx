import {Button,Empty,Skeleton} from 'antd';
import {Link} from 'react-router-dom';
import {useAuth} from '../app/AuthContext';
import type {ReactNode} from 'react';
export default function LabOperationsGate({children}:{children:ReactNode}){
 const {labOperationsEnabled,featureLoading,featureError,isAdmin}=useAuth();
 if(featureLoading)return <Skeleton active paragraph={{rows:2}}/>;
 if(labOperationsEnabled)return <>{children}</>;
 return <section aria-label="实验室运营已暂停"><Empty description={featureError?'暂时无法确认开放状态，请稍后重试。':'实验室运营已暂停，已有记录保留。'}><Link to={isAdmin?'/admin/settings':'/'}><Button>{isAdmin?'管理功能开关':'返回首页'}</Button></Link></Empty></section>;
}
