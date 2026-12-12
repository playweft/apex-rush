import { smoothMotionInput } from './motion-controls.js';
import {
  stepVehicle,
  assistedSteering,
  motionSteering,
  resolveVehicleContact,
  aiSteering,
  resolveBarrier,
  initializeVehicle,
  straightRoad,
} from './vehicle-dynamics.js';
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const NITRO_MINIMUM = 25;
export const NITRO_BURN_RATE = 29;
export const mod = (n, m) => ((n % m) + m) % m;
export function createRace(length, laps = 3) {
  return {
    length,
    laps,
    lapTimes: [],
    distance: 0,
    speed: 0,
    lateral: 0,
    nitro: 100,
    nitroRemaining: 0,
    boostInterrupted: false,
    boostHeld: false,
    time: 0,
    collision: 0,
    finished: false,
    boosting: false,
    rivals: Array.from({ length: 5 }, (_, i) => ({
      distance: [15, 27, 43, 57, 72][i],
      speed: 0,
      lateral: [1.1, 3.2, -2.75, 1, -1.5][i],
      pace: 41 + i * 1.24,
      nitro: 100,
      nitroRemaining: 0,
      boostInterrupted: false,
      boostHeld: false,
      boosting: false,
      aiStyle: i,
      nextBoostAt: 2 + i * 0.65,
      boostUntil: 0,
      finishTime: null,
    })),
  };
}
export function stepRace(s, input, dt, curvature = 0, track = null) {
  if (s.finished) return;
  dt = clamp(dt, 0, 0.05);
  s.time += dt;
  const road = track?.project ? track : straightRoad;
  if (!s.road) initializeVehicle(s, road);
  const neutral = input.motion && Math.abs(input.steer || 0) < 0.025 && !input.brake && !input.boost;
  s.idleShoulder = neutral && Math.abs(s.lateral) > 7.5 ? (s.idleShoulder ?? 0) + dt : 0;
  if (!neutral) s.lifted = false;
  if (s.idleShoulder > 1.25) s.lifted = true;
  if (s.lifted) input = { ...input, gas: false };
  s.motionInput = input.motion ? smoothMotionInput(s.motionInput ?? 0, input.steer || 0, dt) : 0;
  stepNitro(s, { ...input, brake: input.brake || s.forwardSpeed < 0 }, dt);
  const throttleLimit = cornerThrottle(s, input, track);
  stepVehicle(
    s,
    {
      ...input,
      throttleLimit,
      intent: input.steer ?? 0,
      steer: input.motion
        ? motionSteering(s, s.motionInput, road)
        : assistedSteering(s, input.steer, dt, road),
      headingGuard: true,
    },
    dt,
    road,
  );
  const vehicles = [s, ...s.rivals];
  for (const rival of s.rivals) {
    if (!rival.road) initializeVehicle(rival, road);
    rival.lane ??= rival.lateral;
    if (s.time > 1 && (rival.planAt ?? 0) <= s.time) {
      planLane(rival, vehicles, s.length, road);
      rival.planAt = s.time + 0.28;
    }
    const wantsBoost = chooseRivalBoost(rival, s, track);
    const cruise =
      Math.abs(rival.lateral) > 7.5
        ? 24
        : wantsBoost || rival.boosting || rival.nitroRemaining > 0
          ? 76
          : rival.pace;
    let target = track ? track.targetSpeed(rival.distance, cruise, rival.lateral) : cruise;
    if (Math.abs(rival.heading) > 1) target = Math.min(target, 8);
    target = Math.min(target, rival.trafficLimit ?? Infinity);
    const brake = rival.speed > target + 1;
    stepNitro(rival, { boost: wantsBoost, brake }, dt);
    stepVehicle(
      rival,
      {
        steer: aiSteering(rival, road, rival.lane),
        gas: !brake,
        brake,
        cruise: Math.min(target, rival.boosting ? 76 : rival.pace),
      },
      dt,
      road,
    );
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < vehicles.length; i++)
      for (let j = i + 1; j < vehicles.length; j++) resolveVehicleContact(vehicles[i], vehicles[j], road);
    for (const vehicle of vehicles) resolveBarrier(vehicle, road);
  }
  for (const rival of s.rivals)
    if (rival.distance >= s.length * s.laps && rival.finishTime === null) rival.finishTime = s.time;
  if (s.distance >= s.length * (s.lapTimes.length + 1)) {
    s.lapTimes.push(s.time - (s.lapStart ?? 0));
    s.lapStart = s.time;
  }
  if (s.distance >= s.length * s.laps) {
    s.distance = s.length * s.laps;
    s.finished = true;
    s.boosting = false;
    s.nitroRemaining = 0;
    s.braking = false;
    s.ghost = null;
  }
}
// Keeping a thumb on the pedal while braking behaves like tilt auto-gas.
// A fresh press or nitro gives the player full control of the exit.
function cornerThrottle(car, input, track) {
  if (!input.gas || car.boosting || car.forwardSpeed < 0 || !track?.targetSpeed) {
    car.brakeDistance = null;
    return 1;
  }
  if (input.brake) {
    car.brakeDistance = car.distance;
    return 0;
  }
  if (car.brakeDistance == null) return 1;
  const distance = car.distance - car.brakeDistance;
  if (distance > 150 || distance < 0) {
    car.brakeDistance = null;
    return 1;
  }
  const target = track.targetSpeed(car.distance, 59, car.lateral);
  // Feed power back in as the exit opens up, ahead of the throttle ramp.
  const ahead = track.targetSpeed(car.distance + car.speed * 0.32, 59, car.lateral);
  const release = Math.max(
    clamp((distance - 126) / 24, 0, 1),
    clamp((target - 53) / 6, 0, 1),
    clamp((ahead - target - 1) / 4, 0, 1),
  );
  return Math.max(release, clamp((target - car.speed + 1) / 5, 0, 1));
}

