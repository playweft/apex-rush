import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
const {
  texture,
  reflectVector,
  equirectUV,
  normalView,
  positionViewDirection,
  positionLocal,
  materialColor,
  float,
} = T.TSL;
import { mod } from './physics.js';

const colors = [0xdffc10, 0xff6413, 0x176eff, 0xf12817, 0xf5eeeb, 0x27cbb5];
const clamp = T.MathUtils.clamp;

// Repaint the yellow panels once, retaining carbon, glass and lamp details.
function livery(texture, index) {
  if (!index) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = 576;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(texture.image, 0, 0, 576, 384);
  const pixels = ctx.getImageData(0, 0, 576, 384),
    rgb = new T.Color(colors[index]).convertLinearToSRGB().toArray();
  const p = pixels.data;
  for (let i = 0; i < p.length; i += 4) {
    const mix = clamp((Math.min(p[i], p[i + 1]) - p[i + 2] - 5) / 22, 0, 1);
    if (mix === 0 || p[i + 1] < p[i] * 0.52) continue;
    const shine = p[i + 2],
      v = Math.max(p[i], p[i + 1]) - shine;
    for (let c = 0; c < 3; c++) p[i + c] += (shine + rgb[c] * v - p[i + c]) * mix;
  }
  ctx.putImageData(pixels, 0, 0);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return map;
}

