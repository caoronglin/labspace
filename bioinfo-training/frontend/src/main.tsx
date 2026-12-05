import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
import '@xterm/xterm/css/xterm.css';
import './styles.css';
import AppRoutes from './routes';
import { AuthProvider } from './app/AuthContext';
import { ConfigProviderWrapper } from './theme/tokens';

dayjs.locale('zh-cn');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProviderWrapper>
      <AntApp>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            {/* 与 vite base 保持一致：应用挂在门户同源子路径 /apps/bioinfo/ 下 */}
            <BrowserRouter basename={import.meta.env.BASE_URL}>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </QueryClientProvider>
      </AntApp>
    </ConfigProviderWrapper>
  </StrictMode>,
);
