import { motionTarget } from './motion-controls.js';
// World-space arcade vehicle. Assistance only contributes front-wheel input.
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const steeringLimit = (speed) =>
  Math.min(0.55, Math.atan(((28 + 8 * Math.exp(-((speed / 25) ** 2))) * 2.6) / (speed * speed + 35)));
export const straightRoad = {
  frame(distance, lateral = 0) {
    return {
      p: { x: -lateral, y: 0, z: distance },
      dir: { x: 0, y: 0, z: 1 },
      right: { x: -1, y: 0, z: 0 },
    };
  },
  project(x, z) {
    return {
      distance: z,
      lateral: -x,
      p: { x: 0, y: 0, z },
      dir: { x: 0, y: 0, z: 1 },
      right: { x: -1, y: 0, z: 0 },
    };
  },
};
export function initializeVehicle(v, track = straightRoad) {
  v.yawRate ??= 0;
  v.steerAngle ??= 0;
  v.collision ??= 0;
  v.impact ??= 0;
  v.slip ??= 0;
  v.reverseWait ??= 0;
  if (v.x === undefined) {
    const f = track.frame(v.distance, v.lateral);
    v.x = f.p.x;
    v.z = f.p.z;
    v.yaw = Math.atan2(f.dir.x, f.dir.z) - (v.heading ?? 0);
    v.vx = Math.sin(v.yaw) * (v.speed ?? 0);
    v.vz = Math.cos(v.yaw) * (v.speed ?? 0);
  }
  v.yaw ??= 0;
  v.vx ??= 0;
  v.vz ??= 0;
  updateRoadPosition(v, track);
}
export function updateRoadPosition(v, track = straightRoad) {
  const road = track.project(v.x, v.z, v.distance);
  v.road = road;
  v.distance = road.distance;
  v.lateral = road.lateral;
  v.heading = wrapAngle(Math.atan2(road.dir.x, road.dir.z) - v.yaw);
  v.lateralVelocity = v.vx * road.right.x + v.vz * road.right.z;
  v.forwardSpeed = v.vx * Math.sin(v.yaw) + v.vz * Math.cos(v.yaw);
  v.speed = Math.hypot(v.vx, v.vz);
}
export function stepVehicle(v, input, dt, track = straightRoad) {
  if (!v.road) initializeVehicle(v, track);
  v.braking = !!input.brake;
  v.collision = Math.max(0, v.collision - dt);
  v.impact *= Math.exp(-dt * 8);
  const fx = Math.sin(v.yaw),
    fz = Math.cos(v.yaw),
    rx = -fz,
    rz = fx;
  let forward = v.vx * fx + v.vz * fz,
    side = v.vx * rx + v.vz * rz;
  const offroad = Math.abs(v.lateral) > 7.5,
    limit = offroad ? 24 : v.boosting ? 76 : (input.cruise ?? 59);
  v.throttle = input.brake ? 0 : Math.min(1, (v.throttle ?? 1) + dt * 3.2);
  if (input.brake) {
    if (forward > 0.3) {
      forward = Math.max(0, forward - 30 * dt);
      v.reverseWait = 0;
    } else {
      v.reverseWait += dt;
      if (v.reverseWait > 0.4) forward = Math.max(-8, forward - 10 * dt);
    }
  } else {
    v.reverseWait = 0;
    if (input.gas || v.boosting) {
      forward =
        forward > limit
          ? Math.max(limit, forward - (offroad ? 45 : 14) * dt)
          : Math.min(
              limit,
              forward + (v.boosting ? 23 : (14 - 4 * clamp(forward / 59, 0, 1)) * v.throttle) * dt,
            );
    } else forward = Math.sign(forward) * Math.max(0, Math.abs(forward) - 10 * dt);
  }
  if (offroad && forward > 24) forward = Math.max(24, forward - 45 * dt);
  let requested = clamp(input.steer || 0, -1, 1) * steeringLimit(v.speed);
  if (input.headingGuard && !input.motion) requested = guardHeading(v, requested, track);
  // Steering return centres the front wheels, not the vehicle's world heading.
  v.steerAngle += (requested - v.steerAngle) * (1 - Math.exp(-dt * (input.motion ? 38 : 14)));
  let desiredYaw = clamp((-forward * Math.tan(v.steerAngle)) / 2.6, -2.2, 2.2);
  // Low-speed wall contact can remove the motion needed for wheel steering.
  // Gradual yaw recovery keeps auto-throttle from pinning the nose to the rail.
  if (
    input.headingGuard &&
    input.gas &&
    !input.brake &&
    forward >= -0.5 &&
    v.speed < 8 &&
    Math.abs(v.lateral) > 8 &&
    v.heading * Math.sign(v.lateral) > 0.12 &&
    Math.abs(v.heading) < 2.6
  ) {
    const target = -Math.sign(v.lateral) * 0.07;
    desiredYaw = clamp((v.heading - target) * 2, -0.8, 0.8);
  }
  const load = clamp((Math.abs(forward * desiredYaw) - 9) / 16, 0, 1);
  const drift = input.brake && forward > 12 && !offroad ? load : 0;
  v.drift = (v.drift ?? 0) + (drift - (v.drift ?? 0)) * (1 - Math.exp(-dt * 6));
  v.yawRate +=
    (desiredYaw * (1 + v.drift * 0.09) - v.yawRate) * (1 - Math.exp(-dt * (input.motion ? 15 : 10)));
  const grip = offroad ? 12 : 30 - v.drift * 7;
  side += clamp(-side * (input.motion ? 16 : 12), -grip, grip) * dt;
  v.slip = Math.abs(side);
  v.vx = fx * forward + rx * side;
  v.vz = fz * forward + rz * side;
  v.yaw = wrapAngle(v.yaw + v.yawRate * dt);
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  updateRoadPosition(v, track);
  resolveBarrier(v, track);
}
export function resolveBarrier(v, track = straightRoad) {
  if (!v.road) initializeVehicle(v, track);
  const halfWidth = 0.95 * Math.abs(Math.cos(v.heading)) + 1.95 * Math.abs(Math.sin(v.heading));
  const penetration = Math.abs(v.lateral) - (10.375 - halfWidth);
  if (penetration <= 0) return;
  const sign = Math.sign(v.lateral),
    nx = v.road.right.x * sign,
    nz = v.road.right.z * sign;
  v.x -= nx * (penetration + 0.001);
  v.z -= nz * (penetration + 0.001);
  const normalSpeed = v.vx * nx + v.vz * nz;
  if (normalSpeed > 0) {
    const tx = -nz,
      tz = nx,
      tangentSpeed = v.vx * tx + v.vz * tz;
    const friction = 1 - Math.min(0.35, normalSpeed * 0.015);
    v.vx = tx * tangentSpeed * friction - nx * normalSpeed * 0.12;
    v.vz = tz * tangentSpeed * friction - nz * normalSpeed * 0.12;
    // Dampen spin from impact; do not align the car with the road.
    if (v.yawRate * sign < 0) v.yawRate *= 0.4;
    if (normalSpeed > 1) {
      v.collision = 0.8;
      v.impact = Math.max(v.impact, normalSpeed);
    }
  }
  updateRoadPosition(v, track);
}
export function resolveVehicleContact(a, b, track = straightRoad) {
  if (!a.road) initializeVehicle(a, track);
  if (!b.road) initializeVehicle(b, track);
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (dx * dx + dz * dz > 20) return false;
  const axes = (v) => [
    { x: Math.sin(v.yaw), z: Math.cos(v.yaw) },
    { x: -Math.cos(v.yaw), z: Math.sin(v.yaw) },
  ];
  const aa = axes(a),
    bb = axes(b);
  const extent = (basis, n) =>
    1.95 * Math.abs(basis[0].x * n.x + basis[0].z * n.z) +
    0.95 * Math.abs(basis[1].x * n.x + basis[1].z * n.z);
  let depth = Infinity,
    normal;
  for (const axis of [...aa, ...bb]) {
    const signed = dx * axis.x + dz * axis.z,
      overlap = extent(aa, axis) + extent(bb, axis) - Math.abs(signed);
    if (overlap <= 0) return false;
    if (overlap < depth) {
      depth = overlap;
      const sign = Math.sign(signed) || 1;
      normal = { x: axis.x * sign, z: axis.z * sign };
    }
  }
  const correction = depth * 0.5 + 0.001;
  a.x -= normal.x * correction;
  a.z -= normal.z * correction;
  b.x += normal.x * correction;
  b.z += normal.z * correction;
  const closing = (a.vx - b.vx) * normal.x + (a.vz - b.vz) * normal.z;
  if (closing > 0) {
    const impulse = closing * 0.56;
    a.vx -= normal.x * impulse;
    a.vz -= normal.z * impulse;
    b.vx += normal.x * impulse;
    b.vz += normal.z * impulse;
    const spin = clamp((dx * normal.z - dz * normal.x) * impulse * 0.025, -0.5, 0.5);
    a.yawRate = clamp(a.yawRate + spin, -2.2, 2.2);
    b.yawRate = clamp(b.yawRate - spin, -2.2, 2.2);
    if (closing > 1) {
      a.collision = b.collision = 0.8;
      a.impact = Math.max(a.impact, closing);
      b.impact = Math.max(b.impact, closing);
    }
  }
  updateRoadPosition(a, track);
  updateRoadPosition(b, track);
  return true;
}
export function aiSteering(v, track, lane = 0) {
  if (!v.road) initializeVehicle(v, track);
  const lookahead = 6 + v.speed * 0.2;
  const aim = track.frame(v.distance + lookahead, lane).p;
  const dx = aim.x - v.x,
    dz = aim.z - v.z;
  const error = wrapAngle(Math.atan2(dx, dz) - v.yaw);
  const angle = -Math.atan2(2 * 2.6 * Math.sin(error), Math.max(3, Math.hypot(dx, dz)));
  return clamp(angle / steeringLimit(v.speed), -1, 1);
}

