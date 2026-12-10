// RED LEDGER — procedural "Blood Noir" hideout scenes.
//
// hideoutSceneSVG(level, { width, height, mood }) returns complete, self-contained <svg> markup: a cinematic
// graphic-novel illustration of the hideout at that level (Back Alley → … → Island Estate → Fortress I, II, …),
// drawn in the same language as the crew portraits: deep black silhouettes on neutral charcoal, readable by value;
// bone-white moonlight and warm-white practical lamps for the key and rim light; red only as the accent (a neon sign,
// tail lights, an emergency lamp, a low band of city glow on the horizon, the Fortress crown); haze, rain or dust,
// film grain and a vignette. viewBox is always 0 0 640 360 (16:9), preserveAspectRatio "xMidYMid slice" so any frame
// crops around the centre: every scene keeps its subject inside x ≈ 140–500, the part a square crop still shows.
// Pure function (no DOM, no I/O), deterministic for the same level and mood; the only per-call difference is the
// id prefix, so several scenes can share a page. No text, images, scripts or external resources.
//
// mood: 'night' (default), 'raid' (police lights wash over the scene), 'dawn' (pale morning haze).

export const HIDEOUT_SCENE_VERSION = '1.2.0';

const W = 640, H = 360;
let SEQ = 0;

// ───────────────────────────── palette ─────────────────────────────
const C = {
  // red is the accent only: neon, tail lights, emergency lamps, a low band of city glow on the horizon
  b700: '#6e0910', b600: '#8a0b14', crimson: '#d4142a', ember: '#ff3b4a', hot: '#ffd9d2',
  // the night itself is neutral: bone and grey moonlight, warm-white practical lamps
  bone: '#ece3d3', parch: '#c9bba5', dust: '#8b7f76', mist: '#a9a39b', ash: '#57534e',
  warm: '#f2d2a6', tung: '#fff2e0', amber: '#ad8660', moon: '#e9e4dc'
};

// ───────────────────────────── tiny helpers ─────────────────────────────
const lz = (s) => s.replace(/^(-?)0\./, '$1.');
const n = (v) => { const r = Math.round(v * 10) / 10; return r === 0 ? '0' : lz(String(r)); };
const o2 = (v) => lz(String(Math.round(v * 100) / 100));
/** '#rrggbb' + alpha → '#rrggbbaa'. */
const hexA = (c, a = 1) => {
  if (a >= 1 || c[0] !== '#') return c;
  if (c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
  return c + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, '0');
};
/** Template tag: numbers are rounded to a tenth. */
function P(s, ...v) {
  let out = s[0];
  for (let i = 0; i < v.length; i++) out += (typeof v[i] === 'number' ? n(v[i]) : v[i]) + s[i + 1];
  return out;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Path minifier: re-emits every segment in whichever of absolute/relative form is shorter, rounded to `q`
// decimals (1 = tenths, 0 = whole units for fine texture where a tenth of a unit is invisible).
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
function minPath(d, q = 1) {
  const k10 = q ? 10 : 1, rd = (v) => Math.round(v * k10) / k10;
  const num = (v) => { const r = rd(v); return r === 0 ? '0' : lz(String(r)); };
  const list = (vals, arc) => {
    let o = '', prev = '';
    vals.forEach((v, j) => {
      const t = arc && (j === 3 || j === 4) ? String(v) : num(v);
      if (prev && !(t[0] === '-' || (t[0] === '.' && prev.includes('.')))) o += ' ';
      o += t; prev = t;
    });
    return o;
  };
  const tk = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [];
  let out = '', last = '', x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = 'M';
  while (i < tk.length) {
    if (/[a-zA-Z]/.test(tk[i])) cmd = tk[i++];
    const U = cmd.toUpperCase(), rel = cmd !== U, k = ARGS[U];
    if (U === 'Z') { if (last !== 'Z') out += 'Z'; last = 'Z'; x = sx; y = sy; continue; }
    const a = tk.slice(i, i + k).map(Number);
    i += k;
    const A = a.slice();
    if (U === 'H') { if (rel) A[0] += x; } else if (U === 'V') { if (rel) A[0] += y; } else if (U === 'A') { if (rel) { A[5] += x; A[6] += y; } } else for (let j = 0; j < k; j += 2) if (rel) { A[j] += x; A[j + 1] += y; }
    // round the absolute target first so relative offsets never drift
    for (let j = 0; j < k; j++) if (!(U === 'A' && (j === 3 || j === 4))) A[j] = rd(A[j]);
    if (U === 'L' && cmd !== 'M' && last !== '' && (A[0] === rd(x) || A[1] === rd(y))) {
      const vert = A[0] === rd(x), v = vert ? A[1] : A[0], o = vert ? y : x, ab = (vert ? 'V' : 'H') + num(v), re = (vert ? 'v' : 'h') + num(v - o);
      const c2 = re.length < ab.length ? re : ab;
      out += c2[0] === last ? (c2[1] === '-' ? '' : ' ') + c2.slice(1) : c2;
      last = c2[0];
      if (vert) y = v; else x = v;
      continue;
    }
    const Rl = A.slice();
    if (U === 'H') Rl[0] -= x; else if (U === 'V') Rl[0] -= y; else if (U === 'A') { Rl[5] -= x; Rl[6] -= y; } else for (let j = 0; j < k; j += 2) { Rl[j] -= x; Rl[j + 1] -= y; }
    const sa = list(A, U === 'A'), sr = list(Rl.map(rd), U === 'A');
    const useRel = sr.length < sa.length, c = useRel ? U.toLowerCase() : U, body = useRel ? sr : sa;
    const implicit = c === last && c !== 'M' && c !== 'm';
    out += implicit ? (body[0] === '-' || body[0] === '.' && false ? '' : body[0] === '-' ? '' : ' ') + body : c + body;
    last = c === 'M' ? 'L' : c === 'm' ? 'l' : c;
    if (U === 'H') x = A[0]; else if (U === 'V') y = A[0]; else { x = A[k - 2]; y = A[k - 1]; }
    if (U === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
  }
  return out;
}
const lerp = (a, b, t) => a + (b - a) * t;

function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { f, r: (lo, hi) => lo + (hi - lo) * f(), i: (lo, hi) => Math.floor(lo + (hi - lo + 1) * f()), p: (q) => f() < q };
}

/** One-point perspective camera: (x right, y up, z forward, metres) → screen [X, Y]. */
const camera = (vx, vy, f, h) => (x, y, z) => [vx + (f * x) / z, vy + (f * (h - y)) / z];
/** Closed (or open) polyline through 3D points. */
const poly = (pr, pts, close = true) => pts.map((p, i) => { const [X, Y] = pr(...p); return (i ? 'L' : 'M') + n(X) + ' ' + n(Y); }).join('') + (close ? 'Z' : '');
const line = (pr, a, b) => poly(pr, [a, b], false);
const pt = (X, Y, i) => (i ? 'L' : 'M') + n(X) + ' ' + n(Y);
const polyXY = (pts, close = true) => pts.map(([X, Y], i) => pt(X, Y, i)).join('') + (close ? 'Z' : '');

// ───────────────────────────── scene toolkit ─────────────────────────────
function toolkit(level, mood) {
  const uid = `h${(level % 36).toString(36)}${(SEQ = (SEQ + 1) % 2147483647).toString(36)}-`;
  const defs = [], out = [], seen = new Set();
  const I = (k) => uid + k, U = (k) => `url(#${uid}${k})`;
  const stops = (s) => s.map(([o, c, a = 1]) => `<stop${o ? ` offset="${o2(o)}"` : ''} stop-color="${hexA(c, a)}"/>`).join('');
  const S = {
    level, mood, I, U,
    add(s) { out.push(s); },
    def(k, make) { if (!seen.has(k)) { seen.add(k); defs.push(make(I(k))); } return U(k); },
    /** user-space linear gradient */
    lin: (k, x1, y1, x2, y2, s) => S.def(k, (id) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops(s)}</linearGradient>`),
    /** bounding-box linear gradient, vertical by default */
    lb: (k, s, x2 = 0, y2 = 1) => S.def(k, (id) => `<linearGradient id="${id}"${x2 !== 1 ? ` x2="${x2}"` : ''}${y2 ? ` y2="${y2}"` : ''}>${stops(s)}</linearGradient>`),
    /** user-space radial gradient (extra: e.g. a gradientTransform) */
    rad: (k, cx, cy, r, s, extra = '') => S.def(k, (id) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"${extra}>${stops(s)}</radialGradient>`),
    /** reusable soft glow (bounding-box radial) */
    gl: (c, a = 1, mid = 0.3) => S.def(`g${c.slice(1)}${Math.round(a * 100)}${Math.round(mid * 100)}`, (id) => `<radialGradient id="${id}">${stops([[0, c, a], [mid, c, a * 0.4], [1, c, 0]])}</radialGradient>`),
    blur: (sd) => S.def(`b${String(sd).replace('.', '_')}`, (id) => `<filter id="${id}" x="-.5" y="-.5" width="2" height="2"><feGaussianBlur stdDeviation="${sd}"/></filter>`),
    p: (d, attrs = '') => out.push(`<path d="${d}"${attrs}/>`),
    /** fine texture fill: coordinates rounded to whole units */
    ft: (d, fill, op = 1, extra = '') => S.f(minPath(d, 0), fill, op, extra),
    f: (d, fill, op = 1, extra = '') => out.push(`<path d="${d}" fill="${fill[0] === '#' ? hexA(fill, op) : fill}"${op < 1 && fill[0] !== '#' ? ` opacity="${o2(op)}"` : ''}${extra}/>`),
    /** fine texture stroke: coordinates rounded to whole units */
    t: (d, stroke, w, op = 1, extra = '') => S.s(minPath(d, 0), stroke, w, op, extra),
    s: (d, stroke, w, op = 1, extra = '') => out.push(`<path d="${d}" fill="none" stroke="${stroke[0] === '#' ? hexA(stroke, op) : stroke}" stroke-width="${n(w)}"${op < 1 && stroke[0] !== '#' ? ` opacity="${o2(op)}"` : ''}${extra}/>`),
    rect: (x, y, w, h, fill, op = 1, extra = '') => out.push(`<rect${x ? ` x="${n(x)}"` : ''}${y ? ` y="${n(y)}"` : ''} width="${n(w)}" height="${n(h)}" fill="${fill[0] === '#' ? hexA(fill, op) : fill}"${op < 1 && fill[0] !== '#' ? ` opacity="${o2(op)}"` : ''}${extra}/>`),
    glow: (x, y, rx, ry, c, a = 1, mid = 0.3, extra = '') => out.push(`<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" fill="${S.gl(c, a, mid)}"${extra}/>`),
    /** a light source: soft halo, inner glow and a hot core */
    lamp(x, y, r, c = C.warm, a = 1, core = C.tung) {
      S.glow(x, y, r * 6, r * 6, c, 0.28 * a, 0.18);
      S.glow(x, y, r * 2.2, r * 2.2, c, 0.75 * a, 0.35);
      out.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${hexA(core, Math.min(1, 0.95 * a))}"/>`);
    },
    /** group of shapes (no fills) kept in <defs> for silhouettes and rim masks */
    grp(k, inner) { defs.push(`<g id="${I(k)}" stroke-width="0">${inner}</g>`); return k; },
    use: (k, fill, extra = '') => out.push(`<use href="#${I(k)}" fill="${fill}" stroke="${fill}"${extra}/>`),
    /** rim light: the group minus a copy shifted by (dx, dy), filled with `fill` */
    rim(k, dx, dy, fill, op = 1, sd = 0) {
      const m = `${k}m${out.length}`;
      // the subtracting copy is dilated a little so anti-aliased edges parallel to the shift leave no halo
      const ex = (v) => (v > 0.05 ? v + 0.5 : v < -0.05 ? v - 0.5 : 0);
      const fl = sd ? S.blur(sd) : S.def('dil', (id) => `<filter id="${id}" filterUnits="userSpaceOnUse" x="-20" y="-20" width="680" height="400"><feMorphology operator="dilate" radius=".5"/></filter>`);
      defs.push(`<mask id="${I(m)}"><use href="#${I(k)}" fill="#fff" stroke="#fff"/><use href="#${I(k)}" fill="#000" stroke="#000" transform="translate(${n(ex(dx))} ${n(ex(dy))})" filter="${fl}"/></mask>`);
      out.push(`<rect width="${W}" height="${H}" fill="${fill}" mask="${U(m)}"${op < 1 ? ` opacity="${o2(op)}"` : ''}/>`);
    },
    /** rain streaks inside a box; stroke may be a gradient url so only backlit drops show */
    rain(R, count, x0, y0, x1, y1, slant, l0, l1, stroke, w, op = 1) {
      let d = '';
      for (let i = 0; i < count; i++) {
        const x = R.r(x0, x1), y = R.r(y0, y1), l = R.r(l0, l1);
        d += `M${Math.round(x)} ${Math.round(y)}l${Math.round(slant * l)} ${Math.round(l)}`;
      }
      S.s(d, stroke, w, op);
    },
    /** dust motes / embers: dots inside a box */
    motes(R, count, x0, y0, x1, y1, r0, r1, fill, op = 1) {
      let d = '';
      for (let i = 0; i < count; i++) {
        const x = R.r(x0, x1), y = R.r(y0, y1), r = R.r(r0, r1);
        d += P`M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
      }
      S.f(d, fill, op);
    },
    finish(width, height) {
      // film grain, mood washes and the vignette sit over every scene
      const g = S.def('grain', (id) => `<filter id="${id}" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="2" seed="${level % 97}" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .9 0 0 0 0 .87 0 0 0 0 .84 0 0 0 1.3 -.6"/></filter>`);
      if (mood === 'raid') {
        out.push(`<rect width="${W}" height="${H}" fill="${S.rad('rdA', 40, 330, 420, [[0, C.ember, 0.55], [0.45, C.crimson, 0.22], [1, C.crimson, 0]])}"/>`);
        out.push(`<rect width="${W}" height="${H}" fill="${S.rad('rdB', 620, 300, 380, [[0, '#5d7bd6', 0.42], [0.5, '#2c3f86', 0.16], [1, '#2c3f86', 0]])}"/>`);
        out.push(`<rect width="${W}" height="${H}" fill="${S.lin('rdS', 0, 0, W, 0, [[0, C.ember, 0], [0.12, C.ember, 0.14], [0.3, C.ember, 0], [0.7, '#8fa4ff', 0], [0.9, '#8fa4ff', 0.1], [1, '#8fa4ff', 0]])}"/>`);
      } else if (mood === 'dawn') {
        out.push(`<rect width="${W}" height="${H}" fill="${S.lin('dw', 0, 0, 0, H, [[0, '#3c3a44', 0.38], [0.55, '#c9a596', 0.2], [1, C.parch, 0.08]])}"/>`);
      }
      out.push(`<rect width="${W}" height="${H}" filter="${g}" opacity=".16"/>`);
      out.push(`<rect width="${W}" height="${H}" fill="${S.rad('vg', 320, 175, 390, [[0.5, '#000', 0], [0.82, '#000', 0.45], [1, '#000', 0.85]])}"/>`);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" stroke-linecap="round" stroke-linejoin="round"><defs>${defs.join('')}</defs>${out.join('')}</svg>`;
      return svg.replace(/ d="([^"]+)"/g, (m, d) => ` d="${minPath(d)}"`);
    }
  };
  return S;
}

