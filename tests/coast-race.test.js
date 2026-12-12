import test from 'node:test';
import assert from 'node:assert/strict';
import { createRace, stepRace, tiltSteer, clamp } from '../src/physics.js';
import { createTrack } from '../src/track.js';
import { createReplay } from '../src/ghost.js';
const track = createTrack();
const tick = (s, steer = 0, brake = false, motion = true) =>
  stepRace(s, { gas: true, motion, steer, brake }, 1 / 120, track.curvature(s.distance), track);
function solo() {
  const s = createRace(track.length, 1);
  s.rivals = [];
  return s;
}

test('automatic throttle and manual gas can launch without hitting the shoulder', () => {
  for (const motion of [true, false]) {
    const s = solo();
    for (let i = 0; i < 8 * 120; i++) {
      tick(s, 0, false, motion);
      assert.ok(Math.abs(s.lateral) < 3.5);
    }
    assert.ok(s.speed > 58);
  }
});
test('24 degree lane change responds promptly and settles within 2 metres', () => {
  for (const sign of [-1, 1]) {
    const s = solo();
    s.speed = 20;
    s.distance = 240;
    for (let i = 0; i < 60; i++) tick(s, tiltSteer(sign * 24, 0));
    const start = s.lateral * sign;
    assert.ok(start >= 0.85);
    for (let i = 0; i < 120; i++) {
      tick(s);
      assert.ok(s.lateralVelocity * sign > -0.12);
    }
    assert.ok(s.lateral * sign - start <= 2);
  }
});
test('a sustained neutral off-road input lifts the automatic throttle until input resumes', () => {
  const s = solo();
  for (let i = 0; i < 120 * 20; i++) tick(s);
  assert.ok(s.lifted);
  assert.ok(s.speed < 0.5);
  for (let i = 0; i < 120; i++) tick(s, -Math.sign(s.lateral) * 0.4);
  assert.ok(!s.lifted);
  assert.ok(s.speed > 8);
});
test('the active corner includes its exit, even beyond the named point', () => {
  for (const corner of track.corners) {
    assert.ok(corner.entry <= corner.apex && corner.apex <= corner.exit);
    const d = track.length + corner.exit - 1;
    assert.equal(track.upcoming(d).name, corner.name);
    assert.equal(track.upcoming(d).ahead, 0);
    assert.ok(Math.abs(track.upcoming(corner.entry - 50).ahead - 50) < 0.001);
  }
});
test('one lap with 10 Hz steering and 100–200 ms input delay, automatic throttle and no collisions', () => {
  for (const delay of [0.1, 0.2]) {
    const s = solo(),
      queue = Array(Math.round(delay * 120)).fill([0, false]);
    let steering = 0,
      brake = false;
    for (let i = 0; i < 120 * 120 && !s.finished; i++) {
      if (i % 12 === 0) {
        const k = track.curvature(s.distance + s.speed * delay);
        steering = clamp(Math.round((k * 14 - s.lateral * 0.13) * 10) / 10, -1, 1);
        brake = s.speed > track.targetSpeed(s.distance, 59, s.lateral) + 1;
      }
      queue.push([steering, brake]);
      tick(s, ...queue.shift());
      assert.ok(Math.abs(s.lateral) < 7.5);
      assert.equal(s.collision, 0);
    }
    assert.ok(s.finished);
    assert.equal(s.lapTimes.length, 1);
    assert.equal(s.lapTimes[0], s.time);
  }
});
test('replay records a best lap without storage, reset retains the ghost and clears old samples', () => {
  const replay = createReplay(),
    s = solo();
  for (let i = 0; i < 160; i++) {
    s.time = i / 120;
    s.heading = 0;
    s.distance = 24 * s.time;
    replay.step(s);
  }
  s.lapTimes.push(s.time);
  s.lapStart = s.time;
  s.distance = s.length;
  replay.step(s);
  assert.equal(replay.time, s.time);
  replay.reset();
  const next = solo();
  next.time = 0.25;
  next.heading = 0;
  replay.step(next);
  assert.ok(Math.abs(next.ghost.distance - 6) < 0.3);
  assert.equal(next.rivals.length, 0);
});
