import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Button,
  Empty,
  Input,
  Select,
  Skeleton,
  Tag,
} from 'antd';
import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { labCategoryText, resourceProfileText } from '../app/labels';

function labTone(category: string): string {
  const value = category.toLowerCase();
  if (value.includes('rna')) return 'teal';
  if (value.includes('genome') || value.includes('基因')) return 'indigo';
  return 'blue';
}

export default function LabsPage() {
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
      { value: '', label: '全部', count: labs.length },
      ...Array.from(counts.entries()).map(([value, count]) => ({
        value,
        label: labCategoryText(value),
        count,
      })),
    ];
  }, [labs]);

  const profileOptions = useMemo(() => {
    const values = Array.from(new Set(labs.map((lab) => lab.resourceProfile)));
    return values.map((value) => ({
      value,
      label: resourceProfileText(value),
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
    <div className="bio-page bio-labs-page">
      <header className="bio-courses-head">
        <div className="bio-courses-heading">
          <h1 className="bio-page-title">实践实验</h1>
          <p className="bio-courses-stats">
            {labs.length} 个实验
            <span aria-hidden>·</span>
            {categoryOptions.length - 1} 个方向
          </p>
        </div>
        <div className="bio-labs-tools">
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索实验名称或标识"
            aria-label="搜索实验名称或标识"
            className="bio-labs-search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Select
            allowClear
            placeholder="资源档"
            aria-label="按资源档筛选"
            style={{ width: 126 }}
            value={profile || undefined}
            options={profileOptions}
            onChange={(value) => setProfile(value ?? '')}
          />
        </div>
      </header>

      <nav className="bio-cat-pills" aria-label="实验分类">
        {categoryOptions.map((option) => (
          <button
            key={option.value || 'all'}
            type="button"
            className={`bio-cat-pill${category === option.value ? ' is-active' : ''}`}
            aria-pressed={category === option.value}
            onClick={() => setCategory(option.value)}
          >
            {option.label}
            <span className="bio-cat-count">{option.count}</span>
          </button>
        ))}
      </nav>

      {isPending ? (
        <div className="bio-lab-grid" aria-busy="true">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="bio-lab-card bio-course-card-skeleton">
              <Skeleton active title={{ width: '64%' }} paragraph={{ rows: 3 }} />
            </div>
          ))}
        </div>
      ) : isError ? (
        <div className="bio-surface-panel">
          <Alert
            type="error"
            showIcon
            title={error instanceof Error ? error.message : '实验列表加载失败'}
            description="实验数据暂时无法读取，请检查网络后重试。"
            action={
              <Button size="small" onClick={() => void refetch()}>
                重新加载
              </Button>
            }
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="bio-surface-panel">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={hasFilter ? '没有符合条件的实验' : '暂无实验'}
          >
            {hasFilter ? (
              <Button type="primary" onClick={clearFilters}>
                清除筛选
              </Button>
            ) : null}
          </Empty>
        </div>
      ) : (
        <div className="bio-lab-grid bio-stagger">
          {filtered.map((lab) => {
            const tone = labTone(lab.category);
            return (
              <article key={lab.id} className={`bio-lab-card bio-lab-card--${tone}`}>
                <div className="bio-lab-head">
                  <span className="bio-lab-icon" aria-hidden>
                    <ExperimentOutlined />
                  </span>
                  <div className="bio-lab-heading">
                    <Link to={`/labs/${lab.id}`} className="bio-lab-title">
                      {lab.title}
                    </Link>
                    <div className="bio-lab-meta">
                      <span>{labCategoryText(lab.category)}</span>
                      <span className="bio-lab-meta-item">
                        <ClockCircleOutlined />
                        {lab.durationMinutes ? `${lab.durationMinutes} 分钟` : '自定进度'}
                      </span>
                      <span className="bio-lab-meta-item">
                        {lab.environment.id}@{lab.environment.version}
                      </span>
                      <Tag className="bio-lab-profile">{resourceProfileText(lab.resourceProfile)}</Tag>
                    </div>
                  </div>
                </div>

                <p className="bio-lab-summary">{lab.summary || '暂无实验简介'}</p>

                <div className="bio-lab-foot">
                  <div className="bio-lab-datasets">
                    <DatabaseOutlined />
                    <span className="bio-lab-datasets-label">数据集</span>
                    {(lab.datasets ?? []).length === 0 ? (
                      <span className="bio-muted">无</span>
                    ) : (
                      (lab.datasets ?? []).map((slug) => (
                        <span key={slug} className="bio-lab-dataset-chip">
                          {slug}
                        </span>
                      ))
                    )}
                  </div>
                  <Link to={`/labs/${lab.id}`} className="bio-course-detail-link">
                    查看实验流程
                    <ArrowRightOutlined />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
