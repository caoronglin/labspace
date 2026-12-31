import { lazy, Suspense, useEffect, useState } from 'react';
import { Drawer, Flex, Grid, Space, Spin, Tag } from 'antd';
import { RobotOutlined } from '@ant-design/icons';
import { tokens } from '../theme/tokens';
import { COPILOT_EVENT, type CopilotOpenDetail } from '../utils/agentPageContext';

// Keep event subscriptions available immediately; chat, markdown and AgentScope
// UI modules load only when the assistant is actually opened.
const GlobalAgentCopilotBody = lazy(() => import('./GlobalAgentCopilotBody'));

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
          <span>全站 AI 助手</span>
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
        <Suspense fallback={<Flex justify="center" align="center" gap={10} role="status" style={{padding:24}}><Spin /> 正在加载助手…</Flex>}>
          <GlobalAgentCopilotBody
            initialPrompt={initialPrompt}
            initialSelectedText={initialSelectedText}
            triggerNonce={triggerNonce}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      ) : null}
    </Drawer>
  );
}