function planLane(car, vehicles, length, road) {
  const k = road.curvature?.(car.distance + car.speed * 0.6) ?? 0;
  const preferred = (((car.aiStyle ?? 0) % 3) - 1) * 1.65 + clamp(k * 68, -1.6, 1.6);
  const traffic = vehicles
    .filter((v) => v !== car)
    .map((v) => ({
      gap: mod(v.distance - car.distance + length / 2, length) - length / 2,
      lateral: v.lateral,
      delta: v.speed - car.speed,
    }))
    .filter((v) => v.gap > -10 && v.gap < 38);
  let best = Infinity;
  for (const lane of [car.lane, -4, -1.3, 1.3, 4]) {
    let cost = Math.abs(lane - preferred) + Math.abs(lane - car.lateral) * 0.55;
    for (const other of traffic) {
      const overlap = Math.abs(lane - other.lateral) < 2.35;
      const crosses = (lane - other.lateral) * (car.lateral - other.lateral) < 0;
      if (Math.abs(other.gap) < 7 && (overlap || crosses)) cost += 45;
      if (other.gap > 0 && other.gap + other.delta < 17 && overlap) cost += 16;
    }
    if (cost < best) {
      best = cost;
      car.lane = lane;
    }
  }
  car.trafficLimit = Infinity;
  for (const other of traffic)
    if (other.gap > 0 && other.gap < 8 && Math.abs(car.lateral - other.lateral) < 2.2 && other.delta < 0)
      car.trafficLimit = Math.max(9, car.speed + other.delta - 1);
}

