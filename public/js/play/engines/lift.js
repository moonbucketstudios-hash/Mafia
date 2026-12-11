// LIFT on the stage (docs/plays/README.md, LIFT): a low close-up behind a man in a camel coat on an evening street, a
// blurred crowd and a lit streetcar behind him under a sodium lamp. The corner of a fat wallet shows at his slash
// pocket, and two fingers already have it. Put a finger anywhere on the stage (the draw strip in the thumb zone is the
// natural place) and draw it out, right and a little up: 220 px of finger take it clear. Smooth and steady: past his
// comfortable pace, or on a jerk, his attention rises, shown in the picture (his head turns, the cheek, the nose and
// then the eye come round at the top edge) and on a thin arc gauge; when he stirs (the coat sways, his shoulder rolls,
// told 300 ms ahead) any movement counts for much more. On a desk: hold → or Space to draw at an easy pace, let go to
// ease off. The meter is the shared engine's (liftMeter), fed the very vertices the stage sends, so the turn and the
// clear on screen are the server's.
//
// params (shared/play/lift.js gen): { coat, label, track, ease, heat, cool, coolMove, stirHeat, jerkFree, jerk,
// slowDown, stirJerk, tellMs, perfect, limitMs, floorMs, practice, reduced, s, stirs: [{ a, b }] }.
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), end(t), destroy() }; api is the stage's.
import { LIFT, LIFT_UI, liftMeter, stirTellAt, stirAt } from '/shared/play/lift.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const SAMPLE_MS = 40; // a vertex every 40 ms while the wallet moves (the server wants 30 at least)
const SETTLE_MS = 100; // a finger still this long has stopped (a phone can drop a move or two; that is not a stop)
const GAP = LIFT.minGapMs;
const TICK_UNITS = 55; // a cloth tick every 55 units drawn (faster drawing, faster ticks)
// The slash pocket: a steep slit; the wallet slides out of it at right angles, right and a little up.
const SLIT = [[152, 124], [170, 198]];
const MX = (SLIT[0][0] + SLIT[1][0]) / 2;
const MY = (SLIT[0][1] + SLIT[1][1]) / 2;
const SL = Math.hypot(SLIT[1][0] - SLIT[0][0], SLIT[1][1] - SLIT[0][1]);
const SX = (SLIT[1][0] - SLIT[0][0]) / SL; // along the slit (down)
const SY = (SLIT[1][1] - SLIT[0][1]) / SL;
const UX = SY; // out of the pocket: perpendicular to the slit, to the right
const UY = -SX;
const ANG = (Math.atan2(UY, UX) * 180) / Math.PI;
const WL = 86; // the wallet's length along u
const WH = 46; // and its height along the slit
const SHOW0 = 16; // how much of it shows at the start
const TRAVEL = WL - SHOW0 + 10; // art units from the start to clear of the pocket
const HEAD = { x: 206, y: 21 };
const GAUGE = { x: 34, y: 34, r: 19 };
let uid = 0;

const COATS = {
  camel: { base: '#b07f4b', light: '#dcae72', dark: '#5e3c20', deep: '#3a2412', seam: '#4a2f18', belt: '#9a6c3c', button: '#3b2416' },
  navy: { base: '#2a3550', light: '#4a5d86', dark: '#141a2c', deep: '#0b0f1b', seam: '#0d1222', belt: '#232d45', button: '#0e0f14' },
  tweed: { base: '#6e6658', light: '#a09582', dark: '#3a342c', deep: '#221e19', seam: '#2c2721', belt: '#5d564a', button: '#2a2018' }
};

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
/** A tiny seeded stream for the art (never the round's own numbers). */
function artRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** The wallet's anchor (its front edge's middle) after `k` of the draw (0 … 1, a little past 1 when it flies). */
const anchor = (k) => ({ x: MX + UX * (SHOW0 + TRAVEL * k), y: MY + UY * (SHOW0 + TRAVEL * k) });
/** An arc path on the gauge from fraction a to b of its half circle (left → right over the top). */
function arc(cx, cy, r, a, b) {
  const p = (f) => [cx - r * Math.cos(Math.PI * f), cy - r * Math.sin(Math.PI * f)];
  const [x0, y0] = p(a);
  const [x1, y1] = p(b);
  return `M${f1(x0)} ${f1(y0)} A${r} ${r} 0 0 1 ${f1(x1)} ${f1(y1)}`;
}

// ───────────────────────────── the art ─────────────────────────────
function backdrop(id, rng) {
  // the crowd: blurred hats and shoulders, rim-lit from the lamp on the left
  let crowd = '';
  const figs = [[-8, 74, 1.15], [30, 58, 0.9], [62, 44, 0.7], [286, 40, 0.75], [318, 52, 0.95], [352, 70, 1.2], [126, 30, 0.55], [262, 24, 0.5]];
  for (const [x, y, s] of figs) {
    const hat = rng() < 0.7;
    crowd += `<g transform="translate(${x} ${y}) scale(${s})">
      <path d="M-34 80 Q-32 30 -12 22 Q0 18 12 22 Q32 30 34 80 Z" fill="#0b0a0e"/>
      <ellipse cx="0" cy="6" rx="12" ry="14" fill="#0e0c10"/>
      ${hat ? '<ellipse cx="0" cy="-5" rx="19" ry="4" fill="#09080b"/><path d="M-11 -5 Q-10 -19 0 -20 Q10 -19 11 -5 Z" fill="#0b0a0d"/>' : ''}
      <path d="M-12 4 Q-13 -6 -6 -10" stroke="#ffb35c" stroke-opacity=".28" stroke-width="2" fill="none"/>
      <path d="M-33 78 Q-31 34 -13 24" stroke="#ffb35c" stroke-opacity=".16" stroke-width="2.4" fill="none"/>
    </g>`;
  }
  let bokeh = '';
  const tones = ['#ffc36b', '#ffd9a0', '#ff4a3a', '#fff0d8', '#ffb15a'];
  for (let k = 0; k < 16; k++) {
    const x = k < 8 ? rng() * 90 : 250 + rng() * 108;
    const y = 4 + rng() * 80;
    bokeh += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(2.5 + rng() * 6.5)}" fill="${tones[k % tones.length]}" opacity="${f1(0.18 + rng() * 0.4)}"/>`;
  }
  let tram = '';
  for (let k = 0; k < 9; k++) tram += `<rect x="${12 + k * 30}" y="9" width="21" height="13" rx="2" fill="#ffcf87"/>`;
  return `<rect width="${W}" height="${H}" fill="url(#${id}-sky)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-sodium)"/>
    <g filter="url(#${id}-far)">
      <path d="M0 18 Q90 10 180 16 T358 12" stroke="#ff3b4a" stroke-opacity=".5" stroke-width="2.2" fill="none"/>
      ${bokeh}
    </g>
    <g class="lift__tram" opacity=".8"><g transform="translate(150 22)">
        <rect x="0" y="0" width="290" height="34" rx="6" fill="#1d1416"/>
        <rect x="0" y="27" width="290" height="5" fill="#3a1f18"/>
        ${tram}
        <circle cx="4" cy="22" r="3.4" fill="#ff3b4a"/><circle cx="286" cy="22" r="3.4" fill="#fff4d6"/>
        <line x1="150" y1="0" x2="190" y2="-30" stroke="#2a2022" stroke-width="1.4"/>
    </g></g>
    <g filter="url(#${id}-mid)">${crowd}</g>`;
}

