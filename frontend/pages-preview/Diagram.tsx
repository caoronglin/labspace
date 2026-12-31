import {useMemo} from 'react';
import {Button,Card,Flex,Typography} from 'antd';
import {DownloadOutlined} from '@ant-design/icons';
import PageShell from '../src/components/PageShell';
import {template,toDiagramSvg,toDiagramXml} from '../src/components/diagrams/model';

export default function Diagram(){
  const graph=useMemo(()=>template(['登记样本','核对计数','汇总记录']),[]);
  const svg=useMemo(()=> 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(toDiagramSvg(graph)),[graph]);
  function download(){const url=URL.createObjectURL(new Blob([toDiagramXml(graph,'叶片计数样例')],{type:'application/xml'}));const a=document.createElement('a');a.href=url;a.download='LabSpace-叶片计数样例.drawio';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
  return <PageShell title="流程图设计工作台" description="正式版默认使用实验室自托管的 draw.io；公开预览不连接编辑器或图形库。">
    <Card title="叶片计数 · 流程示例"><Flex vertical gap={14} align="start"><img alt="流程示例：登记样本、核对计数、汇总记录" src={svg} style={{width:'min(100%,640px)',maxHeight:320,objectFit:'contain',alignSelf:'center'}}/>
      <Typography.Text type="secondary">这张图由合成记录生成。下载后可用 draw.io 打开和编辑，不包含实验室文件或账号信息。</Typography.Text>
      <Button icon={<DownloadOutlined/>} onClick={download}>下载 .drawio 示例</Button>
    </Flex></Card></PageShell>;
}