// ───────────────────────────── 1 · Back Alley ─────────────────────────────
function backAlley(S, R) {
  const VX = 392, VY = 196, CH = 1.6;
  const pr = camera(VX, VY, 300, CH);
  const XL = -2.2, XR = 2.0, ZM = 14; // alley walls, alley mouth
  const [mL] = pr(XL, 0, ZM), [mR, mY] = pr(XR, 0, ZM);

  // ── the street beyond the mouth: the key light of the whole scene ──
  S.rect(0, 0, W, H, S.lin('sky', 0, 0, 0, 240, [[0, '#050505'], [0.3, '#0e0e0e'], [0.62, '#181716'], [1, '#2e2b29']]));
  // far facade across the street
  const fz = 24, [, fTop] = pr(0, 12, fz), [, fBot] = pr(0, 0, fz);
  S.f(P`M300 ${fTop}H${500}V${fBot}H300Z`, S.lin('fac', 0, fTop, 0, fBot, [[0, '#0c0c0c'], [0.6, '#151414'], [1, '#2a2826']]));
  const wins = ['', ''];
  for (let r = 0; r < 4; r++) for (let c = -6; c < 6; c++) {
    if (R.p(0.4)) continue;
    const x = c * 1.3 + 0.2, y = 3.2 + r * 2.3, [a, b] = pr(x, y + 1.1, fz), [cc, d] = pr(x + 0.55, y, fz);
    wins[R.p(0.25) ? 1 : 0] += P`M${a} ${b}H${cc}V${d}H${a}Z`;
  }
  S.f(wins[0], C.ember, 0.16);
  S.f(wins[1], C.warm, 0.3);
  // neon blade sign: the source of all that red
  {
    const [x0, y0] = pr(0.25, 8.4, fz - 1), [x1, y1] = pr(1.05, 3.4, fz - 1);
    S.glow((x0 + x1) / 2, (y0 + y1) / 2, 120, 150, C.ember, 0.72, 0.45);
    S.f(P`M${x0} ${y0}H${x1}V${y1}H${x0}Z`, '#141414');
    S.s(P`M${x0 + 1} ${y0 + 1}H${x1 - 1}V${y1 - 1}H${x0 + 1}Z`, C.ember, 1.4);
    let d = '';
    for (let i = 0; i < 4; i++) { const cy = y0 + 9 + i * ((y1 - y0 - 16) / 3); d += P`M${x0 + 3} ${cy}H${x1 - 3}`; }
    S.s(d, C.hot, 1.6, 0.95);
    S.glow((x0 + x1) / 2, (y0 + y1) / 2, 18, 40, C.hot, 0.5, 0.2);
  }
  // far street, wet and glowing
  S.f(P`M300 ${fBot}H500V${mY + 2}H300Z`, S.lin('st', 0, fBot, 0, mY, [[0, '#8a847c'], [1, '#4a4642']]));
  // car parked across the street
  {
    const [cx0, cy0] = pr(-3.4, 0, 19), [cx1] = pr(1.2, 0, 19), w = cx1 - cx0, k = w / 70;
    const X = (u) => cx0 + u * k, Y = (v) => cy0 - v * k;
    S.f(P`M${X(0)} ${Y(4)}C${X(0)} ${Y(9)} ${X(4)} ${Y(11)} ${X(10)} ${Y(11.5)}L${X(18)} ${Y(12)}C${X(22)} ${Y(19)} ${X(27)} ${Y(21)} ${X(36)} ${Y(21)}C${X(46)} ${Y(21)} ${X(50)} ${Y(18)} ${X(54)} ${Y(12.5)}C${X(64)} ${Y(12)} ${X(70)} ${Y(9)} ${X(70)} ${Y(4)}L${X(70)} ${Y(2)}H${X(0)}Z`, '#0e0e0e');
    S.f(P`M${X(57)} ${Y(9)}h${2.2 * k}v${-2 * k}h${-2.2 * k}Z`, C.ember);
    S.glow(X(58), Y(8), 10, 5, C.ember, 0.7);
  }
  // a man waiting at the mouth of the alley, backlit
  const fig = (() => {
    const [fx, fy] = pr(0.15, 0, 12.5), s = (fy - pr(0.15, 1.85, 12.5)[1]) / 100;
    const X = (u) => fx + u * s, Y = (v) => fy - v * s;
    return P`M${X(-9)} ${Y(0)}L${X(-11)} ${Y(30)}C${X(-17)} ${Y(32)} ${X(-19)} ${Y(50)} ${X(-17)} ${Y(66)}C${X(-16)} ${Y(74)} ${X(-12)} ${Y(78)} ${X(-6)} ${Y(80)}L${X(-5)} ${Y(84)}C${X(-7)} ${Y(86)} ${X(-7)} ${Y(91)} ${X(-5)} ${Y(92)}L${X(-13)} ${Y(92.5)}C${X(-14)} ${Y(94)} ${X(-10)} ${Y(95)} ${X(-6)} ${Y(95)}C${X(-5)} ${Y(100)} ${X(5)} ${Y(100)} ${X(6)} ${Y(95)}C${X(10)} ${Y(95)} ${X(14)} ${Y(94)} ${X(13)} ${Y(92.5)}L${X(5)} ${Y(92)}C${X(7)} ${Y(91)} ${X(7)} ${Y(86)} ${X(5)} ${Y(84)}L${X(6)} ${Y(80)}C${X(12)} ${Y(78)} ${X(16)} ${Y(74)} ${X(17)} ${Y(66)}C${X(19)} ${Y(50)} ${X(18)} ${Y(32)} ${X(12)} ${Y(30)}L${X(10)} ${Y(0)}H${X(2)}L${X(1)} ${Y(26)}H${X(-1)}L${X(-2)} ${Y(0)}Z`;
  })();
  S.grp('fig', `<path d="${fig}"/>`);
  S.use('fig', '#040404');
  S.rim('fig', -0.9, 0.5, C.bone, 0.9);
  S.rim('fig', 0.9, 0.5, C.ember, 0.7);
  // haze at the mouth
  S.glow((mL + mR) / 2, 190, 140, 110, C.ember, 0.2, 0.3);

  // ── ground: wet cobbles ──
  const [gLx, gLy] = pr(XL, 0, 2.9), [gRx, gRy] = pr(XR, 0, 2.9);
  const ground = P`M${mL} ${mY}H${mR}L${gRx} ${gRy}L${W} ${H}H0V${H}L${gLx} ${gLy}Z`;
  S.f(ground, S.lin('gr', 0, mY, 0, H, [[0, '#2c2c2c'], [0.25, '#121212'], [1, '#040404']]));
  // reflection of the bright mouth, broken by puddles
  S.f(P`M${mL + 2} ${mY}H${mR - 2}L${mR + 26} ${H}H${mL - 30}Z`, S.lin('rf', 0, mY, 0, H, [[0, C.bone, 0.4], [0.35, C.mist, 0.22], [1, C.mist, 0]]));
  // the neon blade's red streak in the wet stones
  { const [nx] = pr(0.65, 0, fz - 1); S.glow(nx, mY + 26, 44, 26, C.ember, 0.4); S.f(P`M${nx - 3} ${mY + 2}h6l9 ${H - mY}h-24Z`, S.lin('nrf', 0, mY, 0, H, [[0, C.ember, 0.75], [0.5, C.crimson, 0.3], [1, C.crimson, 0]]), 1, ` filter="${S.blur(2)}"`); }
  // the waiting man's shadow and reflection
  S.f(P`M${VX - 1} ${mY + 4}L${VX + 4} ${mY + 4}L${VX + 22} ${H}H${VX - 24}Z`, '#060606', 0.85);
  // dry cobbles break the mirror into puddles
  let dry = '';
  for (let i = 0; i < 46; i++) {
    const z = 2.6 + Math.pow(R.f(), 1.4) * 10, x = R.r(XL + 0.2, XR - 0.2), w = R.r(0.3, 0.9), [a, b] = pr(x, 0, z);
    const rx = 300 * w / z, ry = rx * R.r(0.08, 0.16);
    dry += P`M${a - rx} ${b}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;
  }
  S.ft(dry, '#080808', 0.6);
  // cobble glints catching the red light
  let cob = '';
  for (let z = 2.4, row = 0; z < 12; z *= 1.08, row++) {
    for (let x = XL + 0.1 + (row % 2) * 0.09; x < XR - 0.1; x += 0.2) {
      if (R.p(0.6) || Math.abs(x + 0.1) > 1.2 && R.p(0.5)) continue;
      const [a, b] = pr(x, 0, z), [c] = pr(x + R.r(0.06, 0.12), 0, z);
      cob += P`M${a} ${b}q${(c - a) / 2} ${-4 / z} ${c - a} 0`;
    }
  }
  S.t(cob, S.rad('cg', VX, mY - 10, 230, [[0, C.tung, 0.55], [0.2, C.bone, 0.36], [0.6, C.mist, 0.12], [1, C.mist, 0]]), 0.9);

  // ── manhole and steam ──
  {
    const z = 3.7, x = -0.5, [cx, cy] = pr(x, 0, z), rx = 300 * 0.38 / z, ry = (pr(x, 0, z - 0.38)[1] - pr(x, 0, z + 0.38)[1]) / 2;
    S.add(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="#050303" stroke="${hexA(C.mist, 0.45)}" stroke-width="1"/>`);
    let gd = '';
    for (let i = -3; i <= 3; i++) gd += P`M${cx + i * rx / 4.2 - 2} ${cy - ry * Math.sqrt(1 - (i / 4.2) ** 2) + 1}l4 ${2 * ry * Math.sqrt(1 - (i / 4.2) ** 2) - 2}`;
    S.s(gd, C.ash, 1.2, 0.7);
  }

  // ── left wall with the fire escape ──
  const wallL = P`M0 0H${mL}V${mY}L${gLx} ${gLy}H0Z`;
  S.f(wallL, S.lin('wl', 0, 0, mL, 0, [[0, '#050505'], [0.45, '#0e0e0e'], [0.78, '#262524'], [1, '#4a4744']]));
  S.f(wallL, S.rad('wlh', mL, 150, 170, [[0, C.crimson, 0.18], [1, C.crimson, 0]]));
  // mortar courses and joints (dark lines that only read where the wall is lit)
  let br = '';
  const zTop = (h) => Math.max(2, (300 * (h - CH)) / 205); // where a course leaves the top of the frame
  for (let h = 0.25; h < 9; h += 0.25) br += line(pr, [XL, h, zTop(h)], [XL, h, ZM]);
  for (let h = 0.25, row = 0; h < 6.5; h += 0.25, row++) for (let z = Math.max(5.2, zTop(h + 0.25)) + (row % 2) * 0.13; z < ZM; z += 0.5 * z / 7) if (R.p(0.8)) br += line(pr, [XL, h, z], [XL, h + 0.25, z]);
  S.t(br, '#040404', 0.8, 0.75);
  // a few bricks catching light
  let bl = '';
  for (let i = 0; i < 90; i++) {
    const z = R.r(6, ZM), h = Math.floor(R.r(0, 30)) * 0.25 + 0.04;
    bl += line(pr, [XL, h, z], [XL, h, z + 0.2 * z / 4]);
  }
  S.t(bl, S.lin('bls', 160, 0, mL, 0, [[0, C.bone, 0], [1, C.bone, 0.3]]), 0.9);
  // windows
  for (const [z0, z1, h0, h1, lit] of [[4.6, 5.9, 3.9, 5.6, 0], [8.4, 9.4, 3.9, 5.6, 1], [11.2, 11.9, 3.9, 5.6, 0]]) {
    S.f(poly(pr, [[XL, h1, z0], [XL, h1, z1], [XL, h0, z1], [XL, h0, z0]]), lit ? S.lb('lw', [[0, '#7a6448'], [1, '#221d18']]) : '#020202');
    if (lit) S.f(poly(pr, [[XL, h1, z0 + 0.1], [XL, h1, z0 + 0.45], [XL, h0 + 0.5, z0 + 0.3], [XL, h0, z0 + 0.1]]), '#0d0d0d');
    else S.f(poly(pr, [[XL, h1, z1 - (z1 - z0) * 0.45], [XL, h1, z1], [XL, h0, z1], [XL, h0 + (h1 - h0) * 0.3, z1 - (z1 - z0) * 0.25]]), C.mist, 0.1);
    S.s(line(pr, [XL, (h0 + h1) / 2, z0], [XL, (h0 + h1) / 2, z1]) + line(pr, [XL, h0, (z0 + z1) / 2], [XL, h1, (z0 + z1) / 2]), '#040404', 1.6);
    S.s(line(pr, [XL, h0 - 0.05, z0 - 0.05], [XL, h0 - 0.05, z1 + 0.05]), S.lin('sill', 0, 0, mL, 0, [[0, C.bone, 0], [1, C.bone, 0.6]]), 1.4);
  }
  // fire escape: railings, platform, stairs, ladder
  const fx = XL + 0.95;
  let fe = '';
  const L3 = (a, b) => { fe += line(pr, a, b); };
  for (const [h, z0, z1] of [[3.2, 3.4, 9.2], [6.5, 4.6, 12.4]]) {
    L3([fx, h, z0], [fx, h, z1]); L3([fx, h - 0.1, z0], [fx, h - 0.1, z1]);
    L3([fx, h + 1, z0], [fx, h + 1, z1]); L3([fx, h + 0.5, z0], [fx, h + 0.5, z1]);
    for (let z = z0; z <= z1 + 0.01; z += 0.38) L3([fx, h, z], [fx, h + 1, z]);
    L3([XL, h, z0], [fx, h, z0]); L3([XL, h + 1, z0], [fx, h + 1, z0]); L3([fx, h + 1, z0], [fx, h, z0]);
    L3([XL, h, z1], [fx, h, z1]); L3([XL, h + 1, z1], [fx, h + 1, z1]);
    for (let z = z0 + 0.3; z < z1; z += 0.3) L3([XL, h - 0.1, z], [fx, h - 0.1, z]);
  }
  {
    const a = [fx - 0.1, 3.2, 8.8], b = [fx - 0.1, 6.5, 5.2], a2 = [XL + 0.15, 3.2, 8.8], b2 = [XL + 0.15, 6.5, 5.2];
    L3(a, b); L3(a2, b2); L3([a[0], a[1] + 0.9, a[2]], [b[0], b[1] + 0.9, b[2]]);
    for (let t = 0.06; t < 1; t += 0.065) L3([a[0], lerp(a[1], b[1], t), lerp(a[2], b[2], t)], [a2[0], lerp(a2[1], b2[1], t), lerp(a2[2], b2[2], t)]);
  }
  for (const z of [4.0, 4.45]) L3([fx, 3.2, z], [fx, 0.85, z]);
  for (let h = 1.05; h < 3.2; h += 0.3) L3([fx, h, 4.0], [fx, h, 4.45]);
  // the deck seen from below: solid dark plates
  let deck = '';
  for (const [h, z0, z1] of [[3.2, 3.4, 9.2], [6.5, 4.6, 12.4]]) deck += poly(pr, [[XL, h - 0.1, z0], [fx, h - 0.1, z0], [fx, h - 0.1, z1], [XL, h - 0.1, z1]]);
  S.f(deck, '#040404', 0.55);
  S.grp('fe', `<path d="${fe}" fill="none" stroke-width="1.7"/>`);
  S.use('fe', '#030303');
  const rimL = S.rad('rimL', mL + 20, 175, 330, [[0, C.tung], [0.12, C.bone], [0.35, C.mist], [0.7, C.ash, 0.6], [1, C.ash, 0.15]]);
  S.rim('fe', -0.8, 0.5, rimL, 0.9);

  // ── right wall: door, caged bulb ──
  const [gR2x, gR2y] = pr(XR, 0, 2);
  const wallR = P`M${mR} 0H${W}V${gR2y}H${gR2x}L${mR} ${mY}Z`;
  S.f(wallR, S.lin('wr', W, 0, mR, 0, [[0, '#020202'], [0.6, '#0a0a0a'], [1, '#2e2d2c']]));
  const DZ = 6.0, bulb = pr(XR - 0.22, 2.8, DZ + 0.6);
  S.f(wallR, S.rad('wpool', bulb[0], bulb[1] + 14, 130, [[0, C.warm, 0.42], [0.3, C.amber, 0.17], [1, C.amber, 0]]));
  let rb = '';
  for (let h = 0.25; h < 6; h += 0.25) rb += line(pr, [XR, h, Math.max(3, (300 * (h - CH)) / 205)], [XR, h, ZM]);
  S.t(rb, '#040404', 0.8, 0.7);
  // steel door in a recess, a thread of light under it
  S.f(poly(pr, [[XR, 2.35, DZ - 0.1], [XR, 2.35, DZ + 1.3], [XR, 0, DZ + 1.3], [XR, 0, DZ - 0.1]]), '#060606');
  S.f(poly(pr, [[XR - 0.02, 2.25, DZ + 0.05], [XR - 0.02, 2.25, DZ + 1.2], [XR - 0.02, 0, DZ + 1.2], [XR - 0.02, 0, DZ + 0.05]]), S.lb('door', [[0, '#5a4c3e'], [0.3, '#1a1918'], [1, '#070707']]));
  S.s(line(pr, [XR - 0.02, 2.25, DZ + 0.05], [XR - 0.02, 0.05, DZ + 0.05]), C.warm, 1, 0.4);
  S.s(line(pr, [XR, 0.03, DZ + 0.1], [XR, 0.03, DZ + 1.15]), C.tung, 1.4, 0.9);
  // light cone and pool under the bulb
  const [, poolY] = pr(0, 0, DZ + 0.4);
  S.f(P`M${bulb[0] - 3} ${bulb[1] + 3}L${bulb[0] + 4} ${bulb[1] + 3}L${bulb[0] + 30} ${poolY + 8}L${bulb[0] - 90} ${poolY + 4}Z`, S.lin('cone', 0, bulb[1], 0, poolY + 8, [[0, C.warm, 0.3], [0.55, C.amber, 0.09], [1, C.amber, 0]]));
  S.glow(bulb[0] - 22, poolY + 2, 80, 11, C.warm, 0.45, 0.25);
  // bracket, bulb and its wire cage
  S.s(P`M${bulb[0] + 10} ${bulb[1] - 7}h-9v4`, '#111111', 2.2);
  S.lamp(bulb[0], bulb[1], 3, C.warm, 1);
  S.s(P`M${bulb[0] - 5} ${bulb[1] - 3}C${bulb[0] - 6} ${bulb[1] + 7} ${bulb[0] + 6} ${bulb[1] + 7} ${bulb[0] + 5} ${bulb[1] - 3}M${bulb[0]} ${bulb[1] - 4}V${bulb[1] + 6}M${bulb[0] - 5.5} ${bulb[1] + 2}H${bulb[0] + 5.5}`, '#191919', 0.9);

  // ── dumpster under the fire escape: red rim from the street, warm side from the bulb ──
  const dz0 = 5.3, dz1 = 7.1, dx0 = XL + 0.05, dx1 = XL + 1.08, dh = 1.15, lh = 0.07;
  const front = poly(pr, [[dx0, 0.16, dz0], [dx1, 0.16, dz0], [dx1 + 0.04, dh, dz0], [dx0, dh, dz0]]);
  const side = poly(pr, [[dx1, 0.16, dz0], [dx1 + 0.04, dh, dz0], [dx1 + 0.04, dh, dz1], [dx1, 0.16, dz1]]);
  const lid = poly(pr, [[dx0, dh, dz1], [dx1 + 0.06, dh, dz1], [dx1 + 0.06, dh + lh, dz0 - 0.06], [dx0, dh + lh, dz0 - 0.06]]);
  const wheels = [[dx0 + 0.15, dz0 + 0.12], [dx1 - 0.12, dz0 + 0.12], [dx1 - 0.12, dz1 - 0.15]].map(([x, z]) => { const [a, b] = pr(x, 0.08, z), r = 0.08 * 300 / z; return P`M${a - r} ${b}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; }).join('');
  S.glow(pr(dx1, 0, (dz0 + dz1) / 2)[0] - 20, pr(0, 0, dz0)[1] - 2, 60, 6, '#000000', 0.9, 0.5);
  S.grp('dm', `<path d="${front + side + lid + wheels}"/>`);
  S.use('dm', '#040404');
  S.f(front, S.lb('dfr', [[0, '#111111'], [1, '#040404']]));
  S.f(side, S.lin('dside', pr(dx1, 0, dz0)[0], 0, pr(dx1, 0, dz1)[0], 0, [[0, '#0f0f0f'], [0.6, '#302e2c'], [1, '#4a4642']]));
  S.f(lid, S.lin('dlid', 0, pr(0, dh, dz1)[1], 0, pr(0, dh + lh, dz0)[1], [[0, '#5e5a55'], [0.5, '#222222'], [1, '#0b0b0b']]));
  let rib = '';
  for (const t of [0.3, 0.65]) rib += line(pr, [lerp(dx0, dx1, t), 0.22, dz0], [lerp(dx0, dx1, t), dh - 0.06, dz0]);
  rib += line(pr, [dx0, dh - 0.14, dz0], [dx1, dh - 0.14, dz0]);
  for (const t of [0.3, 0.65]) rib += line(pr, [dx1 + 0.02, 0.22, lerp(dz0, dz1, t)], [dx1 + 0.03, dh - 0.06, lerp(dz0, dz1, t)]);
  S.s(rib, '#000', 1.5, 0.75);
  S.rim('dm', -0.9, 0.5, S.rad('rimD', mL + 20, 180, 140, [[0, C.tung], [0.3, C.bone], [1, C.mist, 0.4]]), 0.9);

  // trash bags under the bulb
  const blob = (x, z, w, h) => {
    const [a, b] = pr(x, 0, z), s2 = 300 / z, ww = w * s2, hh = h * s2;
    return P`M${a - ww} ${b}C${a - ww * 1.15} ${b - hh * 0.7} ${a - ww * 0.5} ${b - hh * 1.05} ${a - ww * 0.05} ${b - hh}C${a + ww * 0.1} ${b - hh * 1.25} ${a + ww * 0.35} ${b - hh * 1.2} ${a + ww * 0.3} ${b - hh * 0.95}C${a + ww * 0.9} ${b - hh * 0.9} ${a + ww * 1.2} ${b - hh * 0.4} ${a + ww} ${b}Z`;
  };
  S.grp('bg', `<path d="${blob(1.55, 5.7, 0.3, 0.5) + blob(1.2, 5.5, 0.26, 0.36) + blob(1.75, 5.2, 0.2, 0.3)}"/>`);
  S.use('bg', '#040404');
  S.rim('bg', 0.4, 1, C.warm, 0.6);
  S.rim('bg', -0.8, 0.2, C.mist, 0.4);

  // steam rising from the manhole, backlit by the street
  {
    const [sx, sy] = pr(-0.5, 0, 3.7);
    let d = '';
    const puff = (t, k) => { const y = sy - 6 - t * 190, x = sx + Math.sin(t * 7 + k) * 9 + t * t * 40, rx = 10 + t * 46, ry = 7 + t * 20; return P`M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`; };
    const g = S.lin('stm', 0, sy, 0, sy - 210, [[0, C.parch, 0.24], [0.3, C.bone, 0.2], [0.65, C.mist, 0.1], [1, C.mist, 0]]);
    for (const [k, t0] of [[0, 0], [2, 0.08], [4, 0.04]]) {
      let d = '';
      for (let t = t0; t < 1; t += 0.13) d += puff(t, k);
      S.f(d, g, 1, ` filter="${S.blur(6)}"`);
    }
  }

  // ── foreground: a pallet leaning on the right wall, light through its slats ──
  {
    const xb = 1.45, xt = 1.97, ht = 1.7, X = (h) => lerp(xb, xt, h / ht);
    let d = '';
    for (const [z, w, t] of [[2.9, 0.16, 1], [3.1, 0.13, 0.93], [3.28, 0.17, 1.04], [3.5, 0.12, 0.88], [3.66, 0.15, 0.97]]) d += poly(pr, [[X(0), 0, z], [X(0), 0, z + w], [X(ht * t), ht * t, z + w + 0.04], [X(ht * t), ht * t, z + 0.04]]);
    S.grp('pl', `<path d="${d}"/>`);
    S.use('pl', '#030303');
    S.rim('pl', -0.7, 0.8, S.rad('rimP', bulb[0], bulb[1], 220, [[0, C.warm], [1, C.amber, 0.25]]), 0.6);
  }

  // cables strung across the alley
  let cab = '';
  for (const [z, h0, h1, sag] of [[6.5, 8.2, 7.6, 18], [9.5, 7.4, 7.9, 14], [12.5, 8.6, 8.1, 9]]) {
    const [a, b] = pr(XL, h0, z), [c, d] = pr(XR, h1, z);
    cab += P`M${a} ${b}Q${(a + c) / 2} ${(b + d) / 2 + sag * 2} ${c} ${d}`;
  }
  S.s(cab, '#030303', 1.6);
  // rain: only visible where it crosses light
  S.rain(R, 96, 0, -20, W, H, -0.12, 10, 26, S.rad('rn', VX, 170, 260, [[0, C.hot, 0.7], [0.3, C.ember, 0.4], [0.6, C.mist, 0.2], [1, C.mist, 0.06]]), 0.9);
  S.rain(R, 40, bulb[0] - 90, bulb[1] - 40, bulb[0] + 70, 300, -0.12, 8, 18, C.warm, 0.8, 0.35);
}

// ───────────────────────────── shared props ─────────────────────────────
/** Bentwood chair: seat at 0.46 m, backrest on side `back` ('n' toward camera, 'f', 'l', 'r'). Returns path data. */
function chairD(pr, cx, cz, back, sz = 0.42) {
  const h = sz / 2, sh = 0.46, bh = 0.98;
  const c = [[cx - h, cz - h], [cx + h, cz - h], [cx + h, cz + h], [cx - h, cz + h]];
  const z = (p) => p[1], x = (p) => p[0];
  let d = poly(pr, c.map((p) => [x(p), sh, z(p)])); // seat
  d += poly(pr, c.map((p) => [x(p), sh - 0.04, z(p)]));
  const legs = c.map((p) => [x(p) + (x(p) < cx ? 0.03 : -0.03), z(p) + (z(p) < cz ? 0.03 : -0.03)]);
  let st = '';
  for (const [lx, lz] of legs) st += line(pr, [lx, sh, lz], [lx + (lx < cx ? -0.03 : 0.03), 0, lz + (lz < cz ? -0.03 : 0.03)]);
  const bk = { n: [c[0], c[1]], f: [c[3], c[2]], l: [c[0], c[3]], r: [c[1], c[2]] }[back];
  const [p0, p1] = bk;
  st += line(pr, [x(p0), sh, z(p0)], [x(p0), bh, z(p0)]) + line(pr, [x(p1), sh, z(p1)], [x(p1), bh, z(p1)]);
  // curved top rail and a cross rail
  const [a0, a1] = pr(x(p0), bh, z(p0)), [b0, b1] = pr(x(p1), bh, z(p1)), [m0, m1] = pr((x(p0) + x(p1)) / 2, bh + 0.08, (z(p0) + z(p1)) / 2);
  st += P`M${a0} ${a1}Q${2 * m0 - (a0 + b0) / 2} ${2 * m1 - (a1 + b1) / 2} ${b0} ${b1}`;
  st += line(pr, [x(p0), 0.72, z(p0)], [x(p1), 0.72, z(p1)]);
  return { fill: d, stroke: st };
}
/** Stacked wooden crates (boxes) against a wall: list of [x0, x1, y0, y1, z0, z1]. Returns path data for faces. */
function boxD(pr, x0, x1, y0, y1, z0, z1, camX = 0, camY = 1.5) {
  let d = poly(pr, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]]); // front
  if (x1 < camX) d += poly(pr, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]]); // right side visible
  if (x0 > camX) d += poly(pr, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]); // left side visible
  if (y1 < camY) d += poly(pr, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]); // top visible
  return d;
}

/** Seated or standing man in a fedora, head and torso, facing us. (x, y) = bottom centre, sc = px per cm. */
function manD(x, y, sc) {
  const X = (u) => n(x + u * sc), Y = (v) => n(y - v * sc);
  const pts = [[-28, -30], 'L', [-27, 0], 'C', [-27, 18], [-27, 32], [-22, 38], 'C', [-18, 43], [-11, 46], [-7, 48], 'L', [-6, 55], 'C', [-9, 57], [-10, 63], [-9, 70],
    'L', [-19, 72], 'C', [-23, 73], [-22, 76], [-17, 76.5], 'L', [-11, 77], 'C', [-11, 83], [-10, 88], [-8, 90], 'C', [-4, 88], [4, 88], [8, 90],
    'C', [10, 88], [11, 83], [11, 77], 'L', [17, 76.5], 'C', [22, 76], [23, 73], [19, 72], 'L', [9, 70], 'C', [10, 63], [9, 57], [6, 55],
    'L', [7, 48], 'C', [11, 46], [18, 43], [22, 38], 'C', [27, 32], [27, 18], [27, 0], 'L', [28, -30]];
  return 'M' + pts.map((p) => (typeof p === 'string' ? p : X(p[0]) + ' ' + Y(p[1]))).join(' ') + 'Z';
}

/** Man in a fedora seated on a stool in profile, leaning an elbow on a counter. (x, y) = seat, sc = px per cm,
 *  dir = -1 faces left, 1 faces right. */
function seatedD(x, y, sc, dir = -1) {
  const X = (u) => n(x - u * sc * dir), Y = (v) => n(y - v * sc);
  const seq = [['M', -14, -2], ['C', -16, 20, -14, 44, -10, 56], ['C', -8, 61, -5, 63, -4, 64], ['C', -6, 68, -7, 72, -6, 76], ['L', -12, 78], ['C', -13, 79.5, -12, 80.5, -9, 80.5],
    ['L', -7, 81], ['C', -7, 87, -6, 91, -3, 92], ['C', 0, 90.5, 3, 90.5, 5, 92], ['C', 7, 90, 8, 86, 8, 81], ['L', 15, 80], ['C', 17, 79.5, 17, 78, 14, 77.5], ['L', 9, 77],
    ['L', 10.5, 72.5], ['L', 8.5, 71], ['C', 9, 69, 8.5, 67, 7, 66], ['C', 5, 64, 3, 63, 2, 62], ['C', 8, 60, 12, 56, 14, 50], ['L', 26, 40], ['C', 30, 39, 36, 40, 38, 38],
    ['C', 36, 35, 30, 35, 26, 35], ['L', 14, 36], ['C', 14, 28, 14, 20, 14, 12], ['L', 34, 10], ['C', 38, 9, 39, 5, 37, 2], ['L', 31, -40], ['L', 42, -44], ['C', 44, -45, 44, -48, 41, -48],
    ['L', 28, -48], ['L', 27, -42], ['L', 30, 2], ['L', 10, -2], ['Z']];
  return seq.map(([c, ...v]) => c + v.map((t, i) => (i % 2 ? Y(t) : X(t))).join(' ')).join('');
}

// ───────────────────────────── 2 · Basement Room ─────────────────────────────
function basement(S, R) {
  const CH = 1.5, F = 320, pr = camera(310, 168, F, CH);
  const XL = -2.8, XR = 3.0, ZB = 6.4, HC = 2.65;
  const q = (pts) => poly(pr, pts);
  // room shell
  const [bl, bt] = pr(XL, HC, ZB), [br, bb] = pr(XR, 0, ZB);
  S.rect(0, 0, W, H, '#050505');
  // floor
  S.f(polyXY([[bl, bb], [br, bb], [pr(XR, 0, 1.2)[0], pr(XR, 0, 1.2)[1]], [pr(XL, 0, 1.2)[0], pr(XL, 0, 1.2)[1]]]), S.lin('fl', 0, bb, 0, H, [[0, '#181818'], [0.4, '#0b0b0b'], [1, '#030303']]));
  // ceiling
  S.f(polyXY([[bl, bt], [br, bt], [pr(XR, HC, 1.2)[0], pr(XR, HC, 1.2)[1]], [pr(XL, HC, 1.2)[0], pr(XL, HC, 1.2)[1]]]), S.lin('cl', 0, 0, 0, bt, [[0, '#020202'], [1, '#0e0e0e']]));
  // back wall: cinder blocks
  S.f(P`M${bl} ${bt}H${br}V${bb}H${bl}Z`, S.rad('bw', 312, 150, 190, [[0, '#4e463d'], [0.35, '#222120'], [1, '#090909']]));
  let blk = '';
  for (let h = 0.2; h < HC; h += 0.2) blk += line(pr, [XL, h, ZB], [XR, h, ZB]);
  for (let h = 0, r = 0; h < HC - 0.1; h += 0.2, r++) for (let x = XL + (r % 2) * 0.2; x < XR; x += 0.4) blk += line(pr, [x, h, ZB], [x, h + 0.2, ZB]);
  S.t(blk, '#040404', 0.8, 0.8);
  // side walls
  const wallL = q([[XL, HC, ZB], [XL, HC, 1.0], [XL, 0, 1.0], [XL, 0, ZB]]);
  const wallR = q([[XR, HC, ZB], [XR, HC, 2.2], [XR, 0, 2.2], [XR, 0, ZB]]);
  S.f(wallL, S.lin('wl', 0, 0, bl, 0, [[0, '#030303'], [1, '#141414']]));
  S.f(wallR, S.lin('wr', W, 0, br, 0, [[0, '#050505'], [1, '#181818']]));
  let sb = '';
  for (let h = 0.2; h < HC; h += 0.2) sb += line(pr, [XL, h, Math.max(1.2, F * (h - CH) / 165)], [XL, h, ZB]) + line(pr, [XR, h, Math.max(2.2, F * (h - CH) / 165)], [XR, h, ZB]);
  S.t(sb, '#030303', 0.8, 0.7);
  // ceiling joists and pipes
  let js = '';
  for (let z = 1.6; z < ZB; z += 0.6) js += q([[XL, HC, z], [XR, HC, z], [XR, HC - 0.16, z], [XL, HC - 0.16, z]]);
  S.f(js, '#030303');
  S.s(line(pr, [2.5, HC - 0.25, 1.0], [2.5, HC - 0.25, ZB]) + line(pr, [2.75, HC - 0.32, 1.0], [2.75, HC - 0.32, ZB]), '#0a0a0a', 7);
  S.s(line(pr, [2.5, HC - 0.25, 1.0], [2.5, HC - 0.25, ZB]), S.lin('pp', 0, 0, br, 0, [[0, C.mist, 0.05], [1, C.mist, 0.3]]), 1.2, 1, ' transform="translate(0 -3)"');

  // ── the street window, high on the right wall ──
  const wz0 = 3.3, wz1 = 4.9, wh0 = 1.96, wh1 = 2.5;
  const win = q([[XR, wh1, wz0], [XR, wh1, wz1], [XR, wh0, wz1], [XR, wh0, wz0]]);
  const wc = S.def('wc', (id) => `<clipPath id="${id}"><path d="${win}"/></clipPath>`);
  const [wa, wb] = pr(XR, wh1, wz0), [wc0, wd] = pr(XR, wh0, wz1);
  S.add(`<g clip-path="${wc}">`);
  S.rect(wc0 - 5, wb - 5, wa - wc0 + 10, wd + 40 - wb, S.lin('wsky', 0, wb, 0, wd + 20, [[0, '#d6cfc4'], [0.5, '#8a847c'], [1, '#3a3734']]));
  S.glow((wa + wc0) / 2, wb + 10, 90, 30, C.tung, 0.6);
  { const [fx, fy] = pr(XR, wh1, wz1); S.glow(fx + 14, fy + 10, 60, 28, C.ember, 0.9, 0.45); } // a red sign across the street
  // sidewalk and passing feet
  const sw = (u) => [lerp(wa, wc0, u), lerp(pr(XR, wh0 + 0.12, wz0)[1], pr(XR, wh0 + 0.12, wz1)[1], u)];
  const [s0x, s0y] = sw(0), [s1x, s1y] = sw(1);
  S.f(P`M${s0x} ${s0y}L${s1x} ${s1y}V${wd + 30}H${s0x}Z`, '#141414');
  S.s(P`M${s0x} ${s0y}L${s1x} ${s1y}`, C.bone, 1.2, 0.7);
  // trouser leg ending in a shoe; lean = horizontal offset of the knee-end (top) for the stride
  const leg = (u, lean, k, dir = 1) => {
    const [fx, fy] = sw(u), t = (v) => fx + v * k * dir;
    return P`M${t(-4)} ${fy - 3 * k}L${t(-5.5) + lean} ${fy - 70 * k}H${t(5.5) + lean}L${t(4)} ${fy - 7 * k}C${t(9)} ${fy - 6 * k} ${t(13)} ${fy - 4 * k} ${t(13)} ${fy}H${t(-5)}Z`;
  };
  const [c0x, c0y] = sw(0.27);
  S.f(leg(0.2, 10, 0.95, -1) + leg(0.34, -7, 0.95, -1) + P`M${c0x - 16} ${c0y - 34}L${c0x + 16} ${c0y - 38}L${c0x + 12} ${c0y - 80}H${c0x - 10}Z` + leg(0.72, 0, 0.85) + leg(0.8, 0, 0.85), '#050505');
  S.rain(R, 26, wc0 - 10, wb - 10, wa + 10, wd, -0.15, 5, 11, C.bone, 0.7, 0.5);
  S.add('</g>');
  // bars and frame
  let bars = '';
  for (const t of [0.2, 0.4, 0.6, 0.8]) bars += line(pr, [XR, wh1, lerp(wz0, wz1, t)], [XR, wh0, lerp(wz0, wz1, t)]);
  S.s(bars, '#050505', 2.4);
  S.s(win, '#0f0f0f', 3);
  S.s(line(pr, [XR - 0.02, wh0, wz0], [XR - 0.02, wh0, wz1]), C.bone, 1.2, 0.55);

  // ── light shaft from the window, bar shadows on the floor ──
  const D = [-1, -0.56, 0.12];
  const hit = (y, z) => { const t = y / -D[1]; return [XR + D[0] * t, 0, z + D[2] * t]; };
  const p0 = hit(wh1, wz0), p1 = hit(wh1, wz1), p2 = hit(wh0, wz1), p3 = hit(wh0, wz0);
  const shaft = q([[XR, wh1, wz0], [XR, wh1, wz1], p1, p2, p3]) + q([[XR, wh1, wz0], p0, p3, [XR, wh0, wz0]]);
  const [sx0, sy0] = pr(XR, wh1, wz0), [sx1, sy1] = pr(...p0);
  S.f(shaft, S.lin('shaft', sx0, sy0, sx1, sy1, [[0, C.bone, 0.24], [0.5, C.mist, 0.1], [1, C.mist, 0.04]]), 1, ` filter="${S.blur(3)}"`);
  S.f(q([p0, p1, p2, p3]), C.bone, 0.3, ` filter="${S.blur(1.5)}"`);
  let bs = '';
  for (const t of [0.2, 0.4, 0.6, 0.8]) { const z = lerp(wz0, wz1, t); bs += q([hit(wh1, z - 0.03), hit(wh1, z + 0.03), hit(wh0, z + 0.03), hit(wh0, z - 0.03)]); }
  S.f(bs, '#080808', 0.85);
  S.motes(R, 40, Math.min(pr(...p0)[0], pr(...p3)[0]), sy0, sx0, pr(...p2)[1], 0.4, 1.1, C.bone, 0.45);

  // ── back wall props: shelf with bottles, a safe ──
  const shelf = q([[-2.6, 1.42, ZB], [-1.0, 1.42, ZB], [-1.0, 1.42, ZB - 0.3], [-2.6, 1.42, ZB - 0.3]]);
  let bt2 = '';
  for (let i = 0; i < 7; i++) {
    const x = -2.5 + i * 0.22 + R.r(-0.03, 0.03), hgt = R.r(0.16, 0.32), [bx, by] = pr(x, 1.42, ZB - 0.15), [, ty] = pr(x, 1.42 + hgt, ZB - 0.15), wv = 250 * 0.045 / (ZB - 0.15);
    bt2 += P`M${bx - wv} ${by}V${ty + (by - ty) * 0.45}C${bx - wv} ${ty + (by - ty) * 0.3} ${bx - wv * 0.4} ${ty + (by - ty) * 0.25} ${bx - wv * 0.4} ${ty}H${bx + wv * 0.4}C${bx + wv * 0.4} ${ty + (by - ty) * 0.25} ${bx + wv} ${ty + (by - ty) * 0.3} ${bx + wv} ${ty + (by - ty) * 0.45}V${by}Z`;
  }
  const safe = boxD(pr, 1.1, 1.95, 0, 0.95, ZB - 0.75, ZB - 0.05);
  S.grp('bk', `<path d="${shelf + bt2 + safe}"/>`);
  S.use('bk', '#060606');
  const [dx, dy] = pr(1.52, 0.55, ZB - 0.75), dr = 250 * 0.09 / (ZB - 0.75);
  S.add(`<circle cx="${n(dx)}" cy="${n(dy)}" r="${n(dr)}" fill="none" stroke="${hexA(C.warm, 0.55)}" stroke-width="1.2"/>`);
  S.s(P`M${dx + dr * 1.8} ${dy - 2}v5`, C.warm, 1.4, 0.5);
  S.rim('bk', 0.5, 0.8, S.rad('rbk', 304, 120, 170, [[0, C.warm], [0.7, C.amber, 0.5], [1, C.amber, 0.1]]), 0.6);
  S.f(bt2, S.lin('bt', 0, 0, 0, 1, [[0, C.warm, 0.15]]), 1);

  // ── crates by the right wall ──
  let cr = boxD(pr, 2.0, 3.15, 0, 0.75, 4.5, 5.3) + boxD(pr, 2.2, 3.15, 0.75, 1.4, 4.7, 5.4) + boxD(pr, 2.25, 3.1, 0, 0.6, 5.5, 6.3);
  S.grp('cr', `<path d="${cr}"/>`);
  S.use('cr', '#0a0a0a');
  let pl = '';
  for (const [x0, x1, y0, y1, z0] of [[2.0, 3.15, 0, 0.75, 4.5], [2.2, 3.15, 0.75, 1.4, 4.7], [2.25, 3.1, 0, 0.6, 5.5]]) {
    for (let k = 1; k < 4; k++) pl += line(pr, [x0, lerp(y0, y1, k / 4), z0], [x1, lerp(y0, y1, k / 4), z0]);
    pl += line(pr, [x0 + 0.06, y0, z0], [x1 - 0.06, y1, z0]);
  }
  S.s(pl, '#020202', 1.4, 0.9);
  S.rim('cr', 1.2, 0.8, S.rad('rcr', 560, 110, 230, [[0, C.tung], [0.25, C.bone], [0.7, C.mist, 0.4], [1, C.mist, 0]]), 0.8);

  // ── a red exit lamp on the stair wall ──
  const [elx, ely] = pr(XL, 2.5, 4.85);
  S.f(wallL, S.rad('epool', elx, ely, 190, [[0, C.ember, 0.6], [0.3, C.crimson, 0.32], [0.7, C.crimson, 0.1], [1, C.crimson, 0]]));
  S.f(P`M${elx - 3} ${ely - 7}h6v5h-6Z`, '#0c0c0c');
  S.lamp(elx, ely, 2, C.ember, 1.1, C.hot);
  { const [fx, fy] = pr(XL + 0.9, 0, 4.6); S.glow(fx, fy, 110, 26, C.crimson, 0.5, 0.45); } // its pool on the floor

  // ── stairs coming down the left wall ──
  {
    const x0 = XL, x1 = XL + 0.95;
    let st = '', fr = '';
    for (let i = 0; i < 13; i++) {
      const h = HC - (i + 1) * 0.2, z = 2.3 + i * 0.27;
      if (h < 0) break;
      st += q([[x1, h + 0.2, z], [x1, h, z], [x1, h, z + 0.27], [x0, h, z + 0.27], [x0, h + 0.2, z]]);
      fr += line(pr, [x0, h + 0.2, z], [x1, h + 0.2, z]);
    }
    const strg = q([[x1, HC, 2.3], [x1, 0, 2.3 + 13 * 0.27], [x1, 0, 2.3 + 13 * 0.27 - 0.25], [x1, HC - 0.2, 2.3]]);
    const rail = line(pr, [x1, HC + 0.9, 2.0], [x1, 0.95, 2.3 + 12 * 0.27]) + [0, 4, 8, 12].map((i) => line(pr, [x1, HC - (i + 1) * 0.2, 2.3 + i * 0.27 + 0.1], [x1, HC - (i + 1) * 0.2 + 0.95, 2.3 + i * 0.27 + 0.1])).join('');
    S.grp('stairs', `<path d="${st + strg}"/><path d="${rail}" fill="none" stroke-width="3"/>`);
    S.use('stairs', '#070707');
    S.t(fr, C.warm, 1, 0.22);
    S.rim('stairs', -0.9, 0.7, S.rad('rst', elx, ely, 230, [[0, C.hot], [0.2, C.ember, 0.8], [0.5, C.crimson, 0.3], [1, C.crimson, 0]]), 0.75);
    // a red line of light from the door at the top of the stairs
    const [tx, ty] = pr(XL + 0.5, HC, 2.3);
    S.glow(tx, ty + 4, 90, 26, C.ember, 0.5);
  }

  // ── the bulb, its cone and the card table ──
  const BZ = 3.95, [lx, ly] = pr(0, 1.95, BZ), [, cy0] = pr(0, HC, BZ);
  S.s(P`M${lx} ${cy0}V${ly - 4}`, '#0e0e0e', 1.2);
  const [tl, tt] = pr(-0.62, 0.76, 3.4), [tr] = pr(0.62, 0.76, 3.4), [, tfy] = pr(0, 0.76, 4.5);
  S.f(P`M${lx - 2} ${ly}L${lx + 2} ${ly}L${tr + 60} ${tt + 30}L${tl - 60} ${tt + 30}Z`, S.lin('cone', 0, ly, 0, tt + 30, [[0, C.warm, 0.26], [0.6, C.amber, 0.08], [1, C.amber, 0]]));
  S.glow(lx, pr(0, 0, BZ)[1] + 6, 210, 46, C.warm, 0.34, 0.4);
  S.glow(lx, ly + 10, 160, 120, C.warm, 0.16, 0.3);
  // seated figure across the table, hat brim catching the bulb
  {
    const [fx, fy] = pr(0.05, 0.76, 4.95), sc = F / 4.95 / 100; // 1 unit = 1 cm
    const body = manD(fx, fy, sc);
    S.grp('man', `<path d="${body}"/>`);
    S.use('man', '#050505');
    S.rim('man', 0, 1.3, S.rad('rman', lx, ly, 80, [[0, C.tung], [0.5, C.warm], [1, C.amber, 0.3]]), 0.8);
    S.rim('man', 1, 0.4, C.bone, 0.55);
    S.lamp(fx + 6 * sc, fy - 60 * sc, 0.9, C.ember, 0.9, C.hot);
  }
  // chair behind the table (his), table, chairs
  const ch1 = chairD(pr, -1.05, 3.9, 'l'), ch2 = chairD(pr, 1.05, 3.85, 'r'), ch3 = chairD(pr, 0.1, 2.75, 'n', 0.44);
  const tTop = q([[-0.62, 0.76, 3.4], [0.62, 0.76, 3.4], [0.62, 0.76, 4.5], [-0.62, 0.76, 4.5]]);
  const tEdge = q([[-0.62, 0.76, 3.4], [0.62, 0.76, 3.4], [0.62, 0.7, 3.4], [-0.62, 0.7, 3.4]]);
  let tLegs = '';
  for (const [x, z] of [[-0.56, 3.46], [0.56, 3.46], [-0.56, 4.44], [0.56, 4.44]]) tLegs += line(pr, [x, 0.7, z], [x, 0, z]);
  S.grp('tbl', `<path d="${ch1.fill + ch2.fill + tEdge}"/><path d="${ch1.stroke + ch2.stroke + tLegs}" fill="none" stroke-width="3"/>`);
  S.use('tbl', '#040404');
  S.f(tTop, S.rad('felt', lx, tfy - 6, 120, [[0, '#6a5a48'], [0.35, '#322e2a'], [1, '#0f0f0f']]));
  S.rim('tbl', 0, 1, S.rad('rtw', lx, ly, 150, [[0, C.tung], [0.5, C.warm, 0.7], [1, C.amber, 0]]), 0.7);
  S.rim('tbl', 1, 0.3, S.rad('rte', 600, 90, 420, [[0, C.bone], [0.5, C.mist, 0.5], [1, C.ash, 0]]), 0.6);
  // cards, chips, bottle, glasses, ashtray
  {
    const card = (x, z, a) => { const c = Math.cos(a) * 0.045, s2 = Math.sin(a) * 0.045, e = Math.cos(a) * 0.03, f2 = Math.sin(a) * 0.03; return q([[x - c - f2, 0.762, z - s2 + e], [x + c - f2, 0.762, z + s2 + e], [x + c + f2, 0.762, z + s2 - e], [x - c + f2, 0.762, z - s2 - e]]); };
    let cards = '';
    for (let i = 0; i < 5; i++) cards += card(-0.25 + i * 0.05, 3.62 + Math.abs(i - 2) * 0.01, -0.4 + i * 0.2);
    for (let i = 0; i < 3; i++) cards += card(0.22 + i * 0.05, 4.2, 0.3 + i * 0.2);
    S.f(cards, C.bone, 0.85);
    let chips = '';
    for (const [x, z, k] of [[0.3, 3.65, 5], [0.38, 3.7, 3], [-0.4, 4.15, 4]]) {
      const [cx2, cyb] = pr(x, 0.76, z), [, cyt] = pr(x, 0.76 + k * 0.012, z), rr = 250 * 0.022 / z;
      chips += P`M${cx2 - rr} ${cyb}V${cyt}H${cx2 + rr}V${cyb}Z`;
    }
    S.f(chips, C.crimson, 0.9);
    const [bx, by] = pr(-0.1, 0.76, 4.15), [, bty] = pr(-0.1, 1.06, 4.15), bw = 250 * 0.04 / 4.15;
    const bottle = P`M${bx - bw} ${by}V${bty + (by - bty) * 0.4}C${bx - bw} ${bty + (by - bty) * 0.25} ${bx - bw * 0.35} ${bty + (by - bty) * 0.2} ${bx - bw * 0.35} ${bty}H${bx + bw * 0.35}C${bx + bw * 0.35} ${bty + (by - bty) * 0.2} ${bx + bw} ${bty + (by - bty) * 0.25} ${bx + bw} ${bty + (by - bty) * 0.4}V${by}Z`;
    S.f(bottle, '#0f0f0f');
    S.s(P`M${bx + bw * 0.5} ${by - 2}V${bty + (by - bty) * 0.42}`, C.tung, 1, 0.7);
    const [gx, gy] = pr(0.05, 0.76, 3.55), gw = 250 * 0.03 / 3.55, [, gty] = pr(0.05, 0.86, 3.55);
    S.f(P`M${gx - gw} ${gty}L${gx - gw * 0.8} ${gy}H${gx + gw * 0.8}L${gx + gw} ${gty}Z`, C.warm, 0.25);
    S.s(P`M${gx - gw} ${gty}L${gx - gw * 0.8} ${gy}H${gx + gw * 0.8}L${gx + gw} ${gty}`, C.tung, 0.8, 0.5);
    // smoke curling up into the cone of light
    const [ax, ay] = pr(0.45, 0.78, 4.25);
    S.s(P`M${ax} ${ay}C${ax + 8} ${ay - 16} ${ax - 10} ${ay - 30} ${ax - 2} ${ay - 46}S${ax + 10} ${ay - 70} ${ax - 6} ${ay - 92}S${ax - 20} ${ay - 112} ${ax - 4} ${ay - 130}`, S.lb('smk', [[0, C.bone, 0], [0.5, C.bone, 0.3], [1, C.bone, 0.45]], 0, 1), 2.4, 0.6, ` filter="${S.blur(1.2)}"`);
    S.lamp(ax, ay, 0.8, C.ember, 0.8, C.hot);
  }
  // the bulb itself
  S.lamp(lx, ly, 3.4, C.warm, 1.15);
  S.add(`<ellipse cx="${n(lx)}" cy="${n(ly - 0.5)}" rx="3.2" ry="4" fill="${C.tung}"/>`);
  // a haze layer of cigarette smoke at bulb height
  S.f(P`M150 ${ly - 30}C250 ${ly - 50} 380 ${ly - 10} 470 ${ly - 34}C430 ${ly + 6} 300 ${ly + 20} 170 ${ly}Z`, C.parch, 0.06, ` filter="${S.blur(8)}"`);
  // near chair, back to us, pure silhouette
  S.grp('ch3', `<path d="${ch3.fill}"/><path d="${ch3.stroke}" fill="none" stroke-width="5"/>`);
  S.use('ch3', '#030303');
  S.rim('ch3', 0, 1.2, C.warm, 0.45);
}

// ───────────────────────────── 3 · Chop Garage ─────────────────────────────
/** 1950s sedan in profile, nose to the right. (x, y) = rear-bottom of the body, s = px per metre. */
function sedanD(x, y, s) {
  const X = (u) => n(x + u * s), Y = (v) => n(y - v * s);
  const seq = [['M', 0.06, 0.4], ['C', 0.0, 0.6, 0.1, 0.82, 0.35, 0.9], ['C', 0.6, 0.97, 0.9, 1.0, 1.2, 1.02], ['C', 1.45, 1.12, 1.6, 1.38, 2.0, 1.47],
    ['C', 2.35, 1.53, 2.85, 1.52, 3.1, 1.43], ['C', 3.3, 1.33, 3.45, 1.12, 3.62, 1.06], ['C', 4.1, 1.03, 4.55, 1.0, 4.82, 0.93], ['C', 5.02, 0.86, 5.06, 0.62, 5.02, 0.45],
    ['L', 5.05, 0.42], ['L', 5.05, 0.3], ['L', 4.62, 0.28], ['C', 4.6, 0.62, 3.95, 0.72, 3.78, 0.5], ['L', 3.72, 0.3], ['L', 1.62, 0.3],
    ['C', 1.5, 0.66, 0.78, 0.7, 0.66, 0.32], ['L', 0.0, 0.32], ['L', 0.0, 0.42], ['Z']];
  return seq.map(([c, ...v]) => c + v.map((t, i) => (i % 2 ? Y(t) : X(t))).join(' ')).join('');
}
function garage(S, R) {
  const CH = 1.55, F = 300, pr = camera(318, 186, F, CH);
  const XL = -5.2, XR = 5.4, ZB = 7.6, HC = 4.2;
  const q = (pts) => poly(pr, pts);
  S.rect(0, 0, W, H, '#040404');
  const [bl, bt] = pr(XL, HC, ZB), [br, bb] = pr(XR, 0, ZB);
  // floor, walls, ceiling
  S.f(q([[XL, 0, ZB], [XR, 0, ZB], [XR, 0, 1.2], [XL, 0, 1.2]]), S.lin('fl', 0, bb, 0, H, [[0, '#181818'], [0.5, '#0c0c0c'], [1, '#040404']]));
  S.f(q([[XL, HC, ZB], [XL, HC, 1], [XL, 0, 1], [XL, 0, ZB]]), S.lin('wl', 0, 0, bl, 0, [[0, '#040404'], [1, '#1d1d1d']]));
  S.f(q([[XR, HC, ZB], [XR, HC, 1], [XR, 0, 1], [XR, 0, ZB]]), S.lin('wr', W, 0, br, 0, [[0, '#040404'], [1, '#222222']]));
  S.f(P`M${bl} ${bt}H${br}V${bb}H${bl}Z`, S.rad('bw', 250, 120, 260, [[0, '#272727'], [0.5, '#141414'], [1, '#0a0a0a']]));
  // corrugated back wall
  let cg = '';
  for (let x = XL + 0.15; x < XR; x += 0.3) cg += line(pr, [x, HC, ZB], [x, 0, ZB]);
  S.t(cg, '#050505', 1, 0.7);
  // roof trusses
  let tr = '';
  for (const z of [2.4, 4.2, 6.0]) {
    tr += q([[XL, HC - 0.1, z], [XR, HC - 0.1, z], [XR, HC - 0.3, z], [XL, HC - 0.3, z]]);
    for (let x = XL; x < XR; x += 1.3) tr += line(pr, [x, HC - 0.3, z], [x + 0.65, HC, z]) + line(pr, [x + 0.65, HC, z], [x + 1.3, HC - 0.3, z]);
  }
  S.grp('tr', `<path d="${tr}" stroke-width="2.2"/>`);
  S.use('tr', '#030303');

  // ── roll-up door, half open: a wet street under a white lamp, a red tail light ──
  const dx0 = 1.3, dx1 = 4.9, dg = 1.15, dh = 3.4;
  const [gx0, gy0] = pr(dx0, dg, ZB), [gx1, gy1] = pr(dx1, 0, ZB);
  S.f(P`M${gx0} ${gy0}H${gx1}V${gy1}H${gx0}Z`, S.lin('st', 0, gy0, 0, gy1, [[0, '#bcb5ab'], [0.45, '#6a655f'], [1, '#2a2826']]));
  S.glow((gx0 + gx1) / 2, gy0 + 8, 160, 22, C.tung, 0.5);
  S.rain(R, 28, gx0, gy0, gx1, gy1, -0.15, 4, 9, C.bone, 0.7, 0.6);
  // a parked car's wheels and the kerb outside
  S.f(P`M${gx0} ${gy1 - 6}H${gx1}V${gy1}H${gx0}Z`, '#202020', 0.8);
  for (const u of [0.2, 0.62]) S.add(`<circle cx="${n(lerp(gx0, gx1, u))}" cy="${n(gy0 + 2)}" r="9" fill="#0a0a0a"/>`);
  const tl = [lerp(gx0, gx1, 0.93), gy0 + 12];
  S.lamp(tl[0], tl[1], 2.2, C.ember, 1, C.hot);
  // door slats
  const [ux0, uy0] = pr(dx0, dh, ZB), [, uy1] = pr(dx0, dg, ZB);
  S.f(P`M${ux0} ${uy0}H${gx1}V${uy1}H${ux0}Z`, S.lb('door', [[0, '#161616'], [1, '#232323']]));
  let sl = '';
  for (let v = dg + 0.15; v < dh; v += 0.15) { const [, y] = pr(0, v, ZB); sl += P`M${ux0} ${y}H${gx1}`; }
  S.t(sl, '#060606', 1, 0.9);
  S.s(P`M${ux0} ${uy1}H${gx1}`, C.bone, 2, 0.8);
  // white light spill across the floor, the tail light's red streak in it
  const spill = q([[dx0, 0, ZB], [dx1, 0, ZB], [dx1 + 1.2, 0, 2.2], [dx0 - 2.6, 0, 2.2]]);
  S.f(spill, S.lin('spill', 0, gy1, 0, H, [[0, C.bone, 0.4], [0.18, C.mist, 0.16], [0.6, C.mist, 0.05], [1, C.mist, 0]]));
  // streaks of wet reflection in the spill
  let rs = '';
  for (let i = 0; i < 16; i++) { const [x, y] = pr(R.r(dx0 - 0.2, dx1), 0, R.r(4.5, ZB - 0.2)); rs += P`M${x} ${y}v${R.r(8, 30)}`; }
  S.t(rs, C.bone, 2, 0.16);
  S.f(P`M${tl[0] - 2} ${gy1}h4l10 80h-24Z`, S.lin('tlr', 0, gy1, 0, gy1 + 80, [[0, C.ember, 0.45], [1, C.ember, 0]]), 1, ` filter="${S.blur(2)}"`);

  // ── tool wall and bench on the left of the back wall ──
  const px0 = -4.6, px1 = -0.6, py0 = 1.05, py1 = 2.7;
  S.f(q([[px0, py1, ZB], [px1, py1, ZB], [px1, py0, ZB], [px0, py0, ZB]]), S.rad('peg', pr(-1.4, 2.4, ZB)[0], pr(0, 2.6, ZB)[1], 150, [[0, '#4a433b'], [1, '#161616']]));
  let tools = '';
  const tz = ZB - 0.02, T = (x, y) => pr(x, y, tz), sc = F / tz;
  for (let i = 0; i < 6; i++) { // wrenches, graduated
    const [x, y] = T(-4.3 + i * 0.16, 2.45), len = (0.35 + i * 0.05) * sc;
    tools += P`M${x - 1} ${y}v${len}h2v${-len}Z` + P`M${x - 3} ${y - 2}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0` ;
  }
  { const [x, y] = T(-3.1, 2.55); tools += P`M${x} ${y}h${0.5 * sc}v${0.1 * sc}h${-0.28 * sc}v${0.3 * sc}h${-0.06 * sc}v${-0.3 * sc}h${-0.16 * sc}Z`; } // hammer
  { const [x, y] = T(-2.35, 2.5); tools += P`M${x} ${y}h${0.75 * sc}l${-0.05 * sc} ${0.14 * sc}h${-0.55 * sc}v${0.08 * sc}h${-0.15 * sc}Z`; } // saw
  { const [x, y] = T(-1.35, 2.5); tools += P`M${x - 4} ${y}a8 8 0 1 0 16 0a8 8 0 1 0 -16 0`; } // coil of hose
  for (let i = 0; i < 4; i++) { const [x, y] = T(-4.3 + i * 0.3, 1.5); tools += P`M${x - 1.5} ${y}v${-0.32 * sc}h3v${0.32 * sc}Z`; } // screwdrivers
  S.f(tools, '#040404', 1, ' fill-rule="evenodd"');
  // bench and vise
  const bench = boxD(pr, px0, px1, 0.85, 0.95, ZB - 0.7, ZB) + q([[px0 + 0.1, 0.85, ZB - 0.65], [px0 + 0.2, 0.85, ZB - 0.65], [px0 + 0.2, 0, ZB - 0.65], [px0 + 0.1, 0, ZB - 0.65]]) + q([[px1 - 0.2, 0.85, ZB - 0.65], [px1 - 0.1, 0.85, ZB - 0.65], [px1 - 0.1, 0, ZB - 0.65], [px1 - 0.2, 0, ZB - 0.65]]) + boxD(pr, -1.4, -1.1, 0.95, 1.12, ZB - 0.55, ZB - 0.3);
  S.grp('bench', `<path d="${bench}"/>`);
  S.use('bench', '#050505');
  S.rim('bench', 0, 1, S.rad('rbn', 120, 40, 300, [[0, C.warm], [1, C.amber, 0.2]]), 0.5);

  // ── a red neon blade on the right wall ──
  {
    const nz0 = 6.35, nz1 = 6.95, nh0 = 1.85, nh1 = 3.05;
    S.f(q([[XR, HC, 4], [XR, HC, ZB], [XR, 0, ZB], [XR, 0, 4]]), S.rad('npool', pr(XR, 2.4, 6.6)[0], pr(XR, 2.4, 6.6)[1], 135, [[0, C.ember, 0.5], [0.35, C.crimson, 0.26], [0.75, C.crimson, 0.07], [1, C.crimson, 0]]));
    S.f(q([[XR, nh1, nz0], [XR, nh1, nz1], [XR, nh0, nz1], [XR, nh0, nz0]]), '#100c0c');
    let tb = q([[XR - 0.01, nh1 - 0.05, nz0 + 0.05], [XR - 0.01, nh1 - 0.05, nz1 - 0.05], [XR - 0.01, nh0 + 0.05, nz1 - 0.05], [XR - 0.01, nh0 + 0.05, nz0 + 0.05]]);
    for (const t of [0.3, 0.5, 0.7]) tb += line(pr, [XR - 0.01, lerp(nh0, nh1, t), nz0 + 0.1], [XR - 0.01, lerp(nh0, nh1, t), nz1 - 0.1]);
    S.s(tb, C.ember, 3, 0.35, ` filter="${S.blur(1.5)}"`);
    S.s(tb, C.hot, 1.1, 0.95);
  }

  // ── shop lamps ──
  const lamps = [[-1.4, 4.4], [1.9, 4.4]].map(([x, z]) => [pr(x, 3.0, z), pr(x, HC, z)]);
  for (const [[x, y]] of lamps) {
    S.glow(x, y + 10, 120, 70, C.warm, 0.2, 0.3);
    S.f(P`M${x - 9} ${y}L${x + 9} ${y}L${x + 110} ${y + 190}L${x - 110} ${y + 190}Z`, S.lb('cone', [[0, C.warm, 0.28], [0.5, C.amber, 0.08], [1, C.amber, 0]]), 1);
  }

  // ── the sedan on the lift ──
  const carZ = 4.6, s2 = F / carZ, lift = 0.72;
  const [cx0, cy0] = pr(-2.45, lift, carZ);
  const car = sedanD(cx0, cy0, s2);
  // lift: piston, saddle arms
  const [pX, pY] = pr(0.1, 0, carZ), [, aY] = pr(0, lift + 0.3, carZ);
  S.f(P`M${pX - 9} ${pY}V${aY}H${pX + 9}V${pY}Z`, S.lb('pist', [[0, '#353535'], [0.5, '#101010'], [1, '#252525']], 1, 0));
  S.f(P`M${pX - 0.9 * s2} ${aY}h${1.8 * s2}v6h${-1.8 * s2}Z`, '#080808');
  S.glow(pX, pY, 60, 6, '#000000', 0.9, 0.5);
  // wheels: the rear one hanging, the front one gone (just the brake drum)
  const wheel = (u, r) => { const [x, y] = [cx0 + u * s2, cy0 - 0.42 * s2]; return [x, y, r * s2]; };
  const [rwx, rwy, rwr] = wheel(1.14, 0.38), [fwx, fwy] = wheel(4.2, 0.38);
  S.grp('car', `<path d="${car}"/><circle cx="${n(rwx)}" cy="${n(rwy + 6)}" r="${n(rwr)}"/><circle cx="${n(fwx)}" cy="${n(fwy)}" r="${n(0.17 * s2)}"/>`);
  S.use('car', '#050505');
  // body shading: warm from the lamps above, chrome strip, windows
  S.f(car, S.lin('cbody', 0, cy0 - 1.5 * s2, 0, cy0, [[0, '#5e554b', 0.55], [0.3, '#161616', 0.4], [1, '#000000', 0]]));
  const win = (u0, u1, u2, u3) => P`M${cx0 + u0 * s2} ${cy0 - 1.36 * s2}L${cx0 + u1 * s2} ${cy0 - 1.38 * s2}L${cx0 + u2 * s2} ${cy0 - 1.06 * s2}L${cx0 + u3 * s2} ${cy0 - 1.05 * s2}Z`;
  S.f(win(2.02, 2.5, 2.52, 1.7) + win(2.6, 2.98, 3.3, 2.62), S.lb('glass', [[0, C.mist, 0.42], [1, '#141414', 0.6]]));
  S.s(P`M${cx0 + 0.25 * s2} ${cy0 - 0.62 * s2}C${cx0 + 1.5 * s2} ${cy0 - 0.66 * s2} ${cx0 + 3.5 * s2} ${cy0 - 0.66 * s2} ${cx0 + 4.9 * s2} ${cy0 - 0.6 * s2}`, C.bone, 1.2, 0.55);
  S.s(P`M${cx0 + 1.72 * s2} ${cy0 - 1.02 * s2}V${cy0 - 0.36 * s2}M${cx0 + 2.58 * s2} ${cy0 - 1.04 * s2}V${cy0 - 0.34 * s2}M${cx0 + 3.48 * s2} ${cy0 - 1.0 * s2}V${cy0 - 0.36 * s2}`, '#000', 1.2, 0.8);
  S.rim('car', 0, 1.4, S.rad('rcar', 318, 20, 330, [[0, C.tung], [0.4, C.warm], [1, C.amber, 0.2]]), 0.75);
  S.rim('car', 1.4, 0.2, S.rad('rcar2', 560, 300, 300, [[0, C.tung], [0.3, C.bone], [1, C.mist, 0.2]]), 0.85);
  // hubcap glint and tyre
  S.add(`<circle cx="${n(rwx)}" cy="${n(rwy + 6)}" r="${n(rwr * 0.45)}" fill="none" stroke="${hexA(C.bone, 0.35)}" stroke-width="1.5"/>`);
  // chassis seen from below, exhaust
  S.s(P`M${cx0 + 0.2 * s2} ${cy0 - 0.25 * s2}H${cx0 + 4.6 * s2}`, '#090909', 4);

  // ── the welder at the empty wheel well, sparks pouring down ──
  {
    const [wx, wy] = pr(1.85, 0, 3.9), k = F / 3.9 / 100; // cm
    const X = (u) => wx + u * k, Y = (v) => wy - v * k;
    const body = P`M${X(-30)} ${Y(0)}C${X(-34)} ${Y(14)} ${X(-28)} ${Y(42)} ${X(-22)} ${Y(56)}C${X(-18)} ${Y(70)} ${X(-12)} ${Y(82)} ${X(-2)} ${Y(86)}C${X(2)} ${Y(96)} ${X(16)} ${Y(100)} ${X(20)} ${Y(92)}C${X(24)} ${Y(84)} ${X(20)} ${Y(76)} ${X(14)} ${Y(74)}C${X(22)} ${Y(70)} ${X(34)} ${Y(66)} ${X(42)} ${Y(70)}L${X(44)} ${Y(64)}C${X(32)} ${Y(56)} ${X(20)} ${Y(56)} ${X(12)} ${Y(56)}C${X(14)} ${Y(40)} ${X(18)} ${Y(24)} ${X(16)} ${Y(0)}Z`;
    S.grp('wld', `<path d="${body}"/>`);
    S.use('wld', '#030303');
    const [tx, ty] = [X(44), Y(67)];
    S.rim('wld', 0.4, 1.2, S.rad('rwl', tx, ty, 60, [[0, C.tung], [0.4, C.warm], [1, C.amber, 0]]), 0.9);
    S.rim('wld', 1.2, 0, C.mist, 0.35);
    // spark fountain
    let sp = '', sp2 = '';
    for (let i = 0; i < 46; i++) {
      const a = R.r(-0.2, 3.3), v = R.r(18, 70), len = R.r(5, 16), x0 = tx + Math.cos(a) * 3, y0 = ty + Math.sin(a) * 3;
      const ex = x0 + Math.cos(a) * v, ey = y0 + Math.sin(a) * v * 0.6 + v * v * 0.012;
      const seg = P`M${ex} ${ey}l${-Math.cos(a) * len} ${-(Math.sin(a) * 0.6 + v * 0.02) * len}`;
      if (i % 3) sp += seg; else sp2 += seg;
    }
    S.lamp(tx, ty, 2.6, C.warm, 1.4, '#fff8ee');
    S.glow(tx, ty, 120, 90, C.warm, 0.22, 0.2);
    S.s(sp, C.tung, 1, 0.9);
    S.s(sp2, C.warm, 1.4, 0.8);
    // sparks bouncing on the floor
    S.motes(R, 18, tx - 60, wy - 4, tx + 70, wy + 6, 0.6, 1.3, C.warm, 0.85);
    S.glow(tx, wy, 80, 10, C.warm, 0.4, 0.3);
  }

  // lamps (drawn over the car roof for depth)
  for (const [[x, y], [, y0]] of lamps) {
    S.s(P`M${x} ${y0}V${y - 10}`, '#090909', 1.4);
    S.f(P`M${x - 3} ${y - 12}h6l2 3c6 1 10 5 12 9h-34c2-4 6-8 12-9Z`, '#101010');
    S.s(P`M${x - 17} ${y}h34`, C.warm, 1, 0.6);
    S.lamp(x, y + 1.5, 3, C.warm, 1);
  }

  // ── foreground: stacked tyres left, oil drums right ──
  {
    let ty = '';
    const [tx, tyy] = pr(-2.25, 0, 3.0), k = F / 3.0, rx = 0.36 * k, ry = 0.1 * k;
    for (let i = 0; i < 4; i++) { const y = tyy - i * 0.21 * k; ty += P`M${tx - rx} ${y}V${y - 0.21 * k}A${rx} ${ry} 0 0 1 ${tx + rx} ${y - 0.21 * k}V${y}A${rx} ${ry} 0 0 1 ${tx - rx} ${y}Z`; }
    const [dx, dy] = pr(2.35, 0, 3.3), kd = F / 3.3, drx = 0.3 * kd, dry = 0.07 * kd;
    let dr = '';
    for (const o of [0, 0.68]) { const x = dx + o * kd; dr += P`M${x - drx} ${dy}V${dy - 0.9 * kd}A${drx} ${dry} 0 0 1 ${x + drx} ${dy - 0.9 * kd}V${dy}Z`; }
    S.grp('fg', `<path d="${ty + dr}"/>`);
    S.use('fg', '#030303');
    S.rim('fg', 0, 1.2, S.rad('rfg', 318, 120, 300, [[0, C.warm], [1, C.amber, 0.2]]), 0.55);
    S.rim('fg', -1.2, 0, S.rad('rfg2', 580, 160, 240, [[0, C.ember], [1, C.crimson, 0.2]]), 0.55);
    let rings = '';
    for (const o of [0, 0.68]) for (const v of [0.3, 0.6]) { const x = dx + o * kd, y = dy - v * kd; rings += P`M${x - drx} ${y}A${drx} ${dry} 0 0 0 ${x + drx} ${y}`; }
    S.s(rings, C.crimson, 1.2, 0.4); // red-banded drums
    // tyre seams and the hole in the top one
    let seams = '';
    for (let i = 1; i < 4; i++) { const y = tyy - i * 0.21 * k; seams += P`M${tx - rx} ${y}A${rx} ${ry} 0 0 0 ${tx + rx} ${y}`; }
    S.s(seams, C.amber, 1.4, 0.3);
    S.add(`<ellipse cx="${n(tx)}" cy="${n(tyy - 0.84 * k)}" rx="${n(rx * 0.5)}" ry="${n(ry * 0.5)}" fill="#010101" stroke="${hexA(C.amber, 0.25)}"/>`);
  }
  // chain hoist hanging in the foreground
  {
    const [hx, hy0] = pr(-1.9, HC - 0.3, 2.4), [, hy1] = pr(-1.9, 2.2, 2.4);
    let ch = '';
    for (let y = hy0; y < hy1; y += 7) ch += P`M${hx - 2} ${y}h4v5h-4Z`;
    ch += P`M${hx - 9} ${hy1}h18v14h-18ZM${hx - 1.5} ${hy1 + 14}v10c0 9 12 9 12 0`;
    S.grp('hoist', `<path d="${ch}"/>`);
    S.use('hoist', '#030303');
    S.rim('hoist', 1, 0.3, S.rad('rho', 318, 120, 260, [[0, C.warm], [1, C.amber, 0.3]]), 0.5);
  }
  // oil stains
  S.f(P`M200 320a40 6 0 1 0 80 0a40 6 0 1 0 -80 0M360 300a26 4 0 1 0 52 0a26 4 0 1 0 -52 0`, '#000000', 0.45);
  S.motes(R, 30, 140, 60, 520, 260, 0.4, 0.9, C.warm, 0.35);
}

// ───────────────────────────── 4 · Warehouse ─────────────────────────────
function warehouse(S, R) {
  const CH = 1.7, F = 330, pr = camera(322, 205, F, CH);
  const XL = -9, XR = 9, ZB = 18, HC = 9;
  const q = (pts) => poly(pr, pts);
  S.rect(0, 0, W, H, '#040404');
  const [bl, bt] = pr(XL, HC, ZB), [br, bb] = pr(XR, 0, ZB);
  S.f(q([[XL, 0, ZB], [XR, 0, ZB], [XR, 0, 1.5], [XL, 0, 1.5]]), S.lin('fl', 0, bb, 0, H, [[0, '#161616'], [0.5, '#0b0b0b'], [1, '#040404']]));
  S.f(q([[XL, HC, ZB], [XL, HC, 1], [XL, 0, 1], [XL, 0, ZB]]), S.lin('wl', 0, 0, bl, 0, [[0, '#040404'], [1, '#141414']]));
  S.f(q([[XR, HC, ZB], [XR, HC, 1], [XR, 0, 1], [XR, 0, ZB]]), S.lin('wr', W, 0, br, 0, [[0, '#040404'], [1, '#171717']]));
  S.f(P`M${bl} ${bt}H${br}V${bb}H${bl}Z`, S.lin('bw', 0, bt, 0, bb, [[0, '#0c0c0c'], [1, '#1a1a1a']]));
  // brick piers between the windows
  let piers = '';
  for (const x of [-8.2, -2.7, 2.7, 8.2]) piers += q([[x - 0.4, HC, ZB - 0.02], [x + 0.4, HC, ZB - 0.02], [x + 0.4, 0, ZB - 0.02], [x - 0.4, 0, ZB - 0.02]]);
  S.f(piers, '#090909');

  // ── tall arched factory windows: night sky, the moon, a low red glow of the city on the horizon ──
  const wins = [-5.45, 0, 5.45].map((cx) => ({ cx, x0: cx - 2.1, x1: cx + 2.1, y0: 2.4, y1: 7.0 }));
  const winD = (w) => {
    const [a, b] = pr(w.x0, w.y0, ZB), [c, d] = pr(w.x1, w.y1, ZB), rr = (c - a) / 2;
    return P`M${a} ${b}V${d}A${rr} ${rr * 0.55} 0 0 1 ${c} ${d}V${b}Z`;
  };
  const allW = wins.map(winD).join('');
  S.f(allW, S.lin('sky', 0, pr(0, 8.2, ZB)[1], 0, pr(0, 2.4, ZB)[1], [[0, '#141414'], [0.4, '#2a2828'], [0.52, '#5a1c22'], [0.75, '#8e1822'], [1, '#b01c2a']]));
  const [mx, my] = pr(-0.7, 6.0, ZB);
  S.add(`<circle cx="${n(mx)}" cy="${n(my)}" r="9" fill="${C.moon}"/>`);
  S.glow(mx, my, 40, 40, C.moon, 0.5, 0.2);
  // mullions
  let mul = '';
  for (const w of wins) {
    for (let k = 1; k < 5; k++) mul += line(pr, [lerp(w.x0, w.x1, k / 5), w.y0, ZB], [lerp(w.x0, w.x1, k / 5), w.y1 + 0.9, ZB]);
    for (let v = w.y0 + 0.6; v < w.y1 + 0.8; v += 0.6) mul += line(pr, [w.x0, v, ZB], [w.x1, v, ZB]);
  }
  S.s(mul, '#090909', 1.4);
  S.s(allW, '#0a0a0a', 2.4);
  // broken panes let the sky through brighter
  S.glow(pr(5.0, 4.6, ZB)[0], pr(5.0, 4.6, ZB)[1], 26, 30, C.bone, 0.2);

  // ── moonlight shafts and pane shadows on the floor ──
  const D = [0.1, -0.52, -1];
  const hit = (x, y) => { const t = y / -D[1]; return [x + D[0] * t, 0, ZB + D[2] * t]; };
  for (const w of wins) {
    const A = [w.x0, w.y1 + 0.6, ZB], B = [w.x1, w.y1 + 0.6, ZB], Cc = [w.x1, w.y0, ZB], Dd = [w.x0, w.y0, ZB];
    const fa = hit(w.x0, w.y1 + 0.6), fb = hit(w.x1, w.y1 + 0.6), fc = hit(w.x1, w.y0), fd = hit(w.x0, w.y0);
    const [sx0, sy0] = pr(...A), [sx1, sy1] = pr(...fa);
    S.f(q([A, B, fb, fa]) + q([B, Cc, fc, fb]) + q([A, Dd, fd, fa]), S.lin(`sh${w.cx}`, sx0, sy0, sx1, sy1, [[0, C.moon, 0.2], [0.35, C.bone, 0.09], [1, C.mist, 0.02]]), 1, ` filter="${S.blur(2.5)}"`);
    S.f(q([fa, fb, fc, fd]), S.lin(`fp${w.cx}`, 0, pr(...fc)[1], 0, pr(...fa)[1], [[0, C.bone, 0.24], [0.35, C.mist, 0.1], [1, C.mist, 0.02]]));
    let grid = '';
    for (let k = 1; k < 5; k++) { const xx = lerp(w.x0, w.x1, k / 5); grid += line(pr, hit(xx, w.y0), hit(xx, w.y1 + 0.6)); }
    for (let v = w.y0 + 0.6; v < w.y1 + 0.6; v += 0.6) grid += line(pr, hit(w.x0, v), hit(w.x1, v));
    S.s(grid, '#070707', 2, 0.55);
  }
  S.motes(R, 70, 140, 40, 520, 300, 0.4, 1.1, C.moon, 0.4);

  // ── roof trusses and columns ──
  let tr = '';
  for (const z of [4, 8, 12, 16]) {
    tr += line(pr, [XL, HC - 0.4, z], [XR, HC - 0.4, z]) + line(pr, [XL, HC - 1.3, z], [XR, HC - 1.3, z]);
    for (let x = XL; x < XR - 0.1; x += 1.5) tr += line(pr, [x, HC - 1.3, z], [x + 0.75, HC - 0.4, z]) + line(pr, [x + 0.75, HC - 0.4, z], [x + 1.5, HC - 1.3, z]);
  }
  for (const z of [4, 8, 12, 16]) for (const x of [-6.6, 6.6]) tr += line(pr, [x, 0, z], [x, HC - 1.3, z]);
  S.grp('tr', `<path d="${tr}" fill="none" stroke-width="2"/>`);
  S.use('tr', '#030303');
  S.rim('tr', -0.6, 0.6, S.rad('rtr', 322, 120, 260, [[0, C.moon, 0.7], [0.5, C.mist, 0.4], [1, C.mist, 0]]), 0.6);
  // hanging lamps (dark) on long cords
  let cords = '';
  for (const [x, z] of [[-3, 7], [3, 7], [-3, 13], [3, 13]]) { const [a, b] = pr(x, HC - 1.3, z), [, c] = pr(x, 5.2, z); cords += P`M${a} ${b}V${c}M${a - 6 * 7 / z} ${c + 3 * 7 / z}h${12 * 7 / z}l${-3 * 7 / z} ${-4 * 7 / z}h${-6 * 7 / z}Z`; }
  S.s(cords, '#070707', 1.2);

  // ── red emergency lamp over the side door ──
  const [ex, ey] = pr(XR - 0.1, 3.4, 10.5);
  S.f(q([[XR, 2.6, 9.8], [XR, 2.6, 11.2], [XR, 0, 11.2], [XR, 0, 9.8]]), '#0f0f0f');
  S.f(q([[XR, 6, 7], [XR, 6, 14], [XR, 0, 14], [XR, 0, 7]]), S.rad('epool', ex, ey, 96, [[0, C.crimson, 0.36], [0.4, C.crimson, 0.1], [1, C.crimson, 0]]));
  S.glow(ex - 10, ey + 90, 80, 60, C.crimson, 0.1);
  S.lamp(ex, ey, 2.6, C.ember, 1.2, C.hot);

  // ── crate stacks ──
  const boxes = [
    // right rows, receding
    [3.2, 5.4, 0, 1.3, 13, 14.4], [3.2, 5.4, 1.3, 2.6, 13.2, 14.4], [5.6, 7.6, 0, 1.3, 12.6, 14.2], [5.6, 7.6, 1.3, 2.6, 12.8, 14.2], [5.6, 7.6, 2.6, 3.9, 13, 14.2],
    [3.4, 5.6, 0, 1.3, 9.2, 10.6], [3.4, 5.6, 1.3, 2.6, 9.4, 10.6], [5.8, 8.0, 0, 1.3, 8.8, 10.4],
    // left, big and close
    [-8.6, -6.2, 0, 1.4, 11, 12.6], [-8.6, -6.2, 1.4, 2.8, 11.2, 12.6], [-5.9, -3.6, 0, 1.4, 11.4, 12.8],
    [-6.4, -3.4, 0, 1.5, 5.0, 6.8], [-6.4, -3.4, 1.5, 3.0, 5.2, 6.8], [-6.2, -3.6, 3.0, 4.5, 5.4, 6.8], [-9, -6.6, 0, 1.5, 4.6, 6.6], [-9, -6.6, 1.5, 3.0, 4.6, 6.6]
  ];
  // draw far to near; two silhouette groups (left/right of the aisle) carry the rim light
  boxes.sort((a, b) => b[4] - a[4]);
  const sil = { l: '', r: '' };
  let i = 0, car = true;
  for (const [x0, x1, y0, y1, z0, z1] of boxes) {
    if (car && z0 < 11.3) {
      // a black sedan idling in the aisle, headlights on: somebody came to collect
      car = false;
      const z = 11.3, s2 = F / z, [cx, cy] = pr(-2.7, 0, z), hx = cx + 5.02 * s2, hy = cy - 0.62 * s2;
      S.f(P`M${hx} ${hy - 3}L${hx + 220} ${hy - 26}L${hx + 250} ${cy + 22}L${hx} ${hy + 3}Z`, S.lin('hl', hx, 0, hx + 280, 0, [[0, C.tung, 0.5], [0.4, C.warm, 0.14], [1, C.warm, 0]]), 1, ` filter="${S.blur(4)}"`);
      S.glow(hx + 120, cy + 8, 130, 12, C.warm, 0.3, 0.35);
      S.glow(cx + 2.5 * s2, cy, 3.4 * s2, 0.35 * s2, '#000000', 0.85, 0.5);
      S.grp('car', `<path d="${sedanD(cx, cy, s2)}"/>`);
      S.use('car', '#040404');
      S.rim('car', 0, 1, S.rad('rcar', 322, 120, 240, [[0, C.moon], [0.6, C.bone, 0.5], [1, C.mist, 0.3]]), 0.8);
      S.s(P`M${cx + 0.3 * s2} ${cy - 0.75 * s2}H${cx + 4.9 * s2}`, C.moon, 0.8, 0.35);
      S.lamp(hx - 1, hy, 1.6, C.warm, 1, C.tung);
      S.lamp(cx + 0.06 * s2, cy - 0.58 * s2, 0.9, C.ember, 0.9, C.hot); // tail light
    }
    const d = boxD(pr, x0, x1, y0, y1, z0, z1, 0, CH), front = q([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]]);
    sil[x0 > 0 ? 'r' : 'l'] += d;
    S.f(d, '#090909');
    S.f(front, S.lb('crf', [[0, '#1d1d1d'], [1, '#090909']]));
    let pl = line(pr, [x0, y0, z0], [x1, y1, z0]) + line(pr, [x0, y1, z0], [x1, y0, z0]);
    for (const t of [0.04, 0.96]) pl += line(pr, [lerp(x0, x1, t), y0, z0], [lerp(x0, x1, t), y1, z0]) + line(pr, [x0, lerp(y0, y1, t), z0], [x1, lerp(y0, y1, t), z0]);
    S.s(pl, '#030303', 1.6 * 8 / z0, 0.9);
    if (i++ % 3 === 1) { const [cx, cy] = pr((x0 + x1) / 2, (y0 + y1) / 2, z0 - 0.01), r2 = 0.28 * F / z0; S.s(P`M${cx - r2} ${cy}L${cx} ${cy - r2}L${cx + r2} ${cy}L${cx} ${cy + r2}Z`, C.parch, 1.4 * 8 / z0, 0.3); }
  }
  const rbx = S.rad('rbx', 322, 150, 320, [[0, C.moon, 0.9], [0.4, C.bone, 0.5], [1, C.mist, 0.3]]);
  S.grp('bxl', `<path d="${sil.l}"/>`);
  S.grp('bxr', `<path d="${sil.r}"/>`);
  S.rim('bxl', 1, 0.8, rbx, 0.6);
  S.rim('bxr', -1, 0.8, rbx, 0.6);

  // chains in the foreground
  let chn = '';
  for (const [x, len] of [[4.2, 5.2], [4.9, 4.4]]) { const [cx, cy0] = pr(x, HC, 3), [, cy1] = pr(x, HC - len, 3); for (let y = Math.max(-6, cy0); y < cy1; y += 9) chn += P`M${cx - 2.5} ${y}h5v7h-5Z`; chn += P`M${cx} ${cy1}v8c0 9 13 9 13 0`; }
  S.grp('chn', `<path d="${chn}" fill="none" stroke-width="2"/>`);
  S.use('chn', '#030303');
  S.rim('chn', -0.8, 0.4, C.moon, 0.35);
}

// ───────────────────────────── 5 · Social Club ─────────────────────────────
function club(S, R) {
  const CH = 1.6, F = 300, pr = camera(334, 178, F, CH);
  const XL = -5, XR = 5, ZB = 15, HC = 3.7;
  const q = (pts) => poly(pr, pts);
  S.rect(0, 0, W, H, '#040404');
  const [bl, bt] = pr(XL, HC, ZB), [br, bb] = pr(XR, 0, ZB);
  // black-and-white checkered floor
  S.f(q([[XL, 0, ZB], [XR, 0, ZB], [XR, 0, 1.4], [XL, 0, 1.4]]), '#060606');
  let ck = '';
  const zs = [];
  for (let z = 1.4; z < ZB; z *= 1.16) zs.push(z);
  zs.push(ZB);
  for (let j = 0; j < zs.length - 1; j++) for (let k = 0; k < 10; k++) if ((j + k) % 2) { const x0 = XL + k, x1 = x0 + 1; ck += q([[x0, 0, zs[j]], [x1, 0, zs[j]], [x1, 0, zs[j + 1]], [x0, 0, zs[j + 1]]]); }
  S.ft(ck, S.rad('ck', 330, 212, 300, [[0, '#6a6560'], [0.25, '#353331'], [0.6, '#191817'], [1, '#0c0c0c']]));
  // reflections of the velvet stage on the polished floor
  S.glow(330, 240, 110, 34, C.ember, 0.14, 0.3);
  // walls & ceiling
  S.f(q([[XL, HC, ZB], [XR, HC, ZB], [XR, HC, 1], [XL, HC, 1]]), S.lin('cl', 0, 0, 0, bt, [[0, '#030303'], [1, '#0f0f0f']]));
  S.f(q([[XL, HC, ZB], [XL, HC, 1], [XL, 0, 1], [XL, 0, ZB]]), S.lin('wl', 0, 0, bl, 0, [[0, '#060606'], [1, '#181818']]));
  S.f(q([[XR, HC, ZB], [XR, HC, 1], [XR, 0, 1], [XR, 0, ZB]]), S.lin('wr', W, 0, br, 0, [[0, '#060606'], [1, '#191919']]));
  // wainscot panels on the right wall
  let wp = '';
  for (let z = 2; z < ZB; z += 1.2) wp += line(pr, [XR, 0, z], [XR, 1.2, z]);
  wp += line(pr, [XR, 1.2, 1.5], [XR, 1.2, ZB]);
  S.t(wp, '#000', 1.2, 0.6);
  S.f(P`M${bl} ${bt}H${br}V${bb}H${bl}Z`, '#131313');

  // ── stage with velvet curtains, a microphone in a spotlight ──
  const sx0 = -2.6, sx1 = 2.2, sh = 0.45;
  S.f(boxD(pr, sx0, sx1, 0, sh, ZB - 1.6, ZB, 0, CH), '#0f0f0f');
  S.f(q([[sx0, sh, ZB - 1.6], [sx1, sh, ZB - 1.6], [sx1, 0, ZB - 1.6], [sx0, 0, ZB - 1.6]]), '#090909');
  const [cx0, cy0] = pr(sx0, HC - 0.1, ZB - 0.05), [cx1, cy1] = pr(sx1, sh, ZB - 0.05);
  const cw = cx1 - cx0, folds = 13;
  let fold = '';
  for (let i = 0; i < folds; i++) fold += P`M${cx0 + (i / folds) * cw} ${cy0}h${cw / folds * 0.5}V${cy1}h${-cw / folds * 0.5}Z`;
  S.f(P`M${cx0} ${cy0}H${cx1}V${cy1}H${cx0}Z`, S.lin('cur', 0, cy0, 0, cy1, [[0, '#3a0408'], [0.5, '#6e0910'], [1, '#2a0306']]));
  S.f(fold, '#1a0204', 0.55);
  // curtains drawn back at the sides
  S.f(P`M${cx0} ${cy0}H${cx0 + cw * 0.22}C${cx0 + cw * 0.15} ${cy0 + (cy1 - cy0) * 0.45} ${cx0 + cw * 0.06} ${cy0 + (cy1 - cy0) * 0.6} ${cx0 + cw * 0.12} ${cy1}H${cx0}Z` + P`M${cx1} ${cy0}H${cx1 - cw * 0.22}C${cx1 - cw * 0.15} ${cy0 + (cy1 - cy0) * 0.45} ${cx1 - cw * 0.06} ${cy0 + (cy1 - cy0) * 0.6} ${cx1 - cw * 0.12} ${cy1}H${cx1}Z`, S.lb('cur2', [[0, '#8a0b14'], [0.5, '#5a0710'], [1, '#2a0306']], 1, 0));
  // spotlight
  const [mx, my] = pr(-0.2, sh, ZB - 0.8), [, mt] = pr(-0.2, sh + 1.55, ZB - 0.8);
  S.f(P`M${mx - 6} ${cy0 - 10}h12L${mx + 34} ${my + 4}H${mx - 34}Z`, S.lb('spot', [[0, C.bone, 0.05], [1, C.tung, 0.24]]));
  S.glow(mx, my + 2, 40, 7, C.tung, 0.6);
  S.s(P`M${mx} ${my}V${mt}M${mx - 7} ${my}h14`, '#040404', 1.6);
  S.add(`<ellipse cx="${n(mx)}" cy="${n(mt - 2.5)}" rx="2.4" ry="3.6" fill="#0a0a0a" stroke="${hexA(C.tung, 0.6)}" stroke-width=".6"/>`);
  // neon rose on the back wall
  {
    const [nx, ny] = pr(3.6, 2.6, ZB - 0.02), k = F / ZB;
    const rose = P`M${nx} ${ny}c${-0.18 * k} 0 ${-0.22 * k} ${-0.2 * k} ${-0.04 * k} ${-0.24 * k}c${0.2 * k} ${-0.02 * k} ${0.26 * k} ${0.22 * k} ${0.06 * k} ${0.3 * k}c${-0.26 * k} ${0.08 * k} ${-0.4 * k} ${-0.2 * k} ${-0.22 * k} ${-0.42 * k}c${0.2 * k} ${-0.2 * k} ${0.5 * k} ${-0.06 * k} ${0.44 * k} ${0.24 * k}c${-0.04 * k} ${0.24 * k} ${-0.26 * k} ${0.34 * k} ${-0.44 * k} ${0.22 * k}` +
      P`M${nx} ${ny + 0.3 * k}c${0.02 * k} ${0.3 * k} ${-0.04 * k} ${0.55 * k} ${-0.02 * k} ${0.8 * k}M${nx - 0.01 * k} ${ny + 0.55 * k}c${0.12 * k} ${-0.1 * k} ${0.26 * k} ${-0.08 * k} ${0.32 * k} ${-0.02 * k}c${-0.12 * k} ${0.08 * k} ${-0.22 * k} ${0.06 * k} ${-0.32 * k} ${0.02 * k}`;
    S.glow(nx, ny + 0.2 * k, 60, 50, C.ember, 0.4);
    S.s(rose, C.ember, 3.2, 0.4, ` filter="${S.blur(1.5)}"`);
    S.s(rose, C.hot, 1, 0.95);
  }

  // ── the bar on the left: back bar with bottles, mirror, a lit shelf edge ──
  const bx = -3.35, bh = 1.12;
  S.f(q([[XL, 2.4, 2], [XL, 2.4, ZB - 0.5], [XL, 1.25, ZB - 0.5], [XL, 1.25, 2]]), S.lin('mir', 0, 0, bl, 0, [[0, '#161616'], [1, '#2f2f2f']]));
  let bot = '';
  for (const sh2 of [1.3, 1.85]) for (let z = 2.3; z < ZB - 0.8; z += 0.17) {
    if (R.p(0.12)) continue;
    const hgt = R.r(0.22, 0.34), [x, y] = pr(XL + 0.15, sh2, z), [, t] = pr(XL + 0.15, sh2 + hgt, z), w = 0.035 * F / z;
    if (x + w > 0) bot += P`M${x - w} ${y}V${t + (y - t) * 0.4}L${x - w * 0.4} ${t + (y - t) * 0.15}V${t}H${x + w * 0.4}V${t + (y - t) * 0.15}L${x + w} ${t + (y - t) * 0.4}V${y}Z`;
  }
  S.f(bot, S.lin('bot', 0, 0, bl, 0, [[0, C.amber, 0.4], [0.6, C.warm, 0.5], [1, C.tung, 0.6]]));
  S.s(line(pr, [XL, 1.3, 2], [XL, 1.3, ZB - 0.5]) + line(pr, [XL, 1.85, 2], [XL, 1.85, ZB - 0.5]), '#090909', 3);
  S.s(line(pr, [XL + 0.05, 2.45, 1.5], [XL + 0.05, 2.45, ZB - 0.5]), C.warm, 5, 0.2, ` filter="${S.blur(2)}"`);
  S.s(line(pr, [XL + 0.05, 2.45, 1.5], [XL + 0.05, 2.45, ZB - 0.5]), C.tung, 1.4, 0.8);
  // bartender
  { const [x, y] = pr(-4.3, bh, 8.2); S.grp('btd', `<path d="${manD(x, y, F / 8.2 / 100)}"/>`); S.use('btd', '#050505'); S.rim('btd', -1, 0.6, C.warm, 0.5); }
  // counter: front, top, brass rail
  const counter = q([[bx, bh, 1.6], [bx, bh, ZB - 0.6], [bx, 0, ZB - 0.6], [bx, 0, 1.6]]);
  const ctop = q([[bx, bh, 1.6], [bx, bh, ZB - 0.6], [bx - 0.6, bh, ZB - 0.6], [bx - 0.6, bh, 1.6]]);
  S.f(counter, S.lin('ctr', pr(bx, 0, 2)[0], 0, pr(bx, 0, ZB)[0], 0, [[0, '#090909'], [1, '#232323']]));
  let pan = '';
  for (let z = 2.4; z < ZB - 0.6; z += 1.1) pan += line(pr, [bx, 0.12, z], [bx, bh - 0.12, z]);
  S.t(pan, '#000', 1.4, 0.7);
  S.f(ctop, S.lin('ctop', 0, 0, pr(bx, bh, ZB)[0], 0, [[0, '#242424'], [1, '#625446']]));
  S.s(line(pr, [bx + 0.08, 0.22, 1.6], [bx + 0.08, 0.22, ZB - 0.6]), C.warm, 2, 0.45);

  // ── booths on the right: channel-tufted high backs, drawn far to near ──
  const back = (z) => {
    const [a0, a1] = pr(2.75, 0, z), [b0] = pr(XR, 0, z), [, t] = pr(2.75, 1.12, z), r = (t - a1) * -0.12;
    return { d: P`M${a0} ${a1}V${t + r}Q${a0} ${t} ${a0 + r} ${t}H${b0}V${a1}Z`, a0, a1, b0, t, r };
  };
  const pb = pr(3.5, 0.8, 7.5);
  [10.0, 6.6, 3.2].forEach((z0, bi) => {
    const k = `bth${bi}`, far = back(z0 + 1.9), near = back(z0), [tx, ty] = pr(3.85, 1.22, z0 + 0.95);
    S.grp(k + 'f', `<path d="${far.d}"/>`);
    S.use(k + 'f', '#171717');
    // table, lamp pool and shade
    S.f(boxD(pr, 3.3, 4.4, 0.7, 0.76, z0 + 0.55, z0 + 1.35, 0, CH), '#090909');
    S.glow(tx, ty, 420 / (z0 + 1), 300 / (z0 + 1), C.warm, 0.42, 0.25);
    S.s(P`M${tx} ${ty}V${pr(3.85, 0.76, z0 + 0.95)[1]}`, '#0f0f0f', 40 / (z0 + 1));
    S.f(P`M${tx - 30 / (z0 + 1)} ${ty}h${60 / (z0 + 1)}l${-14 / (z0 + 1)} ${-40 / (z0 + 1)}h${-32 / (z0 + 1)}Z`, S.lb('shade', [[0, C.tung], [1, C.warm, 0.8]]));
    if (bi === 1) { S.grp('pb', `<path d="${manD(pb[0], pb[1], F / 7.5 / 100)}"/>`); S.use('pb', '#040404'); S.rim('pb', -1, 0.8, C.warm, 0.65); }
    S.grp(k, `<path d="${near.d}"/>`);
    S.f(near.d, S.lin(`lt${bi}`, 0, near.t, 0, near.a1, [[0, '#45413d'], [0.15, '#232120'], [1, '#0d0d0d']]));
    let ch = '';
    for (let u = 0.12; u < 1; u += 0.12) ch += P`M${lerp(near.a0, near.b0, u)} ${near.t + 4}V${near.a1 - (near.a1 - near.t) * 0.35}`;
    S.s(ch, '#080808', Math.max(1, 6 / z0), 0.8);
    S.s(P`M${near.a0 + near.r} ${near.t + 1.5}H${near.b0}`, C.warm, Math.max(1, 5 / z0), 0.35);
    S.rim(k, -1, 1, S.rad(`rb${bi}`, tx, ty, 220, [[0, C.tung], [0.4, C.warm, 0.8], [1, C.amber, 0.1]]), 0.7);
  });

  // ── coffered ceiling, lit from below, and a crystal chandelier over the floor ──
  {
    let cf = '';
    for (const x of [-3.4, -1.7, 0, 1.7, 3.4]) cf += line(pr, [x, HC, 2.2], [x, HC, ZB]);
    for (let z = 3; z < ZB; z += 1.6) cf += line(pr, [XL, HC, z], [XR, HC, z]);
    S.s(cf, S.rad('cfl', 322, 100, 260, [[0, C.warm, 0.15], [0.45, C.amber, 0.05], [1, C.amber, 0]]), 2.2);
    const z = 6.4, u = F / z, [cx, top] = pr(-0.3, HC, z), [, cy] = pr(-0.3, 2.85, z);
    S.glow(cx, top + 4, 150, 40, C.warm, 0.3, 0.3);
    S.glow(cx, cy - 6, 70, 40, C.warm, 0.35, 0.25);
    let ch = P`M${cx} ${top}V${cy - 0.55 * u}`;
    const tiers = [[0.15, 1.05, 0.18], [0.38, 0.72, 0.13], [0.58, 0.4, 0.08], [0.74, 0.16, 0.04]];
    let cr = '';
    for (const [dy, r, e] of tiers) {
      const y = cy - dy * u;
      ch += P`M${cx - r * u} ${y}a${r * u} ${e * u} 0 0 0 ${2 * r * u} 0`;
      cr += P`M${cx - r * u} ${y}a${r * u} ${e * u} 0 0 0 ${2 * r * u} 0`;
    }
    S.s(ch, '#090909', 1.2);
    S.s(cr, C.tung, 2.4, 0.9, ` stroke-dasharray=".1 3.4"`);
    S.s(cr, C.warm, 5, 0.25, ` filter="${S.blur(1.5)}"`);
    S.lamp(cx, cy - 0.12 * u, 1.4, C.warm, 0.9, C.tung);
  }
  // ── pendant globes ──
  const pend = [[-3.6, 4.5], [-3.6, 8], [-3.6, 11.5], [1.2, 6.5], [1.2, 11]];
  for (const [x, z] of pend) {
    const [px, py] = pr(x, 2.6, z), [, cy] = pr(x, HC, z), r = 0.16 * F / z;
    S.s(P`M${px} ${cy}V${py - r}`, '#090909', 1);
    S.glow(px, py + r, r * 8, r * 6, C.warm, 0.22, 0.2);
    S.f(P`M${px - r} ${py}a${r} ${r} 0 0 1 ${2 * r} 0Z`, '#161616');
    S.f(P`M${px - r} ${py}h${2 * r}l${-r * 0.3} ${r * 0.35}h${-r * 1.4}Z`, C.tung, 0.9);
    const [, fy] = pr(x, 0, z);
    S.glow(px, fy, r * 7, r * 1.3, C.warm, 0.2, 0.3);
  }

  // ── bar stools and patrons at the bar ──
  let st = '';
  const stools = [3.2, 5.0, 6.8, 8.6, 10.4, 12.2];
  for (const z of stools) {
    const [x, y] = pr(-2.9, 0.78, z), [, y0] = pr(-2.9, 0, z), r = 0.2 * F / z, ry = r * 0.3;
    st += P`M${x - r} ${y}a${r} ${ry} 0 1 0 ${2 * r} 0a${r} ${ry} 0 1 0 ${-2 * r} 0` + P`M${x - 1.5 * 6 / z} ${y}h${3 * 6 / z}V${y0}h${-3 * 6 / z}Z` + P`M${x - r * 0.8} ${y0}a${r * 0.8} ${ry * 0.8} 0 1 0 ${1.6 * r} 0a${r * 0.8} ${ry * 0.8} 0 1 0 ${-1.6 * r} 0`;
  }
  // patrons: two at the bar, leaning on the counter
  const [p1x, p1y] = pr(-2.9, 0.8, 5.0), [p2x, p2y] = pr(-2.9, 0.8, 8.6);
  S.grp('sto', `<path d="${st}"/><path d="${seatedD(p1x, p1y, F / 5 / 100)}"/><path d="${seatedD(p2x, p2y, F / 8.6 / 100)}"/>`);
  S.use('sto', '#040404');
  S.rim('sto', 1, 1, S.rad('rsto', 260, 80, 260, [[0, C.tung], [0.5, C.warm, 0.7], [1, C.amber, 0.2]]), 0.65);
  S.rim('sto', -1, 0.2, S.rad('rsto2', 120, 120, 200, [[0, C.bone], [1, C.mist, 0.2]]), 0.35);
  // cigarette embers
  S.lamp(p1x - 11 * 0.6, p1y - 70 * 0.6, 0.9, C.ember, 0.9, C.hot);

  // ── cigar smoke in layers ──
  const smoke = P`M80 120C180 96 300 132 420 110S580 98 640 118L640 150C540 136 430 158 300 146S120 148 60 152Z` + P`M0 190C120 176 220 196 330 184S500 170 600 186L600 206C500 196 400 212 300 204S110 208 0 214Z`;
  S.f(smoke, C.parch, 0.07, ` filter="${S.blur(8)}"`);
  S.motes(R, 30, 40, 40, 600, 280, 0.4, 0.9, C.warm, 0.3);
}

// ───────────────────────────── city skyline (penthouse, mansion, fortress) ─────────────────────────────
/** A row of buildings standing on baseY between x0 and x1. Heights in px. Returns { d, win, tops } path data. */
function skylineD(R, x0, x1, baseY, hMin, hMax, wMin, wMax, winP = 0.3, winS = 2) {
  let d = '', win = '', x = x0;
  const tops = [];
  while (x < x1) {
    const w = R.r(wMin, wMax), h = R.r(hMin, hMax) * (R.p(0.15) ? 1.5 : 1), top = baseY - h, kind = R.f();
    d += P`M${x} ${baseY}V${top}`;
    if (kind < 0.2 && w > 8) { const sw = w * 0.3; d += P`H${x + sw}V${top - h * 0.12}H${x + w - sw}V${top}`; } // setback crown
    else if (kind < 0.3) { d += P`H${x + w / 2 - 0.6}V${top - h * 0.25}h1.2V${top}`; tops.push([x + w / 2, top - h * 0.25]); } // spire
    else if (kind < 0.38 && w > 7) { d += P`Q${x + w / 2} ${top - w * 0.7} ${x + w} ${top}`; d += P`H${x + w}`; } // dome
    d += P`H${x + w}V${baseY}Z`;
    if (kind >= 0.3 && kind < 0.36) tops.push([x + w / 2, top]);
    for (let yy = top + 3; yy < baseY - 2; yy += winS * 2.2) for (let xx = x + 2; xx < x + w - 2; xx += winS * 2.2) if (R.p(winP)) win += `M${Math.round(xx)} ${Math.round(yy)}h${winS}v${winS}h${-winS}Z`;
    x += w + R.r(0, wMin * 0.3);
  }
  return { d, win, tops };
}
/** Standing man seen from behind (or in silhouette), feet at (x, y), sc px per cm, holding a glass in his right hand. */
function standingD(x, y, sc) {
  const X = (u) => n(x + u * sc), Y = (v) => n(y - v * sc);
  const pts = [['M', -14, 0], ['L', -12, 4], ['L', -11, 78], ['C', -16, 82, -21, 96, -22, 110], ['C', -24, 126, -24, 140, -21, 146], ['C', -18, 150, -12, 152, -8, 154],
    ['L', -6, 160], ['C', -9, 163, -9, 172, -7, 176], ['C', -5, 181, 5, 181, 7, 176], ['C', 9, 172, 9, 163, 6, 160], ['L', 8, 154], ['C', 12, 152, 18, 150, 21, 146],
    ['C', 24, 140, 25, 126, 25, 112], ['L', 27, 90], ['C', 28, 86, 30, 84, 31, 86], ['L', 29, 108], ['L', 24, 110], ['C', 23, 96, 18, 84, 12, 78], ['L', 13, 4], ['L', 15, 0], ['L', 2, 0], ['L', 1, 62], ['L', -1, 62], ['L', -2, 0], ['Z']];
  return pts.map(([c, ...v]) => c + v.map((t, i) => (i % 2 ? Y(t) : X(t))).join(' ')).join('');
}

// ───────────────────────────── 6 · Penthouse ─────────────────────────────
function penthouse(S, R) {
  const CH = 1.6, F = 280, pr = camera(320, 162, F, CH);
  const XL = -6.4, XR = 6.4, ZW = 7, HC = 3.5;
  const q = (pts) => poly(pr, pts);
  S.rect(0, 0, W, H, '#040404');
  const [wl, wt] = pr(XL, HC, ZW), [wr, wb] = pr(XR, 0, ZW), [, hy] = pr(0, CH, ZW);
  // ── the view: sky, the city far below, a few towers rising past the horizon ──
  S.add(`<g clip-path="${S.def('win', (id) => `<clipPath id="${id}"><path d="M${n(wl)} ${n(wt)}H${n(wr)}V${n(wb)}H${n(wl)}Z"/></clipPath>`)}">`);
  S.rect(wl, wt, wr - wl, wb - wt, S.lin('sky', 0, wt, 0, wb, [[0, '#080808'], [0.36, '#1c1b1a'], [0.44, '#3a2426'], [0.5, '#8a1822'], [0.58, '#7a1820'], [0.66, '#3a1c1e'], [1, '#121212']]));
  S.glow(330, hy, 300, 40, C.ember, 0.3, 0.4);
  // moon veiled by cloud
  S.add(`<circle cx="470" cy="${n(wt + 22)}" r="11" fill="${C.moon}" opacity=".85"/>`);
  S.glow(470, wt + 22, 60, 50, C.moon, 0.22);
  S.f(P`M380 ${wt + 30}C420 ${wt + 18} 470 ${wt + 34} 540 ${wt + 24}C520 ${wt + 40} 430 ${wt + 44} 380 ${wt + 30}Z`, '#111111', 0.85, ` filter="${S.blur(3)}"`);
  // city layers: far (tiny, hazy) to near (bigger, darker)
  const far = skylineD(R, wl - 10, wr + 10, hy + 8, 2, 12, 3, 9, 0.16, 1);
  S.f(far.d, '#2a2827', 0.9);
  S.ft(far.win, C.bone, 0.3);
  const mid = skylineD(R, wl - 10, wr + 10, hy + 26, 6, 26, 6, 16, 0.12, 1.2);
  S.f(mid.d, '#161616');
  S.ft(mid.win, C.warm, 0.4);
  const tall = skylineD(R, wl + 20, wr - 20, hy + 52, 20, 70, 12, 26, 0.1, 1.5);
  S.f(tall.d, S.lin('tall', 0, hy - 40, 0, hy + 52, [[0, '#151515'], [1, '#070707']]));
  S.ft(tall.win, C.warm, 0.45);
  for (const [x, y] of [...tall.tops, ...mid.tops].slice(0, 6)) S.lamp(x, y - 1, 0.9, C.ember, 0.9, C.hot);
  // street grid glow at the bottom
  S.rect(wl, hy + 50, wr - wl, wb - hy - 50, S.lin('glw', 0, hy + 50, 0, wb, [[0, C.warm, 0.04], [1, C.warm, 0.16]]));
  // rain on the glass: streaks and beads
  S.rain(R, 70, wl, wt, wr, wb, 0.03, 6, 22, C.bone, 0.6, 0.3);
  S.motes(R, 60, wl, wt, wr, wb, 0.5, 1.3, C.bone, 0.3);
  S.add('</g>');
  // mullions and frame
  let mul = '';
  for (let x = XL; x <= XR + 0.01; x += 1.6) mul += line(pr, [x, 0, ZW], [x, HC, ZW]);
  S.s(mul, '#040404', 3);
  S.s(line(pr, [XL, 0.12, ZW], [XR, 0.12, ZW]), '#040404', 4);
  // walls, ceiling and floor
  S.f(q([[XL, HC, ZW], [XL, HC, 1], [XL, 0, 1], [XL, 0, ZW]]), S.lin('wl', 0, 0, wl, 0, [[0, '#050505'], [1, '#161616']]));
  S.f(q([[XR, HC, ZW], [XR, HC, 1], [XR, 0, 1], [XR, 0, ZW]]), S.lin('wr', W, 0, wr, 0, [[0, '#050505'], [1, '#191919']]));
  S.f(q([[XL, HC, ZW], [XR, HC, ZW], [XR, HC, 1], [XL, HC, 1]]), S.lin('cl', 0, 0, 0, wt, [[0, '#020202'], [1, '#0c0c0c']]));
  S.f(q([[XL, 0, ZW], [XR, 0, ZW], [XR, 0, 1], [XL, 0, 1]]), S.lin('fl', 0, wb, 0, H, [[0, '#151515'], [0.4, '#090909'], [1, '#040404']]));
  // window light reflected in the polished floor
  // the glass wall mirrored in the polished floor: vertical, fading, broken by the mullions
  let refl = '';
  for (let x = XL; x < XR - 0.1; x += 1.6) { const [a] = pr(x + 0.06, 0, ZW), [b] = pr(x + 1.54, 0, ZW); refl += P`M${a} ${wb + 2}H${b}V${wb + 90}H${a}Z`; }
  S.f(refl, S.lin('refl', 0, wb, 0, wb + 90, [[0, C.bone, 0.2], [0.25, C.mist, 0.08], [1, C.mist, 0]]));
  S.f(refl, S.lin('refl2', 0, wb, 0, wb + 40, [[0, C.tung, 0.1], [1, C.tung, 0]]));
  // recessed ceiling lights
  for (const x of [-3.2, 0, 3.2]) { const [a, b] = pr(x, HC, 3.5); S.glow(a, b + 2, 24, 4, C.warm, 0.6); }

  // ── rug, coffee table, lounge chair, arc lamp ──
  const ct = boxD(pr, -2.65, -2.15, 0.5, 0.55, 3.55, 4.0, 0, CH) + q([[-2.42, 0.5, 3.78], [-2.38, 0.5, 3.78], [-2.38, 0, 3.78], [-2.42, 0, 3.78]]);
  // arc lamp from the left, warm pool over the chair
  const [lb0, lb1] = pr(-4.6, 0, 3.2), [lx, ly] = pr(-2.6, 1.9, 3.6), [la, lt] = pr(-4.4, 2.3, 3.3);
  S.glow(lx, ly + 30, 140, 110, C.warm, 0.22, 0.25);
  S.glow(lx, pr(-2.6, 0, 3.6)[1], 140, 26, C.warm, 0.3, 0.3);
  // lounge chair (profile, facing the window)
  const [cx, cy] = pr(-3.25, 0, 3.4), k = F / 3.4;
  const chair = P`M${cx - 0.2 * k} ${cy - 0.05 * k}L${cx - 0.1 * k} ${cy - 0.38 * k}C${cx - 0.3 * k} ${cy - 0.45 * k} ${cx - 0.52 * k} ${cy - 0.7 * k} ${cx - 0.55 * k} ${cy - 0.95 * k}C${cx - 0.5 * k} ${cy - 1.0 * k} ${cx - 0.42 * k} ${cy - 0.98 * k} ${cx - 0.38 * k} ${cy - 0.9 * k}C${cx - 0.3 * k} ${cy - 0.7 * k} ${cx - 0.1 * k} ${cy - 0.55 * k} ${cx + 0.3 * k} ${cy - 0.52 * k}C${cx + 0.42 * k} ${cy - 0.5 * k} ${cx + 0.44 * k} ${cy - 0.4 * k} ${cx + 0.36 * k} ${cy - 0.36 * k}L${cx + 0.2 * k} ${cy - 0.34 * k}L${cx + 0.3 * k} ${cy - 0.02 * k}H${cx + 0.24 * k}L${cx + 0.1 * k} ${cy - 0.33 * k}H${cx - 0.04 * k}L${cx - 0.14 * k} ${cy - 0.05 * k}Z`;
  const lamp = P`M${lb0 - 14} ${lb1}h28v-4h-12V${lt + 10}C${lb0 + 2} ${lt - 30} ${lx - 40} ${lt - 34} ${lx + 2} ${ly - 12}l-2 2C${lx - 42} ${lt - 30} ${lb0 + 4} ${lt - 26} ${lb0 - 1} ${lt + 10}V${lb1 - 4}h-13Z` + P`M${lx - 14} ${ly - 2}C${lx - 12} ${ly - 14} ${lx + 12} ${ly - 14} ${lx + 14} ${ly - 2}Z`;
  S.grp('lv', `<path d="${chair + lamp + ct}"/>`);
  S.use('lv', '#040404');
  S.rim('lv', 0.6, 1.2, S.rad('rlv', lx, ly, 160, [[0, C.tung], [0.5, C.warm, 0.7], [1, C.amber, 0.1]]), 0.75);
  S.rim('lv', 1.1, 0, S.rad('rlv2', 320, 160, 300, [[0, C.bone], [1, C.mist, 0.3]]), 0.55);
  S.lamp(lx, ly, 3, C.warm, 1);
  // decanter and glass on the coffee table
  { const [x, y] = pr(-2.4, 0.55, 3.75), u = F / 3.75 / 100; S.f(P`M${x - 5 * u} ${y}v${-12 * u}c0-5 ${3 * u}-7 ${3 * u}-11v${-5 * u}h${4 * u}v${5 * u}c0 4 ${3 * u} 6 ${3 * u} 11v${12 * u}Z`, C.warm, 0.35); }

  // ── the boss at the glass ──
  {
    const [fx, fy] = pr(-0.5, 0, 6.0), sc = F / 6.0 / 100;
    S.grp('boss', `<path d="${standingD(fx, fy, sc)}"/>`);
    S.use('boss', '#030303');
    S.rim('boss', -0.8, 0.5, S.rad('rbs', 330, 170, 200, [[0, C.tung], [0.4, C.bone], [1, C.mist, 0.3]]), 0.9);
    S.rim('boss', 0.8, 0.5, S.rad('rbs', 330, 170, 200, []), 0.7);
    S.glow(fx + 30 * sc, fy - 108 * sc, 5, 5, C.warm, 0.8);
    // reflection in the floor
    S.f(`M${n(fx - 14 * sc)} ${n(fy)}h${n(28 * sc)}l${n(6 * sc)} ${n(60 * sc)}h${n(-40 * sc)}Z`, '#000000', 0.5);
  }

  // ── grand piano, lid raised, silhouetted against the city ──
  {
    const [px, py] = pr(2.0, 0, 5.0), k2 = F / 5.0;
    const X = (u) => px + u * k2, Y = (v) => py - v * k2;
    const body = P`M${X(-0.75)} ${Y(0.98)}L${X(-0.75)} ${Y(0.66)}H${X(0.2)}C${X(0.6)} ${Y(0.66)} ${X(0.8)} ${Y(0.7)} ${X(1.05)} ${Y(0.74)}C${X(1.45)} ${Y(0.8)} ${X(1.7)} ${Y(0.82)} ${X(1.72)} ${Y(0.9)}L${X(1.72)} ${Y(0.98)}Z`;
    const lid = P`M${X(-0.5)} ${Y(1.0)}L${X(1.18)} ${Y(1.8)}C${X(1.42)} ${Y(1.74)} ${X(1.64)} ${Y(1.34)} ${X(1.71)} ${Y(1.02)}Z`;
    const legs = P`M${X(-0.66)} ${Y(0.66)}h${0.08 * k2}l-1 ${0.66 * k2}h${-0.07 * k2}ZM${X(1.45)} ${Y(0.72)}h${0.08 * k2}l1 ${0.72 * k2}h${-0.07 * k2}ZM${X(0.4)} ${Y(0.68)}h${0.06 * k2}V${py - 0.08 * k2}h${-0.06 * k2}Z`;
    const prop = P`M${X(0.86)} ${Y(1.0)}L${X(0.98)} ${Y(1.6)}`;
    const bench = P`M${X(-1.25)} ${Y(0.5)}h${0.42 * k2}v${0.06 * k2}h${-0.42 * k2}ZM${X(-1.22)} ${Y(0.44)}h${0.04 * k2}v${0.44 * k2}h${-0.04 * k2}ZM${X(-0.89)} ${Y(0.44)}h${0.04 * k2}v${0.44 * k2}h${-0.04 * k2}Z`;
    const stand = P`M${X(-0.46)} ${Y(0.98)}L${X(-0.36)} ${Y(1.24)}h${0.04 * k2}L${X(-0.4)} ${Y(0.98)}Z`;
    S.grp('pno', `<path d="${body + lid + legs + bench + stand}"/><path d="${prop}" fill="none" stroke-width="1.5"/>`);
    S.use('pno', '#030303');
    S.f(lid, S.lin('lid', X(-0.5), 0, X(1.7), 0, [[0, '#151515'], [0.6, '#3c3a37', 0.9], [1, '#151515']]));
    S.rim('pno', -0.7, 1, S.rad('rpn', 300, 150, 320, [[0, C.tung], [0.3, C.bone], [1, C.mist, 0.3]]), 0.85);
    S.s(P`M${X(-0.72)} ${Y(0.9)}H${X(0.15)}`, C.bone, 1, 0.3);
  }
}

// ───────────────────────────── 7 · Mansion ─────────────────────────────
/** Italian cypress: a tall flame of foliage with ragged edges. (x, y) = base, h = height px. */
function cypressD(R, x, y, h) {
  const w = h * 0.13, pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, half = w * Math.sin(Math.PI * Math.pow(t, 0.75)) * (1 - t * 0.25); pts.push([t, half * R.r(0.85, 1.12)]); }
  let d = P`M${x - 2} ${y}`;
  for (const [t, hw] of pts) d += P`L${x - hw} ${y - t * h}`;
  for (let i = pts.length - 1; i >= 0; i--) d += P`L${x + pts[i][1] * R.r(0.9, 1.1)} ${y - pts[i][0] * h}`;
  return d + P`L${x + 2} ${y}Z`;
}
function mansion(S, R) {
  const CH = 5.5, F = 330, pr = camera(320, 148, F, CH);
  const q = (pts) => poly(pr, pts);
  // sky, moon, clouds
  S.rect(0, 0, W, H, S.lin('sky', 0, 0, 0, 150, [[0, '#040404'], [0.45, '#171717'], [0.75, '#2a2626'], [0.87, '#5a141a'], [1, '#7a1018']]));
  S.add(`<circle cx="528" cy="48" r="15" fill="${C.moon}"/>`);
  S.glow(528, 48, 90, 80, C.moon, 0.22, 0.2);
  S.f(P`M400 60C450 44 520 66 620 52C600 72 490 80 400 60ZM40 34C110 22 180 42 250 32C220 50 120 52 40 34Z`, '#151515', 0.9, ` filter="${S.blur(4)}"`);
  S.f(P`M0 150C80 136 160 144 240 138S420 132 500 142S600 134 640 140V170H0Z`, '#151515');
  S.rect(0, 146, W, 214, S.lin('lawn', 0, 146, 0, H, [[0, '#151515'], [0.4, '#0c0c0c'], [1, '#030303']]));
  // hedges framing the lawn
  let hedge = '';
  for (const sx of [-1, 1]) hedge += q([[sx * 5.5, 0, 36], [sx * 18, 0, 36], [sx * 18, 0.9, 36], [sx * 5.5, 0.9, 36]]) + q([[sx * 5.5, 0.9, 12], [sx * 5.5, 0.9, 36], [sx * 5.5, 0, 36], [sx * 5.5, 0, 12]]) + q([[sx * 5.5, 0.9, 12], [sx * 6.4, 0.9, 12], [sx * 6.4, 0.9, 36], [sx * 5.5, 0.9, 36]]);
  S.f(hedge, '#080808');

  // ── the house ──
  const HZ = 40, k = F / HZ;
  const hx = (x) => pr(x, 0, HZ)[0], hy = (y) => pr(0, y, HZ)[1];
  const wing = (x0, x1, top) => P`M${hx(x0)} ${hy(0)}V${hy(top)}H${hx(x1)}V${hy(0)}Z`;
  // roof planes seen from above
  const roof = q([[-19.4, 9.5, HZ], [19.4, 9.5, HZ], [17.5, 11.5, HZ + 4], [-17.5, 11.5, HZ + 4]]);
  S.f(roof, '#111111');
  let house = wing(-19, 19, 9.5) + wing(-7, 7, 11) + P`M${hx(-7.6)} ${hy(11)}L${hx(0)} ${hy(15.2)}L${hx(7.6)} ${hy(11)}Z`;
  house += P`M${hx(-19.4)} ${hy(9.5)}h${38.8 * k}v${-0.5 * k}h${-38.8 * k}Z`;
  for (const x of [-15, -11, 11, 15]) house += q([[x - 0.6, 9.5, HZ + 1.5], [x + 0.6, 9.5, HZ + 1.5], [x + 0.6, 12, HZ + 1.5], [x - 0.6, 12, HZ + 1.5]]);
  S.f(house, S.lin('house', 0, hy(15), 0, hy(0), [[0, '#3c3936'], [0.4, '#282624'], [1, '#121212']]));
  S.f(house, S.rad('uplit', 320, hy(0), 190, [[0, C.warm, 0.26], [0.6, C.amber, 0.07], [1, C.amber, 0]]));
  let bal = '';
  for (let x = -18.6; x < 18.6; x += 0.7) if (Math.abs(x) > 7.3) bal += P`M${hx(x)} ${hy(9.5)}v${-1 * k}`;
  S.s(bal + P`M${hx(-19)} ${hy(10.5)}H${hx(-7.3)}M${hx(7.3)} ${hy(10.5)}H${hx(19)}`, '#1e1e1e', 1.2);
  let wl = '', wd = '';
  for (const fl of [1.2, 5.2]) for (let x = -17.5; x < 18; x += 2.5) {
    if (Math.abs(x) < 6.2) continue;
    const r2 = `M${n(hx(x - 0.6))} ${n(hy(fl + 2.4))}h${n(1.2 * k)}v${n(2.4 * k)}h${n(-1.2 * k)}Z`;
    if (R.p(0.7)) wl += r2; else wd += r2;
  }
  S.f(wl, S.lb('wlit', [[0, C.tung], [1, C.warm]]), 0.9);
  S.f(wd, '#090909');
  // mullions on every window
  let mu = '';
  for (const fl of [1.2, 5.2]) for (let x = -17.5; x < 18; x += 2.5) if (Math.abs(x) >= 6.2) mu += P`M${hx(x)} ${hy(fl + 2.4)}v${2.4 * k}M${hx(x - 0.6)} ${hy(fl + 1.5)}h${1.2 * k}`;
  S.s(mu, '#111111', 0.9);
  // a figure at one lit window
  { const [x, y] = [hx(12.5), hy(5.2)]; S.f(manD(x, y, k / 100 * 1.2), '#222222', 0.9); }
  // portico
  let cols = '';
  for (const x of [-6, -3.6, -1.2, 1.2, 3.6, 6]) cols += P`M${hx(x - 0.32)} ${hy(1.2)}V${hy(10.6)}h${0.64 * k}V${hy(1.2)}Z`;
  S.f(P`M${hx(-7)} ${hy(1.2)}V${hy(10.6)}H${hx(7)}V${hy(1.2)}Z`, '#0a0a0a');
  S.f(P`M${hx(-1.1)} ${hy(1.2)}V${hy(4.4)}h${2.2 * k}V${hy(1.2)}Z`, S.lb('door', [[0, C.tung], [1, C.warm]]));
  for (const x of [-4.8, 2.4]) S.f(P`M${hx(x)} ${hy(8.2)}h${2.4 * k}v${2.6 * k}h${-2.4 * k}Z`, C.warm, 0.7);
  S.glow(320, hy(2.6), 80, 40, C.warm, 0.45);
  S.f(cols, S.lb('col', [[0, '#8a7e72'], [0.45, '#353230'], [1, '#121212']], 1, 0));
  S.f(P`M${hx(-7.6)} ${hy(10.6)}h${15.2 * k}v${-0.5 * k}h${-15.2 * k}Z`, '#303030');
  S.f(q([[-7.5, 1.2, HZ], [7.5, 1.2, HZ], [8.5, 0, HZ - 1.6], [-8.5, 0, HZ - 1.6]]), '#242424');
  // ── forecourt: drive, fountain ring, cypresses, lamp posts ──
  S.f(q([[-2.6, 0, HZ - 1.6], [2.6, 0, HZ - 1.6], [2.8, 0, 7], [-2.8, 0, 7]]), S.lin('drv', 0, hy(0), 0, H, [[0, '#313131'], [0.5, '#181818'], [1, '#090909']]));
  const FZ = 23, ring = (r) => { const [cx] = pr(0, 0, FZ), [, fy] = pr(0, 0, FZ - r), [, by] = pr(0, 0, FZ + r); return [cx, (fy + by) / 2, r * F / FZ, (fy - by) / 2]; };
  { const [cx, cy, rx, ry] = ring(7.5); S.add(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="#34312e"/>`); const [, cy2, rx2, ry2] = ring(4.4); S.add(`<ellipse cx="${n(cx)}" cy="${n(cy2)}" rx="${n(rx2)}" ry="${n(ry2)}" fill="#0c0606"/>`); }
  let cy1 = '';
  for (const z of [33, 28, 23, 18]) for (const sx of [-1, 1]) { const [x, y] = pr(sx * 12, 0, z), [, t] = pr(0, 8, z); cy1 += cypressD(R, x, y, y - t); }
  S.grp('cyp', `<path d="${cy1}"/>`);
  S.use('cyp', '#040404');
  S.rim('cyp', 0, 1.3, S.rad('rcy', 528, 48, 520, [[0, C.moon, 0.8], [0.4, C.mist, 0.55], [1, C.ash, 0.3]]), 0.6);
  S.rim('cyp', 0.8, 0, S.rad('rcy2', 320, 220, 200, [[0, C.warm], [1, C.amber, 0]]), 0.5);
  for (const z of [33, 26, 19, 12]) for (const sx of [-1, 1]) {
    const [x, y] = pr(sx * 3.6, 0, z), [, t] = pr(sx * 3.6, 3.2, z), w = Math.max(1, 0.12 * F / z);
    S.glow(x, y, 3.6 * F / z, 1.1 * F / z, C.warm, 0.3);
    S.f(P`M${x - w / 2} ${y}V${t}h${w}V${y}Z`, '#040404');
    S.glow(x, t - w, 0.9 * F / z, 0.9 * F / z, C.warm, 0.45, 0.25);
    S.f(P`M${x - w * 1.3} ${t - w * 2.4}h${w * 2.6}l${-w * 0.4} ${w * 1.8}h${-w * 1.8}Z`, C.tung, 0.85);
  }
  // fountain: pool, pedestal, two basins, water arcs lit from below
  {
    const [fx, fy] = pr(0, 0, FZ), u = F / FZ;
    const basin = (y, r, d) => P`M${fx - r * u} ${fy - y * u}C${fx - r * u} ${fy - (y - d) * u} ${fx + r * u} ${fy - (y - d) * u} ${fx + r * u} ${fy - y * u}Z`;
    const ftn = P`M${fx - 0.4 * u} ${fy - 0.3 * u}L${fx - 0.2 * u} ${fy - 0.7 * u}V${fy - 1.9 * u}h${0.4 * u}V${fy - 0.7 * u}L${fx + 0.4 * u} ${fy - 0.3 * u}Z` + basin(2.0, 2.0, 0.65) + P`M${fx - 0.2 * u} ${fy - 1.9 * u}V${fy - 3.1 * u}h${0.4 * u}V${fy - 1.9 * u}Z` + basin(3.2, 0.95, 0.42) + P`M${fx - 0.12 * u} ${fy - 3.1 * u}V${fy - 3.8 * u}h${0.24 * u}V${fy - 3.1 * u}Z`;
    S.glow(fx, fy - 1.5 * u, 80, 60, C.warm, 0.28);
    S.add(`<ellipse cx="${n(fx)}" cy="${n(fy - 0.2 * u)}" rx="${n(4.2 * u)}" ry="${n(1.0 * u)}" fill="${S.rad('pool', fx, fy, 4.2 * u, [[0, C.warm, 0.5], [0.6, C.amber, 0.2], [1, C.amber, 0.05]])}"/>`);
    S.grp('ftn', `<path d="${ftn}"/>`);
    S.use('ftn', '#090909');
    S.rim('ftn', 0, -1, S.rad('rft', fx, fy, 60, [[0, C.tung], [1, C.warm, 0.4]]), 0.8);
    S.rim('ftn', 0, 1, C.moon, 0.3);
    let wa = '';
    for (const sx of [-1, 1]) for (const [y0, x0, x1, y1] of [[3.8, 0.1, 0.9, 3.2], [3.2, 0.9, 2.0, 2.0], [2.0, 1.95, 3.5, 0.3]]) wa += P`M${fx + sx * x0 * u} ${fy - y0 * u}Q${fx + sx * (x0 + (x1 - x0) * 0.4) * u} ${fy - (y0 + 0.45) * u} ${fx + sx * x1 * u} ${fy - y1 * u}`;
    S.s(wa, C.bone, 0.9, 0.6);
    S.s(wa, C.tung, 3, 0.14, ` filter="${S.blur(1.5)}"`);
    S.motes(R, 16, fx - 3.4 * u, fy - 4 * u, fx + 3.4 * u, fy - 0.3 * u, 0.4, 0.8, C.bone, 0.6);
  }
  // limousine waiting at the steps
  {
    S.f(q([[-12.5, 0, HZ - 1.6], [-2.6, 0, HZ - 1.6], [-2.6, 0, HZ - 5.2], [-12.5, 0, HZ - 5.2]]), '#272727');
    const z = HZ - 3.4, s2 = F / z, [lx, ly] = pr(-10.6, 0, z);
    S.glow(lx + 3.2 * s2, ly, 4.4 * s2, 0.5 * s2, '#000000', 0.8, 0.5);
    S.f(sedanD(lx, ly, s2 * 1.2), '#050505'); S.s(P`M${lx + 0.3 * s2} ${ly - 0.75 * s2}H${lx + 5.8 * s2}`, C.warm, 0.7, 0.5); S.lamp(lx + 0.06 * s2, ly - 0.66 * s2, 0.9, C.ember, 0.9, C.hot); }
  S.f(P`M0 200C140 186 260 208 380 196S560 186 640 198V230C520 222 400 236 260 226S80 230 0 228Z`, C.parch, 0.05, ` filter="${S.blur(6)}"`);

  // ── foreground: stone pillars with lanterns and the closed iron gates ──
  const GZ = 8;
  let pil = '', bars = '';
  for (const sx of [-1, 1]) {
    pil += boxD(pr, sx * 3.5 - 0.55, sx * 3.5 + 0.55, 0, 3.4, GZ - 0.5, GZ + 0.6, 0, CH);
    pil += q([[sx * 3.5 - 0.72, 3.4, GZ - 0.65], [sx * 3.5 + 0.72, 3.4, GZ - 0.65], [sx * 3.5 + 0.72, 3.62, GZ - 0.65], [sx * 3.5 - 0.72, 3.62, GZ - 0.65]]);
    // low railings running off to the sides
    for (let x = 4.3; x < 16; x += 0.32) bars += line(pr, [sx * x, 0, GZ], [sx * x, 1.5, GZ]);
    bars += line(pr, [sx * 4.1, 1.35, GZ], [sx * 16, 1.35, GZ]);
  }
  for (let x = -2.9; x <= 2.91; x += 0.29) {
    const top = 2.5 + 0.45 * Math.cos((x / 2.9) * Math.PI * 0.5);
    bars += line(pr, [x, 0, GZ], [x, top, GZ]);
    const [a, b] = pr(x, top, GZ);
    bars += P`M${a} ${b - 7}l-2.2 6h4.4Z`;
  }
  for (const yy of [0.35, 1.1, 2.3]) bars += line(pr, [-2.95, yy, GZ], [2.95, yy, GZ]);
  bars += line(pr, [0, 0, GZ], [0, 3.1, GZ]);
  { const [cx, cy] = pr(0, 1.7, GZ), rr = 0.42 * F / GZ; bars += P`M${cx - rr} ${cy}a${rr} ${rr} 0 1 1 ${2 * rr} 0a${rr} ${rr} 0 1 1 ${-2 * rr} 0M${cx - rr * 0.55} ${cy}a${rr * 0.55} ${rr * 0.55} 0 1 1 ${rr * 1.1} 0a${rr * 0.55} ${rr * 0.55} 0 1 1 ${-rr * 1.1} 0`; }
  S.grp('gates', `<path d="${bars}" fill="none" stroke-width="2.4"/>`);
  S.use('gates', '#030303');
  S.rim('gates', 0, 1, S.rad('rg', 320, 160, 260, [[0, C.warm], [0.5, C.amber, 0.6], [1, C.ash, 0.2]]), 0.65);
  S.grp('pil', `<path d="${pil}"/>`);
  S.use('pil', '#090909');
  S.f(pil, S.lb('pilg', [[0, '#2c2a28', 0.8], [1, '#000000', 0]]));
  S.rim('pil', 0, 1, C.warm, 0.4);
  for (const sx of [-1, 1]) { const [x, y] = pr(sx * 3.5, 4.0, GZ - 0.6), w = 0.22 * F / GZ; S.f(P`M${x - w} ${y + w * 1.6}h${2 * w}l${-w * 0.3} ${-w * 2.6}h${-w * 1.4}Z`, '#090909'); S.lamp(x, y + w * 0.3, w * 0.55, C.warm, 1.2); }
}

