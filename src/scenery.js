import * as T from 'three/webgpu';
import { mod } from './physics.js';

// Sample a continuous road cross section. Positions and UVs at the ends of
// adjacent sectors are identical, including in the tightest part of a turn.
class Strips {
  positions = [];
  colors = [];
  uv = [];
  indices = [];
  add(rows, profile) {
    let previous;
    for (const row of rows) {
      const start = this.positions.length / 3;
      const vertices = profile(row);
      for (const [i, [offset, height, u, v, color = 0xffffff]] of vertices.entries()) {
        const point = row.p.clone().addScaledVector(row.right, offset);
        this.positions.push(point.x, point.y + height, point.z);
        this.uv.push(u, v);
        new T.Color(color).toArray(this.colors, this.colors.length);
        if (previous !== undefined && i > 0)
          this.indices.push(
            previous + i - 1,
            previous + i,
            start + i - 1,
            start + i - 1,
            previous + i,
            start + i,
          );
      }
      previous = start;
    }
  }
  build(group, material, name, cast = false) {
    if (!this.indices.length) return;
    const geometry = new T.BufferGeometry();
    for (const [label, values, size] of [
      ['position', this.positions, 3],
      ['color', this.colors, 3],
      ['uv', this.uv, 2],
    ])
      geometry.setAttribute(label, new T.Float32BufferAttribute(values, size));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}

// Use one sun in a 360° panorama. Extend the mountain range around the
// back and cross-fade into the open ocean over the last portion of the sky.
export function makeSky(texture) {
  const canvas = document.createElement('canvas');
  canvas.width = 4096;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');
  const image = texture.image;
  const width = 1728;
  ctx.drawImage(image, 0, 0, width, 640);
  ctx.save();
  ctx.translate(2880, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(image, image.width * 0.33, 0, image.width * 0.67, image.height, 0, 0, 1152, 640);
  ctx.restore();
  ctx.drawImage(image, image.width * 0.33, 0, image.width * 0.67, image.height, 2880, 0, 1216, 640);
  const fade = ctx.createLinearGradient(3800, 0, 4096, 0);
  fade.addColorStop(0, '#0000');
  fade.addColorStop(1, '#000');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = fade;
  ctx.fillRect(3800, 0, 296, 640);
  ctx.globalCompositeOperation = 'destination-over';
  ctx.save();
  ctx.translate(4096, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(image, 0, 0, image.width * 0.031, image.height, 0, 0, 296, 640);
  ctx.restore();
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.wrapS = T.RepeatWrapping;
  // Vary longitude scale so the lighthouse and bay fill the opening view.
  const geo = new T.CylinderGeometry(760, 760, 1222, 192, 4, true);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    // Stretch only the upper and lower edges for rolled and portrait views.
    const v = uv.getY(i);
    uv.setY(i, v === 1 ? 1 : v === 0 ? 0 : 0.5 + (v - 0.5) * 1.95);
    const angle = mod(1.89 - uv.getX(i) * Math.PI * 2 + 0.79, Math.PI * 2);
    const x =
      angle < 1.61
        ? (width * angle) / 1.61
        : width + ((4096 - width) * (angle - 1.61)) / (Math.PI * 2 - 1.61);
    uv.setX(i, x / 4096 + (uv.getX(i) < (1.89 + 0.79) / (2 * Math.PI) ? 1 : 0));
  }
  const sky = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({ map, side: T.BackSide, depthWrite: false, fog: false }),
  );
  sky.renderOrder = -10;
  return sky;
}

function signAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#151520';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = '#ffc71c';
  ctx.fillRect(6, 6, 244, 244);
  ctx.fillStyle = '#191721';
  ctx.beginPath();
  ctx.moveTo(35, 6);
  ctx.lineTo(145, 6);
  ctx.lineTo(230, 128);
  ctx.lineTo(145, 250);
  ctx.lineTo(35, 250);
  ctx.lineTo(120, 128);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '900 121px sans-serif';
  ctx.fillStyle = 'white';
  for (let i = 1; i <= 3; i++) ctx.fillText(i * 50, 128 + i * 256, 172);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}
