// LIFT (docs/plays/README.md, LIFT): a close-up of a man's coat in an evening crowd, the corner of a fat wallet at his
// pocket. Put a finger on it and draw it out along the pocket's line at his pace, never faster. His attention rises
// when you draw faster than a seeded comfortable pace and spikes on a jerk (a sudden start, a yank, a change of
// direction); it cools while you go gently. Too slow and his tram comes: he walks off with it. When he stirs (a seeded
// shift of his weight, 400-700 ms, told 700 ms ahead: his head goes to the street, the pace dial's band drops) you ease
// off to a crawl and move with him: faster than a crawl heats, and so does a dead stop (his movement tugs the wallet
// against your fingers). Attention at the top: he turns, FUMBLED. Speed control under tension, all the way through:
// not stop-and-go. Pure and public: the server grades with it, the stage draws, records and pre-grades with the same
// meter (liftMeter, liftRecorder) and the desk's throttle (liftThrottle).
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
  stirFree: 0.3, // while he stirs a crawl up to 0.3× his pace moves with him: it cools a little (stirCool of cool)
  stirLow: 0.1, // … from 0.1× up; slower than that, his movement tugs the wallet against your fingers
  stirCool: 0.5,
  stirHeat: 0.0017, // attention per ms per step of pace over the crawl while he stirs
  stirStill: 0.0008, // attention per ms with the wallet dead still in a stir (it tapers to nothing at stirLow)
  jerkFree: 0.85, // a change of velocity up to 0.85× the comfortable pace between two stretches is smooth
  jerk: 0.38, // attention per step of pace changed past that
  slowDown: 0.4, // easing off counts this much of its change (a yank or a reversal counts in full)
  stirJerk: 2, // a jolt while he stirs counts double
  stirs: 2,
  stirMs: Object.freeze([400, 700]),
  firstStir: Object.freeze([1300, 2000]), // the first stir starts within this (ms from GO)
  stirGap: Object.freeze([900, 1500]), // and the next this long after one ends
  tellMs: 700, // his head goes to the street and the dial's band drops this long before he stirs (never graded)
  leaveMs: 1500, // his tram pulls in for the last this-many ms of the round (the stage's clock; never graded)
  perfect: 0.5, // clear with peak attention under this: PERFECT
  limitMs: 7500, // a calm 0.65× of his pace, crawling through both stirs, still clears inside it
  floorMs: 1200, // nobody draws a fat wallet clear sooner
  minGapMs: 30,
  maxSamples: 300,
  coats: Object.freeze(['camel', 'navy', 'tweed']),
  // the desk's throttle (liftThrottle, never graded): held, × his pace from kick by rise a second to top; let go, it
  // falls to 1/e every fall ms; a frame is carried in steps of stepMs
  key: Object.freeze({ kick: 0.25, rise: 1.5, top: 2, fall: 300, stepMs: 25 }),
  practice: Object.freeze({ heat: 0.7, stirs: 1, tellMs: 900 }) // the first lift: a patient mark, the same clock
});

/** Every word the lift shows on its art and pad (test/play-lift-scan.test.js runs them through copyCheck). */
export const LIFT_UI = Object.freeze({
  hint: 'Draw at his pace, never faster. Ease off to a crawl when he stirs',
  short: 'His pace, never faster. Crawl when he stirs',
  label: 'Wallet',
  gauge: 'His eye',
  calm: 'Easy',
  warm: 'He feels it',
  hot: 'Turning',
  stir: 'He stirs',
  still: 'Move with him',
  leaving: 'His tram',
  pace: 'Pace',
  slow: 'Slow',
  easy: 'Easy',
  crawl: 'Crawl',
  rush: 'Rush',
  grip: 'Draw',
  keys: 'Hold Space or the right arrow to speed up, let go to slow',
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
const r6 = (x) => Math.round(x * 1e6) / 1e6;

/**
 * Params for a seed. opts.practice: a patient mark (attention rises 0.7× as fast, one stir told 900 ms ahead; the same
 * clock, so the first lift teaches the real pace). opts.reduced: the same round, flagged so the stage draws the stir
 * without a sway (an ember edge on his shoulder and the dial's band; the stirs are the mark's, so they keep their ms).
 * opts.coat: 'camel' (default), 'navy' or 'tweed'; opts.label: the wallet's word on the art (a feature's copy;
 * 'Wallet' by default).
 * → { v, art, coat, label, track, ease (units/ms), heat, cool, coolMove, stirFree, stirLow, stirCool, stirHeat,
 *     stirStill, jerkFree, jerk, slowDown, stirJerk, tellMs, leaveMs, perfect, limitMs, floorMs, practice, reduced,
 *     s (art seed), stirs: [{ a, b }] (ms from GO) }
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
    heat: r6(LIFT.heat * k),
    cool: LIFT.cool,
    coolMove: LIFT.coolMove,
    stirFree: LIFT.stirFree,
    stirLow: LIFT.stirLow,
    stirCool: LIFT.stirCool,
    stirHeat: r6(LIFT.stirHeat * k),
    stirStill: r6(LIFT.stirStill * k),
    jerkFree: LIFT.jerkFree,
    jerk: r3(LIFT.jerk * k),
    slowDown: LIFT.slowDown,
    stirJerk: LIFT.stirJerk,
    tellMs: practice ? P.tellMs : LIFT.tellMs,
    leaveMs: LIFT.leaveMs,
    perfect: LIFT.perfect,
    limitMs: LIFT.limitMs,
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
 * Attention per ms for a stretch at `pace` (|velocity| ÷ his comfortable pace), in a stir or not, with the wallet out
 * of the pocket (`out`) or not; negative: it cools. Outside a stir: past his pace it heats (heat × (pace − 1)), at or
 * under it it cools (cool × (1 − coolMove × pace)). In a stir a crawl from stirLow to stirFree moves with him (it cools
 * at stirCool of the still rate), faster heats (stirHeat × (pace − stirFree), on top of any rush), and slower, with
 * the wallet out, tugs (stirStill, tapering to nothing at stirLow).
 */
export function liftRate(params, pace, stir, out = true) {
  const fast = pace > 1 ? params.heat * (pace - 1) : 0;
  if (!stir) return fast - params.cool * (1 - params.coolMove * Math.min(1, pace));
  if (pace > params.stirFree) return fast + params.stirHeat * (pace - params.stirFree);
  if (pace >= params.stirLow) return -params.cool * params.stirCool;
  return out ? params.stirStill * (1 - pace / params.stirLow) : 0;
}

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
 * clearAt, turnedAt }. Each stretch from the last vertex to (t, p) moves at one velocity and changes attention at
 * liftRate's rate (split at the stirs' edges). The corner where a stretch starts adds its jolt first (double in a
 * stir). Attention never drops below 0; at 1 he turns (turnedAt, to the ms the line crosses); at p = track the wallet
 * is clear (clearAt). Either ends the walk, and so does the limit: a vertex past params.limitMs changes nothing.
 */
