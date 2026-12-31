import {strict as assert} from 'node:assert';
import test from 'node:test';
import {runPairwiseDP} from '../src/data/pairwise.ts';

test('NW and SW matrix uses exact same recurrence and traceback as the calculator',()=>{
 const nw=runPairwiseDP('TTACGTAA','ACGT','global',2,-1,-2);
 const sw=runPairwiseDP('TTACGTAA','ACGT','local',2,-1,-2);
 assert.equal(nw.score,0);assert.equal(sw.score,8);
 assert.equal(nw.matrix[8][4],nw.score);assert.deepEqual(nw.path[0],[8,4]);assert.deepEqual(nw.path.at(-1),[0,0]);
 assert.deepEqual(sw.path[0],sw.optimum);const [i,j]=sw.path.at(-1)!;assert.equal(sw.matrix[i][j],0);
 assert.equal(sw.alignedA,'ACGT');assert.equal(sw.alignedB,'ACGT');
 for(const r of [nw,sw]){
  const aligned=[...r.alignedA].reduce((n,a,i)=>n+(a==='-'||r.alignedB[i]==='-'?-2:a===r.alignedB[i]?2:-1),0);
  assert.equal(aligned,r.score);
 }
 assert.equal(runPairwiseDP('AC','','global',2,-1,-2).score,-4);
 assert.equal(runPairwiseDP('AAAA','CCCC','local',2,-1,-2).score,0);
 assert.deepEqual(runPairwiseDP('AAAA','CCCC','local',2,-1,-2).optimum,[0,0]);
});
