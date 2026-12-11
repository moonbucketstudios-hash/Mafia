// GUARD (docs/plays/yard.md): slide a bone envelope 280 px across the visiting table to your visitor's hand while the
// guard looks away. He turns back and forth on a seeded schedule (away 0.9-2.0 s, watching 0.8-1.6 s; he starts looking
// away), his keys jingle 400 ms before he turns to look, and he gives you 150 ms when he turns. Move more than 3 px
// within any 100 ms while he watches and you are caught; reach the hand before the 12 s limit and it slipped. The
// envelope drags on the felt: it never moves faster than 0.15 px/ms, so the crossing takes two looks away or three.
// Pure and public: the server grades with it, the stage draws and pre-grades with the same functions.
//
// Input: { path: [[t, x], …] }, the envelope's position x (0-280) at t ms from GO, at most 300 samples, t increasing
// and at least 30 ms apart. The envelope starts at x = 0 at GO, moves in a straight line from one sample to the next,
// and stays where the last sample left it. A step of more than 60 px, or faster than the felt allows, is a teleport:
// the inputs are malformed. A practice round's guard only glares (he never catches: the stage freezes the envelope
// while he watches), and he looks away a little longer.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, isTime, worstGrade } from './core.js';

export const GUARD = Object.freeze({
  track: 280, // px from the start to the visitor's hand
  speed: 0.15, // px/ms: the most the envelope slides on the felt
  awayMs: Object.freeze([900, 2000]),
  watchMs: Object.freeze([800, 1600]),
  tellMs: 400, // the keys jingle this long before he turns to look
  graceMs: 150, // he has only just turned: moves this soon do not count
  still: 3, // px: more than this within …
  stillMs: 100, // … this many ms while he watches is moving
  maxStep: 60, // px: the most two samples may be apart
  slack: 4, // px of rounding the felt allows between two samples
  minGapMs: 30,
  maxSamples: 300,
  limitMs: 12_000,
  practice: Object.freeze({ away: 1.3, watch: 0.8 }) // the first envelope: longer looks away, shorter looks
});
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Params for a seed. opts.practice: 1.3× longer looks away, 0.8× shorter looks, and he never catches. The schedule is
 * the guard's, so reduced motion changes nothing (the stage shows his turns as a word and a shape, never a motion).
 * → { v, track, speed, tellMs, graceMs, still, stillMs, maxStep, slack, limitMs, practice, watches: [{ a, b }] }:
 * he watches from a to b (ms from GO).
 */
function gen(seed, { practice = false } = {}) {
  const rng = seededRandom(seed);
  const watches = [];
  let t = 0;
  for (;;) {
    const a = t + Math.round(randInt(rng, GUARD.awayMs[0], GUARD.awayMs[1]) * (practice ? GUARD.practice.away : 1));
    if (a >= GUARD.limitMs) break;
    const b = Math.min(GUARD.limitMs, a + Math.round(randInt(rng, GUARD.watchMs[0], GUARD.watchMs[1]) * (practice ? GUARD.practice.watch : 1)));
    watches.push({ a, b });
    t = b;
    if (t >= GUARD.limitMs) break;
  }
  return {
    v: 1, track: GUARD.track, speed: GUARD.speed, tellMs: GUARD.tellMs, graceMs: GUARD.graceMs, still: GUARD.still,
    stillMs: GUARD.stillMs, maxStep: GUARD.maxStep, slack: GUARD.slack, limitMs: GUARD.limitMs, practice: !!practice, watches
  };
}

/** The watch he is in at `t` ({ a, b }), or null while he looks away. */
export const watchAt = (params, t) => params.watches.find((w) => t >= w.a && t < w.b) || null;
/** The next watch that starts after `t`, or null. */
export const nextWatch = (params, t) => params.watches.find((w) => w.a > t) || null;

/** Shape check only: { path: [[t, x], …] } of finite numbers (missing inputs = the envelope never moved), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { path: [] };
  if (!isObj(inputs)) return null;
  const path = inputs.path ?? [];
  if (!Array.isArray(path) || path.length > GUARD.maxSamples) return null;
  if (!path.every((p) => Array.isArray(p) && p.length === 2 && isTime(p[0]) && isTime(p[1]))) return null;
  return { path: path.map((p) => [p[0], p[1]]) };
}

/**
 * The reason a path is impossible (a teleport), or null: every x within 0..track, no step of more than maxStep px, and
 * none faster than the felt allows (speed × Δt + slack), the first step measured from (0, 0).
 */
export function pathFault(params, path) {
  let pt = 0;
  let px = 0;
  for (const [t, x] of path) {
    if (x < 0 || x > params.track) return 'malformed';
    const dx = Math.abs(x - px);
    if (dx > params.maxStep || dx > params.speed * Math.max(0, t - pt) + params.slack) return 'malformed';
    pt = t;
    px = x;
  }
  return null;
}

/** The envelope's position at `t` along a path (from (0, 0) at GO, straight from sample to sample, then still). */
export function xAt(path, t) {
  let pt = 0;
  let px = 0;
  for (const [st, sx] of path) {
    if (t <= st) return st === pt ? sx : px + ((sx - px) * (t - pt)) / (st - pt);
    pt = st;
    px = sx;
  }
  return px;
}

