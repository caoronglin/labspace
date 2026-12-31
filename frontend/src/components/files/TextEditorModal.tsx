/**
 * 文本文件在线编辑。
 *
 * 打开时拉一次正文（带 etag），保存时把 etag 一起回传：
 * 别人在这期间改过同一个文件，服务端会返回 409，这里提示"内容已被他人修改"，
 * 让用户自己选"重新加载"还是"覆盖保存"，不做静默覆盖。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Flex, Input, Modal, Space, Spin, Switch, Typography } from 'antd';
import { ReloadOutlined, SaveOutlined } from '@ant-design/icons';
import { api, FileContentConflictError, type FileEntry } from '../../services/api';
import { errText } from '../../utils/err';

export interface TextEditorModalProps {
  open: boolean;
  /** 被编辑的文件；为 null 时不渲染内容。 */
  entry: FileEntry | null;
  onClose: () => void;
  /** 保存成功后回调（供调用方刷新列表）。 */
  onSaved?: (entry: FileEntry) => void;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

const LINE_HEIGHT = 20;
const FONT_SIZE = 13;

export default function TextEditorModal({ open, entry, onClose, onSaved }: TextEditorModalProps) {
  const { message, modal } = App.useApp();
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [cleanText, setCleanText] = useState('');
  const [etag, setEtag] = useState('');
  const [saving, setSaving] = useState(false);
  /** 冲突信息：覆盖保存时该带的 etag（409 会带上服务端当前版本）。
   *  没有当前版本时只允许重新加载，不执行无条件覆盖。 */
  const [conflict, setConflict] = useState<{ etagToSend: string } | null>(null);
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const loadEpoch = useRef(0);
  const lineCount = useMemo(() => {
    let count = 1;
    for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) count++;
    return count;
  }, [text]);
  const firstLine = Math.min(lineCount, 1 + Math.floor(scrollTop / LINE_HEIGHT));
  const confirmDiscard = (action: () => void) => {
    if (saving) return;
    if (text === cleanText || state !== 'ready') { action(); return; }
    modal.confirm({title: '放弃尚未保存的修改？', content: '当前输入不会写入文件。',
      okText: '放弃修改', cancelText: '继续编辑', onOk: action});
  };

  const load = useCallback(async () => {
    if (!entry) return;
    const epoch = ++loadEpoch.current;
    setState('loading');
    setError('');
    setConflict(null);
    try {
      const res = await api.fileContent(entry.id);
      if (epoch !== loadEpoch.current) return;
      setText(res.text);
      setCleanText(res.text);
      setScrollTop(0);
      setEtag(res.etag);
      setState('ready');
    } catch (e) {
      if (epoch !== loadEpoch.current) return;
      setError(errText(e));
      setState('error');
    }
  }, [entry]);

  useEffect(() => {
    if (!open) {
      setState('idle');
      setText('');
      setEtag('');
      setError('');
      setConflict(null);
      return;
    }
    void load();
    return () => { ++loadEpoch.current; };
  }, [open, load]);

  const save = async (overrideEtag?: string) => {
    if (!entry || saving || !(overrideEtag ?? etag)) return;
    setSaving(true);
    try {
      await api.fileSaveContent(
        entry.id,
        text,
        overrideEtag !== undefined ? overrideEtag : etag,
      );
      setConflict(null);
      message.success('已保存');
      onSaved?.(entry);
      onClose();
    } catch (e) {
      if (e instanceof FileContentConflictError) {
        // 冲突时不覆盖用户的输入：让用户决定重新加载还是用当前内容强制覆盖。
        setConflict({ etagToSend: e.etag ?? '' });
        message.warning(e.etag ? '内容已改变，请重新加载或确认覆盖。' : '当前版本未知，请先重新加载。');
      } else {
        message.error(`保存失败：${errText(e)}`);
      }
    } finally {
      setSaving(false);
    }
  };



  return (
    <Modal
      open={open}
      title={entry ? `在线编辑：${entry.name}` : '在线编辑'}
      width={880}
      onCancel={() => confirmDiscard(onClose)}
      destroyOnHidden
      footer={
        <Space wrap>
          <Button disabled={saving} onClick={() => confirmDiscard(onClose)}>关闭</Button>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => confirmDiscard(() => void load())}
            loading={state === 'loading'}
            disabled={!entry || saving}
          >
            重新加载
          </Button>
          <Button
            type="primary"
            icon={<SaveOutlined />}
            loading={saving}
            disabled={state !== 'ready' || !etag || !!conflict || text === cleanText || saving}
            onClick={() => void save()}
          >
            保存
          </Button>
        </Space>
      }
    >
      {state === 'loading' ? (
        <Flex justify="center" style={{ padding: 40 }}>
          <Spin />
        </Flex>
      ) : state === 'error' ? (
        <Alert type="error" showIcon title="无法读取文件内容" description={error} />
      ) : state === 'ready' ? (
        <Flex vertical gap={10}>
          {conflict !== null ? (
            <Alert
              type="warning"
              showIcon
              title="内容已被他人修改"
              description="你打开后该文件被其他人改过。重新加载会丢弃当前输入；覆盖保存会用你的内容替换服务器上的版本。"
              action={
                <Space wrap>
                  <Button size="small" icon={<ReloadOutlined />} onClick={() => confirmDiscard(() => void load())}>
                    重新加载
                  </Button>
                  <Button
                    size="small"
                    type="primary"
                    danger
                    icon={<SaveOutlined />}
                    loading={saving}
                    disabled={!conflict.etagToSend}
                    onClick={() => void save(conflict.etagToSend)}
                  >
                    覆盖保存
                  </Button>
                </Space>
              }
            />
          ) : null}
          <Flex align="center" justify="space-between" gap={12} wrap>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {lineCount} 行 · 版本 {etag ? etag.slice(0, 12) : '—'}
            </Typography.Text>
            <Flex align="center" gap={8}>
              <Typography.Text style={{ fontSize: 12 }}>显示行号</Typography.Text>
              <Switch
                size="small"
                checked={showLineNumbers}
                onChange={setShowLineNumbers}
                aria-label="显示行号"
              />
            </Flex>
          </Flex>
          <Flex align="stretch" gap={8} style={{ border: '1px solid var(--ant-color-border-secondary)', borderRadius: 6, padding: 8, minWidth: 0 }}>
            {showLineNumbers ? (
              <div

                aria-hidden="true"
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: FONT_SIZE,
                  lineHeight: `${LINE_HEIGHT}px`,
                  color: 'var(--ant-color-text-quaternary)',
                  textAlign: 'right',
                  paddingRight: 8,
                  overflow: 'hidden',
                  userSelect: 'none',
                  minWidth: Math.max(32, String(lineCount).length * 9),
                  flexShrink: 0,
                  position: 'relative',
                }}
              >
                <div style={{position: 'absolute', right: 8, top: 4 - (scrollTop % LINE_HEIGHT)}}>
                  {Array.from({ length: Math.min(33, lineCount - firstLine + 1) }, (_, i) => (
                    <div key={i}>{firstLine + i}</div>
                  ))}
                </div>
              </div>
            ) : null}
            <Input.TextArea
              value={text}
              readOnly={saving}
              onChange={(e) => setText(e.target.value)}
              aria-label="文件内容"
              // An auto-sized textarea measures a full duplicate of the text.
              // Keep a bounded, responsive editing viewport so even a large
              // file never needs a hidden 12,000-line measurement element.
              rows={20}
              style={{ flex: 1, minWidth: 0, height: 'clamp(180px, 55dvh, 600px)' }}
              spellCheck={false}
              wrap="off"
              styles={{
                textarea: {
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: FONT_SIZE,
                  lineHeight: `${LINE_HEIGHT}px`,
                  whiteSpace: 'pre',
                  overflowWrap: 'normal',
                  resize: 'none',
                  overflow: 'auto',
                },
              }}
              onScroll={(e) => {
                // 行号栏与正文同步滚动，避免长文件时行号对不上。
                setScrollTop(e.currentTarget.scrollTop);
              }}
            />
          </Flex>
        </Flex>
      ) : null}
    </Modal>
  );
}
