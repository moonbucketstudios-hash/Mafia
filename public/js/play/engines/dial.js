// DIAL on the stage (PLAN §3.1): Crack the Dial. A chrome-and-blood safe dial sits in the thumb zone: bone numerals
// every five, a tick at every number and an ember index notch at the top. Drag it round (it turns with the finger
// about its centre) to each number on the inside man's slip and lift on it to set it (a lift far from the number is
// only the thumb taking a new grip, and sets nothing: liftSets); ← → on a keyboard turn it a
// number at a time and Enter (or Space) sets it. It clicks at every number, knocks within one of the number you want
// and clicks twice, hard, on it; the notch burns brighter as you close in. Over the stage, the safe door: the slip on
// the left (the number you are on circled, the ones set struck through), and on the right a cut through the lock,
// three wheels under the fence: the wheel you are setting turns with the dial and its gate comes up under the fence
// as you reach the number; a wheel set dead on drops the fence's tooth into its gate. Each set is scored with the
// shared engine's own rule (setScore) and the cues come from cueAt, so what the dial says is what the server grades.
//
// params (shared/play/dial.js gen): { numbers, step, start, targets, limitMs, setGapMs, tol, near, practice, reduced }.
// mount(el, params, api) → { slots, inputs(), frame(t), press(t), destroy() }; api is the stage's (play/stage.js).
import { numberAt, angleOf, setScore, cueAt, wrapNumber, liftSets } from '/shared/play/dial.js';
import { DIAL_LOOK } from '/shared/play/decks.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const C = 120; // the dial's centre in its own 240×240 frame
const DEAD_PX = 14; // a finger this close to the dial's centre turns nothing (the angle is noise there)
/** A set's mark → the sound it makes. */
const SOUND = { perfect: 'coins', good: 'key', close: 'tap', miss: 'deny' };
let uid = 0;

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const wrap180 = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const polar = (r, deg) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)];

