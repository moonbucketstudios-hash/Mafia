// POUR (docs/plays/README.md §7): hold to pour powder onto the scale, release before the target. The fill
// keeps drifting on for a moment after you let go, so you release early. Two bags. Pure and public: the server grades
// with it, the stage draws and pre-grades with the same functions.
//
// Input: { holds: [[downMs, upMs]] }, offsets from GO, one hold per bag. Bag 0 is on the scale at GO; each next bag
// slides in `gapMs` after the previous release, so a press before it arrives is impossible (the stage ignores it).
//
// Two looks (params.art): the scale (the default: grams of powder) and `rpm`, the same hold read as a running engine on
// a tachometer (Street Tips' Running Engine, Work It's Spark the Wires; public/js/play/engines/pour-rpm.js). The rpm
// reading is a POUR with its own numbers (POUR_RPM, rpmParams): every engine is 8,000 r/min, the bands are a few hundred
// r/min either side of it, and the alarm sits at 9,200.
import { seededRandom, randInt, pick } from './rand.js';
import { bandGrade, roundScore, scaleBands, isTime, worstGrade } from './core.js';

export const POUR = Object.freeze({
  targets: Object.freeze([3.5, 7, 14, 28]), // grams
  exp: 1.6, // fill g(t) = a·t^1.6
  hitMs: Object.freeze([900, 1600]), // seeded: holding this long (with no drift) reaches the target
  driftMs: Object.freeze([200, 450]), // seeded: after release the fill drifts on this long
  gapMs: 500,
  limitMs: 9000,
  tol: Object.freeze([0.015, 0.04, 0.08]), // error within these = 1.0, 0.7, 0.3; beyond = 0
  spill: 0.15, // over the line by more than this: "spilt"
  practice: Object.freeze({ band: 1.5, sweep: 1.3 }) // the first round of the engine: 1.5× tolerances, a 1.3× slower fill
});
/**
 * The running engine (art 'rpm'), in hundreds of r/min: the target, the perfect band and the green band either side of
 * it, the alarm, the seeded drift (ms) after the key comes off, and how much wider an idle Wheelman makes the green.
 */
export const POUR_RPM = Object.freeze({ target: 80, perfect: 3, green: 8, alarm: 92, drift: Object.freeze([150, 300]), wheelman: 2 });
/** The two looks, by art (the stage's LOOKS): their title, medal and hint. */
export const POUR_LOOKS = Object.freeze({
  scale: Object.freeze({ title: 'Bag It', icon: 'powder-bag', hint: 'Hold to pour. It keeps settling after you let go' }),
  rpm: Object.freeze({ title: 'Running Engine', icon: 'car-key', hint: 'Hold the key. Let go in the green, before the alarm' })
});
const MAX_BAGS = 2;
const PART = [1, 0.7, 0.3];
const MARK = ['perfect', 'good', 'close'];
/** Score bands for two bags (one bag scales them down: bandsFor). */
const BANDS = Object.freeze({ perfect: 1.8, good: 1.0 });
/** The bands a round on these params is graded on: one bag (the running engine) gets half the two bags'. */
const bandsFor = (params) => scaleBands(BANDS, params.bags.length, MAX_BAGS);

/** Grams on the scale after `ms` of pouring (drift included by the caller): g × (ms / hit)^exp. */
export function fillAt(bag, ms, exp = POUR.exp) {
  return bag.g * (Math.max(0, ms) / bag.hit) ** exp;
}

/**
 * The rpm reading of POUR params (art 'rpm'): every bag's target is 8,000 r/min (g 80), its drift is moved into
 * POUR_RPM.drift, `tol` is the perfect and the green band (the green ±2 wider with `wheelman`; ×1.5 on a practice
 * round, as the POUR's own bands) and `spill` the alarm. The draws are the scale's: the same seed, the same round.
 */
export function rpmParams(params, { wheelman = false } = {}) {
  const R = POUR_RPM;
  const band = params.practice ? POUR.practice.band : 1;
  const r5 = (x) => Math.round(x * 1e5) / 1e5;
  const perfect = r5((R.perfect / R.target) * band);
  const green = r5(((R.green + (wheelman ? R.wheelman : 0)) / R.target) * band);
  const [d0, d1] = POUR.driftMs;
  const bags = params.bags.map((b) => ({
    ...b,
    g: R.target,
    drift: R.drift[0] + Math.round(((Math.min(d1, Math.max(d0, b.drift)) - d0) * (R.drift[1] - R.drift[0])) / (d1 - d0))
  }));
  return { ...params, art: 'rpm', tol: [perfect, green, green], spill: r5((R.alarm - R.target) / R.target), bags };
}

