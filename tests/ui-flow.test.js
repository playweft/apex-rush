import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as physics from '../src/physics.js';
import { horizonRollTarget } from '../src/camera-motion.js';

// Execute the real UI controller against a small DOM adapter, without WebGL.
async function harness({ autoLoad = true } = {}) {
  const html = fs.readFileSync('index.html', 'utf8');
  let document;
  class Element {
    constructor() {
      this.textContent = '';
      this.innerHTML = '';
      this.hidden = false;
      this.disabled = false;
      this.style = {};
      this.dataset = {};
      this.attrs = {};
      this.events = {};
      this.classes = new Set();
      this.classList = {
        toggle: (name, on) => (on ? this.classes.add(name) : this.classes.delete(name)),
        remove: (name) => this.classes.delete(name),
      };
    }
    addEventListener(name, fn) {
      this.events[name] = fn;
    }
    setAttribute(name, value) {
      this.attrs[name] = value;
    }
    focus() {
      document.activeElement = this;
    }
    blur() {
      document.activeElement = null;
    }
  }
  const nodes = Object.fromEntries([...html.matchAll(/id="([^"]+)"/g)].map((m) => [m[1], new Element()]));
  for (const [, id] of html.matchAll(/<button id="([^"]+)"[^>]* disabled/g)) nodes[id].disabled = true;
  const buttons = ['left', 'right', 'gas', 'brake', 'boost'].map((key) => {
    const b = new Element();
    b.dataset.key = key;
    return b;
  });
  const extra = { '.nitro': new Element(), '.nitro-meter': new Element(), '[data-key=boost]': buttons[4] };
  document = {
    body: new Element(),
    hidden: false,
    activeElement: null,
    events: {},
    getElementById: (id) => {
      assert.ok(nodes[id], `missing DOM node: ${id}`);
      return nodes[id];
    },
    querySelector: (selector) => {
      assert.ok(extra[selector], selector);
      return extra[selector];
    },
    querySelectorAll: (selector) => (selector === '[data-key]' ? buttons : []),
    addEventListener(name, fn) {
      this.events[name] = fn;
    },
  };
  const window = {
    events: {},
    addEventListener(name, fn) {
      this.events[name] = fn;
    },
    isSecureContext: true,
  };
  const requests = [];
  const tasks = [];
  const run = (code) => vm.runInContext(code, context);
  const script = (name) =>
    fs.readFileSync('src/' + name + '.js', 'utf8').replace(/^import [^;]+;/gm, '').replace(/^export /gm, '');
  const context = vm.createContext({
    ...physics,
    createAudio: () => ({ update() {}, unlock() {} }),
    createReplay: () => ({ reset() {}, step() {} }),
    horizonRollTarget,
    document,
    window,
    screen: { orientation: { angle: 0 } },
    performance: { now: () => 0 },
    HTMLButtonElement: Element,
    requestAnimationFrame() {},
    location: { reload() {} },
    createWorld: () => ({
      length: 2600,
      frame: () => ({ p: { x: 1, z: 2 } }),
      renderer: { setAnimationLoop() {} },
      resetHorizon() {},
      draw() {},
      curvature: () => 0,
      upcoming: () => ({ name: '发卡弯', ahead: 100 }),
      brakeAdvice: () => null,
    }),
    createPlayweftSoloClient: () => ({ destroy() {} }),
    setTimeout: (fn) => tasks.push(fn),
    Image: class {
      constructor() {
        requests.push(this);
      }
    },
    loadController() {
      run(script('main'));
      return { boot: run('boot') };
    },
  });
  run(script('menu'));
  run(
    script('entry')
      .replace("import('./main.js')", 'loadController()')
      .replace('import.meta.env.BASE_URL', "'/apex-rush/'"),
  );
  if (autoLoad) {
    window.events.load();
    const ready = tasks.shift()();
    requests.forEach((image) => image.onload());
    await ready;
  }
  return { nodes, document, run, window, tasks, requests };
}

test('menu works before load and the race waits for the last texture', async () => {
  const { nodes, run, window, tasks, requests, document } = await harness({ autoLoad: false });
  nodes.quick.onclick();
  assert.equal(nodes.quick.attrs['aria-pressed'], 'true');
  assert.equal(nodes.start.disabled, true);
  assert.equal(nodes.motion.disabled, true);
  assert.equal(tasks.length, 0);
  window.events.load();
  assert.equal(run('typeof boot'), 'undefined');
  assert.equal(requests.length, 0);
  const ready = tasks.shift()();
  assert.equal(run('typeof boot'), 'function');
  assert.equal(new Set(requests.map((image) => image.src)).size, 6);
  assert.ok(requests.every((image) => image.src.startsWith('/apex-rush/coast/')));
  requests.slice(1).forEach((image) => image.onload());
  await Promise.resolve();
  assert.equal(nodes.start.disabled, true);
  requests[0].onload();
  await ready;
  assert.equal(document.body.dataset.phase, 'ready');
  assert.equal(nodes.start.disabled, false);
  assert.equal(nodes.motion.disabled, false);
  nodes.start.onclick();
  assert.equal(run('race.laps'), 1);
});

test('an unavailable race texture leaves a working reload button', async () => {
  const { window, tasks, requests, nodes, document, run } = await harness({ autoLoad: false });
  window.events.load();
  const ready = tasks.shift()();
  requests[0].onerror();
  await ready;
  assert.equal(document.body.dataset.phase, 'error');
  assert.equal(nodes.start.disabled, false);
  assert.equal(nodes.start.textContent, '重新加载');
  run('location.reload = () => { location.reloaded = true; }');
  nodes.start.onclick();
  assert.equal(run('location.reloaded'), true);
});

test('race, pause, resume and finish show only the relevant controls', async () => {
  const h = await harness();
  h.run('start()');
  assert.equal(h.document.body.dataset.phase, 'countdown');
  assert.equal(h.nodes.overlay.hidden, true);
  assert.equal(h.nodes['race-ui'].inert, false);
  h.run('pause()');
  assert.equal(h.document.body.dataset.phase, 'paused');
  assert.equal(h.nodes.overlay.hidden, false);
  assert.equal(h.nodes['race-ui'].inert, true);
  assert.equal(h.nodes.intro.hidden, true);
  assert.equal(h.nodes['menu-title'].textContent, '已暂停');
  assert.equal(h.document.activeElement, h.nodes.start);
  h.run('start()');
  assert.equal(h.nodes.overlay.hidden, true);
  h.run('race.time=82.5; finish()');
  assert.equal(h.document.body.dataset.phase, 'finished');
  assert.equal(h.nodes.results.hidden, false);
  assert.equal(h.nodes['result-time'].textContent, '01:22.50');
  h.run('start()');
  assert.equal(h.nodes.results.hidden, true);
  assert.equal(h.document.body.dataset.phase, 'countdown');
});

test('important race notices replace corner advice instead of overlapping it', async () => {
  const h = await harness();
  h.run("setPhase('racing');race.lateral=9;updateHUD()");
  assert.equal(h.nodes.notice.textContent, '驶回路面');
  assert.equal(h.nodes['corner-hint'].hidden, true);
  h.run('race.lateral=0;updateHUD()');
  assert.equal(h.nodes.notice.textContent, '');
  assert.equal(h.nodes['corner-hint'].hidden, false);
});

test('motion mode updates control presentation and accessible toggle state', async () => {
  const h = await harness();
  h.run('setGyro(true)');
  assert.ok(h.document.body.classes.has('motion-on'));
  assert.equal(h.nodes.motion.attrs['aria-pressed'], 'true');
  h.run('setGyro(false)');
  assert.equal(h.document.body.classes.has('motion-on'), false);
  assert.equal(h.nodes.recenter.hidden, true);
});

test('menu keyboard input cannot accidentally hold the throttle', async () => {
  const h = await harness();
  h.nodes.overlay.hidden = false;
  h.run("window.events.keydown({code:'ArrowUp',target:{},preventDefault(){}})");
  assert.equal(h.run('!!keys.gas'), false);
});
