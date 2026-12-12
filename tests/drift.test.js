import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, stepRace, tiltSteer } from '../src/physics.js';
import { createTrack } from '../src/track.js';

const track = createTrack();
function solo(distance = 480, kph = 90) {
  return Object.assign(createRace(track.length, 1), { rivals: [], distance, speed: kph / 3.6 });
}
function drive(car, frames, steer, brake, extra = {}) {
  for (let i = 0; i < frames; i++) {
    stepRace(
      car,
      { gas: true, motion: true, steer, brake, ...extra },
      1 / 120,
      track.curvature(car.distance),
      track,
    );
  }
}
test('a short trail brake gives bounded rotation in both directions, with quick recovery', () => {
  for (const motion of [true, false])
    for (const start of [480, 698, 1735, 1951]) {
      const car = solo(start);
      const direction = Math.sign(track.curvature(start + 14));
      drive(car, 30, 0.74 * direction, true, { motion });
      assert.ok(car.driftAngle * direction > 0.1 && Math.abs(car.driftAngle) <= 0.16);
      assert.ok(car.speed * 3.6 > 64 && car.speed * 3.6 < 73);
      const slip = Math.atan2(car.slip, car.forwardSpeed);
      assert.ok(slip > 0.15 && slip < 0.26);
      drive(car, 24, -0.7 * direction, false, { motion });
      assert.ok(Math.abs(car.driftAngle) < 0.018);
      assert.equal(car.collision, 0);
    }
});
test('ordinary braking, assistance, reverse and wall contact do not initiate a drift', () => {
  for (const [distance, speed, steer, brake, props] of [
    [230, 90, 1, true, {}],
    [480, 90, 0, true, {}],
    [480, 90, -1, true, {}],
    [480, 90, 0.22, true, {}],
    [480, 90, 1, false, {}],
    [480, 35, 0.8, true, {}],
    [480, -4, 1, true, {}],
    [480, 90, 1, true, { lateral: 8.8 }],
    [480, 90, 0.8, true, { collision: 0.7 }],
  ]) {
    const car = Object.assign(solo(distance, speed), props);
    drive(car, 12, steer, brake);
    assert.equal(car.driftAngle, 0);
  }
});
test('light braking is easier to modulate at low speed, without weakening fast stops', () => {
  for (const [speed, min, max] of [
    [65, 48, 52],
    [180, 151, 155],
  ]) {
    const car = solo(240, speed);
    drive(car, 30, 0, true);
    assert.ok(car.speed * 3.6 > min && car.speed * 3.6 < max);
  }
});
test('corner throttle eases off on a held pedal but honors a new press or boost', () => {
  for (const motion of [true, false]) {
    const car = solo();
    drive(car, 30, 0.74, true, { motion });
    const coast = structuredClone(car),
      manual = structuredClone(car);
    drive(car, 26, 0.74, false, { motion });
    assert.ok(car.throttle < 0.25);
    drive(coast, 1, 0.74, false, { motion, gas: false });
    drive(coast, 25, 0.74, false, { motion });
    assert.ok(coast.throttle > 0.55 && coast.speed > car.speed);
    drive(manual, 26, 0.74, false, { motion, boost: true });
    assert.ok(manual.boosting && manual.speed > coast.speed);
  }
});
test('following the red prompts takes two brake applications through Cape hairpin with simple tilt steps', () => {
  for (const lag of [12, 24]) {
    const car = solo(370, 212),
      queue = Array(lag).fill(false);
    let plan = null,
      max = 0,
      peak = 0;
    const prompts = [];
    for (let i = 0; i < 120 * 10 && car.distance < 556; i++) {
      const d = car.distance;
      const angle =
        d < 413 ? 0 : d < 450 ? 6 : d < 464 ? 14 : d < 507 ? 21 : d < 534 ? 14 : d < 550 ? 9 : 0;
      const next = track.brakeAdvice(car, plan);
      if (next && !plan) prompts.push(next.kph);
      plan = next;
      queue.push(!!plan);
      drive(car, 1, tiltSteer(angle, 0), queue.shift());
      max = Math.max(max, Math.abs(car.lateral));
      peak = Math.max(peak, car.drift);
    }
    assert.ok(car.distance >= 556);
    assert.ok(max < 3.5);
    assert.ok(peak > 0.3);
    assert.equal(prompts.length, 2);
    assert.ok(prompts[0] >= 85 && prompts[0] <= 100);
    assert.ok(prompts[1] >= 60 && prompts[1] <= 75);
  }
});

test('the brake target holds steady as the approach speed falls and clears on reverse', () => {
  const car = solo(382, 212);
  const plan = track.brakeAdvice(car, null);
  assert.ok(plan && plan.kph >= 80 && plan.kph <= 100);
  car.braking = true;
  for (let d = 385; d < 430; d += 3) {
    car.distance = d;
    car.speed -= d < 415 ? 1.2 : 1.6;
    assert.equal(track.brakeAdvice(car, plan), plan);
  }
  car.forwardSpeed = -1;
  assert.equal(track.brakeAdvice(car, plan), null);
});

test('straight gas and a fast corner do not trigger an artificial tail slide', () => {
  for (const distance of [240, 1143]) {
    const car = solo(distance, 95);
    drive(car, 24, 0.46, true);
    assert.ok(car.drift < 0.05);
  }
  const car = solo(480, 150);
  drive(car, 30, 0.95, false);
  assert.equal(car.drift, 0);
  assert.ok(car.speed > 150 / 3.6);
});

test('the brake prompts are usable through every corner with delayed automatic-throttle input', () => {
  for (const lag of [12, 24]) {
    const car = solo(0, 0);
    const queue = Array(lag).fill([0, false]);
    let plan = null,
      steer = 0,
      brake = false;
    for (let i = 0; i < 120 * 100 && !car.finished; i++) {
      if (i % 2 === 0) plan = track.brakeAdvice(car, plan);
      if (i % 12 === 0) {
        const k = track.curvature(car.distance + (car.speed * lag) / 120);
        steer = Math.max(-1, Math.min(1, Math.round((k * 14 - car.lateral * 0.13) * 10) / 10));
        brake = !!plan;
      }
      queue.push([steer, brake]);
      drive(car, 1, ...queue.shift());
      assert.equal(car.collision, 0);
      assert.ok(Math.abs(car.lateral) < 7.5);
    }
    assert.ok(car.finished);
  }
});
