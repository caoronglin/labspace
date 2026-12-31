import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Flex, Space, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type FormativeState } from '../../services/api';
import { useAuth } from '../../app/AuthContext';

/** Content compatibility only, not a security token or examination result. */
export function practiceContentKey(version: string, questions: unknown): string {
  let hash = 2166136261;
  for (const ch of JSON.stringify(questions)) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619);
  return version + '-' + (hash >>> 0).toString(16);
}

export function allowedAnswers(answers: Record<string, number>, questions: readonly {id: string; options: readonly unknown[]}[]) {
  const counts = new Map(questions.map((q) => [q.id, q.options.length]));
  return Object.fromEntries(Object.entries(answers).filter(([id, value]) =>
    Number.isInteger(value) && value >= 0 && value < (counts.get(id) ?? 0)));
}

function signature(state: FormativeState): string {
  return JSON.stringify([Object.entries(state.answers).sort(([a], [b]) => a.localeCompare(b)),
    state.submitted, [...state.checkedReviews].sort()]);
}

interface Props {
  courseId: string;
  moduleId: string;
  contentKey: string;
  enabled: boolean;
  state: FormativeState;
  onRestore: (state: FormativeState) => void;
}

export default function PracticeSyncBar({ courseId, moduleId, contentKey, enabled, state, onRestore }: Props) {
  const { user } = useAuth();
  const { message, modal } = App.useApp();
  const client = useQueryClient();
  const queryKey = useMemo(() => ['practice-state', user?.id, courseId, moduleId], [user?.id, courseId, moduleId]);
  const hydrated = useRef(false);
  const [conflict, setConflict] = useState(false);
  const remote = useQuery({ queryKey, queryFn: () => api.coursePractice(courseId, moduleId), enabled: enabled && !!user, retry: false });
  const record = remote.data?.record;
  const compatible = record?.contentKey === contentKey;
  const localSignature = signature(state);
  const remoteSignature = record ? signature(record.state) : '';
  const blank = Object.keys(state.answers).length === 0 && !state.submitted && state.checkedReviews.length === 0;
  useEffect(() => {
    if (!remote.isSuccess || hydrated.current) return;
    hydrated.current = true;
    // Restore a fresh device only if the learner has not yet made local progress.
    if (record && compatible && blank) onRestore(record.state);
  }, [remote.isSuccess, record, compatible, blank, onRestore]);
  const save = useMutation({
    mutationFn: (expectedRevision: number) => api.saveCoursePractice(courseId, moduleId, expectedRevision, contentKey, state),
    onSuccess: (value) => {
      client.setQueryData(queryKey, value);
      setConflict(false);
      message.success('已同步账号自测记录（不计入正式成绩）');
    },
    onError: (error: Error) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
        void remote.refetch();
      }
      message.error(error.message + '；本机自测仍保留');
    },
  });

  if (!enabled || !user) return <Typography.Text type="secondary">预览：加入课程后可将自测同步到账号。</Typography.Text>;
  const restore = () => {
    if (!record || !compatible) return;
    const apply = () => { onRestore(record.state); setConflict(false); };
    if (blank || localSignature === remoteSignature) apply();
    else modal.confirm({ title:'恢复账号版本？', content:'将替换本机的当前自测选项，不改变正式成绩。', okText:'恢复账号版本', cancelText:'保留本机', onOk:apply });
  };
  const push = () => {
    const version = record?.revision ?? 0;
    if (record && (conflict || !compatible || localSignature !== remoteSignature)) {
      modal.confirm({ title:'用本机记录更新账号？', content:!compatible ? '账号记录属于旧版题目，将用当前版本替代。' : '账号已有自测记录；同步会替换它。正式作业和成绩不受影响。', okText:'同步本机版本', cancelText:'取消',
        onOk:async () => {
          // The mutation already shows the reason and retains local answers.
          // Close this confirmation on conflict so the learner can restore
          // or inspect the newly fetched account record.
          try { await save.mutateAsync(version); } catch { /* status shown by onError */ }
        } });
    } else save.mutate(version);
  };
  return <div className="bio-practice-sync" aria-label="账号自测同步">
    <Flex align="center" justify="space-between" wrap gap={8}>
      <Typography.Text strong>账号自测同步 · 不计分</Typography.Text>
      <Space wrap size={6}>
        {record && compatible && <Button size="small" disabled={save.isPending} onClick={restore}>恢复账号记录</Button>}
        <Button type="primary" size="small" loading={save.isPending} disabled={!remote.data?.canSync || remote.isFetching || (compatible && localSignature === remoteSignature && !conflict)} onClick={push}>同步本机记录</Button>
        <Button size="small" disabled={remote.isFetching || save.isPending} onClick={() => void remote.refetch()}>检查账号记录</Button>
      </Space>
    </Flex>
    {remote.isError ? <Alert type="warning" showIcon title="暂时无法连接账号记录，本机答案已保留" /> :
      conflict ? <Alert type="warning" showIcon title="其他设备更新了记录，请恢复或确认同步本机版本" /> :
      <Typography.Text type="secondary" aria-live="polite">
        {remote.isFetching ? '正在读取账号记录…' : !record ? '当前尚无账号记录；本机编辑保留，完成后可同步。' :
          !compatible ? '账号记录使用旧题目版本，不会自动恢复。' :
          localSignature === remoteSignature ? '本机与账号记录一致' : '本机与账号记录不同，可选择恢复或同步。'}
      </Typography.Text>}
  </div>;
}
