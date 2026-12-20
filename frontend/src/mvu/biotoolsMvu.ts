/**
 * BioTools 页面严格 MVU 状态机（纯 Model + Msg + Update）。
 * 零 DOM / 零网络 / 零存储副作用，所有状态流转确定且可单测。
 */
import type {
  BioJobSnapshot,
  BioQueueMetrics,
  BioQueuePriority,
  BioToolsEngineStatus,
  BioToolsRequestSpec,
  PlotHandoffPayload,
} from '../services/biotoolsGateway';

export type BioExecMode = 'sync' | 'queue';

export interface BioToolsModel {
  group: string;
  toolId: string;
  values: Record<string, unknown>;
  file: File | null;
  busy: boolean;
  result: unknown;
  lastEngine: string;
  imageUrl: string;
  error: string;
  engineStatus: BioToolsEngineStatus | null;
  searchQuery: string;
  favorites: string[];
  recentIds: string[];
  execMode: BioExecMode;
  queuePriority: BioQueuePriority;
  queueDrawerOpen: boolean;
  queueLoading: boolean;
  queueJobs: BioJobSnapshot[];
  queueMetrics: BioQueueMetrics | null;
  activeJobId: string;
}

export type BioToolsMsg =
  | { type: 'HYDRATE_PREFS'; favorites: string[]; recentIds: string[] }
  | { type: 'SELECT_TOOL'; group: string; toolId: string; defaults: Record<string, unknown> }
  | { type: 'SET_FIELD'; name: string; value: unknown }
  | { type: 'LOAD_SAMPLE'; values: Record<string, unknown> }
  | { type: 'SET_FILE'; file: File | null }
  | { type: 'RESET'; defaults: Record<string, unknown> }
  | { type: 'SET_SEARCH'; query: string }
  | { type: 'TOGGLE_FAVORITE'; toolId: string }
  | { type: 'SET_EXEC_MODE'; mode: BioExecMode }
  | { type: 'SET_QUEUE_PRIORITY'; priority: BioQueuePriority }
  | { type: 'SUBMIT'; spec: BioToolsRequestSpec }
  | { type: 'ENQUEUE_SUBMIT'; module: string; payload: Record<string, unknown>; priority: BioQueuePriority }
  | { type: 'ENQUEUE_OK'; job: BioJobSnapshot; metrics: BioQueueMetrics }
  | { type: 'SUBMIT_JSON_OK'; data: unknown; engine?: string }
  | { type: 'SUBMIT_IMAGE_OK'; objectUrl: string; engine?: string }
  | { type: 'SUBMIT_ERR'; message: string }
  | { type: 'CHECK_ENGINE' }
  | { type: 'ENGINE_STATUS_OK'; status: BioToolsEngineStatus | null }
  | { type: 'OPEN_QUEUE_DRAWER'; open: boolean }
  | { type: 'REFRESH_QUEUE' }
  | { type: 'QUEUE_SYNCED'; jobs: BioJobSnapshot[]; metrics: BioQueueMetrics | null }
  | { type: 'CANCEL_JOB'; jobId: string }
  | { type: 'JOB_UPDATED'; job: BioJobSnapshot; metrics?: BioQueueMetrics | null }
  | { type: 'LOAD_JOB_RESULT'; jobId: string }
  | { type: 'JOB_DETAIL_OK'; job: BioJobSnapshot }
  | { type: 'HANDOFF_PLOT'; payload: PlotHandoffPayload }
  | { type: 'APPLY_GJSON_FEATURE'; feature: Record<string, unknown> };

export type BioToolsCmd =
  | { type: 'INVOKE_API'; spec: BioToolsRequestSpec }
  | { type: 'ENQUEUE_JOB'; module: string; payload: Record<string, unknown>; priority: BioQueuePriority }
  | { type: 'FETCH_QUEUE' }
  | { type: 'FETCH_JOB_DETAIL'; jobId: string }
  | { type: 'CANCEL_JOB_API'; jobId: string }
  | { type: 'PERSIST_FAVORITES'; ids: string[] }
  | { type: 'PERSIST_RECENT'; ids: string[] }
  | { type: 'PROBE_ENGINE' }
  | { type: 'NAVIGATE_PLOT'; payload: PlotHandoffPayload };

