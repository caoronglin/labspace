import { useState } from "react";
import { Badge, Button, Calendar, Card, Descriptions, Empty, Flex, Select, Space, Spin, Tag, Typography } from "antd";
import { EditOutlined, PlusOutlined } from "@ant-design/icons";
import type { TableRow } from "../../services/api";
import { optionId, plainText, dateKey, renderValue, LinkRowCell } from "./fieldComponents";
import type { TablePageState } from "./useTablePage";
import dayjs from "dayjs";

function CalendarView({st}:{st:TablePageState}){
  const {viewRows,dateField,dateFields,calendarMonth,updateViewPreference,viewRowsQuery,peopleByRow,primaryField,openRowEdit,narrow}=st;
  const [day,setDay]=useState('');
  if(!dateField)return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="日历需要至少一个日期字段"/>;
  const byDay=new Map<string,TableRow[]>();
  for(const row of viewRows){
    const key=dateKey(row[dateField.name]);if(!key)continue;
    const list=byDay.get(key)||[];list.push(row);byDay.set(key,list);
  }
  const selected=day.startsWith(calendarMonth.format('YYYY-MM'))?day:calendarMonth.format('YYYY-MM-DD');
  const selectedRows=byDay.get(selected)||[];
  const selectDate=(value:dayjs.Dayjs)=>{
    const next=value.format('YYYY-MM-DD');setDay(next);
    if(value.format('YYYY-MM')!==calendarMonth.format('YYYY-MM'))updateViewPreference({month:value.startOf('month').format('YYYY-MM-DD')});
  };
  return <Spin spinning={viewRowsQuery.isFetching}>
    <Flex vertical gap={12}>
      <Flex gap={8} wrap align="center">
        <Typography.Text type="secondary">日期字段</Typography.Text>
        <Select aria-label="日历日期字段" value={dateField.id} options={dateFields.map(f=>({value:f.id,label:f.name}))}
          onChange={id=>updateViewPreference({dateId:id})} style={{minWidth:150,maxWidth:'100%'}}/>
        <Tag>当前月 · {viewRowsQuery.data?.count??0} 条</Tag>
      </Flex>
      <Calendar fullscreen={!narrow} value={dayjs(selected)} onSelect={selectDate} onPanelChange={selectDate}
        cellRender={(date,info)=>{
          if(info.type!=="date")return info.originNode;
          const rows=byDay.get(date.format("YYYY-MM-DD"))||[];
          return <div className="d509-calendar-cell">{info.originNode}{rows.length>0&&<Tag color="blue" style={{margin:0}}>{rows.length} 项</Tag>}</div>;
        }}/>
      <Card size="small" title={selected+' · 当日记录（当前页）'}>
        {!selectedRows.length?<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该日当前页无记录"/>:
          <Flex vertical gap={6}>{selectedRows.map(row=><Button key={row.id} type="text" style={{height:'auto',textAlign:'left',whiteSpace:'normal'}}
            onClick={()=>openRowEdit(row)}>{primaryField?plainText(primaryField,row[primaryField.name],peopleByRow)||`记录 #${row.id}`:`记录 #${row.id}`}</Button>)}</Flex>}
      </Card>
    </Flex>
  </Spin>;
}