// ───────────────────────────── the dial (thumb zone) ─────────────────────────────
function dialSvg(id, numbers) {
  const step = 360 / numbers;
  let ticks = '';
  let nums = '';
  for (let n = 0; n < numbers; n++) {
    const a = n * step;
    const major = n % 5 === 0;
    const [x0, y0] = polar(105, a);
    const [x1, y1] = polar(major ? 92 : 98, a);
    ticks += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" class="${major ? 'dialv__tick dialv__tick--major' : 'dialv__tick'}"/>`;
    if (major) nums += `<text class="dialv__num" x="${C}" y="${C - 81}" text-anchor="middle" transform="rotate(${f1(a)} ${C} ${C})">${n}</text>`;
  }
  let knurl = '';
  for (let k = 0; k < 72; k++) {
    const a = k * 5;
    const [x0, y0] = polar(76, a);
    const [x1, y1] = polar(63, a);
    knurl += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}"/>`;
  }
  let bezel = '';
  for (let k = 0; k < 120; k++) {
    const a = k * 3;
    const [x0, y0] = polar(117.5, a);
    const [x1, y1] = polar(114.5, a);
    bezel += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}"/>`;
  }
  // Three layers: the fixed chrome bezel under it all, the dial itself (turned as one layer by a CSS transform, so a
  // turn never repaints it), and the fixed glass and index notch on top.
  return `<svg class="dialv dialv--base" viewBox="0 0 240 240" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#f6f3ee"/><stop offset=".18" stop-color="#a3a8af"/><stop offset=".34" stop-color="#2d3137"/>
        <stop offset=".5" stop-color="#d9dde2"/><stop offset=".66" stop-color="#4c5158"/><stop offset=".82" stop-color="#b9bec4"/><stop offset="1" stop-color="#23262b"/>
      </linearGradient>
    </defs>
    <circle cx="${C}" cy="${C}" r="119" fill="url(#${id}-chrome)"/>
    <g class="dialv__bezel">${bezel}</g>
    <circle cx="${C}" cy="${C}" r="113.5" fill="none" stroke="#0b0b0d" stroke-width="1.4"/>
    <circle cx="${C}" cy="${C}" r="112.5" fill="#0b0707"/>
  </svg>
  <svg class="dialv dialv--rot" viewBox="0 0 240 240" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-band" cx="50%" cy="50%" r="50%">
        <stop offset=".64" stop-color="#2a0306"/><stop offset=".72" stop-color="#7a0a14"/><stop offset=".84" stop-color="#b0101c"/><stop offset=".9" stop-color="#8a0c18"/><stop offset="1" stop-color="#3a0408"/>
      </radialGradient>
      <radialGradient id="${id}-ring" cx="50%" cy="50%" r="50%"><stop offset=".8" stop-color="#000" stop-opacity=".75"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-face" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#2a2426"/><stop offset="1" stop-color="#060505"/></radialGradient>
      <radialGradient id="${id}-cap" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#e6e9ec"/><stop offset=".55" stop-color="#8d939b"/><stop offset=".82" stop-color="#3b3f46"/><stop offset=".94" stop-color="#1d2024"/><stop offset="1" stop-color="#6b7178"/>
      </radialGradient>
      <radialGradient id="${id}-enamel" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#d4142a"/><stop offset=".7" stop-color="#8a0c18"/><stop offset="1" stop-color="#3a0408"/></radialGradient>
    </defs>
    <circle cx="${C}" cy="${C}" r="107" fill="url(#${id}-band)"/>
    <circle cx="${C}" cy="${C}" r="106.4" fill="none" stroke="rgba(255,138,146,.35)" stroke-width=".8"/>
    ${ticks}
    ${nums}
    <circle cx="${C}" cy="${C}" r="78.5" fill="none" stroke="#120203" stroke-width="2"/>
    <circle cx="${C}" cy="${C}" r="86" fill="url(#${id}-ring)"/>
    <circle cx="${C}" cy="${C}" r="77" fill="url(#${id}-face)"/>
    <g class="dialv__knurl">${knurl}</g>
    <circle cx="${C}" cy="${C}" r="62" fill="url(#${id}-cap)" stroke="#0b0b0d" stroke-width="1"/>
    <circle cx="${C}" cy="${C}" r="56" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8"/>
    <circle cx="${C}" cy="${C}" r="31" fill="#0b0707" stroke="rgba(255,255,255,.4)" stroke-width="1"/>
    <circle cx="${C}" cy="${C}" r="28" fill="url(#${id}-enamel)"/>
    <circle cx="${C}" cy="${C}" r="23" fill="none" stroke="#ffd9d2" stroke-opacity=".38" stroke-width=".7" stroke-dasharray="1.6 2.2"/>
    <path d="M${C} ${C - 14} L${C + 3.4} ${C - 4.6} L${C + 13.3} ${C - 4.3} L${C + 5.5} ${C + 1.8} L${C + 8.2} ${C + 11.3} L${C} ${C + 5.8} L${C - 8.2} ${C + 11.3} L${C - 5.5} ${C + 1.8} L${C - 13.3} ${C - 4.3} L${C - 3.4} ${C - 4.6} Z" fill="#ece3d3" opacity=".9"/>
    <path d="M${C - 4} ${C - 64} h8 v8 h-8 Z" fill="#0b0707" opacity=".6"/>
  </svg>
  <svg class="dialv dialv--top" viewBox="0 0 240 240" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}-spec" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <filter id="${id}-glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    <path d="M${C - 98} ${C - 30} A102 102 0 0 1 ${C + 60} ${C - 84} A110 110 0 0 0 ${C - 98} ${C - 30} Z" fill="url(#${id}-glass)"/>
    <ellipse cx="${C - 20}" cy="${C - 26}" rx="26" ry="14" fill="url(#${id}-spec)" opacity=".55" transform="rotate(-32 ${C - 20} ${C - 26})"/>
    <ellipse cx="${C + 30}" cy="${C + 36}" rx="16" ry="7" fill="url(#${id}-spec)" opacity=".18" transform="rotate(-32 ${C + 30} ${C + 36})"/>
    <g class="dialv__index" data-index>
      <path d="M${C - 9} 1.5 L${C + 9} 1.5 L${C} 19 Z" fill="#ff3b4a" filter="url(#${id}-glow)" class="dialv__indexglow"/>
      <path d="M${C - 7.5} 2.5 L${C + 7.5} 2.5 L${C} 17.5 Z" fill="#d4142a" stroke="#2a0306" stroke-width="1"/>
      <path d="M${C} 4.5 L${C} 15" stroke="#ffd9d2" stroke-width="1.4" stroke-linecap="round"/>
    </g>
  </svg>`;
}

