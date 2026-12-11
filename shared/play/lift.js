// LIFT (docs/plays/README.md, LIFT): a close-up of a man's coat in an evening crowd, the corner of a fat wallet at his
// pocket. Put a finger on it and draw it out along the pocket's line, smooth and steady. His attention rises when you
// draw faster than a seeded comfortable pace and spikes on a jerk (a sudden start, a yank, a change of direction); it
// cools while you go gently. When he stirs (a seeded shift of his weight, 400-700 ms, told 300 ms ahead by the coat)
// any movement counts for much more, so you ease off. Attention at the top: he turns, FUMBLED. Not clear of the pocket
// by the limit: he walks off. Speed control under tension, not stop-and-go. Pure and public: the server grades with
// it, the stage draws and pre-grades with the same meter.
//
// Input: { path: [[t, p], …] }: the wallet's progress p (0 in the pocket … 1000 clear of it) at t ms from GO, sampled
// every 30-50 ms while it moves, t strictly increasing. The wallet sits at p = 0 at GO, moves in a straight line from
// one sample to the next, and stays where the last sample left it. The meter walks that polyline: each stretch at its
// own constant velocity, a jolt at each corner where the velocity changes.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, isTime, worstGrade } from './core.js';

export const LIFT = Object.freeze({
  track: 1000, // progress units: the wallet is clear of the pocket at 1000
  travelPx: 220, // finger px for the whole draw (the stage's scale; never graded)
  ease: Object.freeze([360, 460]), // seeded comfortable pace, units per second (÷ 1000 → units/ms): 2.2-2.8 s steady
  heat: 0.0011, // attention per ms for each step of pace over the comfortable one (pace 1.5 → 0.00055/ms)
  cool: 0.0002, // attention shed per ms while still (a calm mark forgets)
  coolMove: 0.6, // drawing at the comfortable pace sheds only 40% of that
  stirHeat: 0.0017, // attention per ms per step of pace while he stirs (any movement; no cooling)
  jerkFree: 0.85, // a change of velocity up to 0.85× the comfortable pace between two stretches is smooth
  jerk: 0.38, // attention per step of pace changed past that
  slowDown: 0.4, // easing off counts this much of its change (a yank or a reversal counts in full)
  stirJerk: 2, // a jolt while he stirs counts double
  stirs: 2,
  stirMs: Object.freeze([400, 700]),
  firstStir: Object.freeze([800, 1500]), // the first stir starts within this (ms from GO)
  stirGap: Object.freeze([700, 1300]), // and the next this long after one ends
  tellMs: 300, // the coat starts to move this long before he stirs (the stage's tell; never graded)
  perfect: 0.5, // clear with peak attention under this: PERFECT
  limitMs: 6000,
  floorMs: 1200, // nobody draws a fat wallet clear sooner
  minGapMs: 30,
  maxSamples: 300,
  coats: Object.freeze(['camel', 'navy', 'tweed']),
  practice: Object.freeze({ heat: 0.7, limit: 1.3, stirs: 1, tellMs: 400 }) // the first lift: a patient mark
});

/** Every word the lift shows on its art and pad (test/play-lift-scan.test.js runs them through copyCheck). */
export const LIFT_UI = Object.freeze({
  hint: 'Draw it out slow and steady. Ease off when he stirs',
  short: 'Slow and steady. Ease off when he stirs',
  label: 'Wallet',
  gauge: 'His eye',
  calm: 'Easy',
  warm: 'He feels it',
  hot: 'Turning',
  stir: 'He stirs',
  pace: 'Pace',
  slow: 'Easy',
  rush: 'Rush',
  grip: 'Draw',
  keys: 'Hold Space or the right arrow to draw · let go to ease off',
  demo: 'Ease off',
  like: 'Like that',
  perfect: 'Clean',
  good: 'Lifted',
  fumbled: 'He turned',
  walked: 'He walked',
  out: 'Out'
});

/** The stage's default look per art (play/stage.js LOOKS): a feature's skin can override the title and the hint. */
export const LIFT_LOOKS = Object.freeze({
  coat: Object.freeze({ title: 'The Lift', icon: 'robber-hand', hint: LIFT_UI.hint })
});

const BANDS = Object.freeze({ perfect: 1, good: 0.7 });
const r3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Params for a seed. opts.practice: a patient mark (attention rises 0.7× as fast, one stir with a longer tell, a 1.3×
 * longer limit). opts.reduced: the same round, flagged so the stage draws the stir as a shape instead of a sway (the
 * stirs are the mark's, so they keep their ms). opts.coat: 'camel' (default), 'navy' or 'tweed'; opts.label: the
 * wallet's word on the art (a feature's copy; 'Wallet' by default).
 * → { v, art, coat, label, track, ease (units/ms), heat, cool, coolMove, stirHeat, jerkFree, jerk, slowDown, stirJerk,
 *     tellMs, perfect, limitMs, floorMs, practice, reduced, s (art seed), stirs: [{ a, b }] (ms from GO) }
 */
