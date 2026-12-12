import { createAudio } from './audio.js';

export const $ = (id) => document.getElementById(id);
// Keep long presses on the play surface from opening a browser menu.
$('game').addEventListener('contextmenu', (event) => event.preventDefault());

export const sound = createAudio();
export let laps = 3;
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

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || $('overlay').hidden) return;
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
});

export function showOverlay(title, description, button) {
  $('overlay').hidden = false;
  $('menu-title').textContent = title;
  $('intro').textContent = description;
  $('start').textContent = button;
  $('instructions').open = false;
  $('start').focus({ preventScroll: true });
}

export function showLoadError(error) {
  console.error(error);
  document.body.dataset.phase = 'error';
  $('start').disabled = false;
  showOverlay('加载中断', '请检查网络和浏览器硬件加速设置。', '重新加载');
  $('start').onclick = () => location.reload();
}
