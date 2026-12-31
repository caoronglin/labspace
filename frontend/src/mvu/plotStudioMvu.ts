/**
 * PlotStudio 严格 MVU 状态机（纯 Model + Msg + Update）。
 * 将原页面 17 个散落 useState 与 2 个 ref 收敛为单一不可变状态树，
 * 零网络 I/O、零 DOM/Storage 访问、100% 确定性可单测。
 */
import type { PlotChart, PlotSample } from '../services/api';
import { columnKey,defaultParams } from '../components/plot/plotParams';
import { parseTable } from '../components/plot/plotTable';

export interface PlotStudioModel {
  chartId: string;
  title: string;
  dataText: string;
  sampleId?: string;
  values: Record<string, unknown>;
  palette: string;
  width: number;
  height: number;
  customColors: string[];
  jobId?: string;
  tab: string;
  logOpen: boolean;
  logText: string;
  apiOpen: boolean;
  dataOpen: boolean;
  activePreset?: string;
  handoffLoaded: boolean;
  pendingHandoff: { chart: string; data: string } | null;
}

export type PlotStudioMsg =
  | { type: 'APPLY_URL_COLORS'; colors: string[]; palette?: string }
  | { type: 'APPLY_HANDOFF'; title: string; chart: string; data: string }
  | { type: 'HYDRATE_HANDOFF_PARAMS'; charts: PlotChart[] }
  | { type: 'PICK_CHART'; id: string; charts: PlotChart[] }
  | { type: 'LOAD_SAMPLE' | 'INITIAL_SAMPLE'; sample: PlotSample; charts: PlotChart[]; presetKey?: string }
  | { type: 'SET_TITLE'; title: string }
  | { type: 'SET_DATA'; dataText: string; chart?: PlotChart }
  | { type: 'CLEAR_SAMPLE' }
  | { type: 'SET_PARAM'; key: string; value: unknown }
  | { type: 'SET_PALETTE'; palette: string }
  | { type: 'SET_SIZE'; width: number; height: number }
  | { type: 'CLEAR_CUSTOM_COLORS' }
  | { type: 'SET_TAB'; tab: string }
  | { type: 'JOB_CREATED'; jobId: string }
  | { type: 'SELECT_JOB'; jobId: string }
  | { type: 'JOB_REMOVED'; jobId: string }
  | { type: 'OPEN_LOG'; jobId: string }
  | { type: 'LOG_LOADED'; text: string }
  | { type: 'CLOSE_LOG' }
  | { type: 'SET_API_OPEN'; open: boolean }
  | { type: 'SET_DATA_OPEN'; open: boolean };

export type PlotStudioCmd = { type: 'FETCH_LOG'; jobId: string };

export function createPlotStudioModel(): PlotStudioModel {
  return {
    chartId: 'bar',
    title: '未命名图',
    dataText: '',
    sampleId: undefined,
    values: {},
    palette: 'npg',
    width: 7.2,
    height: 4.8,
    customColors: [],
    jobId: undefined,
    tab: 'preview',
    logOpen: false,
    logText: '',
    apiOpen: false,
    dataOpen: false,
    activePreset: undefined,
    handoffLoaded: false,
    pendingHandoff: null,
  };
}

