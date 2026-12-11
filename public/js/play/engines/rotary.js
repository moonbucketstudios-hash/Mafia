// ROTARY on the stage (docs/plays/yard.md): one call from Carmine County. The art is the inmate phone on a cinderblock
// wall, its handset on the hook and the number dialled so far on a strip of red label tape; the thumb zone is a close-up
// of the dial, a black finger wheel over a bone number plate with a chrome finger stop at four o'clock. At GO a paper
// slip opens over the dial with Ferro's number on it (1.5 s), then it is taken away. Put a finger in a digit's hole and
// pull it clockwise to the stop: the wheel follows the finger, a release past 80% of the travel dials the digit, and
// the wheel springs back at ten holes a second with a click per hole. Seven right and the phone rings twice; one wrong
// digit is a wrong number. Keys 0-9 pull the hole round on a desk. The hole positions, the travel and the timing rules
// come from the shared engine (travelDeg, returnMs, earliestAt), the same functions the server grades with.
//
// A practice call (the first) scratches the number into the wall beside the phone for the whole call, and a wrong hole
// is refused rather than dialled.
//
// params (shared/play/rotary.js gen): { digits, showMs, pin, stepDeg, countAt, returnPerStepMs, dragMinMs, limitMs,
// practice }. mount(el, params, api) → { slots, inputs(t), frame(t), end(t), destroy() }; api is the stage's.
import { ROTARY, steps, travelDeg, returnMs, earliestAt } from '/shared/play/rotary.js';
import { esc } from '../../util.js';
import { eventAge, angleAt, turnBetween } from '../../gesture.js';

