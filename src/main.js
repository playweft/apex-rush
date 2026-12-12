import './style.css';
import { createAudio } from './audio.js';
import { createReplay } from './ghost.js';
import { horizonRollTarget } from './camera-motion.js';
import { createWorld } from './world.js';
import {
  createRace,
  stepRace,
  position,
  formatTime,
  screenTilt,
  tiltSteer,
  clamp,
  NITRO_MINIMUM,
} from './physics.js';
import { createPlayweftSoloClient } from './playweft-solo-client.js';
const $ = (id) => document.getElementById(id);
// Keep long presses on the play surface from opening a browser menu.
$('game').addEventListener('contextmenu', (event) => event.preventDefault());
const platform = createPlayweftSoloClient();
const sound = createAudio(),
  replay = createReplay();
let world,
  race,
  phase = 'loading',
  beforePause = 'racing',
  count = 3,
  keys = {},
  last = performance.now(),
  accumulator = 0,
  smoothedSteer = 0,
  lap = 1,
  lapNoticeUntil = 0;
let laps = 3;
let brakePlan = null;
function selectMode(n) {
  laps = n;
  $('classic').setAttribute('aria-pressed', String(laps === 3));
  $('quick').setAttribute('aria-pressed', String(laps === 1));
}
$('quick').onclick = () => selectMode(1);
$('classic').onclick = () => selectMode(3);
$('sound').setAttribute('aria-pressed', String(!sound.muted));
$('sound').onclick = () => {
  sound.toggle();
  $('sound').setAttribute('aria-pressed', String(!sound.muted));
};
function fail(error) {
  console.error(error);
  world?.renderer.setAnimationLoop(null);
  if (race) clearInput();
  setPhase('error');
  $('start').disabled = false;
  showOverlay('加载中断', '请检查网络和浏览器硬件加速设置。', '重新加载');
  $('start').onclick = () => location.reload();
}
async function boot() {
  try {
    world = await createWorld($('track'), fail);
    if (phase === 'error') return;
    race = createRace(world.length);
    let path = '';
    for (let d = 0; d < world.length; d += 6) {
      const { p } = world.frame(d);
      path += (d === 0 ? 'M' : 'L') + Math.round(p.x) + ' ' + Math.round(p.z);
    }
    $('route').setAttribute('d', path + 'Z');
    world.draw(race, 0, true, 0);
    $('start').textContent = '开始比赛';
    $('start').disabled = false;
    $('motion').disabled = false;
    setPhase('ready');
    last = performance.now();
    await world.renderer.setAnimationLoop(tick);
  } catch (error) {
    fail(error);
  }
}
let gyro = false,
  sensorPending = false,
  neutral = null,
  lastTilt = null,
  sensorDeadline = 0,
  orientation = screen.orientation?.angle ?? window.orientation ?? 0;
