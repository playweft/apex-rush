// All sounds are synthesised locally. Create the context only after a gesture.
export function createAudio() {
  let ctx,
    master,
    engine,
    second,
    wind,
    tyres,
    turbo,
    impact,
    filter,
    gear = 0,
    shiftAt = 0,
    previousImpact = 0;
  let muted = false,
    playingSound = false;
  try {
    muted = localStorage.getItem('apex-muted') === '1';
  } catch {}
  function init() {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.connect(master);
    function oscillator(type, volume) {
      const osc = ctx.createOscillator(),
        amp = ctx.createGain();
      osc.type = type;
      amp.gain.value = volume;
      osc.connect(amp).connect(filter);
      osc.start();
      return osc;
    }
    engine = oscillator('sawtooth', 0.105);
    second = oscillator('triangle', 0.16);
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    function noise(freq, q) {
      const src = ctx.createBufferSource(),
        pass = ctx.createBiquadFilter(),
        amp = ctx.createGain();
      src.buffer = buffer;
      src.loop = true;
      pass.type = 'bandpass';
      pass.frequency.value = freq;
      pass.Q.value = q;
      amp.gain.value = 0;
      src.connect(pass).connect(amp).connect(master);
      src.start();
      return amp.gain;
    }
    wind = noise(440, 0.6);
    tyres = noise(1600, 5);
    turbo = noise(2600, 1);
    impact = noise(120, 0.7);
  }
  function unlock() {
    if (muted || typeof AudioContext === 'undefined') return;
    try {
      if (!ctx) init();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      muted = true;
    }
  }
  function toggle() {
    muted = !muted;
    try {
      localStorage.setItem('apex-muted', muted ? '1' : '0');
    } catch {}
    if (muted && master) master.gain.value = 0;
    else unlock();
  }
  function update(s, playing, gas) {
    if (!master) return;
    const t = ctx.currentTime;
    if (playingSound !== (!muted && playing)) {
      playingSound = !muted && playing;
      master.gain.setTargetAtTime(playingSound ? 0.52 : 0, t, 0.03);
    }
    if (muted || !playing) return;
    const next = Math.min(5, Math.floor(s.speed / 12));
    if (next !== gear) {
      gear = next;
      shiftAt = t;
    }
    const rpm = 44 + Math.min(130, s.speed * 7.6 - gear * 69);
    const pitch = rpm * (t - shiftAt < 0.095 ? 0.86 : 1);
    engine.frequency.setTargetAtTime(pitch, t, 0.055);
    second.frequency.setTargetAtTime(pitch * 2.008, t, 0.055);
    filter.frequency.setTargetAtTime(175 + (gas ? 365 * (s.throttle ?? 1) : 0) + pitch * 1.5, t, 0.07);
    wind.setTargetAtTime(0.014 + s.speed * 0.003, t, 0.1);
    const scrub = Math.max(0, (s.slip || 0) - 1.65);
    tyres.setTargetAtTime(Math.min(0.37, scrub * 0.1 + (s.drift || 0) * 0.14), t, 0.055);
    turbo.setTargetAtTime(s.boosting ? 0.19 : 0, t, 0.07);
    if (s.impact > previousImpact + 1.6) {
      impact.setValueAtTime(Math.min(1, s.impact * 0.085), t);
      impact.setTargetAtTime(0, t, 0.09);
    }
    previousImpact = s.impact || 0;
  }
  return {
    toggle,
    unlock,
    update,
    get muted() {
      return muted;
    },
  };
}
