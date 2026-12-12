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
    new T.MeshBasicMaterial({ color: 0x0c0b17, opacity: 0.38, transparent: true, depthWrite: false }),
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
      puff.sprite.material.opacity = 0.28 * (1 - puff.age);
      puff.sprite.scale.setScalar(0.42 + puff.age * 1.43);
    }
    if (!(state.speed > 9 && (state.slip > 2.15 || state.braking || Math.abs(state.lateral) > 7.5))) {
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
      if (state.slip > 2.4 || Math.abs(state.lateral) > 7.5) {
        const puff = smoke[particle++ % smoke.length];
        puff.age = 0;
        puff.sprite.position.copy(p).y += 0.17;
      }
    }
    last = points;
  }
  return { reset, update };
}
