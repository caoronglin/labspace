import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, Flex, Spin, Typography } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';

/**
 * 生信实训平台入口。
 *
 * 平台自身有完整导航（课程中心 / 实践实验 / 工作区终端等），此前以 iframe 嵌在
 * 门户里会造成双层侧栏、双层顶栏、浮动工具条遮挡用户信息与嵌套滚动。这里改为
 * 通过同源 OIDC 入口整页进入平台，和 Primer 保持同一套应用边界；门户会话仍会自动
 * 完成单点登录，深链参数保持不变。
 */
export default function Bioinfo() {
  const [params] = useSearchParams();

  const target = useMemo(() => {
    const tab = params.get('tab');
    const course = params.get('course');
    if (tab === 'terminal') return '/apps/bioinfo/workspace';
    if (params.has('course')) {
      if (course === 'theory' || course === 'bioinformatics-3123214') {
        return '/apps/bioinfo/courses/code/3123214';
      }
      if (course === 'lab' || course === 'bioinformatics-lab-2026') {
        return '/apps/bioinfo/courses/code/BIOINFO-LAB';
      }
      return '/apps/bioinfo/courses';
    }
    return '/apps/bioinfo/';
  }, [params]);

  useEffect(() => {
    const loginUrl = `/apps/bioinfo/api/v1/auth/login?redirect=${encodeURIComponent(target)}`;
    window.location.replace(loginUrl);
  }, [target]);

  return (
    <Flex align="center" justify="center" className="d509-app-opening">
      <Card className="d509-glass d509-app-opening-card">
        <Flex vertical align="center" gap={12}>
          <span className="d509-app-opening-icon">
            <ExperimentOutlined />
          </span>
          <Spin size="small" />
          <Typography.Text strong>正在打开生物信息实训平台</Typography.Text>
        </Flex>
      </Card>
    </Flex>
  );
}