// ───────────────────────────── 8 · Compound ─────────────────────────────
/** Coils of razor wire along a horizontal line from x0 to x1 at y, loop radius r (px). */
function razorD(x0, x1, y, r) {
  let d = '';
  const step = r * 0.9;
  for (let x = x0; x < x1; x += step) d += P`M${x} ${y}c${-r * 0.7} ${-r * 0.2} ${-r * 0.5} ${-r * 1.6} ${r * 0.35} ${-r * 1.7}c${r * 0.9} 0 ${r * 1.1} ${r * 1.2} ${r * 0.45} ${r * 1.7}`;
  return d;
}
/** Boxy armoured SUV seen from the front. (x, y) = ground centre, s = px per metre. Returns body path and headlight centres. */
function suvFrontD(x, y, s) {
  const X = (u) => n(x + u * s), Y = (v) => n(y - v * s);
  const d = `M${X(-1.0)} ${Y(0.08)}V${Y(0.55)}L${X(-1.02)} ${Y(1.05)}L${X(-0.86)} ${Y(1.12)}L${X(-0.74)} ${Y(1.85)}H${X(0.74)}L${X(0.86)} ${Y(1.12)}L${X(1.02)} ${Y(1.05)}L${X(1.0)} ${Y(0.55)}V${Y(0.08)}H${X(0.72)}V${Y(-0.02)}H${X(0.42)}V${Y(0.08)}H${X(-0.42)}V${Y(-0.02)}H${X(-0.72)}V${Y(0.08)}Z` +
    `M${X(-1.12)} ${Y(1.2)}h${n(0.14 * s)}v${n(0.12 * s)}h${n(-0.14 * s)}ZM${X(0.98)} ${Y(1.2)}h${n(0.14 * s)}v${n(0.12 * s)}h${n(-0.14 * s)}Z`;
  const glass = `M${X(-0.7)} ${Y(1.17)}L${X(-0.62)} ${Y(1.72)}H${X(0.62)}L${X(0.7)} ${Y(1.17)}Z`;
  const grille = `M${X(-0.46)} ${Y(0.5)}h${n(0.92 * s)}v${n(-0.3 * s)}h${n(-0.92 * s)}Z`;
  return { d, glass, grille, lights: [[x - 0.78 * s, y - 0.72 * s], [x + 0.78 * s, y - 0.72 * s]] };
}
function compound(S, R) {
  const CH = 1.7, F = 320, pr = camera(320, 200, F, CH);
  const q = (pts) => poly(pr, pts);
  S.rect(0, 0, W, H, S.lin('sky', 0, 0, 0, 220, [[0, '#040404'], [0.4, '#171717'], [0.52, '#2a2626'], [0.62, '#5a141a'], [0.7, '#6a1018'], [1, '#3a1a1c']]));
  // the house behind the walls: a long modernist block, lit bands of glass
  const HZ = 44;
  // a modernist villa: stacked slabs, deep overhangs, glass that is lit here and there
  const blk = q([[-17, 0, HZ], [17, 0, HZ], [17, 10.4, HZ], [-17, 10.4, HZ]]) + q([[-7, 10.4, HZ + 2], [10, 10.4, HZ + 2], [10, 14.2, HZ + 2], [-7, 14.2, HZ + 2]]);
  S.f(blk, '#0d0d0d');
  S.grp('vl', `<path d="${blk}"/>`);
  S.rim('vl', 0, 1, S.rad('rvl', 320, 60, 260, [[0, C.bone, 0.7], [0.5, C.mist, 0.5], [1, C.ash, 0.2]]), 0.6);
  let lit = '', dim = '';
  for (const [y0, y1, x0, x1, zz] of [[7.0, 9.6, -16, 16, HZ], [11.0, 13.6, -6.2, 9.2, HZ + 2]]) for (let x = x0; x < x1 - 0.1; x += 1.6) {
    const pane = q([[x + 0.12, y0, zz], [x + 1.48, y0, zz], [x + 1.48, y1, zz], [x + 0.12, y1, zz]]);
    if (R.p(0.45)) lit += pane; else dim += pane;
  }
  S.f(dim, '#222222');
  S.f(lit, S.lb('band', [[0, C.tung, 0.75], [1, C.warm, 0.55]]));
  S.f(q([[-17.6, 10.4, HZ], [17.6, 10.4, HZ], [17.6, 10.9, HZ], [-17.6, 10.9, HZ]]) + q([[-7.6, 14.2, HZ + 2], [10.6, 14.2, HZ + 2], [10.6, 14.7, HZ + 2], [-7.6, 14.7, HZ + 2]]), '#181818');
  // palms behind the wall
  for (const [x, z, h] of [[-12, 36, 12], [13, 34, 13], [19, 38, 11]]) palmD(S, R, pr, x, z, h, '#080808');

  // ── searchlight beams from the towers, crossing in the rain ──
  const TZ = 20, TH = 7.4, tw = (sx) => pr(sx * 10, TH + 1.9, TZ - 1.9);
  const beam = (x, y, ang, len, w0, w1, op) => {
    const dx = Math.cos(ang), dy = Math.sin(ang), px = -dy, py = dx;
    const d = P`M${x + px * w0} ${y + py * w0}L${x + dx * len + px * w1} ${y + dy * len + py * w1}L${x + dx * len - px * w1} ${y + dy * len - py * w1}L${x - px * w0} ${y - py * w0}Z`;
    S.f(d, S.lin(`bm${Math.round(ang * 100)}`, x, y, x + dx * len, y + dy * len, [[0, C.tung, op], [0.4, C.bone, op * 0.35], [1, C.bone, 0]]), 1, ` filter="${S.blur(2)}"`);
  };
  const [t1x, t1y] = tw(-1), [t2x, t2y] = tw(1);
  beam(t1x, t1y, -0.62, 460, 3, 50, 0.5);
  beam(t2x, t2y, -2.3, 460, 3, 50, 0.45);
  beam(t1x, t1y, 0.62, 330, 3, 44, 0.28);

  // ── the wall with razor wire, the steel gate, floodlights ──
  const WZ = 24, WH = 5.2;
  const wall = q([[-40, 0, WZ], [40, 0, WZ], [40, WH, WZ], [-40, WH, WZ]]);
  S.f(wall, S.lin('wall', 0, pr(0, WH, WZ)[1], 0, pr(0, 0, WZ)[1], [[0, '#363432'], [0.5, '#201f1e'], [1, '#0e0e0e']]));
  let seams = '';
  for (let x = -40; x < 40; x += 3) seams += line(pr, [x, 0, WZ], [x, WH, WZ]);
  S.s(seams, '#070707', 1.2, 0.8);
  // flood pools on the wall
  for (const x of [-18, -4.5, 4.5, 18]) { const [a, b] = pr(x, WH + 1.2, WZ - 0.4); S.glow(a, b + 40, 70, 60, C.warm, 0.3, 0.3); }
  const [, wy] = pr(0, WH, WZ);
  S.grp('rz', `<path d="${minPath(razorD(-10, W + 10, wy, 6.5), 0)}" fill="none" stroke-width="1.1"/>`);
  S.use('rz', '#111111');
  S.add(`<use href="#${S.I('rz')}" stroke="${hexA(C.bone, 0.16)}" transform="translate(.6 -.6)"/>`);
  // gate
  const gate = q([[-3.6, 0, WZ - 0.2], [3.6, 0, WZ - 0.2], [3.6, 4.4, WZ - 0.2], [-3.6, 4.4, WZ - 0.2]]);
  S.f(gate, S.lb('gate', [[0, '#303030'], [1, '#0d0d0d']]));
  let gl = '';
  for (let x = -3.6; x < 3.6; x += 0.6) gl += line(pr, [x, 0.1, WZ - 0.2], [x, 4.3, WZ - 0.2]);
  gl += line(pr, [0, 0, WZ - 0.2], [0, 4.4, WZ - 0.2]);
  S.s(gl, '#080808', 1.2);
  S.s(line(pr, [-3.6, 0.05, WZ - 0.2], [3.6, 0.05, WZ - 0.2]), C.warm, 1.4, 0.6);
  // floodlight heads on the wall
  for (const x of [-18, -4.5, 4.5, 18]) { const [a, b] = pr(x, WH + 1.2, WZ - 0.4); S.s(P`M${a} ${b}V${pr(x, WH, WZ)[1]}`, '#090909', 1.5); S.lamp(a, b, 2.2, C.tung, 1); }

  // ── guard towers ──
  for (const sx of [-1, 1]) {
    const x = sx * 10;
    let tw2 = '';
    // trestle legs
    for (const o of [-1.6, 1.5]) tw2 += q([[x + o, 0, TZ - 1.6], [x + o + 0.12, 0, TZ - 1.6], [x + o * 0.55 + 0.12, TH, TZ - 1.6], [x + o * 0.55, TH, TZ - 1.6]]);
    tw2 += q([[x - 1.9, TH, TZ - 1.9], [x + 1.9, TH, TZ - 1.9], [x + 1.9, TH + 1.3, TZ - 1.9], [x - 1.9, TH + 1.3, TZ - 1.9]]);
    tw2 += q([[x - 2.4, TH + 2.5, TZ - 2.3], [x + 2.4, TH + 2.5, TZ - 2.3], [x + 1.6, TH + 3.3, TZ - 1.2], [x - 1.6, TH + 3.3, TZ - 1.2]]);
    for (const xx of [x - 1.85, x + 1.73]) tw2 += q([[xx, TH + 1.3, TZ - 1.9], [xx + 0.12, TH + 1.3, TZ - 1.9], [xx + 0.12, TH + 2.55, TZ - 1.9], [xx, TH + 2.55, TZ - 1.9]]);
    // a guard with a rifle on the platform
    const [gx, gy] = pr(x - sx * 0.7, TH + 1.0, TZ - 2.0), gs = F / (TZ - 2) / 100;
    tw2 += manD(gx, gy - 40 * gs, gs * 1.05) + P`M${gx + 12 * gs} ${gy - 70 * gs}l${30 * gs} ${-26 * gs}l${2 * gs} ${3 * gs}l${-30 * gs} ${26 * gs}Z`;
    S.grp(`tw${sx}`, `<path d="${tw2}"/>`);
    S.use(`tw${sx}`, '#050505');
    // cross bracing between the legs
    let br = '';
    for (let k = 0; k < 3; k++) {
      const h0 = (k * TH) / 3, h1 = ((k + 1) * TH) / 3, lx = (h) => x - 1.6 + 0.72 * (h / TH) + 0.06, rx = (h) => x + 1.5 - 0.675 * (h / TH) + 0.06;
      br += line(pr, [lx(h0), h0, TZ - 1.6], [rx(h1), h1, TZ - 1.6]) + line(pr, [rx(h0), h0, TZ - 1.6], [lx(h1), h1, TZ - 1.6]) + line(pr, [lx(h1), h1, TZ - 1.6], [rx(h1), h1, TZ - 1.6]);
    }
    S.s(br, '#050505', 1.6);
    S.rim(`tw${sx}`, sx * -1, 1, S.rad(`rtw${sx}`, sx < 0 ? t1x : t2x, t1y, 160, [[0, C.tung], [0.4, C.bone, 0.8], [1, C.mist, 0.2]]), 0.7);
    // lit cabin windows
    S.f(q([[x - 1.7, TH + 1.35, TZ - 1.95], [x + 1.7, TH + 1.35, TZ - 1.95], [x + 1.7, TH + 2.45, TZ - 1.95], [x - 1.7, TH + 2.45, TZ - 1.95]]), C.ember, 0.3); // red night light in the cabins
    const [lx, ly] = tw(sx);
    S.lamp(lx, ly + 2, 3, C.tung, 1.2, '#fffaf0');
    S.lamp(...pr(x, TH + 3.45, TZ - 1.75), 1, C.ember, 1, C.hot);
  }

  // ── wet asphalt, two armoured SUVs with headlights on ──
  S.f(q([[-40, 0, WZ], [40, 0, WZ], [40, 0, 1.5], [-40, 0, 1.5]]), S.lin('asph', 0, pr(0, 0, WZ)[1], 0, H, [[0, '#1d1d1d'], [0.3, '#0c0c0c'], [1, '#040404']]));
  S.glow(320, pr(0, 0, WZ)[1] + 30, 300, 50, C.warm, 0.14, 0.3);
  let refl = '';
  for (const x of [-18, -4.5, 4.5, 18]) { const [a2, b2] = pr(x, 0, WZ - 0.6); refl += P`M${a2 - 1.5} ${b2 + 4}h3l1 ${60}h-5Z`; }
  const cars = [[-2.2, 11], [2.5, 13]].map(([x, z]) => { const [cx, cy] = pr(x, 0, z); return { z, ...suvFrontD(cx, cy, F / z) }; });
  for (const c of cars) for (const [hx, hy] of c.lights) refl += P`M${hx - 2} ${hy + 16}h4l${3 * 15 / c.z} ${130 * 15 / c.z}h${-10 * 15 / c.z}Z`;
  S.f(refl, S.lin('hrefl', 0, 230, 0, H, [[0, C.tung, 0.5], [0.35, C.warm, 0.16], [1, C.warm, 0]]), 1, ` filter="${S.blur(1.5)}"`);
  for (const c of cars.reverse()) {
    S.f(c.d, '#040404');
    S.f(c.glass, S.lb('suvg', [[0, '#2e2e2e'], [1, '#0b0b0b']]));
    S.f(c.grille, '#0c0c0c');
    S.s(c.d, S.lb('suvr', [[0, C.warm, 0.5], [0.3, C.mist, 0.15], [1, C.mist, 0]]), 0.8);
    for (const [hx, hy] of c.lights) {
      S.glow(hx, hy, 90 * 15 / c.z, 26 * 15 / c.z, C.tung, 0.45, 0.2);
      S.lamp(hx, hy, 2.2 * 15 / c.z, C.tung, 1.2, '#fffaf0');
    }
  }
  // concrete barriers staggered across the approach, backlit by the headlights
  let jb = '';
  for (const [x0, z] of [[-8.6, 6.2], [-6.5, 6.2], [3.9, 8.2], [6.0, 8.2]]) {
    const x1 = x0 + 2;
    jb += q([[x0, 0, z], [x1, 0, z], [x1, 0.3, z], [x1 - 0.2, 0.82, z + 0.25], [x0 + 0.2, 0.82, z + 0.25], [x0, 0.3, z]]);
  }
  S.grp('jb', `<path d="${jb}"/>`);
  S.use('jb', '#060606');
  S.rim('jb', 0, 1.2, S.rad('rjb', 320, 220, 260, [[0, C.tung, 0.9], [0.4, C.warm, 0.6], [1, C.ash, 0.3]]), 0.8);
  S.rain(R, 120, 0, -10, W, H, 0.12, 8, 20, S.rad('rn', 320, 150, 320, [[0, C.tung, 0.6], [0.5, C.bone, 0.3], [1, C.bone, 0.08]]), 0.8);
}
/** Palm tree silhouette (trunk + fronds) at (x, z) on the ground, h metres tall. */
function palmD(S, R, pr, x, z, h, fill, op = 1) {
  const [bx, by] = pr(x, 0, z), [tx, ty] = pr(x + h * 0.08, h, z), k = Math.abs(by - ty) / h;
  let d = P`M${bx - 0.22 * k} ${by}Q${bx + h * 0.02 * k} ${(by + ty) / 2} ${tx - 0.12 * k} ${ty}h${0.24 * k}Q${bx + h * 0.05 * k} ${(by + ty) / 2} ${bx + 0.22 * k} ${by}Z`;
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.42 + R.r(-0.1, 0.1), L = h * k * R.r(0.3, 0.42), ex = tx + Math.cos(a) * L, ey = ty + Math.sin(a) * L * 0.6 + L * 0.42 * Math.abs(Math.cos(a)), mx = tx + Math.cos(a) * L * 0.5, my = ty + Math.sin(a) * L * 0.5 - L * 0.08;
    d += P`M${tx} ${ty}Q${mx} ${my - L * 0.08} ${ex} ${ey}Q${mx + 1} ${my + L * 0.1} ${tx} ${ty + 1}Z`;
  }
  S.f(d, fill, op);
  return d;
}

