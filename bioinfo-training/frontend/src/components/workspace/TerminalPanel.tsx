import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import {
  Alert,
  App,
  Button,
  Descriptions,
  Popconfirm,
  Popover,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  ClearOutlined,
  CopyOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  MinusOutlined,
  PlusOutlined,
  StopOutlined,
  DisconnectOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, terminalSocketUrl } from '../../services/api'
import { resourceProfileText } from '../../app/labels';
import type { TerminalSession } from '../../services/api';

type ConnState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'ended';

/** 会话三态：空闲 / 运行中 / 已停止 */
type SessionState = 'idle' | 'running' | 'stopped';

const CONN_TEXT: Record<ConnState, string> = {
  idle: '待连接',
  connecting: '连接中',
  connected: '已连接',
  reconnecting: '连接已断开',
  disconnected: '已断开',
  ended: '会话已结束',
};

const CONN_COLOR: Record<ConnState, string> = {
  idle: 'default',
  connecting: 'processing',
  connected: 'success',
  reconnecting: 'warning',
  disconnected: 'error',
  ended: 'default',
};

const SESSION_TEXT: Record<SessionState, string> = {
  idle: '空闲',
  running: '运行中',
  stopped: '已停止',
};

const SESSION_COLOR: Record<SessionState, string> = {
  idle: 'default',
  running: 'success',
  stopped: 'error',
};

const TERM_THEME = {
  background: '#10141a',
  foreground: '#d8dee9',
  cursor: '#d8dee9',
  cursorAccent: '#10141a',
  selectionBackground: 'rgba(116, 148, 190, 0.35)',
  black: '#10141a',
  red: '#bf616a',
  green: '#a3be8c',
  yellow: '#ebcb8b',
  blue: '#81a1c1',
  magenta: '#b48ead',
  cyan: '#88c0d0',
  white: '#e5e9f0',
};

const MONO_FONT = "'SFMono-Regular', 'Consolas', 'Liberation Mono', 'Menlo', 'DejaVu Sans Mono', monospace";

const MIN_FONT_SIZE = 9;
const MAX_FONT_SIZE = 22;
const PING_INTERVAL_MS = 25_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 10_000;
const HISTORY_LIMIT = 20;

export interface TerminalPanelProps {
  /** 会话变化时回调（会话创建/复用/结束后） */
  onSessionChange?: (session: TerminalSession | null) => void;
  /** 会话被手动停止后回调 */
  onStopped?: () => void;
}

interface WsPayload {
  type: string;
  data?: string;
  cols?: number;
  rows?: number;
}

