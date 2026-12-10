// Flash scene lab (dev preview page, public/dev/flash.html): the scene as a still (open or shut, censor on or off)
// and a Play button that runs it exactly as the game does. ?view=open|shut&censor=0|1&play=1 for screenshots.
import { flashSceneHTML, playFlash, findRevealImage } from '/js/flash.js';
import { FLASH } from '/js/flash-config.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
if (q.has('censor')) $('censor').checked = q.get('censor') !== '0';
if (q.has('view')) $('still').value = q.get('view');

async function render() {
  const href = await findRevealImage();
  $('stage').innerHTML = flashSceneHTML({ censor: $('censor').checked, state: $('still').value === 'shut' ? 'shut' : 'open', revealHref: href });
  $('info').textContent = `reveal image: ${href || 'none (plain shape)'} · config censor: ${FLASH.censor}`;
}
$('censor').addEventListener('change', render);
$('still').addEventListener('change', render);
document.querySelector('[data-play]').addEventListener('click', () => playFlash({ censor: $('censor').checked, video: $('video').checked }));
render();
if (q.has('video')) $('video').checked = q.get('video') !== '0';
if (q.get('play') === '1') playFlash({ censor: $('censor').checked, video: $('video').checked });
