import * as T from 'three/webgpu';
import { createTrack } from './track.js';
import { smoothHorizonRoll } from './camera-motion.js';
import { buildCoast } from './scenery.js';
import { createGarage } from './cars.js';
import { createEffects } from './effects.js';

export async function createWorld(canvas, onLost) {
  const renderer = new T.WebGPURenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.onDeviceLost = onLost;
  await renderer.init();
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(47, 1, 0.08, 1200);
  const sun = new T.DirectionalLight(0xffdfb8, 3.15);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30, near: 1, far: 230 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.009;
  sun.shadow.bias = -0.00006;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target, new T.HemisphereLight(0xe2eaff, 0x937a6f, 1.57));
  scene.fog = new T.FogExp2(0xb6c7df, 0.0046);
  scene.background = new T.Color(0x679ccf);
  const track = createTrack();
  const loader = new T.TextureLoader();
  const maps = {};
  const names = ['tree', 'shrubs', 'car', 'coast', 'rocks', 'asphalt'];
  await Promise.all(
    names.map(async (name) => {
      const texture = await loader.loadAsync(import.meta.env.BASE_URL + 'coast/' + name + '.webp');
      texture.colorSpace = T.SRGBColorSpace;
      texture.anisotropy = name === 'asphalt' ? 8 : 4;
      maps[name] = texture;
    }),
  );
  const coast = buildCoast(scene, track, maps);
  const garage = createGarage(scene, maps);
  const effects = createEffects(scene);
  const chase = new T.Vector3(),
    target = new T.Vector3(),
    dir = new T.Vector3(),
    right = new T.Vector3();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let redraw = true,
    camYaw,
    roll = 0,
    boost = 0,
    orbit = 0,
    portrait = 0,
    prevRace;
  function resize() {
    redraw = true;
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    renderer.setDrawingBufferSize(w, h, Math.min(devicePixelRatio, 1.75, Math.sqrt(3200000 / (w * h))));
    camera.aspect = w / h;
    portrait = T.MathUtils.smoothstep(1.25 - camera.aspect, 0, 0.85);
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  function draw(state, dt, idle, rollTarget) {
    const settled = idle && orbit > 0.999 && Math.abs(roll) < 0.001 && boost < 0.001;
    if (!redraw && state === prevRace && (settled || dt === 0)) return;
    redraw = false;
    const reset = state !== prevRace;
    if (reset) {
      prevRace = state;
      effects.reset();
      boost = 0;
    }
    const player = garage.update(state, track, idle ? 0 : dt);
    const f = track.frame(state.distance);
    const roadYaw = Math.atan2(f.dir.x, f.dir.z);
    const yaw = state.yaw ?? roadYaw;
    const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const travel = state.forwardSpeed > 6 ? Math.atan2(state.vx, state.vz) : yaw;
    const ahead = track.frame(state.distance + 8 + state.speed * 0.17).dir;
    const lead = T.MathUtils.clamp(angle(Math.atan2(ahead.x, ahead.z) - roadYaw), -0.42, 0.42);
    // Keep the exit in view while the rear swings out and recovers.
    const heading = yaw + (state.driftAngle ?? 0);
    const desired = heading + angle(travel - heading) * 0.28 + lead * 0.26;
    if (camYaw === undefined || reset) camYaw = desired;
    camYaw += angle(desired - camYaw) * (1 - Math.exp(-dt * 10));
    orbit = T.MathUtils.damp(orbit, idle ? 1 : 0, 5, dt);
    if (reset && idle) orbit = 1;
    boost = T.MathUtils.damp(boost, !reduced && state.boosting ? 1 : 0, 6, dt);
    const a = camYaw + orbit * 0.28;
    dir.set(Math.sin(a), 0, Math.cos(a));
    right.set(-dir.z, 0, dir.x);
    const distance = 6.04 + portrait * 2.05 + boost * 0.38 + orbit * 0.65;
    chase.copy(player.position).addScaledVector(dir, -distance);
    const slope = f.dir.y * Math.cos(angle(yaw - roadYaw));
    chase.y += 1.99 + portrait * 1.14 - slope * distance + orbit * 0.15;
    target.copy(player.position).addScaledVector(dir, 13);
    target.y += -0.52 - portrait * 2.05 + slope * 13;
    // Frame the car to the right of the menu on wide screens.
    target.addScaledVector(right, -orbit * 5.8 * (1 - portrait));
    if (portrait) target.y -= orbit * portrait * 0.72;
    camera.position.copy(chase);
    if (!reduced && state.impact > 3 && !idle) {
      const kick = Math.min(0.085, (state.impact - 3) * 0.006);
      camera.position.y += Math.sin(state.time * 81) * kick;
      camera.position.addScaledVector(right, Math.sin(state.time * 112) * kick);
    }
    camera.lookAt(target);
    roll = smoothHorizonRoll(roll, rollTarget, dt);
    camera.rotateZ(roll + (reduced ? 0 : (state.yawRate || 0) * 0.014));
    camera.fov = 46 + portrait * 15 + boost * 8 + Math.min(4, state.speed * 0.062);
    camera.updateProjectionMatrix();
    sun.target.position.copy(player.position).addScaledVector(dir, 14);
    sun.position.copy(sun.target.position).add(sunOffset);
    coast.update(camera, state.distance);
    if (!idle) effects.update(state, player, dt);
    renderer.render(scene, camera);
  }
  const sunOffset = new T.Vector3(39, 35, -79);
  return {
    ...track,
    draw,
    renderer,
    resetHorizon() {
      roll = 0;
    },
    dispose() {
      window.removeEventListener('resize', resize);
      renderer.dispose();
    },
  };
}