// ───────────────────────────── the safe door (the art) ─────────────────────────────
const WX = [196, 250, 304]; // the three wheels' centres
const WY = 140;
const WR = 23;

function wheelSvg(id, k) {
  let teeth = '';
  for (let j = 0; j < 40; j++) {
    const a = j * 9;
    const r0 = j % 5 === 0 ? WR - 5 : WR - 2.6;
    const s = Math.sin((a * Math.PI) / 180);
    const c = Math.cos((a * Math.PI) / 180);
    teeth += `<line x1="${f1(s * (WR - 0.8))}" y1="${f1(-c * (WR - 0.8))}" x2="${f1(s * r0)}" y2="${f1(-c * r0)}"/>`;
  }
  return `<g transform="translate(${WX[k]} ${WY})">
    <circle r="${WR + 3}" fill="#000" opacity=".55"/>
    <g data-wheel="${k}">
      <circle r="${WR}" fill="url(#${id}-brass)" stroke="#2a1d06" stroke-width="1"/>
      <g class="dialv__wteeth">${teeth}</g>
      <circle r="${WR - 7}" fill="none" stroke="rgba(42,29,6,.55)" stroke-width="1"/>
      <circle cx="0" cy="-9" r="3.6" fill="#120c06"/><circle cx="7.8" cy="4.5" r="3.6" fill="#120c06"/><circle cx="-7.8" cy="4.5" r="3.6" fill="#120c06"/>
      <circle r="4.6" fill="url(#${id}-steel)" stroke="#0b0b0d" stroke-width=".8"/>
      <path d="M-4.2 ${-WR - 0.5} h8.4 v7.5 h-8.4 Z" fill="#070505" stroke="#2a1d06" stroke-width=".8"/>
      <path d="M-4.2 ${-WR + 7} h8.4" stroke="#ffd9d2" stroke-opacity=".35" stroke-width=".7"/>
    </g>
  </g>`;
}

