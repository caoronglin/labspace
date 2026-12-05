import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.BIOINFO_API_TARGET ?? 'http://127.0.0.1:8100';
const terminalTarget = process.env.BIOINFO_TERMINAL_TARGET ?? 'http://127.0.0.1:8101';

// 平台以门户子路径形式对外提供服务，浏览器不再直连 8102 端口；
// base 决定构建产物 assets 与 dev/preview 的访问前缀。
const BASE_PATH = '/apps/bioinfo/';

export default defineConfig({
  base: BASE_PATH,
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5175,
    proxy: {
      // 开发态请求带 base 前缀，代理匹配基于原始 URL，需带前缀转发并由代理目标剥掉前缀
      // （rewrite 去掉前缀后转发给本地后端，保持后端路由不变）。
      [`${BASE_PATH}api/v1/terminal`]: {
        target: terminalTarget,
        changeOrigin: true,
        rewrite: (p: string) => p.replace(BASE_PATH, ''),
      },
      [`${BASE_PATH}ws/v1/terminal`]: {
        target: terminalTarget,
        changeOrigin: true,
        ws: true,
        rewrite: (p: string) => p.replace(BASE_PATH, ''),
      },
      [`${BASE_PATH}api`]: {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (p: string) => p.replace(BASE_PATH, ''),
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/@xterm')) return 'terminal-vendor';
          if (id.includes('node_modules/@tanstack')) return 'query-vendor';
          if (
            id.includes('node_modules/react-dom') ||
            id.includes('node_modules/react-router') ||
            id.includes('node_modules/react/')
          )
            return 'react-vendor';
          return undefined;
        },
      },
    },
  },
});