function gen(seed, { practice = false, reduced = false, coat = 'camel', label } = {}) {
  const rng = seededRandom(seed);
  const P = LIFT.practice;
  const k = practice ? P.heat : 1;
  const ease = randInt(rng, LIFT.ease[0], LIFT.ease[1]) / 1000;
  const n = practice ? P.stirs : LIFT.stirs;
  const stirs = [];
  let a = randInt(rng, LIFT.firstStir[0], LIFT.firstStir[1]);
  for (let i = 0; i < n; i++) {
    const b = a + randInt(rng, LIFT.stirMs[0], LIFT.stirMs[1]);
    stirs.push({ a, b });
    a = b + randInt(rng, LIFT.stirGap[0], LIFT.stirGap[1]);
  }
  return {
    v: 1,
    art: 'coat',
    coat: LIFT.coats.includes(coat) ? coat : LIFT.coats[0],
    label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 16) : LIFT_UI.label,
    track: LIFT.track,
    ease,
    heat: r3(LIFT.heat * k * 1000) / 1000,
    cool: LIFT.cool,
    coolMove: LIFT.coolMove,
    stirHeat: r3(LIFT.stirHeat * k * 1000) / 1000,
    jerkFree: LIFT.jerkFree,
    jerk: r3(LIFT.jerk * k),
    slowDown: LIFT.slowDown,
    stirJerk: LIFT.stirJerk,
    tellMs: practice ? P.tellMs : LIFT.tellMs,
    perfect: LIFT.perfect,
    limitMs: Math.round(LIFT.limitMs * (practice ? P.limit : 1)),
    floorMs: LIFT.floorMs,
    practice: !!practice,
    reduced: !!reduced,
    s: randInt(rng, 1, 2147483646),
    stirs
  };
}

/** The stir he is in at `t` ({ a, b }), or null. */
export const stirAt = (params, t) => params.stirs.find((s) => t >= s.a && t < s.b) || null;
/** The stir whose tell is showing at `t` (from tellMs before it starts to its end), or null. */
export const stirTellAt = (params, t) => params.stirs.find((s) => t >= s.a - params.tellMs && t < s.b) || null;

/**
 * The jolt of a corner where the wallet's velocity goes from `v1` to `v2` (signed, units/ms): a reversal counts its
 * whole change, a speed-up its gain, an easing-off `slowDown` of its loss; past `jerkFree` × the comfortable pace, each
 * further step of pace costs `jerk` attention.
 */
export function joltOf(params, v1, v2) {
  let d;
  if (v1 * v2 < 0) d = Math.abs(v2 - v1);
  else if (Math.abs(v2) >= Math.abs(v1)) d = Math.abs(v2) - Math.abs(v1);
  else d = params.slowDown * (Math.abs(v1) - Math.abs(v2));
  const x = d / params.ease - params.jerkFree;
  return x > 0 ? params.jerk * x : 0;
}

/**
 * The mark's attention along a path, one vertex at a time: the meter the grade walks and the stage reads, so both see
 * the same numbers. → { to(t, p), state, done } where state = { t, p, v, a (attention now), peak, drawn (furthest p),
 * clearAt, turnedAt }. Each stretch from the last vertex to (t, p) moves at one velocity: past the comfortable pace it
 * heats (heat × (pace − 1)), under it it cools (cool × (1 − coolMove × pace)), and inside a stir it heats with any
 * movement (stirHeat × pace) and never cools. The corner where a stretch starts adds its jolt first (double in a
 * stir). Attention never drops below 0; at 1 he turns (turnedAt, to the ms the line crosses); at p = track the wallet
 * is clear (clearAt). Either ends the walk: later vertices change nothing.
 */
export function liftMeter(params) {
  const st = { t: 0, p: 0, v: 0, a: 0, peak: 0, drawn: 0, clearAt: null, turnedAt: null };
  const top = 1;
  const inStir = (t) => params.stirs.some((s) => t >= s.a && t < s.b);
  /** Attention per ms for a stretch at velocity v, in a stir or not (negative: it cools). */
  function rate(v, stir) {
    const pace = Math.abs(v) / params.ease;
    const fast = pace > 1 ? params.heat * (pace - 1) : 0;
    if (stir) return fast + params.stirHeat * pace;
    return fast - params.cool * (1 - params.coolMove * Math.min(1, pace));
  }
  /** Runs attention from st.t to `end` at velocity v; stops at the turn. */
  function run(end, v) {
    let x = st.t;
    while (x < end && st.turnedAt === null) {
      // the next stir boundary after x, or the end
      let y = end;
      for (const s of params.stirs) {
        if (s.a > x && s.a < y) y = s.a;
        if (s.b > x && s.b < y) y = s.b;
      }
      const r = rate(v, inStir(x));
      const dt = y - x;
      if (r > 0) {
        if (st.a + r * dt >= top) {
          st.turnedAt = x + (top - st.a) / r;
          st.a = top;
        } else st.a += r * dt;
        if (st.a > st.peak) st.peak = st.a;
      } else st.a = Math.max(0, st.a + r * dt);
      x = y;
    }
  }
  const meter = {
    state: st,
    get done() { return st.clearAt !== null || st.turnedAt !== null; },
    /** Moves the wallet in a straight line to p by time t (t after the last vertex; a vertex at the same time is ignored). */
    to(t, p) {
      if (meter.done || !(t > st.t)) return meter;
      const v = (p - st.p) / (t - st.t);
      // the corner: the jolt of changing velocity, at the moment the stretch starts
      const j = joltOf(params, st.v, v) * (inStir(st.t) ? params.stirJerk : 1);
      if (j > 0) {
        st.a += j;
        if (st.a >= top) {
          st.a = top;
          st.turnedAt = st.t;
        }
        if (st.a > st.peak) st.peak = st.a;
      }
      if (st.turnedAt !== null) return meter;
      // clear of the pocket inside this stretch: attention only counts up to that moment
      const clear = p >= params.track && v > 0 ? st.t + (params.track - st.p) / v : null;
      run(clear ?? t, v);
      if (st.turnedAt !== null) return meter;
      if (clear !== null) {
        st.clearAt = clear;
        st.t = clear;
        st.p = params.track;
      } else {
        st.t = t;
        st.p = p;
      }
      st.v = v;
      if (st.p > st.drawn) st.drawn = st.p;
      return meter;
    }
  };
  return meter;
}