function doorSvg(id, params) {
  let rivets = '';
  for (const [x, y] of [[12, 12], [346, 12], [12, 218], [346, 218], [179, 12], [179, 218]]) {
    rivets += `<circle cx="${x}" cy="${y}" r="4.2" fill="url(#${id}-rivet)" stroke="#0b0b0d" stroke-width=".6"/>`;
  }
  let brush = '';
  for (let k = 0; k < 46; k++) {
    const y = 3 + k * 5 + ((k * 37) % 5) * 0.5;
    brush += `<line x1="0" x2="${W}" y1="${f1(y)}" y2="${f1(y)}" stroke="${k % 3 ? '#fff' : '#000'}" stroke-opacity="${k % 3 ? 0.025 : 0.12}" stroke-width="${k % 2 ? 1 : 1.6}"/>`;
  }
  const rows = params.targets.map((n, k) => {
    const y = 84 + k * 40;
    return `<g data-row="${k}">
      <text class="dialv__slipk" x="30" y="${y}">${k + 1}</text>
      <text class="dialv__slipn" x="56" y="${y + 3}">${String(n).padStart(2, '0')}</text>
      <path class="dialv__ring" d="M48 ${y - 18} C 66 ${y - 26} 104 ${y - 22} 106 ${y - 6} C 108 ${y + 9} 70 ${y + 14} 52 ${y + 9} C 38 ${y + 4} 40 ${y - 14} 60 ${y - 19}" data-ring="${k}"/>
      <path class="dialv__strike" d="M48 ${y - 6} L104 ${y - 9}" data-strike="${k}"/>
      <g class="dialv__mark" transform="translate(118 ${y - 7})" data-mark="${k}"></g>
    </g>`;
  }).join('');
  let fence = '';
  WX.forEach((x, k) => { fence += `<path d="M${x - 4} 108 h8 v6 l-4 3.5 l-4 -3.5 Z" class="dialv__tooth" data-tooth="${k}"/>`; });
  return `<svg class="dialv-door" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b3f46"/><stop offset=".45" stop-color="#1b1d21"/><stop offset="1" stop-color="#0b0c0e"/></linearGradient>
      <radialGradient id="${id}-lamp" cx="62%" cy="0%" r="95%"><stop offset="0" stop-color="#ffd9d2" stop-opacity=".16"/><stop offset=".5" stop-color="#d4142a" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".4"/></radialGradient>
      <radialGradient id="${id}-rivet" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#eef0f2"/><stop offset=".5" stop-color="#6b7178"/><stop offset="1" stop-color="#1b1d21"/></radialGradient>
      <linearGradient id="${id}-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#efe5cf"/><stop offset="1" stop-color="#cdbb98"/></linearGradient>
      <radialGradient id="${id}-brass" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#ffe7a8"/><stop offset=".45" stop-color="#b98d36"/><stop offset="1" stop-color="#5a4210"/></radialGradient>
      <radialGradient id="${id}-steel" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#d9dde2"/><stop offset="1" stop-color="#2d3137"/></radialGradient>
      <linearGradient id="${id}-fence" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a8089"/><stop offset="1" stop-color="#23262b"/></linearGradient>
      <linearGradient id="${id}-bolt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6e9ec"/><stop offset=".5" stop-color="#7a8089"/><stop offset="1" stop-color="#2d3137"/></linearGradient>
      <radialGradient id="${id}-well" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#1a1214"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <clipPath id="${id}-wellclip"><rect x="166" y="36" width="174" height="146" rx="9"/></clipPath>
      <filter id="${id}-soft" x="-10%" y="-10%" width="120%" height="120%"><feDropShadow dx="2" dy="4" stdDeviation="3" flood-color="#000" flood-opacity=".75"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-plate)"/>
    ${brush}
    <rect width="${W}" height="${H}" fill="url(#${id}-lamp)"/>
    <rect x="5" y="5" width="${W - 10}" height="${H - 10}" rx="9" fill="none" stroke="rgba(0,0,0,.6)" stroke-width="2"/>
    <rect x="6.5" y="6.5" width="${W - 13}" height="${H - 13}" rx="8" fill="none" stroke="rgba(255,255,255,.08)"/>
    ${rivets}
    <!-- the inside man's slip -->
    <g transform="translate(4 6) rotate(-3 80 120)" filter="url(#${id}-soft)">
      <path d="M18 30 L142 26 L144 64 L141 96 L145 140 L142 198 L20 202 L17 160 L21 118 L16 76 Z" fill="url(#${id}-paper)"/>
      <path d="M18 30 L142 26 L144 64 L141 96 L145 140 L142 198 L20 202 L17 160 L21 118 L16 76 Z" fill="none" stroke="rgba(90,60,30,.35)" stroke-width=".8"/>
      <path d="M22 188 Q60 180 100 192 T140 186" stroke="rgba(120,80,40,.16)" stroke-width="7" fill="none"/>
      <text class="dialv__slip" x="80" y="48" text-anchor="middle">${esc(DIAL_LOOK.slip)}</text>
      <line x1="30" x2="132" y1="56" y2="55" stroke="rgba(110,9,16,.45)" stroke-width=".8"/>
      ${rows}
      <circle cx="80" cy="30" r="4" fill="#9a948c" stroke="#3a3530" stroke-width=".6"/><circle cx="79" cy="29" r="1.2" fill="#fff" opacity=".7"/>
    </g>
    <!-- the lock, cut away: three wheels under the fence, the bolt behind -->
    <rect x="164" y="34" width="178" height="150" rx="10" fill="url(#${id}-well)" stroke="#000" stroke-width="2"/>
    <rect x="165.5" y="35.5" width="175" height="147" rx="9" fill="none" stroke="rgba(255,255,255,.07)"/>
    <text class="dialv__hud" x="176" y="54" data-hud></text>
    <text class="dialv__hud dialv__hud--r" x="330" y="54" text-anchor="end" data-hudr></text>
    <rect x="216" y="196" width="126" height="20" rx="3" fill="#0b0c0e" stroke="rgba(201,187,165,.35)"/>
    <text class="dialv__plate" x="279" y="209.5" text-anchor="middle">${esc(DIAL_LOOK.plate)}</text>
  </svg>
  <svg class="dialv-lock" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <rect x="${WX[0] - 30}" y="${WY - 1.5}" width="${WX[2] - WX[0] + 60}" height="3" fill="#3b3f46"/>
    <g clip-path="url(#${id}-wellclip)"><g data-bolt>
      <rect x="292" y="64" width="64" height="18" rx="2" fill="url(#${id}-bolt)" stroke="#0b0b0d"/>
      <rect x="296" y="67.5" width="56" height="2" fill="rgba(255,255,255,.45)"/>
    </g></g>
    ${WX.map((_, k) => wheelSvg(id, k)).join('')}
    <g data-fence>
      <rect x="${WX[0] - 22}" y="98" width="${WX[2] - WX[0] + 44}" height="11" rx="2" fill="url(#${id}-fence)" stroke="#0b0b0d"/>
      <rect x="${WX[0] - 20}" y="99.5" width="${WX[2] - WX[0] + 40}" height="1.6" fill="rgba(255,255,255,.35)"/>
      ${fence}
    </g>
    ${WX.map((x, k) => `<g class="dialv__cur" data-cur="${k}"><path d="M${x - 6} ${WY + WR + 9} L${x + 6} ${WY + WR + 9} L${x} ${WY + WR + 3} Z"/></g>`).join('')}
    <rect width="${W}" height="${H}" fill="#fff6f2" opacity="0" class="dialv__flash" data-flash/>
    <g data-fx></g>
  </svg>`;
}