export function liftMeter(params) {
  const st = { t: 0, p: 0, v: 0, a: 0, peak: 0, drawn: 0, clearAt: null, turnedAt: null };
  const top = 1;
  const inStir = (t) => params.stirs.some((s) => t >= s.a && t < s.b);
  /** Runs attention from st.t to `end` at velocity v; stops at the turn. */
  function run(end, v) {
    let x = st.t;
    const pace = Math.abs(v) / params.ease;
    while (x < end && st.turnedAt === null) {
      // the next stir boundary after x, or the end
      let y = end;
      for (const s of params.stirs) {
        if (s.a > x && s.a < y) y = s.a;
        if (s.b > x && s.b < y) y = s.b;
      }
      const r = liftRate(params, pace, inStir(x), st.p > 0 || v > 0);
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
    /** Moves the wallet in a straight line to p by time t (after the last vertex, at most the limit; else ignored). */
    to(t, p) {
      if (meter.done || !(t > st.t) || t > params.limitMs) return meter;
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

/**
 * The stage's record of a draw (public/js/play/engines/lift.js), pure so it can be tested: finger moves in, vertices
 * out, each fed to a liftMeter as it is made, so the page's meter is the grade's. A vertex goes in every `sampleMs` of
 * movement; a stop goes in once nothing has moved the wallet for `settleMs` of real time (a busy phone hands moves over
 * late, with their own older times: those still count as moving); when it moves again after a rest, the rest's end
 * goes in just before the move, so the stretch between reads as still and the move starts from rest. Nothing goes in
 * past the limit, closer than minGapMs to the last vertex, or after the clear or the turn.
 * → { path, meter, p (where the wallet is), grip(t), moveTo(t, q, now) → whether it moved, settle(t, now), close(t) }.
 * `now` is real time on the same clock as t (ms from GO); `onVertex(t)` hears every vertex.
 */
export function liftRecorder(params, { sampleMs = 40, settleMs = 100, onVertex = null } = {}) {
  const GAP = LIFT.minGapMs;
  const meter = liftMeter(params);
  const path = [];
  let p = 0;
  let last = { t: 0, p: 0 };
  let moveAt = 0; // when the wallet last moved (event time)
  let heard = -Infinity; // when that move came in (real time)
  function vertex(t, q) {
    const tt = Math.round(t);
    if (meter.done || tt - last.t < GAP || tt > params.limitMs || path.length >= LIFT.maxSamples - 1) return false;
    const v = [tt, Math.round(q * 100) / 100];
    path.push(v);
    last = { t: v[0], p: v[1] };
    meter.to(v[0], v[1]);
    onVertex?.(v[0]);
    return true;
  }
  function pinRest(t) {
    if (t - moveAt < settleMs) return; // it was moving
    if (last.p !== p) {
      const at = Math.max(moveAt, last.t + GAP);
      if (at <= t - 2 * GAP) vertex(at, p);
    }
    const end = Math.round(t) - GAP;
    if (last.p === p && end >= last.t + GAP) vertex(end, p);
  }
  return {
    path,
    meter,
    get p() { return p; },
    get last() { return last; },
    /** A finger takes the wallet at t: a move from here starts from rest, never from a stale stretch. */
    grip(t) { if (t >= 0) moveAt = Math.max(moveAt, t); },
    moveTo(t, q, now = t) {
      const nq = Math.round(Math.max(0, Math.min(params.track, q)) * 100) / 100; // the record's precision: a rest reads as a rest
      if (nq === p || meter.done || t > params.limitMs) return false;
      pinRest(t);
      p = nq;
      moveAt = t;
      heard = now;
      if (t - last.t >= sampleMs || p >= params.track) vertex(Math.max(t, last.t + GAP), p);
      return true;
    },
    settle(t, now = t) {
      const at = Math.max(moveAt, last.t + GAP);
      if (last.p !== p && now - heard >= settleMs && at <= t) vertex(at, p);
    },
    /** The round ended at t mid-draw: the last stretch goes in, when the gap and the limit allow. */
    close(t) {
      if (last.p !== p) vertex(Math.max(t, last.t + GAP), p);
    }
  };
}

/**
 * The desk's throttle (public/js/play/engines/lift.js), pure so it can be tested with the recorder, on LIFT.key: held,
 * the pace (× his comfortable pace `ease`, units/ms) climbs from `kick` by `rise` a second up to `top`; let go, it
 * falls to 1/e every `fall` ms, to rest under 0.03. run(from, to, held, move) carries it from one frame to the next in
 * steps of at most `stepMs`, each step's distance handed to move(t, units) at the step's own time, so a slow frame (a
 * busy laptop draws at 15 fps) reads as the steady draw it was, never as a rest and then a lurch. → { pace, run, stop }.
 */
export function liftThrottle(ease, { kick, rise, top, fall, stepMs } = LIFT.key) {
  let pace = 0;
  return {
    get pace() { return pace; },
    run(from, to, held, move) {
      const dt = Math.max(0, to - from);
      const n = Math.max(1, Math.ceil(dt / stepMs));
      const h = dt / n;
      for (let i = 1; i <= n; i++) {
        if (held) pace = Math.min(top, Math.max(pace, kick) + (rise * h) / 1000);
        else if (pace > 0) {
          pace *= Math.exp(-h / fall);
          if (pace < 0.03) pace = 0;
        }
        if (pace > 0 && h > 0) move(from + h * i, pace * ease * h);
      }
    },
    stop() { pace = 0; }
  };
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
 * the most a corner forgives, then holds the comfortable pace (× `pace`); through each stir it crawls at `crawl` × his
 * pace (inside the stir's free band) and picks the pace up again when it is over. A vertex every 40 ms and on each
 * stir's edge (so a stretch is all in a stir or all out of one), the last one where the wallet comes clear.
 */
function ideal(params, { pace = 1, crawl = 0.2 } = {}) {
  const STEP = 40;
  const GAP = LIFT.minGapMs;
  const edges = params.stirs.flatMap((s) => [s.a, s.b]);
  const breaks = [STEP, ...edges].filter((x) => x < params.limitMs).sort((x, y) => x - y);
  const speed = (t) => params.ease * (stirAt(params, t) ? crawl : t < STEP ? Math.min(pace, params.jerkFree) : pace);
  // the trajectory, zone by zone: where the wallet is at each break, and when it comes clear
  const knots = [[0, 0]];
  let clear = null;
  for (const b of [...breaks, params.limitMs]) {
    const [t, p] = knots.at(-1);
    const q = p + speed(t) * (b - t);
    if (q >= params.track) { clear = t + (params.track - p) / speed(t); break; }
    knots.push([b, q]);
  }
  const posAt = (x) => {
    let k = knots.length - 1;
    while (knots[k][0] > x) k -= 1;
    return Math.min(params.track, knots[k][1] + speed(knots[k][0]) * (x - knots[k][0]));
  };
  const end = clear === null ? params.limitMs : Math.min(params.limitMs, Math.ceil(clear));
  const times = [...new Set([...Array(Math.floor(end / STEP)).keys()].map((k) => (k + 1) * STEP).concat(breaks))]
    .filter((x) => x < end).sort((x, y) => x - y);
  const fixed = new Set(edges);
  const keep = [];
  for (const x of [...times, end]) {
    // a sample too close before an edge or the end gives way (an edge gives way only to the end)
    while (keep.length && x - keep.at(-1) < GAP && (!fixed.has(keep.at(-1)) || x === end)) keep.pop();
    if (keep.length && x - keep.at(-1) < GAP) continue;
    keep.push(x);
  }
  return { path: keep.map((x) => [x, x === end && clear !== null ? params.track : Math.round(posAt(x) * 100) / 100]) };
}

export default Object.freeze({
  id: 'lift',
  bands: BANDS,
  minGapMs: LIFT.minGapMs,
  maxInputs: LIFT.maxSamples,
  arts: Object.freeze(['coat']),
  /** The drill's looks (server/game/kinds/drill.js): 'lift:navy' deals the navy coat. */
  drillLooks: Object.freeze({ camel: Object.freeze({ coat: 'camel' }), navy: Object.freeze({ coat: 'navy' }), tweed: Object.freeze({ coat: 'tweed' }) }),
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
