import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the Playweft library icon stays within 10 KiB', () => {
  const manifest = new URL('../public/playweft.json', import.meta.url);
  const [icon] = JSON.parse(fs.readFileSync(manifest, 'utf8')).icons;
  const image = fs.readFileSync(new URL(icon.src, manifest));
  assert.equal(icon.type, 'image/avif');
  assert.equal(image.toString('ascii', 4, 12), 'ftypavif');
  assert.ok(image.length <= 10 * 1024, `Icon is ${image.length} bytes`);
});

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