export function updatePlotStudio(
  model: PlotStudioModel,
  msg: PlotStudioMsg,
): readonly [PlotStudioModel, PlotStudioCmd | null] {
  switch (msg.type) {
    case 'APPLY_URL_COLORS':
      return [
        {
          ...model,
          customColors: msg.colors.length ? [...msg.colors] : model.customColors,
          palette: msg.palette || model.palette,
        },
        null,
      ];

    case 'APPLY_HANDOFF':
      return [
        {
          ...model,
          chartId: msg.chart,
          title: msg.title ? `${msg.title} · 联动图` : '生信联动图',
          dataText: msg.chart==='tree'?'':msg.data,
          sampleId: undefined,
          activePreset: undefined,
          tab: 'preview',
          handoffLoaded: true,
          pendingHandoff: { chart: msg.chart, data: msg.data },
        },
        null,
      ];

    case 'HYDRATE_HANDOFF_PARAMS': {
      if (!model.pendingHandoff || !msg.charts.length) return [model, null];
      const meta = msg.charts.find((c) => c.id === model.pendingHandoff?.chart);
      return [
        {
          ...model,
          values: {...defaultParams(meta,model.pendingHandoff.chart==='tree'?'':model.pendingHandoff.data),...(model.pendingHandoff.chart==='tree'?{newick:model.pendingHandoff.data}:{})},
          pendingHandoff: null,
        },
        null,
      ];
    }

    case 'PICK_CHART': {
      const next = msg.charts.find((c) => c.id === msg.id);
      return [
        {
          ...model,
          chartId: msg.id,
          values: defaultParams(next, model.dataText),
          sampleId: undefined,
          activePreset: undefined,
        },
        null,
      ];
    }

    case 'INITIAL_SAMPLE':
    case 'LOAD_SAMPLE': {
      if (msg.type === 'INITIAL_SAMPLE' && (model.handoffLoaded || model.dataText)) return [model,null];
      const next = msg.charts.find((c) => c.id === msg.sample.chart);
      return [
        {
          ...model,
          sampleId: msg.sample.id,
          chartId: msg.sample.chart,
          title: msg.sample.name,
          dataText: msg.sample.data ?? '',
          values: { ...defaultParams(next), ...(msg.sample.params ?? {}),...(msg.sample.newick?{newick:msg.sample.newick}:{}) },
          tab: 'preview',
          activePreset: msg.presetKey,
        },
        null,
      ];
    }

    case 'SET_TITLE':
      return [{ ...model, title: msg.title }, null];

    case 'SET_DATA': {
      if(msg.chart?.id==='tree')return [{...model,dataText:'',values:{...model.values,newick:msg.dataText},sampleId:undefined},null];
      const headers=parseTable(msg.dataText,0).headers;
      const inferred=defaultParams(msg.chart,msg.dataText);
      const values={...model.values};
      for(const spec of msg.chart?.params||[]) {
        if(spec.type==='text'&&columnKey(spec.key)&&!headers.includes(String(values[spec.key]||'')))values[spec.key]=inferred[spec.key];
      }
      return [{...model,dataText:msg.dataText,values,sampleId:undefined,activePreset:undefined},null];
    }

    case 'CLEAR_SAMPLE':
      return [{ ...model, sampleId: undefined }, null];

    case 'SET_PARAM':
      return [
        {
          ...model,
          values: { ...model.values, [msg.key]: msg.value },
          activePreset: undefined,
        },
        null,
      ];

    case 'SET_PALETTE':
      return [{ ...model, palette: msg.palette, activePreset: undefined }, null];

    case 'SET_SIZE':
      return [{ ...model, width: msg.width, height: msg.height }, null];

    case 'CLEAR_CUSTOM_COLORS':
      return [{ ...model, customColors: [] }, null];

    case 'SET_TAB':
      return [{ ...model, tab: msg.tab }, null];

    case 'JOB_CREATED':
    case 'SELECT_JOB':
      return [{ ...model, jobId: msg.jobId, tab: 'server' }, null];

    case 'JOB_REMOVED':
      return [
        {
          ...model,
          jobId: model.jobId === msg.jobId ? undefined : model.jobId,
        },
        null,
      ];

    case 'OPEN_LOG':
      return [{ ...model, logOpen: true, logText: '加载中…' }, { type: 'FETCH_LOG', jobId: msg.jobId }];

    case 'LOG_LOADED':
      return [{ ...model, logText: msg.text }, null];

    case 'CLOSE_LOG':
      return [{ ...model, logOpen: false }, null];

    case 'SET_API_OPEN':
      return [{ ...model, apiOpen: msg.open }, null];

    case 'SET_DATA_OPEN':
      return [{ ...model, dataOpen: msg.open }, null];

    default:
      return [model, null];
  }
}