// ───────────────────────────── 9 · Island Estate ─────────────────────────────
/** Palm in screen space: trunk from (x, y) curving to the crown at (tx, ty), frond length L; `step` spaces the
 *  leaflets along each frond (wider for distant palms, where single leaflets do not show).
 *  Returns { trunk, fronds } (fill and stroke path data). */
function palm2D(R, x, y, tx, ty, L, w = 6, fronds = 11, step = 0.075) {
  const trunk = P`M${x - w} ${y}Q${(x + tx) / 2 - w * 1.5} ${(y + ty) / 2} ${tx - w * 0.35} ${ty + 2}h${w * 0.7}Q${(x + tx) / 2 + w * 0.6} ${(y + ty) / 2} ${x + w} ${y}Z`;
  let fr = '';
  for (let i = 0; i < fronds; i++) {
    const side = i % 2 ? 1 : -1, k = Math.floor(i / 2) / Math.ceil(fronds / 2);
    const a = side > 0 ? -0.35 + k * 1.5 : Math.PI + 0.35 - k * 1.5; // fan from near-horizontal up to the top, both sides
    const l = L * R.r(0.75, 1.05) * (1 - k * 0.25);
    const lift = l * (0.35 - k * 0.2);
    const ex = tx + Math.cos(a) * l, ey = ty + Math.sin(a) * l * 0.5 + l * 0.42; // tips droop
    const cx = tx + Math.cos(a) * l * 0.45, cy = ty + Math.sin(a) * l * 0.45 - lift;
    fr += P`M${tx} ${ty}Q${cx} ${cy} ${ex} ${ey}`;
    for (let t = 0.18; t < 0.97; t += step) {
      const px = (1 - t) ** 2 * tx + 2 * (1 - t) * t * cx + t * t * ex, py = (1 - t) ** 2 * ty + 2 * (1 - t) * t * cy + t * t * ey;
      const dx = 2 * (1 - t) * (cx - tx) + 2 * t * (ex - cx), dy = 2 * (1 - t) * (cy - ty) + 2 * t * (ey - cy), dl = Math.hypot(dx, dy) || 1;
      const ll = l * (0.2 * (1 - t) + 0.07);
      for (const sg of [-1, 1]) {
        const ang = Math.atan2(dy, dx) + sg * 1.1;
        let lx = Math.cos(ang) * ll, ly = Math.sin(ang) * ll;
        ly = Math.abs(ly) * 0.6 + ll * 0.5; // leaflets hang down
        fr += P`M${px} ${py}l${lx * 0.7 + (dx / dl) * ll * 0.3} ${ly}`;
      }
    }
  }
  return { trunk, fronds: fr };
}
function island(S, R) {
  // Composition: the moon and a yacht on the left third, the cliff villa a little right of centre (x ≈ 260–500
  // of 640), so a square or 4:3 crop around the middle keeps the whole house.
  const HY = 196;
  S.rect(0, 0, W, H, S.lin('sky', 0, 0, 0, HY, [[0, '#030303'], [0.45, '#111111'], [0.76, '#242120'], [0.9, '#4a1418'], [1, '#7a1018']]));
  S.motes(R, 26, 0, 0, W, 120, 0.3, 0.8, C.bone, 0.4);
  const MX = 168, MY = 110, MR = 27;
  S.glow(MX, MY, 200, 150, C.moon, 0.1, 0.25);
  S.glow(MX, MY, 76, 76, C.moon, 0.24, 0.3);
  S.add(`<circle cx="${MX}" cy="${MY}" r="${MR}" fill="${S.rad('moon', MX - 8, MY - 10, MR * 1.3, [[0, '#fff8f0'], [0.6, C.moon], [1, '#cfc6ba']])}"/>`);
  S.f(P`M${MX - 17} ${MY - 8}a7 5 0 1 0 14 0a7 5 0 1 0 -14 0M${MX + 4} ${MY + 8}a9 6 0 1 0 18 0a9 6 0 1 0 -18 0M${MX + 6} ${MY - 15}a4 3 0 1 0 8 0a4 3 0 1 0 -8 0`, '#a9a197', 0.35);
  S.f(P`M70 106C120 98 180 110 250 102C230 116 140 120 70 106ZM300 70C350 60 420 72 470 64C450 78 370 80 300 70Z`, '#101010', 0.9, ` filter="${S.blur(2.5)}"`);
  S.f(P`M0 ${HY}C26 187 54 185 84 190S120 189 136 ${HY}ZM560 ${HY}C584 189 612 188 640 191V${HY}Z`, '#0b0b0b');

  // ── the sea, the moon path ──
  S.rect(0, HY, W, H - HY, S.lin('sea', 0, HY, 0, H, [[0, '#4a1a1e'], [0.06, '#262422'], [0.3, '#111111'], [1, '#040404']]));
  let gl = '', gl2 = '';
  for (let i = 0; i < 130; i++) {
    const t = Math.pow(R.f(), 1.7), y = HY + 2 + t * (H - HY), spread = 10 + t * 86, g = (R.f() + R.f() + R.f()) / 1.5 - 1, x = MX + g * spread, len = 1 + t * 12 * R.r(0.3, 1);
    const seg = `M${Math.round(x - len / 2)} ${Math.round(y)}h${Math.max(1, Math.round(len))}`;
    if (R.p(0.18)) gl2 += seg; else gl += seg;
  }
  S.f(P`M${MX - 10} ${HY}L${MX + 10} ${HY}L${MX + 104} ${H}L${MX - 104} ${H}Z`, S.lin('mpg', 0, HY, 0, H, [[0, C.bone, 0.14], [1, C.mist, 0.02]]), 1, ` filter="${S.blur(4)}"`);
  S.s(gl, S.lin('mp', 0, HY, 0, H, [[0, C.tung, 0.95], [0.4, C.bone, 0.6], [1, C.bone, 0.25]]), 1);
  S.s(gl2, C.ember, 1.2, 0.35);
  S.glow(MX, HY + 6, 76, 8, C.tung, 0.45);

  // ── the headland: a moonlit left face, broken strata ledges, shrubs on the slope, a warm spill under every lit room ──
  const FOOT = 268;
  const rock = P`M232 ${FOOT}C244 262 250 250 254 236L260 214C264 202 270 194 282 190L380 188V160H448V126H496V116C530 110 580 106 640 102V${FOOT}Z`;
  S.f(rock, S.lin('rk', 232, 0, 640, 0, [[0, '#252525'], [0.22, '#131313'], [0.65, '#0b0b0b'], [1, '#060606']]));
  S.f(rock, S.rad('rkl', 300, 205, 170, [[0, C.warm, 0.15], [0.5, C.amber, 0.05], [1, C.amber, 0]]));
  // the face turned to the moon: a soft wash, not a hard outline
  S.f(P`M232 ${FOOT}C244 262 250 250 254 236L260 214C264 202 270 194 282 190L292 190C282 204 276 226 272 ${FOOT}Z`, S.lin('lf', 236, 0, 286, 0, [[0, C.moon, 0.25], [1, C.moon, 0]]), 1, ` filter="${S.blur(1.5)}"`);
  let ledge = '', lip = '';
  for (let i = 0; i < 16; i++) {
    const y = R.r(198, 262), xl = 262 - (y - 196) * 0.12, x0 = xl + R.r(2, i < 10 ? 70 : 300), segs = R.i(1, 3);
    let x = x0, yy = y;
    for (let k = 0; k < segs; k++) {
      const len = R.r(14, 52), dy = R.r(-4, 2);
      ledge += `M${Math.round(x)} ${Math.round(yy)}q${Math.round(len / 2)} ${Math.round(dy - 2)} ${Math.round(len)} ${Math.round(dy)}`;
      lip += `M${Math.round(x)} ${Math.round(yy + 1)}q${Math.round(len / 2)} ${Math.round(dy - 2)} ${Math.round(len)} ${Math.round(dy)}`;
      x += len + R.r(6, 22); yy += dy;
      if (x > 620) break;
    }
  }
  for (let i = 0; i < 6; i++) { const x0 = R.r(500, 600), y = 118 + (x0 - 500) * -0.1 + R.r(6, 60); ledge += `M${Math.round(x0)} ${Math.round(y)}q14 -3 ${Math.round(R.r(20, 40))} -2`; }
  S.s(lip, S.lin('lt', 250, 0, 520, 0, [[0, C.moon, 0.3], [0.5, C.mist, 0.12], [1, C.mist, 0.03]]), 0.9);
  S.s(ledge, '#030303', 1.3, 0.85);
  let crk = '';
  for (let i = 0; i < 10; i++) { const x = R.r(270, 600), y = R.r(200, 250); crk += `M${Math.round(x)} ${Math.round(y)}l${Math.round(R.r(-2, 2))} ${Math.round(R.r(6, 12))}l${Math.round(R.r(-1, 3))} ${Math.round(R.r(4, 8))}`; }
  S.s(crk, '#030303', 1, 0.7);
  // boulders and surf where the rock meets the sea
  let bd = '', surf = '';
  for (let x = 236; x < 640; x += R.r(14, 34)) {
    const w = R.r(8, 20), h = R.r(3, 7);
    bd += P`M${x} ${FOOT + 1}q${w * 0.2} ${-h} ${w * 0.5} ${-h}t${w * 0.5} ${h}Z`;
    if (R.p(0.7)) surf += `M${Math.round(x - 4)} ${FOOT + 2 + Math.round(R.r(0, 2))}h${Math.round(R.r(5, 14))}`;
  }
  S.f(bd, '#070707');
  S.s(surf, C.bone, 1, 0.28);
  // shrubs and a low garden wall with lamps on the upper slope
  let sh = '';
  for (const [x, y, r] of [[508, 116, 7], [522, 114, 5], [590, 106, 8], [606, 104, 6], [624, 103, 7], [548, 111, 5]]) sh += P`M${x - r} ${y + 1}q${r * 0.2} ${-r * 1.1} ${r} ${-r * 0.9}q${r * 0.8} ${-r * 0.1} ${r} ${r * 0.9}Z`;
  S.f(sh, '#040404');
  S.s(P`M500 117L640 104`, '#242424', 2.4);
  S.s(P`M500 116L640 103`, C.moon, 0.7, 0.3);
  let wl = '';
  for (const x of [540, 584, 628]) { const y = 117 - (x - 500) * 0.093; wl += P`M${x - 0.8} ${y - 6}h1.6v4h-1.6Z`; S.glow(x, y - 4, 12, 8, C.warm, 0.45); }
  S.f(wl, C.tung);
  S.glow(332, 198, 70, 11, C.warm, 0.32);
  S.glow(424, 168, 44, 9, C.warm, 0.26);
  S.glow(476, 134, 36, 7, C.warm, 0.22);

  // ── the villa: three cantilevered glass pavilions climbing the rock ──
  const vb = [[288, 162, 384, 188], [330, 128, 452, 160], [400, 98, 500, 126]];
  let walls = '', slab = '', lit = '', dim = '', dark = '', mull = '';
  for (const [x0, y0, x1, y1] of vb) {
    walls += P`M${x0} ${y1}V${y0}H${x1}V${y1}Z`;
    slab += P`M${x0 - 5} ${y0}h${x1 - x0 + 10}v-3h${-(x1 - x0 + 10)}Z`;
    for (let x = x0 + 7; x < x1 - 9; x += 11) {
      const pane = P`M${x} ${y1 - 1}V${y0 + 3}h10V${y1 - 1}Z`;
      const r = R.f();
      if (r < 0.6) lit += pane; else if (r < 0.78) dim += pane; else dark += pane;
      mull += P`M${x + 10.5} ${y0 + 3}V${y1 - 1}`;
    }
  }
  S.f(walls, S.lin('vw', 0, 96, 0, 190, [[0, '#262626'], [1, '#0f0f0f']]));
  S.f(dark, '#0f0f0f');
  S.f(dim, C.amber, 0.35);
  S.f(lit, S.lb('vl', [[0, C.tung], [0.55, C.warm], [1, C.amber]]), 0.88);
  S.s(mull, '#161616', 1);
  // a figure at the glass on the top floor, curtains half drawn on the middle one
  S.f(standingD(452, 125, 0.13), '#111111');
  S.f(P`M336 131h7v28h-7ZM436 131h7v28h-7Z`, '#2f2f2f', 0.8);
  S.f(slab, '#343434');
  S.s(vb.map(([x0, y0, x1]) => P`M${x0 - 5} ${y0 - 3}H${x1 + 5}`).join(''), C.moon, 1.1, 0.7);
  S.s(vb.map(([x0, y0, , y1]) => P`M${x0} ${y0}V${y1}`).join(''), C.moon, 0.9, 0.35);
  // glass railings on the roof terraces
  let rail = '';
  for (const [x0, x1, y] of [[283, 328, 159], [325, 398, 125]]) {
    rail += P`M${x0} ${y - 6}H${x1}`;
    for (let x = x0; x <= x1; x += 9) rail += P`M${x} ${y}v-6`;
  }
  S.s(rail, C.moon, 0.7, 0.45);
  S.f(P`M283 153h45v6h-45ZM325 119h73v6h-73Z`, C.bone, 0.06);
  // the boss on the terrace
  const man = standingD(366, 125, 0.11);
  S.grp('vman', `<path d="${man}"/>`);
  S.use('vman', '#050505');
  S.rim('vman', -0.6, 0.4, C.moon, 0.75);
  // infinity pool on a deck cantilevered over the lip, its light spilling down the rock
  S.f(P`M262 188h34v3h-34ZM266 191l14 0l-10 14h-2Z`, '#252525');
  S.f(P`M264 184h31v4h-31Z`, S.lin('pool', 264, 0, 295, 0, [[0, C.tung], [0.5, C.warm, 0.85], [1, C.warm, 0.7]]));
  S.s(P`M264 184h31`, '#fff4ea', 0.8, 0.85);
  S.glow(280, 186, 40, 8, C.warm, 0.4);
  S.f(P`M264 191h31l-4 24h-23Z`, S.lb('spill', [[0, C.warm, 0.22], [1, C.warm, 0]]), 1, ` filter="${S.blur(3)}"`);
  // lamps at the doors and the terrace edges
  let lp = '';
  for (const [x, y] of [[300, 186], [372, 186], [344, 158], [446, 158], [412, 124], [494, 124]]) { lp += P`M${x - 1} ${y}a1 1 0 1 0 2 0a1 1 0 1 0 -2 0`; S.glow(x, y, 9, 7, C.warm, 0.55); }
  S.f(lp, C.tung);
  // palms on the slope and by the pool
  {
    const a1 = palm2D(R, 528, 110, 532, 80, 18, 1.6, 7, 0.14), a2 = palm2D(R, 566, 106, 572, 70, 22, 1.8, 9, 0.14), a3 = palm2D(R, 304, 160, 300, 134, 15, 1.3, 7, 0.14);
    S.f(a1.trunk + a2.trunk + a3.trunk, '#050505');
    S.t(a1.fronds + a2.fronds + a3.fronds, '#050505', 1);
  }
  // a lit stair zig-zagging down the face to the dock
  const stair = P`M296 192L278 206L298 220L272 236L292 250L268 266`;
  S.s(stair, '#080808', 2.2);
  S.s(stair, C.warm, 0.6, 0.5);
  let sl = '';
  for (const [x, y] of [[278, 206], [298, 220], [272, 236], [292, 250]]) { sl += P`M${x - 1.2} ${y - 1}h2.4v2.4h-2.4Z`; S.glow(x, y, 14, 14, C.warm, 0.35); }
  S.f(sl, C.tung);
  // dock and speedboat at the foot
  S.f(P`M214 ${FOOT}h76v3h-76Z`, '#161616');
  S.f(P`M222 ${FOOT - 1}c6 -5 18 -6 30 -5l8 5Z`, '#0c0c0c');
  S.s(P`M214 ${FOOT}h76`, C.warm, 0.8, 0.5);
  // the villa's lights broken up on the water in front of the rock: a shimmering column under each lit room
  let vr = '';
  for (const x of [262, 274, 304, 326, 352, 372, 398, 424, 446, 470, 490]) {
    let y = FOOT + R.r(4, 8);
    for (let k = 0; k < R.i(4, 7); k++) {
      const len = R.r(2, 9) * (1 - k * 0.1);
      vr += `M${Math.round(x + R.r(-4, 4) - len / 2)} ${Math.round(y)}h${Math.max(1, Math.round(len))}`;
      y += R.r(4, 11);
    }
  }
  S.s(vr, S.lin('vr', 0, FOOT, 0, FOOT + 60, [[0, C.warm, 0.7], [1, C.warm, 0.04]]), 1.3);

  // ── the yacht at anchor in the moon path ──
  {
    const yx = 52, yy = 236, L = 176;
    const X = (u) => yx + u * L, Y = (v) => yy - v * L;
    const hull = P`M${X(0)} ${Y(0.04)}L${X(0.035)} ${Y(-0.018)}H${X(0.84)}C${X(0.92)} ${Y(-0.012)} ${X(0.97)} ${Y(0.022)} ${X(1)} ${Y(0.055)}L${X(0.62)} ${Y(0.06)}Z`;
    const d1 = P`M${X(0.1)} ${Y(0.055)}L${X(0.15)} ${Y(0.092)}H${X(0.64)}L${X(0.73)} ${Y(0.055)}Z`;
    const d2 = P`M${X(0.2)} ${Y(0.092)}L${X(0.24)} ${Y(0.124)}H${X(0.52)}L${X(0.59)} ${Y(0.092)}Z`;
    const d3 = P`M${X(0.3)} ${Y(0.124)}L${X(0.33)} ${Y(0.148)}H${X(0.44)}L${X(0.49)} ${Y(0.124)}Z`;
    const mast = P`M${X(0.37)} ${Y(0.148)}h${0.006 * L}v${-0.06 * L}h${-0.006 * L}ZM${X(0.35)} ${Y(0.19)}h${0.05 * L}v${0.004 * L}h${-0.05 * L}Z`;
    S.grp('yacht', `<path d="${hull + d1 + d2 + d3 + mast}"/>`);
    S.use('yacht', '#0b0b0b');
    S.f(hull, S.lb('hull', [[0, '#5a5550'], [0.45, '#252525'], [1, '#090909']]));
    S.rim('yacht', 0.8, 1, S.rad('ry', MX, MY, 240, [[0, C.moon], [0.6, C.bone, 0.6], [1, C.mist, 0.3]]), 0.85);
    // deck lines catching the moon, tinted window bands, portholes
    S.s(P`M${X(0.035)} ${Y(0.04)}H${X(0.62)}M${X(0.15)} ${Y(0.092)}H${X(0.64)}M${X(0.24)} ${Y(0.124)}H${X(0.52)}`, C.moon, 0.8, 0.55);
    let yw = '';
    for (let u = 0.17; u < 0.62; u += 0.032) yw += P`M${X(u)} ${Y(0.083)}h${0.022 * L}v${0.017 * L}h${-0.022 * L}Z`;
    for (let u = 0.26; u < 0.51; u += 0.036) yw += P`M${X(u)} ${Y(0.117)}h${0.026 * L}v${0.014 * L}h${-0.026 * L}Z`;
    for (let u = 0.08; u < 0.8; u += 0.045) yw += P`M${X(u)} ${Y(0.017)}h${0.008 * L}v${0.008 * L}h${-0.008 * L}Z`;
    S.f(yw, S.lb('yw', [[0, C.tung], [1, C.warm]]), 0.9);
    S.lamp(X(0.373), Y(0.215), 1, C.ember, 1, C.hot);
    S.f(P`M${X(0.04)} ${yy + 4}H${X(0.9)}L${X(0.8)} ${yy + 30}H${X(0.1)}Z`, S.lb('yrefl', [[0, '#000000', 0.55], [1, '#000000', 0]]));
    let wr = '';
    for (let u = 0.18; u < 0.62; u += 0.05) for (let k = 0; k < 3; k++) wr += P`M${X(u) + R.r(-3, 3)} ${yy + 7 + k * 6 + R.r(0, 2)}h${R.r(3, 8) - k}`;
    S.s(wr, C.warm, 1.2, 0.3);
  }

  // ── foreground: dark shore, palms framing the left against the moon ──
  S.f(P`M0 ${H}V304C40 300 86 308 130 316S196 332 226 ${H}Z`, '#030303');
  S.s(P`M0 304C40 300 86 308 130 316S196 332 224 ${H}`, C.moon, 1, 0.25);
  const p1 = palm2D(R, 34, 364, 60, 42, 92, 6, 11), p2 = palm2D(R, 112, 364, 100, 146, 56, 4.5, 9);
  S.grp('palms', `<path d="${p1.trunk + p2.trunk}"/><path d="${minPath(p1.fronds + p2.fronds, 0)}" fill="none" stroke-width="2.2"/>`);
  S.use('palms', '#030303');
  S.rim('palms', -0.8, 0.9, S.rad('rpal', MX, MY, 240, [[0, C.moon], [0.5, C.mist, 0.6], [1, C.ash, 0.2]]), 0.75);
  S.s(P`M136 320c26 4 52 4 78 -2M170 336c22 3 40 2 56 -4M520 ${FOOT + 26}c40 -2 60 0 80 -4M480 ${FOOT + 46}c30 -2 50 0 70 -3`, C.bone, 1, 0.2);
}