/** The man's head at the top edge, from behind under his hat: data-face slides in as he turns (gauge 0 … 1). */
function headSvg(id, c) {
  return `<g data-head transform="translate(${HEAD.x} ${HEAD.y})">
    <path d="M-12 16 L-13 40 L13 40 L12 16 Z" fill="#6b4632"/>
    <ellipse cx="0" cy="0" rx="22" ry="26" fill="url(#${id}-hair)"/>
    <g clip-path="url(#${id}-skull)">
      <g data-face>
        <ellipse cx="0" cy="3" rx="22" ry="27" fill="url(#${id}-skin)"/>
        <path d="M-6 21 Q4 26 14 20" stroke="#6a3d28" stroke-opacity=".5" stroke-width="1.4" fill="none"/>
      </g>
      <path d="M-22 -9 Q0 -14 22 -9 L22 -30 L-22 -30 Z" fill="#17100d"/>
    </g>
    <g data-nose><path d="M0 -2 Q-7 6 -9 10 Q-6 12 -1 12" fill="#c58f6a" stroke="#7a4b33" stroke-width=".8" stroke-linejoin="round"/></g>
    <g data-eye>
      <path d="M-5 0 Q0 -4.5 5 0 Q0 3.2 -5 0 Z" fill="#efe6d6"/>
      <circle data-iris cx="0" cy="-.4" r="2.1" fill="#2a1c14"/>
      <circle data-glint cx=".7" cy="-1.1" r=".7" fill="#fff"/>
      <path data-brow d="M-7 -6 Q0 -9.5 7 -6.5" stroke="#1c120d" stroke-width="2.2" stroke-linecap="round" fill="none"/>
    </g>
    <g data-ear><ellipse cx="0" cy="3" rx="4.6" ry="7.6" fill="#c08a64"/><path d="M1 -2 Q-2 3 1 8" stroke="#7a4b33" stroke-width="1" fill="none"/></g>
    <path d="M-20 -6 Q-21 -1 -18 3" stroke="#3a2a22" stroke-opacity=".6" stroke-width="1.2" fill="none"/>
    <path d="M-21.5 -4 Q-23 10 -15 21" stroke="#ffb35c" stroke-opacity=".38" stroke-width="1.6" stroke-linecap="round" fill="none"/>
    <path d="M-12 18 L-12.6 36" stroke="#ffb35c" stroke-opacity=".3" stroke-width="1.4" fill="none"/>
    <ellipse cx="0" cy="-12" rx="38" ry="8" fill="#141011"/>
    <path d="M-38 -12 Q0 -3 38 -12" stroke="#ffb35c" stroke-opacity=".32" stroke-width="1.1" fill="none"/>
    <rect x="-24" y="-40" width="48" height="26" rx="6" fill="#1a1314"/>
    <rect x="-24" y="-19" width="48" height="5" fill="#3a0c10"/>
    <path d="M-23 -36 L-23 -15" stroke="#ffb35c" stroke-opacity=".25" stroke-width="1.4"/>
    <path d="M-24 -18.5 L24 -18.5" stroke="#ff6a5a" stroke-opacity=".3" stroke-width=".6"/>
    <path d="M-26 30 Q-30 44 -36 52 L-6 48 L-2 34 Z" fill="${c.base}"/>
    <path d="M26 30 Q31 42 40 50 L6 48 L2 34 Z" fill="${c.dark}"/>
  </g>`;
}

/** Two adult fingers pinching the wallet, the hand and the cuff running off to the bottom right (wallet frame: u right, v down the slit). */
function handSvg(id) {
  return `<g data-hand>
    <path d="M10 -30 C40 -26 70 -6 96 26 L150 90 L190 40 L120 -24 C90 -44 46 -48 16 -42 Z" fill="#141217"/>
    <path d="M108 -18 L176 46" stroke="#2d2a31" stroke-width="1.4"/>
    <path d="M100 -6 L120 -30 L136 -14 L116 10 Z" fill="#e9e0cf"/>
    <circle cx="118" cy="-10" r="2.6" fill="#c9a45c" stroke="#7a5a26" stroke-width=".6"/>
    <path d="M-4 -16 C12 -22 30 -22 52 -16 C70 -10 92 -4 104 2 L96 26 C82 22 64 14 50 10 C30 6 12 4 -2 -2 Z" fill="url(#${id}-hand)"/>
    <path d="M-5 -14 C6 -18 22 -18 40 -14 L42 -6 C26 -8 10 -8 -3 -6 Z" fill="url(#${id}-finger)"/>
    <path d="M-1 2 C14 0 30 2 46 8 L44 16 C28 12 14 12 0 12 Z" fill="url(#${id}-finger)"/>
    <path d="M-6 -12.5 Q-8 -10 -5 -7.5 L4 -8.5 Q5 -11 3 -13.5 Z" fill="#ecc6ab" stroke="#9a6a4c" stroke-width=".5"/>
    <path d="M-2 4.5 Q-4 7 -1 10 L8 9.5 Q9 7 7 4.5 Z" fill="#ecc6ab" stroke="#9a6a4c" stroke-width=".5"/>
    <path d="M20 -16 Q21 -12 19 -8 M26 2 Q27 6 25 11 M60 -9 Q62 -3 59 3" stroke="#7d4f35" stroke-opacity=".55" stroke-width=".9" fill="none"/>
    <path d="M-4 -15 C14 -20 34 -19 52 -14" stroke="#f2c9a6" stroke-opacity=".55" stroke-width="1" fill="none"/>
  </g>`;
}