function markSvg(mark) {
  if (mark === 'perfect') return '<path d="M-6 0 L-1.5 5 L7 -7" class="dialv__tick-ok"/>';
  if (mark === 'miss') return '<path d="M-5 -5 L5 5 M5 -5 L-5 5" class="dialv__tick-bad"/>';
  return '<path d="M-7 0 Q-3.5 -5 0 0 T7 0" class="dialv__tick-off"/>';
}

// ───────────────────────────── the round ─────────────────────────────
export default function mount(el, params, api) {
  const id = `dial${++uid}`;
  const numbers = params.numbers || 40;
  const step = 360 / numbers;
  const targets = params.targets || [];
  const marks = DIAL_LOOK.marks;
  const reduced = !!api.reduced;

  el.innerHTML = `<div class="dial-stage">${doorSvg(id, params)}</div>`;
  api.thumb.innerHTML = `<div class="dial-pad">
      <span class="stage__hint">${esc(api.hint || DIAL_LOOK.hint)}</span>
      <span class="stage__hint dial-pad__short">${esc(DIAL_LOOK.short)}</span>
      <span class="dial-pad__dial">${dialSvg(id, numbers)}<span class="dial-pad__orbit" aria-hidden="true"><span class="ghost-finger"></span></span></span>
      <span class="dial-pad__keys">${esc(DIAL_LOOK.keys)}</span>
    </div>`;
  const door = el.querySelector('.dial-stage');
  const fx = door.querySelector('[data-fx]');
  const flash = door.querySelector('[data-flash]');
  const hud = door.querySelector('[data-hud]');
  const hudR = door.querySelector('[data-hudr]');
  const wheels = [...door.querySelectorAll('[data-wheel]')];
  const teeth = [...door.querySelectorAll('[data-tooth]')];
  const bolt = door.querySelector('[data-bolt]');
  const dialEl = api.thumb.querySelector('.dialv--base');
  const rot = api.thumb.querySelector('.dialv--rot');
  const index = api.thumb.querySelector('[data-index]');
  const orbit = api.thumb.querySelector('.dial-pad__orbit');
  const padEl = api.thumb.querySelector('.dial-pad');
  // Only the wheels this round uses (fewer numbers, fewer wheels).
  wheels.forEach((w, k) => { if (k >= targets.length) w.parentElement.style.display = 'none'; });
  door.querySelectorAll('[data-cur]').forEach((c, k) => { if (k >= targets.length) c.style.display = 'none'; });
  teeth.forEach((tt, k) => { if (k >= targets.length) tt.style.display = 'none'; });

  const stops = [];
  const results = []; // [{ n, part, mark }]
  let theta = angleOf(params.start, numbers); // degrees clockwise; the number under the index is numberAt(theta)
  let reading = numberAt(theta, numbers);
  let shown = null; // the angle last drawn
  let lastSetAt = -Infinity;
  let lastSetN = params.start;
  let over = false;
  let ptr = null; // { id, prev: angle or null, from: reading at the press, turned }
  let ptrDown = false;
  let snapTo = null; // { from, to, t0 } after a lift
  let cue = null;
  let lastTick = 0;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  const k = () => stops.length; // the number being set now

  function hudText() {
    const i = Math.min(k(), targets.length - 1);
    hud.textContent = `${DIAL_LOOK.hud} ${i + 1} / ${targets.length}`;
    hudR.textContent = String(targets[i]).padStart(2, '0');
    door.querySelectorAll('[data-ring]').forEach((r, j) => r.classList.toggle('is-on', j === k() && !over));
    door.querySelectorAll('[data-cur]').forEach((c, j) => c.classList.toggle('is-on', j === k() && !over));
  }
  hudText();

  /** Where wheel j's gate sits (degrees clockwise from the top): the one being set turns with the dial. */
  function gateOf(j, th) {
    if (j < results.length) {
      const off = wrapNumber(results[j].n - targets[j], numbers);
      return -(off > numbers / 2 ? off - numbers : off) * step;
    }
    if (j === results.length) return th + targets[j] * step;
    return (targets[j] - (targets[j - 1] ?? params.start)) * step * 0.5 + 40 * j;
  }

  // The practice demo's finger rides the rim along the bottom of the dial, its turn centred on six o'clock, so it
  // never passes over the index notch at the top (it sits at three o'clock in the CSS, a quarter turn on from twelve).
  const demoTurn = wrap180(angleOf(targets[0] ?? params.start, numbers) - theta);
  const fingerOff = 90 - demoTurn / 2 - theta;

  function draw(th) {
    if (shown === th) return;
    shown = th;
    rot.style.transform = `rotate(${th.toFixed(2)}deg)`;
    orbit.style.transform = `rotate(${(th + fingerOff).toFixed(2)}deg)`;
    wheels.forEach((w, j) => { if (j < targets.length) w.setAttribute('transform', `rotate(${gateOf(j, th).toFixed(2)})`); });
  }
  draw(theta);

  function sparks(x, y) {
    let html = '';
    for (let s = 0; s < 6; s++) {
      const a = -90 + (s - 2.5) * 26 + (Math.random() * 12 - 6);
      html += `<g transform="translate(${x} ${y}) rotate(${f1(a)})"><line class="spark" x1="0" y1="0" x2="${f1(5 + Math.random() * 4)}" y2="0" style="--d:${(22 + Math.random() * 22).toFixed(0)}px;animation-delay:${s * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  // The word rises over the panel's header ("NUMBER 2 / 3" and the number read): the header steps back while one
  // shows, so the two never print over each other.
  let calls = 0;
  function callout(word, tone, x = 250) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `dialv__call is-${tone}`);
    t.setAttribute('x', String(x));
    t.setAttribute('y', '86');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    calls += 1;
    door.classList.add('is-calling');
    later(() => {
      t.remove();
      calls -= 1;
      if (!calls) door.classList.remove('is-calling');
    }, 950);
  }
  function blink(cls, ms = 500) {
    door.classList.remove(cls);
    void door.getBoundingClientRect();
    door.classList.add(cls);
    later(() => door.classList.remove(cls), ms);
  }

  /** The dial reads a new number: a detent click, and the cue for the number being set. */
  function readAt(th) {
    const n = numberAt(th, numbers);
    if (n === reading) return;
    reading = n;
    const nowMs = performance.now();
    if (nowMs - lastTick > 24) { api.sfx('key', { gain: 0.25 }); lastTick = nowMs; }
    const c = over ? null : cueAt(params, k(), n);
    if (c === 'on') {
      api.sfx('key', { gain: 0.9 });
      api.sfx('key', { gain: 0.9, delay: 0.07 });
      api.vibrate([10, 40, 10]);
    } else if (c === 'near' && cue !== 'near' && cue !== 'on') {
      api.sfx('knock', { gain: 0.3 });
    }
    cue = c;
    index.classList.toggle('is-near', c === 'near');
    index.classList.toggle('is-on', c === 'on');
  }

  /** Sets the number under the index as the k-th, at `t` ms from GO. Returns whether it counted. */
  function set(t) {
    if (over || t < 0 || k() >= targets.length) return false;
    const at = Math.round(t);
    if (at - lastSetAt < params.setGapMs) {
      api.sfx('deny', { gain: 0.5 });
      callout(marks.easy, 'easy', 253);
      api.say(marks.easy);
      return false;
    }
    const n = reading;
    const j = k();
    const [part, mark] = setScore(params, j, n);
    stops.push({ n, at });
    results.push({ n, part, mark });
    lastSetAt = at;
    lastSetN = n;
    api.pip(j, mark);
    api.sfx(SOUND[mark]);
    const word = marks[mark];
    callout(word, mark, WX[j]);
    api.say(`${String(n).padStart(2, '0')}. ${word}`);
    const ring = door.querySelector(`[data-ring="${j}"]`);
    ring?.classList.remove('is-on');
    door.querySelector(`[data-strike="${j}"]`)?.classList.add('is-set');
    const m = door.querySelector(`[data-mark="${j}"]`);
    if (m) { m.innerHTML = markSvg(mark); m.classList.add('is-set'); }
    if (mark === 'perfect') {
      teeth[j]?.classList.add('is-down');
      api.vibrate(16);
      sparks(WX[j], WY - WR);
      blink('is-hit');
    } else if (mark === 'miss') {
      api.shake();
      blink('is-miss');
    } else {
      blink('is-off', 420);
    }
    shown = null;
    cue = null;
    index.classList.remove('is-near', 'is-on');
    if (k() >= targets.length) {
      over = true;
      hudText();
      if (results.every((r) => r.mark === 'perfect')) bolt.classList.add('is-open');
      api.done();
      return true;
    }
    hudText();
    // The next number's cue, from where the dial stands now.
    const c = cueAt(params, k(), reading);
    cue = c;
    index.classList.toggle('is-near', c === 'near');
    index.classList.toggle('is-on', c === 'on');
    return true;
  }

  // ── input: one finger turns the dial about its centre, wherever it is on the play surface; lifting sets ──
  const surface = api.area.closest('.stage__play') || api.area.parentElement;
  const timeOf = (e) => api.now() - eventAge(e);
  function angleAtPtr(e) {
    const r = dialEl.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    if (Math.hypot(dx, dy) < DEAD_PX) return null;
    return (Math.atan2(dy, dx) * 180) / Math.PI;
  }
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    ptrDown = true;
    if (over || ptr) return;
    const t = timeOf(e);
    if (t < 0) return; // before GO the stage says "Too early"; the dial does not move
    snapTo = null;
    ptr = { id: e.pointerId, prev: angleAtPtr(e), from: reading, turned: false };
    padEl.classList.add('is-grip');
  };
  const onMove = (e) => {
    if (!ptr || e.pointerId !== ptr.id || over) return;
    const a = angleAtPtr(e);
    if (a === null) { ptr.prev = null; return; }
    if (ptr.prev !== null) theta += wrap180(a - ptr.prev);
    ptr.prev = a;
    readAt(theta);
    if (reading !== ptr.from) ptr.turned = true;
  };
  const onUp = (e) => {
    if (e.pointerId === ptr?.id || !ptr) ptrDown = false;
    if (!ptr || e.pointerId !== ptr.id) return;
    const p = ptr;
    ptr = null;
    padEl.classList.remove('is-grip');
    if (over) return;
    const t = timeOf(e);
    const target = Math.round(theta / step) * step;
    snapTo = reduced ? null : { from: theta, to: target, t0: performance.now() };
    theta = reduced ? target : theta;
    if (p.turned && liftSets(params, k(), reading)) set(t);
  };
  const onCancel = (e) => {
    if (!ptr || e.pointerId !== ptr.id) return;
    ptr = null;
    ptrDown = false;
    padEl.classList.remove('is-grip');
  };
  const onKey = (e) => {
    if (over || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    if (timeOf(e) < 0 || ptr) return;
    snapTo = null;
    theta = Math.round(theta / step) * step + (e.key === 'ArrowRight' ? -step : step);
    readAt(theta);
  };
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onUp);
  surface.addEventListener('pointercancel', onCancel);
  document.addEventListener('keydown', onKey);

  // ── the practice demo: a ghost finger turns the dial to the first number, lifts, and turns it back ──
  const demo = api.practice && api.lead >= 1800;
  let demoDone = !demo;
  if (demo) padEl.classList.add('is-demo');
  function demoAngle(tau) {
    const a0 = angleOf(params.start, numbers);
    let d = wrap180(angleOf(targets[0], numbers) - a0);
    const go = Math.min(1, Math.max(0, (tau - 250) / 900));
    const back = Math.min(1, Math.max(0, (tau - 1500) / 350));
    const ease = (u) => u * u * (3 - 2 * u);
    return a0 + d * ease(go) * (1 - ease(back));
  }
  let demoSaid = false;

  function frame(t) {
    if (t < 0) {
      if (demoDone) return;
      const tau = t + api.lead;
      const th = demoAngle(tau);
      readAtQuiet(th);
      draw(th);
      if (!demoSaid && tau >= 1150) {
        demoSaid = true;
        callout(marks.demo, 'perfect', WX[0]);
        index.classList.add('is-on');
        later(() => index.classList.remove('is-on'), 400);
      }
      return;
    }
    if (!demoDone) {
      demoDone = true;
      padEl.classList.remove('is-demo');
      reading = numberAt(theta, numbers);
      shown = null;
    }
    if (snapTo) {
      const u = Math.min(1, (performance.now() - snapTo.t0) / 90);
      const th = snapTo.from + (snapTo.to - snapTo.from) * u;
      if (u >= 1) { theta = snapTo.to; snapTo = null; }
      draw(u >= 1 ? theta : th);
      return;
    }
    draw(theta);
  }
  /** The demo's dial reads numbers without the cues (nothing is being set). */
  function readAtQuiet(th) {
    const n = numberAt(th, numbers);
    if (n !== reading) {
      reading = n;
      api.sfx('key', { gain: 0.18 });
    }
  }

  return {
    slots: targets.length,
    holdAcrossGo: false,
    inputs() {
      over = true; // time is up: nothing more counts
      return { stops: stops.map((s) => ({ ...s })) };
    },
    frame,
    /** Enter or Space (the stage's own key handling): set the number under the index, if the dial moved since the last. */
    press(t) {
      if (ptrDown) return; // a finger: it sets on its lift
      if (reading === lastSetN) return;
      set(t);
    },
    destroy() {
      over = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerup', onUp);
      surface.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
