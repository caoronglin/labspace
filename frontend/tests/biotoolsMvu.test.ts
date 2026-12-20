import test from 'node:test';
import assert from 'node:assert/strict';
import { createBioToolsModel, updateBioTools } from '../src/mvu/biotoolsMvu.ts';

test('createBioToolsModel initializes clean defaults', () => {
  const m = createBioToolsModel('TBtools 基因组', 'tbtools_fasta_stats', { fasta: '' });
  assert.equal(m.group, 'TBtools 基因组');
  assert.equal(m.toolId, 'tbtools_fasta_stats');
  assert.equal(m.execMode, 'sync');
  assert.equal(m.queuePriority, 'normal');
  assert.deepEqual(m.favorites, []);
  assert.deepEqual(m.recentIds, ['tbtools_fasta_stats']);
});

test('TOGGLE_FAVORITE toggles and emits PERSIST_FAVORITES cmd', () => {
  const m0 = createBioToolsModel('TBtools 基因组', 'tbtools_fasta_stats', {});
  const [m1, cmd1] = updateBioTools(m0, { type: 'TOGGLE_FAVORITE', toolId: 'tbtools_mcscanx' });
  assert.deepEqual(m1.favorites, ['tbtools_mcscanx']);
  assert.deepEqual(cmd1, { type: 'PERSIST_FAVORITES', ids: ['tbtools_mcscanx'] });

  const [m2, cmd2] = updateBioTools(m1, { type: 'TOGGLE_FAVORITE', toolId: 'tbtools_mcscanx' });
  assert.deepEqual(m2.favorites, []);
  assert.deepEqual(cmd2, { type: 'PERSIST_FAVORITES', ids: [] });
});

test('SELECT_TOOL records deduplicated recentIds and emits PERSIST_RECENT', () => {
  const m0 = createBioToolsModel('TBtools 基因组', 'tool_a', {});
  const [m1, cmd1] = updateBioTools(m0, {
    type: 'SELECT_TOOL',
    group: '分子克隆与图谱',
    toolId: 'tool_b',
    defaults: { seq: 'ATGC' },
  });
  assert.equal(m1.toolId, 'tool_b');
  assert.deepEqual(m1.recentIds, ['tool_b', 'tool_a']);
  assert.deepEqual(cmd1, { type: 'PERSIST_RECENT', ids: ['tool_b', 'tool_a'] });
});

test('Performance Queue lifecycle: ENQUEUE_SUBMIT -> ENQUEUE_OK -> JOB_DETAIL_OK', () => {
  const m0 = createBioToolsModel('TBtools 基因组', 'tbtools_fasta_stats', { fasta: '>a\nATGC\n' });
  const [m1, cmd1] = updateBioTools(m0, {
    type: 'ENQUEUE_SUBMIT',
    module: '/api/biotools/tbtools/fasta-stats',
    payload: { fasta: '>a\nATGC\n' },
    priority: 'high',
  });
  assert.equal(m1.busy, true);
  assert.equal(cmd1?.type, 'ENQUEUE_JOB');

  const fakeMetrics = {
    workers: 4,
    max_queue_size: 128,
    queued: 1,
    running: 0,
    submitted: 1,
    completed: 0,
    failed: 0,
    canceled: 0,
    rejected: 0,
    avg_elapsed_ms: 0,
    p95_elapsed_ms: 0,
  };
  const [m2, cmd2] = updateBioTools(m1, {
    type: 'ENQUEUE_OK',
    job: {
      id: 'job_001',
      module: 'tbtools/fasta-stats',
      owner_id: 'alice',
      priority: 'high',
      status: 'queued',
      created_at: '2026-12-18T00:00:00Z',
    },
    metrics: fakeMetrics,
  });
  assert.equal(m2.busy, false);
  assert.equal(m2.queueDrawerOpen, true);
  assert.equal(m2.activeJobId, 'job_001');
  assert.equal(m2.queueJobs.length, 1);
  assert.equal(cmd2, null);

  const [m3] = updateBioTools(m2, {
    type: 'JOB_DETAIL_OK',
    job: {
      id: 'job_001',
      module: 'tbtools/fasta-stats',
      owner_id: 'alice',
      priority: 'high',
      status: 'completed',
      created_at: '2026-12-18T00:00:00Z',
      elapsed_ms: 1.2,
      result: { engine: 'labgo-golang', n50: 4 },
    },
  });
  assert.equal(m3.queueDrawerOpen, false);
  assert.equal(m3.lastEngine, 'labgo-golang');
  assert.deepEqual(m3.result, { engine: 'labgo-golang', n50: 4 });
});

test('APPLY_GJSON_FEATURE appends feature immutably without mutating original state', () => {
  const m0 = createBioToolsModel('分子克隆与图谱', 'cloning_gjson_editor', {});
  const [m1] = updateBioTools(m0, {
    type: 'SUBMIT_JSON_OK',
    engine: 'labgo-golang',
    data: { gjson: { name: 'pLab', features: [{ id: 'f1', name: 'Ori' }] } },
  });
  const [m2] = updateBioTools(m1, {
    type: 'APPLY_GJSON_FEATURE',
    feature: { id: 'sg1', name: 'sgRNA_1' },
  });
  const f1 = ((m1.result as Record<string, unknown>).gjson as { features: unknown[] }).features;
  const f2 = ((m2.result as Record<string, unknown>).gjson as { features: unknown[] }).features;
  assert.equal(f1.length, 1);
  assert.equal(f2.length, 2);
});