/** The fat wallet in its own frame: front edge at x = 0, the body back to x = −WL, the slit's middle at y = 0. */
function walletSvg(id) {
  const h = WH / 2;
  return `<g data-wallet>
    <rect x="${-WL}" y="${-h}" width="${WL}" height="${WH}" rx="6" fill="url(#${id}-leather)"/>
    <rect x="${-WL + 3}" y="${-h + 3}" width="${WL - 6}" height="${WH - 6}" rx="4" fill="none" stroke="#d8a873" stroke-opacity=".45" stroke-width=".9" stroke-dasharray="2.2 1.8"/>
    <path d="M${-WL + 6} ${-h - 2.6} L-8 ${-h - 3.4} L-6 ${-h + 1} L${-WL + 6} ${-h + 1.6} Z" fill="#e9dfc8"/>
    <path d="M${-WL + 10} ${-h - 4.2} L-16 ${-h - 5} L-14 ${-h} L${-WL + 10} ${-h} Z" fill="#c9bfa4"/>
    <path d="M${-WL + 14} ${-h - 1.2} L-20 ${-h - 1.6}" stroke="#6f7c5a" stroke-opacity=".7" stroke-width=".8"/>
    <path d="M${-WL / 2} ${-h + 2} L${-WL / 2} ${h - 2}" stroke="#1a0806" stroke-opacity=".55" stroke-width="1.6"/>
    <path d="M-4 ${-h + 2} Q-1 0 -4 ${h - 2}" stroke="#c78a5c" stroke-opacity=".5" stroke-width="2" fill="none"/>
    <path d="M-10 ${-h + 1} Q-2 ${-h + 1} -1 ${-h + 7}" stroke="#e3b082" stroke-opacity=".45" stroke-width="2.2" fill="none"/>
    <path d="M-12 ${h - 1} Q-2 ${h - 1} -1 ${h - 7}" stroke="#e3b082" stroke-opacity=".3" stroke-width="2.2" fill="none"/>
    <rect class="lift__wflash" x="${-WL - 3}" y="${-h - 6}" width="${WL + 6}" height="${WH + 9}" rx="8" fill="#fff6f2"/>
  </g>`;
}

/** A soft stroke without a blur filter: three strokes, wide and faint to narrow and firmer (cheap to redraw). */
function soft(d, color, opacity, width) {
  return [[2.4, 0.28], [1.5, 0.4], [0.7, 0.55]].map(([w, o]) => `<path d="${d}" stroke="${color}" stroke-opacity="${(opacity * o).toFixed(3)}" stroke-width="${f1(width * w)}" stroke-linecap="round" fill="none"/>`).join('');
}

