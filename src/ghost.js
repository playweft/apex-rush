import { wrapAngle } from './vehicle-dynamics.js';
const key = 'apex-coast-best-v2';
const interval = 0.1;
function load() {
  try {
    const record = JSON.parse(localStorage.getItem(key));
    if (
      record?.time > 0 &&
      Array.isArray(record.path) &&
      record.path.length > 1 &&
      record.path.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))
    )
      return record;
  } catch {}
  return null;
}

// Store only compact road coordinates. The replay never participates in physics.
export function createReplay() {
  let best = load(),
    path = [],
    lap = 0;
  function reset() {
    path = [];
    lap = 0;
  }
  function step(s) {
    const t = s.time - (s.lapStart ?? 0);
    if (s.lapTimes.length > lap) {
      const time = s.lapTimes[lap];
      if (path.length > 1 && time < 600 && (!best || time < best.time)) {
        best = { time, path };
        try {
          localStorage.setItem(key, JSON.stringify(best));
        } catch {}
      }
      path = [];
      lap++;
    }
    if (path.length * interval <= t && path.length < 6000)
      path.push([
        Math.round((s.distance - lap * s.length) * 100),
        Math.round(s.lateral * 1000),
        Math.round(s.heading * 1000),
      ]);
    s.ghost = null;
    if (!best || s.finished || t >= best.time) return;
    const f = t / interval,
      i = Math.floor(f),
      a = best.path[i],
      b = best.path[i + 1];
    if (!a || !b) return;
    const u = f - i;
    s.ghost = {
      distance: (a[0] + (b[0] - a[0]) * u) / 100 + lap * s.length,
      lateral: (a[1] + (b[1] - a[1]) * u) / 1000,
      heading: a[2] / 1000 + wrapAngle((b[2] - a[2]) / 1000) * u,
    };
  }
  return {
    step,
    reset,
    get time() {
      return best?.time;
    },
  };
}