function random(i) {
  return mod(Math.sin(i * 88.383 + 45.28) * 5897, 1);
}
const envelope = (x, a, b, r = 15) =>
  T.MathUtils.smoothstep(x, a - r, a) * T.MathUtils.smoothstep(b - x, -r, 0);
function cliffHeight(d) {
  const bay = envelope(d, 1020, 1430, 65) + envelope(d, 1550, 1700, 42);
  return (
    (1 - bay) *
    (7 +
      4 * Math.sin(d * 0.056) +
      1.3 * Math.cos(d * 0.21) +
      6 * envelope(d, 610, 905, 88) +
      10 * envelope(d, 2070, 2260, 70))
  );
}
function ribbon(strips, rows, min, max, y, color) {
  strips.add(rows, () => [
    [min, y, 0, 0, color],
    [max, y, 1, 0, color],
  ]);
}
function surfaced(rows, mats, group) {
  const road = new Strips(),
    rock = new Strips(),
    paint = new Strips(),
    rails = new Strips(),
    rubber = new Strips();
  road.add(rows, ({ d }) =>
    [-10.45, -7.5, 0, 7.5, 10.45].map((x) => [
      x,
      -Math.max(0, Math.abs(x) - 7.5) * 0.012,
      x / 9,
      d / 12,
      Math.abs(x) > 8 ? 0xb99579 : 0xe1e5f3,
    ]),
  );
  for (const s of [-1, 1]) {
    ribbon(paint, rows, s * 7.22, s * 7.41, 0.012, 0xfffcf5);
    for (let i = 0; i < rows.length - 1; i++) {
      const c = rows[i].id % 2 === 0 ? 0xeb3723 : 0xfaf7eb;
      paint.add(rows.slice(i, i + 2), () => [
        [s * 7.48, 0.012, 0, 0, c],
        [s * 7.65, 0.048, 0, 0, c],
        [s * 8.34, 0.04, 0, 0, c],
        [s * 8.42, -0.02, 0, 0, c],
      ]);
    }
    // Rolled steel W beam, a lip on top and a dark folded lower edge.
    for (const [y0, y1, x0, x1, color] of [
      [0.36, 0.42, 10.52, 10.37, 0x675d59],
      [0.42, 0.52, 10.37, 10.37, 0xe4dacc],
      [0.52, 0.61, 10.37, 10.49, 0x776f70],
      [0.61, 0.69, 10.49, 10.37, 0xcec0b1],
      [0.69, 0.79, 10.37, 10.37, 0xf6ebdd],
      [0.79, 0.82, 10.37, 10.61, 0xfff7ee],
    ]) {
      rails.add(rows, () => [
        [s * x0, y0, 0, 0, color],
        [s * x1, y1, 0, 0, color],
      ]);
    }
    for (const lane of [-2.65, 0, 2.65]) {
      for (let i = 0; i < 3; i++)
        rubber.add(rows, ({ d }) => {
          const x =
            lane + s * 0.86 + 0.72 * Math.sin(d * 0.048 + lane) + i * 0.16 + 0.12 * Math.sin(d * 0.11 + i);
          return [
            [x, 0.009, 0, 0],
            [x + 0.21, 0.009, 1, 0],
          ];
        });
    }
    rock.add(rows, ({ d, id }) => {
      const h = s === 1 ? cliffHeight(d) : Math.max(0, cliffHeight(d) - 10) * envelope(d, 560, 980, 80);
      const r = random(id),
        u = d / 23;
      return [
        [10.4 * s, -0.04, u, 0.05],
        [11 * s, -0.07, u, 0.12],
        [s * (11.5 + r), h * 0.21 - 0.45, u, 0.22],
        [s * (12 + r * 1.1), h * 0.6 - 0.65, u, 0.51],
        [s * (14 + random(id + 3) * 2), h * 0.92 - 0.85, u, 0.9],
        [s * 19, h - 1, u, 1.06],
        [s * 22, -6, u, 1.25],
      ];
    });
  }
  road.build(group, mats.asphalt, 'asphalt');
  paint.build(group, mats.paint, 'curbs');
  rails.build(group, mats.steel, 'barriers', true);
  rock.build(group, mats.rocks, 'cliff');
  rubber.build(group, mats.rubber, 'rubber');
}