const motionStatus = (text) => ($('motion-status').textContent = text);
function setGyro(enabled) {
  gyro = enabled;
  document.body.classList.toggle('motion-on', enabled);
  $('motion').setAttribute('aria-pressed', String(enabled));
  $('motion').textContent = enabled ? '关闭重力转向' : '启用重力转向';
  $('calibrate').hidden = !enabled;
  $('recenter').hidden = !enabled;
  if (!enabled) {
    neutral = null;
    smoothedSteer = 0;
  }
}
function calibrate() {
  if (lastTilt === null) {
    motionStatus('等待方向数据，请轻轻倾斜手机后再回正。');
    return;
  }
  neutral = lastTilt;
  race.motionInput = 0;
  smoothedSteer = 0;
  motionStatus('已回正 · 自动油门');
}
$('calibrate').onclick = calibrate;
$('recenter').onclick = calibrate;
$('motion').onclick = async () => {
  if (gyro || sensorPending) {
    sensorPending = false;
    setGyro(false);
    motionStatus('已切换为手动驾驶');
    return;
  }
  if (!window.isSecureContext || !window.DeviceOrientationEvent) {
    motionStatus('当前设备不支持，请使用触控。');
    return;
  }
  $('motion').disabled = true;
  try {
    if (
      typeof DeviceOrientationEvent.requestPermission === 'function' &&
      (await DeviceOrientationEvent.requestPermission()) !== 'granted'
    ) {
      motionStatus('未获授权，请使用触控。');
      return;
    }
    neutral = null;
    lastTilt = null;
    sensorPending = true;
    $('motion').textContent = '取消校准';
    sensorDeadline = performance.now() + 4500;
    motionStatus('保持握姿，正在校准…');
  } catch {
    motionStatus('传感器无法启用。请用手机浏览器直接打开，或使用触控。');
  } finally {
    $('motion').disabled = false;
  }
};
window.addEventListener('deviceorientation', (event) => {
  if (document.hidden || (!gyro && !sensorPending)) return;
  const nextOrientation = screen.orientation?.angle ?? window.orientation ?? 0;
  if (nextOrientation !== orientation) {
    orientation = nextOrientation;
    neutral = null;
    smoothedSteer = 0;
    world.resetHorizon();
    if (phase === 'racing' || phase === 'countdown') pause();
  }
  const value = screenTilt(event.beta, event.gamma, orientation);
  if (value === null) return;
  lastTilt = value;
  if (neutral === null) {
    neutral = value;
    race.motionInput = 0;
    setGyro(true);
    sensorPending = false;
    motionStatus('重力转向已开启 · 自动油门');
  }
});
const mapping = {
  ArrowUp: 'gas',
  KeyW: 'gas',
  ArrowDown: 'brake',
  KeyS: 'brake',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'boost',
};
function clearInput() {
  keys = {};
  if (race) race.motionInput = 0;
  document.querySelectorAll('.touch .active').forEach((b) => b.classList.remove('active'));
  smoothedSteer = 0;
}
window.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && !event.repeat) {
    event.preventDefault();
    pause();
    return;
  }
  if (!$('overlay').hidden) {
    if (event.key === 'Tab') {
      const controls = [...$('overlay').querySelectorAll('button:not(:disabled),summary,a[href]')].filter(
        (el) => el.getClientRects().length > 0,
      );
      const first = controls[0],
        lastControl = controls.at(-1);
      if (
        event.shiftKey &&
        (document.activeElement === first || !$('overlay').contains(document.activeElement))
      ) {
        event.preventDefault();
        lastControl?.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === lastControl || !$('overlay').contains(document.activeElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    }
    return;
  }
  if (event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter'))
    return;
  if (mapping[event.code]) {
    event.preventDefault();
    keys[mapping[event.code]] = true;
  }
});
window.addEventListener('keyup', (event) => {
  if (mapping[event.code]) {
    event.preventDefault();
    keys[mapping[event.code]] = false;
  }
});
for (const button of document.querySelectorAll('[data-key]')) {
  const release = (event) => {
    event.preventDefault();
    keys[button.dataset.key] = false;
    button.classList.remove('active');
  };
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    keys[button.dataset.key] = true;
    button.classList.add('active');
  });
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
}
function setPhase(value) {
  phase = value;
  document.body.dataset.phase = value;
  if (value !== 'racing' && race) sound.update(race, false);
  $('pause-info').hidden = value !== 'paused';
  $('restart').hidden = value !== 'paused';
  const driving = value === 'racing' || value === 'countdown';
  $('race-ui').inert = !driving;
  $('overlay').hidden = driving;
  $('results').hidden = value !== 'finished';
  $('intro').hidden = value === 'paused' || value === 'finished';
}
function showOverlay(title, description, button) {
  $('overlay').hidden = false;
  $('menu-title').textContent = title;
  $('intro').textContent = description;
  $('start').textContent = button;
  $('instructions').open = false;
  $('start').focus({ preventScroll: true });
}
function start(restart = false) {
  if (!race || phase === 'error') return;
  sound.unlock();
  if (sensorPending) {
    motionStatus('校准中，轻微倾斜手机，或点按关闭。');
    return;
  }
  if (gyro && (lastTilt === null || neutral === null)) {
    motionStatus('等待重新校准，请轻轻倾斜手机，或关闭重力转向使用触控。');
    return;
  }
  clearInput();
  if (phase === 'paused' && !restart) {
    setPhase(beforePause);
    $('start').blur();
    last = performance.now();
    return;
  }
  race = createRace(world.length, laps);
  brakePlan = null;
  replay.reset();
  $('total').textContent = laps;
  lap = 1;
  lapNoticeUntil = 0;
  setPhase('countdown');
  count = 3;
  accumulator = 0;
  $('overlay').hidden = true;
  $('pause').disabled = false;
  $('instructions').open = false;
  $('notice').textContent = '';
  $('start').blur();
}
function pause() {
  if (phase === 'racing' || phase === 'countdown') {
    beforePause = phase;
    $('pause-info').textContent = '第 ' + lap + ' / ' + race.laps + ' 圈　' + formatTime(race.time);
    setPhase('paused');
    clearInput();
    $('countdown').textContent = '';
    showOverlay('已暂停', '', '继续比赛');
  } else if (phase === 'paused') start();
}
$('start').onclick = () => start();
$('restart').onclick = () => start(true);
$('pause').onclick = pause;
function suspendMotion() {
  clearInput();
  if (gyro) {
    lastTilt = null;
    neutral = null;
    world.resetHorizon();
    motionStatus('返回后将重新校准。');
  }
  if (phase === 'racing' || phase === 'countdown') pause();
}
window.addEventListener('blur', suspendMotion);
window.addEventListener('focus', () => {
  if (sensorPending) sensorDeadline = performance.now() + 4500;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspendMotion();
  else {
    if (gyro) {
      lastTilt = null;
      neutral = null;
      motionStatus('保持握姿，等待重新校准。');
    }
    if (sensorPending) sensorDeadline = performance.now() + 4500;
  }
});