// Small heading correction, never a position correction or a centre-line target.
export function assistedSteering(v, raw, dt, track = straightRoad) {
  const manual = clamp(raw || 0, -1, 1);
  const eligible =
    v.forwardSpeed > 5 && v.collision <= 0 && Math.abs(v.heading) < 0.7 && Math.abs(v.lateral) < 7.5;
  if (!eligible) {
    v.assistWeight = 0;
    return manual;
  }
  const intent = clamp(1 - Math.abs(manual) / 0.65, 0, 1);
  const targetWeight = intent * intent;
  // Yield immediately to input; rebuild assistance gently after release.
  v.assistWeight = Math.min(
    targetWeight,
    (v.assistWeight ?? 0) + (targetWeight - (v.assistWeight ?? 0)) * (1 - Math.exp(-dt / 0.45)),
  );
  const ahead = track.frame(v.distance + clamp(v.speed * 0.22, 3, 14), v.lateral).dir;
  const error = wrapAngle(Math.atan2(ahead.x, ahead.z) - v.yaw);
  const curve = track.curvature?.(v.distance) ?? 0;
  const feedforward = curve * v.speed * 0.52 * clamp(1 - Math.abs(curve) * 24, 0, 1);
  const correction = clamp(
    ((feedforward - error * 1.55) * 2.6) / (Math.max(8, v.speed) * steeringLimit(v.speed)),
    -0.32,
    0.32,
  );
  return clamp(manual + correction * v.assistWeight, -1, 1);
}