function furniture(track, group, from, to, mats, shapes) {
  const batches = new Map();
  function place(key, d, offset, y, w, h, depth = 1, turn = 0, color = 0xffffff, tilt = 0) {
    const { p, dir } = track.frame(d, offset);
    const rotation = new T.Euler(tilt, Math.atan2(dir.x, dir.z) + Math.PI + turn, 0, 'YXZ');
    const matrix = new T.Matrix4().compose(
      p.setY(p.y + y),
      new T.Quaternion().setFromEuler(rotation),
      new T.Vector3(w, h, depth),
    );
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push({ matrix, color });
  }
  function span(d1, d2, x, y1, y2, width, height, color) {
    const a = track.frame(d1, x).p,
      b = track.frame(d2, x).p;
    a.y += y1;
    b.y += y2;
    const matrix = new T.Matrix4().compose(
      a.clone().lerp(b, 0.5),
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 0, 1), b.clone().sub(a).normalize()),
      new T.Vector3(width, height, a.distanceTo(b) + 0.1),
    );
    batches.get('steel').push({ matrix, color });
  }
  function each(spacing, fn) {
    for (let i = Math.ceil(from / spacing); i * spacing < to; i++) fn(i * spacing, i);
  }
  each(3, (d, i) => {
    for (const s of [-1, 1]) {
      place('steel', d, 10.59 * s, 0.38, 0.14, 0.84, 0.15, 0, 0xab9d91);
      if (i % 3 === 0)
        place('paint', d, s * 10.35, 0.733, 0.048, 0.084, 0.16, 0, s > 0 ? 0xff5225 : 0xfff7c7);
      if (d > 1050 && d < 1400) continue;
      const size = (s === 1 ? 5.3 : 3.8) + random(i) * 3;
      place(
        'shrubs',
        d,
        s * (11.99 + random(i) * 0.44),
        size * 0.107 - 0.09,
        size,
        size * 0.335,
        1,
        -s * 1.24,
      );
    }
  });
  function pine(d, s, h) {
    // Anchor the trunk, not the centre of the alpha card.
    const x = s * (12.84 - h * 0.26);
    place(s === 1 ? 'treeRight' : 'tree', d, x, h * 0.45 - 0.55, h, h, 1, s * 0.22);
  }
  each(13, (d, i) => {
    if (d < 43 || (d > 1040 && d < 1410) || (d > 2070 && d < 2260)) return;
    if (random(i) > 0.42) pine(d, 1, 8 + random(i + 5) * 9);
    if ((random(i + 8) > 0.74 || (d > 540 && d < 950)) && d < track.length - 42)
      pine(d, -1, 10 + random(i + 8) * 5);
  });
  if (from === 0) {
    pine(11, -1, 12);
    pine(30, 1, 14);
  }
  each(9, (d, i) => {
    const k = track.curvature(d);
    if ((d >= 9 && d <= 56 && i % 2 === 1) || Math.abs(k) > 0.012) {
      const s = d <= 56 ? -1 : -Math.sign(k);
      place('steel', d, s * 10.78, 0.92, 0.12, 1.9, 0.1, 0, 0x706c65);
      place(s < 0 ? 'arrow' : 'arrowLeft', d, s * 10.78, 1.72, 1.38, 1.42, 1, -s * 0.27);
    }
    if (d % 63 < 26 && !(d > 1020 && d < 1430)) {
      place('steel', d, 10.94, 2.15, 0.058, 4.4, 0.058);
      place('flag', d, 10.94, 3.15, 1, 2.44, 1, -0.68, i % 3 === 0 ? 0xfffaf3 : 0xff361f);
    }
  });
  for (const corner of track.corners)
    for (let n = 1; n <= 3; n++) {
      const d = (corner.entry ?? corner.distance) - n * 50;
      if (d < from || d >= to || track.upcoming(d).name !== corner.name) continue;
      const s = -Math.sign(track.curvature(corner.distance)) || 1;
      place('steel', d, s * 10.86, 0.98, 0.12, 2, 0.12);
      place('distance' + n, d, s * 10.86, 2, 2.1, 1.45, 1, -s * 0.28);
    }
  each(24, (d, i) => {
    if (d >= 1040 && d <= 1400) {
      for (const s of [-1, 1]) {
        place('steel', d, s * 11, 3.6, 0.32, 7.2, 0.32, 0, 0xc24128);
        if (d + 24 <= 1400) {
          span(d, d + 24, s * 11, 7.1, 7.1, 0.38, 0.38, 0xe55328);
          span(d, d + 24, s * 11, i % 2 ? 7 : 1, i % 2 ? 1 : 7, 0.15, 0.15, 0xc13e1f);
          for (let j = 1; j < 4; j++)
            place('steel', d + j * 6, s * 11, 3.6, 0.087, 7.2, 0.087, 0, 0xb84028);
        }
        if (i % 4 === 0) place('paint', d, s * 11, 8.5, 1, 17, 1, 0, 0xcc4124);
      }
      if (i % 4 === 0) place('steel', d, 0, 15.6, 23, 1.3, 0.96, 0, 0xd94b25);
    }
    if (d >= 1510 && d <= 1700) {
      place('steel', d, 16, 6, 0.9, 13, 0.9, 0, 0xf58120);
      place('paint', d, 13, 12, 13, 0.75, 0.9, 0, 0xffae37);
      place('steel', d, 7, 10, 0.08, 4, 0.08, 0, 0x373341);
      place('paint', d, 17, 1.65, 6, 3.3, 12, 0, i % 2 ? 0xcc3b24 : 0x125674);
    }
  });
  each(6, (d, i) => {
    if (d >= 2080 && d <= 2240) {
      place('steel', d, 0, 6.85, 24, 0.6, 6.16, 0, 0x504843);
      for (const s of [-1, 1]) {
        place('paint', d, 10.98 * s, 3.22, 0.6, 6.64, i % 2 ? 1 : 2, 0, 0xb0a293);
        place('light', d, s * 7, 6.5, 0.33, 0.09, 4.6, 0, 0xffecbc);
      }
    }
    if (d > track.length - 128 && d < track.length - 28) {
      for (let level = 0; level < 6; level++)
        place(
          'paint',
          d,
          -12 - level * 0.97,
          level * 0.52,
          1.15,
          0.54,
          6.04,
          0,
          [0xfff3d9, 0xf97442, 0x275e8d][level % 3],
        );
      place('steel', d, -18, 3.2, 0.15, 6.8, 0.15);
      place('paint', d, -15.4, 6.64, 6.5, 0.2, 6.1, 0, 0xf7eadd);
    }
  });
  if (to === track.length) {
    const d = to - 0.52;
    for (const s of [-1, 1]) place('steel', d, 10.95 * s, 3, 0.65, 6, 0.65);
    place('paint', d, 0, 6.3, 22.5, 1.2, 0.6, 0, 0x262632);
    for (let i = 0; i < 5; i++) place('light', d - 0.33, i - 2, 6.32, 0.54, 0.54, 0.08, 0, 0xfa4212);
    for (let i = 0; i < 32; i++)
      for (let j = 0; j < 2; j++)
        place(
          'paint',
          to - 0.235 - j * 0.47,
          (i - 15.5) * 0.47,
          0.016,
          0.47,
          0.01,
          0.47,
          0,
          (i + j) % 2 ? 0xffffff : 0x18151a,
        );
  }
  for (const [key, items] of batches) {
    const batch = new T.InstancedMesh(shapes[key] ?? shapes.box, mats[key] ?? mats.signs, items.length);
    items.forEach(({ matrix, color }, i) => {
      batch.setMatrixAt(i, matrix);
      batch.setColorAt(i, new T.Color(color));
    });
    batch.name = key;
    batch.castShadow = ['tree', 'treeRight', 'paint', 'steel', 'flag'].includes(key);
    batch.receiveShadow = key === 'steel' || key === 'paint';
    group.add(batch);
  }
}

