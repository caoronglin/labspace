import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createMvuStore } from '../src/index.ts';

test('createMvuStore executes deterministic transitions and microtask Cmds', async () => {
  const seenCmds = [];
  const store = createMvuStore(
    { count: 0, synced: false },
    (m, msg) => {
      if (msg.type === 'INC') return [{ ...m, count: m.count + 1 }, { type: 'SYNC', value: m.count + 1 }];
      if (msg.type === 'SYNCED') return [{ ...m, synced: true }, null];
      return [m, null];
    },
    (cmd, dispatch) => {
      seenCmds.push(cmd);
      if (cmd.type === 'SYNC') dispatch({ type: 'SYNCED' });
    },
  );

  store.dispatch({ type: 'INC' });
  assert.equal(store.getState().count, 1);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(store.getState().synced, true);
  assert.deepEqual(seenCmds, [{ type: 'SYNC', value: 1 }]);
});

test('mvu-check CLI passes clean pure/view files and rejects fetch() leaks', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mvu-cli-'));
  const cleanFile = path.join(tmp, 'clean.ts');
  const dirtyFile = path.join(tmp, 'dirty.ts');
  fs.writeFileSync(cleanFile, 'export const update = (m) => [m, null];\n');
  fs.writeFileSync(dirtyFile, 'export const bad = () => fetch("/api/leak");\n');

  const bin = path.resolve(import.meta.dirname, '../bin/check-mvu.mjs');
  const ok = spawnSync(process.execPath, [bin, '--pure', cleanFile], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /0 violations/);

  const bad = spawnSync(process.execPath, [bin, '--pure', dirtyFile], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /must not call fetch/);

  fs.rmSync(tmp, { recursive: true, force: true });
});