/** Shape check only: { path: [[t, p], …] } of finite numbers (missing inputs = the wallet never moved), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { path: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const path = inputs.path ?? [];
  if (!Array.isArray(path) || path.length > LIFT.maxSamples) return null;
  if (!path.every((s) => Array.isArray(s) && s.length === 2 && isTime(s[0]) && isTime(s[1]))) return null;
  return { path: path.map((s) => [s[0], s[1]]) };
}

/**
 * → { ok, parts: [1 | 0.7 | 0], marks: ['perfect' | 'good' | 'fumbled' | 'walked' | 'still'], peak (the most attention,
 * 3 decimals), drawn (the furthest the wallet came, 0-1000), clearAt, turnedAt (ms, or null), score, grade }. Clear of
 * the pocket with peak attention under params.perfect = PERFECT; clear before he turned = GOOD; he turned (FUMBLED) or
 * the round ran out (he walked; 'still' when the wallet never moved) = MISS (a practice round never grades below GOOD).
 * A progress outside 0..track, or times that do not increase, are malformed; samples after the limit do not count.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const path = clean.path.filter((s) => s[0] <= params.limitMs);
  let prev = -Infinity;
  for (const [t, p] of path) {
    if (!(p >= 0 && p <= params.track) || t < 0 || t <= prev) return worstGrade('malformed');
    prev = t;
  }
  if (path.length && path[0][0] === 0 && path[0][1] !== 0) return worstGrade('malformed'); // a jump at GO
  const m = liftMeter(params);
  for (const [t, p] of path) {
    m.to(t, p);
    if (m.done) break;
  }
  if (!m.done) m.to(params.limitMs, m.state.p); // the rest of the round, still
  const s = m.state;
  let part = 0;
  let mark;
  if (s.clearAt !== null) {
    part = s.peak < params.perfect ? 1 : 0.7;
    mark = part === 1 ? 'perfect' : 'good';
  } else if (s.turnedAt !== null) mark = 'fumbled';
  else mark = s.drawn > 0 ? 'walked' : 'still';
  return {
    ok: true,
    parts: [part],
    marks: [mark],
    peak: r3(s.peak),
    drawn: Math.round(s.drawn),
    clearAt: s.clearAt === null ? null : Math.round(s.clearAt),
    turnedAt: s.turnedAt === null ? null : Math.round(s.turnedAt),
    score: part,
    grade: bandGrade(part, BANDS, { practice: params.practice })
  };
}

/**
 * A path that clears the pocket as early as a calm mark allows (tests, bots, the stage's demo): from rest it starts at
 * the most a corner forgives, then holds the comfortable pace (× `pace`), stops dead before each stir and starts again
 * when it is over; a vertex every 40 ms while it moves.
 */
function ideal(params, { pace = 1 } = {}) {
  const STEP = 40;
  const path = [];
  const push = (t, p) => path.push([t, Math.round(p * 100) / 100]);
  let t = 0;
  let p = 0;
  let moving = false;
  while (p < params.track && t < params.limitMs) {
    const next = params.stirs.find((s) => s.b > t); // the next stir not over yet
    let end = t + STEP;
    if (next && end > next.a) end = next.a;
    if (end - t < LIFT.minGapMs) {
      // too close to the stir for another stretch: still from here until it is over
      t = next.b;
      push(t, p);
      moving = false;
      continue;
    }
    const speed = params.ease * (moving ? pace : params.jerkFree);
    p = Math.min(params.track, p + speed * (end - t));
    t = end;
    push(t, p);
    moving = true;
  }
  return { path };
}

export default Object.freeze({
  id: 'lift',
  bands: BANDS,
  minGapMs: LIFT.minGapMs,
  maxInputs: LIFT.maxSamples,
  arts: Object.freeze(['coat']),
  gen,
  grade,
  sanitize,
  /** Nobody draws a fat wallet clear of a coat pocket sooner. */
  floorMs: (params) => params.floorMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.path.map((s) => s[0]),
  count: (inputs) => inputs.path.length,
  ideal
});
