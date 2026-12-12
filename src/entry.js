import './style.css';
import { showLoadError } from './menu.js';
import { createPlayweftSoloClient } from './playweft-solo-client.js';

const platform = createPlayweftSoloClient();
window.addEventListener('pagehide', () => platform.destroy(), { once: true });

function loadImage(name) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve([name, image]);
    image.onerror = () => reject(new Error('Could not load ' + image.src));
    image.src = import.meta.env.BASE_URL + 'coast/' + name + '.webp';
  });
}

async function prepareRace() {
  try {
    const names = ['coast', 'car', 'tree', 'asphalt', 'rocks', 'shrubs'];
    const [{ boot }, ...images] = await Promise.all([import('./main.js'), ...names.map(loadImage)]);
    await boot(Object.fromEntries(images));
  } catch (error) {
    showLoadError(error);
  }
}

// Playweft reveals the iframe on load. Start the heavy requests in the next task.
function scheduleRace() {
  setTimeout(prepareRace, 0);
}
if (document.readyState === 'complete') scheduleRace();
else window.addEventListener('load', scheduleRace, { once: true });