/**
 * Params for a seed. opts.practice: 1.5× tolerances and a 1.3× slower fill. opts.bags: 1-2 (default 2). opts.art
 * 'rpm': the running engine's reading (rpmParams; opts.wheelman widens its green); any other art is the scale.
 * → { v, exp, gapMs, limitMs, spill, tol: [3], practice, bags: [{ g: target grams, hit: ms to the target, drift: ms }],
 *     art? ('rpm') }
 */
function gen(seed, { practice = false, bags = MAX_BAGS, art, wheelman = false } = {}) {
  const rng = seededRandom(seed);
  const n = Math.min(MAX_BAGS, Math.max(1, Math.floor(bags) || MAX_BAGS));
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      g: pick(rng, POUR.targets),
      hit: Math.round(randInt(rng, POUR.hitMs[0], POUR.hitMs[1]) * (practice ? POUR.practice.sweep : 1)),
      drift: randInt(rng, POUR.driftMs[0], POUR.driftMs[1])
    });
  }
  const tol = POUR.tol.map((t) => Math.round(t * (practice ? POUR.practice.band : 1) * 1e5) / 1e5);
  const params = { v: 1, exp: POUR.exp, gapMs: POUR.gapMs, limitMs: POUR.limitMs, spill: POUR.spill, tol, practice: !!practice, bags: out };
  return art === 'rpm' ? rpmParams(params, { wheelman: wheelman === true }) : params;
}

/** Shape check only: { holds: [[down, up], …] } of finite ms (missing inputs = no holds), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { holds: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const holds = inputs.holds ?? [];
  if (!Array.isArray(holds) || holds.length > 300) return null;
  if (!holds.every((h) => Array.isArray(h) && h.length === 2 && isTime(h[0]) && isTime(h[1]))) return null;
  return { holds: holds.map((h) => [h[0], h[1]]) };
}

/**
 * → { ok, parts: [1 | 0.7 | 0.3 | 0 per bag], marks ('perfect' | 'good' | 'close' | 'miss' | 'spilt'), fills: [grams
 * | null], score, grade }. A bag with no hold (or one pressed after the limit) scores 0; a hold still down at the limit
 * is released there. A press before GO or before the bag slid in, or a release before the press, is malformed.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const bags = params.bags;
  if (clean.holds.length > bags.length) return worstGrade('count');
  const parts = [];
  const marks = [];
  const fills = [];
  let from = 0;
  for (let i = 0; i < bags.length; i++) {
    const h = clean.holds[i];
    if (!h || h[0] > params.limitMs) {
      parts.push(0);
      marks.push('miss');
      fills.push(null);
      continue;
    }
    const [down, up] = h;
    if (down < from || up <= down) return worstGrade('gap');
    const bag = bags[i];
    const fill = fillAt(bag, Math.min(up, params.limitMs) - down + bag.drift, params.exp);
    const err = (fill - bag.g) / bag.g;
    const band = params.tol.findIndex((t) => Math.abs(err) <= t);
    parts.push(band < 0 ? 0 : PART[band]);
    marks.push(band < 0 ? (err > params.spill ? 'spilt' : 'miss') : MARK[band]);
    fills.push(Math.round(fill * 100) / 100);
    from = up + params.gapMs;
  }
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const grade = bandGrade(score, bandsFor(params), { practice: params.practice });
  return { ok: true, parts, marks, fills, score, grade };
}

/** Inputs that land every bag exactly on its target (tests, bots, the stage's ghost-finger demo). */
function ideal(params) {
  const holds = [];
  let from = 0;
  for (const bag of params.bags) {
    const up = from + Math.max(1, bag.hit - bag.drift);
    holds.push([from, up]);
    from = up + params.gapMs;
  }
  return { holds };
}

export default Object.freeze({
  id: 'pour',
  bands: BANDS,
  bandsFor,
  minGapMs: 20,
  maxInputs: MAX_BAGS,
  gen,
  grade,
  sanitize,
  /** Nobody pours every bag faster than the next ones can slide in. */
  floorMs: (params) => Math.max(0, params.bags.length - 1) * params.gapMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.holds.flat(),
  count: (inputs) => inputs.holds.length,
  ideal
});
