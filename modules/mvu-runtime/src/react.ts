import { useCallback, useEffect, useRef, useState } from 'react';
import type { CmdRunner, Dispatch, InitFn, Updater } from './index';

export type { CmdRunner, Dispatch, InitFn, Updater };

export function useMvu<Model, Msg, Cmd>(
  init: InitFn<Model, Cmd>,
  update: Updater<Model, Msg, Cmd>,
  runCmd: CmdRunner<Cmd, Msg>,
): readonly [Model, Dispatch<Msg>] {
  const initPairRef = useRef<readonly [Model, Cmd | null] | null>(null);
  if (initPairRef.current === null) {
    const raw = init();
    initPairRef.current =
      Array.isArray(raw) && raw.length === 2
        ? (raw as readonly [Model, Cmd | null])
        : ([raw as Model, null] as const);
  }

  const [model, setModel] = useState<Model>(() => initPairRef.current![0]);
  const modelRef = useRef<Model>(model);
  modelRef.current = model;

  const updateRef = useRef(update);
  updateRef.current = update;

  const runCmdRef = useRef(runCmd);
  runCmdRef.current = runCmd;

  const dispatch: Dispatch<Msg> = useCallback((msg: Msg) => {
    const [next, cmd] = updateRef.current(modelRef.current, msg);
    modelRef.current = next;
    setModel(next);
    if (cmd !== null) {
      queueMicrotask(() => {
        void runCmdRef.current(cmd, dispatch);
      });
    }
  }, []);

  useEffect(() => {
    const initCmd = initPairRef.current?.[1] ?? null;
    if (initCmd !== null) {
      void runCmdRef.current(initCmd, dispatch);
    }
  }, [dispatch]);

  return [model, dispatch] as const;
}
