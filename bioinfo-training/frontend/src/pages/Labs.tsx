import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Input,
  Row,
  Segmented,
  Select,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';

const resourceProfileLabels: Record<string, string> = {
  standard: '标准档',
  advanced: '进阶档',
};

export default function LabsPage() {
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<string>('');
  const [profile, setProfile] = useState<string>('');

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['labs'],
    queryFn: () => api.labs(),
  });

  const labs = data?.items ?? [];

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    labs.forEach((lab) => counts.set(lab.category, (counts.get(lab.category) ?? 0) + 1));
    return [
      { value: '', label: '全部' },
      ...Array.from(counts.entries()).map(([value, count]) => ({ value, label: `${value}（${count}）` })),
    ];
  }, [labs]);

  const profileOptions = useMemo(() => {
    const values = Array.from(new Set(labs.map((lab) => lab.resourceProfile)));
    return values.map((value) => ({
      value,
      label: resourceProfileLabels[value] ?? value,
    }));
  }, [labs]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return labs.filter((lab) => {
      if (category && lab.category !== category) return false;
      if (profile && lab.resourceProfile !== profile) return false;
      if (!kw) return true;
      return (
        lab.title.toLowerCase().includes(kw) ||
        lab.slug.toLowerCase().includes(kw) ||
        (lab.summary ?? '').toLowerCase().includes(kw)
      );
    });
  }, [labs, category, keyword, profile]);

  const hasFilter = Boolean(keyword || category || profile);

  const clearFilters = () => {
    setKeyword('');
    setCategory('');
    setProfile('');
  };

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">实践实验</h1>
          <p className="bio-page-subtitle">
            每个实验提供完整的操作步骤、命令与验证标准，可在工作区终端中实际执行。
          </p>
        </div>
        <Space wrap>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索实验名称或标识"
            style={{ width: 'min(240px, 100%)' }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Select
            allowClear
            placeholder="资源档"
            style={{ width: 140 }}
            value={profile || undefined}
            options={profileOptions}
            onChange={(value) => setProfile(value ?? '')}
          />
        </Space>
      </div>

      <Segmented
        options={categoryOptions}
        value={category}
        onChange={(v) => setCategory(String(v))}
        style={{ overflowX: 'auto' }}
      />

      {isPending ? (
        <Row gutter={[16, 16]}>
          {[0, 1, 2].map((i) => (
            <Col xs={24} md={12} xl={8} key={i}>
              <Card>
                <Skeleton active paragraph={{ rows: 3 }} />
              </Card>
            </Col>
          ))}
        </Row>
      ) : isError ? (
        <Card>
          <Alert
            type="error"
            showIcon
            title={error instanceof Error ? error.message : '实验列表加载失败'}
            description="实验数据暂时无法读取，请检查网络后重试，或稍后再试。"
            action={
              <Button size="small" onClick={() => void refetch()}>
                重新加载
              </Button>
            }
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              hasFilter
                ? '没有符合当前筛选条件的实验，换个关键词或清除筛选试试。'
                : '暂无实验，请联系教师发布实验。'
            }
          >
            {hasFilter ? (
              <Button type="primary" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : null}
          </Empty>
        </Card>
      ) : (
        <Row gutter={[16, 16]} className="bio-stagger">
          {filtered.map((lab) => (
            <Col xs={24} md={12} xl={8} key={lab.id}>
              <Card
                className="bio-hover-lift"
                size="small"
                hoverable
                title={
                  <Typography.Text strong style={{ fontSize: 15 }}>
                    {lab.title}
                  </Typography.Text>
                }
                extra={<Tag color="blue">{lab.category}</Tag>}
                onClick={() => navigate(`/labs/${lab.id}`)}
              >
                <Typography.Paragraph
                  type="secondary"
                  style={{ fontSize: 13, minHeight: 44, marginBottom: 8 }}
                  ellipsis={{ rows: 2 }}
                >
                  {lab.summary || '暂无实验简介。'}
                </Typography.Paragraph>

                <Space size={6} wrap style={{ marginBottom: 8 }}>
                  <Tag className="bio-mono">
                    {lab.environment.id}@{lab.environment.version}
                  </Tag>
                  <Tag color={lab.resourceProfile === 'advanced' ? 'orange' : 'default'}>
                    {resourceProfileLabels[lab.resourceProfile] ?? lab.resourceProfile}
                  </Tag>
                  {lab.durationMinutes ? <Tag>约 {lab.durationMinutes} 分钟</Tag> : null}
                </Space>

                <div className="bio-muted" style={{ fontSize: 12, marginBottom: 4 }}>
                  所需数据集：
                </div>
                <Space size={4} wrap style={{ marginBottom: 10 }}>
                  {(lab.datasets ?? []).length === 0 ? (
                    <span className="bio-muted" style={{ fontSize: 12 }}>
                      无
                    </span>
                  ) : (
                    (lab.datasets ?? []).map((slug) => (
                      <Tag key={slug} className="bio-mono">
                        {slug}
                      </Tag>
                    ))
                  )}
                </Space>

                <Typography.Link
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/labs/${lab.id}`);
                  }}
                >
                  查看实验流程
                </Typography.Link>
              </Card>
            </Col>
          ))}
        </Row>
      )}
    </div>
  );
}