// ───────────────────────────── 10+ · Fortress I, II, … ─────────────────────────────
// Seen from a rooftop across the city: one art-deco tower on a star-shaped citadel. Everything escalates with the
// tier, deterministically: height (towards a cap), setbacks, lit floors, searchlights, rings of bastions, the crown
// of red neon (the one red thing in the sky, with the low band of city glow); a cloud deck it pierces and a patrol helicopter come later.
// Each early tier adds one thing you can see even in the small "Next" still: II a wing tower, III a second wing,
// IV a star-shaped bastion ring and a patrol helicopter, V a cloud deck and a white-hot crown, VI red banners on
// the citadel; the tower grows and the searchlights multiply with every tier, and the tier's numeral burns in red
// neon over the gate.
const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
const roman = (v) => { let r = ''; for (const [k, l] of ROMAN) while (v >= k) { r += l; v -= k; } return r; };
/** Roman numeral as neon tube strokes, `h` tall, centred on (cx, y top). Returns { d, w }. */
function numeralD(str, cx, y, h) {
  const G = { I: [0.12, 'M0 0V1'], V: [0.62, 'M0 0L.31 1L.62 0'], X: [0.62, 'M0 0L.62 1M.62 0L0 1'], L: [0.5, 'M0 0V1H.5'],
    C: [0.56, 'M.56 .14A.5 .5 0 1 0 .56 .86'], D: [0.6, 'M0 0V1H.18C.78 1 .78 0 .18 0Z'], M: [0.78, 'M0 1V0L.39 .62L.78 0V1'] };
  const gap = 0.26;
  const w = [...str].reduce((a, c) => a + G[c][0], 0) * h + gap * h * (str.length - 1);
  let x = cx - w / 2, d = '';
  for (const c of str) {
    const [gw, g] = G[c];
    // scale the unit glyph: every number in its path is a coordinate (x, y alternate) or an arc radius pair
    d += g.replace(/([MLHVAC])([^MLHVACZ]*)/g, (m, cmd, args) => {
      const v = args.trim().split(/[\s,]+|(?=-)|(?<=\d)(?=\.)/).filter(Boolean).map(Number);
      if (cmd === 'H') return 'H' + n(x + v[0] * h);
      if (cmd === 'V') return 'V' + n(y + v[0] * h);
      if (cmd === 'A') return `A${n(v[0] * h)} ${n(v[1] * h)} 0 ${v[3]} ${v[4]} ${n(x + v[5] * h)} ${n(y + v[6] * h)}`;
      return cmd + v.map((t, i) => n(i % 2 ? y + t * h : x + t * h)).join(' ');
    });
    x += (gw + gap) * h;
  }
  return { d, w };
}
function fortress(S, R, lv) {
  const t = lv - 9, lg = Math.log2(t + 1), up = 1 - Math.exp(-(t - 1) / 7);
  const TX = 322, HY = 232;
  const podium = 1 + (t >= 4) + (t >= 15), baseY = 276 - 16 * (podium - 1);
  const topY = 98 - 64 * up, hgt = baseY - topY;
  const tiers = Math.min(7, 2 + Math.floor(lg * 0.9 + 0.5));
  const litP = Math.min(0.92, 0.42 + t * 0.02);
  const beams = t <= 4 ? t + 1 : Math.min(7, 5 + Math.floor(Math.log2(t - 3)));
  const glowK = Math.min(1, 0.5 + lg * 0.09);
  const wp = S.def('wp', (id) => `<pattern id="${id}" width="4" height="5" patternUnits="userSpaceOnUse"><path d="M1.3 1h1.4v3H1.3Z" fill="${C.warm}"/></pattern>`);

  // ── sky, moon, high clouds ──
  S.rect(0, 0, W, H, S.lin('sky', 0, 0, 0, HY, [[0, '#040404'], [0.45, '#111111'], [0.74, '#232120'], [0.9, '#4a1418'], [1, '#6a1018']]));
  let st = '';
  for (let i = 0; i < 34; i++) st += `M${R.i(0, W)} ${R.i(0, 150)}h1v1h-1Z`;
  S.f(st, C.bone, 0.3);
  S.glow(96, 70, 80, 70, C.moon, 0.16);
  S.add(`<circle cx="96" cy="70" r="12" fill="${C.moon}" opacity=".92"/>`);
  S.f('M90 64a3 3 0 1 0 1 0ZM100 75a2 2 0 1 0 1 0Z', '#b9ad9e', 0.5);

  // searchlights fanning out of the crown (drawn first: the tower hides their roots)
  const spireH = hgt * 0.22, bodyH = hgt - spireH, w0 = 29 + 5 * up;
  const tierW = (i) => w0 * (1 - 0.5 * Math.pow(i / tiers, 1.4));
  const tierY = (i) => baseY - bodyH * (1 - Math.pow(1 - i / tiers, 1.6));
  const crownY = tierY(tiers), cw = tierW(tiers), oy = crownY - spireH * 0.25;
  for (let i = 0; i < beams; i++) {
    const u = beams === 1 ? 0.25 : i / (beams - 1) - 0.5, ang = -Math.PI / 2 + u * 1.9 + Math.sin(lv * 1.7 + i * 2.3) * 0.12;
    const dx = Math.cos(ang), dy = Math.sin(ang), L = 560, w1 = 30 + (i % 3) * 9;
    S.f(P`M${TX - dy * 2} ${oy + dx * 2}L${TX + dx * L - dy * w1} ${oy + dy * L + dx * w1}L${TX + dx * L + dy * w1} ${oy + dy * L - dx * w1}L${TX + dy * 2} ${oy - dx * 2}Z`,
      S.lin(`bm${i}`, TX, oy, TX + dx * L * 0.75, oy + dy * L * 0.75, [[0, C.tung, 0.4], [0.3, C.bone, 0.13], [1, C.bone, 0]]), 1, ` filter="${S.blur(2.5)}"`);
  }
  S.f(P`M-20 ${44 + 8 * Math.sin(lv)}C120 22 260 52 420 34S600 26 680 42V72C540 62 420 80 260 68S60 72 -20 78Z`, '#222222', 0.5, ` filter="${S.blur(5)}"`);

  // ── the city below: rows of buildings fading into haze, a red glow on the horizon ──
  const far = skylineD(R, -10, W + 10, HY + 1, 3, 14, 6, 14, 0.06, 1);
  S.ft(far.d, '#232323');
  S.t(far.win.replace(/h1v1h-1Z/g, 'h1'), C.warm, 1, 0.38, ' stroke-linecap="butt"'); // 1 px lights as dashes
  S.rect(0, HY, W, H - HY, S.lin('city', 0, HY, 0, H, [[0, '#4a1418'], [0.1, '#2a2422'], [0.3, '#161616'], [1, '#070707']]));
  S.glow(TX, HY + 4, 380, 18, C.ember, 0.24, 0.3);
  const mid = skylineD(R, -10, W + 10, 272, 8, 28, 10, 24, 0.1, 1.4);
  S.ft(mid.d, S.lin('mid', 0, 240, 0, 272, [[0, '#111111'], [1, '#2e2e2e']]));
  S.t(mid.win.replace(/h1\.4v1\.4h-1\.4Z/g, 'h1.4'), C.warm, 1.4, 0.5, ' stroke-linecap="butt"');
  S.glow(TX, 272, 360, 18, C.mist, 0.08, 0.3);

  // ── wing towers: the left one from Fortress II, its twin on the right from III ──
  const wings = (t >= 2 ? [-1] : []).concat(t >= 3 ? [1] : []);
  if (wings.length) {
    let wd = '', wc = '', wtrim = '', wdark = '';
    const tops = [];
    for (const sx of wings) {
      const cx = TX + sx * 76, ww = 15, top = baseY - hgt * (sx < 0 ? 0.56 : 0.5), b = 290, step = (b - top) / 3;
      for (let i = 0; i < 3; i++) {
        const w = ww * (1 - i * 0.24), y0 = b - step * i, y1 = b - step * (i + 1);
        wd += P`M${cx - w} ${y0}V${y1}H${cx + w}V${y0}Z`;
        // unlit offices, kept inside this setback
        for (let k = 0; k < 3; k++) {
          const x = Math.floor(R.r(cx - w, cx + w - 4) / 4) * 4, y = Math.floor(R.r(y1 + 3, y0 - 5) / 5) * 5;
          wdark += P`M${x} ${y}h${Math.min(cx + w - x, 4 * R.i(1, 2))}v${Math.min(y0 - y, 5 * R.i(1, 3))}h${-Math.min(cx + w - x, 4 * R.i(1, 2))}Z`;
        }
      }
      const cw = ww * 0.52, cy = top;
      wc += P`M${cx - cw} ${cy}A${cw} ${cw * 1.1} 0 0 1 ${cx + cw} ${cy}ZM${cx - 0.8} ${cy - cw}V${cy - cw - 12}h1.6V${cy - cw}Z`;
      wtrim += P`M${cx - cw} ${cy}A${cw} ${cw * 1.1} 0 0 1 ${cx + cw} ${cy}`;
      tops.push([cx, cy - cw - 12]);
    }
    S.grp('wing', `<path d="${wd + wc}"/>`);
    S.use('wing', S.lin('wg', 0, 120, 0, 290, [[0, '#1b1b1b'], [1, '#0a0a0a']]));
    S.f(wd, wp, 0.45);
    S.f(wdark, '#111111', 0.92);
    S.rim('wing', -1, 0.5, S.rad('rwg', TX, baseY - hgt * 0.6, 200, [[0, C.bone], [0.4, C.mist], [1, C.ash, 0.4]]), 0.7);
    S.s(wtrim, C.ember, 1.2, 0.9);
    for (const [x, y] of tops) S.lamp(x, y, 1, C.ember, 1, C.hot);
  }

  // ── the fortified podium: battered stone terraces, crenels, corner turrets, floodlights ──
  let pod = '', tw = '', slit = '', cren = '';
  for (let j = 0; j < podium; j++) {
    const yb = 292 - 16 * j, yt = yb - 16, bw = 118 - 30 * j, hw = bw - 6;
    pod += P`M${TX - bw} ${yb}L${TX - hw} ${yt}H${TX + hw}L${TX + bw} ${yb}Z`;
    cren += P`M${TX - hw + 2} ${yt - 1}H${TX + hw - 2}`;
    for (const sx of [-1, 1]) {
      const x = TX + sx * (hw - 4);
      tw += P`M${x - 6} ${yb}V${yt - 12}h-1v-3h3v1.5h2v-1.5h2v1.5h2v-1.5h2v1.5h2v-1.5h3v3h-1V${yb}Z`;
      slit += P`M${x - 0.7} ${yt - 8}h1.4v3.4h-1.4Z`;
    }
    for (let x = TX - hw + 10; x < TX + hw - 10; x += 9) if (R.p(0.4)) slit += P`M${x} ${yb - 9}h1.2v3h-1.2Z`;
  }
  S.grp('pod', `<path d="${pod + tw}"/>`);
  S.use('pod', S.lin('pd', 0, 230, 0, 292, [[0, '#1d1d1d'], [1, '#0c0c0c']]));
  S.rim('pod', -1, 0.8, S.rad('rpd', TX, 240, 170, [[0, C.tung], [0.4, C.bone], [1, C.mist, 0.3]]), 0.6);
  S.s(cren, '#151515', 3, 1, ` stroke-dasharray="3 3" stroke-linecap="butt"`);
  S.f(slit, C.warm, 0.85);
  S.f(P`M${TX - 8} 292V284a8 8 0 0 1 16 0V292Z`, S.lb('gate', [[0, C.tung], [1, C.warm]]), 0.9);
  S.glow(TX, 290, 54, 12, C.warm, 0.4);
  // red banners down the citadel walls from Fortress VI
  if (t >= 6) {
    let bn = '', em = '';
    // hung from the second terrace (there is one from Fortress IV on), clear of the outer wall
    for (const x of [TX - 76, TX - 52, TX + 44, TX + 68]) { bn += P`M${x} 261h8v14l-4 -3l-4 3Z`; em += P`M${x + 4} 265l2 2.5l-2 2.5l-2 -2.5Z`; }
    S.f(bn, S.lb('bnr', [[0, C.crimson], [1, C.b700]]));
    S.f(em, C.hot, 0.8);
  }
  // a star-shaped bastion ring around the citadel from Fortress IV, its battlements outlined in red neon
  if (t >= 4) {
    const xs = [-204, -132, 132, 204];
    let ring = P`M${TX - 220} 302L${TX - 212} 284H${TX + 212}L${TX + 220} 302Z`, edge = P`M${TX - 212} 284`;
    for (const bx of xs) {
      ring += P`M${TX + bx - 18} 302L${TX + bx - 11} 278L${TX + bx} 268L${TX + bx + 11} 278L${TX + bx + 18} 302Z`;
      edge += P`L${TX + bx - 14} 284L${TX + bx - 11} 278L${TX + bx} 268L${TX + bx + 11} 278L${TX + bx + 14} 284`;
    }
    edge += P`L${TX + 212} 284`;
    S.f(ring, '#0b0b0b');
    S.s(edge, C.ember, 3, 0.4, ` filter="${S.blur(1.5)}"`);
    S.s(edge, C.ember, 1, 0.95);
    let tips = '';
    for (const bx of xs) { S.lamp(TX + bx, 267, 1, C.warm, 1); tips += P`M${TX + bx - 2} 287h4v3h-4Z`; }
    S.f(tips, C.warm, 0.85);
  }

  // ── the tower: dark stone, setbacks, a grid of lit floors ──
  let body = '', shadeR = '';
  for (let i = 0; i < tiers; i++) {
    const w = tierW(i), y0 = tierY(i), y1 = tierY(i + 1), c = Math.min(5, w * 0.14);
    body += P`M${TX - w} ${y0}V${y1 + c}L${TX - w + c} ${y1}H${TX + w - c}L${TX + w} ${y1 + c}V${y0}Z`;
    shadeR += P`M${TX} ${y0}V${y1}H${TX + w - c}L${TX + w} ${y1 + c}V${y0}Z`;
  }
  // the body is drawn three times (stone, window grid, uplight) and rim-lit: kept once in <defs>
  S.grp('tb', `<path d="${body}"/>`);
  S.use('tb', S.lin('tw', TX - w0, 0, TX + w0, 0, [[0, '#171717'], [0.5, '#222222'], [1, '#0c0c0c']]));
  S.use('tb', wp, ' opacity=".62"');
  // unlit offices, snapped to the window grid
  let dark = '';
  const blocks = Math.round(18 + (1 - litP) * 70);
  for (let i = 0; i < blocks; i++) {
    const ti = R.i(0, tiers - 1), w = tierW(ti), yTop = tierY(ti + 1) + 6, yBot = tierY(ti);
    const x = Math.floor(R.r(TX - w, TX + w - 4) / 4) * 4, y = Math.floor(R.r(yTop, yBot - 5) / 5) * 5;
    const ww = Math.min(TX + w - x, 4 * R.i(1, 5)), hh = Math.min(yBot - y, 5 * R.i(1, 3));
    if (ww > 0 && hh > 0) dark += P`M${x} ${y}h${ww}v${hh}h${-ww}Z`;
  }
  S.f(dark, '#111111', 0.94);
  // the boss's floors at the top of each setback burn brighter
  let boss = '';
  for (let i = 1; i <= tiers; i++) { const w = tierW(i - 1) - 2, y = Math.floor((tierY(i) + 7) / 5) * 5; boss += P`M${TX - w} ${y + 1}H${TX + w}v2H${TX - w}Z`; }
  S.f(boss, C.tung, 0.55);
  S.f(shadeR, '#040404', 0.5);
  // piers
  let ribs = '';
  for (let i = 0; i < tiers; i++) { const w = tierW(i), y0 = tierY(i), y1 = tierY(i + 1); for (const f of [-0.66, -0.33, 0, 0.33, 0.66]) ribs += P`M${TX + f * w} ${y0}V${y1 + 1}`; }
  S.s(ribs, '#090909', 1.3, 0.9);
  S.use('tb', S.lin('upl', 0, baseY, 0, baseY - 70, [[0, C.warm, 0.22], [1, C.warm, 0]]));

  // the crown: stacked art-deco arches outlined in red neon, and a needle
  const arches = Math.min(6, 2 + Math.floor(lg)), crH = spireH * 0.55;
  let cr = '', trim = '', sun = '';
  for (let j = 0; j < arches; j++) {
    const hw = cw * (1 - j / (arches + 0.6)), y = crownY - (j * crH) / arches, ah = hw * 0.95;
    cr += P`M${TX - hw} ${y + 1}V${y}A${hw} ${ah} 0 0 1 ${TX + hw} ${y}V${y + 1}Z`;
    trim += P`M${TX - hw} ${y}A${hw} ${ah} 0 0 1 ${TX + hw} ${y}`;
    const r2 = hw - 3.5;
    if (r2 > 2) sun += P`M${TX - r2} ${y}A${r2} ${r2 * 0.95} 0 0 1 ${TX + r2} ${y}`;
  }
  const tipY = Math.min(crownY - crH - cw * 0.5, topY);
  cr += P`M${TX - 2.2} ${crownY - crH}L${TX} ${tipY}L${TX + 2.2} ${crownY - crH}Z`;
  S.glow(TX, oy, 60 + 50 * glowK, 50 + 40 * glowK, C.ember, 0.5 * glowK, 0.22);
  S.grp('tower', `<use href="#${S.I('tb')}"/><path d="${cr}"/>`);
  S.f(cr, '#0b0b0b');
  S.rim('tower', -1.2, 0.5, S.rad('rtw', TX, oy, 230, [[0, C.hot], [0.2, C.bone], [0.7, C.mist, 0.6], [1, C.ash, 0.3]]), 0.9);
  S.rim('tower', 1.2, 0.5, S.rad('rtw2', TX, baseY, 200, [[0, C.bone], [1, C.mist, 0.2]]), 0.4);
  S.s(trim, C.ember, 2.6, 0.5, ` filter="${S.blur(1.6)}"`);
  S.s(trim, S.lin('trim', 0, crownY - crH - cw, 0, crownY, [[0, C.hot], [1, C.ember]]), 1.1);
  S.s(sun, C.ember, 1.6, 0.85, ` stroke-dasharray="1.2 2.6"`);
  let warn = '';
  for (let i = 1; i < tiers; i++) { const w = tierW(i), y = tierY(i); warn += P`M${TX - w - 1} ${y - 1}h2v2h-2ZM${TX + w - 1} ${y - 1}h2v2h-2Z`; }
  S.f(warn, C.ember);
  S.lamp(TX, tipY, t >= 5 ? 1.9 : 1.4, C.ember, 1.2, t >= 5 ? '#fff4ea' : C.hot);
  if (t >= 5) S.glow(TX, oy, 30, 26, C.hot, 0.45, 0.3);
  // the tier's numeral in red neon on a plate over the gate
  const num = roman(t);
  if (num.length <= 12) {
    const nh = num.length > 6 ? 7 : 9, py = baseY - nh - 7, nm = numeralD(num, TX, py + 3.5, nh), pw = nm.w + 10;
    S.f(P`M${TX - pw / 2} ${py}h${pw}v${nh + 7}h${-pw}Z`, '#080808', 0.92);
    S.s(P`M${TX - pw / 2} ${py}h${pw}v${nh + 7}h${-pw}Z`, C.b600, 0.8);
    // one path in <defs>, stroked twice: a soft red halo, then the hot tube
    const nid = S.def('num', (id) => `<path id="${id}" d="${nm.d}" fill="none"/>`).slice(4, -1);
    S.add(`<use href="${nid}" stroke="${hexA(C.ember, 0.45)}" stroke-width="2.6" filter="${S.blur(1.2)}"/><use href="${nid}" stroke="${C.hot}"/>`);
  }

  // a cloud deck the tower pierces, from the fifth tier on
  if (t >= 5) {
    const k = Math.min(1, (t - 3) / 25), cy = baseY - hgt * 0.5;
    let cd = '';
    for (let i = 0; i < 8; i++) { const x = -30 + i * 96 + R.r(-24, 24), y = cy + R.r(-5, 7), rx = R.r(56, 96), ry = R.r(6, 12); cd += P`M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`; }
    S.f(cd, S.lin('cd', 0, cy - 14, 0, cy + 14, [[0, C.bone, 0.12], [0.45, C.mist, 0.14], [1, C.ash, 0.06]]), 0.45 + 0.55 * k, ` filter="${S.blur(5)}"`);
  }
  // a patrol helicopter from the fourth tier on
  if (t >= 4) {
    const hx = TX + 152 + (lv % 4) * 8, hy = Math.max(44, topY + 40);
    S.f(P`M${hx - 6} ${hy + 5}L${hx - 64} ${baseY + 10}L${hx - 26} ${baseY + 18}Z`, S.lin('hb', 0, hy, 0, baseY, [[0, C.tung, 0.28], [1, C.tung, 0.04]]), 1, ` filter="${S.blur(2)}"`);
    const heli = P`M${hx - 10} ${hy + 4}C${hx - 12} ${hy - 4} ${hx - 4} ${hy - 7} ${hx + 4} ${hy - 6}L${hx + 8} ${hy - 3}L${hx + 26} ${hy - 2}L${hx + 30} ${hy - 7}H${hx + 32}L${hx + 30} ${hy + 1}L${hx + 8} ${hy + 3}C${hx + 4} ${hy + 7} ${hx - 6} ${hy + 8} ${hx - 10} ${hy + 4}Z`
      + P`M${hx - 20} ${hy - 9.5}h46v1h-46ZM${hx + 1.5} ${hy - 9}h1.4v3h-1.4ZM${hx - 8} ${hy + 8.5}h16v1h-16Z`;
    S.grp('heli', `<path d="${heli}"/>`);
    S.use('heli', '#060606');
    S.rim('heli', 0, 1, C.mist, 0.5);
    S.lamp(hx + 31, hy - 7, 0.7, C.ember, 0.9, C.hot);
  }

  // the near blocks below our roof
  S.glow(TX, 302, 420, 22, C.mist, 0.07, 0.3);
  const near = skylineD(R, -10, W + 10, 338, 12, 40, 22, 46, 0.05, 2);
  S.ft(near.d, '#0a0a0a');
  S.ft(near.win, C.warm, 0.4);

  // ── foreground: our rooftop, a water tower, and the man who owns all of it ──
  const roof = P`M-4 ${H + 4}V340L200 336H660V${H + 4}Z` + P`M28 336V250h3V336ZM92 336V250h3V336ZM48 336V256h2V336ZM73 336V256h2V336Z`
    + P`M28 254V204H94V254Q61 260 28 254ZM24 206L61 180L98 206ZM60 182V170h2V182Z` + P`M584 336V150h2V336ZM575 196h20v1.4h-20ZM578 222h14v1.4h-14Z`;
  S.grp('roof', `<path d="${roof}"/>`);
  S.use('roof', S.lin('rf', 0, 150, 0, H, [[0, '#0b0b0b'], [1, '#040404']]));
  S.s(P`M28 218Q61 224 94 218M28 236Q61 242 94 236M30 336L96 266M94 336L28 266M26 300H98`, '#222222', 1.1, 0.9);
  S.rim('roof', -1.2, 0.4, S.rad('rrf', TX, baseY, 400, [[0, C.bone], [0.6, C.mist, 0.6], [1, C.ash, 0.4]]), 0.75);
  S.lamp(585, 150, 1, C.ember, 1, C.hot);
  const man = standingD(458, 340, 0.5);
  S.grp('man', `<path d="${man}"/>`);
  S.use('man', '#040404');
  S.rim('man', 0.9, 0.3, S.rad('rman', TX, baseY - 40, 260, [[0, C.tung], [0.5, C.bone], [1, C.mist, 0.5]]), 0.9);
  S.rain(R, 46, 0, 0, W, H, -0.1, 8, 18, C.bone, 0.6, 0.16);
}

const SCENES = [backAlley, basement, garage, warehouse, club, penthouse, mansion, compound, island];

// ───────────────────────────── public API ─────────────────────────────
/**
 * Noir illustration of a hideout level.
 * @param {number} level  1 = Back Alley … 9 = Island Estate, 10+ = Fortress I, II, …
 * @param {{width?: number, height?: number, mood?: 'night'|'raid'|'dawn'}} [opts]
 * @returns {string} complete <svg> markup (viewBox 0 0 640 360)
 */
export function hideoutSceneSVG(level, { width = 640, height = 360, mood = 'night' } = {}) {
  const v = Math.floor(Number(level));
  const lv = Number.isFinite(v) && v >= 1 ? Math.min(v, 99999) : 1;
  const md = mood === 'raid' || mood === 'dawn' ? mood : 'night';
  const S = toolkit(lv, md);
  const R = rng(0x5eed + lv * 7919);
  (lv <= SCENES.length ? SCENES[lv - 1] : fortress)(S, R, lv);
  return S.finish(width, height);
}