export default function TerminalPanel({ onSessionChange, onStopped }: TerminalPanelProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();

  const [session, setSession] = useState<TerminalSession | null>(null);
  const [connState, setConnState] = useState<ConnState>('idle');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [booting, setBooting] = useState(true);
  const [fontSize, setFontSize] = useState(13);
  const [fullscreen, setFullscreen] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const lastSizeRef = useRef<{ cols: number; rows: number } | null>(null);
  const bootRef = useRef(false);
  const restartRef = useRef(0);
  /** 输入历史：最近 20 条，↑/↓ 循环浏览 */
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);
  /** 当前输入行内容（用于历史回显时擦除已输入字符） */
  const inputLineRef = useRef('');

  const capacityQuery = useQuery({
    queryKey: ['terminal', 'capacity'],
    queryFn: api.terminalCapacity,
    refetchInterval: 30_000,
  });

  const currentQuery = useQuery({
    queryKey: ['terminal', 'current'],
    queryFn: api.currentTerminalSession,
    retry: 1,
  });

  const startMutation = useMutation({
    mutationFn: (size: { cols: number; rows: number }) => api.startTerminalSession(size),
    onSuccess: (result) => {
      sessionIdRef.current = result.session.id;
      setSession(result.session);
      queryClient.setQueryData(['terminal', 'current'], { session: result.session });
      if (result.reused) {
        message.info('已复用当前活动终端会话');
      }
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : '终端会话启动失败');
    },
  });

  const stopMutation = useMutation({
    mutationFn: (id: string) => api.stopTerminalSession(id),
    onSuccess: () => {
      message.success('终端会话已停止');
      onStopped?.();
      sessionIdRef.current = null;
      lastSizeRef.current = null;
      setSession(null);
      setConnState('idle');
      setReconnectAttempt(0);
      void queryClient.invalidateQueries({ queryKey: ['terminal', 'current'] });
    },
    onError: (error: unknown) => {
      message.error(error instanceof Error ? error.message : '停止会话失败');
    },
  });

  /** 会话在服务端消失（空闲回收 / 被停止）后重新申请一个会话 */
  const restartSession = useCallback(async () => {
    sessionIdRef.current = null;
    lastSizeRef.current = null;
    setSession(null);
    setConnState('connecting');
    setReconnectAttempt(0);
    try {
      const started = await api.startTerminalSession({
        cols: termRef.current?.cols ?? 120,
        rows: termRef.current?.rows ?? 30,
      });
      const next = started.session;
      sessionIdRef.current = next.id;
      setSession(next);
      queryClient.setQueryData(['terminal', 'current'], { session: next });
      restartRef.current = 0;
    } catch (error) {
      setConnState('disconnected');
      message.error(error instanceof Error ? error.message : '终端会话重启失败');
    }
  }, [message, queryClient]);

  const send = useCallback((payload: WsPayload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const syncSize = useCallback(() => {
    const term = termRef.current;
    if (!term) return;
    const cols = term.cols;
    const rows = term.rows;
    const last = lastSizeRef.current;
    if (last && last.cols === cols && last.rows === rows) return;
    lastSizeRef.current = { cols, rows };
    send({ type: 'resize', cols, rows });
    const sid = sessionIdRef.current;
    if (sid) {
      void api.resizeTerminalSession(sid, cols, rows).catch(() => {
        /* 后端尺寸同步失败不影响本地显示 */
      });
    }
  }, [send]);

  // --- 输入历史：↑ / ↓ 循环最近 20 条 -------------------------------------
  const recallHistory = useCallback(
    (direction: 'up' | 'down') => {
      const history = historyRef.current;
      if (!history.length) return;
      const current = inputLineRef.current;
      let index = historyIndexRef.current;
      if (direction === 'up') {
        index = Math.min(index + 1, history.length - 1);
      } else {
        index = Math.max(index - 1, -1);
      }
      historyIndexRef.current = index;
      const text = index < 0 ? '' : history[index];
      // 先擦掉当前行已输入的字符，再写入回显文本
      if (current.length) {
        send({ type: 'input', data: '\x7f'.repeat(current.length) });
      }
      if (text) {
        send({ type: 'input', data: text });
      }
      inputLineRef.current = text;
    },
    [send],
  );

  // --- 终端实例 ------------------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      fontFamily: MONO_FONT,
      fontSize: 13,
      cursorBlink: true,
      scrollback: 5000,
      convertEol: false,
      theme: TERM_THEME,
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    termRef.current = term;

    const inputDisposable = term.onData((data: string) => {
      // 方向键：本地历史
      if (data === '\x1b[A') {
        recallHistory('up');
        return;
      }
      if (data === '\x1b[B') {
        recallHistory('down');
        return;
      }
      // 回车：记录历史
      if (data === '\r' || data === '\n') {
        const line = inputLineRef.current.trim();
        if (line) {
          historyRef.current = [line, ...historyRef.current.filter((item) => item !== line)].slice(
            0,
            HISTORY_LIMIT,
          );
        }
        inputLineRef.current = '';
        historyIndexRef.current = -1;
        send({ type: 'input', data });
        return;
      }
      // 退格 / Ctrl+C：清空当前行
      if (data === '\x7f' || data === '\b') {
        inputLineRef.current = inputLineRef.current.slice(0, -1);
        historyIndexRef.current = -1;
        send({ type: 'input', data });
        return;
      }
      if (data === '\x03') {
        inputLineRef.current = '';
        historyIndexRef.current = -1;
        send({ type: 'input', data });
        return;
      }
      if (data.length === 1 && data >= ' ') {
        inputLineRef.current += data;
        historyIndexRef.current = -1;
      }
      send({ type: 'input', data });
    });

    const fit = () => {
      try {
        fitAddon.fit();
      } catch {
        /* 容器尺寸为 0 时忽略 */
      }
    };

    const observer = new ResizeObserver(() => {
      fit();
      syncSize();
    });
    observer.observe(container);

    const raf = requestAnimationFrame(() => {
      fit();
      syncSize();
    });

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      inputDisposable.dispose();
      term.dispose();
      termRef.current = null;
    };
  }, [send, syncSize, recallHistory]);

  // --- 字号 ----------------------------------------------------------------
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.fontSize = fontSize;
  }, [fontSize]);

  // --- WebSocket ------------------------------------------------------------
  useEffect(() => {
    const sessionId = session?.id;
    if (!sessionId) return;

    let disposed = false;
    let ended = false;
    let attempt = 0;
    let reconnectTimer: number | undefined;
    let pingTimer: number | undefined;

    const cleanupTimers = () => {
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
      if (pingTimer !== undefined) {
        window.clearInterval(pingTimer);
        pingTimer = undefined;
      }
    };

    const connect = () => {
      if (disposed || ended) return;
      setConnState(attempt === 0 ? 'connecting' : 'reconnecting');
      setReconnectAttempt(attempt);
      const socket = new WebSocket(terminalSocketUrl(sessionId));
      wsRef.current = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        const isReconnect = attempt > 0;
        attempt = 0;
        setConnState('connected');
        setReconnectAttempt(0);
        if (isReconnect) {
          termRef.current?.write('\r\n[会话已重新连接]\r\n');
        }
        const term = termRef.current;
        if (term) {
          send({ type: 'resize', cols: term.cols, rows: term.rows });
        }
        pingTimer = window.setInterval(() => {
          send({ type: 'ping' });
        }, PING_INTERVAL_MS);
      };

      socket.onmessage = (event: MessageEvent<string>) => {
        let msg: WsPayload & { type: string };
        try {
          msg = JSON.parse(event.data) as WsPayload & { type: string };
        } catch {
          return;
        }
        if (msg.type === 'output') {
          termRef.current?.write(String(msg.data ?? ''));
        } else if (msg.type === 'exit') {
          ended = true;
          cleanupTimers();
          setConnState('ended');
          termRef.current?.write('\r\n[会话已结束]\r\n');
          socket.close();
        }
        // pong：心跳响应，忽略
      };

      socket.onclose = (event: CloseEvent) => {
        if (pingTimer !== undefined) {
          window.clearInterval(pingTimer);
          pingTimer = undefined;
        }
        if (disposed || ended) return;
        setConnState('disconnected');
        // 4404/4409：会话已被服务端回收，需要重新申请会话
        if ((event.code === 4404 || event.code === 4409) && restartRef.current < 3) {
          restartRef.current += 1;
          reconnectTimer = window.setTimeout(() => {
            void restartSession();
          }, 500);
          return;
        }
        attempt += 1;
        setReconnectAttempt(attempt);
        const delay = Math.min(RECONNECT_BASE_MS * 2 ** (attempt - 1), RECONNECT_MAX_MS);
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    connect();

    return () => {
      disposed = true;
      cleanupTimers();
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
    };
  }, [session?.id, send, restartSession]);

  // --- 会话引导 ------------------------------------------------------------
  useEffect(() => {
    if (!currentQuery.data) return;
    setBooting(false);
    const existing = currentQuery.data.session;
    if (existing) {
      bootRef.current = true;
      sessionIdRef.current = existing.id;
      setSession(existing);
      return;
    }
    if (bootRef.current) return;
    bootRef.current = true;
    const term = termRef.current;
    startMutation.mutate({
      cols: term?.cols ?? 120,
      rows: term?.rows ?? 30,
    });
  }, [currentQuery.data, startMutation]);

  useEffect(() => {
    onSessionChange?.(session);
  }, [session, onSessionChange]);

  // --- 复制 ----------------------------------------------------------------
  const handleCopySelection = useCallback(async () => {
    const term = termRef.current;
    const text = term?.getSelection() ?? '';
    if (!text.trim()) {
      message.info('请先在终端中选中内容');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制终端选中内容');
    } catch {
      message.error('复制失败，请检查浏览器剪贴板权限');
    }
  }, [message]);

  /** 复制当前屏幕可见区域 */
  const handleCopyScreen = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    const buffer = term.buffer.active;
    const top = buffer.baseY + buffer.viewportY;
    const lines: string[] = [];
    for (let i = 0; i < term.rows; i += 1) {
      const line = buffer.getLine(top + i);
      lines.push(line ? line.translateToString(true) : '');
    }
    const text = lines.join('\n').replace(/\s+$/, '');
    if (!text.trim()) {
      message.info('当前屏幕没有可复制的内容');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制当前屏幕内容');
    } catch {
      message.error('复制失败，请检查浏览器剪贴板权限');
    }
  }, [message]);

  /** 发送 Ctrl+C 中断当前前台程序 */
  const handleInterrupt = useCallback(() => {
    send({ type: 'input', data: '\x03' });
    inputLineRef.current = '';
    historyIndexRef.current = -1;
    message.info('已发送中断信号（Ctrl+C）');
  }, [message, send]);

  const sessionState: SessionState = useMemo(() => {
    if (!session) return connState === 'ended' || connState === 'disconnected' ? 'stopped' : 'idle';
    return session.status === 'stopped' ? 'stopped' : 'running';
  }, [session, connState]);

  const sessionInfo = useMemo(() => {
    if (!session) return null;
    return (
      <Descriptions size="small" column={1} bordered>
        <Descriptions.Item label="会话 ID">
          <span className="bio-mono">{session.id}</span>
        </Descriptions.Item>
        <Descriptions.Item label="PID">{session.pid ?? '-'}</Descriptions.Item>
        <Descriptions.Item label="Shell">{session.shell ?? '-'}</Descriptions.Item>
        <Descriptions.Item label="工作目录">
          <span className="bio-mono">{session.cwd ?? '-'}</span>
        </Descriptions.Item>
        <Descriptions.Item label="资源档">{resourceProfileText(session.resourceProfile)}</Descriptions.Item>
        <Descriptions.Item label="cgroup">
          <span className="bio-mono">{session.cgroupPath ?? '-'}</span>
        </Descriptions.Item>
        <Descriptions.Item label="系统单元">{session.unitName ?? '-'}</Descriptions.Item>
        <Descriptions.Item label="环境版本">{session.environmentVersion ?? '-'}</Descriptions.Item>
        <Descriptions.Item label="开始时间">{session.startedAt ?? '-'}</Descriptions.Item>
      </Descriptions>
    );
  }, [session]);

  const capacity = capacityQuery.data;
  const reconnecting = connState === 'reconnecting' || (connState === 'disconnected' && reconnectAttempt > 0);

  return (
    <div
      className="bio-terminal"
      style={
        fullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 1200,
              borderRadius: 0,
              display: 'flex',
              flexDirection: 'column',
            }
          : { display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }
      }
    >
      {reconnecting ? (
        <Alert
          type="warning"
          showIcon
          banner
          style={{ marginBottom: 8 }}
          title={`正在重连（第 ${Math.max(reconnectAttempt, 1)} 次）`}
          description="网络恢复后会自动续接当前终端会话，若持续失败请检查网络后重新进入工作区。"
        />
      ) : null}

      <div
        className="bio-term-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          paddingBottom: 8,
          borderBottom: '1px solid #232b36',
          marginBottom: 8,
        }}
      >
        <Space size={4} wrap>
          <Tooltip title="清屏">
            <Button size="small" type="text" aria-label="清屏" icon={<ClearOutlined />} onClick={() => termRef.current?.clear()} />
          </Tooltip>
          <Tooltip title="复制选中的文本">
            <Button
              size="small"
              type="text"
              icon={<CopyOutlined />}
              aria-label="复制选中的文本"
              onClick={() => void handleCopySelection()}
            />
          </Tooltip>
          <Tooltip title="复制当前屏幕">
            <Button size="small" type="text" aria-label="复制当前屏幕" icon={<CopyOutlined />} onClick={() => void handleCopyScreen()} />
          </Tooltip>
          <Tooltip title="发送 Ctrl+C 中断当前程序">
            <Button
              size="small"
              type="text"
              icon={<DisconnectOutlined />}
              onClick={handleInterrupt}
              disabled={!session}
            >
              中断
            </Button>
          </Tooltip>
          <Tooltip title="缩小字号">
            <Button
              size="small"
              type="text"
              icon={<MinusOutlined />}
              aria-label="缩小字号"
              disabled={fontSize <= MIN_FONT_SIZE}
              onClick={() => setFontSize((v) => Math.max(MIN_FONT_SIZE, v - 1))}
            />
          </Tooltip>
          <Tooltip title="放大字号">
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
              aria-label="放大字号"
              disabled={fontSize >= MAX_FONT_SIZE}
              onClick={() => setFontSize((v) => Math.min(MAX_FONT_SIZE, v + 1))}
            />
          </Tooltip>
          <Tooltip title={fullscreen ? '退出全屏' : '全屏'}>
            <Button
              size="small"
              type="text"
              icon={fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              aria-label={fullscreen ? '退出全屏' : '全屏'}
              onClick={() => setFullscreen((v) => !v)}
            />
          </Tooltip>
          {connState === 'ended' || connState === 'disconnected' || !session ? (
            <Button size="small" type="text" onClick={() => void restartSession()}>
              {session ? '重新开始会话' : '开始会话'}
            </Button>
          ) : null}
          {sessionInfo ? (
            <Popover content={sessionInfo} title="会话信息" trigger="click">
              <Button size="small" type="text">
                会话信息
              </Button>
            </Popover>
          ) : null}
          <Popconfirm
            title="确认停止终端会话？"
            description="会话内的进程会被终止，已运行的命令将中断。"
            okText="停止会话"
            cancelText="取消"
            okButtonProps={{ danger: true }}
            onConfirm={() => {
              const id = session?.id;
              if (id) stopMutation.mutate(id);
            }}
          >
            <Button
              size="small"
              type="text"
              danger
              icon={<StopOutlined />}
              disabled={!session}
              loading={stopMutation.isPending}
            >
              停止会话
            </Button>
          </Popconfirm>
        </Space>
      </div>

      <div style={{ position: 'relative', flex: '1 1 auto', minHeight: 0 }}>
        <div ref={containerRef} style={{ height: '100%', overflow: 'hidden', padding: '2px 0' }} />
        {booting ? (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(16, 20, 26, 0.75)',
            }}
          >
            <Spin description="正在准备真实终端会话…" size="large">
              <div style={{ padding: 32 }} />
            </Spin>
          </div>
        ) : null}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          paddingTop: 8,
          borderTop: '1px solid #232b36',
          marginTop: 8,
          fontSize: 12,
          color: '#8b98a9',
        }}
      >
        <Tag color={SESSION_COLOR[sessionState]}>{SESSION_TEXT[sessionState]}</Tag>
        <Tag color={CONN_COLOR[connState]}>{CONN_TEXT[connState]}</Tag>
        <span>
          空闲超时：{capacity ? `${capacity.idleTimeoutMinutes} 分钟` : '加载中…'}
        </span>
        <span>
          活跃会话：{capacity ? `${capacity.activeSessions} / ${capacity.maxSessions}` : '加载中…'}
        </span>
        <span>单人上限：{capacity ? `${capacity.maxSessionsPerUser} 个会话` : '加载中…'}</span>
        {session ? (
          <Typography.Text style={{ color: '#8b98a9', fontSize: 12 }}>
            资源档 {resourceProfileText(session.resourceProfile)}
          </Typography.Text>
        ) : null}
      </div>
    </div>
  );
}
