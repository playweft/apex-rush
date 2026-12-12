import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('all coast textures ship as WebP within the race download budget', () => {
  let total = 0;
  for (const name of ['coast', 'car', 'tree', 'asphalt', 'rocks', 'shrubs']) {
    const image = fs.readFileSync('public/coast/' + name + '.webp');
    total += image.length;
    assert.equal(image.toString('ascii', 0, 4), 'RIFF');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  }
  assert.ok(total < 3_100_000);
});
