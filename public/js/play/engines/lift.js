// LIFT on the stage (docs/plays/README.md, LIFT): a low close-up behind a man in a camel coat on an evening street, a
// blurred crowd under a sodium lamp. The corner of a fat wallet shows at his slash pocket, and two fingers already have
// it. Put a finger anywhere on the stage (the draw strip in the thumb zone is the natural place) and draw it out, right
// and a little up: 200-320 px of finger take it clear. At his pace, never faster: the brass band of the pace dial is
// the window (under it his tram comes first; over it his attention rises, shown in the picture as his head comes round
// over his shoulder, the cheek, the nose and the wet glint of an eye under the brim, and on the arc gauge with a
// max-hold tick for the peak). When he stirs (told 700 ms ahead: his head goes to the street, he shifts his feet, the
// dial's band drops to a crawl) you ease off to a crawl and move with him; a dead stop tugs. For the last 1.5 s his tram
// pulls in on the right. On a desk Space or → is a throttle: held, the pace climbs; let go, it falls away.
//
// The art is in layers so a frame repaints only what moves: the street, the tram and the crowd are drawn once (the
// tram slides as a composited layer); the man's coat is drawn once inside a wrapper that sways as a CSS transform; the
// wallet, the pocket's mouth and lip, the fingers and his head are a small live layer over it; the gauge and the words
// are a HUD over everything. The record is the shared liftRecorder (each vertex fed to the shared liftMeter), so the
// turn and the clear on screen are the server's.
//
// params (shared/play/lift.js gen): { coat, label, track, ease, heat, cool, coolMove, stirFree, stirLow, stirCool,
// stirHeat, stirStill, jerkFree, jerk, slowDown, stirJerk, tellMs, leaveMs, perfect, limitMs, floorMs, practice,
// reduced, s, stirs: [{ a, b }] }.
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), end(t), destroy() }; api is the stage's.
import { LIFT, LIFT_UI, liftRecorder, liftThrottle, stirTellAt, stirAt } from '/shared/play/lift.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const DY = 12; // the man stands this much lower than his drawing's origin, so the whole hat is in the frame
const SAMPLE_MS = 40; // a vertex every 40 ms while the wallet moves (the server wants 30 at least)
const SETTLE_MS = 100; // a finger still this long has stopped (a phone can drop a move or two; that is not a stop)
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
const HS = SL / 2; // half the slit
const WL = 86; // the wallet's length along u
const WH = 46; // and its height along the slit
const SHOW0 = 16; // how much of it shows at the start
const TRAVEL = WL - SHOW0 + 10; // art units from the start to clear of the pocket
const BACK_OUT = (WL - SHOW0) / TRAVEL; // the draw at which the wallet's back end leaves the slit
const HEAD = { x: 206, y: 21 };
const GAUGE = { x: 34, y: 34, r: 19 };
const PIVOT = { x: 190, y: 470 + DY }; // he sways about his feet
const TRAM_STOP = 250; // where the front of his tram stops (clear of his hat)
const CLOCK_MS = 200; // the longest frame the throttle counts in full
// The pace dial: 0 … 2× his pace over 120°; its bands, normally and while he stirs (× his pace).
const DIAL = { slow: 0.6, easy: [0.65, 1], crawl: [0.1, 0.3] };
let uid = 0;

const COATS = {
  camel: { base: '#b07f4b', light: '#dcae72', dark: '#5e3c20', deep: '#3a2412', seam: '#4a2f18', belt: '#9a6c3c', button: '#3b2416', lip: '#a07040' },
  navy: { base: '#2a3550', light: '#4a5d86', dark: '#141a2c', deep: '#0b0f1b', seam: '#0d1222', belt: '#232d45', button: '#0e0f14', lip: '#25304a' },
  tweed: { base: '#6e6658', light: '#a09582', dark: '#3a342c', deep: '#221e19', seam: '#2c2721', belt: '#5d564a', button: '#2a2018', lip: '#655d50' }
};

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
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
/** Sets an attribute (or a style property, `name` starting with '--' or 'style.') only when it changes. */
function put(el, name, value) {
  const memo = el.__put || (el.__put = {});
  if (memo[name] === value) return;
  memo[name] = value;
  if (name.startsWith('style.')) el.style[name.slice(6)] = value;
  else el.setAttribute(name, value);
}

// ───────────────────────────── the art: the street (drawn once) ─────────────────────────────
function backSvg(id, rng) {
  let bokeh = '';
  const tones = ['#ffc36b', '#ffd9a0', '#ff4a3a', '#fff0d8', '#ffb15a'];
  for (let k = 0; k < 18; k++) {
    const x = k < 9 ? rng() * 96 : 244 + rng() * 114;
    const y = 4 + rng() * 84;
    bokeh += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(2.5 + rng() * 6.5)}" fill="${tones[k % tones.length]}" opacity="${f1(0.16 + rng() * 0.4)}"/>`;
  }
  return `<svg class="lift-back" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0a10"/><stop offset=".6" stop-color="#140c0d"/><stop offset="1" stop-color="#0a0606"/></linearGradient>
      <radialGradient id="${id}-sodium" cx="12%" cy="-6%" r="85%"><stop offset="0" stop-color="#ffb15a" stop-opacity=".5"/><stop offset=".35" stop-color="#d9772f" stop-opacity=".16"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <filter id="${id}-far" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-sky)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-sodium)"/>
    <g filter="url(#${id}-far)">
      <path d="M0 18 Q90 10 180 16 T358 12" stroke="#ff3b4a" stroke-opacity=".5" stroke-width="2.2" fill="none"/>
      <rect x="-4" y="64" width="366" height="6" fill="#ffb15a" opacity=".06"/>
      ${bokeh}
    </g>
  </svg>`;
}

/** His streetcar: a dark blood-red body, lit windows with a few riders, the headlight; it stops with its front at
 *  TRAM_STOP (the layer slides it in from the right). */