export function softDisc() {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const r = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    data.set([255, 255, 255, 255 * (1 - T.MathUtils.smoothstep(r, 0.16, 1))], i * 4);
  }
  const texture = new T.DataTexture(data, 64, 64);
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function loft(rows) {
  const positions = [],
    uv = [],
    index = [],
    width = rows[0].length;
  for (const row of rows)
    for (const [j, [x, y, z, u = 0, v = 0]] of row.entries()) {
      const i = positions.length / 3;
      positions.push(x, y, z);
      uv.push(u, 1 - v);
      if (j && i >= width) index.push(i - width - 1, i - 1, i, i - width - 1, i, i - width);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function bodywork() {
  const black = [],
    paint = [],
    glass = [],
    chrome = [],
    lamps = [];
  function block(parts, x, y, z, w, h, l, angle = 0) {
    parts.push(new T.BoxGeometry(w, h, l).rotateX(angle).translate(x, y, z));
  }
  const rear = [
    // height, depth, half-width, texture coordinate
    [0.078, -1.92, 0.91, 0.95],
    [0.16, -2.02, 0.939, 0.899],
    [0.278, -2.03, 0.953, 0.794],
    [0.42, -2.015, 0.983, 0.7],
    [0.55, -2.045, 1, 0.61],
    [0.68, -2.047, 1, 0.52],
    [0.76, -2.034, 0.998, 0.467],
    [0.83, -1.989, 0.955, 0.397],
    [0.868, -1.75, 0.933, 0.358],
  ];
  const surface = loft(
    rear.map(([y, z, w, v]) =>
      Array.from({ length: 41 }, (_, i) => {
        const t = (i - 20) / 20;
        return [w * t, y - 0.037 * t ** 6, z + 0.033 * t * t + 0.186 * t ** 6, 0.5 - t * w * 0.483, v];
      }),
    ),
  );
  // Longitudinal rings around the body meet the sculpted rear fascia.
  const sections = [
    [-1.77, 0.941, 0.861],
    [-1.5, 1.008, 0.89],
    [-1.3, 1.017, 0.91],
    [-1.03, 1, 0.91],
    [-0.74, 0.973, 0.88],
    [-0.21, 0.936, 0.794],
    [0.45, 0.933, 0.78],
    [1.03, 0.972, 0.783],
    [1.29, 0.997, 0.792],
    [1.57, 0.993, 0.742],
    [1.9, 0.943, 0.595],
    [2.055, 0.85, 0.525],
  ];
  const greenhouse = [
    [-1.74, 0.54, 0.869],
    [-1.5, 0.552, 0.962],
    [-0.77, 0.61, 1.187],
    [-0.47, 0.628, 1.206],
    [0.33, 0.592, 1.219],
    [0.59, 0.568, 1.14],
    [1.33, 0.67, 0.76],
  ];
  for (const s of [-1, 1]) {
    // Bring the flanks around to meet the rear panel, closing the haunches.
    paint.push(
      loft(
        rear.map(([y, z, w]) => [
          [w * s, y - 0.037, z + 0.219],
          [s * w, y - 0.037, -1.49],
          [s * 0.88, y - 0.04, -1.4],
        ]),
      ),
    );
    for (const axle of [-1.29, 1.32]) {
      const arch = Array.from({ length: 25 }, (_, i) => {
        const a = ((i / 24) * 1.22 - 0.11) * Math.PI;
        return [0.358, 0.38, 0.41].map((r, j) => [
          (1.025 - j * 0.014) * s,
          0.35 + Math.sin(a) * r,
          axle + Math.cos(a) * r,
        ]);
      });
      paint.push(loft(arch));
    }
    paint.push(
      loft(
        sections.map(([z, w, h]) => [
          [0, h, z],
          [0.625 * s, h, z],
          [0.81 * s, h + 0.027, z],
          [0.957 * w * s, h - 0.01, z],
          [w * s, h - 0.092, z],
          [0.984 * w * s, 0.58, z],
          [0.975 * w * s, 0.521, z],
          [0.989 * w * s, 0.473, z],
          [0.944 * w * s, 0.273, z],
          [w * s, 0.215, z],
          [0.93 * w * s, 0.145, z],
        ]),
      ),
    );
    glass.push(
      loft(
        greenhouse.map(([z, w, h]) => [
          [0, h + 0.021, z],
          [w * s, h, z],
          [(w + 0.165) * s, Math.min(0.863, h), z],
        ]),
      ),
    );
    paint.push(
      loft(
        greenhouse
          .map(([z, w, h]) => [
            [s * w * 0.78, h + 0.023, z],
            [s * w, h + 0.019, z],
            [(w + 0.13) * s, 0.855, z],
            [(w + 0.17) * s, 0.81, z],
          ])
          .slice(0, 4),
      ),
    );
    block(black, s * 0.953, 0.151, 0, 0.084, 0.075, 1.84);
    block(black, s * 0.94, 0.627, -0.395, 0.027, 0.032, 0.228);
    black.push(
      loft([
        [
          [0.991 * s, 0.723, -0.781],
          [0.97 * s, 0.695, -0.65],
        ],
        [
          [0.985 * s, 0.273, -0.84],
          [0.998 * s, 0.263, -0.565],
        ],
      ]),
    );
    block(black, s * 0.815, 0.91, 0.48, 0.208, 0.043, 0.064);
    paint.push(new T.SphereGeometry(0.1, 12, 8).scale(1.56, 0.68, 0.82).translate(s * 0.993, 0.959, 0.464));
    block(black, s * 0.99, 0.949, 0.402, 0.21, 0.089, 0.033);
    block(black, s * 0.481, 0.986, -1.76, 0.043, 0.343, 0.115, -0.29);
    block(chrome, s * 0.486, 0.877, -1.71, 0.072, 0.026, 0.194);
    block(black, s * 0.947, 1.157, -1.84, 0.024, 0.18, 0.344, 0.12);

    for (const x of [0.113, 0.33, 0.579]) block(black, s * x, 0.182, -1.955, 0.015, 0.147, 0.266);
    for (const [x, y, w, h, angle] of [
      [0.563, 0.612, 0.29, 0.018, 0.17],
      [0.751, 0.646, 0.145, 0.021, 0.061],
      [0.827, 0.675, 0.107, 0.025, 0.94],
      [0.371, 0.629, 0.14, 0.018, -0.27],
    ]) {
      lamps.push(
        new T.BoxGeometry(w, h, 0.018).rotateZ(angle * s).translate(x * s, y, -2.058 + 0.15 * x ** 6),
      );
    }
    black.push(
      loft(
        sections.map(([z, , h]) => [
          [0.009 * s, h + 0.008, z],
          [0.166 * s, h + 0.008, z],
        ]),
      ),
    );
    black.push(
      loft(
        greenhouse.map(([z, , h]) => [
          [0.009 * s, h + 0.036, z],
          [0.166 * s, h + 0.036, z],
        ]),
      ),
    );
  }
  for (let i = 0; i < 6; i++) {
    const z = -1.52 + i * 0.139;
    block(black, 0, 0.981 + i * 0.045, z, 1.014, 0.018, 0.08, -0.11);
  }
  paint.push(
    loft(
      greenhouse.slice(2, 6).map(([z, w, h]) => [
        [-w, h + 0.017, z],
        [0, h + 0.033, z],
        [w, h + 0.017, z],
      ]),
    ),
  );
  block(black, 0, 0.29, 1.978, 1.71, 0.416, 0.18);
  block(black, 0, 0.143, 0, 1.703, 0.129, 3.74);
  block(black, 0, 1.149, -1.836, 1.897, 0.057, 0.226, 0.1);
  block(chrome, 0, 1.176, -1.946, 1.885, 0.014, 0.014);
  return {
    rear: surface,
    paint: mergeGeometries(paint),
    black: mergeGeometries(black),
    glass: mergeGeometries(glass),
    chrome: mergeGeometries(chrome),
    lamps: mergeGeometries(lamps),
  };
}

function wheelGeometry() {
  const parts = [new T.CylinderGeometry(0.079, 0.079, 0.385, 24).rotateZ(Math.PI / 2)];
  for (const s of [-1, 1])
    parts.push(new T.TorusGeometry(0.265, 0.015, 6, 32).rotateY(Math.PI / 2).translate(s * 0.179, 0, 0));
  for (let i = 0; i < 5; i++) parts.push(new T.BoxGeometry(0.371, 0.51, 0.033).rotateX((i * Math.PI) / 5));
  return mergeGeometries(parts);
}

// TSL supplies the same view-dependent reflections on either graphics API.
function finish(map, color, strength) {
  const paint = new T.MeshPhongNodeMaterial({
    color,
    shininess: 45,
    specular: 0xbac6df,
    side: T.DoubleSide,
  });
  const view = normalView.dot(positionViewDirection).abs().clamp(0, 1);
  const edge = float(1).sub(view).pow(3);
  const env = texture(map, equirectUV(reflectVector)).rgb;
  const light = positionLocal.y.smoothstep(0.14, 0.92).mul(0.39).add(0.54);
  paint.colorNode = materialColor.rgb.mul(light).mul(env.mul(0.63).add(0.77));
  paint.emissiveNode = env.mul(edge.mul(0.38).add(0.11)).mul(strength);
  return paint;
}

export function createGarage(scene, maps) {
  const shape = bodywork(),
    disc = softDisc();
  const tire = new T.CylinderGeometry(0.349, 0.349, 0.342, 32).rotateZ(Math.PI / 2),
    rim = wheelGeometry();
  const phong = (color, specular, shininess = 37) =>
    new T.MeshPhongMaterial({ color, specular, shininess, side: T.DoubleSide });
  const rubber = phong(0x151416, 0x16171a),
    black = finish(maps.coast, 0x0c0e18, 0.33),
    glass = finish(maps.coast, 0x0d1629, 1.28),
    chrome = phong(0x92929d, 0xcbd4ed);
  const shadow = new T.MeshBasicMaterial({
    map: disc,
    transparent: true,
    color: 0x080310,
    opacity: 0.93,
    depthWrite: false,
  });
  const makeCar = (i) => {
    const root = new T.Group(),
      body = new T.Group();
    scene.add(root);
    root.add(body);
    function add(parent, geo, mat, cast = false) {
      const mesh = new T.Mesh(geo, mat);
      parent.add(mesh);
      mesh.castShadow = cast;
      return mesh;
    }
    const blob = add(root, new T.PlaneGeometry(3.94, 6.55), shadow);
    blob.position.set(0, 0.044, -0.49);
    blob.rotation.x = -Math.PI / 2;
    const contact = add(root, new T.PlaneGeometry(2.97, 1.5), shadow);
    contact.position.set(0, 0.04, -1.84);
    contact.rotation.x = -Math.PI / 2;
    const color = colors[i];
    add(body, shape.paint, finish(maps.coast, color, 0.53), true);
    add(body, shape.black, black, true);
    add(body, shape.glass, glass, true);
    add(body, shape.chrome, chrome);
    const paintMap = livery(maps.car, i);
    add(body, shape.rear, new T.MeshBasicMaterial({ map: paintMap, side: T.DoubleSide, alphaTest: 0.12 }));
    const lamps = add(body, shape.lamps, new T.MeshBasicMaterial({ color: 0xff7157 }));
    const lights = [],
      jets = [],
      wheels = [];
    for (const side of [-1, 1]) {
      for (const z of [-1.29, 1.32]) {
        const wheel = new T.Group();
        root.add(wheel);
        wheel.position.set(side * 0.862, 0.35, z);
        add(wheel, tire, rubber);
        add(wheel, rim, chrome);
        wheels.push(wheel);
      }
      function glow(color, x, y, z, w, h) {
        const sprite = new T.Sprite(
          new T.SpriteMaterial({
            map: disc,
            color,
            transparent: true,
            depthWrite: false,
            blending: T.AdditiveBlending,
          }),
        );
        sprite.scale.set(w, h, 1);
        sprite.position.set(x * side, y, z);
        body.add(sprite);
        return sprite;
      }
      lights.push(glow(0xff2010, 0.628, 0.645, -2.073, 0.84, 0.32));
      jets.push(
        glow(0x049cff, 0.43, 0.29, -2.18, 0.51, 0.39),
        glow(0xadfcff, 0.43, 0.29, -2.26, 0.29, 0.22),
      );
    }
    return { root, body, lamps, lights, jets, wheels };
  };
  const ghost = new T.Group();
  const ghostPaint = new T.MeshBasicMaterial({
    color: 0x8cefff,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: T.DoubleSide,
  });
  for (const key of ['rear', 'paint', 'black', 'glass']) ghost.add(new T.Mesh(shape[key], ghostPaint));
  scene.add(ghost);
  const cars = colors.map((_, i) => makeCar(i));
  function update(state, track, dt) {
    [state, ...state.rivals].forEach((v, i) => {
      const { root, body, lamps, lights, jets, wheels } = cars[i];
      const delta =
        mod(v.distance - state.distance + track.length * 0.5, track.length) - track.length * 0.5;
      root.visible = delta >= -2.2 && delta < 245;
      if (!root.visible) return;
      const { p, dir } = track.frame(v.distance, v.lateral);
      root.position.set(v.x ?? p.x, p.y + 0.012, v.z ?? p.z);
      root.rotation.set(
        -Math.atan(dir.y) * Math.cos(v.heading || 0),
        v.yaw ?? Math.atan2(dir.x, dir.z),
        -dir.y * Math.sin(v.heading || 0),
        'YXZ',
      );
      body.rotation.x = T.MathUtils.damp(
        body.rotation.x,
        v.braking ? 0.026 : v.boosting ? -0.02 : 0,
        9,
        dt,
      );
      body.rotation.z = T.MathUtils.damp(
        body.rotation.z,
        clamp((v.yawRate || 0) * v.speed * 0.00145, -0.05, 0.05),
        10,
        dt,
      );
      for (const wheel of wheels) {
        wheel.rotation.order = 'YXZ';
        wheel.rotation.x += ((v.forwardSpeed || 0) * dt) / 0.35;
        if (wheel.position.z > 0) wheel.rotation.y = -(v.steerAngle || 0);
      }
      lamps.visible = !!v.braking;
      lights.forEach((light) => (light.material.opacity = v.braking ? 0.92 : 0.19));
      jets.forEach((jet) => {
        jet.visible = v.boosting;
        jet.material.opacity = 0.86 + 0.14 * Math.sin(state.time * 71);
      });
    });
    const replay = state.ghost;
    ghost.visible =
      !!replay && replay.distance - state.distance > 4.5 && replay.distance - state.distance < 110;
    if (ghost.visible) {
      const f = track.frame(replay.distance, replay.lateral);
      ghost.position.copy(f.p);
      ghost.rotation.set(-Math.atan(f.dir.y), Math.atan2(f.dir.x, f.dir.z) - replay.heading, 0, 'YXZ');
    }
    return cars[0].root;
  }
  return { update };
}
