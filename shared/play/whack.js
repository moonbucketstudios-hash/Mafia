// WHACK (docs/plays/README.md §7, docs/plays/tips.md): a hooded figure pops into one of six tenement windows (a 3×2
// grid, numbered 0-5 left to right, top row first), five times over about six seconds; tap the window he is in while
// he shows. A tap on a window with nobody in it counts −0.5. Pure and public: the server grades with it, the stage draws
// and pre-grades with the same functions.
//
// Input: { hits: [{ w: 0..5, at }] }, offsets from GO, one per tap (at most 8, at least 70 ms apart). Each pop can be
// hit once: a second tap on a pop already hit, a tap on an empty window, a tap before he shows or after he has gone
// is a wild tap.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, scaleBands, isTime, worstGrade } from './core.js';

export const WHACK = Object.freeze({
  windows: 6, // 3 × 2
  cols: 3,
  pops: 5,
  firstMs: Object.freeze([350, 600]), // seeded: the first pop shows this long after GO
  popMs: Object.freeze([450, 700]), // seeded: how long each pop shows
  restMs: Object.freeze([220, 450]), // seeded: the empty beat between two pops
  graceMs: 80, // a tap this soon after he ducks still counts (the duck is on screen that long)
  tailMs: 400, // the round ends this long after the last pop has gone
  wild: 0.5, // what a tap on an empty window costs
  minGapMs: 70,
  maxInputs: 8,
  practice: Object.freeze({ pop: 1.35 }) // the first round of the engine: every pop shows 1.35× longer
});
/** Score bands for five pops: all five = PERFECT, three or more = GOOD (fewer pops scale them down). */
const BANDS = Object.freeze({ perfect: 5, good: 3 });

/** The window (0..5) a pop index is in, and whether a window index is valid. */
const isWindow = (w) => Number.isInteger(w) && w >= 0 && w < WHACK.windows;

/** The pop showing at `t` ms after GO (grace included when `grace`), as its index, or -1. */
export function popAt(params, t, { grace = false } = {}) {
  const g = grace ? (params.graceMs ?? WHACK.graceMs) : 0;
  return params.pops.findIndex((p) => t >= p.at && t <= p.at + p.ms + g);
}

/**
 * Params for a seed. opts.practice: every pop shows 1.35× longer. opts.pops: 1-5 (default 5). opts.reduced is kept on
 * the params (the stage's look) and changes no timing: the pace is the game's, so reduced motion is never easier.
 * → { v, windows, cols, limitMs, graceMs, wild, practice, reduced, pops: [{ w: window, at: ms after GO, ms: shown }] }
 */
function gen(seed, { practice = false, reduced = false, pops = WHACK.pops } = {}) {
  const rng = seededRandom(seed);
  const n = Math.min(WHACK.pops, Math.max(1, Math.floor(pops) || WHACK.pops));
  const slow = practice ? WHACK.practice.pop : 1;
  const out = [];
  let t = randInt(rng, WHACK.firstMs[0], WHACK.firstMs[1]);
  let prev = -1;
  for (let k = 0; k < n; k++) {
    // Never the same window twice in a row: the next one is one of the five others.
    const w = prev < 0 ? randInt(rng, 0, WHACK.windows - 1) : (prev + 1 + randInt(rng, 0, WHACK.windows - 2)) % WHACK.windows;
    const ms = Math.round(randInt(rng, WHACK.popMs[0], WHACK.popMs[1]) * slow);
    out.push({ w, at: t, ms });
    prev = w;
    t += ms + randInt(rng, WHACK.restMs[0], WHACK.restMs[1]);
  }
  const last = out[out.length - 1];
  return {
    v: 1,
    windows: WHACK.windows,
    cols: WHACK.cols,
    limitMs: last.at + last.ms + WHACK.tailMs,
    graceMs: WHACK.graceMs,
    wild: WHACK.wild,
    practice: !!practice,
    reduced: !!reduced,
    pops: out
  };
}

/** Shape check only: { hits: [{ w: 0..5, at: finite ms }] } (missing inputs = no taps), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { hits: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const hits = inputs.hits ?? [];
  if (!Array.isArray(hits) || hits.length > 300) return null;
  if (!hits.every((h) => h && typeof h === 'object' && !Array.isArray(h) && isWindow(h.w) && isTime(h.at))) return null;
  return { hits: hits.map((h) => ({ w: h.w, at: h.at })) };
}

/**
 * → { ok, parts: [1 | 0 per pop, then −0.5 per wild tap], marks: ['hit' | 'miss' per pop], wild, score, grade }.
 * A pop counts once, for the first tap on its window while it shows (or within the grace after it ducks). Every other
 * tap is wild. Taps after the limit count for nothing.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  if (clean.hits.length > WHACK.maxInputs) return worstGrade('count');
  const pops = params.pops;
  const g = params.graceMs ?? WHACK.graceMs;
  const hit = pops.map(() => false);
  let wild = 0;
  for (const h of clean.hits) {
    if (h.at > params.limitMs) continue;
    const k = pops.findIndex((p, i) => !hit[i] && p.w === h.w && h.at >= p.at && h.at <= p.at + p.ms + g);
    if (k >= 0) hit[k] = true;
    else wild += 1;
  }
  const cost = params.wild ?? WHACK.wild;
  const parts = [...hit.map((x) => (x ? 1 : 0)), ...Array.from({ length: wild }, () => -cost)];
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const grade = bandGrade(score, scaleBands(BANDS, pops.length, WHACK.pops), { practice: params.practice });
  return { ok: true, parts, marks: hit.map((x) => (x ? 'hit' : 'miss')), wild, score, grade };
}

/** A tap on every pop a beat after it shows (tests, bots, the stage's demo). */
function ideal(params) {
  return { hits: params.pops.map((p) => ({ w: p.w, at: p.at + Math.min(150, Math.floor(p.ms / 3)) })) };
}

export default Object.freeze({
  id: 'whack',
  bands: BANDS,
  minGapMs: WHACK.minGapMs,
  maxInputs: WHACK.maxInputs,
  gen,
  grade,
  sanitize,
  /** Nobody can have seen every pop before the last one shows. */
  floorMs: (params) => params.pops[params.pops.length - 1].at,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.hits.map((h) => h.at),
  count: (inputs) => inputs.hits.length,
  ideal
});
