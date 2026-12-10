// RED LEDGER — procedural "Blood Noir" character portraits.
//
// portraitSVG({ seed, gender, role }, { size, mood }) and npcPortraitSVG(npcId, { size, mood }) return complete,
// self-contained <svg> markup: film-noir busts lit from behind by a blood-red rim light, faces mostly in shadow.
// Pure functions (no DOM, no I/O), deterministic for the same input. The only per-call difference is the id
// prefix (seed + counter) so hundreds of portraits can live on one page without gradient/mask id collisions.
// Works unchanged in the browser and in Node. viewBox is always 0 0 200 200.
//
// mood (optional): 'hot' (stronger glow), 'cold' (bone moonlight instead of red, for the fallen/fired),
//                  'jailed' (behind bars), 'hurt' (bandaged).
// framing (optional): 'bust' (default above 80px) or 'close' (head & shoulders, default at size <= 80, which
//                     also drops fine texture that would not survive the downscale).
// Extra exports for tooling: NPC_PORTRAIT_IDS, portraitTraits(who) (the visual decisions, for the dev page).

export const PORTRAIT_VERSION = '1.0.0';

let SEQ = 0;
const SC = 1.12; // figure scale around the bottom centre: fills the frame like a card portrait

// ───────────────────────────── palette ─────────────────────────────
const C = {
  ink: '#070606', b900: '#3a0408', b700: '#6e0910', b600: '#8a0b14', b500: '#b0101c', crimson: '#d4142a',
  ember: '#ff3b4a', hot: '#ffd9d2', bone: '#ece3d3', parch: '#c9bba5', dust: '#8b7f76',
  skin: '#120a0a', cloth: '#0d0909', knit: '#120d0d', leather: '#0e0909', shirt: '#2a2221', black: '#000'
};
const HAIR = { dark: '#090606', silver: '#1d1919', auburn: '#1c0607' };
const SHEEN = { dark: C.crimson, silver: C.bone, auburn: C.ember };

// ───────────────────────────── tiny helpers ─────────────────────────────
const lz = (s) => s.replace(/^(-?)0\./, '$1.');
const n = (v) => { const r = Math.round(v * 10) / 10; return r === 0 ? '0' : lz(String(r)); };
const o2 = (v) => lz(String(Math.round(v * 100) / 100));
/** '#rrggbb' + alpha → '#rrggbbaa' (CSS Color 4, supported by every current browser). */
const hexA = (c, a) => {
  if (a >= 1 || c[0] !== '#') return c;
  if (c.length === 4) return c + Math.round(Math.max(0, a) * 15).toString(16); // #rgba
  return c + Math.round(Math.max(0, a) * 255).toString(16).padStart(2, '0');
};

