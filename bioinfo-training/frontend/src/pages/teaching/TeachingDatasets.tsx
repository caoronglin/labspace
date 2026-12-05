import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App,
  Button,
  Card,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
} from 'antd';
import type { TableColumnsType } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { api } from '../../services/api';

interface DatasetRow {
  id: string;
  slug: string;
  name: string;
  category?: string;
  organism?: string;
  technology?: string;
  fileFormat?: string;
  referenceVersion?: string;
  description?: string;
  path: string;
  sizeBytes?: number;
  fileCount?: number;
  visibility: string;
  courseId?: string | null;
  isActive: boolean;
}

interface DatasetFormValues {
  slug: string;
  name: string;
  category?: string;
  organism?: string;
  technology?: string;
  fileFormat?: string;
  referenceVersion?: string;
  description?: string;
  path: string;
  visibility?: string;
  courseId?: string | null;
}

const visibilityLabels: Record<string, string> = {
  public: '公开',
  course: '课程可见',
  private: '私有',
};

function visibilityTag(value: string) {
  if (value === 'public') return <Tag color="blue">公开</Tag>;
  if (value === 'course') return <Tag color="green">课程可见</Tag>;
  if (value === 'private') return <Tag color="default">私有</Tag>;
  return <Tag>{value || '-'}</Tag>;
}

export default function TeachingDatasetsPage() {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<DatasetFormValues>();
  const [modalOpen, setModalOpen] = useState(false);

  const datasetsQuery = useQuery({
    queryKey: ['datasets'],
    queryFn: () => api.datasets(),
  });
  const coursesQuery = useQuery({
    queryKey: ['teaching', 'courses'],
    queryFn: api.teachingCourses,
  });

  const createMutation = useMutation({
    mutationFn: (values: DatasetFormValues) =>
      api.createDataset({
        slug: values.slug,
        name: values.name,
        category: values.category,
        organism: values.organism,
        technology: values.technology,
        fileFormat: values.fileFormat,
        referenceVersion: values.referenceVersion,
        description: values.description,
        path: values.path,
        visibility: values.visibility ?? 'course',
        courseId: values.courseId ?? null,
      }),
    onSuccess: () => {
      message.success('数据集创建成功');
      setModalOpen(false);
      form.resetFields();
      void queryClient.invalidateQueries({ queryKey: ['datasets'] });
    },
    onError: (error: Error) => message.error(error.message),
  });

  const rows = useMemo<DatasetRow[]>(() => datasetsQuery.data?.items ?? [], [datasetsQuery.data]);

  const columns: TableColumnsType<DatasetRow> = [
    {
      title: '标识',
      dataIndex: 'slug',
      width: 170,
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
    { title: '名称', dataIndex: 'name', ellipsis: true },
    { title: '分类', dataIndex: 'category', width: 120, render: (v?: string) => v ?? '-' },
    { title: '物种', dataIndex: 'organism', width: 120, render: (v?: string) => v ?? '-' },
    { title: '技术', dataIndex: 'technology', width: 130, render: (v?: string) => v ?? '-' },
    {
      title: '格式',
      dataIndex: 'fileFormat',
      width: 110,
      render: (v?: string) => (v ? <Tag>{v}</Tag> : '-'),
    },
    {
      title: '文件数',
      dataIndex: 'fileCount',
      width: 90,
      align: 'right',
      render: (v?: number) => v ?? '-',
    },
    {
      title: '大小',
      dataIndex: 'sizeBytes',
      width: 110,
      align: 'right',
      render: (v?: number) =>
        v === undefined ? '-' : `${(v / 1024 / 1024).toFixed(1)} MB`,
    },
    {
      title: '可见性',
      dataIndex: 'visibility',
      width: 110,
      render: (v: string) => visibilityTag(v),
    },
    {
      title: '状态',
      dataIndex: 'isActive',
      width: 90,
      render: (v: boolean) => (v ? <Tag color="green">启用</Tag> : <Tag color="default">停用</Tag>),
    },
    {
      title: '路径',
      dataIndex: 'path',
      ellipsis: true,
      render: (v: string) => <span className="bio-mono">{v}</span>,
    },
  ];

  return (
    <div className="bio-page">
      <div className="bio-page-header">
        <div>
          <h2 className="bio-page-title">数据集管理</h2>
          <p className="bio-page-subtitle">登记实训使用的公共数据集与参考资源</p>
        </div>
        <Space>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setModalOpen(true)}>
            新建数据集
          </Button>
        </Space>
      </div>

      <Alert
        type="info"
        showIcon
        title="共享数据目录为只读"
        description="数据集登记后仅记录元数据与访问路径；平台共享数据目录由服务器统一维护，学生与教师均不可在其中写入或修改文件内容。新增文件需由管理员在服务器侧完成。"
      />

      <Card size="small">
        <Table<DatasetRow>
          rowKey="id"
          size="small"
          loading={datasetsQuery.isLoading}
          columns={columns}
          dataSource={rows}
          pagination={rows.length > 10 ? { pageSize: 10 } : false}
          locale={{ emptyText: <Empty description="暂无数据集" /> }}
        />
      </Card>

      <Modal
        title="新建数据集"
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          form.resetFields();
        }}
        onOk={() => form.submit()}
        okText="创建"
        cancelText="取消"
        confirmLoading={createMutation.isPending}
        destroyOnHidden
        styles={{ body: { paddingTop: 8 } }}
      >
        <Form<DatasetFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => createMutation.mutate(values)}
          initialValues={{ visibility: 'course' }}
        >
          <Form.Item
            name="slug"
            label="数据集标识"
            rules={[{ required: true, message: '请填写数据集标识' }]}
          >
            <Input placeholder="例如 hg38-reference" className="bio-mono" />
          </Form.Item>
          <Form.Item
            name="name"
            label="数据集名称"
            rules={[{ required: true, message: '请填写数据集名称' }]}
          >
            <Input placeholder="例如：人类参考基因组 GRCh38" />
          </Form.Item>
          <Form.Item name="category" label="分类">
            <Input placeholder="例如 reference / raw / annotation" />
          </Form.Item>
          <Form.Item name="organism" label="物种">
            <Input placeholder="例如 Homo sapiens" />
          </Form.Item>
          <Form.Item name="technology" label="技术">
            <Input placeholder="例如 HiFi / RNA-seq" />
          </Form.Item>
          <Form.Item name="fileFormat" label="文件格式">
            <Input placeholder="例如 FASTA / BAM / VCF" />
          </Form.Item>
          <Form.Item name="referenceVersion" label="参考版本">
            <Input placeholder="例如 GRCh38.p13" />
          </Form.Item>
          <Form.Item name="path" label="共享目录相对路径" rules={[{ required: true, message: '请填写路径' }]}>
            <Input placeholder="例如 reference/hg38" className="bio-mono" />
          </Form.Item>
          <Form.Item name="visibility" label="可见性">
            <Select
              options={Object.entries(visibilityLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          </Form.Item>
          <Form.Item name="courseId" label="关联课程">
            <Select
              allowClear
              placeholder="选择关联课程（可选）"
              options={(coursesQuery.data?.items ?? []).map((c) => ({
                value: c.id,
                label: `${c.code} ${c.title}`,
              }))}
            />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={3} placeholder="数据集用途与内容说明" maxLength={500} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