function finish() {
  setPhase('finished');
  $('pause').disabled = true;
  $('countdown').textContent = '';
  const place = position(race);
  $('result-position').textContent = `${place} / 6`;
  $('result-time').textContent = formatTime(race.time);
  $('result-best').textContent = formatTime(Math.min(...race.lapTimes, race.time));
  const first = Math.min(...race.rivals.map((r) => r.finishTime ?? Infinity));
  $('gap-label').textContent = place === 1 ? '领先距离' : '落后冠军';
  $('result-gap').textContent =
    place === 1
      ? Math.round(race.distance - Math.max(...race.rivals.map((r) => r.distance))) + ' m'
      : '+' + (race.time - first).toFixed(2) + ' s';
  showOverlay(place === 1 ? '冠军！' : '比赛完成', '', '再跑一场');
}
function updateHUD() {
  const currentLap = Math.min(race.laps, race.lapTimes.length + 1);
  if (currentLap > lap && !race.finished) {
    lap = currentLap;
    lapNoticeUntil = race.time + 2;
  }
  const corner = world.upcoming(race.distance);
  const active = phase === 'racing';
  const notice = !active
    ? ''
    : race.lifted
      ? '倾斜手机，驶回路面'
      : race.impact > 4
        ? '发生碰撞'
        : Math.abs(race.lateral) > 7.5
          ? '驶回路面'
          : race.time < lapNoticeUntil
            ? lap === 3
              ? '最后一圈'
              : '第 2 圈'
            : '';
  if ($('notice').textContent !== notice) $('notice').textContent = notice;
  $('notice').hidden = !notice;

  brakePlan = active ? world.brakeAdvice(race, brakePlan) : null;
  const braking = !!brakePlan;
  $('corner-hint').hidden = !active || !!notice || (!braking && (corner.ahead === 0 || corner.ahead > 150));
  if (!$('corner-hint').hidden)
    $('corner-hint').textContent = braking
      ? '刹车　' + brakePlan.kph + ' km/h'
      : corner.name + '　' + Math.ceil(corner.ahead / 10) * 10 + ' m';
  $('corner-hint').classList.toggle('braking', braking);
  $('position').textContent = position(race);
  $('lap').textContent = currentLap;
  const { p } = world.frame(race.distance);
  $('marker').setAttribute('cx', p.x);
  $('marker').setAttribute('cy', p.z);
  $('speed').textContent = (race.forwardSpeed < -0.5 ? '−' : '') + Math.round(race.speed * 3.6);
  $('nitro').style.strokeDashoffset = 100 - race.nitro;
  const low = race.nitro < NITRO_MINIMUM && !race.boosting;
  document.querySelector('[data-key=boost]').classList.toggle('firing', race.boosting);
  document.querySelector('[data-key=boost]').classList.toggle('unavailable', low);

  document.querySelector('.nitro-meter').setAttribute('aria-valuenow', Math.round(race.nitro));
}
function tick(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (sensorPending && !document.hidden && now > sensorDeadline) {
    sensorPending = false;
    setGyro(false);
    motionStatus('未收到传感器数据，可切换到手机浏览器或使用触控。');
  }
  if (phase === 'countdown') {
    count -= dt;
    if (count <= 0) setPhase('racing');
    $('countdown').textContent = count > 0 ? Math.ceil(count) : 'GO';
  }
  if (phase === 'racing' && race.time > 0.5 && $('countdown').textContent) $('countdown').textContent = '';
  if (phase === 'ready') {
    world.draw(race, dt, true, 0);
    return;
  }
  if (phase === 'paused') {
    world.draw(race, 0, false, 0);
    return;
  }
  const tilt = gyro && lastTilt !== null && neutral !== null ? tiltSteer(lastTilt, neutral) : 0;
  const desired = keys.left ? -1 : keys.right ? 1 : tilt;
  smoothedSteer = gyro ? desired : smoothedSteer + (desired - smoothedSteer) * (1 - Math.exp(-dt * 10));
  if (phase === 'racing') {
    accumulator += dt;
    while (accumulator >= 1 / 120) {
      stepRace(
        race,
        { steer: smoothedSteer, motion: gyro, gas: keys.gas || gyro, brake: keys.brake, boost: keys.boost },
        1 / 120,
        world.curvature(race.distance),
        world,
      );
      replay.step(race);
      accumulator -= 1 / 120;
      if (race.finished) {
        finish();
        break;
      }
    }
  }
  if (phase === 'racing' || phase === 'countdown') updateHUD();
  sound.update(race, phase === 'racing', !!(keys.gas || gyro) && !keys.brake && !race.lifted);
  world.draw(
    race,
    dt,
    phase === 'finished',
    horizonRollTarget(lastTilt, neutral, gyro && (phase === 'racing' || phase === 'countdown')),
  );
}
$('motion').disabled = true;
boot();
window.addEventListener('pagehide', () => platform.destroy(), { once: true });
