/**
 * 个人工作台公共 UI 原子组件与词典（从原 1,318 行单体 Workbench.tsx 拆分）。
 */
import type React from 'react';
import { Button, Card, DatePicker, Flex, Form, Input, Popconfirm, Select, Tag, Typography } from 'antd';
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  FolderOpenOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { useNavigate } from 'react-router-dom';
import type { WorkbenchItem } from '../../services/api';
import { tokens } from '../../theme/tokens';

export const KIND_CN: Record<string, string> = {
  task: '任务',
  project: '项目',
  plan: '计划',
  idea: '灵感',
  knowledge: '知识',
  memory: '记忆',
  inbox: '收件箱',
  note: '笔记',
};

export const HEALTH_CN: Record<string, string> = {
  on_track: '正常推进',
  at_risk: '存在风险',
  blocked: '已阻塞',
  paused: '已暂停',
};

export const PRIORITY_CN: Record<string, string> = {
  urgent: '紧急',
  high: '高',
  normal: '中',
  low: '低',
};

export const PRIORITY_COLOR: Record<string, string> = {
  urgent: 'red',
  high: 'volcano',
  normal: 'blue',
  low: 'default',
};

export const kindCn = (k?: string) => (k && KIND_CN[k]) || '条目';
export const priorityCn = (p?: string) => (p && PRIORITY_CN[p]) || '中';
// 白字渐变：青绿端点用 #0B7F74（4.88:1）而非亮青 #12A594（3.07:1）
export const WORKBENCH_GRADIENT = `linear-gradient(135deg, ${tokens.colorPrimary}, #0B7F74)`;

export type TaskDraft = {
  title?: string;
  priority?: string;
  due_date?: Dayjs;
};

/** 卡片外壳：左侧 3px 色条 + 圆角 16 */
export function WorkbenchPanel({
  title,
  extra,
  children,
  bodyStyle,
}: {
  title?: React.ReactNode;
  extra?: React.ReactNode;
  color?: string;
  children: React.ReactNode;
  bodyStyle?: React.CSSProperties;
}) {
  return (
    <Card
      size="small"
      className="d509-card"
      variant="outlined"
      title={title}
      extra={extra}
      styles={{ body: { padding: 16, ...bodyStyle } }}
      style={{
        borderRadius: 14,
        height: '100%',
      }}
    >
      {children}
    </Card>
  );
}

/** 统计条：各面板统一的「指标 + 主操作」顶栏。 */
export function WorkbenchStatStrip({
  items,
  action,
}: {
  items: { label: string; value: React.ReactNode; suffix?: string; tone?: 'primary' | 'success' | 'warning' | 'danger' }[];
  action?: React.ReactNode;
}) {
  return (
    <div className="wb-stat-strip">
      <div className="wb-stat-grid">
        {items.map((it) => (
          <div key={it.label} className={`wb-stat${it.tone ? ` is-${it.tone}` : ''}`}>
            <span className="wb-stat-label">{it.label}</span>
            <span className="wb-stat-value">
              {it.value}
              {it.suffix ? <small>{it.suffix}</small> : null}
            </span>
          </div>
        ))}
      </div>
      {action ? <div className="wb-stat-action">{action}</div> : null}
    </div>
  );
}

