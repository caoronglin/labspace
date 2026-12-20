import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Drawer,
  Flex,
  Grid,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  CloseOutlined,
  ExpandOutlined,
  PlusOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import { Sender } from '@ant-design/x';
import { tokens } from '../theme/tokens';
import { useAgentChat } from '../pages/agent/useAgentChat';
import AgentMessages from '../pages/agent/AgentMessages';
import HitlPanel from '../pages/agent/HitlPanel';
import { handoffToAgent } from '../utils/agentHandoff';
import {
  COPILOT_EVENT,
  resolvePageAgentProfile,
  type CopilotOpenDetail,
} from '../utils/agentPageContext';

/**
 * 全站常驻 AI 副驾抽屉核心面板（仅在抽屉打开时挂载，避免后台轮询开销）。
 */
function GlobalAgentCopilotBody({
  initialPrompt,
  initialSelectedText,
  triggerNonce,
  onClose,
}: {
  initialPrompt: string;
  initialSelectedText: string;
  triggerNonce: number;
  onClose: () => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const chat = useAgentChat();
  const profile = useMemo(() => resolvePageAgentProfile(location.pathname), [location.pathname]);

  const [attachContext, setAttachContext] = useState(true);
  const [selectedText, setSelectedText] = useState(initialSelectedText);

  useEffect(() => {
    setSelectedText(initialSelectedText);
  }, [initialSelectedText, triggerNonce]);

  useEffect(() => {
    if (initialPrompt) {
      chat.setInput(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPrompt, triggerNonce]);

  const buildContextualPrompt = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return '';
    if (!attachContext) return trimmed;
    const ctxLines = [`[当前页面] ${profile.pageTitle} (${location.pathname}${location.search})`];
    if (selectedText.trim()) {
      ctxLines.push(`[页面选中文本]\n${selectedText.trim().slice(0, 1500)}`);
    }
    return `${trimmed}\n\n---\n${ctxLines.join('\n')}`;
  };

  const handleSubmit = (text: string) => {
    const raw = text.trim();
    const finalPrompt = buildContextualPrompt(raw);
    if (!finalPrompt) return;
    if (selectedText) {
      setSelectedText('');
    }
    void chat.send(finalPrompt, raw);
  };

  const openFullAgentPage = () => {
    const draft = chat.input.trim();
    onClose();
    if (draft) {
      navigate(
        handoffToAgent({
          source: location.pathname,
          title: profile.pageTitle,
          prompt: draft,
          context: attachContext
            ? {
                path: location.pathname,
                search: location.search,
                selectedText: selectedText.trim() || undefined,
              }
            : undefined,
        }),
      );
    } else {
      navigate('/agent');
    }
  };

  const magpieActive = Boolean(
    chat.status?.magpie?.enabled && chat.status?.magpie?.privacy_masking_enabled,
  );

  const sessionOptions = useMemo(
    () =>
      chat.sessions.slice(0, 15).map((s) => ({
        value: s.id,
        label: s.title || '未命名会话',
      })),
    [chat.sessions],
  );

  return (
    <Flex vertical gap={12} style={{ height: '100%' }}>
      {/* 顶部页面上下文与隐私状态条 */}
      <Flex
        vertical
        gap={8}
        style={{
          padding: '10px 12px',
          borderRadius: 12,
          border: `1px solid ${tokens.colorBorder}`,
          background: tokens.colorBgLayout,
        }}
      >
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Space size={6} wrap>
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              {profile.domain}
            </Tag>
            <Typography.Text strong style={{ fontSize: 13 }}>
              {profile.pageTitle}
            </Typography.Text>
            {magpieActive ? (
              <Tooltip title="已启用 Magpie 隐私过滤模式：出站前自动脱敏密钥与个人敏感信息">
                <Tag
                  icon={<SafetyCertificateOutlined />}
                  color="success"
                  style={{ marginInlineEnd: 0 }}
                >
                  隐私过滤
                </Tag>
              </Tooltip>
            ) : null}
          </Space>
          <Space size={6}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              附带当前页上下文
            </Typography.Text>
            <Switch size="small" checked={attachContext} onChange={setAttachContext} />
          </Space>
        </Flex>

        {selectedText ? (
          <Flex
            justify="space-between"
            align="center"
            gap={8}
            style={{
              padding: '6px 10px',
              borderRadius: 8,
              background: tokens.colorBgContainer,
              border: `1px dashed ${tokens.colorBorder}`,
            }}
          >
            <Typography.Text ellipsis style={{ fontSize: 12, maxWidth: '85%' }}>
              已捕获选中文本（{selectedText.length} 字）：{selectedText}
            </Typography.Text>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              aria-label="清除选中文本"
              onClick={() => setSelectedText('')}
            />
          </Flex>
        ) : null}

        {/* 场景化快捷提问 */}
        <Flex wrap gap={6}>
          {profile.quickPrompts.map((qp) => (
            <Button
              key={qp.label}
              size="small"
              style={{ fontSize: 12, borderRadius: 999 }}
              onClick={() => chat.setInput(qp.prompt)}
            >
              {qp.label}
            </Button>
          ))}
        </Flex>
      </Flex>

      {/* 工具、会话切换与模型栏 */}
      <Flex justify="space-between" align="center" wrap gap={8}>
        <Space size={6} wrap>
          {sessionOptions.length > 0 ? (
            <Select
              size="small"
              style={{ width: 150 }}
              placeholder="切换会话"
              value={chat.activeId || undefined}
              options={sessionOptions}
              onChange={(val) => chat.selectSession(val)}
              disabled={chat.generating}
            />
          ) : null}
          <Select
            size="small"
            style={{ width: 170 }}
            placeholder="选择模型"
            value={chat.selectedModel || undefined}
            options={chat.modelOptions}
            onChange={(val) => chat.setSelectedModel(val)}
            disabled={chat.generating}
          />
          <Button
            size="small"
            icon={<PlusOutlined />}
            loading={chat.createMut.isPending}
            disabled={chat.generating}
            onClick={() => chat.createMut.mutate(chat.selectedModel)}
          >
            新会话
          </Button>
        </Space>
        <Button size="small" type="link" icon={<ExpandOutlined />} onClick={openFullAgentPage}>
          完整页
        </Button>
      </Flex>

      {chat.streamError ? (
        <Alert
          type="error"
          showIcon
          title={chat.streamError}
          closable={{ onClose: () => chat.setStreamError('') }}
        />
      ) : null}

      {chat.streamNotice ? (
        <Alert
          type="info"
          showIcon
          title={chat.streamNotice}
          closable={{ onClose: () => chat.setStreamNotice('') }}
        />
      ) : null}

      {/* 消息滚动区 */}
      <div
        style={{
          flex: 1,
          minHeight: 200,
          overflowY: 'auto',
          padding: '8px 4px',
          borderTop: `1px solid ${tokens.colorBorder}`,
          borderBottom: `1px solid ${tokens.colorBorder}`,
        }}
      >
        {chat.displayMessages.length === 0 ? (
          <Flex
            vertical
            align="center"
            justify="center"
            gap={10}
            style={{ height: '100%', padding: '24px 12px', textAlign: 'center' }}
          >
            <RobotOutlined style={{ fontSize: 32, color: tokens.colorPrimary }} />
            <Typography.Text strong style={{ fontSize: 14 }}>
              D509 全站科研副驾已就绪
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12.5, maxWidth: 360 }}>
              无需离开「{profile.pageTitle}」即可直接提问、解读数据或检索实验室知识库；首次发送自动新建会话。
            </Typography.Text>
          </Flex>
        ) : (
          <AgentMessages
            messages={chat.displayMessages}
            onCopy={(text) => void chat.handleCopy(text)}
            onRegenerate={() => void chat.regenerate()}
            onSaveMemory={(content) => chat.saveMemoryMut.mutate(content)}
            onSaveKnowledge={(content) => chat.saveKnowledgeMut.mutate(content)}
          />
        )}
      </div>

      {chat.pendingHitl && chat.activeId ? (
        <HitlPanel
          activeId={chat.activeId}
          pending={chat.pendingHitl}
          onClear={() => chat.setPendingHitl(null)}
        />
      ) : null}

      {/* 输入区 */}
      <Sender
        value={chat.input}
        onChange={chat.setInput}
        loading={chat.generating}
        submitType="enter"
        autoSize={{ minRows: 2, maxRows: 5 }}
        placeholder={`向 AI 副驾提问关于「${profile.pageTitle}」的问题（Enter 发送）…`}
        onSubmit={handleSubmit}
        onCancel={() => void chat.stop()}
      />
    </Flex>
  );
}