// Player and AI use the same minimum burn, recharge and activation latch.
export function stepNitro(s, input, dt) {
  s.nitro ??= 100;
  s.nitroRemaining ??= 0;
  s.boostHeld ??= false;
  s.boostInterrupted ??= false;
  const pressed = !!input.boost && !s.boostHeld;
  s.boostHeld = !!input.boost;
  const canDriveBoost = s.speed > 8 && !input.brake;
  const continuing = s.boosting && input.boost;
  // Commit to a minimum burn, but consume it progressively over time.
  if (!canDriveBoost) s.boostInterrupted = true;
  if (canDriveBoost && pressed && !s.boosting && s.nitroRemaining === 0 && s.nitro >= NITRO_MINIMUM) {
    s.nitroRemaining = NITRO_MINIMUM;
    s.boostInterrupted = false;
  }
  s.boosting =
    canDriveBoost && !s.boostInterrupted && (s.nitroRemaining > 0 || (continuing && s.nitro > 0));
  if (s.boosting || s.nitroRemaining > 0) {
    const burn = Math.min(
      s.nitro,
      NITRO_BURN_RATE * dt,
      s.boosting && input.boost ? Infinity : s.nitroRemaining,
    );
    s.nitro = Math.max(0, s.nitro - burn);
    s.nitroRemaining = Math.max(0, s.nitroRemaining - burn);
  } else {
    s.nitro = clamp(s.nitro + 9 * dt, 0, 100);
  }
}
export function chooseRivalBoost(rival, race, track) {
  const style = rival.aiStyle ?? 0;
  if (
    !track ||
    rival.finishTime != null ||
    rival.speed < 30 ||
    Math.abs(rival.lateral) > 6 ||
    rival.collision > 0 ||
    Math.abs(rival.heading ?? 0) > 0.2 ||
    Math.abs(rival.lateralVelocity ?? 0) > 3
  )
    return false;
  // Reserve enough straight road for both the minimum burst and braking.
  if (
    track.targetSpeed(rival.distance, 76, rival.lateral) < 65 ||
    track.targetSpeed(rival.distance + 70, 76, rival.lateral) < 60
  )
    return false;
  const traffic = [race, ...race.rivals].filter((other) => other !== rival);
  const blocked = traffic.some((other) => {
    const ahead = mod(other.distance - rival.distance, race.length);
    return (
      ahead > 0 &&
      ahead < 12 + Math.max(0, rival.speed - other.speed) * 1.2 &&
      Math.abs(other.lateral - rival.lateral) < 2.5
    );
  });
  if (blocked) return false;
  if (race.time < (rival.boostUntil ?? 0)) return true;
  if (rival.boostHeld || rival.boosting || rival.nitroRemaining > 0 || race.time < (rival.nextBoostAt ?? 0))
    return false;
  const chasing = traffic.some(
    (other) => other.distance > rival.distance && other.distance - rival.distance < 140,
  );
  const reserve = chasing ? NITRO_MINIMUM + style * 3 : 60 + style * 5;
  if (rival.nitro < reserve) return false;
  const duration = 0.9 + style * 0.14;
  rival.boostUntil = race.time + duration;
  rival.nextBoostAt = race.time + duration + 3.5 + style * 0.6;
  return true;
}
export function position(s) {
  return (
    1 +
    s.rivals.filter((r) =>
      s.finished ? r.finishTime !== null && r.finishTime <= s.time : r.distance > s.distance,
    ).length
  );
}
export function screenTilt(beta, gamma, angle = 0) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const r = Math.PI / 180,
    a = angle * r;
  return (
    Math.asin(
      clamp(
        Math.sin(gamma * r) * Math.cos(beta * r) * Math.cos(a) + Math.sin(beta * r) * Math.sin(a),
        -1,
        1,
      ),
    ) / r
  );
}
export function tiltSteer(value, neutral) {
  const delta = value - neutral;
  return Math.abs(delta) < 2 ? 0 : clamp((delta - Math.sign(delta) * 2) / 30, -1, 1);
}
export function formatTime(seconds) {
  const cents = Math.floor(seconds * 100);
  return `${String(Math.floor(cents / 6000)).padStart(2, '0')}:${String(Math.floor(cents / 100) % 60).padStart(2, '0')}.${String(cents % 100).padStart(2, '0')}`;
}