// Path minifier: re-emits each segment in whichever of absolute/relative form is shorter.
const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
function numList(vals) {
  let out = '', prev = '';
  for (const v of vals) {
    const t = n(v);
    if (prev && !(t[0] === '-' || (t[0] === '.' && prev.includes('.')))) out += ' ';
    out += t;
    prev = t;
  }
  return out;
}
function minPath(d) {
  const tk = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)/g) || [];
  let out = '', last = '', x = 0, y = 0, sx = 0, sy = 0, i = 0, cmd = 'M';
  const isCmd = (t) => /[a-zA-Z]/.test(t);
  while (i < tk.length) {
    if (isCmd(tk[i])) cmd = tk[i++];
    const U = cmd.toUpperCase(), rel = cmd !== U, k = ARGS[U];
    if (U === 'Z') { if (last !== 'Z') out += 'Z'; last = 'Z'; x = sx; y = sy; continue; }
    const a = tk.slice(i, i + k).map(Number);
    i += k;
    const A = a.slice(), R = a.slice();
    if (U === 'H') { if (rel) A[0] += x; else R[0] -= x; }
    else if (U === 'V') { if (rel) A[0] += y; else R[0] -= y; }
    else if (U === 'A') { if (rel) { A[5] += x; A[6] += y; } else { R[5] -= x; R[6] -= y; } }
    else for (let j = 0; j < k; j += 2) { if (rel) { A[j] += x; A[j + 1] += y; } else { R[j] -= x; R[j + 1] -= y; } }
    const sa = numList(A), sr = numList(R);
    const useRel = sr.length < sa.length, c = useRel ? U.toLowerCase() : U, body = useRel ? sr : sa;
    const implicit = c === last && c !== 'M' && c !== 'm';
    out += implicit ? (body[0] === '-' ? '' : ' ') + body : c + body;
    last = c === 'M' ? 'L' : c === 'm' ? 'l' : c;
    if (U === 'H') x = A[0]; else if (U === 'V') y = A[0]; else { x = A[k - 2]; y = A[k - 1]; }
    x = Math.round(x * 10) / 10; y = Math.round(y * 10) / 10;
    if (U === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
  }
  return out;
}
/** Like P but rounds to whole units: for decorative marks where a tenth of a unit is invisible. */
const P0 = (s, ...v) => P(s, ...v.map((x) => (typeof x === 'number' ? Math.round(x) : x)));
function P(s, ...v) {
  let out = s[0];
  for (let i = 0; i < v.length; i++) out += (typeof v[i] === 'number' ? n(v[i]) : v[i]) + s[i + 1];
  return out;
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const mix = (a, b) => (Math.imul((a ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ Math.imul((b + 0x632be5ab) >>> 0, 0xc2b2ae35)) >>> 0;
function rng(seed) {
  let a = seed >>> 0;
  const f = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    f,
    r: (lo, hi) => lo + (hi - lo) * f(),
    p: (prob) => f() < prob,
    w(obj) {
      let tot = 0;
      for (const k in obj) tot += obj[k];
      let x = f() * tot;
      for (const k in obj) { x -= obj[k]; if (x < 0) return k; }
      return Object.keys(obj)[0];
    }
  };
}
function normSeed(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return Math.floor(Math.abs(seed)) >>> 0;
  return hashStr(String(seed ?? 'x'));
}

/** Symmetric closed path. segs describe the right half as offsets from cx: [x, y] (line) or
 *  [x1, y1, x2, y2, x, y] (cubic). The left half is mirrored (scaled by kL instead of kR). */
function sym(cx, sx, sy, segs, kR = 1, kL = 1) {
  const R = (x) => n(cx + x * kR), Lf = (x) => n(cx - x * kL);
  let d = `M${R(sx)} ${n(sy)}`;
  const pts = [[sx, sy]];
  for (const s of segs) {
    if (s.length === 2) { d += `L${R(s[0])} ${n(s[1])}`; pts.push(s); }
    else { d += `C${R(s[0])} ${n(s[1])} ${R(s[2])} ${n(s[3])} ${R(s[4])} ${n(s[5])}`; pts.push([s[4], s[5]]); }
  }
  const e = pts[pts.length - 1];
  if (e[0] !== 0) d += `L${Lf(e[0])} ${n(e[1])}`;
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i], p = pts[i];
    if (s.length === 2) d += `L${Lf(p[0])} ${n(p[1])}`;
    else d += `C${Lf(s[2])} ${n(s[3])} ${Lf(s[0])} ${n(s[1])} ${Lf(p[0])} ${n(p[1])}`;
  }
  return d + 'Z';
}
/** Smooth path through points with every segment bulging away from (ox, oy) by amp. */
function bumpy(pts, amp, ox, oy, start = true) {
  let d = start ? `M${n(pts[0][0])} ${n(pts[0][1])}` : `L${n(pts[0][0])} ${n(pts[0][1])}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, dx = mx - ox, dy = my - oy, l = Math.hypot(dx, dy) || 1;
    const a = Array.isArray(amp) ? amp[i % amp.length] : amp;
    d += `Q${n(mx + (dx / l) * a)} ${n(my + (dy / l) * a)} ${n(x1)} ${n(y1)}`;
  }
  return d;
}

// ───────────────────────────── looks (weights) ─────────────────────────────
const HAIR_M = { slick: 4, part: 4, buzz: 2.2, bald: 1.1, curls: 2.4, pomp: 1.4, crop: 3.4, receding: 1, waves: 0.5 };
const HAIR_F = { waves: 5, bob: 3.4, bun: 1.4, pony: 1.4, updo: 1.4, short: 0.9, curls: 2.2, slick: 0.3 };
const FACIAL = { none: 5, stubble: 3.2, mustache: 1.2, goatee: 1.3, beard: 1.1 };
const LOOKS = {
  _: {
    m: { suit: 3, suitOpen: 2.5, turtle: 2, leather: 2.5, hoodie: 1.5, trench: 1.5, vest: 1, work: 1 },
    f: { suitF: 3, turtle: 2, leather: 2.5, trench: 1.5, dress: 1.5, hoodie: 1, vest: 0.7 },
    hat: { none: 13, fedora: 2.2, trilby: 1.6, flatcap: 1.8, beanie: 1.6 },
    acc: { cigarette: 0.2, toothpick: 0.05, scar: 0.08, sunglasses: 0.07, roundGlasses: 0.05, glasses: 0.05, earring: 0.12, chain: 0.08 }
  },
  lookout: {
    m: { hoodie: 5, hoodUp: 1.5, leather: 1.5, work: 1 }, f: { hoodie: 5, hoodUp: 1.5, leather: 2 },
    hat: { flatcap: 3, beanie: 2.5, none: 4.5 }, acc: { toothpick: 0.15, cigarette: 0.2, earring: 0.15 }
  },
  dealer: {
    m: { hoodie: 4, hoodUp: 1.5, leather: 2.5, suitOpen: 1 }, f: { hoodie: 3, leather: 3, suitF: 1 },
    hat: { none: 6, beanie: 2, flatcap: 1 }, acc: { chain: 0.75, earring: 0.3, toothpick: 0.15, sunglasses: 0.15, cigarette: 0.2 }
  },
  muscle: {
    m: { turtle: 2, leather: 2.5, suitOpen: 2, suit: 1 }, f: { leather: 3, turtle: 2 },
    hairM: { bald: 4, buzz: 4, crop: 1.5 }, hairF: { pony: 3, bob: 2, waves: 2, short: 1 },
    facial: { beard: 3, goatee: 2.5, stubble: 2.5, none: 1 }, big: 1,
    hat: { none: 8, flatcap: 1, beanie: 1.2 }, acc: { scar: 0.35, chain: 0.2, toothpick: 0.2 }
  },
  driver: {
    m: { leather: 5, suitOpen: 1, turtle: 1 }, f: { leather: 5, turtle: 1 },
    hat: { flatcap: 3, none: 4.5, trilby: 1 }, acc: { sunglasses: 0.5, toothpick: 0.2, cigarette: 0.2 }
  },
  gunrunner: {
    m: { leather: 4, hoodie: 1, work: 1.5 }, f: { leather: 4, hoodie: 1 },
    hat: { beanie: 4, none: 3.5, flatcap: 1 }, acc: { cigarette: 0.35, scar: 0.2, chain: 0.15 }
  },
  cook: {
    m: { work: 3, hoodie: 2, turtle: 1 }, f: { work: 3, hoodie: 2, turtle: 1 },
    hat: { none: 6, beanie: 2 }, acc: { roundGlasses: 0.45, goggles: 0.4 }
  },
  accountant: {
    m: { vest: 6, suit: 2 }, f: { vest: 2, suitF: 4 },
    hairM: { part: 5, slick: 2, receding: 2 }, hairF: { bun: 3, bob: 2, updo: 2 },
    hat: { none: 9, trilby: 1 }, acc: { roundGlasses: 0.75, pencil: 0.15 }
  },
  lawyer: {
    m: { suit: 7, vest: 1 }, f: { suitF: 7 },
    hairM: { part: 4, slick: 3, crop: 1 }, hairF: { bob: 3, updo: 3, bun: 2, waves: 2 },
    hat: { none: 8, fedora: 1.2 }, acc: { glasses: 0.45, pocketSquare: 0.5 }
  },
  hacker: {
    m: { hoodUp: 6, hoodie: 2 }, f: { hoodUp: 6, hoodie: 2 },
    hat: { none: 1 }, acc: { glasses: 0.3, screenGlow: 1 }
  },
  triggerman: {
    m: { turtleCoat: 4, turtle: 2, trench: 2 }, f: { turtleCoat: 3, trench: 2, turtle: 2 },
    hat: { trilby: 3, fedora: 3, none: 2.5 }, acc: { scar: 0.5, coldEye: 1, toothpick: 0.1 }
  },
  boss: {
    m: { pinstripe: 6, suit: 2, trench: 1.5 }, f: { pinstripeF: 3, fur: 3, dress: 1.5 },
    hairM: { slick: 5, part: 2, pomp: 1, receding: 0.7, bald: 0.6 }, hairF: { updo: 3, waves: 3, bob: 2, bun: 1.5 },
    hat: { fedora: 5, none: 5 }, acc: { cigar: 0.5, cigarette: 0.25, rose: 0.5, pocketSquare: 0.45, pearls: 0.5, earring: 0.4 }
  }
};

function outfitFor(kind, R, f) {
  const tie = R.w({ red: 3, dark: 2, stripe: 1.5 });
  switch (kind) {
    case 'suit': return { kind: 'suit', tie: f ? null : tie, open: f, vest: !f && R.p(0.2) };
    case 'suitOpen': return { kind: 'suit', tie: null, open: true };
    case 'suitF': return { kind: 'suit', tie: null, open: true };
    case 'pinstripe': return { kind: 'suit', tie, pin: true, vest: R.p(0.4) };
    case 'pinstripeF': return { kind: 'suit', tie: null, open: true, pin: true };
    case 'turtleCoat': return { kind: 'suit', inner: 'turtle', coat: true };
    default: return { kind, tie: kind === 'vest' || kind === 'trench' ? tie : null };
  }
}

/** Every visual decision for one character, derived from the seed. */
function genTraits(seedIn, gender, role) {
  const seed = normSeed(seedIn);
  const f = gender === 'f';
  const look = LOOKS[role] || LOOKS._;
  const A = rng(mix(seed, 11)); // anatomy
  const H = rng(mix(seed, 23)); // hair & facial hair
  const O = rng(mix(seed, hashStr('o:' + (role || '_')))); // outfit & props (role dependent)
  const B = rng(mix(seed, 37)); // background
  const big = look.big ? 1 : 0;
  const age = Math.pow(A.f(), 1.7);
  const face = {
    top: A.r(38.5, 41.5) + (f ? 1.5 : 0),
    chin: f ? A.r(123.5, 127) : A.r(125.5, 130),
    hw: (f ? A.r(26.8, 28.6) : A.r(29, 31.6)) + big * 1.8,
    cheekK: A.r(0.97, 1.03),
    jawK: f ? A.r(0.6, 0.7) : big ? A.r(0.88, 0.96) : A.r(0.72, 0.88),
    jawDrop: A.r(0.17, 0.21),
    chinW: f ? A.r(4.5, 6.5) : A.r(6.5, 10.5) + big,
    noseK: A.r(0.69, 0.72),
    noseW: A.r(3.8, 5.8),
    mouthK: A.r(0.29, 0.35),
    lip: f ? A.r(1.9, 2.7) : A.r(0.9, 1.7),
    browT: f ? A.r(1.1, 1.5) : A.r(1.8, 2.9),
    browArch: A.r(-0.8, 1.4) + (f ? 1.1 : 0),
    browTilt: A.r(-0.6, 1.4),
    turn: A.r(-0.12, 0.34),
    nw: (f ? A.r(10.5, 12) : A.r(13.5, 16)) + big * 5,
    nb: f ? 142 : 140,
    sw: (f ? A.r(58, 64) : A.r(70, 77)) + big * 11,
    shY: (f ? 165 : 162) - big * 3,
    smile: A.r(-0.5, 1),
    eyeK: A.r(0.9, 1.12),
    eyeSp: A.r(0.39, 0.44),
    age
  };
  let hair = H.w((f ? look.hairF : look.hairM) || (f ? HAIR_F : HAIR_M));
  const hairColor = age > 0.55 && H.p(0.6) ? 'silver' : H.p(f ? 0.16 : 0.07) ? 'auburn' : 'dark';
  const facial = f ? 'none' : H.w(look.facial || FACIAL);
  const outKind = O.w(f ? look.f : look.m);
  const out = outfitFor(outKind, O, f);
  let hat = out.kind === 'hoodUp' ? 'none' : O.w(look.hat);
  const acc = {};
  for (const [k, p] of Object.entries(look.acc || {})) if (O.p(p)) acc[k] = true;
  if (f) { delete acc.cigar; acc.lipstick = true; if (O.p(0.45)) acc.earring = true; } else delete acc.pearls;
  if (role === 'boss' && !f && O.p(0.5) && !acc.cigar) acc.cigar = true;
  // one eyewear, one thing in the mouth
  const eyes = ['sunglasses', 'roundGlasses', 'glasses', 'goggles'].filter((k) => acc[k]);
  eyes.slice(1).forEach((k) => delete acc[k]);
  const mouth = ['cigar', 'cigarette', 'toothpick'].filter((k) => acc[k]);
  mouth.slice(1).forEach((k) => delete acc[k]);
  if (acc.goggles && hat !== 'none') hat = 'none';
  return {
    key: seed.toString(36), seed, g: f ? 'f' : 'm', role, face, hair, hairColor, facial, out, hat,
    hatBand: O.w({ red: 2, dark: 3 }), acc,
    light: B.p(0.62) ? 'r' : 'l',
    bg: { gx: B.r(-6, 14), blinds: B.p(0.4), bGap: B.r(13, 18), bAng: B.r(0.32, 0.55), rain: B.p(0.22), bokeh: B.p(0.45), haze: B.p(0.5) }
  };
}

// The hair style actually drawn: a raised hood hides it; under a hat men keep a tidy crop and women
// let the hair fall below the brim so the read stays clear at thumbnail size.
function effHair(T) {
  const h = T.hair, f = T.g === 'f';
  if (T.out.kind === 'hoodUp') return 'hood';
  if (T.hat !== 'none' && (f ? h !== 'waves' && h !== 'bob' && h !== 'pony' : h === 'pomp' || h === 'curls')) return f ? (T.seed & 1 ? 'bob' : 'waves') : 'crop';
  return h;
}

// ───────────────────────────── renderer ─────────────────────────────
function render(T, size, mood, framing) {
  const uid = `p${(T.seed % 36).toString(36)}${(SEQ = (SEQ + 1) % 2147483647).toString(36)}-`;
  const defs = [], grads = {}, sil = [];
  const L = { bg: [], back: [], body: [], neck: [], collar: [], ears: [], head: [], face: [], hair: [], shade: [], hat: [], rim: [], acc: [], glint: [], smoke: [] };
  const I = (k) => uid + k, U = (k) => `url(#${uid}${k})`;
  const add = (l, s) => L[l].push(s);
  const def = (k, d, inSil = true) => { defs.push(`<path id="${I(k)}" d="${d}"/>`); if (inSil) sil.push(k); };
  const use = (l, k, fill, a = '') => add(l, `<use href="#${I(k)}" fill="${fill}"${a}/>`);
  const shape = (l, k, d, fill, inSil = true, a = '') => { def(k, d, inSil); use(l, k, fill, a); };
  // consecutive paths with identical styling in the same layer are merged into one element
  let last = null;
  const pth = (l, d, rest) => {
    if (last && last.l === l && last.rest === rest && last.i === L[l].length - 1) { last.d += d; L[l][last.i] = `<path d="${last.d}"${rest}/>`; return; }
    add(l, `<path d="${d}"${rest}/>`);
    last = { l, d, rest, i: L[l].length - 1 };
  };
  const fp = (l, d, fill, op = 1, a = '') => pth(l, d, ` fill="${fill[0] === '#' ? hexA(fill, op) : fill}"${op < 1 && fill[0] !== '#' ? ` opacity="${o2(op)}"` : ''}${a}`);
  const ln = (l, d, stroke, w, op = 1, a = '') => pth(l, d, ` stroke="${stroke[0] === '#' ? hexA(stroke, op) : stroke}" stroke-width="${n(w)}"${op < 1 && stroke[0] !== '#' ? ` opacity="${o2(op)}"` : ''}${a}`);
  const fs = (l, d, fill, stroke, w, op) => add(l, `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${n(w)}" stroke-opacity="${o2(op)}"/>`);
  const st = (o, c, a = 1) => `<stop${o ? ` offset="${o2(o)}"` : ''} stop-color="${hexA(c, a)}"/>`;
  const lin = (k, x1, y1, x2, y2, stops) => {
    grads[k] ??= `<linearGradient id="${I(k)}" href="#${I('U')}" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}">${stops}</linearGradient>`;
    return U(k);
  };
  const rad = (k, x, y, r, stops) => {
    grads[k] ??= `<radialGradient id="${I(k)}" href="#${I('U')}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}">${stops}</radialGradient>`;
    return U(k);
  };
  // bounding-box gradient (fractions of the shape's box); only non-default coords are written
  const linB = (k, x1, y1, x2, y2, stops) => {
    grads[k] ??= `<linearGradient id="${I(k)}"${x1 ? ` x1="${x1}"` : ''}${y1 ? ` y1="${y1}"` : ''}${x2 !== 1 ? ` x2="${x2}"` : ''}${y2 ? ` y2="${y2}"` : ''}>${stops}</linearGradient>`;
    return U(k);
  };
  grads.U = `<linearGradient id="${I('U')}" gradientUnits="userSpaceOnUse"/>`;
  const bbr = (k, stops) => { grads[k] ??= `<radialGradient id="${I(k)}">${stops}</radialGradient>`; return U(k); };

  const cold = mood === 'cold';
  const RIM1 = cold ? C.bone : C.ember, RIM2 = cold ? C.dust : C.crimson, RIM3 = cold ? '#2a2625' : C.b700, HOT = cold ? '#fff' : C.hot;
  const SH = SHEEN[T.hairColor] === C.crimson && cold ? C.dust : SHEEN[T.hairColor];
  const RR = rng(mix(T.seed, 99)); // render-only noise (rain, curls)

  // ── geometry ──
  // small avatars get a head-and-shoulders crop and skip detail that would not survive the downscale
  const close = framing === 'close' || (framing !== 'bust' && size <= 80), lite = close;
  const F = T.face, f = T.g === 'f', A = T.acc, out = lite && T.out.pin ? { ...T.out, pin: false } : T.out;
  const cx = 100, top = F.top, chin = F.chin, Hh = chin - top, hw = F.hw;
  const kR = 1 + F.turn * 0.07, kL = 1 - F.turn * 0.07, fx = -F.turn * 7;
  const eyeY = top + Hh * 0.485, browY = eyeY - Hh * 0.08, noseY = top + Hh * F.noseK;
  const mouthY = noseY + (chin - noseY) * 0.4, templeY = top + Hh * 0.36, cheekY = top + Hh * 0.6, jawY = chin - Hh * F.jawDrop;
  const cheekW = hw * F.cheekK, jawW = hw * F.jawK, chinW = F.chinW;
  const nw = F.nw, nb = F.nb, sw = F.sw, shY = F.shY;
  const ew = hw * 0.16 * F.eyeK, eyeSp = hw * F.eyeSp, exL = cx + fx - eyeSp * kL, exR = cx + fx + eyeSp * kR, mx = cx + fx * 1.1, mw = hw * F.mouthK;
  const hl = top + Hh * 0.16, sbY = eyeY + 1;
  const hairFill = HAIR[T.hairColor];

  // ── background ──
  const bgx = 100 + T.bg.gx;
  // a cooler night: charcoal / cold blue-grey backdrop (the 'hot' and 'cold' moods keep their own), with red kept to
  // one distant neon glow on the light side, the source of the red rim
  const night = !cold && mood !== 'hot', NB = '#c3ccd6';
  {
    const hotM = mood === 'hot', base = hotM ? C.b700 : night ? '#101215' : '#240406';
    add('bg', `<rect width="200" height="200" fill="${rad('bg', bgx + 14, 70, 150, st(0, cold ? '#5a5251' : hotM ? C.b500 : '#3a4149') + st(0.22, cold ? '#1d1919' : hotM ? C.b700 : '#1a1d21') + st(0.56, base) + st(1, C.ink))}"/>`);
    if (night) add('bg', `<circle cx="194" cy="12" r="42" fill="${bbr('ng', st(0, C.crimson, 0.28) + st(1, C.crimson, 0))}"/>`);
  }
  if (T.bg.blinds) {
    const g = T.bg.bGap;
    grads.bp = `<pattern id="${I('bp')}" width="10" height="${n(g)}" patternUnits="userSpaceOnUse" patternTransform="rotate(${n(-T.bg.bAng * 60)})"><path d="M0 0h10v${n(g * 0.42)}H0z" fill="${cold ? C.bone : night ? NB : C.ember}"/></pattern>`;
    add('bg', `<path d="M40 0H200V150Z" fill="${U('bp')}" opacity="${night ? '.06' : '.12'}"/>`);
  }
  if (T.bg.bokeh) {
    const g = bbr('bk', st(0, cold ? C.bone : C.ember, 0.35) + st(1, C.crimson, 0)), gc = night ? bbr('bc', st(0, NB, 0.15) + st(1, NB, 0)) : g;
    for (let i = 0; i < 5; i++) {
      const x = RR.p(0.5) ? RR.r(4, 48) : RR.r(152, 196), y = RR.r(10, 120), r = RR.r(4, 13);
      add('bg', `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${i ? gc : g}"/>`);
    }
  }
  if (T.bg.haze && !lite) add('bg', `<ellipse cx="${n(bgx - 30)}" cy="150" rx="90" ry="40" fill="${bbr('hz', st(0, C.dust, 0.1) + st(1, C.dust, 0))}"/>`);
  if (T.bg.rain && !lite) {
    let d = '';
    for (let i = 0; i < 16; i++) { const x = RR.r(0, 200), y = RR.r(-5, 185), l = RR.r(7, 16); d += P0`M${x} ${y}l${-l * 0.2} ${l}`; }
    ln('bg', d, C.bone, 0.5, 0.13);
  }

  // ── body & clothes ──
  const torsoD = sym(cx, 0, nb - 12, [[nw - 1, nb - 12], [nw + 5, nb - 3, sw - 24, shY - 12, sw - 7, shY - 3], [sw + 2, shY + 1, sw + 6, shY + 10, sw + 7.5, 214]]);
  const neckD = sym(cx, nw * 0.88, jawY - 10, [[nw, jawY + 6, nw + 0.4, nb - 13, nw + 6, nb + 2]]);
  const armCrease = (op = 0.75) => {
    for (const s of [-1, 1]) ln('body', P0`M${cx + s * (sw - 15)} ${shY + 6}C${cx + s * (sw - 19)} ${shY + 18} ${cx + s * (sw - 19)} ${shY + 30} ${cx + s * (sw - 17)} 206`, C.black, 1.5, op);
  };
  const shoulderSheen = (op = 0.35) => {
    ln('body', P0`M${cx + nw + 14} ${nb + 6}C${cx + sw - 26} ${shY - 4} ${cx + sw - 12} ${shY} ${cx + sw - 5} ${shY + 12}`, RIM3, 5, op);
  };
  const VB = 214;
  const shirtFill = linB('sh', 1, 0, 0, 1, st(0, '#3a302e') + st(1, '#1b1514'));

  function shirtCollar(open, l = 'collar') {
    for (const s of [-1, 1]) {
      const d = open
        ? P0`M${cx + s * (nw + 2.5)} ${nb - 16}C${cx + s * (nw + 1)} ${nb - 4} ${cx + s * (nw + 6)} ${nb + 6} ${cx + s * (nw + 3)} ${nb + 16}C${cx + s * 12} ${nb + 8} ${cx + s * 7} ${nb} ${cx + s * 5} ${nb - 8}C${cx + s * 8} ${nb - 11} ${cx + s * (nw - 2)} ${nb - 13} ${cx + s * (nw - 1)} ${nb - 17}Z`
        : P0`M${cx + s * (nw + 2.5)} ${nb - 16}C${cx + s * (nw - 1)} ${nb - 6} ${cx + s * 10} ${nb + 4} ${cx + s * 7.5} ${nb + 10}L${cx + s * 1.5} ${nb - 3}C${cx + s * 5} ${nb - 8} ${cx + s * (nw - 3)} ${nb - 12} ${cx + s * (nw - 1.5)} ${nb - 17}Z`;
      fs(l, d, s > 0 ? '#3a3130' : '#241d1c', s > 0 ? RIM2 : C.black, 0.6, s > 0 ? 0.45 : 0.6);
    }
  }
  function tie(style, bottom = VB, l = 'collar') {
    const fill = style === 'dark' ? '#0a0707' : linB('ti', 0.8, 0, 0.2, 1, st(0, C.b500) + st(1, C.b900));
    fp(l, P0`M${cx - 3.2} ${nb + 2}L${cx + 3.2} ${nb + 2}C${cx + 5} ${nb + 20} ${cx + 7} ${nb + 40} ${cx + 8.5} ${bottom}L${cx - 8.5} ${bottom}C${cx - 7} ${nb + 40} ${cx - 5} ${nb + 20} ${cx - 3.2} ${nb + 2}Z`, fill);
    if (style === 'stripe' && !lite) {
      let d = '';
      for (let y = nb + 8; y < bottom; y += 7) d += P0`M${cx - 8} ${y + 4}L${cx + 8} ${y - 3}`;
      ln(l, d, C.bone, 1, 0.22);
    }
    ln(l, P0`M${cx + 2.6} ${nb + 4}C${cx + 4.5} ${nb + 22} ${cx + 6} ${nb + 40} ${cx + 7.5} ${bottom}`, style === 'dark' ? C.crimson : C.ember, 0.8, 0.45);
    fp(l, P0`M${cx - 4.6} ${nb - 7}L${cx + 4.6} ${nb - 7}L${cx + 3.2} ${nb + 2.5}L${cx - 3.2} ${nb + 2.5}Z`, style === 'dark' ? '#0c0808' : C.b700);
  }
  function lapels(fill, l = 'collar', wide = 0) {
    let all = '', edge = '';
    for (const s of [-1, 1]) {
      const d = P0`M${cx + s * (nw + 3)} ${nb - 15}C${cx + s * (nw - 1)} ${nb + 10} ${cx + s * 10} ${nb + 45} ${cx + s * 6} ${VB}L${cx + s * (17 + wide)} ${VB}C${cx + s * (21 + wide)} ${nb + 50} ${cx + s * (nw + 18 + wide)} ${nb + 30} ${cx + s * (nw + 23 + wide)} ${nb + 20}L${cx + s * (nw + 15 + wide * 0.6)} ${nb + 17}L${cx + s * (nw + 16 + wide * 0.5)} ${nb + 9}C${cx + s * (nw + 12)} ${nb} ${cx + s * (nw + 9)} ${nb - 9} ${cx + s * (nw + 8)} ${nb - 15}Z`;
      all += d;
      ln(l, P0`M${cx + s * (17 + wide)} ${VB}C${cx + s * (21 + wide)} ${nb + 50} ${cx + s * (nw + 18 + wide)} ${nb + 30} ${cx + s * (nw + 23 + wide)} ${nb + 20}L${cx + s * (nw + 15 + wide * 0.6)} ${nb + 17}L${cx + s * (nw + 16 + wide * 0.5)} ${nb + 9}C${cx + s * (nw + 12)} ${nb} ${cx + s * (nw + 9)} ${nb - 9} ${cx + s * (nw + 8)} ${nb - 15}`,
        s > 0 ? RIM1 : C.bone, s > 0 ? 0.9 : 0.6, s > 0 ? 0.6 : 0.12);
      edge += P0`M${cx + s * (nw + 3)} ${nb - 15}C${cx + s * (nw - 1)} ${nb + 10} ${cx + s * 10} ${nb + 45} ${cx + s * 6} ${VB}`;
    }
    // the lapel fills go underneath their rim strokes
    L[l].splice(L[l].length - 2, 0, `<path d="${all}" fill="${fill}"/>` + (out.pin ? `<path d="${all}" fill="${U('ps')}"/>` : ''));
    last = null;
    ln(l, edge, C.black, 1.2, 0.8);
  }
  function vOpen(depth, fillV, l = 'collar') {
    fp(l, P0`M${cx - nw - 3} ${nb - 15}C${cx - nw + 1} ${nb - 9} ${cx - 6} ${nb - 6} ${cx} ${nb - 5}C${cx + 6} ${nb - 6} ${cx + nw - 1} ${nb - 9} ${cx + nw + 3} ${nb - 15}L${cx + 6} ${depth}L${cx - 6} ${depth}Z`, fillV);
  }
  function skinV(depth, w = 7, l = 'collar') {
    fp(l, P0`M${cx - w} ${nb - 9}C${cx - w * 0.6} ${nb} ${cx - 1.5} ${depth - 4} ${cx} ${depth}C${cx + 1.5} ${depth - 4} ${cx + w * 0.6} ${nb} ${cx + w} ${nb - 9}Z`, linB('sv', 0, 0, 0, 1, st(0, '#060404') + st(1, C.skin)));
  }
  function pocketSquare() {
    const x = cx + 33, y = nb + 47;
    ln('collar', P`M${x - 3} ${y + 1}L${x + 15} ${y - 1}`, C.black, 1.4, 0.9);
    fp('collar', P`M${x} ${y + 0.6}C${x + 1} ${y - 3} ${x + 2} ${y - 5} ${x + 3.4} ${y - 5.6}C${x + 4} ${y - 3.4} ${x + 5} ${y - 2.6} ${x + 6} ${y - 2.4}C${x + 7} ${y - 4} ${x + 8.4} ${y - 5.4} ${x + 10} ${y - 6}C${x + 10.4} ${y - 3} ${x + 10.8} ${y - 1} ${x + 11} ${y}Z`, T.hatBand === 'red' ? C.crimson : C.bone, 0.75);
  }

  const outfits = {
    suit() {
      shape('body', 'tor', torsoD, C.cloth);
      if (out.pin) use('body', 'tor', U('ps'));
      armCrease();
      shoulderSheen(0.25);
      if (out.inner === 'turtle') {
        turtleneck('collar');
        vOpen(VB, C.knit);
        ribs(nb - 2, VB, 22, 0.35);
      } else {
        vOpen(VB, shirtFill);
        if (out.vest) {
          fp('collar', P0`M${cx - nw + 2} ${nb + 2}L${cx - 4} ${VB}L${cx + 4} ${VB}L${cx + nw - 2} ${nb + 2}L${cx + 8} ${nb + 34}L${cx} ${nb + 40}L${cx - 8} ${nb + 34}Z`, '#120c0c');
          ln('collar', P0`M${cx + 0.5} ${nb + 44}V${VB}`, C.parch, 2.4, 0.55, ' stroke-dasharray="0 9"');
        }
        if (out.tie) tie(out.tie);
        else skinV(out.vest ? nb + 12 : nb + (f ? 26 : 18), f ? 9 : 7);
        shirtCollar(!out.tie);
      }
      lapels(out.coat ? '#100b0b' : '#140e0e', 'collar', out.coat ? 4 : 0);
      if (A.pocketSquare) pocketSquare();
      if (out.fur) furCollar();
    },
    turtle() {
      shape('body', 'tor', torsoD, C.knit);
      armCrease(0.6);
      shoulderSheen(0.3);
      ribs(nb + 2, VB, 60, 0.18);
      turtleneck('collar');
    },
    leather() {
      shape('body', 'tor', torsoD, C.leather);
      armCrease(0.8);
      // T-shirt under an open biker jacket
      vOpen(VB, '#171111');
      fp('collar', P0`M${cx - nw - 1} ${nb - 9}C${cx - 8} ${nb + 3} ${cx + 8} ${nb + 3} ${cx + nw + 1} ${nb - 9}`, 'none', 1, ` stroke="${C.black}" stroke-width="2.4"`);
      for (const s of [-1, 1]) {
        const d = P0`M${cx + s * (nw + 4)} ${nb - 16}C${cx + s * (nw + 1)} ${nb + 2} ${cx + s * 12} ${nb + 30} ${cx + s * 9} ${VB}L${cx + s * 22} ${VB}C${cx + s * 25} ${nb + 48} ${cx + s * (nw + 26)} ${nb + 34} ${cx + s * (nw + 31)} ${nb + 28}L${cx + s * (nw + 21)} ${nb + 6}C${cx + s * (nw + 16)} ${nb - 2} ${cx + s * (nw + 12)} ${nb - 10} ${cx + s * (nw + 10)} ${nb - 17}Z`;
        fp('collar', d, '#120c0c');
        ln('collar', P0`M${cx + s * (nw + 31)} ${nb + 28}L${cx + s * (nw + 21)} ${nb + 6}C${cx + s * (nw + 16)} ${nb - 2} ${cx + s * (nw + 12)} ${nb - 10} ${cx + s * (nw + 10)} ${nb - 17}`, s > 0 ? RIM1 : C.bone, 0.9, s > 0 ? 0.55 : 0.12);
        add('collar', `<circle cx="${n(cx + s * (nw + 25))}" cy="${n(nb + 25)}" r="1.1" fill="${hexA(C.parch, .5)}"/>`);
      }
      // zipper and specular streaks
      ln('collar', P0`M${cx + 20} ${VB}C${cx + 21} ${nb + 50} ${cx + 22} ${nb + 30} ${cx + nw + 20} ${nb + 12}`, C.dust, 0.7, 0.35, ' stroke-dasharray="1 1.2"');
      ln('body', P0`M${cx + sw - 20} ${shY - 6}C${cx + sw - 8} ${shY - 2} ${cx + sw + 1} ${shY + 8} ${cx + sw + 3} ${shY + 24}`, RIM1, 1.6, 0.45);
      ln('body', P0`M${cx + sw - 30} ${shY + 18}C${cx + sw - 26} ${shY + 26} ${cx + sw - 24} 190 ${cx + sw - 23} 200`, RIM2, 1.2, 0.3);
      ln('body', P0`M${cx - sw + 24} ${shY - 4}C${cx - sw + 12} ${shY} ${cx - sw + 4} ${shY + 10} ${cx - sw + 1} ${shY + 22}`, C.bone, 1.2, 0.1);
    },
    hoodie(up) {
      shape('body', 'tor', torsoD, '#110c0c');
      armCrease(0.6);
      if (!up) {
        shape('body', 'hdn', P0`M${cx - nw - 24} ${nb + 8}C${cx - nw - 27} ${nb - 6} ${cx - nw - 8} ${nb - 19} ${cx} ${nb - 20}C${cx + nw + 8} ${nb - 19} ${cx + nw + 27} ${nb - 6} ${cx + nw + 24} ${nb + 8}C${cx + nw + 12} ${nb + 15} ${cx + nw} ${nb + 9} ${cx} ${nb + 10}C${cx - nw} ${nb + 9} ${cx - nw - 12} ${nb + 15} ${cx - nw - 24} ${nb + 8}Z`, '#150f0f');
        ln('body', P0`M${cx + nw + 2} ${nb - 15}C${cx + nw + 14} ${nb - 12} ${cx + nw + 24} ${nb - 4} ${cx + nw + 24} ${nb + 8}`, C.black, 1.4, 0.7);
      }
      fp('collar', P0`M${cx - nw - 2} ${nb - 6}C${cx - 8} ${nb + 7} ${cx + 8} ${nb + 7} ${cx + nw + 2} ${nb - 6}L${cx + nw + 3} ${nb - 2}C${cx + 8} ${nb + 11} ${cx - 8} ${nb + 11} ${cx - nw - 3} ${nb - 2}Z`, '#1a1313');
      for (const s of [-1, 1]) {
        ln('collar', P0`M${cx + s * 7} ${nb + 7}C${cx + s * 7.5} ${nb + 20} ${cx + s * 6} ${nb + 32} ${cx + s * 7.5} ${nb + 40}`, s > 0 ? C.parch : C.dust, 1.1, s > 0 ? 0.55 : 0.3);
        fp('collar', P0`M${cx + s * 7.5 - 1} ${nb + 40}l2 0l0 4.5l-2 0Z`, C.parch, 0.5);
      }
      shoulderSheen(0.2);
    },
    hoodUp() { this.hoodie(true); },
    trench() {
      shape('body', 'tor', torsoD, '#120d0c');
      armCrease();
      vOpen(VB, shirtFill);
      if (out.tie) tie(out.tie); else skinV(nb + 16);
      shirtCollar(!out.tie);
      lapels('#151010', 'collar', 6);
      for (const s of [-1, 1]) {
        // raised collar standing up behind the jaw
        const d = P0`M${cx + s * (nw + 3)} ${nb + 4}C${cx + s * (nw - 2)} ${nb - 10} ${cx + s * (nw - 1)} ${jawY + 8} ${cx + s * (nw + 2)} ${jawY - 2}L${cx + s * (nw + 14)} ${jawY + 4}C${cx + s * (nw + 18)} ${nb - 12} ${cx + s * (nw + 25)} ${nb} ${cx + s * (nw + 31)} ${nb + 9}L${cx + s * (nw + 18)} ${nb + 14}Z`;
        shape('neck', 'tc' + (s > 0 ? 'r' : 'l'), d, '#161010');
        ln('neck', P0`M${cx + s * (nw + 2)} ${jawY - 1}C${cx + s * nw} ${jawY + 12} ${cx + s * (nw + 1)} ${nb - 6} ${cx + s * (nw + 4)} ${nb + 4}`, C.black, 1.3, 0.8);
      }
      for (let i = 0; i < 2; i++) add('collar', `<circle cx="${n(cx + 26)}" cy="${n(nb + 40 + i * 18)}" r="1.6" fill="${C.black}"/><circle cx="${n(cx - 26)}" cy="${n(nb + 40 + i * 18)}" r="1.6" fill="${C.black}"/>`);
      shoulderSheen(0.3);
    },
    vest() {
      shape('body', 'tor', torsoD, linB('sl', 0.88, 0, 0.25, 1, st(0, '#2e2625') + st(1, '#151110')));
      // sleeve folds
      for (const s of [-1, 1]) ln('body', P0`M${cx + s * (sw - 10)} ${shY + 12}C${cx + s * (sw - 6)} ${shY + 20} ${cx + s * (sw - 9)} ${shY + 30} ${cx + s * (sw - 4)} 205`, C.black, 1, 0.5);
      vOpen(VB, shirtFill);
      tie(out.tie || 'dark');
      shirtCollar(false);
      const vest = sym(cx, 0, nb + 30, [[nw + 1, nb - 6], [nw + 9, nb - 2, sw - 30, shY - 12, sw - 24, shY - 5], [sw - 31, shY + 14, sw - 27, shY + 32, sw - 20, VB]]);
      fp('collar', vest, '#0f0a0a');
      ln('collar', P0`M${cx + 0.5} ${nb + 36}V${VB}`, C.parch, 2.4, 0.55, ' stroke-dasharray="0 9"');
      ln('collar', P0`M${cx + nw + 1} ${nb - 6}L${cx} ${nb + 30}`, RIM2, 0.8, 0.4);
      for (const s of [-1, 1]) ln('collar', P0`M${cx + s * (sw - 31)} ${shY - 5}C${cx + s * (sw - 32)} ${shY + 14} ${cx + s * (sw - 27)} ${shY + 32} ${cx + s * (sw - 20)} ${VB}`, s > 0 ? RIM2 : C.black, 1, s > 0 ? 0.5 : 0.8);
      if (A.pencil) ln('collar', P0`M${cx + 30} ${nb + 30}l2 12`, C.parch, 1.4, 0.6);
    },
    work() {
      shape('body', 'tor', torsoD, '#191312');
      armCrease(0.6);
      vOpen(VB, '#191312');
      skinV(nb + 18, 7);
      shirtCollar(true);
      ln('collar', P0`M${cx} ${nb + 18}L${cx} ${VB}`, C.black, 1.2, 0.7);
      for (const s of [-1, 1]) {
        fp('collar', P0`M${cx + s * 14} ${nb + 30}L${cx + s * 34} ${nb + 29}L${cx + s * 34} ${nb + 37}L${cx + s * 24} ${nb + 40}L${cx + s * 14} ${nb + 37}Z`, '#120d0d');
        ln('collar', P0`M${cx + s * 14} ${nb + 30}L${cx + s * 34} ${nb + 29}`, s > 0 ? RIM2 : C.bone, 0.7, s > 0 ? 0.5 : 0.1);
      }
      shoulderSheen(0.3);
    },
    dress() {
      shape('body', 'tor', torsoD, linB('bs', 0.82, 0, 0.3, 1, st(0, '#1f1313') + st(1, '#0f0909')));
      // collarbones
      for (const s of [-1, 1]) ln('body', P0`M${cx + s * 5} ${nb + 6}C${cx + s * 14} ${nb + 3} ${cx + s * 26} ${nb + 4} ${cx + s * 38} ${nb + 2}`, s > 0 ? RIM2 : C.black, 1, s > 0 ? 0.35 : 0.6);
      const dd = P0`M${cx - sw - 8} 214L${cx - sw + 14} ${nb + 36}C${cx - 30} ${nb + 30} ${cx - 16} ${nb + 28} ${cx - 6} ${nb + 40}C${cx - 3} ${nb + 44} ${cx + 3} ${nb + 44} ${cx + 6} ${nb + 40}C${cx + 16} ${nb + 28} ${cx + 30} ${nb + 30} ${cx + sw - 14} ${nb + 36}L${cx + sw + 8} 214Z`;
      fp('collar', dd, '#0c0808');
      ln('collar', P0`M${cx + 6} ${nb + 40}C${cx + 16} ${nb + 28} ${cx + 30} ${nb + 30} ${cx + sw - 14} ${nb + 36}`, RIM1, 1, 0.55);
      ln('collar', P0`M${cx + 22} ${nb + 48}C${cx + 26} ${nb + 60} ${cx + 24} 200 ${cx + 30} 214`, RIM2, 1.4, 0.25);
      for (const s of [-1, 1]) ln('collar', P0`M${cx + s * (sw - 20)} ${nb + 36}C${cx + s * (sw - 22)} ${nb + 20} ${cx + s * (nw + 14)} ${nb + 2} ${cx + s * (nw + 10)} ${nb - 4}`, '#0c0808', 2.2);
      return dd;
    },
    fur() {
      this.dress();
      furCollar();
    },
    velvet() {
      // black velvet (a wide, soft sheen where the nap catches the light) under a dark mink stole
      const dd = this.dress();
      fp('collar', dd, rad('vv', cx + 30, nb + 62, 58, st(0, '#4a1418', 0.42) + st(0.55, '#2a0b0e', 0.18) + st(1, '#2a0b0e', 0)));
      furCollar(true);
    },
    camel() {
      // (hand-tuned faces only) a camel-hair coat, the one warm colour in the frame, over a dark silk blouse, with a
      // fox collar turned up around the throat
      shape('body', 'tor', torsoD, linB('cm', 0.85, 0, 0.25, 1, st(0, '#5e4129') + st(0.5, '#38261a') + st(1, '#160f0a')));
      armCrease(0.6);
      shoulderSheen(0.3);
      vOpen(VB, '#0d0909');
      skinV(nb + 20, 8);
      lapels(linB('cl', 0.8, 0, 0.2, 1, st(0, '#4a3321') + st(1, '#1c130c')), 'collar', 5);
      for (let i = 0; i < 2; i++) add('collar', `<circle cx="${n(cx + 23)}" cy="${n(nb + 46 + i * 16)}" r="1.7" fill="#120b07"/>`);
      furCollar(true);
    },
    robe() {
      shape('body', 'tor', torsoD, '#0a0707');
      vOpen(nb + 26, shirtFill);
      tie('dark', nb + 26);
      shirtCollar(false);
      for (const s of [-1, 1]) {
        fp('collar', P0`M${cx + s * (nw + 3)} ${nb - 15}C${cx + s * (nw - 2)} ${nb + 6} ${cx + s * 6} ${nb + 18} ${cx} ${nb + 26}L${cx + s * 8} ${VB}L${cx + s * (sw + 8)} ${VB}L${cx + s * (sw + 2)} ${shY}C${cx + s * (sw - 20)} ${shY - 12} ${cx + s * (nw + 6)} ${nb - 2} ${cx + s * (nw + 3)} ${nb - 15}Z`, '#0b0808');
        for (let i = 0; i < 4; i++) ln('collar', P0`M${cx + s * (16 + i * 11)} ${nb + 34 + i * 3}C${cx + s * (14 + i * 11)} ${nb + 50} ${cx + s * (17 + i * 11)} 190 ${cx + s * (15 + i * 12)} 210`, i % 2 ? C.black : s > 0 ? RIM2 : C.bone, 1.1, i % 2 ? 0.9 : s > 0 ? 0.22 : 0.06);
      }
      ln('collar', P0`M${cx + nw + 3} ${nb - 15}C${cx + nw + 6} ${nb - 2} ${cx + sw - 20} ${shY - 12} ${cx + sw + 2} ${shY}`, RIM1, 1, 0.35);
    },
    uniform() {
      shape('body', 'tor', torsoD, '#110d0e');
      armCrease(0.7);
      vOpen(VB, '#110d0e');
      tie('dark');
      shirtCollar(false);
      ln('collar', P0`M${cx + 1} ${nb + 12}L${cx + 1} ${VB}`, C.black, 1, 0.6);
      for (const s of [-1, 1]) {
        // epaulette + pocket flap
        fp('collar', P0`M${cx + s * (nw + 10)} ${nb - 4}L${cx + s * (sw - 8)} ${shY - 7}L${cx + s * (sw - 7)} ${shY - 1}L${cx + s * (nw + 9)} ${nb + 2}Z`, '#0b0808');
        ln('collar', P0`M${cx + s * (nw + 10)} ${nb - 4}L${cx + s * (sw - 8)} ${shY - 7}`, s > 0 ? RIM1 : C.bone, 0.8, s > 0 ? 0.5 : 0.1);
        fp('collar', P0`M${cx + s * 12} ${nb + 36}L${cx + s * 32} ${nb + 35}L${cx + s * 32} ${nb + 41}L${cx + s * 22} ${nb + 44}L${cx + s * 12} ${nb + 41}Z`, '#0b0808');
      }
      // badge on the left breast (viewer's right), name bar on the other side
      fp('collar', P0`M${cx + 22} ${nb + 19}l6 -2l6 2l-0.6 7c-0.6 3-3 4.6-5.4 5.6c-2.4-1-4.8-2.6-5.4-5.6Z`, linB('bd', 1, 0, 0, 1, st(0, C.bone) + st(1, C.dust)), 0.85);
      fp('collar', P0`M${cx + 26} ${nb + 23}l2-1l2 1l-0.3 3.6c-0.4 1.4-1.2 2-1.7 2.4c-0.5-0.4-1.3-1-1.7-2.4Z`, C.dust, 0.9);
      fp('collar', P0`M${cx - 34} ${nb + 28}h14v3h-14Z`, C.parch, 0.45);
      if (out.stars) for (const s of [-1, 1]) add('collar', `<circle cx="${n(cx + s * (nw + 6))}" cy="${n(nb + 2)}" r="1.4" fill="${hexA(C.parch, .8)}"/>`);
    },
    scrubs() {
      shape('body', 'tor', torsoD, '#151010');
      armCrease(0.5);
      skinV(nb + 24, 11);
      ln('collar', P0`M${cx - 11} ${nb - 9}C${cx - 7} ${nb + 4} ${cx - 2} ${nb + 18} ${cx} ${nb + 24}C${cx + 2} ${nb + 18} ${cx + 7} ${nb + 4} ${cx + 11} ${nb - 9}`, '#231a1a', 2.4);
      fp('collar', P0`M${cx + 18} ${nb + 30}h16v14h-16Z`, '#120d0d');
      ln('collar', P0`M${cx + 18} ${nb + 30}h16`, RIM2, 0.7, 0.4);
      shoulderSheen(0.25);
    },
    loud() {
      shape('body', 'tor', torsoD, '#1a0c0d');
      use('body', 'tor', U('lp'));
      armCrease(0.7);
      skinV(nb + 24, 10);
      for (const s of [-1, 1]) {
        const d = P0`M${cx + s * (nw + 2)} ${nb - 16}C${cx + s * (nw + 4)} ${nb - 2} ${cx + s * (nw + 20)} ${nb + 8} ${cx + s * (nw + 26)} ${nb + 14}C${cx + s * 18} ${nb + 18} ${cx + s * 10} ${nb + 12} ${cx + s * 6} ${nb - 8}C${cx + s * 8} ${nb - 12} ${cx + s * (nw - 2)} ${nb - 13} ${cx + s * (nw - 1)} ${nb - 17}Z`;
        fp('collar', d, '#241112');
        ln('collar', d, s > 0 ? RIM1 : C.bone, 0.8, s > 0 ? 0.5 : 0.12);
      }
      shoulderSheen(0.3);
    }
  };
  function furCollar(mink = false) {
    const fill = mink
      ? linB('fm', 0.9, 0, 0.2, 1, st(0, '#2e201f') + st(0.45, '#170f0f') + st(1, '#090505'))
      : linB('fu', 0.9, 0, 0.2, 1, st(0, '#3e2c2a') + st(0.5, '#1f1615') + st(1, '#110b0b'));
    for (const s of [-1, 1]) {
      const X = (x) => cx + s * x;
      const outer = [[X(nw - 1), nb - 16], [X(nw + 9), nb - 11], [X(nw + 20), nb - 6], [X(sw - 24), shY - 12], [X(sw - 12), shY - 7], [X(sw - 3), shY + 2], [X(sw - 4), shY + 16], [X(sw - 9), shY + 30], [X(sw - 13), 214]];
      const inner = [[X(19), 214], [X(17), nb + 52], [X(14), nb + 34], [X(nw + 2), nb + 12], [X(nw - 1), nb - 16]];
      if (mink) {
        // plush, close pelt: many small bumps, then fine guard hairs along the edges instead of loose tufts
        const dense = (pts) => pts.flatMap((p, i) => i ? [[(pts[i - 1][0] + p[0]) / 2, (pts[i - 1][1] + p[1]) / 2], p] : [p]);
        const o2p = dense(outer), i2p = dense(inner);
        const d = bumpy(o2p, [1.5, 2.1, 1.2, 1.8], X(nw + 14), nb + 34) + bumpy(i2p, [1.2, 1.7], X(sw + 20), nb + 20, false) + 'Z';
        shape('collar', 'fu' + (s > 0 ? 'r' : 'l'), d, fill);
        let gl = '', gd = '';
        for (let i = 1; i < o2p.length; i++) {
          const [x0, y0] = o2p[i - 1], [x1, y1] = o2p[i];
          for (let j = 0; j < 2; j++) {
            const t = (j + RR.r(0.1, 0.9)) / 2, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
            const dx = x - X(nw + 14), dy = y - (nb + 34), l = Math.hypot(dx, dy) || 1, r = RR.r(1.6, 3);
            const seg = P`M${x - (dx / l) * 2} ${y - (dy / l) * 2}q${(dx / l) * r * 0.6 + s * 0.6} ${(dy / l) * r * 0.4} ${(dx / l) * r} ${(dy / l) * r}`;
            if (y > shY + 26) continue; // down the front the pelt lies flat: no guard hairs to catch the light
            if (s > 0) gl += seg; else if (!j) gd += seg; // the shadow side shows half as many (they barely read there)
          }
        }
        if (gl) ln('collar', gl, RIM2, 0.45, 0.45);
        if (gd) ln('collar', gd, C.dust, 0.4, 0.16);
        ln('collar', bumpy(inner, 1.4, X(sw + 20), nb + 20), C.black, 1.2, 0.5);
        ln('collar', P`M${X(nw + 12)} ${nb - 4}C${X(sw - 28)} ${shY - 10} ${X(sw - 14)} ${shY - 4} ${X(sw - 8)} ${shY + 8}`, s > 0 ? RIM2 : C.bone, 2.4, s > 0 ? 0.22 : 0.05);
        continue;
      }
      const d = bumpy(outer, [2.6, 3.4, 2.2], X(nw + 14), nb + 34) + bumpy(inner, [2, 2.8], X(sw + 20), nb + 20, false) + 'Z';
      shape('collar', 'fu' + (s > 0 ? 'r' : 'l'), d, fill);
      let fl = '';
      for (let i = 0; i < 10; i++) { const t = RR.f(), x = X(nw + 4 + t * (sw - nw - 14)), y = nb - 8 + t * (shY - nb + 6) + RR.r(0, 26); fl += P0`M${x} ${y}q${s * 2} 2 ${s * RR.r(-1, 2)} ${RR.r(4, 7)}`; }
      ln('collar', fl, s > 0 ? RIM2 : C.dust, 0.7, s > 0 ? 0.35 : 0.15);
    }
  }
  function ribs(y0, y1, half, op) {
    if (lite) return;
    let d = '';
    for (let x = -half; x <= half; x += 3.2) d += P0`M${cx + x} ${y0}L${cx + x * 1.04} ${y1}`;
    ln('collar', d, C.black, 0.9, op);
  }
  function turtleneck(l) {
    const tn = P0`M${cx - nw - 4} ${nb + 4}C${cx - nw - 3} ${nb - 8} ${cx - nw - 2.5} ${jawY + 10} ${cx - nw - 1.5} ${jawY + 1}L${cx + nw + 1.5} ${jawY + 1}C${cx + nw + 2.5} ${jawY + 10} ${cx + nw + 3} ${nb - 8} ${cx + nw + 4} ${nb + 4}C${cx + 10} ${nb + 9} ${cx - 10} ${nb + 9} ${cx - nw - 4} ${nb + 4}Z`;
    shape(l, 'tn', tn, C.knit);
    let d = '';
    for (let x = -nw; x <= nw; x += 2.6) d += P0`M${cx + x} ${jawY + 4}L${cx + x * 1.12} ${nb + 4}`;
    ln(l, d, C.black, 0.8, 0.5);
    ln(l, P0`M${cx - nw - 2.6} ${jawY + 13}C${cx - 8} ${jawY + 18} ${cx + 8} ${jawY + 18} ${cx + nw + 2.6} ${jawY + 13}`, C.black, 1.4, 0.8);
    ln(l, P0`M${cx + 6} ${jawY + 16.5}C${cx + 12} ${jawY + 16} ${cx + nw} ${jawY + 14} ${cx + nw + 2.6} ${jawY + 11.5}`, RIM2, 0.8, 0.45);
  }

  // pattern defs used by outfits
  if (out.pin) grads.ps = `<pattern id="${I('ps')}" width="5.5" height="10" patternUnits="userSpaceOnUse"><path d="M2.7 0V10" stroke="${C.crimson}" stroke-opacity=".2" stroke-width=".5"/></pattern>`;
  if (out.kind === 'loud') grads.lp = `<pattern id="${I('lp')}" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 6h12M6 0v12" stroke="${C.b500}" stroke-opacity=".35" stroke-width="2.2"/><circle cx="6" cy="6" r="2" fill="${hexA(C.parch, .2)}"/></pattern>`;

  // hood up: draw the hood mass behind the head
  if (out.kind === 'hoodUp') {
    shape('back', 'hu', sym(cx, 0, top - 11, [[hw * 0.85, top - 11, hw + 12, top + 4, hw + 12.5, eyeY], [hw + 13, chin - 4, hw + 20, nb - 8, nw + 30, nb + 8], [nw + 16, nb + 14], [0, nb + 14]], kR, kL), '#140e0e');
  }
  (outfits[out.kind] || outfits.suit).call(outfits);

  // neck
  shape('neck', 'nk', neckD, linB('nkg', 0, 0, 0, 1, st(0.1, '#000') + st(1, C.skin)));
  if (out.kind !== 'turtle' && out.inner !== 'turtle' && !f) ln('neck', P`M${cx + 1} ${jawY + 12}c1.2 3 1.2 5 0.3 7`, C.black, 1.2, 0.5);
  ln('neck', P`M${cx + nw - 1} ${jawY + 4}C${cx + nw * 0.7} ${jawY + 14} ${cx + 5} ${nb - 12} ${cx + 3} ${nb - 6}`, RIM2, 0.9, 0.18);

  // ears
  const earTop = browY + 1, earBot = noseY + 1.5, eh = earBot - earTop;
  for (const s of [-1, 1]) {
    const k = s > 0 ? kR : kL, ex = cx + s * hw * 0.96 * k, q = s * (s > 0 ? 1 : 1 - F.turn * 0.8);
    const d = P`M${ex} ${earTop + 2}C${ex + q * 4} ${earTop - 2.5} ${ex + q * 8.2} ${earTop - 0.5} ${ex + q * 7.8} ${earTop + eh * 0.35}C${ex + q * 7.4} ${earTop + eh * 0.72} ${ex + q * 4.6} ${earBot - 1} ${ex + q * 2} ${earBot}C${ex} ${earBot + 0.5} ${ex - q} ${earBot - 3} ${ex - q} ${earBot - 5}Z`;
    shape('ears', 'e' + (s > 0 ? 'r' : 'l'), d, s > 0 ? '#2a1214' : '#0d0808');
    ln('ears', P`M${ex + q * 1.6} ${earTop + 3}C${ex + q * 5.6} ${earTop + 1.5} ${ex + q * 6.2} ${earTop + eh * 0.55} ${ex + q * 3} ${earTop + eh * 0.7}`, C.black, 1.1, 0.75);
  }

  // head
  const headD = sym(cx, 0, top, [
    [hw * 0.56, top, hw, top + Hh * 0.13, hw, templeY],
    [hw, templeY + Hh * 0.1, cheekW, cheekY - Hh * 0.09, cheekW * 0.985, cheekY],
    [cheekW * 0.965, cheekY + Hh * 0.08, jawW + 3, jawY - Hh * 0.05, jawW, jawY],
    [jawW - 3, jawY + Hh * 0.07, chinW + 5, chin, chinW * 0.35, chin]
  ], kR, kL);
  const skinG = linB('skg', 1, 0.12, 0.2, 1, st(0, cold ? '#2a2525' : '#331517') + st(0.38, cold ? '#171313' : '#1b0e0f') + st(1, '#0b0707'));
  shape('head', 'hd', headD, skinG);
  // light planes: lit (right) side warm, shadow side cold
  defs.push(`<clipPath id="${I('hcl')}"><use href="#${I('hd')}"/></clipPath>`);
  {
    const X = (x) => cx + x * kR + fx * 0.4, er = exR + ew * 1.45;
    const pl = (k) => P`M${X(hw * (0.5 + k))} ${top - 2}C${X(hw * (0.6 + k))} ${top + Hh * 0.2} ${X(hw * (0.68 + k))} ${browY - 5} ${er + k * hw} ${eyeY - 1}C${er - 1 + k * hw} ${eyeY + 6} ${X(hw * (0.5 + k))} ${cheekY - 7} ${X(hw * (0.56 + k))} ${cheekY}C${X(hw * (0.64 + k))} ${cheekY + 6} ${X(jawW * (0.85 + k))} ${jawY - 3} ${X(jawW * (0.62 + k))} ${jawY + 6}C${X(jawW * (0.42 + k))} ${chin - 4} ${X(chinW + 2)} ${chin} ${X(chinW * 0.5)} ${chin + 2}L${X(hw + 12)} ${chin + 4}L${X(hw + 12)} ${top - 2}Z`;
    const g = lin('lpg', cx + hw, 0, cx + hw * 0.4, 0, st(0, RIM2, 0.5) + st(1, RIM2, 0.1));
    add('head', `<path d="${pl(0.06)}" fill="${g}" clip-path="url(#${I('hcl')})" opacity=".7"/>`);
  }
  const soft = bbr('sf', st(0, RIM2, 0.42) + st(1, RIM2, 0));
  const chx = cx + hw * kR * 0.8, chy = cheekY - 7;
  add('head', `<ellipse cx="${n(chx)}" cy="${n(chy)}" rx="${n(hw * 0.15)}" ry="${n(Hh * 0.11)}" transform="rotate(-14 ${n(chx)} ${n(chy)})" fill="${soft}" opacity=".7"/>`);
  add('head', `<ellipse cx="${n(cx + hw * kR * 0.72)}" cy="${n(top + Hh * 0.27)}" rx="${n(hw * 0.2)}" ry="${n(Hh * 0.1)}" fill="${soft}" opacity=".45"/>`);
  // hollow under the cheekbone (shadow side stronger)
  const sock = bbr('so', st(0.2, '#000', 0.75) + st(1, '#000', 0));
  for (const s of [-1, 1]) add('head', `<ellipse cx="${n(cx + fx + s * hw * 0.55)}" cy="${n(cheekY + Hh * 0.06)}" rx="${n(hw * 0.2)}" ry="${n(Hh * 0.05)}" fill="${sock}" opacity="${s > 0 ? '.3' : '.55'}"/>`);

  // ── face ──
  // soft frontal fill so the features read at avatar size
  add('face', `<ellipse cx="${n(cx + fx)}" cy="${n(noseY - 4)}" rx="${n(hw * 0.75)}" ry="${n(Hh * 0.36)}" fill="${bbr('ff', st(0, '#3a2224', 0.35) + st(1, '#3a2224', 0))}"/>`);
  for (const ex of [exL, exR]) add('face', `<ellipse cx="${n(ex)}" cy="${n(eyeY - 0.8)}" rx="${n(hw * 0.27)}" ry="${n(Hh * 0.07)}" fill="${sock}"/>`);
  // brow ridge highlight & cheekbone plane (lit side)
  ln('face', P`M${exR - 2} ${browY - 2.6}C${exR + 3} ${browY - 3.6} ${exR + 7} ${browY - 2.6} ${cx + hw * kR - 2.5} ${browY + 1}`, RIM2, 1.4, 0.35);
  // eyes
  const eh2 = Hh * 0.024 * F.eyeK;
  // drawn pass-by-pass (not eye-by-eye) so matching strokes merge into single paths
  const EYES = [[exL, -1], [exR, 1]], each = (fn) => EYES.map(fn).join('');
  for (const [ex, s] of EYES) fp('face', P`M${ex - ew} ${eyeY + 0.3}C${ex - ew * 0.5} ${eyeY - eh2 * 1.7} ${ex + ew * 0.5} ${eyeY - eh2 * 1.7} ${ex + ew} ${eyeY - 0.3}C${ex + ew * 0.5} ${eyeY + eh2} ${ex - ew * 0.5} ${eyeY + eh2} ${ex - ew} ${eyeY + 0.3}Z`, s > 0 ? '#1d1010' : '#140c0c');
  const ir = eh2 * 1.15;
  fp('face', each(([ex]) => P`M${ex - 0.4 - ir} ${eyeY - 0.3}a${ir} ${ir} 0 1 0 ${ir * 2} 0a${ir} ${ir} 0 1 0 ${-ir * 2} 0`), '#020101');
  ln('face', each(([ex]) => P`M${ex - ew * 1.1} ${eyeY + 0.2}C${ex - ew * 0.5} ${eyeY - eh2 * 1.9} ${ex + ew * 0.5} ${eyeY - eh2 * 1.9} ${ex + ew * 1.1} ${eyeY - 0.5}`), C.black, f ? 1.5 : 1.2);
  ln('face', P`M${exR - ew * 0.3} ${eyeY + eh2 + 0.6}C${exR + ew * 0.2} ${eyeY + eh2 + 0.9} ${exR + ew * 0.7} ${eyeY + eh2 * 0.5} ${exR + ew} ${eyeY}`, RIM2, 0.6, 0.4);
  if (f) ln('face', each(([ex, s]) => P`M${ex + s * ew * 0.85} ${eyeY - eh2 * 1.2}l${s * 2.2} -1.3`), C.black, 1);
  if (F.age > 0.45) ln('face', each(([ex]) => P`M${ex - ew * 0.8} ${eyeY + eh2 + 1.6}C${ex - ew * 0.2} ${eyeY + eh2 + 3} ${ex + ew * 0.4} ${eyeY + eh2 + 2.8} ${ex + ew * 0.9} ${eyeY + eh2 + 1}`), C.black, 0.8, 0.6);
  // brows
  for (const [ex, s] of [[exL, -1], [exR, 1]]) {
    const inner = ex - s * ew * 1.1, outer = ex + s * ew * 1.35, by = browY + F.browTilt * 0.8, oy = browY - F.browTilt * 0.4;
    const t = F.browT, ar = F.browArch;
    const d = P`M${inner} ${by + t * 0.3}C${inner + s * 3} ${by - t - ar} ${outer - s * 4} ${oy - t - ar * 1.2} ${outer} ${oy + 0.6}C${outer - s * 4} ${oy - ar * 0.8} ${inner + s * 3} ${by - ar * 0.4 + t * 0.2} ${inner} ${by + t * 0.3}Z`;
    fp('face', d, T.hairColor === 'silver' ? '#3a3332' : '#050303');
    if (s > 0) ln('face', P`M${inner + 2} ${by - t - ar * 0.6}C${inner + 5} ${by - t - ar - 0.4} ${outer - 3} ${oy - t - ar * 1.1} ${outer} ${oy}`, RIM2, 0.6, 0.35);
  }
  // nose
  const nx = cx + fx * 1.25, nwid = F.noseW;
  ln('face', P`M${nx + 2.2} ${eyeY + 2}C${nx + 2.8} ${eyeY + 8} ${nx + 3.6} ${noseY - 7} ${nx + 3.2} ${noseY - 3.5}`, RIM1, 1.2, 0.4);
  fp('face', P`M${nx - 1.5} ${eyeY + 3}C${nx - 2.5} ${eyeY + 9} ${nx - nwid} ${noseY - 6} ${nx - nwid - 0.5} ${noseY - 1}C${nx - 3} ${noseY - 3} ${nx - 1.5} ${eyeY + 10} ${nx - 1.5} ${eyeY + 3}Z`, '#000', 0.45);
  ln('face', P`M${nx - nwid} ${noseY - 2.2}C${nx - nwid - 1.4} ${noseY + 0.8} ${nx - 2.6} ${noseY + 1.4} ${nx} ${noseY + 0.3}C${nx + 2.6} ${noseY + 1.4} ${nx + nwid + 1.4} ${noseY + 0.8} ${nx + nwid} ${noseY - 2.2}`, C.black, 1.3, 0.9);
  ln('face', P`M${nx + nwid - 0.8} ${noseY - 3.5}C${nx + nwid + 1.2} ${noseY - 2} ${nx + nwid + 0.6} ${noseY} ${nx + nwid - 0.4} ${noseY + 0.4}`, RIM1, 0.8, 0.45);
  add('face', `<ellipse cx="${n(nx + 1.6)}" cy="${n(noseY - 2.4)}" rx="1.6" ry="1.1" fill="${hexA(RIM2, 0.3)}"/>`);
  add('face', `<ellipse cx="${n(nx)}" cy="${n(noseY + 2.6)}" rx="${n(nwid)}" ry="1.6" fill="#00000073"/>`);
  if (F.age > 0.4) for (const s of [-1, 1]) ln('face', P`M${nx + s * (nwid + 1.5)} ${noseY - 1.5}C${nx + s * (nwid + 4)} ${noseY + 3} ${mx + s * (mw + 2.5)} ${mouthY - 3} ${mx + s * (mw + 2)} ${mouthY + 2.5}`, s > 0 ? RIM2 : C.black, 0.9, s > 0 ? 0.3 : 0.55);
  // mouth
  const sm = F.smile * 0.9;
  // smirk (hand-tuned faces only): the right corner lifts further than the left, a knowing half-smile
  const smk = F.smirk || 0;
  if (A.lipstick) {
    // lipDark (hand-tuned faces only): an oxblood shade instead of the usual crimson
    const lipG = F.lipDark ? linB('lp3', 1, 0, 0, 1, st(0, C.b700) + st(0.55, '#4a0509') + st(1, C.b900)) : linB('lp2', 1, 0, 0, 1, st(0, C.b500) + st(1, C.b900));
    fp('face', P`M${mx - mw} ${mouthY}C${mx - mw * 0.5} ${mouthY - F.lip * 1.1} ${mx - 1.5} ${mouthY - F.lip * 1.4} ${mx} ${mouthY - F.lip * 0.8}C${mx + 1.5} ${mouthY - F.lip * 1.4} ${mx + mw * 0.5} ${mouthY - F.lip * 1.1 - smk * 0.4} ${mx + mw} ${mouthY - smk}C${mx + mw * 0.5} ${mouthY + F.lip * 1.6 - smk * 0.3} ${mx - mw * 0.5} ${mouthY + F.lip * 1.6} ${mx - mw} ${mouthY}Z`, lipG, F.lipDark ? 0.95 : 0.9);
  }
  ln('face', P`M${mx - mw} ${mouthY - sm * 0.6}C${mx - mw * 0.4} ${mouthY + 0.9} ${mx + mw * 0.4} ${mouthY + 0.9 - smk * 0.3} ${mx + mw} ${mouthY - sm * 0.6 - 0.2 - smk}`, C.black, 1.3);
  if (smk) ln('face', P`M${mx + mw - 0.6} ${mouthY - sm * 0.6 - smk - 1.2}c1 0.6 1.6 1.6 1.5 2.8`, C.black, 0.8, 0.55);
  ln('face', P`M${mx - mw * 0.3} ${mouthY + F.lip + 1.4}C${mx + mw * 0.1} ${mouthY + F.lip + 2.4} ${mx + mw * 0.5} ${mouthY + F.lip + 1.8} ${mx + mw * 0.75} ${mouthY + F.lip * 0.6 + 0.8}`, RIM1, 0.9, A.lipstick ? 0.55 : 0.3);
  add('face', `<ellipse cx="${n(mx)}" cy="${n(mouthY + F.lip + 4.2)}" rx="${n(mw * 0.45)}" ry="1.4" fill="#00000059"/>`);
  if (A.goldTooth) fp('face', P`M${mx + 2} ${mouthY - 0.2}h2.6v1.6h-2.6Z`, C.parch, 0.9);
  // chin & jaw light
  ln('face', P`M${cx + jawW * kR - 1} ${jawY + 2}C${cx + jawW * kR - 4} ${jawY + 9} ${cx + chinW + 4} ${chin - 1} ${cx + chinW * 0.3} ${chin - 0.5}`, RIM2, 1, 0.35);
  // facial hair
  const fh = T.facial;
  if (fh === 'stubble' || fh === 'goatee' || fh === 'mustache' || fh === 'beard') {
    use('face', 'hd', rad('stb', cx, chin + 4, Hh * 0.42, st(0, '#000', fh === 'stubble' ? 0.55 : 0.4) + st(0.62, '#000', fh === 'stubble' ? 0.45 : 0.3) + st(1, '#000', 0)));
  }
  if (fh === 'mustache' || fh === 'goatee' || fh === 'beard') {
    const mY = mouthY - 1.2;
    const d = P`M${mx - mw - 2} ${mY + 2.2}C${mx - mw} ${mY - 2.2} ${mx - 4} ${mY - 4.6} ${mx} ${mY - 3.4}C${mx + 4} ${mY - 4.6} ${mx + mw} ${mY - 2.2} ${mx + mw + 2} ${mY + 2.2}C${mx + mw - 1} ${mY + 0.4} ${mx + 3} ${mY + 0.2} ${mx} ${mY + 0.6}C${mx - 3} ${mY + 0.2} ${mx - mw + 1} ${mY + 0.4} ${mx - mw - 2} ${mY + 2.2}Z`;
    fp('face', d, hairFill);
    let mt = '', md = '';
    for (let i = -4; i <= 4; i++) { const sd = P`M${mx + i * mw * 0.23} ${mY - 3.4 + Math.abs(i) * 0.45}l${i * 0.35} 2.6`; if (i > 0) mt += sd; else md += sd; }
    if (!lite) ln('face', md, C.black, 0.5, 0.6);
    if (!lite) ln('face', mt, T.hairColor === 'silver' ? C.dust : RIM2, 0.5, 0.35);
    ln('face', P`M${mx + 2} ${mY - 3.2}C${mx + mw * 0.6} ${mY - 3} ${mx + mw + 1} ${mY - 1} ${mx + mw + 2} ${mY + 2}`, SH, 0.6, 0.4);
  }
  if (fh === 'goatee') {
    const d = P`M${mx - 6} ${mouthY + F.lip + 2}C${mx - 7.5} ${chin - 4} ${mx - 4.5} ${chin + 1.5} ${mx} ${chin + 1.5}C${mx + 4.5} ${chin + 1.5} ${mx + 7.5} ${chin - 4} ${mx + 6} ${mouthY + F.lip + 2}C${mx + 2} ${mouthY + F.lip + 3.6} ${mx - 2} ${mouthY + F.lip + 3.6} ${mx - 6} ${mouthY + F.lip + 2}Z`;
    shape('face', 'gt', d, hairFill);
    use('face', 'gt', linB('gtl', 1, 0, 0, 0, st(0, RIM2, 0.3) + st(1, RIM2, 0)));
    ln('face', P`M${mx + 6} ${chin - 5}C${mx + 6} ${chin - 1} ${mx + 4} ${chin + 1} ${mx + 1.5} ${chin + 1.4}`, SH, 0.6, 0.25);
  }
  if (fh === 'beard') {
    const bd = sym(cx, 0, noseY + 2.5, [
      [mw + 3, noseY + 2, hw * 0.72, cheekY - 7, hw * 0.98, templeY + 9],
      [cheekW + 1.6, cheekY - 2, jawW + 6, jawY - 3, jawW + 4, jawY + 3],
      [jawW + 1, jawY + 11, chinW + 7, chin + 7, 0, chin + 7.5]
    ], kR, kL) + P`M${mx - mw - 0.5} ${mouthY}C${mx - mw * 0.5} ${mouthY + F.lip * 2 + 2} ${mx + mw * 0.5} ${mouthY + F.lip * 2 + 2} ${mx + mw + 0.5} ${mouthY}C${mx + mw * 0.4} ${mouthY - 1} ${mx - mw * 0.4} ${mouthY - 1} ${mx - mw - 0.5} ${mouthY}Z`;
    shape('face', 'bd', bd, hairFill, true, ' fill-rule="evenodd"');
    if (!lite) grads.bt = `<pattern id="${I('bt')}" width="2.4" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(10)"><path d="M.5.3v1.7M1.7 1.6v1.2" stroke="${T.hairColor === 'silver' ? '#4a4341' : '#3a1517'}" stroke-width=".5" stroke-opacity="${T.hairColor === 'silver' ? '.4' : '.6'}"/></pattern>`;
    if (!lite) use('face', 'bd', U('bt'));
    use('face', 'bd', linB('bdd', 0, 0.3, 0, 1, st(0, '#000', 0.15) + st(1, '#000', 0.65)));
    use('face', 'bd', linB('bdl', 1, 0, 0.35, 0, st(0, RIM2, 0.35) + st(1, RIM2, 0)));
    ln('face', P`M${cx + hw * 0.97 * kR} ${templeY + 10}C${cx + cheekW * kR + 1.5} ${cheekY} ${cx + (jawW + 5) * kR} ${jawY} ${cx + (jawW + 2) * kR} ${jawY + 8}`, SH, 0.9, 0.4);
  }
  if (F.heavy || (F.age > 0.7 && F.jawK > 0.85)) {
    for (const s of [-1, 1]) ln('face', P`M${mx + s * (mw + 2)} ${mouthY + 2}C${mx + s * (mw + 3)} ${mouthY + 6} ${mx + s * (mw + 2)} ${chin - 5} ${mx + s * (mw + 4.5)} ${chin - 2}`, s > 0 ? RIM2 : C.black, 0.9, s > 0 ? 0.25 : 0.5);
    ln('neck', P`M${cx - jawW * 0.55} ${chin + 3.5}C${cx - 4} ${chin + 7} ${cx + 4} ${chin + 7} ${cx + jawW * 0.55} ${chin + 3.5}`, RIM2, 1, 0.22);
  }
  // age lines on the forehead (no hat)
  if (F.age > 0.6 && T.hat === 'none') for (let i = 0; i < 2; i++) ln('face', P`M${cx - hw * 0.45} ${browY - 8 - i * 4}C${cx - hw * 0.1} ${browY - 9.5 - i * 4} ${cx + hw * 0.15} ${browY - 9.5 - i * 4} ${cx + hw * 0.5} ${browY - 8 - i * 4}`, C.black, 0.8, 0.45);
  // scar across the brow and cheek
  if (A.scar) {
    const sx = T.light === 'r' ? exR : exL, s = sx === exR ? 1 : -1;
    ln('face', P`M${sx - s * 3} ${browY - 6}C${sx} ${eyeY - 2} ${sx + s * 2} ${eyeY + 6} ${sx + s * 5} ${cheekY + 2}`, C.black, 1.8, 0.9);
    ln('face', P`M${sx - s * 2.6} ${browY - 6}C${sx + s * 0.4} ${eyeY - 2} ${sx + s * 2.4} ${eyeY + 6} ${sx + s * 5.4} ${cheekY + 2}`, C.parch, 0.6, 0.5);
  }

  // ── hair ──
  const v = T.hat !== 'none' ? 1.6 : 0;
  function capD(vol, hlY, temple = 3.2) {
    return sym(cx, 0, top - vol, [
      [(hw + vol) * 0.56, top - vol, hw + vol, top + Hh * 0.12 - vol * 0.4, hw + vol * 0.85, templeY + 1],
      [hw + vol * 0.6, templeY + 7, hw + 0.3, sbY - 7, hw - 0.4, sbY],
      [hw - temple, sbY],
      [hw - temple - 0.3, templeY + 3, hw - 4.5, hlY + 5, hw * 0.62, hlY + 1.2],
      [hw * 0.32, hlY - 0.6, hw * 0.1, hlY, 0, hlY]
    ], kR, kL);
  }
  const hairGrad = linB('hg', 0.95, 0, 0.3, 0.7, st(0, T.hairColor === 'silver' ? '#5e5553' : T.hairColor === 'auburn' ? '#4a0c10' : '#1f0c0d') + st(0.65, hairFill));
  const hairShape = (d) => shape('hair', 'hr', d, hairGrad);
  const strands = (a, b, cnt, op = 0.5, litFrom = 0.45, w = 0.55) => {
    if (T.hat !== 'none' || lite) return;
    let dk = '', lt = '';
    for (let i = 0; i < cnt; i++) {
      const t = Math.min(1, Math.max(0, (i + RR.r(-0.35, 0.35)) / (cnt - 1))), q = a.map((v, j) => v + (b[j] - v) * t), sh = RR.r(0.75, 1);
      q[6] = q[4] + (q[6] - q[4]) * sh; q[7] = q[5] + (q[7] - q[5]) * sh;
      const d = P0`M${q[0]} ${q[1]}C${q[2]} ${q[3]} ${q[4]} ${q[5]} ${q[6]} ${q[7]}`;
      if (t >= litFrom) lt += d; else dk += d;
    }
    if (dk) ln('hair', dk, C.black, w, 0.5);
    if (lt) ln('hair', lt, SH, w, op);
  };
  const gloss = (x, y, rx, ry, rot, op) => T.hat !== 'none' ? 0 : add('hair', `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}" transform="rotate(${n(rot)} ${n(x)} ${n(y)})" fill="${bbr('gs', st(0, SH, 0.5) + st(1, SH, 0))}" opacity="${o2(op)}"/>`);
  const sheenLines = (paths, op = 0.5, w = 0.9) => { const so = T.hairColor === 'silver' ? 0.4 : 1; for (const [d, k] of paths) ln('hair', d, k > 0 ? SH : C.black, w, k > 0 ? op * k * so : 0.45); };
  const hair = effHair(T);
  switch (hair) {
    case 'slick': case 'crop': {
      const sl = hair === 'slick';
      hairShape(capD(sl ? 2.2 : 3.4, hl + (sl ? 0 : 1)));
      gloss(cx + hw * 0.42, top + 5, hw * 0.42, 4.5, 18, sl ? 0.9 : 0.45);
      const e = sl ? 0.8 : 1.6;
      strands([cx - hw * 0.8, hl + 2, cx - hw * 0.84, hl - 6, cx - hw * 0.72, top + 4, cx - hw * 0.45, top - e], [cx + hw * 0.8, hl + 2, cx + hw * 0.84, hl - 6, cx + hw * 0.72, top + 4, cx + hw * 0.45, top - e], 12, sl ? 0.5 : 0.22, 0.5);
      if (hair === 'crop') {
        let d = '';
        for (let i = 0; i < 7; i++) { const x = cx - hw * 0.55 + i * hw * 0.18; d += P`M${x - 2.4} ${hl - 0.4}L${x} ${hl + 2.6}L${x + 2.4} ${hl - 0.4}Z`; }
        fp('hair', d, hairFill);
      }
      break;
    }
    case 'buzz':
      hairShape(capD(1, hl + 1.5, 2.6));
      use('hair', 'hr', bbr('bz', st(0, C.dust, 0.12) + st(1, C.dust, 0)));
      break;
    case 'bald': {
      if (F.age > 0.45) for (const s of [-1, 1]) fp('hair', P`M${cx + s * (hw + 1.2)} ${templeY - 6}C${cx + s * (hw + 2)} ${templeY + 2} ${cx + s * (hw + 0.6)} ${sbY - 6} ${cx + s * (hw - 0.4)} ${sbY}L${cx + s * (hw - 3)} ${sbY}C${cx + s * (hw - 3)} ${templeY + 2} ${cx + s * (hw - 1.5)} ${templeY - 2} ${cx + s * (hw + 1.2)} ${templeY - 6}Z`, hairFill);
      ln('hair', P`M${cx - 2} ${top + 2.2}C${cx + hw * 0.5} ${top + 1.6} ${cx + hw - 3} ${top + 8} ${cx + hw - 1.6} ${templeY - 6}`, linB('bl2', 0, 0, 1, 1, st(0, RIM2, 0) + st(1, RIM1, 0.6)), 2.4);
      break;
    }
    case 'curls': {
      const vol = 6.5, cyE = templeY + 4, rx = hw + vol, ry = cyE - (top - vol);
      const pts = [[cx - hw + 0.5, sbY]];
      for (let i = 0; i <= 12; i++) { const a = Math.PI + 0.32 - (i / 12) * (Math.PI + 0.64); pts.push([cx + Math.cos(a) * rx * (a > Math.PI / 2 ? kL : kR), cyE - Math.sin(a) * ry]); }
      pts.push([cx + hw - 0.5, sbY]);
      let d = bumpy(pts, 3.4, cx, cyE);
      const ip = [[cx + hw - 3.5, sbY], [cx + hw - 3.5, templeY + 2], [cx + hw * 0.6, hl + 3], [cx + hw * 0.2, hl], [cx - hw * 0.2, hl + 0.5], [cx - hw * 0.6, hl + 3], [cx - hw + 3.5, templeY + 2], [cx - hw + 3.5, sbY]];
      d += bumpy(ip, -1.4, cx, hl + 20, false) + 'Z';
      hairShape(d);
      let c = '', cl = '';
      for (let i = 0; i < 26; i++) {
        const a = RR.r(0.15, Math.PI - 0.15), r = RR.r(0.5, 0.97), x = cx - Math.cos(a) * rx * r, y = cyE - Math.sin(a) * ry * r, q = RR.r(1.3, 2);
        if (y > hl + 2 && Math.abs(x - cx) < hw - 4) continue;
        const d = P`M${x - q} ${y + 0.4}a${q} ${q} 0 1 1 ${q * 1.5} ${q * 0.9}`;
        if (x > cx + hw * 0.25) cl += d; else c += d;
      }
      ln('hair', c, C.black, 0.9, 0.7);
      ln('hair', cl, SH, 0.6, 0.3);
      gloss(cx + hw * 0.45, top + 1, hw * 0.35, 5, 25, 0.35);
      break;
    }
    case 'pomp': {
      const d = P`M${cx - hw + 3.2} ${sbY}L${cx - hw - 0.4} ${sbY}C${cx - hw - 1.5} ${templeY} ${cx - hw - 2.5} ${top + 2} ${cx - hw * 0.5} ${top - 7}C${cx - hw * 0.2} ${top - 13} ${cx + hw * 0.3} ${top - 16} ${cx + hw * 0.62} ${top - 10}C${cx + hw * 0.85} ${top - 6} ${cx + hw + 3} ${top + 2} ${cx + hw + 2.2} ${templeY}C${cx + hw + 1.6} ${templeY + 7} ${cx + hw + 0.3} ${sbY - 7} ${cx + hw - 0.4} ${sbY}L${cx + hw - 3.2} ${sbY}C${cx + hw - 3.5} ${templeY + 3} ${cx + hw - 4.5} ${hl + 4} ${cx + hw * 0.6} ${hl}C${cx + hw * 0.3} ${hl - 3} ${cx - hw * 0.2} ${hl - 2} ${cx - hw * 0.6} ${hl + 1}C${cx - hw + 4} ${hl + 4} ${cx - hw + 3.3} ${templeY + 3} ${cx - hw + 3.2} ${sbY}Z`;
      hairShape(d);
      gloss(cx + hw * 0.3, top - 8, hw * 0.4, 4, 12, 0.8);
      strands([cx - hw * 0.75, hl + 3, cx - hw * 0.7, top, cx - hw * 0.4, top - 7, cx - hw * 0.1, top - 10], [cx + hw * 0.3, hl - 1, cx + hw * 0.5, top, cx + hw * 0.8, top, cx + hw + 1, templeY - 4], 10, 0.5, 0.4);
      break;
    }
    case 'part': {
      const px = cx - hw * 0.36, vo = 4.2;
      const d = P`M${cx - hw + 3.2} ${sbY}L${cx - hw - 0.4} ${sbY}C${cx - hw - vo * 0.6} ${templeY + 4} ${cx - hw - vo} ${top + 6} ${px - 3} ${top - vo + 0.8}C${cx - 2} ${top - vo - 2.4} ${cx + hw * 0.7} ${top - vo - 1.6} ${cx + hw + vo} ${top + Hh * 0.15}C${cx + hw + vo + 0.4} ${templeY} ${cx + hw + 1} ${sbY - 7} ${cx + hw - 0.4} ${sbY}L${cx + hw - 3.4} ${sbY}C${cx + hw - 3.4} ${templeY + 3} ${cx + hw - 2} ${hl + 9} ${cx + hw * 0.6} ${hl + 5}C${cx + hw * 0.2} ${hl + 2.5} ${px + 6} ${hl - 3} ${px} ${hl - 1}C${px - 5} ${hl + 1} ${cx - hw + 3} ${hl + 5} ${cx - hw + 3.2} ${templeY + 3}Z`;
      hairShape(d);
      ln('hair', P`M${px} ${hl - 1}C${px + 0.4} ${hl - 8} ${px + 1.2} ${top + 3} ${px + 3} ${top - 2}`, C.black, 1.1, 0.9);
      gloss(cx + hw * 0.35, top + 1, hw * 0.4, 4.4, 20, 0.6);
      strands([px + 2, top - 2, cx, top - 4, cx + hw * 0.7, top - 3, cx + hw + 2.5, templeY - 8], [px + 6, hl - 2, cx + 2, hl - 1, cx + hw * 0.6, hl + 1, cx + hw - 1, templeY + 2], 9, 0.45, 0);
      strands([px - 2, top - 1, px - 8, top + 1, cx - hw - 1, top + 8, cx - hw - 1.5, templeY], [px - 2, hl - 1, px - 6, hl, cx - hw + 2, hl + 3, cx - hw + 2, templeY + 3], 5, 0, 2);
      break;
    }
    case 'receding': {
      const vol = 2;
      hairShape(sym(cx, 0, top - vol + 1, [
        [(hw + vol) * 0.56, top - vol + 1, hw + vol, top + Hh * 0.12 - 0.5, hw + vol * 0.85, templeY + 1],
        [hw + vol * 0.6, templeY + 7, hw + 0.3, sbY - 7, hw - 0.4, sbY],
        [hw - 3.2, sbY],
        [hw - 3.5, templeY + 2, hw - 2, top + Hh * 0.17, hw * 0.68, top + Hh * 0.1],
        [hw * 0.42, top + Hh * 0.05, hw * 0.22, top + Hh * 0.1, 0, top + Hh * 0.09]
      ], kR, kL));
      const ls = [];
      for (let i = 0; i < 4; i++) ls.push([P`M${cx + hw * (0.75 + i * 0.05)} ${templeY - 2 - i * 3}C${cx + hw * 0.7} ${top + 4} ${cx + hw * 0.3} ${top - 1} ${cx - hw * 0.1} ${top - 0.5}`, 0.4 + i * 0.2]);
      sheenLines(ls, 0.7, 0.7);
      break;
    }
    case 'chignon': {
      // hair swept back off the face into a knot at the back of the head, which shows past the crown on the far side
      const s = F.turn < 0 ? -1 : 1, bx = cx + s * hw * (s > 0 ? kR : kL) * 0.62, byc = top + 3, rx = 9.5, ry = 8.5;
      shape('back', 'hb', P`M${bx - rx} ${byc}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`, hairFill);
      ln('back', P`M${bx - s * 6} ${byc - 5}C${bx} ${byc - 8} ${bx + s * 6} ${byc - 5} ${bx + s * 8} ${byc + 1}`, s > 0 ? SH : C.bone, 0.8, s > 0 ? 0.45 : 0.12);
      hairShape(sym(cx, 0, top - 4.2, [
        [(hw + 3) * 0.58, top - 4.2, hw + 3.4, top + Hh * 0.12 - 1.6, hw + 2.6, templeY + 1],
        [hw + 1.8, templeY + 5, hw + 0.6, sbY - 9, hw - 0.2, sbY - 5],
        [hw - 3.2, sbY - 6.5],
        [hw - 3.8, templeY + 1, hw - 4.6, hl + 2, hw * 0.66, hl - 1.6],
        [hw * 0.38, hl - 3.4, hw * 0.14, hl + 0.2, 0, hl + 0.9]
      ], kR, kL));
      const ls = [];
      for (let i = 0; i < 6; i++) {
        const x0 = cx + (-0.52 + i * 0.22) * hw, y0 = hl - 1 - Math.abs(i - 2.4) * 0.7;
        ls.push([P`M${x0} ${y0}C${x0 + s * 0.5} ${y0 - 7} ${cx + s * hw * (0.05 + i * 0.05)} ${top - 2.4} ${cx + s * hw * (0.62 + i * 0.03)} ${top + 4 + i * 1.6}`, i >= 4 ? 0.45 + (i - 4) * 0.35 : 0]);
      }
      sheenLines(ls, 0.7, 0.8);
      gloss(cx + hw * 0.42, top + 3, hw * 0.36, 4.2, 24, 0.5);
      break;
    }
    case 'fingerwaves': {
      // (hand-tuned faces only) sculpted finger waves, 1930s: close to the head, a deep side part, a sweep across
      // the brow, and chin-length sides that ripple out and in, three crests a side, turning under in a pin curl.
      shape('back', 'hb', sym(cx, 0, chin - 22, [[hw + 3, chin - 22], [hw + 4, chin + 1]]), hairFill);
      const y0w = templeY - 2, D = (chin - y0w) / 3.2, waves = [];
      for (let j = 0; j < 3; j++) {
        const yb = y0w + D * (j + 0.5), yp = y0w + D * (j + 1), xb = hw + 6.6 - j * 0.3, xp = hw + 3.7, xs = j ? hw + 3.7 : hw + 4.2, ys = y0w + D * j;
        waves.push([xs + 1, ys + D * 0.2, xb, yb - D * 0.28, xb, yb]);
        if (j < 2) waves.push([xb, yb + D * 0.28, xp + 1, yp - D * 0.2, xp, yp]);
      }
      const yl = y0w + D * 2.5;
      hairShape(sym(cx, 0, top - 3.4, [
        [hw * 0.72, top - 3.4, hw + 4, top + 6, hw + 4.2, y0w],
        ...waves,
        [hw + 6.4, yl + D * 0.45, hw + 5.6, chin + 4.4, hw + 2.2, chin + 4],
        [hw - 0.6, chin + 3.6, jawW + 1.2, chin + 1.6, jawW + 1, chin - 3],
        [cheekW - 0.4, cheekY + 3, hw - 1.4, eyeY + 2, hw - 2.4, templeY],
        [hw * 0.62, hl + 1.5, hw * 0.3, hl - 1.2, 0, hl - 1.8]
      ], kR, kL));
      const px = cx - hw * 0.42 * kL, X = (x) => cx + x * kR;
      // the sweep from the part across the brow, dipping toward the lit-side brow and back up to the temple
      shape('hair', 'hwr', P`M${px - 1} ${hl - 2.4}C${px + hw * 0.22} ${hl + 2} ${cx + hw * 0.02} ${browY - 2.4} ${X(hw * 0.36)} ${browY - 3.6}C${X(hw * 0.62)} ${browY - 4.6} ${X(hw * 0.8)} ${hl + 4.6} ${X(hw - 2.4)} ${templeY + 1}L${X(hw * 0.5)} ${top + 3}L${px + 2} ${top + 2}Z`, hairGrad);
      ln('hair', P`M${px - 1} ${hl - 2.4}C${px - 0.4} ${hl - 8} ${px + 0.6} ${top + 3} ${px + 2.4} ${top - 2.8}`, C.black, 1.1, 0.9);
      if (T.hat === 'none' && !lite) {
        // wave crests (lit) over dark troughs: arcs off the part over the crown, then one ridge per ripple down each
        // side, and the pin curl at the ends
        const ls = [];
        for (let i = 0; i < 3; i++) {
          const ya = top - 1.6 + i * 6.2, yz = templeY - 5 + i * 7.4;
          ls.push([P`M${px + 2 + i * 1.6} ${ya + 0.6}C${cx + hw * (0.08 + i * 0.05)} ${ya - 2.4 + i * 1.6} ${X(hw * 0.72)} ${yz - 7} ${X(hw + 3.6 - i * 0.6)} ${yz}`, 0.55 + i * 0.2]);
          ls.push([P`M${px + 3 + i * 1.6} ${ya + 3.6}C${cx + hw * (0.12 + i * 0.05)} ${ya + 1.6 + i * 1.6} ${X(hw * 0.7)} ${yz - 3.4} ${X(hw + 2.6 - i * 0.6)} ${yz + 3.8}`, 0]);
        }
        sheenLines(ls, 0.75, 0.9);
        ls.length = 0;
        for (const s2 of [-1, 1]) {
          const k = s2 > 0 ? kR : kL, Xs = (x) => cx + s2 * x * k;
          for (let j = 0; j < 3; j++) {
            const yb = y0w + D * (j + 0.5), xb = hw + 6.2 - j * 0.3;
            ls.push([P`M${Xs(hw - 1.6)} ${yb - D * 0.42}C${Xs(hw + 1)} ${yb - D * 0.36} ${Xs(xb - 2)} ${yb - D * 0.2} ${Xs(xb)} ${yb + D * 0.02}`, s2 > 0 ? 0.6 + j * 0.15 : 0]);
            ls.push([P`M${Xs(hw - 1.2)} ${yb + D * 0.08}C${Xs(hw + 1.4)} ${yb + D * 0.12} ${Xs(xb - 2.4)} ${yb + D * 0.26} ${Xs(xb - 1.2)} ${yb + D * 0.48}`, 0]);
          }
          ls.push([P`M${Xs(hw + 4.8)} ${chin + 1.6}C${Xs(hw + 4.6)} ${chin - 2.4} ${Xs(hw + 0.6)} ${chin - 2.8} ${Xs(hw + 0.2)} ${chin + 0.6}C${Xs(hw + 0.2)} ${chin + 2.2} ${Xs(hw + 2)} ${chin + 2.6} ${Xs(hw + 2.6)} ${chin + 1}`, s2 > 0 ? 0.9 : 0]);
        }
        sheenLines(ls, 0.85, 1.25);
        gloss(X(hw * 0.5), top + 5, hw * 0.3, 3.4, 28, 0.45);
      }
      break;
    }
    case 'waves': case 'bob': case 'pony': case 'bun': case 'updo': case 'short': {
      if (hair === 'waves') {
        shape('back', 'hb', sym(cx, 0, top - 5, [[hw * 0.7, top - 5, hw + 8, top + 8, hw + 9, templeY + 8], [hw + 10, eyeY + 16, hw + 6, chin - 4, hw + 12, chin + 12], [hw + 16, nb, hw + 14, nb + 18, hw + 20, nb + 32], [hw + 8, nb + 36, hw - 2, nb + 30, 0, nb + 28]], kR, kL), hairFill);
        const px = cx - hw * 0.25;
        for (const s of [-1, 1]) {
          const k = s > 0 ? kR : kL, X = (x) => cx + s * x * k;
          const d = P`M${px} ${top - 4.6}C${X(hw * 0.8)} ${top - 4.6} ${X(hw + 6)} ${top + 9} ${X(hw + 7)} ${templeY + 6}C${X(hw + 8.5)} ${eyeY + 14} ${X(hw + 4)} ${chin - 6} ${X(hw + 9)} ${chin + 10}C${X(hw + 13)} ${nb + 4} ${X(hw + 6)} ${nb + 20} ${X(hw + 10)} ${nb + 33}C${X(hw + 2)} ${nb + 26} ${X(hw - 1.5)} ${nb + 8} ${X(jawW + 2.5)} ${chin - 3}C${X(hw - 1.2)} ${cheekY} ${X(hw - 2.2)} ${eyeY} ${X(hw - 3)} ${templeY}C${X(hw - 5)} ${hl + 2} ${X(hw * 0.5)} ${hl - (s > 0 ? 0 : 2)} ${px} ${hl - 3}Z`;
          shape('hair', 'hw' + (s > 0 ? 'r' : 'l'), d, hairFill);
          const ls = [];
          for (let i = 0; i < 3; i++) ls.push([P`M${X(hw * 0.2 + i * 5)} ${top - 2 + i}C${X(hw + 2 + i)} ${top + 6} ${X(hw + 4 - i)} ${eyeY + 6} ${X(hw + 3 + i * 1.5)} ${chin + 4 + i * 6}`, s > 0 ? 0.5 + i * 0.2 : 0]);
          sheenLines(ls, 0.7, 0.8);
        }
      } else if (hair === 'bob') {
        shape('back', 'hb', sym(cx, 0, chin - 24, [[hw + 4, chin - 24], [hw + 5, chin + 1]]), hairFill);
        const bangs = T.seed % 2 === 0;
        hairShape(sym(cx, 0, top - 5, [
          [hw * 0.7, top - 5, hw + 6, top + 8, hw + 7, templeY + 6],
          [hw + 8, eyeY + 12, hw + 7.5, chin - 8, hw + 6, chin - 1],
          [hw + 4.5, chin + 3, hw + 1, chin + 3, jawW + 0.5, chin - 4],
          [cheekW - 0.6, cheekY + 4, hw - 1.4, eyeY + 2, hw - 2.4, bangs ? browY - 2 : hl + 6],
          bangs ? [hw * 0.75, browY - 6.5, hw * 0.35, browY - 2.4, 0, browY - 4.4] : [hw * 0.6, hl + 2, hw * 0.3, hl - 1, 0, hl - 2]
        ], kR, kL));
        const ls = [];
        for (const s of [-1, 1]) for (let i = 0; i < 3; i++) ls.push([P`M${cx + s * (hw * 0.3 + i * 6)} ${top - 3 + i}C${cx + s * (hw + 3 + i)} ${top + 8} ${cx + s * (hw + 5)} ${eyeY + 8} ${cx + s * (hw + 4 - i * 2)} ${chin - 1}`, s > 0 ? 0.5 + i * 0.2 : 0]);
        sheenLines(ls, 0.7, 0.8);
      } else {
        const vol = hair === 'short' ? 3.4 : hair === 'updo' ? 5 : 2.4;
        if (hair === 'bun') shape('back', 'hb', P`M${cx - 8.5} ${top - 4}a11 10 0 1 1 19 0a11 10 0 1 1 -19 0Z`, hairFill);
        if (hair === 'pony') shape('back', 'hb', P`M${cx + hw - 8} ${top + 8}C${cx + hw + 12} ${top + 10} ${cx + hw + 15} ${chin} ${cx + hw + 9} ${nb + 18}C${cx + hw + 4} ${nb + 4} ${cx + hw + 2} ${chin - 10} ${cx + hw - 6} ${templeY + 2}Z`, hairFill);
        if (hair === 'updo') hairShape(P`M${cx - hw + 3} ${sbY - 4}L${cx - hw - 0.6} ${sbY - 4}C${cx - hw - 2} ${templeY} ${cx - hw - 3} ${top + 2} ${cx - hw * 0.55} ${top - 7}C${cx - hw * 0.2} ${top - 11} ${cx + hw * 0.4} ${top - 12} ${cx + hw * 0.75} ${top - 6}C${cx + hw + 2.5} ${top - 1} ${cx + hw + 2.5} ${templeY - 4} ${cx + hw + 1} ${templeY + 2}C${cx + hw + 0.5} ${templeY + 6} ${cx + hw} ${sbY - 8} ${cx + hw - 0.4} ${sbY - 4}L${cx + hw - 3.2} ${sbY - 4}C${cx + hw - 3.5} ${templeY + 3} ${cx + hw - 4.5} ${hl + 4} ${cx + hw * 0.6} ${hl}C${cx + hw * 0.25} ${hl - 2} ${cx - hw * 0.2} ${hl - 1.5} ${cx - hw * 0.55} ${hl + 1}C${cx - hw + 4} ${hl + 3} ${cx - hw + 3.2} ${templeY + 3} ${cx - hw + 3} ${sbY - 4}Z`);
        else hairShape(capD(vol, hl + (hair === 'short' ? 2 : -1), 3));
        if (hair === 'updo') {
          const bx = cx - hw * 0.12, by = top - 10.5, rx = hw * 0.4, ry = hw * 0.26;
          shape('back', 'hb', P`M${bx - rx} ${by}a${rx} ${ry} 0 1 1 ${rx * 2} 0a${rx} ${ry} 0 1 1 ${-rx * 2} 0Z`, hairFill);
          ln('back', P`M${bx - rx * 0.5} ${by - ry * 0.55}C${bx} ${by - ry * 0.9} ${bx + rx * 0.6} ${by - ry * 0.6} ${bx + rx * 0.85} ${by - ry * 0.1}`, SH, 0.8, 0.45);
          if (T.hat === 'none') for (const s2 of [-1, 1]) ln('hair', P`M${cx + s2 * (hw - 3.2)} ${templeY - 3}c${s2 * 1.8} 5 ${-s2 * 1.2} 8 ${s2 * 0.6} 13s${s2 * 0.8} 6 ${-s2 * 0.4} 9`, s2 > 0 ? SH : C.black, 0.9, s2 > 0 ? 0.55 : 0.8);
          gloss(cx + hw * 0.3, top - 6, hw * 0.45, 4, 15, 0.7);
          strands([cx - hw * 0.7, hl + 3, cx - hw * 0.8, top, cx - hw * 0.3, top - 9, cx + hw * 0.4, top - 9], [cx + hw * 0.4, hl, cx + hw * 0.6, top + 2, cx + hw * 0.8, top - 2, cx + hw + 1, templeY - 6], 9, 0.5, 0.35);
        }
        if (hair === 'short') fp('hair', P`M${cx - hw * 0.5} ${top}C${cx + hw * 0.2} ${hl - 4} ${cx + hw * 0.55} ${hl + 6} ${cx + hw * 0.9} ${browY - 3}C${cx + hw * 0.45} ${hl + 2} ${cx - hw * 0.1} ${hl + 1} ${cx - hw * 0.6} ${hl + 2}Z`, hairFill);
        const ls = [];
        for (let i = 0; i < 4; i++) ls.push([P`M${cx - hw * 0.5 + i * 9} ${hl - 1}C${cx - hw * 0.4 + i * 9} ${hl - 8} ${cx - hw * 0.2 + i * 6} ${top - 1} ${cx + i * 3} ${top - vol}`, i >= 2 ? 0.5 + (i - 2) * 0.4 : 0]);
        sheenLines(ls, 0.7, 0.8);
      }
      break;
    }
    default: break;
  }
  // a silver streak swept back from one temple (hand-tuned faces only, on hair pulled back from the face)
  if (T.streak && T.hat === 'none' && (hair === 'bun' || hair === 'chignon' || hair === 'updo')) {
    const s = T.streak === 'r' ? 1 : -1, k = s > 0 ? kR : kL, X = (x) => cx + s * x * k;
    const strand = (t) => {
      const sx = hw * (0.8 - t * 0.24), sy = hl - 0.2 - t * 2.6, ex = hw * (0.44 - t * 0.3), ey = top - 3.6 + t * 0.5;
      return [sx, sy, sx - 1.2 + t, sy - 10, ex + 5, top + 2, ex, ey];
    };
    const a = strand(0), b = strand(1);
    const band = P`M${X(a[0])} ${a[1]}C${X(a[2])} ${a[3]} ${X(a[4])} ${a[5]} ${X(a[6])} ${a[7]}L${X(b[6])} ${b[7]}C${X(b[4])} ${b[5]} ${X(b[2])} ${b[3]} ${X(b[0])} ${b[1]}Z`;
    // the lock itself: brightest where it leaves the hairline, fading as it turns away over the crown
    fp('hair', band, lin('stk', X(a[0]), a[1], X(b[6]), b[7], st(0, '#9a908a', 0.8) + st(0.45, '#6e6562', 0.7) + st(1, '#3a3332', 0.35)));
    let lt = '', dk = '';
    for (const [t, light] of [[0.22, 0], [0.5, 1], [0.78, 0]]) {
      const q = strand(t);
      const d = P`M${X(q[0])} ${q[1] - 0.6}C${X(q[2])} ${q[3]} ${X(q[4])} ${q[5]} ${X(q[6])} ${q[7]}`;
      if (light) lt += d; else dk += d;
    }
    ln('hair', dk, '#2a2423', 0.55, 0.4);
    ln('hair', lt, C.bone, 0.5, 0.35);
  }
  // soft contact shadow of the hair on the face (clipped to the head)
  const hk = ['hr', 'hwr', 'hwl'].filter((k) => sil.includes(k));
  if (hk.length) {
    grads.fb ??= `<filter id="${I('fb')}"><feGaussianBlur stdDeviation="2"/></filter>`;
    L.hair.unshift(`<g clip-path="url(#${I('hcl')})" filter="url(#${I('fb')})" opacity=".75">${hk.map((k) => `<use href="#${I(k)}" fill="#000" x=".6" y="2.4"/>`).join('')}</g>`);
  }
  if (out.kind === 'hoodUp') {
    // hood rim around the face + deep shadow inside it
    use('shade', 'hd', linB('hsd', 0, 0, 0, 1, st(0, '#000', 0.95) + st(0.45, '#000', 0.6) + st(1, '#000', 0.15)));
    const hr = P`M${cx - hw - 2} ${chin + 2}C${cx - hw - 6} ${eyeY} ${cx - hw - 4} ${top - 4} ${cx} ${top - 6}C${cx + hw + 4} ${top - 4} ${cx + hw + 6} ${eyeY} ${cx + hw + 2} ${chin + 2}`;
    ln('hat', hr, '#171010', 7.5);
    ln('hat', P`M${cx + hw * 0.2} ${top - 9}C${cx + hw + 6} ${top - 8} ${cx + hw + 10} ${eyeY} ${cx + hw + 6} ${chin + 4}`, RIM2, 1, 0.4);
    ln('hat', hr, '#000', 1, 0.8);
    if (A.screenGlow) use('shade', 'hd', rad('scr', cx, chin + 16, Hh * 0.7, st(0, C.bone, 0.26) + st(0.5, C.bone, 0.06) + st(1, C.bone, 0)));
  }

  // ── hats ──
  const hat = T.hat;
  let by = 0;
  const bandFill = T.hatBand === 'red' ? C.b900 : '#040303';
  if (hat !== 'none') {
    by = top + Hh * (hat === 'flatcap' ? 0.24 : hat === 'beanie' ? 0.2 : hat === 'police' || hat === 'peaked' ? 0.23 : 0.215);
    const shadeLen = hat === 'fedora' ? 30 : hat === 'beanie' ? 12 : 22;
    const hs = lin('hs', 0, by - 1, 0, by + shadeLen, st(0, '#000', 0.92) + st(0.5, '#000', 0.55) + st(1, '#000', 0));
    use('shade', 'hd', hs);
    use('shade', 'er', hs);
    use('shade', 'el', hs);
  }
  if (hat === 'fedora' || hat === 'trilby') {
    const tr = hat === 'trilby';
    const cb = hw + (tr ? 2.4 : 3.4), ct = hw - (tr ? 4 : 2.2), ch = tr ? 25 : 31, bw = hw + (tr ? 12 : 21), fd = tr ? 5 : 8.5, ty = by - ch;
    shape('hat', 'hc', sym(cx, 0, ty + 4, [[ct * 0.3, ty + 4, ct * 0.45, ty + 0.5, ct * 0.72, ty], [ct + 2, ty - 0.5, cb - 1, ty + ch * 0.35, cb, by - 2], [cb + 0.2, by + 1]], kR, kL), lin('hcg', cx + cb, ty, cx - cb, by, st(0, '#1a1111') + st(1, '#0a0707')));
    fp('hat', sym(cx, 0, by - 9, [[cb - 0.5, by - 9.6], [cb + 0.2, by - 2]], kR, kL), bandFill);
    ln('hat', P`M${cx - (cb - 0.6) * kL} ${by - 9.6}L${cx} ${by - 9}L${cx + (cb - 0.6) * kR} ${by - 9.6}`, RIM1, 0.7, 0.45);
    if (A.pressCard) fp('hat', P`M${cx + cb * 0.45} ${by - 16}l7 1.4l-1.6 8l-7-1.4Z`, C.bone, 0.75);
    for (const s of [-1, 1]) {
      ln('hat', P`M${cx + s * ct * 0.42} ${ty + 2}C${cx + s * ct * 0.58} ${ty + 8} ${cx + s * ct * 0.62} ${ty + 14} ${cx + s * ct * 0.56} ${ty + ch * 0.62}`, C.black, 1.6, 0.75);
      if (s > 0) ln('hat', P`M${cx + ct * 0.5} ${ty + 1.6}C${cx + ct * 0.68} ${ty + 8} ${cx + ct * 0.72} ${ty + 14} ${cx + ct * 0.66} ${ty + ch * 0.6}`, RIM2, 0.8, 0.3);
    }
    shape('hat', 'hbr', sym(cx, 0, by - 3.6, [[bw * 0.45, by - 3.8, bw - 7, by - 3.4, bw, by - 5.5], [bw + 1.2, by - 3.6, bw - 1, by - 0.6, bw - 6, by + 0.6], [bw * 0.55, by + fd * 0.55, bw * 0.25, by + fd, 0, by + fd]], kR, kL), '#0b0707');
    ln('hat', P`M${cx + cb * kR} ${by - 3.7}C${cx + bw * 0.7 * kR} ${by - 3.8} ${cx + (bw - 4) * kR} ${by - 3.6} ${cx + bw * kR} ${by - 5.5}`, RIM1, 1, 0.75);
    ln('hat', P`M${cx - cb * kL} ${by - 3.7}C${cx - bw * 0.7 * kL} ${by - 3.8} ${cx - (bw - 4) * kL} ${by - 3.6} ${cx - bw * kL} ${by - 5.5}`, C.bone, 0.7, 0.15);
    ln('hat', P`M${cx - bw * 0.5} ${by + fd * 0.45}C${cx - bw * 0.2} ${by + fd + 0.2} ${cx + bw * 0.2} ${by + fd + 0.2} ${cx + bw * 0.5} ${by + fd * 0.45}`, RIM3, 0.8, 0.5);
  } else if (hat === 'flatcap') {
    const capTop = top - 4.5;
    shape('hat', 'hbl', sym(cx, 0, by + 2, [[hw * 0.5, by + 2, hw - 1, by + 0.5, hw - 2.5, by + 1.5], [hw - 6, by + 5, hw * 0.45, by + 8, 0, by + 8]], kR, kL), '#080505');
    shape('hat', 'hc', sym(cx, 0, capTop, [[hw * 0.55, capTop - 0.6, hw + 4.5, top + 1, hw + 5.5, by - 7], [hw + 6, by - 3, hw + 3.5, by - 0.5, hw + 0.5, by], [hw * 0.6, by + 3.2, hw * 0.3, by + 4.2, 0, by + 4.2]], kR, kL), lin('hcg', cx + hw, capTop, cx - hw, by, st(0, '#1d1414') + st(1, '#0b0808')));
    use('hat', 'hc', U('tw'));
    grads.tw = `<pattern id="${I('tw')}" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v3" stroke="${C.dust}" stroke-opacity=".12" stroke-width=".8"/></pattern>`;
    ln('hat', P`M${cx + 1} ${capTop + 0.6}C${cx + 2} ${top + 8} ${cx + 2.5} ${by - 4} ${cx + 1.5} ${by + 4}`, C.black, 1.1, 0.8);
    ln('hat', P`M${cx - hw * 0.7} ${by + 2.2}C${cx - hw * 0.3} ${by + 4.8} ${cx + hw * 0.3} ${by + 4.8} ${cx + hw * 0.7} ${by + 2.2}`, RIM3, 0.8, 0.6);
    add('hat', `<circle cx="${n(cx + 0.6)}" cy="${n(capTop + 1.2)}" r="1.4" fill="#1d1414"/>`);
  } else if (hat === 'beanie') {
    const bt = top - 8;
    shape('hat', 'hc', sym(cx, 0, bt, [[hw * 0.68, bt, hw + 3, top + 1, hw + 3.4, by - 6], [hw + 3.6, by - 2, hw + 3, by + 1.5, hw + 1.5, by + 2], [hw * 0.6, by + 3.2, hw * 0.3, by + 3.6, 0, by + 3.6]], kR, kL), '#120d0d');
    let d = '';
    for (let x = -hw * 0.8; x <= hw * 0.8; x += 4.2) d += P`M${cx + x * 0.5} ${bt + 2}C${cx + x * 0.85} ${top + 2} ${cx + x} ${by - 12} ${cx + x} ${by - 9}`;
    ln('hat', d, C.black, 0.9, 0.5);
    fp('hat', sym(cx, 0, by - 8, [[hw * 0.6, by - 8.4, hw + 2.8, by - 9, hw + 3.5, by - 7], [hw + 3.7, by - 2, hw + 3, by + 1.5, hw + 1.5, by + 2], [hw * 0.6, by + 3.2, hw * 0.3, by + 3.6, 0, by + 3.6]], kR, kL), '#160f0f');
    let r2 = '';
    for (let x = -hw - 2; x <= hw + 2; x += 2.6) r2 += P`M${cx + x} ${by - 7.6 - Math.cos(x / hw) * 0.6}L${cx + x} ${by + 3.2 - (Math.abs(x) / hw) * 1.6}`;
    ln('hat', r2, C.black, 1, 0.6);
    ln('hat', P`M${cx} ${by - 8}C${cx + hw * 0.6} ${by - 8.4} ${cx + hw + 2.8} ${by - 9} ${cx + hw + 3.5} ${by - 7}`, RIM2, 0.8, 0.5);
  } else if (hat === 'police' || hat === 'peaked') {
    const cw = hw + 2.2, tw = hw + (hat === 'peaked' ? 10 : 8.5);
    shape('hat', 'hc', sym(cx, 0, by - 31, [[tw * 0.6, by - 31, tw, by - 28, tw + 0.5, by - 23], [tw - 1, by - 16, cw + 1, by - 12, cw, by - 8], [cw + 0.3, by + 0.5]], kR, kL), lin('hcg', cx + tw, by - 30, cx - tw, by, st(0, '#1a1212') + st(1, '#0a0707')));
    fp('hat', sym(cx, 0, by - 9, [[cw, by - 9], [cw + 0.3, by + 0.5]], kR, kL), '#050303');
    ln('hat', P`M${cx - cw} ${by - 3}C${cx - cw * 0.4} ${by - 1.6} ${cx + cw * 0.4} ${by - 1.6} ${cx + cw} ${by - 3}`, C.dust, 0.8, 0.5);
    shape('hat', 'hv', sym(cx, 0, by - 0.5, [[cw * 0.5, by - 0.5, cw - 1, by - 1, cw - 1.5, by], [cw - 6, by + 5, cw * 0.4, by + 9, 0, by + 9]], kR, kL), '#060404');
    ln('hat', P`M${cx + cw * 0.15} ${by + 8.4}C${cx + cw * 0.5} ${by + 7.4} ${cx + cw - 5} ${by + 4.6} ${cx + cw - 1.5} ${by + 0.4}`, RIM1, 0.9, 0.55);
    if (hat === 'peaked') ln('hat', P`M${cx - cw + 4} ${by + 2}C${cx - cw * 0.4} ${by + 6.5} ${cx + cw * 0.4} ${by + 6.5} ${cx + cw - 4} ${by + 2}`, C.parch, 1, 0.55, ' stroke-dasharray="1.6 1"');
    const bs = hat === 'peaked' ? 1.25 : 1;
    fp('hat', P`M${cx - 3.5 * bs} ${by - 22 * bs + (bs - 1) * 20}l${3.5 * bs} ${-1.6 * bs}l${3.5 * bs} ${1.6 * bs}l0 ${5 * bs}c0 ${2.6 * bs} ${-2 * bs} ${4 * bs} ${-3.5 * bs} ${4.8 * bs}c${-1.5 * bs} ${-0.8 * bs} ${-3.5 * bs} ${-2.2 * bs} ${-3.5 * bs} ${-4.8 * bs}Z`, lin('bdg', cx + 4, by - 24, cx - 4, by - 12, st(0, C.bone) + st(1, C.dust)), 0.85);
    ln('hat', P`M${cx} ${by - 31}C${cx + tw * 0.6} ${by - 31} ${cx + tw} ${by - 28} ${cx + tw + 0.5} ${by - 23}`, RIM1, 0.9, 0.5);
  }

  // ── accessories ──
  const eyeR = ew * 1.55;
  if (A.roundGlasses || A.glasses) {
    const rnd = A.roundGlasses;
    let d = '';
    for (const ex of [exL, exR]) d += rnd ? P`M${ex - eyeR} ${eyeY + 0.5}a${eyeR} ${eyeR} 0 1 0 ${eyeR * 2} 0a${eyeR} ${eyeR} 0 1 0 ${-eyeR * 2} 0Z` : P`M${ex - eyeR - 0.5} ${eyeY - 3.6}h${eyeR * 2 + 1}v7h${-eyeR * 2 - 1}Z`;
    fp('acc', d, C.bone, 0.06);
    ln('acc', d, C.dust, 0.9, 0.85);
    ln('acc', P`M${exL + eyeR} ${eyeY - 0.5}C${exL + eyeR + 2} ${eyeY - 2.2} ${exR - eyeR - 2} ${eyeY - 2.2} ${exR - eyeR} ${eyeY - 0.5}`, C.dust, 0.9, 0.85);
    ln('acc', P`M${exR + eyeR} ${eyeY - 1}L${cx + hw * kR + 1} ${eyeY - 2.5}`, C.dust, 0.9, 0.6);
    ln('acc', P`M${exR + eyeR * 0.2} ${eyeY - eyeR + 1}a${eyeR - 1} ${eyeR - 1} 0 0 1 ${eyeR * 0.6} ${eyeR * 0.5}`, HOT, 0.8, 0.6);
    ln('acc', P`M${exL + eyeR * 0.2} ${eyeY - eyeR + 1}a${eyeR - 1} ${eyeR - 1} 0 0 1 ${eyeR * 0.6} ${eyeR * 0.5}`, RIM1, 0.7, 0.35);
  }
  if (A.sunglasses) {
    let d = '';
    const lw = hw * 0.26;
    for (const ex of [exL, exR]) d += P`M${ex - lw} ${eyeY - 3.6}C${ex - lw - 0.4} ${eyeY + 3} ${ex - 3} ${eyeY + 5.4} ${ex + 0.5} ${eyeY + 5}C${ex + lw - 1} ${eyeY + 4.6} ${ex + lw + 0.8} ${eyeY + 1.5} ${ex + lw + 0.6} ${eyeY - 3.6}Z`;
    fp('acc', d, linB('sg', 1, 0, 0, 1, st(0, C.b700) + st(0.35, '#1a0a0b') + st(1, '#020101')));
    ln('acc', d, '#2e2525', 0.7, 0.9);
    ln('acc', P`M${exL - lw - 0.6} ${eyeY - 3.8}L${exR + lw + 1} ${eyeY - 3.8}M${exR + lw + 0.8} ${eyeY - 3.4}L${cx + hw * kR + 1} ${eyeY - 3}`, '#020101', 1.6);
    ln('acc', P`M${exR - 1.5} ${eyeY - 2.4}l4.2 5.2M${exR + 2.8} ${eyeY - 2.8}l2 2.6`, HOT, 0.9, 0.85);
    ln('acc', P`M${exL - 1.5} ${eyeY - 2.4}l4.2 5.2`, RIM1, 0.8, 0.4);
  }
  if (A.goggles) {
    const gy = hl - 1;
    ln('acc', P`M${cx - hw - 1} ${gy + 2}C${cx - hw * 0.5} ${gy - 2} ${cx + hw * 0.5} ${gy - 2} ${cx + hw + 1} ${gy + 2}`, '#050303', 3);
    for (const ex of [exL, exR]) {
      add('acc', `<ellipse cx="${n(ex)}" cy="${n(gy - 1)}" rx="6.4" ry="5" fill="#0a0707" stroke="${C.dust}" stroke-width="1.2" stroke-opacity=".6"/>`);
      ln('acc', P`M${ex + 1} ${gy - 4}a4 3.6 0 0 1 3.8 3`, HOT, 0.8, 0.55);
    }
  }
  if (A.headlamp) {
    const gy = hl + 2;
    ln('acc', P`M${cx - hw - 1} ${gy + 3}C${cx - hw * 0.5} ${gy - 1.5} ${cx + hw * 0.5} ${gy - 1.5} ${cx + hw + 1} ${gy + 3}`, '#050303', 3.2);
    add('acc', `<circle cx="${n(cx + fx)}" cy="${n(gy - 1)}" r="5.6" fill="#0d0909" stroke="${C.dust}" stroke-width="1.1"/><circle cx="${n(cx + fx)}" cy="${n(gy - 1)}" r="3.6" fill="${HOT}"/><circle cx="${n(cx + fx)}" cy="${n(gy - 1)}" r="16" fill="${bbr('lmp', st(0, HOT, 0.45) + st(1, C.bone, 0))}"/>`);
  }
  if (A.maskDown) {
    const d = P`M${cx - jawW * kL + 1} ${jawY + 4}C${cx - jawW * 0.6} ${chin + 8} ${cx + jawW * 0.6} ${chin + 8} ${cx + jawW * kR - 1} ${jawY + 4}L${cx + jawW * kR - 3} ${jawY + 16}C${cx + jawW * 0.5} ${chin + 18} ${cx - jawW * 0.5} ${chin + 18} ${cx - jawW * kL + 3} ${jawY + 16}Z`;
    fp('acc', d, linB('msk', 1, 0, 0, 1, st(0, '#5c5552') + st(1, '#211b1a')));
    ln('acc', P`M${cx - jawW * 0.7} ${jawY + 9}C${cx - 6} ${chin + 10} ${cx + 6} ${chin + 10} ${cx + jawW * 0.7} ${jawY + 9}M${cx - jawW * 0.7} ${jawY + 13}C${cx - 6} ${chin + 14} ${cx + 6} ${chin + 14} ${cx + jawW * 0.7} ${jawY + 13}`, C.black, 0.8, 0.5);
    for (const s of [-1, 1]) ln('acc', P`M${cx + s * (jawW - 1)} ${jawY + 6}L${cx + s * hw * 0.96} ${noseY + 1}`, C.dust, 0.8, 0.6);
  }
  // earrings
  const lobe = (s) => [cx + s * hw * 0.96 * (s > 0 ? kR : kL) + s * 2.4, earBot + 0.5];
  if (A.hoops) for (const s of [-1, 1]) { const [x, y] = lobe(s); ln('acc', P`M${x} ${y}a4.4 4.8 0 1 0 0.1 0`, s > 0 ? C.parch : C.dust, 1.1, s > 0 ? 0.8 : 0.45); }
  else if (A.drops) {
    // drop earrings: a small stud, a fine chain and a garnet teardrop that catches the rim light on the lit side
    const gem = linB('gm', 0.8, 0, 0.2, 1, st(0, C.b500) + st(0.5, C.b700) + st(1, '#1a0204'));
    for (const s of [-1, 1]) {
      const [x0, y0] = lobe(s), x = x0 - s * 0.8, y = y0 + 0.6, lit = s > 0;
      add('acc', `<circle cx="${n(x)}" cy="${n(y)}" r="1.1" fill="${hexA(lit ? C.parch : C.dust, lit ? 0.85 : 0.4)}"/>`);
      ln('acc', P`M${x} ${y + 1}L${x} ${y + 5.6}`, lit ? C.parch : C.dust, 0.5, lit ? 0.7 : 0.3);
      fp('acc', P`M${x} ${y + 5.2}C${x + 2.3} ${y + 8} ${x + 2.4} ${y + 11.2} ${x} ${y + 11.4}C${x - 2.4} ${y + 11.2} ${x - 2.3} ${y + 8} ${x} ${y + 5.2}Z`, gem, lit ? 1 : 0.7);
      if (lit) add('acc', `<circle cx="${n(x + 0.8)}" cy="${n(y + 8.6)}" r=".55" fill="${hexA(C.hot, 0.9)}"/>`);
    }
  } else if (A.pearlStud) {
    // (hand-tuned faces only) small pearl studs: a pale bead with a hot catchlight on the lit side
    for (const s of [-1, 1]) {
      const [x0, y0] = lobe(s), x = x0 - s * 0.9, y = y0 + 1, lit = s > 0;
      add('acc', `<circle cx="${n(x)}" cy="${n(y)}" r="1.8" fill="${lit ? bbr('prl', st(0, '#f4ece0') + st(0.55, C.parch) + st(1, '#6a5f58')) : hexA(C.dust, 0.45)}"/>`);
      if (lit) add('acc', `<circle cx="${n(x + 0.5)}" cy="${n(y - 0.6)}" r=".55" fill="${hexA('#ffffff', 0.9)}"/>`);
    }
  } else if (A.earring) for (const s of [-1, 1]) { const [x, y] = lobe(s); add('acc', `<circle cx="${n(x - s)}" cy="${n(y + 0.8)}" r="${f ? 1.3 : 1}" fill="${hexA(s > 0 ? C.parch : C.dust, s > 0 ? 0.75 : 0.35)}"/>`); }
  if (A.pearls) {
    for (let i = -7; i <= 7; i++) {
      const t = i / 7, x = cx + t * (nw + 3.5), y = nb - 6 + (1 - t * t) * 8;
      add('acc', `<circle cx="${n(x)}" cy="${n(y)}" r="1.7" fill="${hexA(C.parch, o2(0.45 + Math.max(0, t) * 0.4))}"/>`);
    }
  }
  if (A.chain) {
    let d = '';
    for (let i = -11; i <= 11; i++) { const t = i / 11, x = cx + t * (nw + 3), y = nb - 5 + (1 - t * t) * 15; d += P`M${x - 0.9} ${y}a0.9 0.6 ${n(t * 50 + (i % 2) * 60)} 1 0 1.8 0a0.9 0.6 ${n(t * 50 + (i % 2) * 60)} 1 0 -1.8 0`; }
    ln('acc', d, C.parch, 0.6, 0.8);
  }
  if (A.earpiece) ln('acc', P`M${cx + hw * kR + 3} ${noseY - 2}c3 2 -1 3 2 5s-1 3 2 5s-1 3 2 5s-2 4 -1 ${nb - noseY - 10}`, C.dust, 0.8, 0.8);
  if (A.pencil) ln('acc', P`M${cx + hw * kR - 4} ${earTop + 1}l14 -5`, C.parch, 1.8, 0.75);
  if (A.flagPin) fp('acc', P`M${cx + nw + 13} ${nb + 26}h4.6v3h-4.6ZM${cx + nw + 13} ${nb + 27}h4.6`, C.crimson, 1, ` stroke="${C.bone}" stroke-width=".5" stroke-opacity=".7"`);
  if (A.rose) {
    const rx = cx + nw + 17, ry = nb + 28;
    add('acc', `<circle cx="${n(rx)}" cy="${n(ry)}" r="3.6" fill="${C.b500}"/>`);
    ln('acc', P`M${rx - 2} ${ry - 0.5}a2 2 0 1 1 2.4 2M${rx - 0.6} ${ry - 2.4}a1.4 1.4 0 1 1 1.4 1.8M${rx - 3.2} ${ry + 1}a3.2 3 0 0 0 5 1.6`, C.b900, 0.8);
    ln('acc', P`M${rx + 0.6} ${ry - 3.4}a3.4 3.4 0 0 1 2.6 4`, C.ember, 0.7, 0.8);
    fp('acc', P`M${rx - 1} ${ry + 3}c-3 1-4 4-6 4c2-3 3-4 6-4Z`, '#160c0c');
  }
  // cold stare: heavy, lowered lids and a red catchlight instead of a warm one
  if (A.coldEye) {
    ln('glint', [exL, exR].map((ex) => P`M${ex - ew * 1.15} ${eyeY - eh2 * 0.2}C${ex - ew * 0.4} ${eyeY - eh2 * 1.5} ${ex + ew * 0.5} ${eyeY - eh2 * 1.4} ${ex + ew * 1.15} ${eyeY - eh2 * 0.6}`).join(''), C.black, 1.7);
    add('glint', `<circle cx="${n(exR + 0.5)}" cy="${n(eyeY - 0.4)}" r=".7" fill="${hexA(C.ember, 0.9)}"/><circle cx="${n(exL + 0.5)}" cy="${n(eyeY - 0.4)}" r=".5" fill="${hexA(C.ember, 0.4)}"/>`);
  }
  // eye glints: last, so they shine through hat-brim shadow
  if (!A.sunglasses && !A.coldEye) {
    const gc = A.screenGlow ? C.bone : HOT;
    add('glint', `<circle cx="${n(exR + 0.5)}" cy="${n(eyeY - 1)}" r=".7" fill="${hexA(gc, .85)}"/><circle cx="${n(exL + 0.5)}" cy="${n(eyeY - 1)}" r=".55" fill="${hexA(gc, .4)}"/>`);
  }
  // mouth props
  const mc = [mx + mw * 0.55, mouthY + 0.6];
  if (A.holder) {
    // a long lacquered cigarette holder with a thin gold ferrule, the cigarette at its far end
    const ang = 0.3, cs = Math.cos(ang), sn = Math.sin(ang), len = 26, cig = 8.5;
    const [x0, y0] = [mc[0] - 0.4, mc[1] - 0.2], hx = x0 + cs * len, hy = y0 + sn * len, ex = hx + cs * cig, ey = hy + sn * cig;
    ln('acc', P`M${x0} ${y0}L${hx} ${hy}`, lin('hld', x0, 0, hx, 0, st(0, '#050303') + st(1, '#1c1212')), 1.7, 1, ' stroke-linecap="butt"');
    ln('acc', P`M${x0 + 3} ${y0 - 0.7}L${hx - 1} ${hy - 0.75}`, RIM1, 0.45, 0.55);
    ln('acc', P`M${hx - cs * 2.2} ${hy - sn * 2.2}L${hx} ${hy}`, lin('fer', 0, hy - 1.2, 0, hy + 1.2, st(0, C.hot) + st(0.5, C.parch) + st(1, '#5c4a32')), 2.3, 1, ' stroke-linecap="butt"');
    ln('acc', P`M${hx} ${hy}L${ex} ${ey}`, lin('cg', hx, 0, ex, 0, st(0, C.parch) + st(1, C.bone)), 1.9, 1, ' stroke-linecap="butt"');
    add('acc', `<circle cx="${n(ex)}" cy="${n(ey)}" r="6.5" fill="${bbr('em', st(0, C.ember, 0.75) + st(0.35, C.crimson, 0.3) + st(1, C.crimson, 0))}"/><circle cx="${n(ex)}" cy="${n(ey)}" r=".85" fill="${hexA(HOT, .9)}"/>`);
    const sg = linB('smk', 0, 1, 0, 0, st(0, C.bone, 0.45) + st(1, C.bone, 0));
    ln('smoke', P`M${ex} ${ey - 1}C${ex + 5} ${ey - 9} ${ex - 4} ${ey - 15} ${ex + 2} ${ey - 25}S${ex + 11} ${ey - 38} ${ex + 3} ${ey - 50}S${ex + 12} ${ey - 62} ${ex + 7} ${ey - 76}`, sg, 2, 0.5);
    ln('smoke', P`M${ex + 1} ${ey - 4}C${ex - 4} ${ey - 12} ${ex + 8} ${ey - 19} ${ex + 6} ${ey - 30}S${ex - 4} ${ey - 44} ${ex + 2} ${ey - 58}`, sg, 0.9, 0.45);
  } else if (A.cigarette || A.cigar || A.toothpick) {
    const cig = !!A.cigarette, len = A.cigar ? 18 : cig ? 17 : 12, ang = A.cigar ? 0.3 : 0.42, w = A.cigar ? 5 : cig ? 2 : 0.9;
    const ex = mc[0] + Math.cos(ang) * len, ey = mc[1] + Math.sin(ang) * len;
    if (A.toothpick) ln('acc', P`M${mc[0]} ${mc[1]}L${ex} ${ey}`, C.parch, 0.9, 0.7);
    else {
      ln('acc', P`M${mc[0]} ${mc[1]}L${ex} ${ey}`, A.cigar ? '#2a1d1a' : lin('cg', mc[0], 0, ex, 0, st(0, C.parch) + st(1, C.bone)), w, 1, ' stroke-linecap="butt"');
      if (A.cigar) {
        ln('acc', P`M${mc[0] + Math.cos(ang) * 5} ${mc[1] + Math.sin(ang) * 5}l${Math.cos(ang) * 2.4} ${Math.sin(ang) * 2.4}`, C.crimson, w + 0.3, 1, ' stroke-linecap="butt"');
        ln('acc', P`M${ex - Math.cos(ang) * 2.6} ${ey - Math.sin(ang) * 2.6}L${ex} ${ey}`, C.dust, w, 1, ' stroke-linecap="butt"');
        ln('acc', P`M${mc[0] + 1} ${mc[1] - w * 0.35}L${ex - 3} ${ey - w * 0.4}`, RIM1, 0.7, 0.5);
      }
      add('acc', `<circle cx="${n(ex)}" cy="${n(ey)}" r="${n(A.cigar ? 9 : 7)}" fill="${bbr('em', st(0, C.ember, 0.75) + st(0.35, C.crimson, 0.3) + st(1, C.crimson, 0))}"/><circle cx="${n(ex)}" cy="${n(ey)}" r="${n(w * 0.42)}" fill="${hexA(HOT, .9)}"/>`);
      const sd = P`M${ex} ${ey - 1}C${ex + 6} ${ey - 10} ${ex - 5} ${ey - 16} ${ex + 2} ${ey - 26}S${ex + 12} ${ey - 40} ${ex + 4} ${ey - 52}S${ex + 14} ${ey - 64} ${ex + 10} ${ey - 78}`;
      const sg = linB('smk', 0, 1, 0, 0, st(0, C.bone, 0.45) + st(1, C.bone, 0));
      ln('smoke', sd, sg, 2.2, 0.5);
      ln('smoke', P`M${ex + 1} ${ey - 4}C${ex - 4} ${ey - 12} ${ex + 9} ${ey - 20} ${ex + 7} ${ey - 32}S${ex - 4} ${ey - 46} ${ex + 3} ${ey - 60}`, sg, 1, 0.45);
    }
  }

  // ── rim light: silhouette minus a shifted copy of itself ──
  defs.push(`<g id="${I('S')}">${sil.map((k) => `<use href="#${I(k)}"/>`).join('')}</g>`);
  const rim = (k, dx, dy, fill, op, blur) => {
    if (blur) grads.fb ??= `<filter id="${I('fb')}"><feGaussianBlur stdDeviation="2"/></filter>`;
    defs.push(`<mask id="${I(k)}"><use href="#${I('S')}" fill="#fff"/><use href="#${I('S')}" fill="#000" transform="translate(${n(dx)} ${n(dy)})"${blur ? ` filter="url(#${I('fb')})"` : ''}/></mask>`);
    add('rim', `<rect width="200" height="200" fill="${fill}" mask="url(#${I(k)})"${op < 1 ? ` opacity="${o2(op)}"` : ''}/>`);
  };
  const hot = mood === 'hot' ? 1 : 0.92;
  rim('m2', -5, 2, rad('r2', 200, 30, 200, st(0, RIM1) + st(0.35, RIM2) + st(0.75, RIM3) + st(1, RIM3, 0.3)), 0.7, 2.6);
  rim('m1', -1.1, 0.6, rad('r1', 200, 30, 190, st(0, HOT) + st(0.28, RIM1) + st(0.62, RIM2) + st(1, RIM3, 0.5)), hot);
  rim('ms', 3.4, 0.6, RIM2, 0.25, 1);
  rim('mk', 0.9, 0.3, C.bone, 0.12);
  // a streetlight behind and above: a thin, faint bone line along the top of the hair, hat and shoulders
  rim('mb', 0.3, 1.3, lin('rb', 0, 20, 0, 190, st(0, C.bone) + st(1, C.bone, 0.25)), 0.55);

  // ── overlays ──
  const over = [];
  over.push(`<rect width="200" height="200" fill="${rad('vg', 100, 62, 150, st(0.42, '#000', 0) + st(1, '#000', 0.95))}"/>`);
  if (mood === 'hurt') {
    over.push(P`<path d="M${cx - hw * 0.8} ${hl + 6}L${cx + hw * 0.6} ${hl - 2}l1.4 7L${cx - hw * 0.8 + 1.2} ${hl + 13}Z" fill="${hexA(C.parch, .55)}"/>`);
    over.push(`<circle cx="${n(cx - hw * 0.1)}" cy="${n(hl + 5)}" r="2.6" fill="${C.b500}" fill-opacity=".8"/>`);
  }
  if (mood === 'jailed') {
    let d = '';
    for (const x of [18, 58, 142, 182]) d += P`M${x - 3.5} 0h7v200h-7Z`;
    over.push(`<rect width="200" height="200" fill="#000" fill-opacity=".35"/><path d="${d}" fill="${linB('bar', 0, 0, 1, 0, st(0, '#1c1414') + st(1, '#0b0808'))}"/>`);
    let h = '';
    for (const x of [18, 58, 142, 182]) h += P`M${x + 3.5} 0v200`;
    over.push(`<path d="${h}" stroke="${C.crimson}" stroke-opacity=".55" stroke-width="1"/><path d="M0 26h200v6H0Z" fill="#120d0d"/>`);
  }

  const mir = T.light === 'l' ? ' transform="matrix(-1 0 0 1 200 0)"' : '';
  const tf = close ? `matrix(1.42 0 0 1.42 -42 ${n(95 - 1.42 * (top + Hh * 0.5))})` : `matrix(${SC} 0 0 ${SC} ${n(100 - 100 * SC)} ${n(211 - 206 * SC)})`;
  const fig = ['back', 'body', 'neck', 'collar', 'ears', 'head', 'face', 'hair', 'shade', 'hat', 'rim', 'acc', 'glint', 'smoke'].map((k) => L[k].join('')).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="${size}" height="${size}" fill="none" stroke-linecap="round" stroke-linejoin="round"><defs>${Object.values(grads).join('')}${defs.join('')}</defs><g${mir}>${L.bg.join('')}<g transform="${tf}">${fig}</g></g>${over.join('')}</svg>`;
  return svg.replace(/ d="([^"]+)"/g, (m, d) => ` d="${minPath(d)}"`);
}

// ───────────────────────────── story characters ─────────────────────────────
// Hand-tuned looks: a base seed for the small stuff, then explicit overrides.
const NPC_LOOKS = {
  consigliere: { seed: 6101, g: 'm', face: { age: 0.9, jawK: 0.8, chin: 128, turn: 0.22, smile: 0.1 }, hair: 'receding', hairColor: 'silver', facial: 'mustache', hat: 'none', out: { kind: 'suit', tie: 'dark', vest: true }, acc: { roundGlasses: true, pocketSquare: true }, light: 'r' },
  detective: { seed: 1302, g: 'f', face: { age: 0.5, turn: 0.28, smile: -0.4, browTilt: 1.2 }, hair: 'short', hairColor: 'dark', hat: 'none', out: { kind: 'trench', tie: null }, acc: { cigarette: true, lipstick: true, earring: true }, light: 'l', bg: { blinds: true, rain: true } },
  officer: { seed: 4403, g: 'm', face: { age: 0.3, jawK: 0.9, hw: 31.5, smile: 0.4 }, hair: 'crop', hat: 'police', facial: 'stubble', out: { kind: 'uniform' }, acc: {}, light: 'r' },
  captain: { seed: 5504, g: 'm', face: { heavy: true, age: 0.75, jawK: 0.94, hw: 32, nw: 18, smile: -0.2 }, hair: 'crop', hairColor: 'silver', hat: 'peaked', facial: 'mustache', out: { kind: 'uniform', stars: true }, acc: {}, light: 'l' },
  fed: { seed: 7705, g: 'm', face: { age: 0.35, jawK: 0.86, turn: 0.05, smile: -0.5 }, hair: 'buzz', hat: 'none', facial: 'none', out: { kind: 'suit', tie: 'dark' }, acc: { sunglasses: true, earpiece: true }, light: 'r', bg: { blinds: true } },
  fence: { seed: 8806, g: 'm', face: { age: 0.45, turn: 0.3, smile: 1 }, hair: 'crop', hat: 'flatcap', facial: 'stubble', out: { kind: 'suit', tie: null, open: true }, acc: { chain: true, goldTooth: true, toothpick: true }, light: 'r' },
  reporter: { seed: 9907, g: 'f', face: { age: 0.2, turn: -0.08, smile: 0.3 }, hair: 'bob', hat: 'trilby', hatBand: 'dark', out: { kind: 'trench', tie: null }, acc: { pressCard: true, lipstick: true, earring: true }, light: 'l', bg: { rain: true } },
  rival: { seed: 3108, g: 'm', face: { heavy: true, age: 0.95, jawK: 0.97, hw: 33.5, nw: 20, chin: 131, sw: 80, turn: 0.18, smile: -0.3 }, hair: 'slick', hairColor: 'silver', facial: 'none', hat: 'none', out: { kind: 'suit', tie: 'red', pin: true, vest: true, fur: true }, acc: { cigar: true, rose: true }, light: 'l', bg: { haze: true } },
  mayor: { seed: 2209, g: 'm', face: { age: 0.7, jawK: 0.86, smile: 1, turn: 0.1 }, hair: 'part', hairColor: 'silver', facial: 'none', hat: 'none', out: { kind: 'suit', tie: 'stripe' }, acc: { flagPin: true, pocketSquare: true }, light: 'r', bg: { blinds: false, bokeh: true } },
  senator: { seed: 1210, g: 'f', face: { age: 0.6, turn: 0.15, smile: 0.25 }, hair: 'updo', hairColor: 'silver', hat: 'none', out: { kind: 'suit', tie: null, open: true }, acc: { pearls: true, earring: true, lipstick: true }, light: 'r', bg: { bokeh: true } },
  bartender: { seed: 1411, g: 'f', face: { age: 0.3, turn: 0.2, smile: 0.6 }, hair: 'waves', hairColor: 'auburn', hat: 'none', out: { kind: 'dress' }, acc: { hoops: true, lipstick: true }, light: 'l', bg: { bokeh: true, haze: true } },
  cousin: { seed: 1512, g: 'm', face: { age: 0.25, turn: -0.1, smile: 1, jawK: 0.8 }, hair: 'curls', hat: 'none', facial: 'stubble', out: { kind: 'loud' }, acc: { chain: true }, light: 'r' },
  judge: { seed: 1613, g: 'm', face: { age: 1, jawK: 0.78, turn: 0.12, smile: -0.2, browTilt: -0.4 }, hair: 'receding', hairColor: 'silver', facial: 'none', hat: 'none', out: { kind: 'robe' }, acc: { glasses: true }, light: 'r' },
  doctor: { seed: 1714, g: 'm', face: { age: 0.8, jawK: 0.76, turn: 0.2 }, hair: 'bald', hairColor: 'dark', facial: 'stubble', hat: 'none', out: { kind: 'scrubs' }, acc: { headlamp: true, maskDown: true }, light: 'l' },
  // Odette Marchand: early fifties, dark hair swept back into a chignon with a silver streak, oxblood lipstick, black velvet
  // under a fur stole, garnet drops, a cigarette in a long holder and a smile that already knows your price.
  madam: { seed: 1815, g: 'f', face: { age: 0.6, hw: 28.2, jawK: 0.66, turn: -0.2, smile: 0.35, smirk: 1.2, browTilt: 0.6, lipDark: true }, hair: 'chignon', hairColor: 'dark', streak: 'l', hat: 'none', out: { kind: 'velvet' }, acc: { holder: true, lipstick: true, drops: true }, light: 'r', bg: { haze: true, bokeh: true, blinds: false, rain: false } },
  // Roxie: mid-thirties, a sleek black bob with a blunt fringe, red lipstick and hoop earrings, a trench coat with the
  // collar up against the rain on Pell Avenue, and a grin that has heard every line twice.
  // Delia Ashe: early thirties, dark auburn hair set in close finger waves with a deep side part, red lipstick, small
  // pearl studs, a camel-hair coat with a fox collar turned up, and a guarded half-smile that is not an invitation.
  delia: { seed: 2017, g: 'f', face: { age: 0.3, hw: 27.4, jawK: 0.64, turn: 0.12, smile: 0.15, smirk: 0.6, browTilt: 0.3 }, hair: 'fingerwaves', hairColor: 'auburn', hat: 'none', out: { kind: 'camel' }, acc: { lipstick: true, pearlStud: true }, light: 'r', bg: { haze: true, bokeh: true, blinds: true, rain: false } },
  roxie: { seed: 1916, g: 'f', face: { age: 0.36, hw: 27.6, jawK: 0.7, turn: 0.16, smile: 0.8, smirk: 0.9, browTilt: 0.5 }, hair: 'bob', hairColor: 'dark', hat: 'none', out: { kind: 'trench', tie: null }, acc: { lipstick: true, hoops: true }, light: 'l', bg: { rain: true, haze: true, blinds: false, bokeh: true } }
};

function npcTraits(id) {
  const spec = NPC_LOOKS[id];
  if (!spec) return genTraits(hashStr('npc:' + id), hashStr(String(id)) % 3 === 0 ? 'f' : 'm', undefined);
  const T = genTraits(spec.seed, spec.g, undefined);
  Object.assign(T.face, spec.face || {});
  for (const k of ['hair', 'hairColor', 'facial', 'hat', 'hatBand', 'light', 'streak']) if (spec[k] !== undefined) T[k] = spec[k];
  T.out = { ...spec.out };
  T.acc = { ...spec.acc };
  if (spec.bg) Object.assign(T.bg, spec.bg);
  T.npc = id;
  return T;
}

// ───────────────────────────── public API ─────────────────────────────
/**
 * Procedural noir bust portrait.
 * @param {{seed?: number|string, gender?: 'm'|'f', role?: string}} who  role: a ROLES id, 'boss', or undefined
 * @param {{size?: number, mood?: 'hot'|'cold'|'jailed'|'hurt', framing?: 'bust'|'close'}} [opts]
 *   framing defaults to 'close' (head & shoulders) when size <= 80, else 'bust'.
 * @returns {string} complete <svg> markup (viewBox 0 0 200 200)
 */
export function portraitSVG({ seed, gender, role } = {}, { size = 200, mood, framing } = {}) {
  return render(genTraits(seed, gender, role), size, mood, framing);
}

/**
 * Portrait of a story character (keys of NPCS in shared/content.js). Unknown ids get a stable generic face.
 * @param {string} npcId
 * @param {{size?: number, mood?: string}} [opts]
 */
export function npcPortraitSVG(npcId, { size = 200, mood, framing } = {}) {
  return render(npcTraits(npcId), size, mood, framing);
}

/** Dev/debug helper: the visual decisions behind a portrait (hair, hat, outfit…). Not needed by the game. */
export function portraitTraits(who = {}) {
  const T = who.npc ? npcTraits(who.npc) : genTraits(who.seed, who.gender, who.role);
  return { hair: effHair(T), hairColor: T.hairColor, facial: T.facial, hat: T.hat, outfit: T.out.kind, acc: Object.keys(T.acc), light: T.light };
}

/** Ids of the hand-tuned story characters. */
export const NPC_PORTRAIT_IDS = Object.keys(NPC_LOOKS);
