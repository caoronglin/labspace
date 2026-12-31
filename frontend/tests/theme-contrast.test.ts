import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, readableBrand, isHexColor } from '../src/theme/contrast.ts';

test('brand preferences preserve a readable action and link in both color modes', () => {
  for (const color of ['#ffffff','#000000','#ffff00','#123456','#2b5ce6','#ff33aa','invalid']) {
    for (const surface of ['#ffffff','#202d3b']) {
      const generated = readableBrand(color, surface);
      assert.ok(isHexColor(generated));
      assert.ok(contrastRatio(generated, surface) >= 4.5, [color,surface,generated].join(' '));
    }
  }
  assert.equal(contrastRatio('#ffffff','#000000'),21);
  assert.equal(readableBrand('#123456','#ffffff'),'#123456');
});
