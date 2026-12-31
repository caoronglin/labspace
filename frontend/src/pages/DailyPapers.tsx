import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Drawer,
  Empty,
  Flex,
  Input,
  Listy,
  Pagination,
  Row,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { FilePdfOutlined, LinkOutlined, ReloadOutlined, RobotOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import {labToday,readDailyRoute,updateDailyRoute} from '../utils/dailyPaperRoute';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PageShell from '../components/PageShell';
import { api, type DailyPaper, type DailyPapersResponse } from '../services/api';
import { handoffToAgent } from '../utils/agentHandoff';
import DailySubsCard from './DailySubsCard';

/** 文献源徽标文案：后端 source 取值就是这几个小写串。 */
const SOURCE_LABELS: Record<string, string> = {
  openalex: 'OpenAlex',
  semanticscholar: 'Semantic Scholar',
  crossref: 'Crossref',
  arxiv: 'arXiv',
};

function sourceLabel(source: string): string {
  const key = (source || '').toLowerCase();
  if (!key || key === 'none') return '文献';
  return SOURCE_LABELS[key] ?? source;
}

/**
 * 把一篇论文拼成「AI 精读」的指令，交给 Agent 助手执行。
 *
 * 为什么把要求写进 prompt 而不是自己调模型：
 *   Agent 侧已经有 RAG（可检索本实验室知识库）、工具（查 DOI/引用）与
 *   长期记忆，精读结果还能顺着会话继续追问。这里另调一次模型的话，
 *   会产出两份互不相干的结论，用户也不知道该信哪个。
 */
function buildDeepReadPrompt(paper: DailyPaper): string {
  const lines = [
    '请精读下面这篇论文，按「研究问题 / 方法 / 关键结果 / 局限 / 与我的课题的关系」五段输出，中文作答，不要编造数据。',
    '',
    `标题：${paper.title || '(无)'}`,
  ];
  if (paper.authors?.length) lines.push(`作者：${paper.authors.join(', ')}`);
  if (paper.venue) lines.push(`期刊/会议：${paper.venue}`);
  if (paper.year) lines.push(`年份：${paper.year}`);
  if (paper.doi) lines.push(`DOI：${paper.doi}`);
  if (paper.url) lines.push(`原文：${paper.url}`);
  if (paper.abstract) lines.push('', `摘要：${paper.abstract}`);
  lines.push('', '如果知识库里有相关材料，请一并引用并标出来源；信息不足时请直接说明缺什么。');
  return lines.join('\n');
}

/** 单条论文：标题、来源徽标、年份、期刊、作者、DOI、摘要与全文链接。 */
function PaperItem({ paper }: { paper: DailyPaper }) {
  const navigate = useNavigate();
  const authors = paper.authors ?? [];
  const authorText = authors.slice(0, 3).join('、') + (authors.length > 3 ? ' 等' : '');
  const title = paper.title || '（无标题）';
  return (
    <div style={{ padding: '14px 4px' }}>
      <Flex vertical gap={6} style={{ width: '100%' }}>
        <Flex gap={8} wrap align="baseline">
          <Tag variant="filled" color="purple" style={{ fontSize: 11, marginInlineEnd: 0 }}>
            {sourceLabel(paper.source)}
          </Tag>
          {paper.publishedDate ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              发布于 {paper.publishedDate}
            </Typography.Text>
          ) : null}
          {paper.topic&&<Tag>{paper.topic}</Tag>}
          {paper.venue ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }} ellipsis={{ tooltip: paper.venue }}>
              {paper.venue}
            </Typography.Text>
          ) : null}
          {typeof paper.citations === 'number' ? (
            <Tag variant="filled" style={{ fontSize: 11, marginInlineEnd: 0 }}>
              被引 {paper.citations}
            </Tag>
          ) : null}
        </Flex>

        <div style={{ fontSize: 15, fontWeight: 550, lineHeight: 1.4 }}>
          {paper.url ? (
            <a href={paper.url} target="_blank" rel="noreferrer noopener" style={{ color: 'inherit' }}>
              {title}
            </a>
          ) : (
            <span>{title}</span>
          )}
        </div>

        {authorText ? (
          <Typography.Text type="secondary" style={{ fontSize: 12.5 }} ellipsis={{ tooltip: authors.join('、') }}>
            {authorText}
          </Typography.Text>
        ) : null}

        {paper.doi ? (
          <Typography.Text code style={{ fontSize: 11.5 }}>
            {paper.doi}
          </Typography.Text>
        ) : null}

        {paper.abstract ? (
          <Typography.Paragraph
            type="secondary"
            style={{ margin: 0, fontSize: 13 }}
            ellipsis={{ rows: 2, expandable: true, symbol: '展开摘要' }}
          >
            {paper.abstract}
          </Typography.Paragraph>
        ) : null}

        {/* AI 摘要后端可能没有给：没有就整块不渲染，不留空框。 */}
        {paper.aiSummary ? (
          <div
            className="d509-glass"
            style={{ borderRadius: 10, padding: '10px 12px', background: 'var(--ant-color-fill-secondary)' }}
          >
            <Typography.Text strong style={{ fontSize: 12.5 }}>
              <RobotOutlined /> AI 摘要
            </Typography.Text>
            <Typography.Paragraph style={{ margin: '4px 0 0', fontSize: 13 }}>{paper.aiSummary}</Typography.Paragraph>
          </div>
        ) : null}

        <Space size={12} wrap>
          {paper.pdfUrl ? (
            <a href={paper.pdfUrl} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12.5 }}>
              <FilePdfOutlined /> PDF
            </a>
          ) : null}
          {paper.url ? (
            <a href={paper.url} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12.5 }}>
              <LinkOutlined /> 原文
            </a>
          ) : null}
          {/*
            AI 精读：不在这里另建一套摘要管线，而是把论文信息交接给现有的
            Agent 助手（AgentScope）——它已经有 RAG、工具与长期记忆，
            重复造一套只会出现两份互不相干的"AI 结论"。
          */}
          <Button
            size="small"
            type="link"
            style={{ padding: 0, fontSize: 12.5 }}
            icon={<RobotOutlined />}
            onClick={() => {
              navigate(
                handoffToAgent(buildDeepReadPrompt(paper)),
              );
            }}
          >
            AI 精读
          </Button>
        </Space>
      </Flex>
    </div>
  );
}

