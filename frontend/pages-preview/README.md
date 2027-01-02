# LabSpace GitHub Pages · 只读交互预览

仅发布 `frontend/pages-preview/dist`。与门户生产构建、认证、科研数据和集群完全隔离；不可将此构建作为实际业务服务使用。提供真正的门户首页、独立工作区、科研课题、实验记录/样本/版本、运营、Slurm 队列以及序列比对和相似性检索课件。Agent 面板只演示课题上下文交接，不调用模型。流程图页面可下载可在 draw.io 中编辑的合成文件，不连接实验室的 draw.io 服务。其他正式入口均明确标为未开放。地址以 `/labspace/#/` 开头，可分享、刷新与前进后退。

## 本地检查
按仓库约定安装 frontend 和 e2e 的锁定依赖（Node ≥26.13）。在仓库根目录运行：
```sh
(cd frontend && node node_modules/vite/bin/vite.js build --config pages-preview/vite.config.mjs)
node frontend/pages-preview/review.mjs
mkdir -p /tmp/labspace-pages-www
ln -s "$PWD/frontend/pages-preview/dist" /tmp/labspace-pages-www/labspace
python3 -m http.server 4617 --bind 127.0.0.1 --directory /tmp/labspace-pages-www
# 在另一个终端；可选设置 CHROMIUM_BIN 指到已安装的 Chromium/Chrome
node e2e/pages-preview.mjs
```

## 发布与回滚
GitHub Pages 的发布来源为 GitHub Actions，仅上传通过检查的静态产物。主分支更新会重新构建；无需生产身份、密钥或数据库。要回滚，revert 预览变更后重新运行工作流；停用时在 Settings → Pages 取消发布。不得使用 `public` 整目录、仓库根目录或包含用户文件的目录作为待发布产物。

首页可直接搜索示例模块和合成记录（例如“叶片” → “叶片计数表”），也可从任务摘要打开服务目录。预览的搜索建议和结果仅基于本地演示索引，不访问真实实验室或外部检索服务。
