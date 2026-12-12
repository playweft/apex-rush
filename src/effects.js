import * as T from 'three/webgpu';
import { softDisc } from './cars.js';

export function createEffects(scene) {
  const map = softDisc();
  const smoke = Array.from({ length: 18 }, () => {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({ map, color: 0xffecd2, transparent: true, depthWrite: false }),
    );
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, age: 1 };
  });
  const marks = new T.InstancedMesh(
    new T.PlaneGeometry(0.257, 1),
    new T.MeshBasicMaterial({
      color: 0x0c0b17,
      opacity: 0.43,
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
    }),
    180,
  );
  const transform = new T.Object3D();
  marks.frustumCulled = false;
  scene.add(marks);
  let next, particle, last;
  function reset() {
    next = particle = marks.count = 0;
    last = null;
    for (const puff of smoke) {
      puff.age = 1;
      puff.sprite.visible = false;
    }
  }
  function update(state, car, dt) {
    for (const puff of smoke) {
      if (puff.age >= 1) continue;
      puff.age += dt * 1.36;
      puff.sprite.visible = puff.age < 1;
      puff.sprite.position.y += dt * 0.64;
      puff.sprite.material.opacity = puff.opacity * (1 - puff.age);
      const size = 0.56 + puff.age * 1.74;
      puff.sprite.scale.set(size, size * 0.7, 1);
    }
    const shoulder = Math.abs(state.lateral) > 7.5;
    const intensity = shoulder ? 0.7 : T.MathUtils.smoothstep(state.slip, 1.85, 4.2);
    if (!(state.speed > 9 && (intensity > 0.06 || state.drift > 0.24))) {
      last = null;
      return;
    }
    if (last && last[0].distanceTo(car.position) < 0.36) return;
    const points = [car.position.clone()];
    for (const s of [-1, 1]) {
      const p = car.localToWorld(new T.Vector3(s * 0.85, 0.029, -1.34));
      const previous = last?.[points.length];
      if (previous) {
        transform.position.lerpVectors(previous, p, 0.5);
        transform.lookAt(p);
        transform.rotateX(-Math.PI / 2);
        transform.scale.y = p.distanceTo(previous) + 0.035;
        transform.updateMatrix();
        marks.setMatrixAt(next, transform.matrix);
        next = (next + 1) % marks.instanceMatrix.count;
        marks.count = Math.min(marks.count + 1, marks.instanceMatrix.count);
        marks.instanceMatrix.needsUpdate = true;
      }
      points.push(p);
      if (intensity > 0.16) {
        const puff = smoke[particle++ % smoke.length];
        puff.age = 0;
        puff.opacity = intensity * 0.17;
        puff.sprite.material.color.setHex(shoulder ? 0xebc69d : 0xd8e1f1);
        puff.sprite.position.copy(p).y += 0.17;
      }
    }
    last = points;
  }
  return { reset, update };
}