// Predict yaw overshoot and progressively constrain wheel input, including after
// wall contact. No teleport, hard yaw clamp, extra grip or centre-line attraction.
export function guardHeading(v, wheelAngle, track = straightRoad) {
  if (v.forwardSpeed <= 0.1 || Math.abs(v.heading) > 2.6) return wheelAngle;
  const limit = ((24 - 10 * clamp((v.speed - 15) / 40, 0, 1)) * Math.PI) / 180;
  const wall = clamp((Math.abs(v.lateral) - 6.5) / 2, 0, 1);
  // Taper the outward envelope into a gentle inward angle near either rail.
  const outward = limit * (1 - wall) - 0.07 * wall;
  const lower = v.lateral < 0 ? -outward : -limit,
    upper = v.lateral > 0 ? outward : limit;
  const roadSpeed = v.vx * v.road.dir.x + v.vz * v.road.dir.z;
  const roadYawRate = -(track.curvature?.(v.distance) ?? 0) * roadSpeed;
  const predicted = v.heading + (roadYawRate - v.yawRate) * 0.18;
  const requestedYaw = (-v.forwardSpeed * Math.tan(wheelAngle)) / 2.6;
  // The closer to the allowed angle, the less outward yaw remains available.
  const safeYaw = clamp(
    requestedYaw,
    roadYawRate + (predicted - upper) * 4,
    roadYawRate + (predicted - lower) * 4,
  );
  const maxWheel = steeringLimit(v.speed);
  return clamp(-Math.atan((safeYaw * 2.6) / v.forwardSpeed), -maxWheel, maxWheel);
}

// Motion input specifies a road-relative heading, not a sustained wheel angle.
export function motionSteering(v, tilt, track = straightRoad) {
  const input = clamp(tilt || 0, -1, 1);
  if (v.forwardSpeed < -0.1) return input; // Keep manual reverse steering for recovery.
  const k = track.curvature?.(v.distance) ?? 0;
  // Leave a small outward heading error for the driver to counter in bends.
  const bendBias = -clamp(k * 4, -0.18, 0.18);
  const target = motionTarget(input, v.speed, v.lateral, bendBias);
  const roadSpeed = v.vx * v.road.dir.x + v.vz * v.road.dir.z;
  const roadYawRate = (-k * roadSpeed) / Math.max(0.35, 1 - k * v.lateral);
  const error = wrapAngle(v.heading - target);
  // When released, brake the lateral velocity before the car overshoots.
  const release = clamp(1 - Math.abs(input) * 5, 0, 1) * clamp(1 - Math.abs(k) * 120, 0, 1);
  const residual = Math.atan2(v.lateralVelocity, Math.max(4, roadSpeed)) - v.heading;
  const desiredYaw =
    roadYawRate +
    error * (5.3 + release * 4.7) +
    residual * release * 3 -
    (v.yawRate - roadYawRate) * (0.57 + 0.17 * release);
  const wheel = -Math.atan((desiredYaw * 2.6) / Math.max(3, v.forwardSpeed));
  return clamp(wheel / steeringLimit(v.speed), -1, 1);
}