function tramSvg(id) {
  let wins = '';
  for (let k = 0; k < 6; k++) {
    const x = 18 + k * 31;
    wins += `<rect x="${x}" y="9" width="23" height="14" rx="2" fill="url(#${id}-twin)"/>`;
    if (k % 2 === 0) wins += `<path d="M${x + 6} 23 v-5 q0 -4 4 -4 q4 0 4 4 v5 z" fill="#2a1414" opacity=".7"/>`;
    if (k === 3) wins += `<path d="M${x + 14} 23 v-6 q0 -3.6 3.4 -3.6 q3.4 0 3.4 3.6 v6 z" fill="#2a1414" opacity=".6"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-twin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe0a8"/><stop offset="1" stop-color="#e7a24e"/></linearGradient>
      <radialGradient id="${id}-thead"><stop offset="0" stop-color="#fff4d6" stop-opacity=".9"/><stop offset="1" stop-color="#ffcf87" stop-opacity="0"/></radialGradient>
      <filter id="${id}-tblur" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="1.1"/></filter>
    </defs>
    <g transform="translate(${TRAM_STOP} 18)" filter="url(#${id}-tblur)">
      <path d="M150 0 L176 -26 M156 0 L182 -26" stroke="#2a2022" stroke-width="1.3"/>
      <rect x="0" y="0" width="220" height="40" rx="8" fill="#2a1113"/>
      <rect x="0" y="0" width="220" height="6" rx="3" fill="#3a1a1c"/>
      <rect x="0" y="31" width="220" height="6" fill="#120808"/>
      <path d="M0 27 H220" stroke="#c9a45c" stroke-opacity=".45" stroke-width="1"/>
      ${wins}
      <rect x="3" y="8" width="9" height="16" rx="2" fill="#ffcf87" opacity=".55"/>
      <rect x="22" y="1.6" width="40" height="5" rx="1" fill="#ffe0a8" opacity=".75"/>
      <circle cx="5" cy="29" r="9" fill="url(#${id}-thead)"/>
      <circle cx="5" cy="29" r="2.6" fill="#fff6e0"/>
    </g>
  </svg>`;
}

function crowdSvg(id, rng) {
  // the crowd: blurred hats and shoulders, rim-lit from the lamp on the left
  let crowd = '';
  const figs = [[-8, 74, 1.15], [30, 58, 0.9], [62, 44, 0.7], [292, 46, 0.75], [322, 56, 0.95], [356, 72, 1.2], [126, 30, 0.55], [262, 30, 0.5]];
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
  return `<svg class="lift-crowd" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs><filter id="${id}-mid" x="-10%" y="-20%" width="120%" height="140%"><feGaussianBlur stdDeviation="1.5"/></filter></defs>
    <g filter="url(#${id}-mid)">${crowd}</g>
  </svg>`;
}

/** A soft stroke without a blur filter: three strokes, wide and faint to narrow and firmer. */
function soft(d, color, opacity, width) {
  return [[2.4, 0.28], [1.5, 0.4], [0.7, 0.55]].map(([w, o]) => `<path d="${d}" stroke="${color}" stroke-opacity="${(opacity * o).toFixed(3)}" stroke-width="${f1(width * w)}" stroke-linecap="round" fill="none"/>`).join('');
}

// ───────────────────────────── the art: his coat (drawn once) ─────────────────────────────
const BODY = 'M10 240 C16 196 26 150 44 112 C52 94 60 80 76 70 C100 58 130 52 160 48 L184 44 C192 36 196 30 200 26 L214 26 C220 32 226 38 236 44 L262 48 C292 52 318 60 336 76 C352 92 360 120 364 150 L364 240 Z';
function coatSvg(id, c, rng) {
  const sleeve = 'M10 240 C16 196 26 150 44 112 C52 94 60 80 76 70 C92 64 108 62 120 64 C124 92 122 150 114 240 Z';
  let flecks = '';
  for (let k = 0; k < 70; k++) flecks += `<rect x="${f1(rng() * 14)}" y="${f1(rng() * 12)}" width="${f1(0.6 + rng() * 1.6)}" height=".55" fill="${k % 3 ? '#fff' : '#000'}" opacity="${f1(k % 3 ? 0.08 : 0.16)}" transform="rotate(${Math.round(rng() * 60 - 30)} 7 6)"/>`;
  return `<svg class="lift-coat" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <pattern id="${id}-twill" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><rect width="3.2" height="1.3" fill="#000" opacity=".16"/><rect y="1.8" width="3.2" height=".5" fill="#fff" opacity=".07"/></pattern>
      <pattern id="${id}-fleck" width="14" height="12" patternUnits="userSpaceOnUse">${flecks}</pattern>
      <clipPath id="${id}-coat"><path d="${BODY}"/></clipPath>
      <clipPath id="${id}-lit"><rect width="150" height="${H}"/></clipPath>
      <radialGradient id="${id}-sheen" cx="16%" cy="8%" r="78%"><stop offset="0" stop-color="#ffd7a0" stop-opacity=".46"/><stop offset=".45" stop-color="#ffb15a" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-shade" x1="0" y1="0" x2="0" y2="1"><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
      <linearGradient id="${id}-rim" x1="0" y1="0" x2="1" y2="0"><stop offset=".78" stop-color="#ff3b4a" stop-opacity="0"/><stop offset="1" stop-color="#ff3b4a" stop-opacity=".2"/></linearGradient>
    </defs>
    <g transform="translate(0 ${DY})">
      <path d="${BODY}" fill="${c.base}"/>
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
        ${soft('M232 130 C240 160 236 200 244 240 M262 128 C270 168 266 206 272 240 M318 128 C324 170 330 206 336 240', '#000', 0.2, 5)}
        ${soft('M236 132 C244 162 240 200 248 240 M322 130 C328 170 334 206 340 240', c.light, 0.18, 2.4)}
        ${soft('M150 74 C170 110 178 150 176 240', '#000', 0.14, 7)}
        <path d="${sleeve}" fill="${c.dark}" opacity=".35"/>
        <path d="M120 64 C124 92 122 150 114 240" stroke="${c.deep}" stroke-width="2" fill="none"/>
        <path d="M118 66 C122 94 120 150 112 240" stroke="${c.light}" stroke-opacity=".25" stroke-width="1" fill="none"/>
        ${soft('M40 150 C56 140 84 138 112 146 M30 186 C52 176 84 176 114 184', '#000', 0.22, 4)}
        ${soft('M44 112 C40 140 30 180 24 230', c.light, 0.45, 3)}
        <rect width="${W}" height="${H + 20}" fill="url(#${id}-twill)"/>
        <rect width="${W}" height="${H + 20}" fill="url(#${id}-fleck)"/>
        <rect width="${W}" height="${H + 20}" fill="url(#${id}-sheen)"/>
        <rect width="${W}" height="${H + 20}" fill="url(#${id}-shade)"/>
        <rect width="${W}" height="${H + 20}" fill="url(#${id}-rim)"/>
      </g>
      <path d="${BODY}" fill="none" stroke="#ffcf8f" stroke-opacity=".35" stroke-width="1.2" clip-path="url(#${id}-lit)"/>
    </g>
  </svg>`;
}

// ───────────────────────────── the art: the live layer (the pocket, the wallet, the hand, his head) ─────────────
/** His head from behind under a whole fedora; data-face (a three-quarter face, in shadow under the brim, a red neon
 *  rim along the cheek) slides in as he turns, the near ear goes back to the jaw, the nose and the wet glint of an
 *  eye come last. */
function headSvg(id, c) {
  return `<g data-head transform="translate(${HEAD.x} ${HEAD.y})">
    <path d="M-11 9 L-12.5 36 L12.5 36 L11 9 Z" fill="url(#${id}-neck)"/>
    <path d="M-12 18 Q0 22 12 18" stroke="#000" stroke-opacity=".35" stroke-width="2" fill="none"/>
    <ellipse rx="18" ry="22" fill="url(#${id}-hair)"/>
    <path d="M-13 -4 Q-9.5 5 -11 14 M-7 -6 Q-4 4 -5.5 15 M0 -7 Q2 3 .5 16 M7 -6 Q9 4 7.5 15" stroke="#ffb35c" stroke-opacity=".12" stroke-width=".8" stroke-linecap="round" fill="none"/>
    <path d="M-10.5 17 Q0 21.5 10.5 17" stroke="#8a5a40" stroke-opacity=".55" stroke-width="1.4" fill="none"/>
    <g clip-path="url(#${id}-skull)">
      <g data-face transform="translate(40 0)">
        <ellipse cx="3" cy="1.5" rx="19" ry="23" fill="url(#${id}-skin)"/>
        <path d="M-4 15 Q6 22.5 18 11 L22 26 L-8 28 Z" fill="#170b07" opacity=".6"/>
        <path d="M-4 15 Q6 22.5 18 11" stroke="#2a1610" stroke-opacity=".7" stroke-width="1.1" fill="none"/>
        <path d="M4 4.5 Q10 1.5 15.5 4" stroke="#ffb35c" stroke-opacity=".3" stroke-width="1.4" stroke-linecap="round" fill="none"/>
        <path d="M18.5 -7 Q21.5 4 16.5 15.5" stroke="#ff5a5a" stroke-opacity=".6" stroke-width="1.3" stroke-linecap="round" fill="none"/>
        <path d="M5 -4.6 Q10 -7.4 15 -4.8 Q10 -2.6 5 -4.6 Z" fill="#140906" opacity=".85"/>
        <rect x="-30" y="-30" width="62" height="29" fill="url(#${id}-brim)"/>
        <circle data-glint cx="11.4" cy="-5" r="1.05" fill="#fff4e0"/>
        <path d="M-11 -24 Q-15.5 -6 -10 5 Q-7 13 -11 24 L-40 24 L-40 -24 Z" fill="url(#${id}-hair)"/>
      </g>
    </g>
    <g data-nose transform="translate(17.5 0) scale(0 1)"><path d="M-1.4 -5.6 Q4.6 .4 5.4 4.6 Q2.8 6.8 -1.4 6.2 Z" fill="#7d4c34"/><path d="M4.4 4 Q2.8 5.8 -.6 5.5" stroke="#ff5a5a" stroke-opacity=".55" stroke-width=".8" fill="none"/></g>
    <g data-ear transform="translate(17 0)"><ellipse cx="0" cy="1.5" rx="3.3" ry="6.2" fill="#6e4230"/><path d="M.8 -2.6 Q-1.4 1.5 .6 5.4" stroke="#2e1810" stroke-width="1" fill="none"/><path d="M2.5 -3.4 Q3.7 1.5 2.3 6.4" stroke="#ff5a5a" stroke-opacity=".35" stroke-width=".7" fill="none"/></g>
    <g data-earl transform="translate(-17 0)"><ellipse cx="0" cy="1.5" rx="3.1" ry="6" fill="#5e3826"/><path d="M-2.5 -3.4 Q-3.7 1.5 -2.3 6.4" stroke="#ffb35c" stroke-opacity=".42" stroke-width=".8" fill="none"/></g>
    <path d="M-17.5 -5 Q-20 7 -12.5 18.5" stroke="#ffb35c" stroke-opacity=".34" stroke-width="1.5" stroke-linecap="round" fill="none"/>
    <path d="M-26 30 Q-30 44 -36 52 L-6 48 L-2 34 Z" fill="${c.base}"/>
    <path d="M-26 30 Q-30 44 -36 52" stroke="#ffcf8f" stroke-opacity=".3" stroke-width="1" fill="none"/>
    <path d="M26 30 Q31 42 40 50 L6 48 L2 34 Z" fill="${c.dark}"/>
    <ellipse cx="0" cy="-8.6" rx="31" ry="5.6" fill="#100b0c"/>
    <path d="M-31 -8.6 Q0 -1.8 31 -8.6" stroke="#ffb35c" stroke-opacity=".26" stroke-width="1" fill="none"/>
    <path d="M-15.5 -9.6 C-16.6 -17 -15 -24 -9 -26.6 Q0 -23 9 -26.6 C15 -24 16.6 -17 15.5 -9.6 Q0 -7.8 -15.5 -9.6 Z" fill="url(#${id}-felt)"/>
    <path d="M-15.9 -14.4 Q0 -12.4 15.9 -14.4 L15.6 -9.9 Q0 -8.1 -15.6 -9.9 Z" fill="#3a0c10"/>
    <path d="M-15.9 -14.4 Q0 -12.4 15.9 -14.4" stroke="#ff6a5a" stroke-opacity=".28" stroke-width=".6" fill="none"/>
    <path d="M-15.2 -10.5 Q-16.4 -19 -10.6 -25" stroke="#ffb35c" stroke-opacity=".3" stroke-width="1.2" fill="none"/>
    <path d="M-3.4 -24.6 Q0 -22.4 3.4 -24.6" stroke="#000" stroke-opacity=".55" stroke-width="1" fill="none"/>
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

/** The slash pocket in its own frame (the slit is the y axis, ±HS; out of the pocket is +x): the bulge of the wallet
 *  under the cloth, the dark mouth the wallet props open, the wallet itself (only past the slit), and over it the
 *  welt: a lip of the coat's own cloth, stitched, that bows out over the wallet and casts its shadow into the mouth. */
function pocketSvg(id, c) {
  const at = `translate(${MX} ${MY}) rotate(${f1(ANG)})`;
  return `<g transform="${at}">
      <g data-bulge>
        <rect x="${-WL - 2}" y="${-WH / 2 - 3}" width="${WL + 2}" height="${WH + 6}" rx="11" fill="url(#${id}-bulge)"/>
        ${soft(`M${-WL + 6} ${-WH / 2 - 1} Q${-WL / 2} ${-WH / 2 - 4} -6 ${-WH / 2 - 1}`, c.light, 0.3, 2)}
      </g>
      <path data-mouth d="M0 ${-HS} C6 -20 6 20 0 ${HS} C2 20 2 -20 0 ${-HS} Z" fill="url(#${id}-mouth)"/>
    </g>
    <g clip-path="url(#${id}-out)">
      <g data-pull transform="translate(${f1(anchor(0).x)} ${f1(anchor(0).y)}) rotate(${f1(ANG)})">
        <ellipse cx="-8" cy="${WH / 2 + 7}" rx="${WL / 2 + 4}" ry="7" fill="url(#${id}-blob)" opacity=".8"/>
        ${walletSvg(id)}
      </g>
    </g>
    <g transform="${at}">
      <path data-lipshade d="M0 ${-HS + 4} Q6 0 0 ${HS - 4}" stroke="#000" stroke-opacity=".45" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <path data-lip d="M-6 ${-HS - 2} L0 ${-HS} Q4 0 0 ${HS} L-6 ${HS + 2} Q-3 0 -6 ${-HS - 2} Z" fill="url(#${id}-lip)"/>
      <path data-stitch d="M-3.2 ${-HS + 1} Q-.6 0 -3.2 ${HS - 1}" stroke="${c.seam}" stroke-opacity=".85" stroke-width=".7" stroke-dasharray="1.5 1.3" fill="none"/>
      <path d="M-5.6 ${-HS - 1} Q-2.8 0 -5.6 ${HS + 1}" stroke="${c.light}" stroke-opacity=".3" stroke-width=".8" fill="none"/>
    </g>`;
}

function liveSvg(id, params, c) {
  const far = 400;
  const [[x0, y0], [x1, y1]] = SLIT;
  // the half plane past the slit (where the wallet shows), less the lip's width
  const ox = x0 - UX * 1;
  const oy = y0 - UY * 1;
  const clip = `M${f1(ox - SX * far)} ${f1(oy - SY * far)} L${f1(ox + SX * far)} ${f1(oy + SY * far)} L${f1(ox + SX * far + UX * far)} ${f1(oy + SY * far + UY * far)} L${f1(ox - SX * far + UX * far)} ${f1(oy - SY * far + UY * far)} Z`;
  void x1; void y1;
  return `<svg class="lift-live" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <clipPath id="${id}-out"><path d="${clip}"/></clipPath>
      <clipPath id="${id}-skull"><ellipse cx="0" cy="0" rx="18" ry="22"/></clipPath>
      <linearGradient id="${id}-hair" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a2a22"/><stop offset=".5" stop-color="#1a1210"/><stop offset="1" stop-color="#0c0807"/></linearGradient>
      <radialGradient id="${id}-skin" cx="78%" cy="38%" r="80%"><stop offset="0" stop-color="#a46c4c"/><stop offset=".45" stop-color="#7a4a32"/><stop offset="1" stop-color="#3a2218"/></radialGradient>
      <linearGradient id="${id}-neck" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6a4230"/><stop offset="1" stop-color="#3a2218"/></linearGradient>
      <linearGradient id="${id}-brim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#050303" stop-opacity=".85"/><stop offset=".7" stop-color="#050303" stop-opacity=".6"/><stop offset="1" stop-color="#050303" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-felt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2e2426"/><stop offset="1" stop-color="#120e0f"/></linearGradient>
      <linearGradient id="${id}-hand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9a37b"/><stop offset=".55" stop-color="#b07652"/><stop offset="1" stop-color="#6e4630"/></linearGradient>
      <linearGradient id="${id}-finger" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0c09a"/><stop offset=".5" stop-color="#c88e68"/><stop offset="1" stop-color="#8a5a3e"/></linearGradient>
      <linearGradient id="${id}-leather" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b2a1c"/><stop offset=".45" stop-color="#4a1a10"/><stop offset="1" stop-color="#260b06"/></linearGradient>
      <radialGradient id="${id}-blob"><stop offset="0" stop-color="#000" stop-opacity=".55"/><stop offset=".6" stop-color="#000" stop-opacity=".25"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-bulge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.light}" stop-opacity=".22"/><stop offset=".35" stop-color="${c.light}" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient>
      <radialGradient id="${id}-mouth" cx="0" cy=".5" r="1" fx="0" fy=".5"><stop offset="0" stop-color="#020101"/><stop offset=".55" stop-color="#0d0705"/><stop offset="1" stop-color="${c.deep}"/></radialGradient>
      <linearGradient id="${id}-lip" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c.dark}"/><stop offset=".45" stop-color="${c.lip}"/><stop offset="1" stop-color="${c.base}"/></linearGradient>
    </defs>
    <g data-man transform="translate(0 ${DY})">
      <path data-stiredge d="M232 44 L262 48 C292 52 318 60 336 76 C346 86 354 100 360 118" stroke="#ff3b4a" stroke-width="2.4" stroke-linecap="round" fill="none" opacity="0"/>
      ${pocketSvg(id, c)}
      <g data-fingers transform="translate(${f1(anchor(0).x)} ${f1(anchor(0).y)}) rotate(${f1(ANG)})">${handSvg(id)}</g>
      ${headSvg(id, c)}
    </g>
  </svg>`;
}

function hudSvg(id, params) {
  const g = GAUGE;
  let ticks = '';
  for (let k = 0; k <= 8; k++) {
    const a = Math.PI * (k / 8);
    const r0 = k % 4 ? g.r + 3 : g.r + 1.5;
    ticks += `<line x1="${f1(g.x - r0 * Math.cos(a))}" y1="${f1(g.y - r0 * Math.sin(a))}" x2="${f1(g.x - (g.r + 6) * Math.cos(a))}" y2="${f1(g.y - (g.r + 6) * Math.sin(a))}" stroke="#ece3d3" stroke-opacity="${k % 4 ? 0.25 : 0.55}" stroke-width="${k % 4 ? 0.7 : 1}"/>`;
  }
  const half = Math.PI * params.perfect;
  return `<svg class="lift-hud" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-vig" cx="50%" cy="46%" r="72%"><stop offset=".6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/></radialGradient>
      <linearGradient id="${id}-arc" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ece3d3"/><stop offset=".5" stop-color="#ff7a84"/><stop offset="1" stop-color="#ff3b4a"/></linearGradient>
      <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-vig)"/>
    <g class="lift__gauge">
      <circle cx="${g.x}" cy="${g.y}" r="${g.r + 9}" fill="#070606" opacity=".55"/>
      ${ticks}
      <path d="${arc(g.x, g.y, g.r, 0, 1)}" stroke="#ece3d3" stroke-opacity=".16" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <path data-arc d="${arc(g.x, g.y, g.r, 0, 0.001)}" stroke="url(#${id}-arc)" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <line x1="${f1(g.x - (g.r - 4) * Math.cos(half))}" y1="${f1(g.y - (g.r - 4) * Math.sin(half))}" x2="${f1(g.x - (g.r + 7) * Math.cos(half))}" y2="${f1(g.y - (g.r + 7) * Math.sin(half))}" stroke="#c9a45c" stroke-width="1.6"/>
      <g data-peak transform="rotate(0 ${g.x} ${g.y})" opacity="0"><path d="M${g.x - g.r - 6.5} ${g.y} l4.6 -2.2 v4.4 z" class="lift__peak"/></g>
      <circle data-bead cx="${g.x - g.r}" cy="${g.y}" r="2.6" fill="#fff6f2" filter="url(#${id}-glow)"/>
      <text class="lift__gname" x="${g.x}" y="${g.y + 9}" text-anchor="middle">${esc(LIFT_UI.gauge)}</text>
      <text class="lift__state" x="${g.x + g.r + 12}" y="${g.y - 6}" data-state>${esc(LIFT_UI.calm)}</text>
    </g>
    <text class="lift__label" x="${W - 12}" y="${H - 12}" text-anchor="end">${esc(params.label || LIFT_UI.label)}</text>
    <g data-fx></g>
  </svg>`;
}

/** The pace dial's needle angle (degrees, 0 = straight up) for a pace (1 = his comfortable one). */
const paceAngle = (pace) => -60 + (clamp(pace, 0, 2) / 2) * 120;

function padHtml(id, hint) {
  const r = 46;
  const cx = 60;
  const cy = 54;
  const at = (deg, rr) => [cx + rr * Math.sin((deg * Math.PI) / 180), cy - rr * Math.cos((deg * Math.PI) / 180)];
  // the whole scale as one arc (pathLength 200: one unit per 1% of his pace), banded with dash arrays
  const [ax0, ay0] = at(paceAngle(0), r);
  const [ax1, ay1] = at(paceAngle(2), r);
  const scale = `M${f1(ax0)} ${f1(ay0)} A${r} ${r} 0 0 1 ${f1(ax1)} ${f1(ay1)}`;
  let ticks = '';
  for (let k = 0; k <= 8; k++) {
    const [x0, y0] = at(paceAngle(k / 4), r - (k % 2 ? 4 : 7));
    const [x1, y1] = at(paceAngle(k / 4), r + 1);
    ticks += `<line x1="${f1(x0)}" y1="${f1(y0)}" x2="${f1(x1)}" y2="${f1(y1)}" stroke="#ece3d3" stroke-opacity="${k % 2 ? 0.3 : 0.6}" stroke-width="${k % 2 ? 0.8 : 1.2}"/>`;
  }
  const word = (cls, pace, text, attr = '') => {
    const [x, y] = at(paceAngle(pace), r - 15);
    return `<text class="lift-pace__w ${cls}" x="${f1(x)}" y="${f1(y + 3)}" text-anchor="middle"${attr}>${esc(text)}</text>`;
  };
  const [sx0, sy0] = at(paceAngle(DIAL.slow), r - 8);
  const [sx1, sy1] = at(paceAngle(DIAL.slow), r + 3);
  return `<div class="lift-pad">
    <span class="stage__hint lift-pad__hint">${esc(hint)}</span>
    <span class="stage__hint lift-pad__short">${esc(LIFT_UI.short)}</span>
    <div class="lift-pace" aria-hidden="true">
      <svg viewBox="0 0 120 72">
        <defs>
          <radialGradient id="${id}-face" cx="50%" cy="90%" r="90%"><stop offset="0" stop-color="#1d1514"/><stop offset="1" stop-color="#080606"/></radialGradient>
          <linearGradient id="${id}-red" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".35"/><stop offset=".5" stop-color="#ff3b4a" stop-opacity=".9"/></linearGradient>
        </defs>
        <path d="M8 60 A52 52 0 0 1 112 60 Z" fill="url(#${id}-face)" stroke="#9c7b48" stroke-width="1.6"/>
        <path d="${scale}" pathLength="200" stroke="#ece3d3" stroke-opacity=".12" stroke-width="5" fill="none"/>
        <path data-band="slow" d="${scale}" pathLength="200" stroke="#ece3d3" stroke-opacity=".22" stroke-width="5" fill="none" stroke-dasharray="0 0 ${DIAL.slow * 100} 400"/>
        <path data-band="red" d="${scale}" pathLength="200" stroke="#ff3b4a" stroke-opacity=".8" stroke-width="5" fill="none" stroke-dasharray="0 100 100 400"/>
        <path data-band="easy" d="${scale}" pathLength="200" stroke="#e0b866" stroke-width="5.6" fill="none" stroke-dasharray="0 ${DIAL.easy[0] * 100} ${(DIAL.easy[1] - DIAL.easy[0]) * 100} 400"/>
        <line x1="${f1(sx0)}" y1="${f1(sy0)}" x2="${f1(sx1)}" y2="${f1(sy1)}" stroke="#ece3d3" stroke-opacity=".5" stroke-width="1" data-slowtick/>
        ${ticks}
        ${word('lift-pace__w--slow', 0.28, LIFT_UI.slow, ' data-w="slow"')}
        ${word('', 0.83, LIFT_UI.easy, ' data-w="easy"')}
        ${word('lift-pace__w--crawl', 0.2, LIFT_UI.crawl, ' data-w="crawl" opacity="0"')}
        ${word('lift-pace__w--r', 1.55, LIFT_UI.rush, '')}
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
  const leaveMs = params.leaveMs ?? LIFT.leaveMs;
  const tellMs = params.tellMs ?? LIFT.tellMs;
  const reduced = !!api.reduced;
  const c = COATS[params.coat] || COATS.camel;
  const rng = artRng(params.s || 1);

  el.innerHTML = `<div class="lift-stage${reduced ? ' is-reduced' : ''}" data-mode="calm">
    ${backSvg(id, rng)}
    <div class="lift-tram">${tramSvg(id)}</div>
    ${crowdSvg(id, rng)}
    <div class="lift-man">${coatSvg(id, c, rng)}${liveSvg(id, params, c)}</div>
    ${hudSvg(id, params)}
    <div class="lift-flash"></div>
  </div>`;
  api.thumb.innerHTML = padHtml(`${id}p`, api.hint || LIFT_UI.hint);
  const stage = el.querySelector('.lift-stage');
  const man = stage.querySelector('.lift-man');
  const tram = stage.querySelector('.lift-tram');
  const live = stage.querySelector('.lift-live');
  const hud = stage.querySelector('.lift-hud');
  const $ = (sel) => live.querySelector(sel);
  const pullEl = $('[data-pull]');
  const fingersEl = $('[data-fingers]');
  const bulgeEl = $('[data-bulge]');
  const mouthEl = $('[data-mouth]');
  const lipEl = $('[data-lip]');
  const lipShadeEl = $('[data-lipshade]');
  const stitchEl = $('[data-stitch]');
  const stirEdge = $('[data-stiredge]');
  const headEl = $('[data-head]');
  const faceEl = $('[data-face]');
  const noseEl = $('[data-nose]');
  const earEl = $('[data-ear]');
  const earLEl = $('[data-earl]');
  const glintEl = $('[data-glint]');
  const arcEl = hud.querySelector('[data-arc]');
  const beadEl = hud.querySelector('[data-bead]');
  const peakEl = hud.querySelector('[data-peak]');
  const stateEl = hud.querySelector('[data-state]');
  const fx = hud.querySelector('[data-fx]');
  const pad = api.thumb.querySelector('.lift-pad');
  const needleEl = pad.querySelector('[data-needle]');
  const bandEasy = pad.querySelector('[data-band="easy"]');
  const bandRed = pad.querySelector('[data-band="red"]');
  const bandSlow = pad.querySelector('[data-band="slow"]');
  const slowTick = pad.querySelector('[data-slowtick]');
  const wSlow = pad.querySelector('[data-w="slow"]');
  const wEasy = pad.querySelector('[data-w="easy"]');
  const wCrawl = pad.querySelector('[data-w="crawl"]');
  const stripEl = pad.querySelector('.lift-strip');
  const fillEl = pad.querySelector('[data-fill]');
  const gripEl = pad.querySelector('[data-grip]');
  const ghost = pad.querySelector('.ghost-finger');
  const surface = api.area.closest('.stage__play') || api.area.parentElement;

  // the strip's travel for the grip, in px (a transform, so the grip never relays the page out)
  let gripTravel = 0;
  const measure = () => { gripTravel = Math.max(0, stripEl.getBoundingClientRect().width - 56); };
  measure();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  ro?.observe(stripEl);

  let over = false;
  let outcome = '';
  const rec = liftRecorder(params, { sampleMs: SAMPLE_MS, settleMs: SETTLE_MS, onVertex: (t) => judge(t) });
  const meter = rec.meter;
  let drag = null; // { id, x, y, per }
  let keyHeld = false;
  const throttle = liftThrottle(ease); // Space or →: held, the pace climbs; let go, it falls away (LIFT.key)
  let lastFrame = null;
  let shown = 0; // the attention on screen (eased)
  let peakShown = 0;
  let paceShown = 0;
  let paceNow = 0;
  let buzzed = false;
  let ticked = 0; // progress at the last cloth tick
  let mode = '';
  let told = null; // the stir whose tell has sounded
  let tramRang = false;
  let overAt = 0; // when the lift ended (ms from GO), and how far the wallet was then
  let overK = 0;
  const recent = []; // [t, p] of the last moves, for the pace needle
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  /** The wallet moves to q at t (event time): into the record, a cloth tick now and then, the pace needle's history. */
  function moveTo(t, q) {
    if (!rec.moveTo(t, q, api.now())) return;
    const p = rec.p;
    recent.push([t, p]);
    while (recent.length > 2 && t - recent[0][0] > 160) recent.shift();
    if (Math.abs(p - ticked) >= TICK_UNITS) {
      ticked = p;
      api.sfx('tap', { gain: 0.2 });
    }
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
  function ended(cls) {
    over = true;
    drag = null;
    keyHeld = false;
    stage.classList.add(cls);
    pad.classList.add(cls);
    pad.classList.remove('is-grip');
  }
  function clear(t) {
    if (over) return;
    overAt = t;
    overK = 1;
    const perfect = meter.state.peak < params.perfect;
    outcome = perfect ? 'perfect' : 'good';
    ended('is-clear');
    flash('is-hit');
    sparks(MX + UX * 18, MY + UY * 18 + DY);
    callout(perfect ? LIFT_UI.perfect : LIFT_UI.good, perfect ? 'perfect' : 'good');
    api.pip(0, perfect ? 'perfect' : 'good');
    api.sfx('cash');
    api.vibrate(12);
    api.say(perfect ? LIFT_UI.perfect : LIFT_UI.good);
    finishSoon();
  }
  function fumble(t) {
    if (over) return;
    overAt = t;
    overK = rec.p / track;
    outcome = 'fumbled';
    ended('is-turned');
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
  function callout(word, tone, y = 132, ms = 1000) {
    fx.querySelectorAll('.lift__call').forEach((o) => o.remove());
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `lift__call is-${tone}${ms < 1000 ? ' is-short' : ''}`);
    t.setAttribute('x', '252');
    t.setAttribute('y', String(y));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), ms);
  }
  function flash(cls) {
    stage.classList.remove('is-hit', 'is-miss');
    void stage.offsetWidth;
    stage.classList.add(cls);
  }

  // ── drawing ──
  /** How far the stir's tell has come at `t`: 0 … 1 (the tell ramps it in, it eases out when he settles). */
  function stirEnvelope(t) {
    const s = stirTellAt(params, t);
    if (!s) return 0;
    const into = smooth((t - (s.a - tellMs)) / Math.max(1, tellMs));
    const out = smooth((s.b - t) / 160);
    return Math.min(into, out);
  }
  function setMode(m, text) {
    if (m === mode) return;
    mode = m;
    stage.dataset.mode = m;
    pad.dataset.mode = m;
    stateEl.textContent = text;
  }
  /** The tram's slide (0 off to the right … 1 at its stop) at t. */
  function tramAt(t) {
    if (t < limit - leaveMs - 600) return 0;
    return reduced ? (t >= limit - leaveMs ? 1 : 0) : smooth((t - (limit - leaveMs - 600)) / 1700);
  }
  function draw(t, k, attention, stirK, opts = {}) {
    const { away = 0, tram: tk = 0, stir = false, pace = paceShown } = opts;
    // the man: the sway of a stir about his feet (a composited transform: the coat is never repainted)
    const sway = reduced || stirK <= 0 ? 0 : stirK * 1.3 * Math.sin((t - (stirTellAt(params, t)?.a ?? 0)) / 95) + stirK * 0.9;
    put(man, 'style.transform', sway ? `rotate(${sway.toFixed(2)}deg)` : 'none');
    put(stirEdge, 'opacity', reduced ? f1(stirK * 0.85) : '0');
    put(tram, 'style.transform', `translateX(${((1 - tk) * 62).toFixed(2)}%)`);
    put(tram, 'style.opacity', tk > 0 ? '1' : '0');
    // the wallet and the fingers along the draw
    const a = anchor(k);
    const tight = drag || keyHeld ? 0.985 : 1;
    put(pullEl, 'transform', `translate(${f1(a.x)} ${f1(a.y)}) rotate(${f1(ANG)})`);
    put(fingersEl, 'transform', `translate(${f1(a.x + (UX + SX) * away * 70)} ${f1(a.y + (UY + SY) * away * 70)}) rotate(${f1(ANG + (tight < 1 ? -1.2 : 0))}) scale(${tight})`);
    // the pocket: the bulge shrinks as the wallet comes out, the mouth gapes while the wallet is in it, the lip bows
    const inSlit = k < BACK_OUT ? 1 : Math.max(0, 1 - (k - BACK_OUT) / 0.06);
    put(bulgeEl, 'transform', `scale(${f1(Math.max(0.04, 1 - Math.min(1, k / BACK_OUT)))} 1)`);
    const w = 2 + 5 * inSlit;
    put(mouthEl, 'd', `M0 ${f1(-HS)} C${f1(w)} -20 ${f1(w)} 20 0 ${f1(HS)} C${f1(w * 0.3)} 20 ${f1(w * 0.3)} -20 0 ${f1(-HS)} Z`);
    const bow = 1 + 3.2 * inSlit;
    put(lipEl, 'd', `M-6 ${f1(-HS - 2)} L0 ${f1(-HS)} Q${f1(bow * 1.6)} 0 0 ${f1(HS)} L-6 ${f1(HS + 2)} Q-3 0 -6 ${f1(-HS - 2)} Z`);
    put(lipShadeEl, 'd', `M1 ${f1(-HS + 4)} Q${f1(1 + bow * 1.9)} 0 1 ${f1(HS - 4)}`);
    put(lipShadeEl, 'stroke-opacity', f1(0.18 + 0.32 * inSlit));
    put(stitchEl, 'd', `M-3.2 ${f1(-HS + 1)} Q${f1(-3.2 + bow * 1.1)} 0 -3.2 ${f1(HS - 1)}`);
    // his head: turned away at 0; the face, the near ear, the nose and then the eye come round towards 1. A stir
    // turns it half round up the street: chin up, a cheek and the nose in profile at the right, the far ear gone
    const turn = clamp(attention, 0, 1);
    const look = smooth(clamp(stirK, 0, 1)) * (1 - turn);
    const tk2 = smooth(turn);
    put(headEl, 'transform', `translate(${f1(HEAD.x - turn * 2 + look * 2)} ${f1(HEAD.y - look * 1.6)}) rotate(${f1(-turn * 5 + look * 5)})`);
    put(faceEl, 'transform', `translate(${f1(40 - 42 * tk2 - 17 * look)} 0)`);
    put(earEl, 'transform', `translate(${f1(17 - 26 * tk2 - 9 * look)} 0)`);
    put(earLEl, 'transform', `translate(${f1(-17 + look * 4)} 0)`);
    put(earLEl, 'opacity', f1(clamp(1 - turn * 2.6 - look * 1.3, 0, 1)));
    const nk = Math.max(smooth((turn - 0.42) / 0.36), 0.9 * look);
    put(noseEl, 'transform', `translate(${f1(17.5 + 0.6 * nk)} 0) scale(${f1(Math.max(0.01, nk))} 1)`);
    put(glintEl, 'opacity', f1(smooth((turn - 0.55) / 0.25)));
    // the gauge: attention now, and a max-hold tick at the peak
    const g = GAUGE;
    const f = clamp(attention, 0, 1);
    put(arcEl, 'd', arc(g.x, g.y, g.r, 0, Math.max(0.001, f)));
    put(beadEl, 'cx', f1(g.x - g.r * Math.cos(Math.PI * f)));
    put(beadEl, 'cy', f1(g.y - g.r * Math.sin(Math.PI * f)));
    put(peakEl, 'transform', `rotate(${f1(180 * clamp(peakShown, 0, 1))} ${g.x} ${g.y})`);
    put(peakEl, 'opacity', peakShown > 0.02 ? '1' : '0');
    put(peakEl, 'class', peakShown >= params.perfect ? 'is-hot' : '');
    // the pad: the strip, the grip and the pace dial (its band drops to a crawl as the stir's tell comes in)
    put(fillEl, 'style.transform', `scaleX(${clamp(k, 0, 1).toFixed(4)})`);
    put(gripEl, 'style.transform', `translateX(${(clamp(k, 0, 1) * gripTravel).toFixed(1)}px)`);
    put(needleEl, 'transform', `translate(60 54) rotate(${f1(paceAngle(pace))})`);
    const b = smooth(stirK);
    const lo = lerp(DIAL.easy[0], DIAL.crawl[0], b);
    const hi = lerp(DIAL.easy[1], DIAL.crawl[1], b);
    put(bandEasy, 'stroke-dasharray', `0 ${f1(lo * 100)} ${f1((hi - lo) * 100)} 400`);
    put(bandRed, 'stroke-dasharray', `0 ${f1(hi * 100)} ${f1((2 - hi) * 100)} 400`);
    put(bandSlow, 'stroke-dasharray', `0 0 ${f1(Math.max(0, lerp(DIAL.slow, DIAL.crawl[0], b)) * 100)} 400`);
    put(bandSlow, 'stroke', stir || b > 0.5 ? '#ff3b4a' : '#ece3d3');
    put(slowTick, 'opacity', f1(1 - b));
    put(wSlow, 'opacity', f1(1 - b));
    put(wEasy, 'opacity', f1(1 - b));
    put(wCrawl, 'opacity', f1(b));
  }

  // ── input: a finger anywhere on the stage draws it (relative: lift and take it again); Space or → is a throttle ──
  const timeOf = (e) => api.now() - eventAge(e);
  const onDown = (e) => {
    if (over || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = timeOf(e);
    // a finger's pixels to the track: the strip's own travel, so the grip stays under a finger dragging along it
    const sw = stripEl.getBoundingClientRect().width - 56;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, per: track / (sw > 0 ? clamp(sw, 200, 320) : LIFT.travelPx) };
    pad.classList.add('is-grip');
    stage.classList.add('is-grip');
    api.sfx('press', { gain: 0.45 });
    rec.grip(t);
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id || over) return;
    // every move the browser folded into this one, each at its own time: a busy frame does not make a jerk
    const all = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const ev of all.length ? all : [e]) {
      if (over) break;
      const t = timeOf(ev);
      const dx = ev.clientX - drag.x;
      const dy = ev.clientY - drag.y;
      drag.x = ev.clientX;
      drag.y = ev.clientY;
      if (t < 0) continue; // before GO the wallet stays put
      moveTo(t, rec.p + (dx * UX + dy * UY) * drag.per);
    }
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    pad.classList.remove('is-grip');
    stage.classList.remove('is-grip');
  };
  const keyOk = (e) => (e.key === ' ' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey
    && !(e.target?.closest?.('button, a, input, textarea, select') && !e.target.closest('.stage__thumb'));
  const onKeyDown = (e) => {
    if (!keyOk(e)) return;
    e.preventDefault();
    if (over || e.repeat) return;
    keyHeld = true;
    pad.classList.add('is-grip');
    stage.classList.add('is-grip');
    api.sfx('press', { gain: 0.3 });
  };
  const onKeyUp = (e) => {
    if (e.key !== ' ' && e.key !== 'ArrowRight') return;
    keyHeld = false;
    if (!drag) {
      pad.classList.remove('is-grip');
      stage.classList.remove('is-grip');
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

  // ── the practice demo: a ghost finger draws, eases off to a crawl through a stir, and draws again, all in the
  //    Watch: it ends 300 ms before the 3-2-1's last 1.3 s, scaled to the lead the round has ──
  const span = api.lead - 1600;
  const demo = api.practice && span >= 1000 ? span : 0;
  const DEMO = { grip: 0.04, draw: [0.08, 0.34], tell: [0.24, 0.4], crawl: [0.4, 0.6], again: [0.6, 0.78], like: 0.79, back: [0.84, 0.98] };
  let demoSaid = 0;
  let demoLast = null;
  function demoFrame(tau) {
    const f = tau / demo;
    const D = DEMO;
    let k = 0;
    if (f >= D.draw[0]) k = 0.3 * smooth((f - D.draw[0]) / (D.draw[1] - D.draw[0]));
    if (f >= D.crawl[0]) k = 0.3 + 0.05 * ((f - D.crawl[0]) / (D.crawl[1] - D.crawl[0]));
    if (f >= D.again[0]) k = 0.35 + 0.23 * smooth((f - D.again[0]) / (D.again[1] - D.again[0]));
    if (f >= D.back[0]) k = 0.58 * (1 - smooth((f - D.back[0]) / (D.back[1] - D.back[0])));
    const stirK = f < D.tell[0] ? 0 : f < D.tell[1] ? smooth((f - D.tell[0]) / (D.tell[1] - D.tell[0])) : f < D.crawl[1] ? 1 : smooth(1 - (f - D.crawl[1]) / 0.05);
    const holding = f >= D.grip && f < D.back[0] + 0.02;
    ghost.classList.toggle('is-hold', holding);
    pad.classList.toggle('is-demo', holding);
    if (demoSaid === 0 && f >= D.tell[0] + 0.05) { demoSaid = 1; callout(LIFT_UI.demo, 'good', 120, 700); }
    if (demoSaid === 1 && f >= D.like) { demoSaid = 2; callout(LIFT_UI.like, 'perfect', 120, 600); }
    setMode(stirK > 0.2 ? 'stir' : 'calm', stirK > 0.2 ? LIFT_UI.stir : LIFT_UI.calm);
    // the needle shows the demo's own pace
    const pace = demoLast && tau > demoLast.tau ? Math.abs(k - demoLast.k) * track / (tau - demoLast.tau) / ease : 0;
    demoLast = { tau, k };
    paceShown += (Math.min(2, pace) - paceShown) * 0.3;
    draw(tau, k, 0, stirK, { stir: stirK > 0.5 });
  }

  function frame(t) {
    if (t < 0) {
      const tau = t + api.lead;
      if (demo && tau < demo) { demoFrame(tau); return; }
      if (demo && pad.classList.contains('is-demo')) { ghost.classList.remove('is-hold'); pad.classList.remove('is-demo'); }
      paceShown = 0;
      setMode('calm', LIFT_UI.calm);
      draw(t, 0, 0, 0, { pace: 0 });
      return;
    }
    // the throttle runs on the clock: a slow frame (a busy laptop draws this at 15 fps) still counts all its time, so
    // the wallet moves at the pace the needle shows; past CLOCK_MS the page was away, and that time is not a draw
    const dt = lastFrame == null ? 0 : Math.max(0, Math.min(CLOCK_MS, t - lastFrame));
    lastFrame = t;
    if (!over) {
      if (t < limit) {
        // the throttle: held, the pace climbs from a gentle start; let go, it falls away (in short steps, each a move
        // at its own time: the recorder never reads a slow frame as a rest)
        throttle.run(t - dt, t, keyHeld, (s, d) => moveTo(s, rec.p + d));
      }
      rec.settle(t, api.now());
    }
    // the pace needle: how fast it is moving now (the last 160 ms), against his comfortable pace
    while (recent.length > 1 && t - recent[recent.length - 1][0] > 90) recent.shift();
    if (recent.length >= 2 && t - recent[recent.length - 1][0] < 90) {
      const [t0, p0] = recent[0];
      const [t1, p1] = recent[recent.length - 1];
      paceNow = t1 > t0 ? Math.abs(p1 - p0) / (t1 - t0) / ease : paceNow;
    } else paceNow = 0;
    if (over) paceNow = 0;
    paceShown += (paceNow - paceShown) * (reduced ? 0.5 : 0.25);
    // attention: the committed meter, and between vertices a peek at the stretch since the last one
    let attention = meter.state.a;
    let peak = meter.state.peak;
    if (!over && t - rec.last.t >= LIFT.minGapMs) [attention, peak] = meterPeek(t);
    if (over && outcome === 'fumbled') attention = peak = 1;
    shown += (attention - shown) * (over ? 0.35 : 0.3);
    peakShown = Math.max(peakShown, Math.min(peak, shown + 0.02));
    const stirK = over ? 0 : stirEnvelope(t);
    const stir = !!stirAt(params, t);
    const tell = stirTellAt(params, t);
    if (!over) {
      if (tell && told !== tell) {
        // he shifts his feet: heel, then toe
        told = tell;
        api.sfx('tap', { gain: 0.4 });
        later(() => { if (!over) api.sfx('tap', { gain: 0.26 }); }, 150);
      }
      if (!tramRang && t >= limit - leaveMs) { tramRang = true; api.sfx('carriage', { gain: 0.35 }); }
      const tugging = stir && rec.p > 0 && paceShown < (params.stirLow ?? 0.1);
      if (shown >= 0.75) setMode('hot', LIFT_UI.hot);
      else if (tugging) setMode('still', LIFT_UI.still);
      else if (stirK > 0.05) setMode('stir', LIFT_UI.stir);
      else if (shown >= params.perfect) setMode('warm', LIFT_UI.warm);
      else if (t >= limit - leaveMs) setMode('leaving', LIFT_UI.leaving);
      else setMode('calm', LIFT_UI.calm);
      if (!buzzed && shown >= 0.75) { buzzed = true; api.sfx('buzz', { gain: 0.5 }); api.say(LIFT_UI.hot); }
      if (buzzed && shown < 0.55) buzzed = false;
    }
    let k = rec.p / track;
    let away = 0;
    if (over && (outcome === 'perfect' || outcome === 'good')) k = 1 + 1.1 * smooth((t - overAt) / (reduced ? 1 : 420)); // into your coat
    if (over && outcome === 'fumbled') {
      // the wallet drops back into the pocket and the hand snatches away
      k = overK * (1 - smooth((t - overAt) / (reduced ? 1 : 220)));
      away = smooth((t - overAt) / (reduced ? 1 : 260));
    }
    draw(t, k, shown, stirK, { away, tram: tramAt(t), stir });
  }

  /** The attention (and its peak) the meter would show if the wallet stopped here now (never changes the record). */
  function meterPeek(t) {
    const st = meter.state;
    const save = { ...st };
    meter.to(Math.min(t, limit), rec.p);
    const out = st.turnedAt !== null ? [1, 1] : [st.a, st.peak];
    Object.assign(st, save);
    return out;
  }

  draw(0, 0, 0, 0, { pace: 0 });
  setMode('calm', LIFT_UI.calm);
  return {
    slots: 1,
    holdAcrossGo: true, // a finger resting on the stage at GO grips the wallet (no "Too early" for it)
    inputs(t) {
      // The round ended mid-draw: the last stretch goes in, when the gap and the limit allow.
      if (!over) rec.close(t);
      return { path: rec.path.map((v) => v.slice()) };
    },
    frame,
    end(t) {
      if (!over) {
        overAt = t;
        overK = rec.p / track;
        // time: he walks off to his tram, the wallet still in his pocket
        outcome = rec.p > 0 ? 'walked' : 'still';
        ended('is-walked');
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
      ro?.disconnect();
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
