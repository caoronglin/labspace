import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Empty, Flex, Input, Modal, Spin, Tag, Typography, type InputRef } from 'antd';
import {
  AppstoreOutlined,
  ArrowRightOutlined,
  ConsoleSqlOutlined,
  DatabaseOutlined,
  BugOutlined,
  EyeOutlined,
  FileSearchOutlined,
  HomeOutlined,
  RobotOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  CompassOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api, type CorpusItem } from '../services/api';
import { requestTour } from './onboardingState';
import { openGlobalAgentCopilot } from '../utils/agentPageContext';
import { useAuth } from '../app/AuthContext';
import { useNavCommands } from '../app/useNavCommands';
import { nativeRouteOf } from '../utils/serviceRoute';
import { sameHostUrl } from '../utils/safeNavigate';

const TYPE_META: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  service: { label: '服务', icon: <AppstoreOutlined />, color: '#2B5CE6' },
  database: { label: '植物库', icon: <DatabaseOutlined />, color: '#12A594' },
  command: { label: '命令', icon: <ConsoleSqlOutlined />, color: '#7C3AED' },
  tool: { label: '工具', icon: <ToolOutlined />, color: '#D97706' },
  page: { label: '页面', icon: <HomeOutlined />, color: '#64748B' },
  snapotter: { label: '文件工坊', icon: <ThunderboltOutlined />, color: '#0891B2' },
};

const GROUP_ORDER = ['page', 'service', 'tool', 'snapotter', 'database', 'command'];

interface NavCommandLike {
  id: string; label: string; hint?: string; icon: React.ReactNode; run: () => void;
}

/** 命令面板里的一条候选：要么是页面命令，要么是语料命中 */
type Entry =
  | { kind: 'nav'; id: string; label: string; hint?: string; icon: React.ReactNode; run: () => void }
  | { kind: 'corpus'; id: string; item: CorpusItem; run: () => void };

/**
 * 命令面板（⌘K / Ctrl+K）
 *
 * 三个来源合并成一个列表：
 * 1. 页面命令（来自导航注册表，最近访问过的会被提前）；
 * 2. 统一语料 /api/corpus（服务、工具、植物库、Linux 命令、内嵌页）；
 * 3. 都为空时给一条「去统一搜索页」的兜底，而不是让人对着空列表发呆。
 */