function coatSvg(id, c, rng) {
  // the coat's outline: his right sleeve on the left, the shoulders under the head, the back running off to the right
  const body = 'M10 240 C16 196 26 150 44 112 C52 94 60 80 76 70 C100 58 130 52 160 48 L184 44 C192 36 196 30 200 26 L214 26 C220 32 226 38 236 44 L262 48 C292 52 318 60 336 76 C352 92 360 120 364 150 L364 240 Z';
  const sleeve = 'M10 240 C16 196 26 150 44 112 C52 94 60 80 76 70 C92 64 108 62 120 64 C124 92 122 150 114 240 Z';
  let flecks = '';
  for (let k = 0; k < 70; k++) flecks += `<rect x="${f1(rng() * 14)}" y="${f1(rng() * 12)}" width="${f1(0.6 + rng() * 1.6)}" height=".55" fill="${k % 3 ? '#fff' : '#000'}" opacity="${f1(k % 3 ? 0.08 : 0.16)}" transform="rotate(${Math.round(rng() * 60 - 30)} 7 6)"/>`;
  return `<defs>
      <pattern id="${id}-twill" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><rect width="3.2" height="1.3" fill="#000" opacity=".16"/><rect y="1.8" width="3.2" height=".5" fill="#fff" opacity=".07"/></pattern>
      <pattern id="${id}-fleck" width="14" height="12" patternUnits="userSpaceOnUse">${flecks}</pattern>
      <clipPath id="${id}-coat"><path d="${body}"/></clipPath>
    </defs>
    <path d="${body}" fill="${c.base}"/>
    <g clip-path="url(#${id}-coat)">
      <path d="M222 96 C262 92 312 100 364 112 L364 128 C312 118 262 112 222 114 Z" fill="${c.belt}"/>
      <path d="M222 96 C262 92 312 100 364 112" stroke="${c.light}" stroke-opacity=".35" stroke-width="1" fill="none"/>
      <path d="M224 99 C262 95 312 103 364 115 M224 111 C262 109 312 115 364 125" stroke="${c.seam}" stroke-opacity=".7" stroke-width=".7" stroke-dasharray="1.6 1.4" fill="none"/>
      <circle cx="242" cy="105" r="4.2" fill="${c.button}" stroke="#000" stroke-opacity=".5"/><circle cx="242" cy="105" r="1.9" fill="none" stroke="#c8a070" stroke-opacity=".35" stroke-width=".7"/>
      <circle cx="340" cy="114" r="4.2" fill="${c.button}" stroke="#000" stroke-opacity=".5"/><circle cx="340" cy="114" r="1.9" fill="none" stroke="#c8a070" stroke-opacity=".35" stroke-width=".7"/>
      <path d="M200 70 C204 120 208 170 214 240" stroke="${c.seam}" stroke-opacity=".6" stroke-width="1.3" fill="none"/>
      <path d="M202 72 C206 120 210 170 216 240" stroke="${c.light}" stroke-opacity=".22" stroke-width=".8" fill="none"/>
      <path d="M286 60 C290 120 292 180 290 240" stroke="${c.seam}" stroke-opacity=".55" stroke-width="1.1" fill="none"/>
      <path d="M290 196 L290 240 M290 196 L300 240" stroke="${c.deep}" stroke-width="1.6" fill="none"/>
      ${soft('M232 130 C240 160 236 200 244 240 M262 128 C270 168 266 206 272 240 M318 128 C324 170 330 206 336 240', `#000`, .2, 5)}
      ${soft('M236 132 C244 162 240 200 248 240 M322 130 C328 170 334 206 340 240', `${c.light}`, .18, 2.4)}
      ${soft('M150 74 C170 110 178 150 176 240', `#000`, .14, 7)}
      <path d="${sleeve}" fill="${c.dark}" opacity=".35"/>
      <path d="M120 64 C124 92 122 150 114 240" stroke="${c.deep}" stroke-width="2" fill="none"/>
      <path d="M118 66 C122 94 120 150 112 240" stroke="${c.light}" stroke-opacity=".25" stroke-width="1" fill="none"/>
      ${soft('M40 150 C56 140 84 138 112 146 M30 186 C52 176 84 176 114 184', `#000`, .22, 4)}
      ${soft('M44 112 C40 140 30 180 24 230', `${c.light}`, .45, 3)}
      <rect width="${W}" height="${H}" fill="url(#${id}-twill)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-fleck)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-sheen)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-shade)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-rim)"/>
    </g>
    <path d="${body}" fill="none" stroke="#ffcf8f" stroke-opacity=".35" stroke-width="1.2" clip-path="url(#${id}-lit)"/>`;
}

/** The slash pocket: the slit and its welt, a bulge where the wallet sits, and the wallet in it. */
function pocketSvg(id, c) {
  const [[x0, y0], [x1, y1]] = SLIT;
  // the region past the slit (where the wallet shows): the half plane on u's side of the slit line
  const far = 400;
  const clip = `M${f1(x0 - SX * far)} ${f1(y0 - SY * far)} L${f1(x1 + SX * far)} ${f1(y1 + SY * far)} L${f1(x1 + SX * far + UX * far)} ${f1(y1 + SY * far + UY * far)} L${f1(x0 - SX * far + UX * far)} ${f1(y0 - SY * far + UY * far)} Z`;
  return `<defs><clipPath id="${id}-out"><path d="${clip}"/></clipPath></defs>
    <g data-bulge transform="translate(${MX} ${MY}) rotate(${f1(ANG)})">
      <ellipse cx="-34" cy="2" rx="44" ry="29" fill="url(#${id}-blob)" opacity=".55"/>
      ${soft('M-70 -20 Q-34 -32 -4 -22', `${c.light}`, .2, 2.2)}
    </g>
    <path d="M${x0 - 3} ${y0 - 2} L${x1 - 3} ${y1 + 1}" stroke="${c.light}" stroke-opacity=".26" stroke-width="4.6" stroke-linecap="round"/>
    <path d="M${x0 - 3} ${y0 - 2} L${x1 - 3} ${y1 + 1}" stroke="${c.base}" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M${x0 - 5.5} ${y0} L${x1 - 5.5} ${y1}" stroke="${c.seam}" stroke-opacity=".8" stroke-width=".7" stroke-dasharray="1.6 1.3"/>
    <path d="M${x0} ${y0} L${x1} ${y1}" stroke="${c.deep}" stroke-width="2.6" stroke-linecap="round"/>
    <g data-mouth transform="translate(${MX} ${MY}) rotate(${f1(ANG)})"><ellipse cx="0" cy="0" rx="2.2" ry="24" fill="#090504" opacity="0"/></g>
    <g clip-path="url(#${id}-out)">
      <g data-pull transform="translate(${f1(anchor(0).x)} ${f1(anchor(0).y)}) rotate(${f1(ANG)})">
        <ellipse cx="-8" cy="${WH / 2 + 7}" rx="${WL / 2 + 4}" ry="7" fill="url(#${id}-blob)" opacity=".8"/>
        ${walletSvg(id)}
      </g>
    </g>
    <path d="M${x0 + 2} ${y0 + 1} L${x1 + 2} ${y1 - 1}" stroke="${c.light}" stroke-opacity=".34" stroke-width="1.3" stroke-linecap="round"/>
    <g data-fingers transform="translate(${f1(anchor(0).x)} ${f1(anchor(0).y)}) rotate(${f1(ANG)})">${handSvg(id)}</g>`;
}

function liftSvg(id, params) {
  const c = COATS[params.coat] || COATS.camel;
  const rng = artRng(params.s || 1);
  const g = GAUGE;
  let ticks = '';
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * (k / 8);
    const r0 = k % 4 ? g.r + 3 : g.r + 1.5;
    ticks += `<line x1="${f1(g.x - r0 * Math.cos(a))}" y1="${f1(g.y - r0 * Math.sin(a))}" x2="${f1(g.x - (g.r + 6) * Math.cos(a))}" y2="${f1(g.y - (g.r + 6) * Math.sin(a))}" stroke="#ece3d3" stroke-opacity="${k % 4 ? 0.25 : 0.55}" stroke-width="${k % 4 ? 0.7 : 1}"/>`;
  }
  const half = Math.PI * params.perfect;
  return `<svg class="lift" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0a10"/><stop offset=".6" stop-color="#140c0d"/><stop offset="1" stop-color="#0a0606"/></linearGradient>
      <radialGradient id="${id}-sodium" cx="12%" cy="-6%" r="85%"><stop offset="0" stop-color="#ffb15a" stop-opacity=".5"/><stop offset=".35" stop-color="#d9772f" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-sheen" cx="16%" cy="8%" r="78%"><stop offset="0" stop-color="#ffd7a0" stop-opacity=".46"/><stop offset=".45" stop-color="#ffb15a" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
      <linearGradient id="${id}-rim" x1="0" y1="0" x2="1" y2="0"><stop offset=".78" stop-color="#ff3b4a" stop-opacity="0"/><stop offset="1" stop-color="#ff3b4a" stop-opacity=".2"/></linearGradient>
      <linearGradient id="${id}-hair" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a2a22"/><stop offset=".5" stop-color="#1a1210"/><stop offset="1" stop-color="#0c0807"/></linearGradient>
      <radialGradient id="${id}-skin" cx="35%" cy="40%" r="70%"><stop offset="0" stop-color="#e0aa82"/><stop offset=".6" stop-color="#b47a56"/><stop offset="1" stop-color="#6d4430"/></radialGradient>
      <linearGradient id="${id}-hand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9a37b"/><stop offset=".55" stop-color="#b07652"/><stop offset="1" stop-color="#6e4630"/></linearGradient>
      <linearGradient id="${id}-finger" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0c09a"/><stop offset=".5" stop-color="#c88e68"/><stop offset="1" stop-color="#8a5a3e"/></linearGradient>
      <linearGradient id="${id}-leather" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b2a1c"/><stop offset=".45" stop-color="#4a1a10"/><stop offset="1" stop-color="#260b06"/></linearGradient>
      <radialGradient id="${id}-vig" cx="50%" cy="46%" r="72%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/></radialGradient>
      <linearGradient id="${id}-arc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ece3d3"/><stop offset=".5" stop-color="#ff7a84"/><stop offset="1" stop-color="#ff3b4a"/></linearGradient>
      <clipPath id="${id}-skull"><ellipse cx="0" cy="0" rx="22" ry="26"/></clipPath>
      <clipPath id="${id}-lit"><rect width="150" height="${H}"/></clipPath>
      <filter id="${id}-far" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>
      <filter id="${id}-mid" x="-10%" y="-20%" width="120%" height="140%"><feGaussianBlur stdDeviation="1.5"/></filter>
      <radialGradient id="${id}-blob"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".6" stop-color="#000" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
    </defs>
    ${backdrop(id, rng)}
    <g class="lift__man"><g data-coat>
      ${coatSvg(id, c, rng)}
      ${pocketSvg(id, c)}
      ${headSvg(id, c)}
    </g></g>
    <rect class="lift__vig" width="${W}" height="${H}" fill="url(#${id}-vig)"/>
    <g class="lift__gauge">
      <circle cx="${g.x}" cy="${g.y}" r="${g.r + 9}" fill="#070606" opacity=".55"/>
      ${ticks}
      <path d="${arc(g.x, g.y, g.r, 0, 1)}" stroke="#ece3d3" stroke-opacity=".16" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <path data-arc d="${arc(g.x, g.y, g.r, 0, 0.001)}" stroke="url(#${id}-arc)" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <line x1="${f1(g.x - (g.r - 4) * Math.cos(half))}" y1="${f1(g.y - (g.r - 4) * Math.sin(half))}" x2="${f1(g.x - (g.r + 7) * Math.cos(half))}" y2="${f1(g.y - (g.r + 7) * Math.sin(half))}" stroke="#c9a45c" stroke-width="1.6"/>
      <circle data-bead cx="${g.x - g.r}" cy="${g.y}" r="2.6" fill="#fff6f2" filter="url(#${id}-glow)"/>
      <text class="lift__gname" x="${g.x}" y="${g.y + 9}" text-anchor="middle">${esc(LIFT_UI.gauge)}</text>
      <text class="lift__state" x="${g.x + g.r + 12}" y="${g.y - 6}" data-state>${esc(LIFT_UI.calm)}</text>
    </g>
    <text class="lift__label" x="${W - 12}" y="${H - 12}" text-anchor="end" data-label>${esc(params.label || LIFT_UI.label)}</text>
    <rect class="lift__flash" width="${W}" height="${H}" fill="#ff3b4a"/>
    <g data-fx></g>
  </svg>`;
}

/** The pace dial's needle angle (degrees, 0 = straight up) for a pace (1 = his comfortable one). */
const paceAngle = (pace) => -60 + (clamp(pace, 0, 2) / 2) * 120;

function padHtml(id, params, hint) {
  const r = 46;
  const cx = 60;
  const cy = 54;
  const at = (deg, rr) => [cx + rr * Math.sin((deg * Math.PI) / 180), cy - rr * Math.cos((deg * Math.PI) / 180)];
  const band = (p0, p1) => {
    const [x0, y0] = at(paceAngle(p0), r);
    const [x1, y1] = at(paceAngle(p1), r);
    return `M${f1(x0)} ${f1(y0)} A${r} ${r} 0 0 1 ${f1(x1)} ${f1(y1)}`;
  };
  let ticks = '';
  for (let k = 0; k <= 8; k++) {
    const [x0, y0] = at(paceAngle(k / 4), r - (k % 2 ? 4 : 7));
    const [x1, y1] = at(paceAngle(k / 4), r + 1);
    ticks += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="#ece3d3" stroke-opacity="${k % 2 ? 0.3 : 0.6}" stroke-width="${k % 2 ? 0.8 : 1.2}"/>`;
  }
  return `<div class="lift-pad">
    <span class="stage__hint lift-pad__hint">${esc(hint)}</span>
    <span class="stage__hint lift-pad__short">${esc(LIFT_UI.short)}</span>
    <div class="lift-pace" aria-hidden="true">
      <svg viewBox="0 0 120 72">
        <defs><radialGradient id="${id}-face" cx="50%" cy="90%" r="90%"><stop offset="0" stop-color="#1d1514"/><stop offset="1" stop-color="#080606"/></radialGradient></defs>
        <path d="M8 60 A52 52 0 0 1 112 60 Z" fill="url(#${id}-face)" stroke="#9c7b48" stroke-width="1.6"/>
        <path d="${band(0, 1)}" stroke="#c9a45c" stroke-opacity=".75" stroke-width="5" fill="none"/>
        <path d="${band(1.15, 2)}" stroke="#ff3b4a" stroke-opacity=".8" stroke-width="5" fill="none"/>
        ${ticks}
        <text class="lift-pace__w" x="${f1(at(paceAngle(0.45), r - 15)[0])}" y="${f1(at(paceAngle(0.45), r - 15)[1] + 3)}" text-anchor="middle">${esc(LIFT_UI.slow)}</text>
        <text class="lift-pace__w lift-pace__w--r" x="${f1(at(paceAngle(1.6), r - 15)[0])}" y="${f1(at(paceAngle(1.6), r - 15)[1] + 3)}" text-anchor="middle">${esc(LIFT_UI.rush)}</text>
        <text class="lift-pace__n" x="${cx}" y="70" text-anchor="middle">${esc(LIFT_UI.pace)}</text>
        <g data-needle transform="translate(${cx} ${cy}) rotate(${paceAngle(0)})"><path d="M-1.6 2 L0 -${r - 3} L1.6 2 Z" fill="#fff6f2"/></g>
        <circle cx="${cx}" cy="${cy}" r="3.2" fill="#c9a45c" stroke="#5a4320" stroke-width=".6"/>
      </svg>
    </div>
    <div class="lift-strip" aria-hidden="true">
      <span class="lift-strip__fill" data-fill></span>
      <span class="lift-strip__chev"><i></i><i></i><i></i></span>
      <span class="lift-strip__end">${esc(LIFT_UI.out)}</span>
      <span class="lift-strip__grip" data-grip><b></b><b></b><span class="ghost-finger"></span></span>
    </div>
    <span class="lift-pad__keys">${esc(LIFT_UI.keys)}</span>
  </div>`;
}