export function buildCoast(scene, track, maps) {
  const sky = makeSky(maps.coast);
  scene.add(sky);
  const matte = (map = null, attributes = {}) =>
    new T.MeshLambertMaterial({ map, vertexColors: true, side: T.DoubleSide, ...attributes });
  const decal = (map, extra = {}) =>
    new T.MeshBasicMaterial({ map, side: T.DoubleSide, alphaTest: 0.48, ...extra });
  for (const tex of [maps.asphalt, maps.rocks]) tex.wrapS = tex.wrapT = T.MirroredRepeatWrapping;
  const mats = {
    asphalt: matte(maps.asphalt),
    rocks: matte(maps.rocks),
    steel: matte(),
    paint: matte(),
    rubber: new T.MeshBasicMaterial({
      color: 0x141321,
      transparent: true,
      opacity: 0.225,
      side: T.DoubleSide,
      depthWrite: false,
    }),
    signs: decal(signAtlas()),
    tree: decal(maps.tree),
    shrubs: decal(maps.shrubs),
    flag: matte(null, { vertexColors: false }),
    light: decal(null),
  };
  const shapes = {
    box: new T.BoxGeometry(),
    tree: new T.PlaneGeometry(),
    shrubs: new T.PlaneGeometry(),
    flag: new T.PlaneGeometry(1, 1, 7, 5),
  };
  shapes.treeRight = shapes.tree.clone();
  const treeUV = shapes.treeRight.attributes.uv;
  for (let i = 0; i < treeUV.count; i++) treeUV.setX(i, 1 - treeUV.getX(i));
  mats.treeRight = mats.tree;
  const flag = shapes.flag.attributes.position;
  for (let i = 0; i < flag.count; i++) {
    const x = flag.getX(i) + 0.5,
      y = flag.getY(i);
    flag.setXYZ(i, x * (0.97 + 0.14 * y), y - 0.11 * x, 0.13 * Math.sin(x * 8 + y) * x);
  }
  shapes.flag.computeVertexNormals();
  for (const [i, key] of ['arrow', 'distance1', 'distance2', 'distance3', 'arrowLeft'].entries()) {
    const geo = new T.PlaneGeometry(),
      uv = geo.attributes.uv;
    for (let j = 0; j < uv.count; j++)
      uv.setX(j, ((i === 4 ? 1 - uv.getX(j) : i + uv.getX(j)) * 0.986 + 0.007 * (1 + 2 * (i % 4))) / 4);
    shapes[key] = geo;
  }
  const count = Math.ceil(track.length / 96),
    steps = 52,
    size = track.length / count;
  const samples = Array.from({ length: count * steps }, (_, id) => {
    const d = (id / steps) * size;
    return { ...track.frame(d), id, d };
  });
  const chunks = Array.from({ length: count }, (_, i) => {
    const group = new T.Group();
    const rows = samples.slice(i * steps, (i + 1) * steps);
    rows.push(samples[((i + 1) * steps) % samples.length]);
    // Preserve texture phase through the closing segment.
    if (i === count - 1) rows[steps] = { ...rows[steps], d: track.length };
    surfaced(rows, mats, group);
    furniture(track, group, i * size, i === count - 1 ? track.length : (i + 1) * size, mats, shapes);
    scene.add(group);
    return group;
  });
  return {
    update(camera, d) {
      sky.position.copy(camera.position);
      chunks.forEach((c, i) => {
        const ahead = mod((i + 0.5) * size - d + track.length / 2, track.length) - track.length / 2;
        c.visible = ahead >= -size / 2 - 35 && ahead <= size / 2 + 275;
      });
    },
  };
}
