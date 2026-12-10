// Hideout lab (dev preview page, public/dev/hideouts.html). Loaded as an external module so it runs under the
// app's Content-Security-Policy (script-src 'self' forbids inline scripts).
import { hideoutSceneSVG, HIDEOUT_SCENE_VERSION } from '/js/hideouts.js';
import { hideoutInfo } from '/shared/formulas.js';

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 25, 60];
const MAX_BYTES = 30 * 1024;
const $ = (id) => document.getElementById(id);
const sizes = [];

function cell(level, w, h, mood, caption = true) {
  const svg = hideoutSceneSVG(level, { width: w, height: h, mood });
  sizes.push(svg.length);
  const over = svg.length > MAX_BYTES ? ' over' : '';
  const cap = caption ? `<figcaption><b>${level} · ${hideoutInfo(level).name}</b> · ${(svg.length / 1024).toFixed(1)} KB</figcaption>` : '';
  return `<figure><div class="frame${over}" style="width:${w}px;height:${h}px">${svg}</div>${cap}</figure>`;
}

function render() {
  const mood = $('mood').value;
  const lv = Math.max(1, Number($('level').value) || 1);
  sizes.length = 0;
  const t0 = performance.now();
  $('large').innerHTML = LEVELS.map((l) => cell(l, 640, 360, mood)).join('');
  $('card').innerHTML = LEVELS.map((l) => cell(l, 320, 180, mood)).join('');
  $('thumb').innerHTML = LEVELS.map((l) => cell(l, 160, 90, mood, false)).join('');
  $('crops').innerHTML = [[960, 200], [360, 360], [240, 320]].map(([w, h]) => cell(lv, w, h, mood)).join('');
  const ms = performance.now() - t0, avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
  $('stats').textContent = `v${HIDEOUT_SCENE_VERSION} · ${sizes.length} scenes in ${ms.toFixed(0)} ms · avg ${(avg / 1024).toFixed(1)} KB · max ${(Math.max(...sizes) / 1024).toFixed(1)} KB`;
  history.replaceState(null, '', `?mood=${mood}&level=${lv}`);
}

const q = new URLSearchParams(location.search);
$('mood').value = q.get('mood') ?? 'night';
$('level').value = q.get('level') ?? 10;
$('mood').addEventListener('change', render);
$('level').addEventListener('change', render);
render();
