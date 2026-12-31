import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Empty,
  Input,
  Modal,
  Segmented,
  Space,
  Skeleton,
  Table,
  Tag,
  Typography,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { datasetCategoryText } from '../app/labels';
import type { DatasetSummary } from '../services/api';

const VISIBILITY_META: Record<string, { color: string; label: string }> = {
  public: { color: 'green', label: '公开' },
  course: { color: 'blue', label: '课程可见' },
  restricted: { color: 'orange', label: '受限' },
  private: { color: 'default', label: '私有' },
};

function formatBytes(bytes?: number): string {
  if (!bytes || bytes < 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export default function DatasetsPage() {
  const [searchParams] = useSearchParams();
  const [keyword, setKeyword] = useState(searchParams.get('keyword') ?? '');
  const [category, setCategory] = useState<string>('all');
  const [detail, setDetail] = useState<DatasetSummary | null>(null);

  const datasetsQuery = useQuery({
    queryKey: ['datasets'],
    queryFn: () => api.datasets(),
  });

  const coursesQuery = useQuery({
    queryKey: ['courses'],
    queryFn: () => api.courses(),
  });

  const courseMap = useMemo(() => {
    const map = new Map<string, { code: string; title: string }>();
    (coursesQuery.data?.items ?? []).forEach((course) => {
      map.set(course.id, { code: course.code, title: course.title });
    });
    return map;
  }, [coursesQuery.data]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    (datasetsQuery.data?.items ?? []).forEach((item) => {
      if (item.category) set.add(item.category);
    });
    return Array.from(set).sort();
  }, [datasetsQuery.data]);

  const rows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return (datasetsQuery.data?.items ?? []).filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!term) return true;
      return [item.name, item.slug, item.organism, item.technology, item.description]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term));
    });
  }, [datasetsQuery.data, keyword, category]);

  const columns: TableColumnsType<DatasetSummary> = [
    {
      title: '名称',
      dataIndex: 'name',
      key: 'name',
      width: 230,
      render: (value: string, record) => (
        <Space orientation="vertical" size={0}>
          <Typography.Text strong>{value}</Typography.Text>
          <Typography.Text type="secondary" className="bio-mono" style={{ fontSize: 12 }}>
            {record.slug}
          </Typography.Text>
        </Space>
      ),
    },
    {
      title: '物种',
      dataIndex: 'organism',
      key: 'organism',
      width: 130,
      render: (value?: string) => value ?? '-',
    },
    {
      title: '测序技术',
      dataIndex: 'technology',
      key: 'technology',
      width: 100,
      render: (value?: string) => value ?? '-',
    },
    {
      title: '格式',
      dataIndex: 'fileFormat',
      key: 'fileFormat',
      width: 86,
      render: (value?: string) => (value ? <Tag>{value}</Tag> : '-'),
    },
    {
      title: '参考版本',
      dataIndex: 'referenceVersion',
      key: 'referenceVersion',
      width: 110,
      render: (value?: string) => value ?? '-',
    },
    {
      title: '大小',
      dataIndex: 'sizeBytes',
      key: 'sizeBytes',
      width: 88,
      align: 'right',
      render: (value?: number) => formatBytes(value),
    },
    {
      title: '可见性',
      dataIndex: 'visibility',
      key: 'visibility',
      width: 78,
      render: (value: string) => {
        const meta = VISIBILITY_META[value] ?? { color: 'default', label: value };
        return <Tag color={meta.color}>{meta.label}</Tag>;
      },
    },
    {
      title: '绑定课程',
      dataIndex: 'courseId',
      key: 'courseId',
      width: 140,
      render: (value?: string | null) => {
        if (!value) return <Typography.Text type="secondary">未绑定</Typography.Text>;
        const bound = courseMap.get(value);
        return (
          <Tag color="cyan" title={bound ? `${bound.code} ${bound.title}` : value}>
            {bound?.code ?? value}
          </Tag>
        );
      },
    },
    {
      title: '操作',
      key: 'action',
      width: 68,
      fixed: 'right',
      render: (_: unknown, record) => (
        <Button size="small" type="link" onClick={() => setDetail(record)}>
          详情
        </Button>
      ),
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">数据集中心</h1>
        </div>
      </div>

      <Card
        size="small"
        title={
          <Space wrap>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="搜索名称 / 标识 / 物种 / 技术"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              style={{ width: 280 }}
            />
            <Segmented
              value={category}
              onChange={(value) => setCategory(String(value))}
              options={[
                { value: 'all', label: '全部分类' },
                ...categories.map((item) => ({ value: item, label: datasetCategoryText(item) })),
              ]}
            />
          </Space>
        }
      >
        {datasetsQuery.isPending ? (
          <Skeleton active paragraph={{ rows: 8 }} />
        ) : datasetsQuery.isError ? (
          <Alert
            type="error"
            showIcon
            title={datasetsQuery.error instanceof Error ? datasetsQuery.error.message : '加载失败'}
            action={
              <Button size="small" onClick={() => void datasetsQuery.refetch()}>
                重试
              </Button>
            }
          />
        ) : rows.length === 0 ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={datasetsQuery.data?.items.length ? '没有符合条件的数据集' : '暂无数据集'}
          />
        ) : (
          <Table<DatasetSummary>
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={rows}
            scroll={{ x: 1010 }}
            pagination={{ pageSize: 10, showSizeChanger: true, showTotal: (total) => `共 ${total} 个` }}
            expandable={{
              expandedRowRender: (record) => (
                <Descriptions size="small" column={2} style={{ padding: '4px 8px' }}>
                  <Descriptions.Item label="描述" span={2}>
                    {record.description ?? '暂无描述'}
                  </Descriptions.Item>
                  <Descriptions.Item label="存储路径" span={2}>
                    <span className="bio-mono">{record.path}</span>
                  </Descriptions.Item>
                  <Descriptions.Item label="文件数">{record.fileCount ?? '-'}</Descriptions.Item>
                  <Descriptions.Item label="状态">
                    {record.isActive ? (
                      <Tag color="green">已启用</Tag>
                    ) : (
                      <Tag>已停用</Tag>
                    )}
                  </Descriptions.Item>
                </Descriptions>
              ),
            }}
          />
        )}
      </Card>

      <Modal
        open={Boolean(detail)}
        title={detail ? `数据集详情 · ${detail.name}` : ''}
        onCancel={() => setDetail(null)}
        footer={[
          <Button key="close" onClick={() => setDetail(null)}>
            关闭
          </Button>,
        ]}
        width={720}
      >
        {detail ? (
          <Descriptions size="small" column={2} bordered>
            <Descriptions.Item label="名称">{detail.name}</Descriptions.Item>
            <Descriptions.Item label="标识">
              <span className="bio-mono">{detail.slug}</span>
            </Descriptions.Item>
            <Descriptions.Item label="分类">{detail.category ? datasetCategoryText(detail.category) : '-'}</Descriptions.Item>
            <Descriptions.Item label="物种">{detail.organism ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="测序技术">{detail.technology ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="文件格式">{detail.fileFormat ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="参考版本">{detail.referenceVersion ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="可见性">
              <Tag color={VISIBILITY_META[detail.visibility]?.color ?? 'default'}>
                {VISIBILITY_META[detail.visibility]?.label ?? detail.visibility}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="大小">{formatBytes(detail.sizeBytes)}</Descriptions.Item>
            <Descriptions.Item label="文件数">{detail.fileCount ?? '-'}</Descriptions.Item>
            <Descriptions.Item label="课程">
              {detail.courseId
                ? (() => {
                    const bound = courseMap.get(detail.courseId);
                    return bound ? `${bound.code} ${bound.title}` : detail.courseId;
                  })()
                : '未绑定'}
            </Descriptions.Item>
            <Descriptions.Item label="存储路径" span={2}>
              <span className="bio-mono">{detail.path}</span>
            </Descriptions.Item>
            <Descriptions.Item label="描述" span={2}>
              {detail.description ?? '暂无描述'}
            </Descriptions.Item>
          </Descriptions>
        ) : null}
      </Modal>
    </div>
  );
}