/** When the envelope first reaches the hand (x = track) along a path, or null. */
export function reachedAt(params, path) {
  let pt = 0;
  let px = 0;
  for (const [t, x] of path) {
    if (x >= params.track) return x === px || t === pt ? t : pt + ((params.track - px) * (t - pt)) / (x - px);
    pt = t;
    px = x;
  }
  return null;
}

/**
 * When the guard catches the envelope along `path` up to `until` (ms; the hand or the limit), or null: the first
 * moment it has moved more than `still` px within `stillMs` while he watches, his first `graceMs` after each turn
 * excepted. The path is a polyline, so the largest move inside a window is found at its corners: every sample time,
 * every sample time less stillMs, and the window's own ends. Never on a practice round.
 */
export function caughtAt(params, path, until = params.limitMs) {
  if (params.practice) return null;
  const times = [0, ...path.map((p) => p[0])];
  for (const w of params.watches) {
    const s = w.a + params.graceMs;
    const e = Math.min(w.b, until, params.limitMs);
    if (!(e > s)) continue;
    const inside = (t) => t >= s && t <= e;
    const starts = new Set([s, Math.max(s, e - params.stillMs)]);
    for (const t of times) {
      if (inside(t)) starts.add(t);
      if (inside(t - params.stillMs)) starts.add(t - params.stillMs);
    }
    let first = null;
    for (const t1 of starts) {
      const t2max = Math.min(e, t1 + params.stillMs);
      const ends = [t2max, ...times.filter((t) => t > t1 && t < t2max)];
      const x1 = xAt(path, t1);
      for (const t2 of ends) {
        if (Math.abs(xAt(path, t2) - x1) > params.still + 1e-9 && (first === null || t2 < first)) first = t2;
      }
    }
    if (first !== null) return Math.round(first);
  }
  return null;
}

const BANDS = Object.freeze({ perfect: 1, good: 1 });

/**
 * → { ok, parts: [1 | 0], marks ('slipped' | 'caught' | 'short'), caught, caughtAt, reachedAt, x (where it stopped),
 * score, grade }. PERFECT when it reached the hand before the limit and before he caught it; caught or short of the
 * hand is a MISS (a practice round never grades below GOOD). A teleport (a jump, or faster than the felt) is the
 * worst grade, fault 'malformed'; samples after the limit do not count.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const path = clean.path.filter((p) => p[0] <= params.limitMs);
  if (pathFault(params, path)) return worstGrade('malformed');
  const reach = reachedAt(params, path);
  const caught = caughtAt(params, path, reach ?? params.limitMs);
  const slipped = reach !== null && caught === null;
  const mark = slipped ? 'slipped' : caught !== null ? 'caught' : 'short';
  const score = slipped ? 1 : 0;
  return {
    ok: true, parts: [score], marks: [mark], caught: mark === 'caught', caughtAt: mark === 'caught' ? caught : null,
    reachedAt: slipped ? Math.round(reach) : null, x: Math.round(xAt(path, params.limitMs) * 10) / 10,
    score, grade: bandGrade(score, BANDS, { practice: params.practice })
  };
}

/**
 * A path that reaches the hand as early as possible without being caught (tests, bots, the stage's demo): full speed
 * whenever he looks away, still from the moment he turns, a sample every 50 ms while it moves.
 */
function ideal(params) {
  const path = [];
  // Samples keep the 30 ms gap by waiting for it: a later sample only ever makes a move look slower.
  const push = (pt, px) => {
    const last = path[path.length - 1];
    path.push([Math.round(last ? Math.max(pt, last[0] + GUARD.minGapMs) : pt), Math.round(px * 1000) / 1000]);
  };
  const windows = [];
  let from = 0;
  for (const w of params.watches) {
    windows.push([from, w.a]);
    from = w.b;
  }
  windows.push([from, params.limitMs]);
  let x = 0;
  for (const [a, b] of windows) {
    if (x >= params.track) break;
    if (path.length) push(a, x); // still until the moment he looks away again
    let t = a;
    while (t < b && x < params.track) {
      const left = Math.min(b - t, (params.track - x) / params.speed);
      const step = left < 80 ? left : 50; // never leave a sliver too short for the next sample
      t += step;
      x = Math.min(params.track, x + params.speed * step);
      push(t, x);
    }
  }
  return { path };
}

export default Object.freeze({
  id: 'guard',
  bands: BANDS,
  minGapMs: GUARD.minGapMs,
  maxInputs: GUARD.maxSamples,
  gen,
  grade,
  sanitize,
  /** Nobody finishes sooner than the felt lets the envelope reach the hand, or than the guard can first catch it. */
  floorMs: (params) => {
    const cross = Math.max(0, Math.floor(params.track / params.speed) - 100);
    return params.practice || !params.watches.length ? cross : Math.min(cross, params.watches[0].a + params.graceMs);
  },
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.path.map((p) => p[0]),
  count: (inputs) => inputs.path.length,
  ideal
});
