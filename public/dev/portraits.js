// Portrait lab (dev preview page, public/dev/portraits.html). Loaded as an external module so it runs under the
// app's Content-Security-Policy (script-src 'self' forbids inline scripts).
import { portraitSVG, npcPortraitSVG, portraitTraits, NPC_PORTRAIT_IDS, PORTRAIT_VERSION } from '/js/portraits.js';

const ROLES = ['lookout', 'dealer', 'muscle', 'driver', 'gunrunner', 'cook', 'accountant', 'lawyer', 'hacker', 'triggerman'];
const $ = (id) => document.getElementById(id);
const sizes = [];
const MAX_BYTES = 12 * 1024;

function cell(svg, caption, px, round = false) {
  sizes.push(svg.length);
  const over = svg.length > MAX_BYTES ? ' over' : '';
  return `<figure><div class="frame${round ? ' round' : ''}${over}" style="width:${px}px;height:${px}px">${svg}</div>` +
    (caption ? `<figcaption>${caption}<br>${(svg.length / 1024).toFixed(1)} KB</figcaption>` : '') + '</figure>';
}
const describe = (t) => [t.hair, t.hat !== 'none' && t.hat, t.facial !== 'none' && t.facial, t.outfit, ...t.acc].filter(Boolean).join(' · ');

function render() {
  const base = Number($('seed').value) >>> 0;
  const mood = $('mood').value || undefined;
  sizes.length = 0;
  const t0 = performance.now();

  let html = '';
  for (let i = 0; i < 40; i++) {
    const role = ROLES[i % ROLES.length], gender = i % 4 === 1 || i % 4 === 2 && i % 3 === 0 ? 'f' : 'm';
    const seed = (base + i * 7919) >>> 0, who = { seed, gender, role };
    html += cell(portraitSVG(who, { size: 150, mood }), `<b>${role}</b> ${gender} #${seed}<br>${describe(portraitTraits(who))}`, 150);
  }
  $('crew').innerHTML = html;

  html = '';
  for (let i = 0; i < 6; i++) {
    const seed = (base * 3 + i * 104729) >>> 0, who = { seed, gender: i % 3 === 2 ? 'f' : 'm', role: 'boss' };
    html += cell(portraitSVG(who, { size: 180, mood }), `<b>boss</b> ${who.gender} #${seed}<br>${describe(portraitTraits(who))}`, 180);
  }
  $('bosses').innerHTML = html;

  $('npcs').innerHTML = NPC_PORTRAIT_IDS.map((id) => cell(npcPortraitSVG(id, { size: 180, mood }), `<b>${id}</b>`, 180)).join('');

  $('moods').innerHTML = ['hot', 'cold', 'jailed', 'hurt'].map((m, i) =>
    cell(portraitSVG({ seed: base + i * 31, gender: i % 2 ? 'f' : 'm', role: ROLES[(base + i) % 10] }, { size: 180, mood: m }), `<b>${m}</b>`, 180)).join('');

  html = '';
  for (let i = 0; i < 8; i++) html += cell(portraitSVG({ seed: base + 500 + i * 31, gender: i % 3 ? 'm' : 'f', role: ROLES[i % 10] }, { size: 48, mood }), '', 48, true);
  for (let i = 0; i < 8; i++) html += cell(portraitSVG({ seed: base + 900 + i * 31, gender: i % 3 ? 'm' : 'f', role: ROLES[(i + 3) % 10] }, { size: 64, mood }), '', 64, true);
  for (let i = 0; i < 4; i++) html += cell(portraitSVG({ seed: base + 1300 + i * 31, gender: i % 2 ? 'f' : 'm', role: ROLES[(i + 5) % 10] }, { size: 120, mood }), '120', 120);
  for (let i = 0; i < 3; i++) html += cell(portraitSVG({ seed: base + 1700 + i * 77, gender: i % 2 ? 'f' : 'm', role: ['boss', 'triggerman', 'lawyer'][i] }, { size: 320, mood }), '320', 320);
  $('sizes').innerHTML = html;

  const ms = performance.now() - t0, avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
  $('stats').textContent = `v${PORTRAIT_VERSION} · ${sizes.length} portraits in ${ms.toFixed(0)} ms · avg ${(avg / 1024).toFixed(1)} KB · max ${(Math.max(...sizes) / 1024).toFixed(1)} KB`;
  history.replaceState(null, '', `?seed=${base}${mood ? `&mood=${mood}` : ''}`);
}

const q = new URLSearchParams(location.search);
$('seed').value = q.get('seed') ?? 1000;
$('mood').value = q.get('mood') ?? '';
$('reroll').addEventListener('click', () => { $('seed').value = Math.floor(Math.random() * 2 ** 31); render(); });
$('seed').addEventListener('change', render);
$('mood').addEventListener('change', render);
render();
