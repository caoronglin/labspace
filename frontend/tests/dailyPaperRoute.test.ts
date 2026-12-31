import test from 'node:test';
import assert from 'node:assert/strict';
import {readDailyRoute,updateDailyRoute} from '../src/utils/dailyPaperRoute.ts';
const day='2026-12-31';
test('paper bookmarks validate laboratory dates without rolling impossible dates',()=>{
 for(const invalid of ['2026-02-30','invalid','2027-01-01','2026-9-3'])assert.equal(readDailyRoute(new URLSearchParams({day:invalid}),day).day,day);
 assert.equal(readDailyRoute(new URLSearchParams({day:'2024-02-29'}),day).day,'2024-02-29');
});
test('a daily bookmark retains sibling-tab state and restores pagination',()=>{
 const original=new URLSearchParams('tab=daily&foo=1&foo=2');
 const next=updateDailyRoute(original,{topic:'笔记 # & A',day:'2026-12-17',page:3,pageSize:50});
 assert.deepEqual(readDailyRoute(next,day),{day:'2026-12-17',topic:'笔记 # & A',page:3,pageSize:50});
 assert.deepEqual(next.getAll('foo'),['1','2']);assert.equal(next.get('tab'),'daily');
 const reset=updateDailyRoute(next,{topic:'',page:1,pageSize:20});assert.equal(reset.toString(),'tab=daily&foo=1&foo=2&day=2026-12-17');assert.equal(original.toString(),'tab=daily&foo=1&foo=2');
});