/** 条目行 */
export function WorkbenchItemRow({
  item,
  onDone,
  onDelete,
  onEdit,
  danger,
  busy,
}: {
  item: WorkbenchItem;
  onDone?: (item: WorkbenchItem) => void;
  onDelete?: (item: WorkbenchItem) => void;
  onEdit?: (item: WorkbenchItem) => void;
  danger?: boolean;
  busy?: boolean;
}) {
  const navigate = useNavigate();
  return (
    <Flex
      gap={10}
      align="flex-start"
      justify="space-between"
      style={{
        padding: '10px 12px',
        borderRadius: 12,
        border: '1px solid var(--ant-color-border-secondary)',
        background: danger ? 'rgba(220, 38, 38, 0.05)' : 'var(--ant-color-bg-container, #fff)',
      }}
    >
      <Flex vertical gap={4} style={{ minWidth: 0, flex: 1 }}>
        <Flex gap={6} align="center" wrap>
          <Typography.Text strong style={{ fontSize: 13.5 }}>
            {item.title}
          </Typography.Text>
          <Tag color={PRIORITY_COLOR[item.priority || 'normal']} style={{ margin: 0, fontSize: 11 }}>
            优先级{priorityCn(item.priority)}
          </Tag>
          <Tag style={{ margin: 0, fontSize: 11 }}>{kindCn(item.kind)}</Tag>
          {item.link_path ? (
            <Typography.Link
              style={{ fontSize: 11.5 }}
              onClick={() =>
                navigate(
                  `/files?source=${encodeURIComponent(item.link_source || 'users')}&dir=${encodeURIComponent(
                    item.link_path!.includes('/')
                      ? item.link_path!.slice(0, item.link_path!.lastIndexOf('/'))
                      : '',
                  )}`,
                )
              }
            >
              <FolderOpenOutlined /> 打开文件位置
            </Typography.Link>
          ) : null}
        </Flex>
        {item.content ? (
          <Typography.Paragraph
            type="secondary"
            style={{ margin: 0, fontSize: 12.5 }}
            ellipsis={{ rows: 2 }}
          >
            {item.content}
          </Typography.Paragraph>
        ) : null}
        <Flex gap={10} align="center" wrap style={{ fontSize: 11.5 }}>
          {item.due_date ? (
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
              截止 {dayjs(item.due_date).format('YYYY-MM-DD')}
            </Typography.Text>
          ) : null}
          {(item.tags?.length ?? 0) > 0 ? (
            <Flex gap={4} wrap>
              {item.tags!.map((t) => (
                <Tag key={t} color="cyan" style={{ margin: 0, fontSize: 11 }}>
                  #{t}
                </Tag>
              ))}
            </Flex>
          ) : null}
        </Flex>
      </Flex>
      <Flex gap={6} vertical={false}>
        {onEdit ? (
          <Button
            size="small"
            type="text"
            icon={<EditOutlined />}
            aria-label="编辑"
            onClick={() => onEdit(item)}
          />
        ) : null}
        {onDone ? (
          <Button
            size="small"
            type="text"
            icon={<CheckOutlined />}
            loading={busy}
            onClick={() => onDone(item)}
          >
            标记完成
          </Button>
        ) : null}
        {onDelete ? (
          <Popconfirm
            title="确定删除这条记录？"
            description="删除后不可恢复。"
            okText="删除"
            cancelText="取消"
            onConfirm={() => onDelete(item)}
          >
            <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="删除" />
          </Popconfirm>
        ) : null}
      </Flex>
    </Flex>
  );
}

/** 任务行编辑（Form.List），标题必填，优先级与截止日期可选。 */
export function WorkbenchTaskFields() {
  return (
    <Form.List name="tasks">
      {(fields, { add, remove }) => (
        <Flex vertical gap={8}>
          {fields.map((field) => (
            <Flex key={field.key} gap={6} align="flex-start" wrap>
              <Form.Item
                name={[field.name, 'title']}
                rules={[{ required: true, message: '请输入任务标题' }]}
                style={{ flex: '1 1 200px', marginBottom: 0 }}
              >
                <Input placeholder="任务标题，例如：下载 NR 数据库" />
              </Form.Item>
              <Form.Item name={[field.name, 'priority']} style={{ width: 84, marginBottom: 0 }}>
                <Select
                  options={Object.entries(PRIORITY_CN).map(([value, label]) => ({ value, label }))}
                  aria-label="优先级"
                />
              </Form.Item>
              <Form.Item name={[field.name, 'due_date']} style={{ width: 150, marginBottom: 0 }}>
                <DatePicker style={{ width: '100%' }} format="YYYY-MM-DD" placeholder="截止日期" />
              </Form.Item>
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label="删除任务"
                onClick={() => remove(field.name)}
              />
            </Flex>
          ))}
          <Button type="dashed" block icon={<PlusOutlined />} onClick={() => add({ priority: 'normal' })}>
            添加任务
          </Button>
        </Flex>
      )}
    </Form.List>
  );
}