export default function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { isAdmin, isTeacher,labOperationsEnabled } = useAuth();
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<InputRef>(null);

  const { commands: navCommands } = useNavCommands({ query: q, isAdmin, isTeacher });

  // 全局面板动作：不依赖路由，登录页/起始页也可直达
  // 引导对**所有用户**可见（普通用户更需要知道从哪开始），
  // 诊断/预览是管理员工具，仍按 isAdmin 过滤。
  const panelCommands = useMemo<NavCommandLike[]>(() => {
    const trimmed = q.trim();
    const askAiDynamic = trimmed
      ? [
          {
            id: 'panel:ask-ai-query',
            label: `直接问 AI 助手：「${trimmed.slice(0, 40)}」`,
            hint: '在当前页面打开全站 AI 助手并预填该问题（⌘J）',
            icon: <RobotOutlined />,
            run: () => openGlobalAgentCopilot({ prompt: trimmed }),
            adminOnly: false,
          },
        ]
      : [];
    const all = [
      ...askAiDynamic,
      {
        id: 'panel:agent-copilot',
        label: '打开全站 AI 助手',
        hint: '结合当前页面与选中文本即时提问（⌘J / Ctrl+J）',
        icon: <RobotOutlined />,
        run: () => openGlobalAgentCopilot(),
        adminOnly: false,
      },
      {
        id: 'panel:tour', label: '重新查看新手引导', hint: '一步步认识工作台的几个入口',
        icon: <CompassOutlined />,
        run: () => requestTour(),
        adminOnly: false,
      },
      {
        id: 'panel:debug', label: '打开全局 Debug', hint: '运行时诊断 / 服务健康（⌘⇧D）',
        icon: <BugOutlined />,
        run: () => window.dispatchEvent(new CustomEvent('d509:debug')),
        adminOnly: true,
      },
      {
        id: 'panel:preview', label: '预览本地文件', hint: '有界派生预览，不上传原始字节',
        icon: <EyeOutlined />,
        run: () => window.dispatchEvent(new CustomEvent('d509:preview')),
        adminOnly: true,
      },
    ];
    const needle = q.trim().toLowerCase();
    return all
      .filter((c) => (c.adminOnly ? isAdmin : true))
      .filter((c) => !needle || `${c.label}${c.hint}`.toLowerCase().includes(needle));
  }, [isAdmin, q]);

  useEffect(() => {
    if (!open || !q.trim()) {
      setDebouncedQ('');
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [open, q]);

  const { data, isFetching } = useQuery({
    queryKey: ['corpus', debouncedQ,labOperationsEnabled],
    queryFn: ({ signal }) => api.corpus(debouncedQ, 40, signal),
    enabled: open,
    staleTime: 30_000,
    retry: false,
  });

  const goCorpus = (it: CorpusItem) => {
    onClose();
    if (it.type === 'service') {
      navigate(nativeRouteOf({ url: it.url }) ?? `/services/${it.id}`);
    } else if (it.path.startsWith('/')) {
      navigate(it.path);
    } else if (it.url) {
      // 目录里的外部链接不能变成开放重定向：只放行当前主机（含其它端口的服务）。
      const safe = sameHostUrl(it.url);
      if (safe) window.open(safe, '_blank', 'noreferrer');
    }
  };

  const entries = useMemo<Entry[]>(() => {
    const nav: Entry[] = [...panelCommands, ...navCommands].map((c) => ({
      kind: 'nav',
      id: c.id,
      label: c.label,
      hint: c.hint,
      icon: c.icon,
      run: c.run,
    }));

    const navPaths = new Set(navCommands.map((c) => c.id.replace('nav:', '')));
    const seen = new Set<string>();
    const corpus: Entry[] = [];
    for (const it of data?.items ?? []) {
      if(!labOperationsEnabled&&(it.path?.split('?')[0]==='/lab-management'||it.title==='实验室运营'))continue;
      // 页面类语料已经由注册表覆盖，去重避免同一个去处出现两次；标题相同的也去重
      if (it.type === 'page' && navPaths.has(it.path)) continue;
      const rid = `${it.type}:${it.id}`;
      if (seen.has(rid) || seen.has(it.title)) continue;
      seen.add(rid);
      seen.add(it.title);
      corpus.push({ kind: 'corpus', id: rid, item: it, run: () => goCorpus(it) });
    }
    return [...nav, ...corpus];
  }, [panelCommands, navCommands, data, onClose, navigate,labOperationsEnabled]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [q]);

  // 列表变化后（异步语料回来）把选中项夹回合法范围，避免越界访问 undefined
  useEffect(() => {
    setActive((i) => (entries.length === 0 ? 0 : Math.min(i, entries.length - 1)));
  }, [entries.length]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, entries.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = entries[active];
      if (hit) {
        // 任何动作执行后都收起面板；否则键盘打开的 Debug 面板会被 cmdk 盖住
        onClose();
        hit.run();
      } else if (q.trim()) {
        onClose();
        navigate(`/search?q=${encodeURIComponent(q.trim())}`);
      }
    } else if (e.key === 'Escape') {
      // AntD Modal 的 Esc 在部分嵌套场景下不会传到 rc-dialog，这里显式关闭；
      // 关闭后由 rc-dialog 的 afterClose 把焦点还给打开前的触发元素。
      e.preventDefault();
      onClose();
    }
  };

  const navEntries = entries.filter((e): e is Extract<Entry, { kind: 'nav' }> => e.kind === 'nav');
  const corpusEntries = entries.filter((e): e is Extract<Entry, { kind: 'corpus' }> => e.kind === 'corpus');

  const groups = useMemo(() => {
    const map = new Map<string, Extract<Entry, { kind: 'corpus' }>[]>();
    for (const e of corpusEntries) {
      const arr = map.get(e.item.type) ?? [];
      arr.push(e);
      map.set(e.item.type, arr);
    }
    return GROUP_ORDER.filter((t) => map.has(t)).map((t) => ({ type: t, list: map.get(t)! }));
  }, [corpusEntries]);

  const rowStyle = (on: boolean): CSSProperties => ({
    padding: '8px 10px',
    borderRadius: 8,
    cursor: 'pointer',
    background: on ? 'rgba(43, 92, 230, 0.08)' : 'transparent',
  });

  return (
    <Modal
      open={open}
      onCancel={onClose}
      closable={false}
      footer={null}
      width={640}
      zIndex={1100}
      destroyOnHidden
      styles={{ body: { padding: 0, overflow: 'hidden' } }}
      title={null}
    >
      <div
        className="d509-cmdk-input"
        style={{ padding: '14px 16px 10px', borderBottom: '1px solid var(--ant-color-border-secondary, #eef0f4)' }}
      >
        <Flex gap={10} align="center">
          <SearchOutlined style={{ color: '#97A3B4', fontSize: 16 }} />
          <Input
            ref={inputRef}
            variant="borderless"
            placeholder="跳转页面、打开服务、查命令…（回车直接去搜索也行）"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKeyDown}
            style={{ fontSize: 16, padding: 0 }}
          />
          {isFetching && <Spin size="small" />}
        </Flex>
      </div>

      <div style={{ maxHeight: 420, overflowY: 'auto', padding: '4px 8px 10px' }}>
        {/* -------------------------------------------------- 页面命令 */}
        {navEntries.length > 0 && (
          <div>
            <div className="d509-cmdk-group-title">页面</div>
            {navEntries.map((e) => {
              const idx = entries.indexOf(e);
              const on = idx === active;
              return (
                <Flex
                  key={e.id}
                  gap={10}
                  align="center"
                  onMouseEnter={() => setActive(idx)}
                  onClick={() => {
                    onClose();
                    e.run();
                  }}
                  style={rowStyle(on)}
                >
                  <span style={{ color: '#2B5CE6', display: 'inline-flex', width: 18 }}>{e.icon}</span>
                  <Typography.Text strong style={{ fontSize: 13.5, flexShrink: 0 }}>
                    {e.label}
                  </Typography.Text>
                  {e.hint && (
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, minWidth: 0, flex: 1 }}>
                      {e.hint}
                    </Typography.Text>
                  )}
                  {on && <ArrowRightOutlined style={{ color: '#2B5CE6', fontSize: 12 }} />}
                </Flex>
              );
            })}
          </div>
        )}

        {/* -------------------------------------------------- 语料命中 */}
        {groups.map((g) => {
          const meta = TYPE_META[g.type] ?? { label: g.type, icon: <FileSearchOutlined />, color: '#64748B' };
          return (
            <div key={g.type}>
              <div className="d509-cmdk-group-title">{meta.label}</div>
              {g.list.map((e) => {
                const idx = entries.indexOf(e);
                const on = idx === active;
                return (
                  <Flex
                    key={e.id}
                    gap={10}
                    align="center"
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => {
                      onClose();
                      e.run();
                    }}
                    style={rowStyle(on)}
                  >
                    <span style={{ color: meta.color, display: 'inline-flex', width: 18 }}>{meta.icon}</span>
                    <Typography.Text strong style={{ fontSize: 13.5, minWidth: 0, flexShrink: 0 }}>
                      {e.item.title}
                    </Typography.Text>
                    {e.item.subtitle && (
                      <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, minWidth: 0, flex: 1 }}>
                        {e.item.subtitle}
                      </Typography.Text>
                    )}
                    {on && <ArrowRightOutlined style={{ color: meta.color, fontSize: 12 }} />}
                  </Flex>
                );
              })}
            </div>
          );
        })}

        {/* -------------------------------------------------- 空态 / 兜底 */}
        {entries.length === 0 && (
          <div style={{ padding: '28px 16px' }}>
            {q.trim() ? (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  <Flex vertical gap={8} align="center">
                    <span>面板里没有匹配「{q.trim()}」的内容</span>
                    <Typography.Link
                      onClick={() => {
                        onClose();
                        navigate(`/search?q=${encodeURIComponent(q.trim())}`);
                      }}
                      style={{ fontSize: 13 }}
                    >
                      去统一搜索页查一遍 <ArrowRightOutlined style={{ fontSize: 10 }} />
                    </Typography.Link>
                  </Flex>
                }
              />
            ) : (
              <Flex gap={6} wrap justify="center" style={{ padding: '10px 0' }}>
                {(data?.items ?? []).slice(0, 12).map((it) => (
                  <Tag
                    key={`${it.type}-${it.id}`}
                    variant="filled"
                    style={{ cursor: 'pointer', padding: '4px 10px', borderRadius: 8 }}
                    onClick={() => goCorpus(it)}
                  >
                    {it.title}
                  </Tag>
                ))}
              </Flex>
            )}
          </div>
        )}
      </div>

      <Flex
        gap={14}
        align="center"
        justify="flex-end"
        style={{ padding: '8px 14px', borderTop: '1px solid var(--ant-color-border-secondary, #eef0f4)', fontSize: 12 }}
      >
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          <span className="d509-kbd">↑</span> <span className="d509-kbd">↓</span> 选择
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          <span className="d509-kbd">Enter</span> 打开
        </Typography.Text>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          <span className="d509-kbd">Esc</span> 关闭
        </Typography.Text>
      </Flex>
    </Modal>
  );
}
