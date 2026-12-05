import { useEffect } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Row,
  Skeleton,
  Space,
  Tag,
  Typography,
} from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api, type UserProfile } from '../services/api';
import { roleLabel } from '../app/AuthContext';
import { userStatusText } from '../app/labels';

interface ProfileFormValues {
  studentNo?: string;
  major?: string;
  grade?: string;
  institution?: string;
  advisor?: string;
  phone?: string;
  bio?: string;
  interests?: string;
}

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<ProfileFormValues>();

  const { data: user, isLoading } = useQuery({
    queryKey: ['profile'],
    queryFn: api.myProfile,
  });

  useEffect(() => {
    if (!user) return;
    const p = user.profile ?? {};
    form.setFieldsValue({
      studentNo: p.studentNo ?? undefined,
      major: p.major ?? undefined,
      grade: p.grade ?? undefined,
      institution: p.institution ?? undefined,
      advisor: p.advisor ?? undefined,
      phone: p.phone ?? undefined,
      bio: p.bio ?? undefined,
      interests: p.interests ?? undefined,
    });
  }, [user, form]);

  const updateMutation = useMutation({
    mutationFn: (body: Partial<UserProfile>) => api.updateProfile(body),
    onSuccess: () => {
      message.success('资料已保存');
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: (err: Error) => message.error(err.message),
  });

  const onFinish = (values: ProfileFormValues) => {
    const body: Partial<UserProfile> = {};
    (Object.keys(values) as (keyof ProfileFormValues)[]).forEach((key) => {
      const value = values[key];
      body[key] = value && value.trim() !== '' ? value.trim() : null;
    });
    updateMutation.mutate(body);
  };

  if (isLoading) {
    return (
      <div className="bio-page">
        <Card>
          <Skeleton active paragraph={{ rows: 6 }} />
        </Card>
      </div>
    );
  }

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h1 className="bio-page-title">个人中心</h1>
          <p className="bio-page-subtitle">维护个人信息与实验背景资料，用于选课、作业与实习安排。</p>
        </div>
      </div>

      <Row gutter={16}>
        <Col xs={24} xl={9}>
          <Card size="small" title="账号信息">
            <Descriptions column={1} size="small">
              <Descriptions.Item label="用户名">
                <span className="bio-mono">{user?.username ?? '—'}</span>
              </Descriptions.Item>
              <Descriptions.Item label="姓名">{user?.displayName ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="邮箱">{user?.email ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="角色">
                <Space size={4} wrap>
                  {(user?.roles ?? []).map((r) => (
                    <Tag key={r} color="blue">
                      {roleLabel(r)}
                    </Tag>
                  ))}
                  {(user?.roles ?? []).length === 0 && <span className="bio-muted">—</span>}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="账号状态">{userStatusText(user?.status)}</Descriptions.Item>
              <Descriptions.Item label="最近登录">
                {user?.lastLoginAt ? dayjs(user.lastLoginAt).format('YYYY-MM-DD HH:mm') : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="工作区标识">
                <span className="bio-mono">{user?.workspace?.slug ?? '—'}</span>
              </Descriptions.Item>
              <Descriptions.Item label="工作区路径">
                <span className="bio-mono">{user?.workspace?.path ?? '—'}</span>
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Alert
            type="warning"
            showIcon
            style={{ marginTop: 16 }}
            title="安全边界说明"
            description={
              <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                <p style={{ margin: '0 0 6px' }}>
                  平台内所有学生的 shell 进程运行在<strong>同一个系统账号</strong>下，你的命令不会获得独立的 Linux 用户身份。
                </p>
                <p style={{ margin: '0 0 6px' }}>
                  工作区目录（<span className="bio-mono">{user?.workspace?.path ?? '—'}</span>
                  ）与其他学生目录之间的隔离属于<strong>组织性隔离</strong>，
                  用于规范文件归档与避免误操作，<strong>不是安全边界</strong>：
                  拥有终端访问权限的用户在系统层面仍可能访问同一账号下的其它路径。
                </p>
                <p style={{ margin: 0 }}>
                  请勿在工作区中存放密码、密钥等敏感信息；实验用的账号口令由平台统一分发与回收。
                </p>
              </div>
            }
          />
        </Col>

        <Col xs={24} xl={15}>
          <Card size="small" title="个人资料">
            <Form<ProfileFormValues>
              form={form}
              layout="vertical"
              onFinish={onFinish}
              requiredMark={false}
            >
              <Row gutter={16}>
                <Col xs={24} md={12}>
                  <Form.Item name="studentNo" label="学号">
                    <Input placeholder="用于作业与成绩登记" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="major" label="专业">
                    <Input placeholder="如 生物信息学" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="grade" label="年级">
                    <Input placeholder="如 2023 级" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="institution" label="院校 / 单位">
                    <Input placeholder="所在院校或实验室" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="advisor" label="指导教师">
                    <Input placeholder="指导教师姓名" />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item name="phone" label="联系电话">
                    <Input placeholder="选填" />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item name="interests" label="研究方向 / 兴趣">
                    <Input placeholder="如 转录组分析、单细胞测序" />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item name="bio" label="个人简介">
                    <Input.TextArea rows={4} placeholder="简要介绍实验经历与技能基础" />
                  </Form.Item>
                </Col>
              </Row>

              <Space>
                <Button type="primary" htmlType="submit" loading={updateMutation.isPending}>
                  保存资料
                </Button>
                <Button
                  onClick={() => {
                    const p = user?.profile ?? {};
                    form.setFieldsValue({
                      studentNo: p.studentNo ?? undefined,
                      major: p.major ?? undefined,
                      grade: p.grade ?? undefined,
                      institution: p.institution ?? undefined,
                      advisor: p.advisor ?? undefined,
                      phone: p.phone ?? undefined,
                      bio: p.bio ?? undefined,
                      interests: p.interests ?? undefined,
                    });
                  }}
                >
                  放弃修改
                </Button>
              </Space>
            </Form>
          </Card>

          <Card size="small" title="当前已填资料" style={{ marginTop: 16 }}>
            <Descriptions column={{ xs: 1, md: 2 }} size="small">
              <Descriptions.Item label="学号">{user?.profile?.studentNo ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="专业">{user?.profile?.major ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="年级">{user?.profile?.grade ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="院校 / 单位">{user?.profile?.institution ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="指导教师">{user?.profile?.advisor ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="联系电话">{user?.profile?.phone ?? '—'}</Descriptions.Item>
            </Descriptions>
            {user?.profile?.bio ? (
              <Typography.Paragraph style={{ marginTop: 12, marginBottom: 0 }}>
                {user.profile.bio}
              </Typography.Paragraph>
            ) : null}
          </Card>
        </Col>
      </Row>
    </div>
  );
}
