/**
 * PlotStudio 前后端隔离网关（Anti-Corruption Layer）。
 * 统一封装绘图渲染接口与跨模块 handoff 消费，避免 View 直接接触底层传输细节。
 */
import { plotApi } from './api';
import { consumePlotHandoff } from './biotoolsGateway';

export const plotGateway = {
  meta: () => plotApi.meta(),
  jobs: () => plotApi.jobs(),
  job: (id: string) => plotApi.job(id),
  create: (body: Parameters<typeof plotApi.create>[0]) => plotApi.create(body),
  cancel: (id: string) => plotApi.cancel(id),
  remove: (id: string) => plotApi.remove(id),
  fileUrl: (id: string, path: string, download?: boolean) => plotApi.fileUrl(id, path, download),
  fetchLog: async (id: string): Promise<string> => (await plotApi.log(id)) || '（日志为空）',
  consumeHandoff: () => consumePlotHandoff(),
};
