import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Drawer,
  Empty,
  Flex,
  Select,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useNavigate } from 'react-router-dom';
import {
  DeleteOutlined as DeleteIcon,
  DownloadOutlined,
  ApiOutlined,
  ExperimentOutlined,
  MenuOutlined,
  PlusOutlined as PlusIcon,
  ReloadOutlined as ReloadIcon,
  RobotOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SaveOutlined as SaveIcon,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { Prompts, Sender, Welcome } from '@ant-design/x';
import { tokens } from '../../theme/tokens.ts';
import { palette } from '../../theme/palette.ts';
import AgentConversations from './AgentConversations.tsx';
import AgentMessages from './AgentMessages.tsx';
import HitlPanel from './HitlPanel.tsx';
import MyApiModal from './MyApiModal.tsx';
import AgentPreferencesDialog from './AgentPreferencesDialog';
import { api } from '../../services/api';
import type { AgentChatState } from './useAgentChat.ts';

interface Props {
  chat: AgentChatState;
  narrow: boolean;
  onOpenMemory: () => void;
}

const SCIENTIFIC_PRESETS: Record<string, { label: string; description: string; prompt: string }> = {
  tbtools: {
    label: 'TBtools 基因组与启动子解读',
    description: '基于 N50、顺式作用元件（ABRE/TATA）或表达矩阵给出分析建议',
    prompt: '请帮我解读以下 TBtools 基因组/启动子 Motif 扫描结果，并给出下一步差异表达验证与 PlotStudio 热图绘制建议：\n',
  },
  bioxmd: {
    label: 'BioXMD 蛋白结构与 MD 轨迹评估',
    description: '解读 PDB 回转半径 Rg、B-factor、二硫键与 GROMACS .xvg 平衡段',
    prompt: '请评估以下蛋白结构（Rg/二硫键/B-factor）或 GROMACS .xvg 轨迹平衡段指标，指出构象稳定性与潜在柔性区：\n',
  },
  lit: {
    label: '文献精读与实验方案拆解',
    description: '用 Europe PMC 检索进展，提炼关键方法、对照设计与可复现参数',
    prompt: '请检索最新文献并拆解实验方案（含关键对照、样本量与统计检验方法）：主题为 ',
  },
  plot: {
    label: 'PlotStudio 出版级科研绘图方案',
    description: '推荐期刊规范图型（NPG/Lancet 配色）与统计显著性标注方式',
    prompt: '我有以下实验数据结构，请推荐最合适的 PlotStudio 图表模板、配色方案与统计检验标注：\n',
  },
  todo: {
    label: '生成 D509 工作台实验待办',
    description: '把本周实验步骤拆分为带优先级的个人工作台待办清单',
    prompt: '请将以下科研任务拆解为可执行步骤（含优先级与预计耗时），便于我写入个人工作台：\n',
  },
};

export default function AgentChatPanel({ chat, narrow, onOpenMemory }: Props) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [mobileSessionsOpen, setMobileSessionsOpen] = useState(false);
  const [myApiOpen, setMyApiOpen] = useState(false);
  const [preferencesOpen,setPreferencesOpen]=useState(false);
  const myApiCount=useQuery({queryKey:['agent-my-apis'],queryFn:api.agentMyApis,staleTime:60_000}).data?.items.length??0;
  const {
    activeId,
    selectSession,
    input,
    setInput,
    generating,
    streamError,
    setStreamError,
    streamNotice,
    setStreamNotice,
    pendingHitl,
    setPendingHitl,
    selectedModel,
    setSelectedModel,
    statusQuery,
    modelsQuery,
    quotaQuery,
    sessionsQuery,
    sessionQuery,
    sessions,
    activeSession,
    createMut,
    saveMemoryMut,
    saveKnowledgeMut,
    displayMessages,
    send,
    stop,
    regenerate,
    handleCopy,
    status,
    skills,
    fillSkill,
    quotaText,
    modelOptions,
    confirmDeleteSession,
  } = chat;

  const chooseModel=(modelId:string)=>{
    if(generating||createMut.isPending||modelId===activeSession?.model)return;
    if(activeId)createMut.mutate(modelId);else setSelectedModel(modelId);
  };

  const suggestionItems = useMemo(
    () => [
      ...skills.map((skill) => ({
        key: `skill:${skill.name}`,
        icon: <ThunderboltOutlined style={{ color: tokens.colorPrimary }} />,
        label: skill.name,
        description: skill.description,
      })),
      ...Object.entries(SCIENTIFIC_PRESETS).map(([key, item]) => ({
        key: `preset:${key}`,
        icon: <ExperimentOutlined style={{ color: tokens.colorPrimary }} />,
        label: item.label,
        description: item.description,
      })),
    ],
    [skills],
  );

  const exportMarkdown = () => {
    if (!displayMessages.length) return;
    const title = activeSession?.title || 'LabSpace Agent 对话记录';
    const lines = [
      `# ${title}`,
      '',
      `> 导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`,
      '',
      ...displayMessages.flatMap((m) => [
        `## ${m.role === 'user' ? '提问' : 'Agent 助手'}`,
        '',
        m.content || '',
        '',
      ]),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.replace(/[:*?"<>|/]/g, '_')}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const conversations = (
    <AgentConversations
      sessions={sessions}
      activeId={activeId}
      onSelect={(id) => {
        selectSession(id);
        setMobileSessionsOpen(false);
      }}
      onDelete={confirmDeleteSession}
    />
  );

  const toolbar = (
    <Card size="small" styles={{ body: { padding: '10px 14px' } }} data-testid="agent-toolbar">
      <Flex justify="space-between" align="center" wrap gap={10}>
        <Space wrap size={8}>
          {narrow ? (
            <Button icon={<MenuOutlined />} onClick={() => setMobileSessionsOpen(true)}>
              会话
            </Button>
          ) : null}
          <Button
            type="primary"
            icon={<PlusIcon />}
            loading={createMut.isPending}
            disabled={generating}
            onClick={() => createMut.mutate(selectedModel)}
          >
            新建会话
          </Button>
          {activeId ? (
            <Tooltip title="删除当前会话">
              <Button
                danger
                icon={<DeleteIcon />}
                aria-label="删除当前会话"
                disabled={generating}
                onClick={() => confirmDeleteSession(activeId)}
              />
            </Tooltip>
          ) : null}
        </Space>
        <Space wrap size={8}>
          {status?.magpie?.enabled && status?.magpie?.privacy_masking_enabled ? (
            <Tooltip
              title={
                status.magpie.fail_closed
                  ? '已接入 Magpie 本地模型转发与隐私过滤（Fail-Closed）：出站前自动脱敏密钥、口令与个人敏感信息，回复时自动还原'
                  : '已接入 Magpie 本地模型转发与隐私过滤：出站前自动脱敏密钥与个人敏感信息'
              }
            >
              <Tag
                icon={<SafetyCertificateOutlined />}
                color="success"
                style={{ marginInlineEnd: 0, cursor: 'default' }}
              >
                Magpie 隐私过滤
              </Tag>
            </Tooltip>
          ) : null}
          <Dropdown
            trigger={['click']}
            menu={{
              items:
                skills.length === 0
                  ? [{ key: 'none', label: '管理员尚未启用技能', disabled: true }]
                  : skills.map((skill) => ({
                      key: skill.name,
                      label: (
                        <Flex vertical gap={2} style={{ maxWidth: 300 }}>
                          <Typography.Text strong style={{ fontSize: 13 }}>
                            {skill.name}
                          </Typography.Text>
                          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                            {skill.description}
                          </Typography.Text>
                        </Flex>
                      ),
                    })),
              onClick: ({ key }) => {
                if (key !== 'none') fillSkill(String(key));
              },
            }}
          >
            <Button icon={<ThunderboltOutlined style={{ color: tokens.colorPrimary }} />}>
              可用技能{skills.length ? ` (${skills.length})` : ''}
            </Button>
          </Dropdown>
          <Tooltip title="长期记忆：跨会话保留的结论、偏好与方法">
            <Button icon={<SaveIcon style={{ color: tokens.colorPrimary }} />} onClick={onOpenMemory}>
              记忆{status?.memoryCount ? ` (${status.memoryCount})` : ''}
            </Button>
          </Tooltip>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: '/bio-tools', label: '生信工具（TBtools / BioXMD / 比对）' },
                { key: '/genome-browser', label: '基因组与 SNP-index 浏览器（JBrowse / QTL-seq）' },
                { key: '/bio-nav', label: '生信资源导航（Awesome-Bioinformatics-CN）' },
                { key: '/plot', label: 'PlotStudio 科研绘图工作台' },
                { key: '/pdf', label: '原生 PDF 工具箱' },
                { key: '/workbench', label: '个人科研工作台' },
              ],
              onClick: ({ key }) => navigate(String(key)),
            }}
          >
            <Button icon={<ExperimentOutlined />}>科研联动</Button>
          </Dropdown>
          <Tooltip title="将当前对话导出为 Markdown 实验笔记">
            <Button
              icon={<DownloadOutlined />}
              disabled={displayMessages.length === 0}
              onClick={exportMarkdown}
            >
              导出 MD
            </Button>
          </Tooltip>
          <Tooltip title="刷新会话列表">
            <Button
              icon={<ReloadIcon />}
              loading={sessionsQuery.isFetching}
              aria-label="刷新会话列表"
              onClick={() => void sessionsQuery.refetch()}
            />
          </Tooltip>
        </Space>
      </Flex>
    </Card>
  );

  const noSessions = !sessionsQuery.isLoading && sessions.length === 0;

  const renderChatBody = () => {
    if (noSessions) {
      return (
        <Flex vertical align="center" justify="center" style={{ flex: 1, minHeight: 0, gap: 12 }}>
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有会话" style={{ margin: '24px 0' }} />
          <Typography.Text type="secondary">点击上方「新建会话」或直接在下方提问开始对话</Typography.Text>
        </Flex>
      );
    }
    if (!activeId) {
      if (sessionsQuery.isLoading) return <Skeleton active paragraph={{ rows: 6 }} />;
      return (
        <Flex vertical align="center" justify="center" style={{ flex: 1, minHeight: 0 }}>
          <Empty
            image={<RobotOutlined style={{ fontSize: 48, color: palette.neutral.n250 }} />}
            description={narrow ? '点击「会话」选择历史对话' : '从左侧选择一个会话开始对话'}
          />
        </Flex>
      );
    }
    if (sessionQuery.isLoading) return <Skeleton active paragraph={{ rows: 6 }} />;
    if (sessionQuery.isError) {
      return (
        <Alert
          type="error"
          showIcon
          title="会话加载失败"
          description={sessionQuery.error instanceof Error ? sessionQuery.error.message : '请稍后重试'}
          action={
            <Button size="small" onClick={() => void sessionQuery.refetch()}>
              重试
            </Button>
          }
        />
      );
    }
    return (
      <div className="d509-agent-scroll">
        {displayMessages.length === 0 ? (
          <Flex vertical align="center" justify="center" style={{ flex: 1, gap: 16, padding: '20px 8px' }}>
            <Welcome
              variant="borderless"
              icon={<RobotOutlined style={{ fontSize: 40, color: tokens.colorPrimary }} />}
              title="今天想研究什么？"
              description="多步深度调研 · 数据库检索 · 文献与知识库沉淀"
            />
            <Prompts
              title="试试这些"
              wrap
              items={suggestionItems}
              onItemClick={(info) => {
                const key = String(info.data.key ?? '');
                if (key.startsWith('skill:')) fillSkill(key.slice('skill:'.length));
                else if (key.startsWith('preset:')) {
                  const preset = SCIENTIFIC_PRESETS[key.slice('preset:'.length)];
                  setInput(preset ? preset.prompt : String(info.data.label));
                } else setInput(String(info.data.label));
              }}
            />
          </Flex>
        ) : (
          <AgentMessages
            messages={displayMessages}
            onCopy={(text) => void handleCopy(text)}
            onRegenerate={() => void regenerate()}
            onSaveKnowledge={(text) => saveKnowledgeMut.mutate(text)}
            onSaveMemory={(text) => saveMemoryMut.mutate(text)}
          />
        )}
      </div>
    );
  };

  const workspaceHeight = narrow ? 'calc(100dvh - 200px)' : 'calc(100dvh - 216px)';

  return (
    <>
    <Flex vertical gap={12} className="d509-agent-chat">
      {toolbar}
      <Flex
        gap={12}
        align="stretch"
        style={{
          height: workspaceHeight,
          minHeight: narrow ? 460 : 520,
          maxHeight: workspaceHeight,
          overflow: 'hidden',
        }}
      >
        {narrow ? null : (
          <div style={{ width: 268, flex: '0 0 268px', height: '100%', minHeight: 0, overflow: 'hidden' }}>
            {conversations}
          </div>
        )}
        <Card
          size="small"
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
          styles={{
            header: { flexShrink: 0 },
            body: {
              flex: 1,
              minHeight: 0,
              padding: '12px 16px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            },
          }}
          title={
            <Space orientation="horizontal" size={8}>
              <RobotOutlined style={{ color: tokens.colorPrimary }} />
              <Typography.Text strong ellipsis style={{ maxWidth: 280 }}>
                {activeSession?.title || 'Agent 对话'}
              </Typography.Text>
            </Space>
          }
          extra={
            <Flex align="center" gap={8} wrap>
              <Tooltip title="添加自己的 OpenAI 兼容模型 API">
                <Button
                  size="small"
                  icon={<ApiOutlined />}
                  aria-label="添加我的模型 API"
                  onClick={() => setMyApiOpen(true)}
                >
                  我的 API{myApiCount ? ` (${myApiCount})` : ''}
                </Button>
              </Tooltip>
              <Button size="small" icon={<SettingOutlined/>} aria-label="个性化科研助手" onClick={()=>setPreferencesOpen(true)}>助手设置</Button>
              <Select
                size="small"
                disabled={generating||createMut.isPending}
                style={{ minWidth: narrow?120:168, maxWidth:narrow?180:280 }}
                value={activeSession?.model||selectedModel||undefined}
                options={modelOptions}
                onChange={chooseModel}
                title="切换模型会新建会话，保留原会话历史"
                placeholder="选择新会话模型"
                popupMatchSelectWidth={220}
                aria-label="选择模型"
              />
              <Tooltip title="助手后端（AgentScope）是否可达">
                <Tag color={status?.available ? 'green' : 'red'} variant="filled">
                  {status?.available ? '助手在线' : '助手不可用'}
                </Tag>
              </Tooltip>
              <Tooltip title="代码沙箱：无网络、限额运行，执行后容器立即销毁">
                <Tag color={status?.sandbox ? 'blue' : 'default'} variant="filled">
                  {status?.sandbox ? '沙箱就绪' : '沙箱离线'}
                </Tag>
              </Tooltip>
              <Typography.Text type="secondary" style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                {quotaText}
              </Typography.Text>
            </Flex>
          }
        >
          {status?.available === false ? (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 10, flexShrink: 0 }}
              title="Agent 服务不可用"
              description={
                <Flex vertical gap={8}>
                  <Typography.Text>{status.reason || '当前无法连接到助手服务，请稍后重试。'}</Typography.Text>
                  <Button
                    size="small"
                    onClick={() => {
                      void statusQuery.refetch();
                      void quotaQuery.refetch();
                      void modelsQuery.refetch();
                    }}
                  >
                    检查助手状态
                  </Button>
                </Flex>
              }
            />
          ) : null}

          {streamError ? (
            <Alert
              type="error"
              showIcon
              closable={{ onClose: () => setStreamError('') }}
              style={{ marginBottom: 10, flexShrink: 0 }}
              title="生成出错"
              description={streamError}
            />
          ) : null}
          {streamNotice ? (
            <Alert
              type="info"
              showIcon
              closable={{ onClose: () => setStreamNotice('') }}
              style={{ marginBottom: 10, flexShrink: 0 }}
              title={streamNotice}
            />
          ) : null}
          {sessionsQuery.isError ? (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: 10, flexShrink: 0 }}
              title="会话列表加载失败"
              description={sessionsQuery.error instanceof Error ? sessionsQuery.error.message : '请稍后重试'}
              action={
                <Button size="small" onClick={() => void sessionsQuery.refetch()}>
                  重试
                </Button>
              }
            />
          ) : null}

          {renderChatBody()}

          {pendingHitl && activeId ? (
            <div style={{ flexShrink: 0, marginTop: 8 }}>
              <HitlPanel activeId={activeId} pending={pendingHitl} onClear={() => setPendingHitl(null)} />
            </div>
          ) : null}

          <div className="d509-agent-composer">
            <Sender
              value={input}
              onChange={setInput}
              onSubmit={(text) => {
                if (text.trim()) void send(text);
              }}
              loading={generating}
              onCancel={() => void stop()}
              autoSize={{ minRows: 2, maxRows: 5 }}
              submitType="enter"
              placeholder="输入你的问题"
              footer={
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  Enter 发送 · Shift + Enter 换行
                </Typography.Text>
              }
            />
          </div>
        </Card>
      </Flex>

      <Drawer
        title="会话"
        open={narrow && mobileSessionsOpen}
        onClose={() => setMobileSessionsOpen(false)}
        size={320}
        styles={{ body: { height: '100%', display: 'flex', flexDirection: 'column' } }}
      >
        {conversations}
      </Drawer>
    </Flex>

      {preferencesOpen&&<AgentPreferencesDialog onClose={()=>setPreferencesOpen(false)}/>}
      <MyApiModal
        open={myApiOpen}
        onClose={() => setMyApiOpen(false)}
        onPick={generating||createMut.isPending?undefined:(modelId) => {
          chooseModel(modelId);
          void qc.invalidateQueries({ queryKey: ['agent-models'], exact: false });
        }}
      />
    </>
  );
}