export default function mount(el, params, api) {
  const id = `lift${++uid}`;
  const track = params.track ?? LIFT.track;
  const ease = params.ease || 0.4;
  const limit = params.limitMs ?? api.limit;
  const floor = params.floorMs ?? LIFT.floorMs;
  const reduced = !!api.reduced;
  const stirs = Array.isArray(params.stirs) ? params.stirs : [];

  el.innerHTML = liftSvg(id, params);
  api.thumb.innerHTML = padHtml(`${id}p`, params, api.hint || LIFT_UI.hint);
  const svg = el.querySelector('svg');
  const $ = (sel) => svg.querySelector(sel);
  const coatEl = $('[data-coat]');
  const pullEl = $('[data-pull]');
  const fingersEl = $('[data-fingers]');
  const bulgeEl = $('[data-bulge]');
  const mouthEl = $('[data-mouth] ellipse');
  const headEl = $('[data-head]');
  const faceEl = $('[data-face]');
  const noseEl = $('[data-nose]');
  const eyeEl = $('[data-eye]');
  const irisEl = $('[data-iris]');
  const glintEl = $('[data-glint]');
  const browEl = $('[data-brow]');
  const earEl = $('[data-ear]');
  const arcEl = $('[data-arc]');
  const beadEl = $('[data-bead]');
  const stateEl = $('[data-state]');
  const fx = $('[data-fx]');
  const pad = api.thumb.querySelector('.lift-pad');
  const needleEl = api.thumb.querySelector('[data-needle]');
  const stripEl = api.thumb.querySelector('.lift-strip');
  const fillEl = api.thumb.querySelector('[data-fill]');
  const gripEl = api.thumb.querySelector('[data-grip]');
  const ghost = api.thumb.querySelector('.ghost-finger');
  const surface = api.area.closest('.stage__play') || api.area.parentElement;

  const meter = liftMeter(params);
  const path = []; // [[t, p], …]: the inputs, exactly the vertices the meter was fed
  let p = 0; // the wallet's progress now (0 … track)
  let last = { t: 0, p: 0 }; // the last vertex (GO at rest, implicitly)
  let moveAt = 0; // when p last changed
  let heard = 0; // when that change came in (real time, ms from GO)
  let over = false;
  let outcome = '';
  let drag = null; // { id, x, y, at }
  let keyHeld = false;
  let keyVel = 0;
  let lastFrame = null;
  let shown = 0; // the attention on screen (eased)
  let paceShown = 0;
  let paceNow = 0;
  let buzzed = false;
  let ticked = 0; // progress at the last cloth tick
  let mode = '';
  let overAt = 0; // when the lift ended (ms from GO), and how far the wallet was then
  let overK = 0;
  const recent = []; // [t, p] of the last moves, for the pace needle
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  // ── the record: vertices for the server, fed to the meter as they are made ──
  function vertex(t, q) {
    const tt = Math.round(t);
    if (over || tt - last.t < GAP || path.length >= LIFT.maxSamples - 1) return false;
    const v = [tt, Math.round(q * 100) / 100];
    path.push(v);
    last = { t: v[0], p: v[1] };
    meter.to(v[0], v[1]);
    judge(v[0]);
    return true;
  }
  /** The wallet is about to move at `t` after a rest: the record gets the stop (if it is not in yet) and the rest's
   *  end just before this move, so the stretch between reads as still and the move starts from rest. */
  function pinRest(t) {
    if (t - moveAt < SETTLE_MS) return; // it was moving
    if (last.p !== p) {
      const at = Math.max(moveAt, last.t + GAP);
      if (at <= t - 2 * GAP) vertex(at, p);
    }
    const end = Math.round(t) - GAP;
    if (last.p === p && end >= last.t + GAP) vertex(end, p);
  }
  function moveTo(t, q) {
    const nq = Math.round(clamp(q, 0, track) * 100) / 100; // the record's own precision, so a rest reads as a rest
    if (nq === p) return;
    pinRest(t);
    recent.push([t, nq]);
    while (recent.length > 2 && t - recent[0][0] > 160) recent.shift();
    p = nq;
    moveAt = t;
    heard = api.now();
    if (t - last.t >= SAMPLE_MS || p >= track) vertex(Math.max(t, last.t + GAP), p);
    if (Math.abs(p - ticked) >= TICK_UNITS) {
      ticked = p;
      api.sfx('tap', { gain: 0.2 });
    }
  }
  /** A stop that is not in the record yet goes in once nothing has moved it for a moment of real time (a busy phone
   *  hands moves over late, with their own older times: those still count as moving). */
  function settle(t) {
    const at = Math.max(moveAt, last.t + GAP);
    if (last.p !== p && api.now() - heard >= SETTLE_MS && at <= t) vertex(at, p);
  }

  // ── what the meter says ──
  function judge(t) {
    const st = meter.state;
    if (st.turnedAt !== null) fumble(t);
    else if (st.clearAt !== null) clear(t);
  }
  function finishSoon() {
    // never sooner than the floor the server holds the finish to
    const wait = Math.max(0, floor + 160 - api.now());
    later(() => api.done(), Math.max(reduced ? 380 : 620, wait));
  }
  function clear(t) {
    if (over) return;
    over = true;
    overAt = t;
    overK = 1;
    drag = null;
    keyHeld = false;
    const perfect = meter.state.peak < params.perfect;
    outcome = perfect ? 'perfect' : 'good';
    svg.classList.add('is-clear');
    pad.classList.add('is-clear');
    flash('is-hit');
    sparks(MX + UX * 18, MY + UY * 18);
    callout(perfect ? LIFT_UI.perfect : LIFT_UI.good, perfect ? 'perfect' : 'good');
    api.pip(0, perfect ? 'perfect' : 'good');
    api.sfx('cash');
    api.vibrate(12);
    api.say(perfect ? LIFT_UI.perfect : LIFT_UI.good);
    finishSoon();
  }
  function fumble(t) {
    if (over) return;
    over = true;
    overAt = t;
    overK = p / track;
    drag = null;
    keyHeld = false;
    outcome = 'fumbled';
    svg.classList.add('is-turned');
    pad.classList.add('is-turned');
    flash('is-miss');
    callout(LIFT_UI.fumbled, 'miss');
    api.pip(0, 'miss');
    api.sfx('deny');
    api.shake();
    api.say(LIFT_UI.fumbled);
    finishSoon();
  }

  // ── juice ──
  function sparks(x, y) {
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = ANG - 60 + k * 24 + (Math.random() * 10 - 5);
      html += `<g transform="translate(${f1(x)} ${f1(y + (k - 2.5) * 6)}) rotate(${f1(a)})"><line class="spark" x1="0" y1="0" x2="${f1(5 + Math.random() * 4)}" y2="0" style="--d:${(24 + Math.random() * 22).toFixed(0)}px;animation-delay:${k * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(word, tone, y = 132) {
    fx.querySelectorAll('.lift__call').forEach((o) => o.remove());
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `lift__call is-${tone}`);
    t.setAttribute('x', '252');
    t.setAttribute('y', String(y));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 1000);
  }
  function flash(cls) {
    svg.classList.remove('is-hit', 'is-miss');
    void svg.getBoundingClientRect();
    svg.classList.add(cls);
  }

  // ── drawing ──
  /** How the stir moves the coat at `t`: 0 … 1 (the tell ramps it in, it eases out at the end). */
  function stirEnvelope(t) {
    const s = stirTellAt(params, t);
    if (!s) return 0;
    const into = smooth((t - (s.a - params.tellMs)) / Math.max(1, params.tellMs));
    const out = smooth((s.b - t) / 140);
    return Math.min(into, out);
  }
  function setMode(m, text) {
    if (m === mode) return;
    mode = m;
    svg.dataset.mode = m;
    pad.dataset.mode = m;
    stateEl.textContent = text;
  }
  function draw(t, k, attention, stirK, away = 0) {
    // the coat: a slow breath, and the sway of a stir about his feet
    const breath = reduced ? 0 : Math.sin(t / 900) * 0.35;
    const sway = reduced ? 0 : stirK * 1.5 * Math.sin((t - (stirTellAt(params, t)?.a ?? 0)) / 95);
    const lean = reduced ? 0 : stirK * 1.1;
    coatEl.setAttribute('transform', `rotate(${f1(sway + lean)} 190 470) translate(0 ${f1(breath)})`);
    // the wallet and the fingers along the draw
    const a = anchor(k);
    const tight = drag || keyHeld ? 0.985 : 1;
    pullEl.setAttribute('transform', `translate(${f1(a.x)} ${f1(a.y)}) rotate(${f1(ANG)})`);
    fingersEl.setAttribute('transform', `translate(${f1(a.x + (UX + SX) * away * 70)} ${f1(a.y + (UY + SY) * away * 70)}) rotate(${f1(ANG + (tight < 1 ? -1.2 : 0))}) scale(${tight})`);
    bulgeEl.setAttribute('transform', `translate(${MX} ${MY}) rotate(${f1(ANG)}) scale(${f1(Math.max(0.05, 1 - k * 1.05))} 1)`);
    mouthEl.setAttribute('opacity', f1(Math.min(1, k * 6) * (k < 1 ? 0.9 : 0)));
    // his head: turned away at 0, the cheek, the nose and then the eye come round towards 1; a stir rolls the shoulder
    const tau = clamp(attention, 0, 1);
    const roll = stirK * (reduced ? 0.12 : 0.18);
    const turn = clamp(tau + roll, 0, 1);
    headEl.setAttribute('transform', `translate(${f1(HEAD.x - turn * 3 + (reduced ? 0 : stirK * 2.5))} ${f1(HEAD.y + (reduced ? 0 : stirK * 1.2))}) rotate(${f1(-turn * 6)})`);
    faceEl.setAttribute('transform', `translate(${f1(-44 + 30 * turn)} 0)`);
    earEl.setAttribute('transform', `translate(${f1(-20 + 15 * turn)} 0)`);
    const nk = smooth((turn - 0.3) / 0.35);
    noseEl.setAttribute('transform', `translate(${f1(-22 + 8 * turn - 2 * nk)} 0) scale(${f1(Math.max(0.01, nk))} 1)`);
    const ek = smooth((turn - 0.5) / 0.3);
    eyeEl.setAttribute('transform', `translate(${f1(-15 + 8 * turn)} ${f1(-1)})`);
    eyeEl.setAttribute('opacity', f1(ek));
    irisEl.setAttribute('cx', f1(-2.4 + 4.2 * smooth((turn - 0.7) / 0.3)));
    glintEl.setAttribute('cx', f1(-1.7 + 4.2 * smooth((turn - 0.7) / 0.3)));
    browEl.setAttribute('transform', `translate(0 ${f1(turn > 0.8 ? (turn - 0.8) * 8 : 0)})`);
    // the gauge
    const g = GAUGE;
    const f = clamp(attention, 0, 1);
    arcEl.setAttribute('d', arc(g.x, g.y, g.r, 0, Math.max(0.001, f)));
    beadEl.setAttribute('cx', f1(g.x - g.r * Math.cos(Math.PI * f)));
    beadEl.setAttribute('cy', f1(g.y - g.r * Math.sin(Math.PI * f)));
    svg.style.setProperty('--heat', f.toFixed(3));
    // the pad: the strip and the pace needle
    fillEl.style.transform = `scaleX(${k.toFixed(4)})`;
    gripEl.style.setProperty('--k', k.toFixed(4));
    needleEl.setAttribute('transform', `translate(60 54) rotate(${f1(paceAngle(paceShown))})`);
  }

  // ── input: a finger anywhere on the stage draws it (relative: lift and take it again); → or Space draws on a desk ──
  const timeOf = (e) => api.now() - eventAge(e);
  const onDown = (e) => {
    if (over || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = timeOf(e);
    // a finger's pixels to the track: the strip's own travel, so the grip stays under a finger dragging along it
    const sw = stripEl.getBoundingClientRect().width - 56;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, per: track / (sw > 0 ? clamp(sw, 200, 320) : LIFT.travelPx) };
    pad.classList.add('is-grip');
    svg.classList.add('is-grip');
    api.sfx('press', { gain: 0.45 });
    if (t >= 0) moveAt = Math.max(moveAt, t);
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id || over) return;
    // every move the browser folded into this one, each at its own time: a busy frame does not make a jerk
    const all = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const c of all.length ? all : [e]) {
      if (over) break;
      const t = timeOf(c);
      const dx = c.clientX - drag.x;
      const dy = c.clientY - drag.y;
      drag.x = c.clientX;
      drag.y = c.clientY;
      if (t < 0) continue; // before GO the wallet stays put
      moveTo(Math.min(t, limit), p + (dx * UX + dy * UY) * drag.per);
    }
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    pad.classList.remove('is-grip');
    svg.classList.remove('is-grip');
  };
  const keyOk = (e) => (e.key === ' ' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey
    && !(e.target?.closest?.('button, a, input, textarea, select') && !e.target.closest('.stage__thumb'));
  const onKeyDown = (e) => {
    if (!keyOk(e)) return;
    e.preventDefault();
    if (over || e.repeat) return;
    keyHeld = true;
    pad.classList.add('is-grip');
    svg.classList.add('is-grip');
    api.sfx('press', { gain: 0.45 });
  };
  const onKeyUp = (e) => {
    if (e.key !== ' ' && e.key !== 'ArrowRight') return;
    keyHeld = false;
    if (!drag) {
      pad.classList.remove('is-grip');
      svg.classList.remove('is-grip');
    }
  };
  const letGo = () => { keyHeld = false; };
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onUp);
  surface.addEventListener('pointercancel', onUp);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', letGo);

  // ── the practice demo: a ghost finger draws, eases off through a stir, and draws again, before GO ──
  // (it fits in the Watch before the 3-2-1: scaled to the lead the round has)
  const demoK = Math.min(1, (api.lead - 1300) / 2700);
  const demo = api.practice && api.lead >= 2600
    ? Object.fromEntries(Object.entries({ a: 300, b: 1250, s0: 1250, s1: 1900, c: 2500 }).map(([k, v]) => [k, v * demoK]))
    : null;
  let demoSaid = 0;
  function demoFrame(tau) {
    const D = demo;
    let k = 0;
    if (tau >= D.a) k = 0.32 * smooth((tau - D.a) / (D.b - D.a));
    if (tau >= D.c - 600 * demoK) k = 0.32 + 0.22 * smooth((tau - (D.c - 600 * demoK)) / (600 * demoK));
    if (tau >= D.c + 200) k = 0.54 * (1 - smooth((tau - D.c - 200) / 320)); // and it slides back for the real one
    const stirK = tau >= D.s0 - 250 && tau < D.s1 ? Math.min(smooth((tau - D.s0 + 250) / 250), smooth((D.s1 - tau) / 140)) : 0;
    const holding = tau >= D.a - 120 && tau < D.c + 200;
    ghost.classList.toggle('is-hold', holding);
    pad.classList.toggle('is-demo', holding);
    if (demoSaid === 0 && tau >= D.s0) { demoSaid = 1; callout(LIFT_UI.demo, 'good', 120); }
    if (demoSaid === 1 && tau >= D.c) { demoSaid = 2; callout(LIFT_UI.like, 'perfect', 120); }
    setMode(stirK > 0.2 ? 'stir' : 'calm', stirK > 0.2 ? LIFT_UI.stir : LIFT_UI.calm);
    draw(tau, k, stirK * 0.1, stirK);
  }

  function frame(t) {
    if (t < 0) {
      if (demo) {
        const tau = t + api.lead;
        if (t > -90) { ghost.classList.remove('is-hold'); pad.classList.remove('is-demo'); setMode('calm', LIFT_UI.calm); draw(0, 0, 0, 0); return; }
        demoFrame(tau);
        return;
      }
      draw(t, 0, 0, 0);
      return;
    }
    const dt = lastFrame == null ? 0 : Math.max(0, Math.min(50, t - lastFrame));
    lastFrame = t;
    if (!over) {
      if (keyHeld && t < limit) {
        // a key draws at an easy pace, eased in over 120 ms (a jolt of nothing)
        keyVel = Math.min(ease * 0.9, keyVel + (ease * 0.9 * dt) / 120);
        moveTo(t, p + keyVel * dt);
      } else keyVel = 0;
      settle(t);
    }
    // the pace needle: how fast it is moving now (the last 160 ms), against his comfortable pace
    while (recent.length > 1 && t - recent[recent.length - 1][0] > 90) recent.shift();
    if (recent.length >= 2 && t - recent[recent.length - 1][0] < 90) {
      const [t0, p0] = recent[0];
      const [t1, p1] = recent[recent.length - 1];
      paceNow = t1 > t0 ? Math.abs(p1 - p0) / (t1 - t0) / ease : paceNow;
    } else paceNow = 0;
    paceShown += (paceNow - paceShown) * (reduced ? 0.5 : 0.25);
    // attention: the committed meter, and between vertices a peek at the stretch since the last one
    let attention = meter.state.a;
    if (!over && t - last.t >= GAP) attention = meterPeek(t);
    if (over && outcome === 'fumbled') attention = 1;
    shown += (attention - shown) * (over ? 0.35 : 0.3);
    const stirK = over ? 0 : stirEnvelope(t);
    const inStir = !!stirAt(params, t);
    if (!over) {
      if (inStir || stirK > 0.35) setMode('stir', LIFT_UI.stir);
      else if (shown >= 0.75) setMode('hot', LIFT_UI.hot);
      else if (shown >= params.perfect) setMode('warm', LIFT_UI.warm);
      else setMode('calm', LIFT_UI.calm);
      if (!buzzed && shown >= 0.75) { buzzed = true; api.sfx('buzz', { gain: 0.5 }); api.say(LIFT_UI.hot); }
      if (buzzed && shown < 0.55) buzzed = false;
    }
    let k = p / track;
    let away = 0;
    if (over && (outcome === 'perfect' || outcome === 'good')) k = 1 + 1.1 * smooth((t - overAt) / (reduced ? 1 : 420)); // into your coat
    if (over && outcome === 'fumbled') {
      // the wallet drops back into the pocket and the hand snatches away
      k = overK * (1 - smooth((t - overAt) / (reduced ? 1 : 220)));
      away = smooth((t - overAt) / (reduced ? 1 : 260));
    }
    draw(t, k, shown, stirK, away);
  }

  /** The attention the meter would show if the wallet stopped here now (never changes the record). */
  function meterPeek(t) {
    const st = meter.state;
    const save = { ...st };
    meter.to(t, p);
    const a = st.turnedAt !== null ? 1 : st.a;
    Object.assign(st, save);
    return a;
  }

  draw(0, 0, 0, 0);
  setMode('calm', LIFT_UI.calm);
  return {
    slots: 1,
    holdAcrossGo: true, // a finger resting on the stage at GO grips the wallet (no "Too early" for it)
    inputs(t) {
      // The round ended mid-draw: the last stretch goes in, when the gap allows.
      if (!over && last.p !== p) vertex(Math.max(t, last.t + GAP), p);
      return { path: path.map((v) => v.slice()) };
    },
    frame,
    end(t) {
      if (!over) {
        overAt = t;
        overK = p / track;
        // time: he walks off, the wallet still in his pocket
        outcome = p > 0 ? 'walked' : 'still';
        svg.classList.add('is-walked');
        callout(LIFT_UI.walked, 'miss');
        api.pip(0, 'miss');
        api.sfx('deny', { gain: 0.6 });
      }
      over = true;
      drag = null;
      keyHeld = false;
    },
    destroy() {
      over = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerup', onUp);
      surface.removeEventListener('pointercancel', onUp);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', letGo);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