const W = 358;
const H = 230;
// The dial (its own viewBox, centred on the wheel's axle): holes on a circle of radius R, the wheel from RI to RO.
const VB = 142;
const R = 98;
const RH = 24; // a finger hole 48 units across: 44 px or more wherever the dial fits a phone's thumb zone
const RO = 129;
const RI = 57;
const STOP = 120; // degrees clockwise from twelve o'clock: where a hole meets the finger stop
const GRAB = RH + 8; // a touch this close to a hole's centre takes it
const RETURN_DEG_MS = ROTARY.stepDeg / ROTARY.returnPerStepMs; // the spring: ten holes a second
const KEY_DEG_MS = 0.9; // a key press pulls its hole round this fast (never in less than KEY_MIN_MS)
const KEY_MIN_MS = 280;
const RING_EVERY = 1050; // ms between the two rings (the buzz may not repeat sooner than a second)
const LETTERS = { 1: '', 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PRS', 8: 'TUV', 9: 'WXY', 0: 'OPER' };
const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
let uid = 0;

/** Every word the dial shows or says (test/yard.test.js runs them through copyCheck). */
export const ROTARY_UI = Object.freeze({
  hint: 'Pull each number round to the stop',
  hud: 'One call',
  line: "Ferro's line",
  plate: 'Carmine County',
  plateSub: 'Calls are recorded', // the placard's small print: it has to fit the 74-unit cream label (test/yard.test.js)
  card: 'Inmate line',
  slipBack: "Ferro's number",
  slipName: 'Ferro',
  slipNote: 'Remember it',
  slipNotePinned: 'It is scratched on the wall too',
  keys: 'Keys 0-9 dial',
  wait: 'Wait for the number',
  read: 'Read it',
  dial: 'Dial from memory',
  wall: 'The number is on the wall',
  four: 'Now the four that matter',
  short: 'All the way to the stop',
  wrong: 'Wrong number',
  ringing: 'Ringing',
  pickup: 'Somebody picks up',
  demo: 'Like that',
  waitSlip: 'Wait for the slip',
  notThat: 'Not that one'
});

/** A hole's angle at rest (degrees clockwise from twelve): digit n sits n × 30° short of the stop. */
const holeAngle = (d) => STOP - steps(d) * ROTARY.stepDeg;
/** A point `r` from the axle at `deg` clockwise from twelve. */
const polar = (deg, r) => [r * Math.sin((deg * Math.PI) / 180), -r * Math.cos((deg * Math.PI) / 180)];
const n2 = (v) => (Math.round(v * 100) / 100).toString();
const ring = (cx, cy, r) => `M${n2(cx - r)} ${n2(cy)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
/** The number as it reads on the slip and the tape: 555-6486. */
const pretty = (s) => (s.length > 3 ? `${s.slice(0, 3)}-${s.slice(3)}` : s);

// ───────────────────────────── art: the inmate phone ─────────────────────────────
const TAPE_X = 178;
const TAPE_Y = 74;
const slotX = (k) => TAPE_X + 16 + k * 20 + (k >= 3 ? 12 : 0);

function artSvg(id, params) {
  const number = String(params.digits || '');
  // the mini dial on the box, turning with the close-up
  let mini = '';
  for (const d of DIGITS) {
    const [x, y] = polar(holeAngle(d), 19.5);
    mini += `<circle cx="${n2(x)}" cy="${n2(y)}" r="3.7" fill="#d9cfbd" stroke="#000" stroke-opacity=".6" stroke-width=".6"/>`;
  }
  let grill = '';
  for (let k = 0; k < 6; k++) grill += `<rect x="70" y="${162 + k * 5.2}" width="44" height="2.4" rx="1.2" fill="#070505" stroke="#6d6967" stroke-opacity=".35" stroke-width=".5"/>`;
  let slots = '';
  for (let k = 0; k < 7; k++) slots += `<text class="rot__tape-d" x="${slotX(k)}" y="${TAPE_Y + 27}" text-anchor="middle" data-slot="${k}">·</text>`;
  const scratch = params.pin ? `<g class="rot__scratch" transform="translate(262 168) rotate(-5)">
      <text class="rot__scratch-name" x="0" y="-14" text-anchor="middle">${esc(ROTARY_UI.slipName)}</text>
      <text class="rot__scratch-num" x="0" y="8" text-anchor="middle">${esc(pretty(number))}</text>
      <path d="M-58 14 L60 12" stroke="#ece3d3" stroke-opacity=".28" stroke-width=".8"/>
    </g>` : '';
  return `<svg class="rot-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <pattern id="${id}-blocks" width="64" height="36" patternUnits="userSpaceOnUse">
        <rect width="64" height="36" fill="#1d1515"/>
        <rect x="1" y="1" width="30" height="16" fill="#241a1a"/><rect x="33" y="1" width="30" height="16" fill="#211818"/>
        <rect x="-15" y="19" width="30" height="16" fill="#1f1717"/><rect x="17" y="19" width="30" height="16" fill="#251b1a"/><rect x="49" y="19" width="30" height="16" fill="#201717"/>
        <path d="M0 17.5H64M0 35.5H64M32 0V18M16 18V36M48 18V36" stroke="#090606" stroke-width="2"/>
        <path d="M2 1.6H30M34 1.6H62M18 19.6H46M50 19.6H64M0 19.6H14" stroke="#ffd9d2" stroke-opacity=".045" stroke-width="1"/>
      </pattern>
      <radialGradient id="${id}-bulb" cx="88%" cy="-6%" r="95%"><stop offset="0" stop-color="#ff6a5a" stop-opacity=".34"/><stop offset=".35" stop-color="#b0101e" stop-opacity=".14"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-vig" cx="50%" cy="45%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient>
      <linearGradient id="${id}-steel" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a2727"/><stop offset=".22" stop-color="#5b5755"/><stop offset=".4" stop-color="#3a3736"/><stop offset=".85" stop-color="#232020"/><stop offset="1" stop-color="#141212"/></linearGradient>
      <linearGradient id="${id}-steelv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".16"/><stop offset=".3" stop-color="#ff3b4a" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>
      <linearGradient id="${id}-bake" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#050404"/><stop offset=".35" stop-color="#2b2324"/><stop offset=".55" stop-color="#151112"/><stop offset="1" stop-color="#040303"/></linearGradient>
      <linearGradient id="${id}-tape" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a1420"/><stop offset=".5" stop-color="#6e0a12"/><stop offset="1" stop-color="#3d0509"/></linearGradient>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9e6e2"/><stop offset=".45" stop-color="#8d8984"/><stop offset=".55" stop-color="#57534f"/><stop offset="1" stop-color="#c9c5bf"/></linearGradient>
      <radialGradient id="${id}-rivet" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#cfcac4"/><stop offset="1" stop-color="#2a2727"/></radialGradient>
      <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>
      <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.4"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-blocks)"/>
    <g opacity=".42" filter="url(#${id}-soft)">${[0, 1, 2, 3, 4].map((k) => `<path d="M${214 + k * 36} -10 L${236 + k * 36} -10 L${176 + k * 36} 240 L${154 + k * 36} 240 Z" fill="#000"/>`).join('')}</g>
    <rect width="${W}" height="${H}" fill="url(#${id}-bulb)"/>
    <text class="rot__hud" x="16" y="22">${esc(ROTARY_UI.hud)}</text>
    <text class="rot__hud rot__hud--r" x="${W - 16}" y="22" text-anchor="end" data-count>0 / 7</text>

    <g class="rot__ringwaves" data-waves transform="translate(28 60)">
      <path d="M-10 -14 A18 18 0 0 1 10 -14" /><path d="M-16 -22 A28 28 0 0 1 16 -22" /><path d="M-22 -30 A38 38 0 0 1 22 -30" />
    </g>
    <ellipse cx="92" cy="212" rx="64" ry="8" fill="#000" opacity=".55" filter="url(#${id}-soft)"/>
    <g class="rot__box">
      <rect x="44" y="30" width="96" height="176" rx="9" fill="url(#${id}-steel)" stroke="#0a0808" stroke-width="1.4"/>
      <rect x="44" y="30" width="96" height="176" rx="9" fill="url(#${id}-steelv)"/>
      <rect x="47.5" y="33.5" width="89" height="169" rx="7" fill="none" stroke="#ffd9d2" stroke-opacity=".08"/>
      ${[[51, 37], [133, 37], [51, 199], [133, 199]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="url(#${id}-rivet)"/>`).join('')}
      <rect x="55" y="43" width="74" height="26" rx="2" fill="#e5dccb"/>
      <rect x="55" y="43" width="74" height="26" rx="2" fill="none" stroke="#d4142a" stroke-opacity=".7" stroke-width=".8"/>
      <text class="rot__plate-a" x="92" y="54" text-anchor="middle">${esc(ROTARY_UI.plate)}</text>
      <text class="rot__plate-b" x="92" y="64" text-anchor="middle">${esc(ROTARY_UI.plateSub)}</text>
      <circle cx="92" cy="114" r="33" fill="#070505" stroke="#000" stroke-width="1.5"/>
      <circle cx="92" cy="114" r="33" fill="none" stroke="#ffd9d2" stroke-opacity=".12" stroke-width="1"/>
      <circle cx="92" cy="114" r="28.5" fill="#cfc4b1"/>
      <g transform="translate(92 114)"><g data-mini>
        <path d="${ring(0, 0, 28.5)}${ring(0, 0, 9.5)}${DIGITS.map((d) => { const [x, y] = polar(holeAngle(d), 19.5); return ring(x, y, 3.7); }).join('')}" fill="#141011" fill-rule="evenodd"/>
        ${mini.replace(/fill="#d9cfbd"/g, 'fill="none"')}
      </g>
        <rect x="-1.6" y="-31" width="3.2" height="13" rx="1.6" fill="url(#${id}-chrome)" transform="rotate(${STOP + 13})"/>
        <circle r="8.5" fill="#efe6d6"/><circle r="8.5" fill="none" stroke="#d4142a" stroke-width=".8"/>
      </g>
      ${grill}
      <rect x="38" y="62" width="10" height="16" rx="2" fill="url(#${id}-chrome)"/>
      <path d="M28 176 C 26 198 40 210 56 200" fill="none" stroke="#0b0909" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M28 176 C 26 198 40 210 56 200" fill="none" stroke="#8d8984" stroke-width="4.6" stroke-dasharray="1.8 1.3"/>
    </g>
    <g class="rot__handset" data-handset>
      <path d="M17 52 Q17 44 28 44 Q39 44 39 52 L39 70 Q39 77 33 79 L32.5 143 Q39 145 39 152 L39 170 Q39 178 28 178 Q17 178 17 170 L17 152 Q17 145 23.5 143 L23 79 Q17 77 17 70 Z" fill="url(#${id}-bake)" stroke="#000" stroke-width="1"/>
      <path d="M20.5 51 L20.5 70 M26 84 L26 138 M20.5 152 L20.5 170" stroke="#fff" stroke-opacity=".16" stroke-width="1.8" stroke-linecap="round"/>
      ${[[24, 56], [32, 56], [28, 62], [24, 66], [32, 66]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1" fill="#000"/>`).join('')}
    </g>

    <g class="rot__tape" transform="translate(0 0)">
      <text class="rot__hud rot__hud--k" x="${TAPE_X + 4}" y="${TAPE_Y - 10}">${esc(ROTARY_UI.line)}</text>
      <path d="M${TAPE_X} ${TAPE_Y} L${TAPE_X + 166} ${TAPE_Y} L${TAPE_X + 162} ${TAPE_Y + 18} L${TAPE_X + 166} ${TAPE_Y + 36} L${TAPE_X} ${TAPE_Y + 36} L${TAPE_X + 4} ${TAPE_Y + 18} Z" fill="url(#${id}-tape)" stroke="#1a0203" stroke-width=".8"/>
      <path d="M${TAPE_X + 4} ${TAPE_Y + 1.5} L${TAPE_X + 163} ${TAPE_Y + 1.5}" stroke="#ffb4a8" stroke-opacity=".3"/>
      <text class="rot__tape-d rot__tape-dash" x="${slotX(3) - 16}" y="${TAPE_Y + 27}" text-anchor="middle">-</text>
      ${slots}
      <rect class="rot__tape-flash" x="${TAPE_X}" y="${TAPE_Y}" width="166" height="36" fill="#fff6f2"/>
    </g>
    <text class="rot__status" x="${TAPE_X + 83}" y="${TAPE_Y + 62}" text-anchor="middle" data-status></text>
    ${scratch}
    <rect width="${W}" height="${H}" fill="url(#${id}-vig)" pointer-events="none"/>
    <g data-fx></g>
  </svg>`;
}

// ───────────────────────────── the dial (thumb zone) ─────────────────────────────
function dialSvg(id) {
  const holes = DIGITS.map((d) => ({ d, xy: polar(holeAngle(d), R) }));
  const wheel = ring(0, 0, RO) + ring(0, 0, RI) + holes.map(({ xy }) => ring(xy[0], xy[1], RH)).join('');
  let plate = '';
  for (const { d, xy } of holes) {
    plate += `<text class="rot__num" x="${n2(xy[0])}" y="${n2(xy[1] + (LETTERS[d] ? 3 : 6.5))}" text-anchor="middle">${d}</text>`;
    if (LETTERS[d]) plate += `<text class="rot__abc" x="${n2(xy[0])}" y="${n2(xy[1] + 13.5)}" text-anchor="middle">${LETTERS[d]}</text>`;
  }
  // tick marks on the plate between the holes' rest places, seen through the holes as they travel
  let ticks = '';
  for (let k = 0; k < 36; k++) {
    const [x0, y0] = polar(k * 10 + 5, R + 15);
    const [x1, y1] = polar(k * 10 + 5, R + 19);
    ticks += `<line x1="${n2(x0)}" y1="${n2(y0)}" x2="${n2(x1)}" y2="${n2(y1)}" stroke="#7a1018" stroke-opacity=".45" stroke-width="1"/>`;
  }
  const rims = holes.map(({ d, xy }) => `<circle class="rot__rim" cx="${n2(xy[0])}" cy="${n2(xy[1])}" r="${RH}" data-rim="${d}"/>`).join('');
  const [sx, sy] = polar(STOP, R);
  return `<svg class="rot-dial" viewBox="${-VB} ${-VB} ${2 * VB} ${2 * VB}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-face" cx="46%" cy="36%" r="66%"><stop offset="0" stop-color="#3a3737"/><stop offset=".55" stop-color="#1c1a1a"/><stop offset=".9" stop-color="#0b0a0a"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <radialGradient id="${id}-plate" cx="45%" cy="35%" r="70%"><stop offset="0" stop-color="#f3ebdc"/><stop offset=".7" stop-color="#ddd1bc"/><stop offset="1" stop-color="#b8a98f"/></radialGradient>
      <radialGradient id="${id}-wheel" cx="50%" cy="50%" r="50%"><stop offset=".42" stop-color="#2e2628"/><stop offset=".7" stop-color="#171213"/><stop offset=".93" stop-color="#0b0808"/><stop offset="1" stop-color="#2a2223"/></radialGradient>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f1ec"/><stop offset=".4" stop-color="#9a958f"/><stop offset=".55" stop-color="#4e4a46"/><stop offset="1" stop-color="#d7d2cb"/></linearGradient>
      <linearGradient id="${id}-rimlight" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd9d2" stop-opacity=".5"/><stop offset=".5" stop-color="#ffd9d2" stop-opacity="0"/><stop offset="1" stop-color="#ff3b4a" stop-opacity=".35"/></linearGradient>
      <radialGradient id="${id}-card" cx="40%" cy="35%" r="75%"><stop offset="0" stop-color="#fbf6ec"/><stop offset="1" stop-color="#d6cab4"/></radialGradient>
      <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
      <filter id="${id}-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity=".75"/></filter>
    </defs>
    <circle r="${VB - 1}" fill="url(#${id}-face)" stroke="#d4142a" stroke-opacity=".28"/>
    <circle r="${RO + 1}" fill="url(#${id}-plate)"/>
    <circle r="${R + 23}" fill="none" stroke="#7a1018" stroke-opacity=".35" stroke-width=".8"/>
    <circle r="${R - 23}" fill="none" stroke="#7a1018" stroke-opacity=".35" stroke-width=".8"/>
    ${ticks}
    ${plate}
    <g data-wheel>
      <path d="${wheel}" fill="url(#${id}-wheel)" fill-rule="evenodd" filter="url(#${id}-shadow)"/>
      <circle r="${RO - 0.6}" fill="none" stroke="url(#${id}-rimlight)" stroke-width="1.4"/>
      <circle r="${RI + 0.6}" fill="none" stroke="#ffd9d2" stroke-opacity=".14" stroke-width="1"/>
      ${rims}
      <circle class="rot__grip" r="${RH - 3}" data-grip/>
      <g class="rot__ghost" data-ghost><circle r="15" /><ellipse cx="-2" cy="-5" rx="7" ry="5" /></g>
    </g>
    <path d="M${n2(polar(STOP - 132, RO - 2)[0])} ${n2(polar(STOP - 132, RO - 2)[1])} A${RO - 2} ${RO - 2} 0 0 1 ${n2(polar(STOP - 40, RO - 2)[0])} ${n2(polar(STOP - 40, RO - 2)[1])}" fill="none" stroke="#fff" stroke-opacity=".07" stroke-width="3" stroke-linecap="round"/>
    <circle class="rot__next" r="${RH + 3}" data-next/>
    <circle class="rot__wait" r="${RH - 1}" data-wait/>
    <g transform="rotate(${STOP + 14})" filter="url(#${id}-shadow)">
      <path d="M-5 ${-RO - 9} Q0 ${-RO - 14} 5 ${-RO - 9} L4 ${-R + 4} Q0 ${-R + 9} -4 ${-R + 4} Z" fill="url(#${id}-chrome)" stroke="#2a2626" stroke-width=".8"/>
      <circle cy="${-RO - 6}" r="3" fill="#2a2626"/><circle cy="${-RO - 6}" r="1.6" fill="url(#${id}-chrome)"/>
    </g>
    <circle class="rot__stopflash" cx="${n2(sx)}" cy="${n2(sy)}" r="${RH + 4}" fill="#ff3b4a" filter="url(#${id}-glow)"/>
    <circle r="${RI - 1}" fill="url(#${id}-card)"/>
    <circle r="${RI - 5}" fill="none" stroke="#d4142a" stroke-opacity=".75" stroke-width="1"/>
    <circle r="${RI - 1}" fill="none" stroke="url(#${id}-chrome)" stroke-width="3"/>
    <text class="rot__card-a" y="-16" text-anchor="middle">${esc(ROTARY_UI.plate)}</text>
    <line x1="-34" x2="34" y1="-8" y2="-8" stroke="#d4142a" stroke-opacity=".6" stroke-width=".8"/>
    <text class="rot__card-b" y="9" text-anchor="middle">${esc(ROTARY_UI.card)}</text>
    <text class="rot__card-c" y="25" text-anchor="middle">${esc(ROTARY_UI.hud)}</text>
    <g data-fx></g>
  </svg>`;
}

const padHtml = (id, hint, number, pin) => `<div class="rot-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <div class="rot-pad__dial">
      ${dialSvg(id)}
      <div class="rot-slip is-closed" data-slip>
        <div class="rot-slip__paper">
          <span class="rot-slip__back">${esc(ROTARY_UI.slipBack)}</span>
          <span class="rot-slip__front"><small>${esc(ROTARY_UI.slipName)}</small><strong>${esc(pretty(number))}</strong><em>${esc(pin ? ROTARY_UI.slipNotePinned : ROTARY_UI.slipNote)}</em></span>
        </div>
      </div>
    </div>
    <span class="rot-pad__keys">${esc(ROTARY_UI.keys)}</span>
  </div>`;

export default function mount(el, params, api) {
  const id = `rot${++uid}`;
  const number = String(params.digits || '');
  const n = number.length || ROTARY.length;
  const showMs = params.showMs ?? ROTARY.showMs;
  const countAt = params.countAt ?? ROTARY.countAt;
  const practice = !!params.practice;

  el.innerHTML = artSvg(id, params);
  api.thumb.innerHTML = padHtml(id, api.hint || ROTARY_UI.hint, number, !!params.pin);
  const art = el.querySelector('svg');
  const dial = api.thumb.querySelector('.rot-dial');
  const $a = (sel) => art.querySelector(sel);
  const $d = (sel) => dial.querySelector(sel);
  const wheelEl = $d('[data-wheel]');
  const miniEl = $a('[data-mini]');
  const slip = api.thumb.querySelector('[data-slip]');
  const statusEl = $a('[data-status]');
  const countEl = $a('[data-count]');
  const grip = $d('[data-grip]');
  const nextEl = $d('[data-next]');
  const waitEl = $d('[data-wait]');
  const ghost = $d('[data-ghost]');
  const fxArt = $a('[data-fx]');
  const fxDial = $d('[data-fx]');

  const dialled = []; // { d, at }: the inputs
  let grab = null; // { d, pointerId, angle, turned, auto: { t0, dur } | null, atStop }
  let spring = null; // { from, t0, until, last }: the wheel on its way back
  let lockUntil = 0; // no hole can be taken before this (the wheel is still springing back)
  let waiting = null; // { d, pointerId, angle } or { d, key: true }: a hole pressed while the wheel was coming home
  let live = false; // GO has come and the round is not over
  let over = false; // seven digits in, or a wrong one
  let status = '';
  let slipState = 'closed';
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  const expected = () => Number(number[dialled.length]);
  const setStatus = (text, tone = '') => {
    const key = `${text}|${tone}`;
    if (key === status) return;
    status = key;
    statusEl.textContent = text;
    statusEl.setAttribute('class', `rot__status${tone ? ` is-${tone}` : ''}`);
  };
  const setSlip = (s) => {
    if (s === slipState) return;
    slipState = s;
    slip.className = `rot-slip is-${s}`;
  };

  // ── juice ──
  function sparksAt(svg, host, x, y, k = 6) {
    let html = '';
    for (let i = 0; i < k; i++) {
      const a = (360 / k) * i + Math.random() * 30;
      html += `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${a.toFixed(0)})"><line class="spark" x1="0" y1="0" x2="${(4 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(18 + Math.random() * 16).toFixed(0)}px;animation-delay:${i * 10}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    host.appendChild(g);
    later(() => g.remove(), 700);
  }
  function pulse(target, cls, ms = 500) {
    target.classList.remove(cls);
    void target.getBoundingClientRect();
    target.classList.add(cls);
    later(() => target.classList.remove(cls), ms);
  }
  function refuse(d, word) {
    const rim = $d(`[data-rim="${d}"]`);
    if (rim) pulse(rim, 'is-refused', 450);
    api.sfx('deny', { gain: 0.5 });
    api.vibrate(20);
    if (word) api.say(word);
  }

  // ── the tape ──
  function stamp(k, d, right) {
    const slot = $a(`[data-slot="${k}"]`);
    if (!slot) return;
    slot.textContent = String(d);
    slot.classList.add(right ? 'is-in' : 'is-wrong');
    pulse($a('.rot__tape'), 'is-hit', 420);
    countEl.textContent = `${Math.min(dialled.length, n)} / ${n}`;
  }

  // ── taking a hole ──
  const toDial = (e) => {
    const m = dial.getScreenCTM?.();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  function holeAt(p) {
    let best = null;
    for (const d of DIGITS) {
      const [x, y] = polar(holeAngle(d), R);
      const dist = Math.hypot(p.x - x, p.y - y);
      if (dist <= GRAB && (!best || dist < best.dist)) best = { d, dist };
    }
    return best ? best.d : null;
  }
  /**
   * Takes hole d at t (a finger, or a key with `auto`), when the wheel is free; false when it is not. A hole pressed
   * while the wheel is still springing back is kept (`waiting`): the finger rides it home, and the wheel catches it
   * the moment it is back (frame), so a quick dialer never loses a press.
   */
  function take(d, t, how) {
    if (!live || over || grab) return false;
    if (t < showMs) { api.say(ROTARY_UI.waitSlip); return false; }
    if (t < lockUntil || spring) {
      waiting = how.auto ? { d, key: true } : { d, pointerId: how.pointerId, angle: how.angle };
      const [x, y] = polar(holeAngle(d), R);
      waitEl.setAttribute('cx', n2(x));
      waitEl.setAttribute('cy', n2(y));
      waitEl.classList.add('is-on');
      api.vibrate(4);
      return false;
    }
    if (practice && d !== expected()) { refuse(d, ROTARY_UI.notThat); return false; }
    grab = { d, turned: 0, atStop: false, pointerId: null, angle: 0, auto: null, ...how };
    const [x, y] = polar(holeAngle(d), R);
    grip.setAttribute('cx', n2(x));
    grip.setAttribute('cy', n2(y));
    dial.classList.add('is-grabbed');
    api.sfx('tap', { gain: 0.35 });
    api.vibrate(6);
    return true;
  }
  function turnTo(deg) {
    const g = grab;
    const travel = travelDeg(g.d);
    g.turned = Math.min(travel, Math.max(0, deg));
    if (!g.atStop && g.turned >= travel - 0.5) {
      g.atStop = true;
      api.sfx('tap', { gain: 0.7 });
      api.vibrate(12);
      pulse(dial, 'is-stop', 380);
      const [sx, sy] = polar(STOP, R);
      sparksAt(dial, fxDial, sx, sy, 5);
    } else if (g.atStop && g.turned < travel - 8) g.atStop = false;
  }
  /** Lets go of the wheel at t: past 80% of the travel the digit is dialled; the wheel springs back either way. */
  function letGo(t, cancelled = false) {
    const g = grab;
    if (!g) return;
    grab = null;
    dial.classList.remove('is-grabbed');
    const travel = travelDeg(g.d);
    const from = g.turned;
    if (!cancelled && from >= travel * countAt - 1e-9) {
      const prev = dialled[dialled.length - 1] || null;
      // A pull quicker than a hand can make (under 250 ms) counts from when it could have ended.
      const at = Math.max(Math.round(t), earliestAt(params, prev));
      dialled.push({ d: g.d, at });
      lockUntil = at + returnMs(g.d);
      spring = { from, t0: t, until: Math.max(t + from / RETURN_DEG_MS, lockUntil), last: Math.floor(from / ROTARY.stepDeg + 1e-6) };
      dialledOne(g.d, dialled.length - 1);
    } else {
      spring = from > 0.5 ? { from, t0: t, until: t + from / RETURN_DEG_MS, last: Math.floor(from / ROTARY.stepDeg + 1e-6) } : null;
      lockUntil = spring ? spring.until : t;
      if (from > 6 && !cancelled) { api.sfx('tap', { gain: 0.25 }); setStatus(ROTARY_UI.short, 'hint'); }
    }
  }
  function dialledOne(d, k) {
    const right = d === Number(number[k]);
    api.pip(k, right ? 'perfect' : 'miss');
    stamp(k, d, right);
    if (!right) {
      over = true;
      setStatus(ROTARY_UI.wrong, 'bad');
      art.classList.add('is-dead');
      api.sfx('tap', { gain: 0.6 });
      api.vibrate(40);
      api.shake();
      api.say(ROTARY_UI.wrong);
      later(() => api.done(), 650);
      return;
    }
    api.vibrate(8);
    if (dialled.length < n) { setStatus(dialled.length === 3 ? ROTARY_UI.four : params.pin ? ROTARY_UI.wall : ROTARY_UI.dial); return; }
    // All seven: it rings twice, and somebody picks up.
    over = true;
    setStatus(ROTARY_UI.ringing, 'ring');
    art.classList.add('is-ringing');
    api.say(ROTARY_UI.ringing);
    const rings = () => { api.sfx('buzz'); api.vibrate(90); pulse(art, 'is-ring', 900); };
    later(rings, 120);
    later(rings, 120 + RING_EVERY);
    later(() => { setStatus(ROTARY_UI.pickup, 'ok'); sparksAt(art, fxArt, 28, 48, 8); api.done(); }, 120 + RING_EVERY + 520);
  }

  // ── pointer ──
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = toDial(e);
    if (!p) return;
    const d = holeAt(p);
    if (d == null) return;
    const t = api.now() - eventAge(e);
    take(d, t, { pointerId: e.pointerId, angle: angleAt(0, 0, p.x, p.y) });
  };
  const onMove = (e) => {
    if (waiting && waiting.pointerId === e.pointerId) {
      // Riding the wheel home: where the finger is now is where the pull starts from when it catches.
      const p = toDial(e);
      if (p && Math.hypot(p.x, p.y) >= 18) waiting.angle = angleAt(0, 0, p.x, p.y);
      return;
    }
    const g = grab;
    if (!g || g.auto || g.pointerId !== e.pointerId) return;
    const p = toDial(e);
    if (!p || Math.hypot(p.x, p.y) < 18) return; // over the axle the angle means nothing
    const a = angleAt(0, 0, p.x, p.y);
    const delta = turnBetween(g.angle, a);
    g.angle = a;
    if (Math.abs(delta) > 100) return; // a jump across the dial, not a pull
    turnTo(g.turned + delta);
  };
  const onUp = (e) => {
    if (waiting && waiting.pointerId === e.pointerId) { waiting = null; waitEl.classList.remove('is-on'); }
    if (!grab || grab.auto || grab.pointerId !== e.pointerId) return;
    letGo(api.now() - eventAge(e), e.type === 'pointercancel');
  };
  dial.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  // ── keys: 0-9 pull that hole round to the stop ──
  const onKey = (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !/^[0-9]$/.test(e.key)) return;
    if (e.target?.closest?.('input, textarea, select')) return;
    e.preventDefault();
    const d = Number(e.key);
    const t = api.now() - eventAge(e);
    take(d, t, { auto: { t0: t, dur: Math.max(KEY_MIN_MS, travelDeg(d) / KEY_DEG_MS) } });
  };
  document.addEventListener('keydown', onKey);

  // ── the practice demo: a ghost fingertip pulls the first hole round before GO ──
  const demo = practice && api.lead >= 1800 ? { d: Number(number[0]) || 5, from: 300, pull: 650, hold: 160 } : null;
  let demoSaid = false;

  function angleNow(t) {
    if (grab) return grab.turned;
    if (spring) {
      const k = Math.min(1, Math.max(0, (t - spring.t0) / Math.max(1, spring.until - spring.t0)));
      const a = spring.from * (1 - k);
      const step = Math.floor(a / ROTARY.stepDeg + 1e-6);
      if (step < spring.last) {
        spring.last = step;
        api.sfx('key', { gain: 0.5 }); // a click per hole on the way back
      }
      if (k >= 1) spring = null;
      return a;
    }
    return 0;
  }

  function frame(t) {
    let a = 0;
    if (t < 0) {
      if (demo) {
        const tau = t + api.lead;
        const travel = travelDeg(demo.d);
        const [x, y] = polar(holeAngle(demo.d), R);
        const pullEnd = demo.from + demo.pull;
        const back = pullEnd + demo.hold;
        if (tau >= demo.from && tau < back) a = travel * Math.min(1, (tau - demo.from) / demo.pull);
        else if (tau >= back) a = Math.max(0, travel - (tau - back) * RETURN_DEG_MS);
        ghost.setAttribute('transform', `translate(${n2(x)} ${n2(y)})`);
        ghost.classList.toggle('is-on', tau >= demo.from - 150 && tau < back);
        if (!demoSaid && tau >= pullEnd) { demoSaid = true; setStatus(ROTARY_UI.demo, 'hint'); }
        if (t > -60) { a = 0; ghost.classList.remove('is-on'); }
      }
      if (!demo || !demoSaid) setStatus(ROTARY_UI.wait);
      setSlip('closed');
    } else {
      if (!live && !over) { live = true; setStatus(ROTARY_UI.read); }
      if (grab?.auto) {
        const g = grab;
        turnTo(travelDeg(g.d) * Math.min(1, (t - g.auto.t0) / g.auto.dur));
        if (t >= g.auto.t0 + g.auto.dur) letGo(g.auto.t0 + g.auto.dur);
      }
      a = angleNow(t);
      // The wheel is home with a finger (or a key) still waiting on a hole: it catches it now.
      if (waiting && !grab && !spring && t >= lockUntil) {
        const w = waiting;
        waiting = null;
        waitEl.classList.remove('is-on');
        if (live && !over) {
          if (w.key) take(w.d, t, { auto: { t0: t, dur: Math.max(KEY_MIN_MS, travelDeg(w.d) / KEY_DEG_MS) } });
          else take(w.d, t, { pointerId: w.pointerId, angle: w.angle });
          a = angleNow(t);
        }
      }
      if (t < showMs) setSlip('open');
      else {
        setSlip('gone');
        if (status.startsWith(`${ROTARY_UI.read}|`)) setStatus(params.pin ? ROTARY_UI.wall : ROTARY_UI.dial);
      }
      // the hole to take next, on a practice call, while the wheel is free
      const free = live && !over && !grab && !spring && t >= showMs && t >= lockUntil;
      dial.classList.toggle('is-busy', !!spring || (live && !over && t < lockUntil));
      if (practice && free && dialled.length < n) {
        const [x, y] = polar(holeAngle(expected()), R);
        nextEl.setAttribute('cx', n2(x));
        nextEl.setAttribute('cy', n2(y));
        nextEl.classList.add('is-on');
      } else nextEl.classList.remove('is-on');
    }
    wheelEl.setAttribute('transform', `rotate(${a.toFixed(2)})`);
    miniEl.setAttribute('transform', `rotate(${a.toFixed(2)})`);
  }

  setStatus(ROTARY_UI.wait);
  return {
    slots: n,
    inputs() {
      return { digits: dialled.map((x) => ({ d: x.d, at: x.at })) };
    },
    frame,
    end() {
      live = false;
      over = true;
      waiting = null;
      waitEl.classList.remove('is-on');
      if (grab) { grab = null; dial.classList.remove('is-grabbed'); }
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      dial.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.removeEventListener('keydown', onKey);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