export function createBioToolsModel(
  group: string,
  toolId: string,
  defaults: Record<string, unknown>,
): BioToolsModel {
  return {
    group,
    toolId,
    values: { ...defaults },
    file: null,
    busy: false,
    result: null,
    lastEngine: '',
    imageUrl: '',
    error: '',
    engineStatus: null,
    searchQuery: '',
    favorites: [],
    recentIds: [toolId],
    execMode: 'sync',
    queuePriority: 'normal',
    queueDrawerOpen: false,
    queueLoading: false,
    queueJobs: [],
    queueMetrics: null,
    activeJobId: '',
  };
}

function upsertJob(list: BioJobSnapshot[], job: BioJobSnapshot): BioJobSnapshot[] {
  const idx = list.findIndex((j) => j.id === job.id);
  if (idx === -1) return [job, ...list].slice(0, 30);
  const next = list.slice();
  next[idx] = job;
  return next;
}

export function updateBioTools(
  model: BioToolsModel,
  msg: BioToolsMsg,
): readonly [BioToolsModel, BioToolsCmd | null] {
  switch (msg.type) {
    case 'HYDRATE_PREFS':
      return [
        {
          ...model,
          favorites: msg.favorites.slice(0, 12),
          recentIds: msg.recentIds.length ? msg.recentIds.slice(0, 8) : model.recentIds,
        },
        null,
      ];

    case 'SELECT_TOOL': {
      const nextRecent = [msg.toolId, ...model.recentIds.filter((id) => id !== msg.toolId)].slice(0, 6);
      return [
        {
          ...model,
          group: msg.group,
          toolId: msg.toolId,
          values: { ...msg.defaults },
          file: null,
          busy: false,
          result: null,
          lastEngine: '',
          imageUrl: '',
          error: '',
          recentIds: nextRecent,
        },
        { type: 'PERSIST_RECENT', ids: nextRecent },
      ];
    }

    case 'SET_FIELD':
      return [
        {
          ...model,
          values: { ...model.values, [msg.name]: msg.value },
        },
        null,
      ];

    case 'LOAD_SAMPLE':
      return [
        {
          ...model,
          values: { ...model.values, ...msg.values },
          error: '',
        },
        null,
      ];

    case 'SET_FILE':
      return [{ ...model, file: msg.file }, null];

    case 'RESET':
      return [
        {
          ...model,
          values: { ...msg.defaults },
          file: null,
          result: null,
          lastEngine: '',
          imageUrl: '',
          error: '',
        },
        null,
      ];

    case 'SET_SEARCH':
      return [{ ...model, searchQuery: msg.query }, null];

    case 'TOGGLE_FAVORITE': {
      const exists = model.favorites.includes(msg.toolId);
      const nextFavs = exists
        ? model.favorites.filter((id) => id !== msg.toolId)
        : [msg.toolId, ...model.favorites].slice(0, 12);
      return [
        { ...model, favorites: nextFavs },
        { type: 'PERSIST_FAVORITES', ids: nextFavs },
      ];
    }

    case 'SET_EXEC_MODE':
      return [{ ...model, execMode: msg.mode }, null];

    case 'SET_QUEUE_PRIORITY':
      return [{ ...model, queuePriority: msg.priority }, null];

    case 'SUBMIT':
      if (model.busy) return [model, null];
      return [
        {
          ...model,
          busy: true,
          error: '',
          result: null,
          lastEngine: '',
          imageUrl: '',
        },
        { type: 'INVOKE_API', spec: msg.spec },
      ];

    case 'ENQUEUE_SUBMIT':
      if (model.busy) return [model, null];
      return [
        {
          ...model,
          busy: true,
          error: '',
        },
        {
          type: 'ENQUEUE_JOB',
          module: msg.module,
          payload: msg.payload,
          priority: msg.priority,
        },
      ];

    case 'ENQUEUE_OK':
      return [
        {
          ...model,
          busy: false,
          error: '',
          activeJobId: msg.job.id,
          queueDrawerOpen: true,
          queueJobs: upsertJob(model.queueJobs, msg.job),
          queueMetrics: msg.metrics,
        },
        null,
      ];

    case 'SUBMIT_JSON_OK':
      return [
        {
          ...model,
          busy: false,
          result: msg.data,
          lastEngine: msg.engine ?? '',
          error: '',
        },
        null,
      ];

    case 'SUBMIT_IMAGE_OK':
      return [
        {
          ...model,
          busy: false,
          imageUrl: msg.objectUrl,
          lastEngine: msg.engine ?? '',
          error: '',
        },
        null,
      ];

    case 'SUBMIT_ERR':
      return [{ ...model, busy: false, queueLoading: false, error: msg.message }, null];

    case 'CHECK_ENGINE':
      return [model, { type: 'PROBE_ENGINE' }];

    case 'ENGINE_STATUS_OK':
      return [
        {
          ...model,
          engineStatus: msg.status,
          queueMetrics: msg.status?.queue ?? model.queueMetrics,
        },
        null,
      ];

    case 'OPEN_QUEUE_DRAWER':
      return [
        { ...model, queueDrawerOpen: msg.open, queueLoading: msg.open ? true : model.queueLoading },
        msg.open ? { type: 'FETCH_QUEUE' } : null,
      ];

    case 'REFRESH_QUEUE':
      return [{ ...model, queueLoading: true }, { type: 'FETCH_QUEUE' }];

    case 'QUEUE_SYNCED':
      return [
        {
          ...model,
          queueLoading: false,
          queueJobs: msg.jobs,
          queueMetrics: msg.metrics ?? model.queueMetrics,
        },
        null,
      ];

    case 'CANCEL_JOB':
      return [model, { type: 'CANCEL_JOB_API', jobId: msg.jobId }];

    case 'JOB_UPDATED':
      return [
        {
          ...model,
          queueJobs: upsertJob(model.queueJobs, msg.job),
          queueMetrics: msg.metrics ?? model.queueMetrics,
        },
        null,
      ];

    case 'LOAD_JOB_RESULT':
      return [{ ...model, busy: true, error: '' }, { type: 'FETCH_JOB_DETAIL', jobId: msg.jobId }];

    case 'JOB_DETAIL_OK':
      return [
        {
          ...model,
          busy: false,
          activeJobId: msg.job.id,
          queueJobs: upsertJob(model.queueJobs, msg.job),
          result: msg.job.result ?? model.result,
          lastEngine: 'labgo-golang',
          imageUrl: '',
          error: msg.job.status === 'failed' ? msg.job.error || '队列任务执行失败' : '',
          queueDrawerOpen: msg.job.status === 'completed' ? false : model.queueDrawerOpen,
        },
        null,
      ];

    case 'HANDOFF_PLOT':
      return [model, { type: 'NAVIGATE_PLOT', payload: msg.payload }];

    case 'APPLY_GJSON_FEATURE': {
      if (!model.result || typeof model.result !== 'object') return [model, null];
      const cur = model.result as Record<string, unknown>;
      const targetKey = cur.gjson ? 'gjson' : cur.product_gjson ? 'product_gjson' : '';
      if (!targetKey) return [model, null];
      const rec = cur[targetKey] as Record<string, unknown>;
      const existing = Array.isArray(rec.features) ? rec.features : [];
      const nextRec = { ...rec, features: [...existing, msg.feature] };
      return [{ ...model, result: { ...cur, [targetKey]: nextRec } }, null];
    }

    default:
      return [model, null];
  }
}
