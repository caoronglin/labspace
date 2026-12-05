import { useParams, useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Row,
  Skeleton,
  Space,
  Steps,
  Tag,
  Typography,
} from 'antd';
import { ArrowLeftOutlined, CodeOutlined, DatabaseOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../services/api';
import { contentStatusText } from '../app/labels';

const resourceProfileLabels: Record<string, string> = {
  standard: '标准档',
  advanced: '进阶档',
};

export default function LabDetailPage() {
  const { labId } = useParams<{ labId: string }>();
  const navigate = useNavigate();

  const { data: lab, isLoading, error } = useQuery({
    queryKey: ['lab', labId],
    queryFn: () => api.lab(labId ?? ''),
    enabled: Boolean(labId),
  });

  if (isLoading) {
    return (
      <div className="bio-page">
        <Card>
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      </div>
    );
  }

  if (error || !lab) {
    return (
      <div className="bio-page">
        <Alert
          type="error"
          showIcon
          title="实验信息加载失败"
          description={String(error?.message ?? '实验不存在')}
        />
        <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/labs')}>
          返回实验列表
        </Button>
      </div>
    );
  }

  const steps = lab.steps ?? [];
  const datasets = lab.datasets ?? [];
  const objectives = lab.objectives ?? [];
  const validation = lab.validationCriteria ?? [];
  const submission = lab.submissionRequirements ?? {};

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <Button
            type="text"
            size="small"
            icon={<ArrowLeftOutlined />}
            style={{ paddingInline: 0, marginBottom: 4 }}
            onClick={() => navigate('/labs')}
          >
            返回实验列表
          </Button>
          <h1 className="bio-page-title">{lab.title}</h1>
          <p className="bio-page-subtitle">
            {lab.category} · {lab.environment.id}@{lab.environment.version} ·{' '}
            {resourceProfileLabels[lab.resourceProfile] ?? lab.resourceProfile}
            {lab.durationMinutes ? ` · 预计 ${lab.durationMinutes} 分钟` : ''}
          </p>
        </div>
        <Button
          type="primary"
          size="large"
          icon={<CodeOutlined />}
          onClick={() => navigate(`/workspace?labId=${encodeURIComponent(lab.id)}`)}
        >
          打开工作区终端
        </Button>
      </div>

      <Row gutter={16}>
        <Col xs={24} xl={16}>
          <Card size="small" title="实验介绍">
            <Typography.Paragraph style={{ marginTop: 0, whiteSpace: 'pre-wrap' }}>
              {lab.introduction || lab.summary || '暂无实验介绍。'}
            </Typography.Paragraph>
            {lab.summary && lab.introduction ? (
              <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                {lab.summary}
              </Typography.Paragraph>
            ) : null}
          </Card>

          <Card size="small" title="学习目标" style={{ marginTop: 16 }}>
            {objectives.length === 0 ? (
              <Empty description="暂无学习目标" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {objectives.map((item, idx) => (
                  <li key={idx} style={{ marginBottom: 4 }}>
                    {item}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card size="small" title="背景知识" style={{ marginTop: 16 }}>
            {lab.background ? (
              <Typography.Paragraph style={{ marginBottom: 0, whiteSpace: 'pre-wrap' }}>
                {lab.background}
              </Typography.Paragraph>
            ) : (
              <Empty description="暂无背景知识说明" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>

          <Card size="small" title="所需数据集" style={{ marginTop: 16 }}>
            {datasets.length === 0 ? (
              <Empty description="本实验不需要额外数据集" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Space orientation="vertical" size={10} style={{ width: '100%' }}>
                <Space size={6} wrap>
                  {datasets.map((slug) => (
                    <Tag key={slug} color="cyan" className="bio-mono" icon={<DatabaseOutlined />}>
                      {slug}
                    </Tag>
                  ))}
                </Space>
                <Link to="/datasets">前往数据集中心查看文件详情 →</Link>
              </Space>
            )}
          </Card>

          <Card size="small" title="所需软件" style={{ marginTop: 16 }}>
            <Descriptions column={{ xs: 1, sm: 2 }} size="small">
              <Descriptions.Item label="环境标识">
                <span className="bio-mono">{lab.environment.id}</span>
              </Descriptions.Item>
              <Descriptions.Item label="版本">
                <span className="bio-mono">{lab.environment.version}</span>
              </Descriptions.Item>
              <Descriptions.Item label="资源档">
                <Tag color={lab.resourceProfile === 'advanced' ? 'orange' : 'default'}>
                  {resourceProfileLabels[lab.resourceProfile] ?? lab.resourceProfile}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="预计时长">
                {lab.durationMinutes ? `${lab.durationMinutes} 分钟` : '—'}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Card size="small" title="执行步骤" style={{ marginTop: 16 }}>
            {steps.length === 0 ? (
              <Empty description="暂无执行步骤" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Steps
                orientation="vertical"
                size="small"
                items={steps.map((step) => ({
                  title: step.title,
                  content: (
                    <div>
                      {step.command && <div className="bio-code-block">{step.command}</div>}
                      {step.description && (
                        <Typography.Paragraph
                          type="secondary"
                          style={{ marginTop: 8, marginBottom: 0, whiteSpace: 'pre-wrap' }}
                        >
                          {step.description}
                        </Typography.Paragraph>
                      )}
                    </div>
                  ),
                }))}
              />
            )}
          </Card>

          <Card size="small" title="预期输出" style={{ marginTop: 16 }}>
            {lab.expectedOutput ? (
              <div className="bio-code-block">{lab.expectedOutput}</div>
            ) : (
              <Empty description="暂无预期输出说明" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            )}
          </Card>

          <Card size="small" title="验证标准" style={{ marginTop: 16 }}>
            {validation.length === 0 ? (
              <Empty description="暂无验证标准" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <Space orientation="vertical" size={4} style={{ width: '100%' }}>
                {validation.map((item, index) => (
                  <Space key={`${index}-${item}`} size={8}>
                    <span className="bio-mono">{index + 1}</span>
                    <span>{item}</span>
                  </Space>
                ))}
              </Space>
            )}
          </Card>

          <Card size="small" title="提交要求" style={{ marginTop: 16 }}>
            {Object.keys(submission).length === 0 ? (
              <Empty description="暂无提交要求" image={Empty.PRESENTED_IMAGE_SIMPLE} />
            ) : (
              <div className="bio-code-block">
                {JSON.stringify(submission, null, 2)}
              </div>
            )}
          </Card>
        </Col>

        <Col xs={24} xl={8}>
          <Card size="small" title="实验信息">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="标识">
                <span className="bio-mono">{lab.slug}</span>
              </Descriptions.Item>
              <Descriptions.Item label="分类">{lab.category}</Descriptions.Item>
              <Descriptions.Item label="状态">{contentStatusText(lab.status)}</Descriptions.Item>
              <Descriptions.Item label="步骤数">{steps.length}</Descriptions.Item>
              <Descriptions.Item label="数据集数">{datasets.length}</Descriptions.Item>
              {lab.courseId && (
                <Descriptions.Item label="所属课程">
                  <Link to={`/courses/${lab.courseId}`}>查看课程</Link>
                </Descriptions.Item>
              )}
            </Descriptions>
          </Card>

          <Card size="small" title="下一步" style={{ marginTop: 16 }}>
            <Space orientation="vertical" size={10} style={{ width: '100%' }}>
              <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 0 }}>
                在工作区终端中按步骤执行命令，产出结果文件后回到提交中心上传作业。
              </Typography.Paragraph>
              <Button
                type="primary"
                block
                icon={<CodeOutlined />}
                onClick={() => navigate(`/workspace?labId=${encodeURIComponent(lab.id)}`)}
              >
                打开工作区终端
              </Button>
              <Button block onClick={() => navigate('/submissions')}>
                前往提交中心
              </Button>
            </Space>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
