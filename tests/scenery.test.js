import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three/webgpu';
import { createTrack } from '../src/track.js';
import { bodywork } from '../src/cars.js';
import { buildCoast } from '../src/scenery.js';

const track = createTrack();
function finiteAttributes(geometry) {
  for (const name of ['position', 'uv', 'normal'])
    assert.ok(geometry.attributes[name].array.every(Number.isFinite), name);
}
test('GT has a sculpted, UV-mapped rear, full body and separate lights', () => {
  const parts = bodywork();
  for (const geometry of Object.values(parts)) {
    finiteAttributes(geometry);
    geometry.computeBoundingBox();
  }
  const rear = parts.rear.boundingBox.getSize(new T.Vector3());
  assert.ok(rear.x >= 1.9 && rear.z > 0.21);
  assert.ok(parts.paint.boundingBox.max.z > 1.9);
  assert.ok(parts.paint.boundingBox.max.y > 1.1);
});

test('coast sectors meet without gaps, wrap across the finish, and keep the lane clear', (t) => {
  // Canvas artwork is browser tested. Stub rasterization to exercise the actual
  // track meshes, visibility, instancing and projection without a GPU.
  const ctx = new Proxy(
    { createLinearGradient: () => ({ addColorStop() {} }) },
    { get: (o, k) => o[k] ?? (() => {}) },
  );
  globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
  t.after(() => {
    delete globalThis.document;
  });
  const maps = Object.fromEntries(
    ['tree', 'coast', 'asphalt', 'shrubs', 'rocks'].map((k) => [
      k,
      new T.Texture({ width: 512, height: 256 }),
    ]),
  );
  const scene = new T.Scene(),
    coast = buildCoast(scene, track, maps);
  scene.updateMatrixWorld();
  const chunks = scene.children.filter((o) => o.isGroup);
  let posts = 0;
  for (const [i, c] of chunks.entries()) {
    const geo = c.getObjectByName('asphalt').geometry;
    finiteAttributes(geo);
    const end = geo.attributes.position;
    const start = chunks[(i + 1) % chunks.length].getObjectByName('asphalt').geometry.attributes.position;
    for (let j = 0; j < 5; j++)
      assert.deepEqual(
        Array.from(end.array.slice((end.count - 5 + j) * 3, (end.count - 4 + j) * 3)),
        Array.from(start.array.slice(j * 3, j * 3 + 3)),
      );
    for (const name of ['steel', 'tree', 'treeRight']) {
      const batch = c.getObjectByName(name);
      if (!batch) continue;
      assert.ok(batch.isInstancedMesh);
      for (let k = 0; k < batch.count; k++) {
        const matrix = new T.Matrix4();
        batch.getMatrixAt(k, matrix);
        const base = new T.Vector3(
          name === 'tree' ? -0.27 : name === 'treeRight' ? 0.27 : 0,
          -0.5,
          0,
        ).applyMatrix4(matrix);
        if (name === 'steel' && base.y > 13) continue;
        const hint = ((i + 0.5) * track.length) / chunks.length;
        const projected = track.project(base.x, base.z, hint);
        if (base.y < projected.p.y + 3) {
          assert.ok(Math.abs(projected.lateral) > 9.9, name + ' at ' + projected.distance);
          posts++;
        }
      }
    }
  }
  assert.ok(posts > 1600);
  const camera = new T.PerspectiveCamera();
  for (const d of [0, 1, 42, 480, 703, 1270, 2100, track.length - 0.2, 2 * track.length]) {
    camera.position.copy(track.frame(d).p);
    coast.update(camera, d);
    const active = chunks.filter((c) => c.visible);
    assert.ok(active.length >= 3 && active.length <= 6);
    assert.ok(chunks[Math.floor(((d % track.length) / track.length) * chunks.length)].visible);
    if (d === 0) assert.ok(chunks.at(-1).visible);
  }
});
