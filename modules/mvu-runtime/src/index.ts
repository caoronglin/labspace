export type Dispatch<Msg> = (msg: Msg) => void;
export type CmdRunner<Cmd, Msg> = (cmd: Cmd, dispatch: Dispatch<Msg>) => void | Promise<void>;
export type Updater<Model, Msg, Cmd> = (model: Model, msg: Msg) => readonly [Model, Cmd | null];
export type InitFn<Model, Cmd> = () => Model | readonly [Model, Cmd | null];

/**
 * Headless deterministic MVU store (zero React dependency, ideal for tests, CLIs, and workers).
 */
export function createMvuStore<Model, Msg, Cmd>(
  initial: Model,
  update: Updater<Model, Msg, Cmd>,
  runCmd?: CmdRunner<Cmd, Msg>,
) {
  let state = initial;
  const listeners = new Set<(m: Model) => void>();

  const dispatch: Dispatch<Msg> = (msg) => {
    const [next, cmd] = update(state, msg);
    state = next;
    for (const fn of listeners) fn(state);
    if (cmd !== null && runCmd) {
      queueMicrotask(() => {
        void runCmd(cmd, dispatch);
      });
    }
  };

  return {
    getState: () => state,
    dispatch,
    subscribe(fn: (m: Model) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
