/**
 * 通用 MVU（Model-View-Update）前端运行时。
 *
 * 严格分层约束：
 *   1. Model：不可变状态快照，仅作为 View 的输入。
 *   2. Msg：  可辨识联合事件，由 View 交互或异步 Cmd 回调派发。
 *   3. Update：纯函数 (model, msg) => [nextModel, cmd]，严禁任何 I/O、fetch、storage 或定时器。
 *   4. Cmd：  副作用意图描述，仅由外层 runCmd 解释器调用隔离的 Service Gateway 执行。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export type Dispatch<Msg> = (msg: Msg) => void;
export type UpdateFn<Model, Msg, Cmd> = (model: Model, msg: Msg) => readonly [Model, Cmd | null];
export type CmdRunner<Cmd, Msg> = (cmd: Cmd, dispatch: Dispatch<Msg>) => void | Promise<void>;

export function useMvu<Model, Msg, Cmd>(
  initialModel: Model | (() => Model),
  update: UpdateFn<Model, Msg, Cmd>,
  runCmd: CmdRunner<Cmd, Msg>,
): readonly [Model, Dispatch<Msg>] {
  const [model, setModel] = useState<Model>(initialModel);
  const modelRef = useRef<Model>(model);
  modelRef.current = model;

  const updateRef = useRef(update);
  updateRef.current = update;

  const runnerRef = useRef(runCmd);
  runnerRef.current = runCmd;

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const dispatch = useCallback<Dispatch<Msg>>((msg: Msg) => {
    if (!mountedRef.current) return;
    const [nextModel, cmd] = updateRef.current(modelRef.current, msg);
    modelRef.current = nextModel;
    setModel(nextModel);
    if (cmd !== null) {
      queueMicrotask(() => {
        if (!mountedRef.current) return;
        void runnerRef.current(cmd, dispatch);
      });
    }
  }, []);

  return [model, dispatch] as const;
}