export default function GlobalAgentDrawer() {
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.sm;
  const [open, setOpen] = useState(false);
  const [initialPrompt, setInitialPrompt] = useState('');
  const [initialSelectedText, setInitialSelectedText] = useState('');
  const [triggerNonce, setTriggerNonce] = useState(0);

  useEffect(() => {
    const onOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<CopilotOpenDetail>).detail ?? {};
      const sel =
        detail.selectedText ?? window.getSelection()?.toString().trim().slice(0, 1500) ?? '';
      setInitialSelectedText(sel);
      setInitialPrompt(typeof detail.prompt === 'string' ? detail.prompt : '');
      setTriggerNonce((n) => n + 1);
      setOpen(true);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((prev) => {
          if (!prev) {
            const sel = window.getSelection()?.toString().trim().slice(0, 1500) ?? '';
            setInitialSelectedText(sel);
            setInitialPrompt('');
            setTriggerNonce((n) => n + 1);
          }
          return !prev;
        });
      }
    };

    window.addEventListener(COPILOT_EVENT, onOpen as EventListener);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener(COPILOT_EVENT, onOpen as EventListener);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <Drawer
      title={
        <Space size={8}>
          <RobotOutlined style={{ color: tokens.colorPrimary }} />
          <span>全站 AI 科研副驾</span>
          {!isMobile ? <Tag style={{ margin: 0, fontSize: 11 }}>⌘J</Tag> : null}
        </Space>
      }
      placement="right"
      open={open}
      onClose={() => setOpen(false)}
      size={isMobile ? '100%' : 560}
      zIndex={1120}
      destroyOnHidden
      styles={{
        wrapper: { maxWidth: '100vw' },
        body: {
          padding: 14,
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
        },
      }}
    >
      {open ? (
        <GlobalAgentCopilotBody
          initialPrompt={initialPrompt}
          initialSelectedText={initialSelectedText}
          triggerNonce={triggerNonce}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </Drawer>
  );
}
