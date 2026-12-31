import { useEffect } from 'react';
import { Card, Flex, Spin, Typography } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';

/**
 * /primer 入口：把站内导航统一落到 Primer3 Workbench。
 *
 * Primer 是独立同源应用（/apps/primer/），不走门户 React 路由；
 * 这里只做一次跳转，浏览器后退仍能回到门户。
 */
export default function PrimerEntry() {
  useEffect(() => {
    window.location.replace('/apps/primer/');
  }, []);

  return (
    <Flex align="center" justify="center" style={{ minHeight: '56vh' }}>
      <Card size="small" style={{ minWidth: 280 }}>
        <Flex vertical align="center" gap={10} style={{ padding: '14px 8px' }}>
          <ExperimentOutlined style={{ fontSize: 26, color: 'var(--ant-color-primary)' }} />
          <Spin size="small" />
          <Typography.Text type="secondary">正在打开引物设计工作台…</Typography.Text>
        </Flex>
      </Card>
    </Flex>
  );
}
