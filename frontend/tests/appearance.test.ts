import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appearanceKey,normalizeAppearance,safeImage,mixPageTint} from '../src/theme/appearance.ts';
import {contrastRatio} from '../src/theme/contrast.ts';
test('account preferences never collide and image is limited to raster data',()=>{
 assert.notEqual(appearanceKey(''),appearanceKey('guest'));
 assert.notEqual(appearanceKey('u1'),appearanceKey('u2'));
 assert.equal(normalizeAppearance({primary:'red',fontSize:30,image:'https://example.invalid/a.png'}).image,null);
 assert.equal(normalizeAppearance({font:'honor',fontSize:16}).fontSize,16);
 assert.equal(safeImage('data:image/svg+xml;base64,AAAA'),false);
 assert.equal(safeImage('data:image/png;base64,AAAA'),true);
 assert.equal(safeImage('data:image/png;base64,'+'A'.repeat(900001)),false);
});
test('extreme custom page tint keeps readable light and dark text',()=>{
 for(const pref of ['#000000','#ffffff','#ffff00']){
  assert.ok(contrastRatio(mixPageTint(pref,false),'#182333')>=4.5);
  assert.ok(contrastRatio(mixPageTint(pref,true),'#f8fafc')>=4.5);
 }
});
