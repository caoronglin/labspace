import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';

// 显式声明插件数组类型：Vite 8 + plugin-react 6 的联合类型在
// tsconfig.node.json 的 strict 模式下会触发 TS2321「Excessive stack depth」。
// 这里把数组提成常量并标注类型，让类型检查止步于此。
const plugins: PluginOption[] = [react()];

export default defineConfig({
  plugins,
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8088',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // 首屏 gzip 预算由生产构建浏览器回归检查，按真实路由依赖拆分。
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        // Rolldown requires strict execution ordering when a group intentionally
        // leaves its dependencies in other chunks.
        strictExecutionOrder: true,
        // Rolldown（Vite 8）按「哪些入口真正用到」拆分第三方库：
        // 首屏只下载 index 实际引用的 antd 模块，路由页面的组件各自按需加载。
        codeSplitting: {
          groups: [
            { name:'vendor-conversation', test:/node_modules[\\/]@ant-design[\\/](x|x-markdown|x-sdk)[\\/]/,includeDependenciesRecursively:false },
          ],
        },
      },
    },
  },
});
