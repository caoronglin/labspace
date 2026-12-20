import test from 'node:test';
import assert from 'node:assert/strict';
import {
  genomeBrowserUpdate,
  initialGenomeBrowserModel,
  parseBpExpression,
  parseLocusQuery,
  type TrackLayer,
} from '../src/mvu/genomeBrowserMvu.ts';

function fakeTrack(id: string, name: string): TrackLayer {
  return {
    id,
    name,
    format: 'gff3',
    trackKind: 'feature',
    visible: true,
    result: {
      format: 'gff3',
      chroms: ['Chr06'],
      chromLengths: { Chr06: 31_248_787 },
      featureCount: 1,
      features: [],
    } as unknown as TrackLayer['result'],
  };
}

test('parseBpExpression handles bp/kb/Mb/comma and rejects invalid strings', () => {
  assert.equal(parseBpExpression('10,380,000'), 10_380_000);
  assert.equal(parseBpExpression('10.38Mb'), 10_380_000);
  assert.equal(parseBpExpression('500kb'), 500_000);
  assert.equal(parseBpExpression('9.2M'), 9_200_000);
  assert.equal(parseBpExpression(''), null);
  assert.equal(parseBpExpression('abc'), null);
  assert.equal(parseBpExpression('-100'), null);
});

test('parseLocusQuery parses range and single-site coordinates', () => {
  assert.deepEqual(parseLocusQuery('Chr06:9.2Mb-11.5Mb', 'Chr01'), {
    kind: 'range',
    chrom: 'Chr06',
    start: 9_200_000,
    end: 11_500_000,
  });
  assert.deepEqual(parseLocusQuery('Chr06:10.38Mb', 'Chr01'), {
    kind: 'site',
    chrom: 'Chr06',
    pos: 10_380_000,
  });
  assert.deepEqual(parseLocusQuery('500kb-200kb', 'Chr03'), {
    kind: 'range',
    chrom: 'Chr03',
    start: 200_000,
    end: 500_000,
  });
  assert.equal(parseLocusQuery('invalid-query', 'Chr01'), null);
});

test('track stack lifecycle: ADD_TRACK -> TOGGLE -> MOVE -> REMOVE', () => {
  let m = initialGenomeBrowserModel();
  m = genomeBrowserUpdate(m, { type: 'ADD_TRACK', track: fakeTrack('t1', 'Genes') });
  m = genomeBrowserUpdate(m, { type: 'ADD_TRACK', track: fakeTrack('t2', 'Repeats') });
  assert.deepEqual(
    m.tracks.map((t) => t.id),
    ['t1', 't2'],
  );

  m = genomeBrowserUpdate(m, { type: 'TOGGLE_TRACK', id: 't1' });
  assert.equal(m.tracks[0].visible, false);

  m = genomeBrowserUpdate(m, { type: 'MOVE_TRACK', id: 't2', direction: -1 });
  assert.deepEqual(
    m.tracks.map((t) => t.id),
    ['t2', 't1'],
  );

  m = genomeBrowserUpdate(m, { type: 'REMOVE_TRACK', id: 't2' });
  assert.deepEqual(
    m.tracks.map((t) => t.id),
    ['t1'],
  );
});

test('JUMP_TO_SITE and bookmark management preserve immutability', () => {
  let m = initialGenomeBrowserModel();
  m = genomeBrowserUpdate(m, { type: 'ADD_TRACK', track: fakeTrack('t1', 'Genes') });
  m = genomeBrowserUpdate(m, {
    type: 'JUMP_TO_SITE',
    chrom: 'Chr06',
    pos: 10_000_000,
    flankKb: 500,
    label: 'Pi9_SNP',
  });
  assert.equal(m.selectedChrom, 'Chr06');
  assert.equal(m.pinnedSite?.pos, 10_000_000);
  assert.equal(m.viewStart, 9_500_000);
  assert.equal(m.viewEnd, 10_500_000);

  m = genomeBrowserUpdate(m, {
    type: 'ADD_BOOKMARK',
    bookmark: { id: 'b1', label: 'Pi9', chrom: 'Chr06', start: 9_500_000, end: 10_500_000, pos: 10_000_000 },
  });
  assert.equal(m.bookmarks.length, 1);
  m = genomeBrowserUpdate(m, { type: 'REMOVE_BOOKMARK', id: 'b1' });
  assert.equal(m.bookmarks.length, 0);
});