export default function DailyPapers({ embedded = false }: { embedded?: boolean } = {}) {
  const [params,setParams]=useSearchParams();
  const {day:dayStr,topic,page,pageSize}=readDailyRoute(params);
  const day=dayjs(dayStr);
  const [topicInput,setTopicInput]=useState(topic);
  useEffect(()=>{setTopicInput(topic);},[topic]);
  const update=(patch:Parameters<typeof updateDailyRoute>[1])=>setParams(old=>updateDailyRoute(old,patch),{replace:true});
  const selectTopic=(value:string)=>{setTopicInput(value);update({topic:value,page:1});};
  /** 最近一次刷新的结果：全源失败时的失败原因只在这里有。 */
  const [note, setNote] = useState<{ key: string; result: DailyPapersResponse } | null>(null);
  const qc = useQueryClient();
  const [subscriptionsOpen,setSubscriptionsOpen]=useState(false);
  const subscriptions=useQuery({queryKey:['daily-subs'],queryFn:api.dailySubs,staleTime:30_000,retry:false});

  const topicKey = topicInput.trim();
  const noteKey = `${dayStr}|${topic}`;

  const { data, isFetching, error } = useQuery({
    queryKey: ['daily-papers', dayStr, topic, page, pageSize],
    queryFn: () => api.dailyPapers(dayStr, topic, page, pageSize),
    staleTime: 60_000,
    retry: false,
  });

  // In-flight jobs belong to the requested day/topic. A late result must
  // never replace the view the reader has switched to in the meantime.
  const runAll=useMutation({mutationFn:(_requestedDay:string)=>api.dailySubRun(),onSuccess:()=>{void qc.invalidateQueries({queryKey:['daily-papers']});void qc.invalidateQueries({queryKey:['daily-subs']});}});
  const eligibleCount=subscriptions.data?.subscriptions.filter(s=>s.enabled).length??0;
  const refresh = useMutation({
    mutationFn: (requested:{day:string;topic:string})=>api.dailyPapersRefresh(requested),
    onSuccess: (result,requested) => {
      setNote({key:`${requested.day}|${requested.topic}`,result});
      void qc.invalidateQueries({ queryKey: ['daily-papers',requested.day] });
    },
  });
  const refreshHere=refresh.variables?.day===dayStr&&refresh.variables?.topic===topic;
  const bulkHere=runAll.variables===dayStr && !topic;
  const applyTopic=()=>selectTopic(topicKey);
  const fetchTopic=()=>{
    if(topicKey){selectTopic(topicKey);refresh.mutate({day:dayStr,topic:topicKey});}
    else{selectTopic('');runAll.mutate(dayStr);}
  };

  // A mixed-version deployment must not label undated legacy records as new.
  const windowStart=day.subtract(6,'day').format('YYYY-MM-DD');
  const papers=(data?.papers??[]).filter(p=>p.publishedDate&&p.publishedDate>=windowStart&&p.publishedDate<=dayStr);
  const activeNote = note?.key === noteKey ? note.result : null;
  const attempts = activeNote?.attempts ?? data?.attempts ?? [];
  /** source="none" 且拿到了每个源的失败原因：说明这轮文献源全挂了，不是"今天没新论文"。 */
  const status=activeNote?.status??data?.status??'not_fetched';
  const allSourcesFailed=status==='failed';
  const total = data?.status?data?.total ?? data?.count ?? papers.length:papers.length;

  return (
    <PageShell
      embedded={embedded}
      title="每日论文"
      description="按发布日期追踪订阅主题：最近 7 天的新增文献，按最新日期排列。"
      extra={<Button type="primary" onClick={()=>setSubscriptionsOpen(true)}>管理订阅 · {subscriptions.isError?'加载失败':subscriptions.data?.subscriptions.length??0}</Button>}
    >
      <Card size="small" styles={{ body: { padding: 16 } }}>
        <Flex gap={6} wrap align="center" style={{marginBottom:10}}>
          <Typography.Text strong>订阅主题</Typography.Text>
          <Button size="small" type={!topic?'primary':'default'} onClick={()=>selectTopic('')}>全部</Button>
          {(subscriptions.data?.subscriptions??[]).map(s=><Button key={s.topic} size="small" type={topic===s.topic?'primary':'default'} onClick={()=>selectTopic(s.topic)}>{s.topic}</Button>)}
          <Button size="small" type="link" onClick={()=>setSubscriptionsOpen(true)}>订阅设置与抓取状态</Button>
        </Flex>
        <Row gutter={[12, 12]} align="middle">
          <Col xs={24} md={6}>
            <DatePicker
              value={day}
              onChange={(d) => {
                if (!d) return;
                update({day:d.format('YYYY-MM-DD'),page:1});
              }}
              format="YYYY-MM-DD"
              disabledDate={d=>d.isAfter(dayjs(labToday()),'day')}
              allowClear={false}
              style={{ width: '100%' }}
            />
          </Col>
          <Col xs={24} md={12}>
            <Input
              maxLength={120}
              value={topicInput}
              onChange={(e) => setTopicInput(e.target.value)}
              onPressEnter={applyTopic}
              placeholder="如：植物抗旱"
              allowClear
            />
          </Col>
          <Col xs={24} md={6}>
            <Space wrap>
              <Button onClick={applyTopic}>查询</Button>
              <Tooltip title={topicKey ? `抓取 ${dayStr} 的「${topicKey}」` : dayStr===labToday()?'同步本人全部已启用订阅':'查询历史日期时请指定主题'}>
                <span>
                  <Button
                    type="primary"
                    icon={<ReloadOutlined />}
                    loading={refresh.isPending||runAll.isPending}
                    disabled={!topicKey&&(eligibleCount===0||dayStr!==labToday())}
                    onClick={fetchTopic}
                  >
                    {topicKey?'抓取当前主题':'抓取全部订阅'}
                  </Button>
                </span>
              </Tooltip>
            </Space>
          </Col>
        </Row>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          发布日期范围：{windowStart} 至 {dayStr}。这不是历史高引文检索；没有精确日期的论文不会显示。跨日订阅自动去重，立即抓取可补充新收录论文。
        </Typography.Text>
      </Card>

      {subscriptions.isError&&<Alert type="warning" showIcon title="订阅列表暂时不可用" description="这不代表没有订阅；仍可查询已收录论文。" action={<Button onClick={()=>void subscriptions.refetch()}>重试订阅列表</Button>}/>}
      {bulkHere&&runAll.isSuccess&&<Alert showIcon type={runAll.data.failed?'warning':'success'} title={`订阅同步完成：${runAll.data.done} 个成功，${runAll.data.failed} 个失败`} description={runAll.data.failed?'可在订阅设置中查看各主题状态。':undefined}/>}
      {bulkHere&&runAll.isError&&<Alert showIcon type="error" title="订阅同步失败" description={runAll.error.message}/>}
      {refreshHere&&refresh.isError ? (
        <Alert
          type="error"
          showIcon
          title="刷新失败"
          description={refresh.error instanceof Error ? refresh.error.message : String(refresh.error)}
        />
      ) : null}

      {activeNote ? (
        <Alert
          type={['failed','partial'].includes(activeNote.status||'') ? 'warning' : 'success'}
          showIcon
          title={
            activeNote.status==='failed'
              ? '抓取失败：文献源不可用'
              : activeNote.status==='partial'?'本次抓取失败，保留先前已验证文献':activeNote.status==='empty'?'抓取完成：此时段没有新收录文献':`抓取完成 · ${activeNote.count} 篇`
          }
          description={attempts.map(a=>`${sourceLabel(a.source)}：${a.status.startsWith('error')?'暂不可用':a.status==='empty'?'未匹配新文献':a.status.replace('ok:','已验证')}`).join('；')}
        />
      ) : null}

      {error && !isFetching ? (
        <Alert
          type="error"
          showIcon
          title="每日论文服务暂时不可用"
          description={error instanceof Error ? error.message : String(error)}
        />
      ) : null}

      {isFetching && !data ? (
        <Card size="small">
          <Skeleton active title={{ width: '40%' }} paragraph={{ rows: 6 }} />
        </Card>
      ) : null}

      {!isFetching && !error && papers.length === 0 ? (
        <Card size="small">
          {page>1&&!allSourcesFailed ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这一页没有论文，订阅筛选未改变。">
              <Button onClick={()=>update({page:1})}>返回论文第一页</Button>
            </Empty>
          ) : allSourcesFailed ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <Flex vertical gap={8} align="center">
                  <Typography.Text>本轮所有文献源都不可用</Typography.Text>
                  <Space size={6} wrap>
                    {attempts.map((a, i) => (
                      <Tag key={`${a.source}-${i}`} color="orange" variant="filled">
                        {sourceLabel(a.source)}：{a.status}
                      </Tag>
                    ))}
                  </Space>
                </Flex>
              }
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={
                <Flex vertical gap={4} align="center">
                  <Typography.Text>{status==='not_fetched'?'尚未抓取当前日期和主题': '此日期范围内暂无新的已验证文献'}</Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {dayStr}
                    {topic ? ` · ${topic}` : ''}
                  </Typography.Text>
                </Flex>
              }
            />
          )}
        </Card>
      ) : null}

      {papers.length > 0 ? (
        <Card
          size="small"
          title={
            <Space>
              <span>最新论文</span>
              <Tag variant="filled" style={{ fontSize: 11 }}>
                {total}
              </Tag>
              <Tag variant="filled" color="purple" style={{ fontSize: 11 }}>
                {sourceLabel(data?.source ?? '')}
              </Tag>
            </Space>
          }
          extra={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {dayStr}
              {topic ? ` · ${topic}` : ''}
            </Typography.Text>
          }
        >
          <Listy
            items={papers}
            rowKey={(p) => `${p.doi || p.title}-${p.year ?? ''}-${p.source}`}
            itemRender={(p) => <PaperItem paper={p} />}
          />
          {total > pageSize ? (
            <Flex justify="flex-end" style={{ marginTop: 12 }}>
              <Pagination
                size="small"
                current={page}
                pageSize={pageSize}
                total={total}
                showSizeChanger
                pageSizeOptions={[20, 50, 100]}
                showLessItems
                onChange={(p, ps) => {
                  update({pageSize:ps,page:ps!==pageSize?1:p});
                }}
              />
            </Flex>
          ) : null}
        </Card>
      ) : null}
      {!data?.status&&Boolean(data?.papers?.length)&&<Alert type="warning" showIcon title="旧版记录缺少准确发布日期" description="请更新后端并重新抓取，历史记录不会被冒充为每日新论文。"/>}
      <Drawer title="每日论文订阅" open={subscriptionsOpen} onClose={()=>setSubscriptionsOpen(false)} size="large" destroyOnHidden>
        <DailySubsCard onRan={()=>void qc.invalidateQueries({queryKey:['daily-papers']})}/>
      </Drawer>
    </PageShell>
  );
}
