import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legacyDestination,resolveWorkspaceAlias } from '../src/routes/legacyDestination.ts';
import { readSearchRoute } from '../src/utils/searchRoute.ts';

test('legacy deep links retain context, fragment, duplicate keys and canonical mode',()=>{
 const url = new URL(legacyDestination('/translate?mode=text','?mode=pdf&tag=a&tag=b&q=%E9%97%AE','#details'),'https://fixture.invalid');
 assert.equal(url.pathname,'/translate'); assert.equal(url.searchParams.get('mode'),'text');
 assert.deepEqual(url.searchParams.getAll('tag'),['a','b']); assert.equal(url.searchParams.get('q'),'问'); assert.equal(url.hash,'#details');
 assert.equal(legacyDestination('/','', ''),'/');
});
test('nested legacy deep links resolve to one canonical workspace',()=>{
 const out=resolveWorkspaceAlias('/tools/','?tool=genomes&ref=A&ref=B','#details');
 assert.equal(out?.href,'/genome-browser?ref=A&ref=B&tab=reference#details');
 assert.equal(resolveWorkspaceAlias('/translation','?mode=pdf')?.href,'/translate?mode=text');
 assert.equal(resolveWorkspaceAlias('/files','?dir=A'),null);
});
test('copied search URLs are bounded to service limits',()=>{
 assert.deepEqual(readSearchRoute(new URLSearchParams('q=+report+&scope=local&page=2&pageSize=20')),{keyword:'report',category:'general',scope:'local',page:2,pageSize:20});
 for(const page of ['-1','Infinity','1.5','abc']) assert.equal(readSearchRoute(new URLSearchParams({page})).page,1);
 assert.equal(readSearchRoute(new URLSearchParams('pageSize=777')).pageSize,100);
});