/** All view modes share the same paginated, authorised row data. */
export function renderViewRenderers(st: TablePageState) {
  const {fields,viewRows,confirmDeleteRow,cardFields,createTaskFromRow,viewRowsQuery,groupField,groupFields,
    primaryField,openRowEdit,peopleByRow,tableId,canEdit,rowMutation,activeRowId,setActiveRowId,updateViewPreference}=st;
  const title=(row:TableRow)=>primaryField?plainText(primaryField,row[primaryField.name],peopleByRow)||`记录 #${row.id}`:`记录 #${row.id}`;
  const rowCard=(row:TableRow,kanban=false)=><Card key={row.id} size="small" className="d509-data-record"
    title={<Typography.Text strong style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{title(row)}</Typography.Text>}>
    <Flex vertical gap={6}>
      {cardFields.map(f=><Flex key={f.id} align="start" justify="space-between" gap={8}>
        <Typography.Text type="secondary" style={{flex:'0 0 38%',overflowWrap:'anywhere'}}>{f.name}</Typography.Text>
        <Typography.Text style={{minWidth:0,textAlign:'right',overflowWrap:'anywhere'}}>{plainText(f,row[f.name],peopleByRow)||'—'}</Typography.Text>
      </Flex>)}
      {kanban&&groupField&&canEdit&&<Select aria-label={`移动 ${title(row)} 到分组`} allowClear value={optionId(row[groupField.name])??undefined}
        options={groupField.select_options.map(o=>({value:o.id,label:o.value}))} placeholder="未分组" style={{width:'100%'}}
        disabled={rowMutation.isPending} onChange={value=>rowMutation.mutate({row,values:{[groupField.name]:value??null}})}/>}
      <Flex wrap gap={4} justify="flex-end">
        <Button size="small" type="text" icon={<PlusOutlined/>} onClick={()=>void createTaskFromRow(row)}>建为任务</Button>
        <Button size="small" icon={<EditOutlined/>} onClick={()=>openRowEdit(row)}>{canEdit?'编辑':'查看'}</Button>
        {canEdit&&<Button size="small" type="text" danger onClick={()=>confirmDeleteRow(row)}>删除</Button>}
      </Flex>
    </Flex>
  </Card>;
  const galleryView=<Spin spinning={viewRowsQuery.isFetching}>{viewRows.length?<div className="d509-data-gallery">{viewRows.map(row=>rowCard(row))}</div>:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="此页暂无记录"/>}</Spin>;
  const kanbanView=()=>{
    if(!groupField)return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="看板需要至少一个单选字段作为分组依据"/>;
    const groups=[...groupField.select_options.map(o=>({key:String(o.id),label:o.value,rows:[] as TableRow[]})),{key:'__none',label:'未分组',rows:[] as TableRow[]}];
    const byKey=new Map(groups.map(g=>[g.key,g]));
    for(const row of viewRows)(byKey.get(String(optionId(row[groupField.name])??''))||groups[groups.length-1]).rows.push(row);
    return <Spin spinning={viewRowsQuery.isFetching}><Flex vertical gap={12}>
      <Flex gap={8} align="center" wrap><Typography.Text type="secondary">分组字段</Typography.Text>
        <Select aria-label="看板分组字段" value={groupField.id} options={groupFields.map(f=>({value:f.id,label:f.name}))}
          onChange={id=>updateViewPreference({groupId:id})} style={{minWidth:150,maxWidth:'100%'}}/>
        <Typography.Text type="secondary">各列统计当前页；{canEdit?'可直接移动记录至其他分组':'当前只读'}</Typography.Text></Flex>
      <div className="d509-data-kanban" aria-label="看板分组" tabIndex={0}>{groups.map(g=><Card key={g.key} className="d509-data-lane" size="small"
        title={<Space size={6}><Badge color={g.key==='__none'?'#94a3b8':'var(--d509-accent,var(--d509-brand))'}/><Typography.Text strong>{g.label}</Typography.Text><Tag>{g.rows.length}</Tag></Space>}>
          <Flex vertical gap={8}>{g.rows.length?g.rows.map(r=>rowCard(r,true)):<Typography.Text type="secondary">暂无记录</Typography.Text>}</Flex>
      </Card>)}</div>
    </Flex></Spin>;
  };
  const calendarView=()=> <CalendarView st={st}/>;
  const formView=()=>{
    const row=viewRows.find(r=>r.id===activeRowId)||viewRows[0];
    return <Spin spinning={viewRowsQuery.isFetching}>{!row?<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="此页暂无记录"/>:
      <Flex vertical gap={12}>
        <Flex align="center" wrap gap={8}>
          <Select aria-label="表单记录" value={row.id} options={viewRows.map(r=>({value:r.id,label:title(r)}))} style={{flex:'1 1 220px',minWidth:0}}
            onChange={setActiveRowId}/>
          <Button disabled={viewRows.indexOf(row)<=0} onClick={()=>setActiveRowId(viewRows[viewRows.indexOf(row)-1].id)}>上一条</Button>
          <Button disabled={viewRows.indexOf(row)>=viewRows.length-1} onClick={()=>setActiveRowId(viewRows[viewRows.indexOf(row)+1].id)}>下一条</Button>
          <Button type="primary" onClick={()=>openRowEdit(row)}>{canEdit?'编辑记录':'查看详情'}</Button>
        </Flex>
        <Descriptions bordered column={{xs:1,sm:1,md:2}} size="small" items={fields.map(f=>({key:f.id,label:f.name,children:<div style={{overflowWrap:'anywhere'}}>
          {f.type==="link_row"?<LinkRowCell tableId={tableId as number} field={f} value={row[f.name]}/>:renderValue(f,row[f.name],peopleByRow)}</div>}))}/>
      </Flex>}</Spin>;
  };
  return {rowCard,galleryView,kanbanView,calendarView,formView};
}
