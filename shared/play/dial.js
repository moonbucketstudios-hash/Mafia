// DIAL (docs/plays/README.md §7, PLAN §3.1): Crack the Dial. A 40-number safe dial (9° a number); the inside man's
// slip gives three numbers. Drag the dial round to each one and lift your finger to set it: dead on is 1.0, one off
// 0.7, two off 0.3. The dial clicks at every number, knocks within one of the one you want and knocks twice on it (the
// cues come from the public params, like everything a round shows). Pure and public: the server grades with it, the
// stage draws and pre-grades with the same functions.
//
// Input: { stops: [{ n: 0..39, at }] }, offsets from GO: stop k sets number k. Sets come at least `setGapMs` apart
// (the timing rules refuse closer ones, so the stage drops a lift that soon); a set after the limit scores 0.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, scaleBands, isTime, worstGrade } from './core.js';

export const DIAL = Object.freeze({
  numbers: 40,
  step: 9, // degrees a number
  sets: 3,
  limitMs: 10000,
  setGapMs: 600,
  travel: Object.freeze([8, 20]), // seeded: each number sits this far round the dial from the one before (the start first)
  tol: Object.freeze([0, 1, 2]), // off by this many numbers or fewer: 1.0, 0.7, 0.3
  near: 1, // the dial knocks within this many numbers of the one you want
  practice: Object.freeze({ widen: 1, slow: 1.3 }) // the first round of the engine: every band a number wider, 1.3× the time
});
const MAX_SETS = DIAL.sets;
const PART = [1, 0.7, 0.3];
const MARK = ['perfect', 'good', 'close'];
/** Score bands for three numbers (fewer scale them down). */
const BANDS = Object.freeze({ perfect: 2.7, good: 1.5 });

/** A number on the dial, wrapped into 0..numbers−1. */
export const wrapNumber = (n, numbers = DIAL.numbers) => ((Math.round(n) % numbers) + numbers) % numbers;

/** How far apart two numbers are, the short way round (0..numbers/2). */
export function dialDist(a, b, numbers = DIAL.numbers) {
  const d = Math.abs(wrapNumber(a, numbers) - wrapNumber(b, numbers));
  return Math.min(d, numbers - d);
}

/**
 * The number under the index for a dial turned `deg` degrees clockwise from 0 (numbers run clockwise round the face,
 * so turning the dial anticlockwise brings the higher ones up to the index, the way a safe dial reads).
 */
export function numberAt(deg, numbers = DIAL.numbers) {
  return wrapNumber(-deg / (360 / numbers), numbers);
}
/** The rotation (degrees clockwise) that puts number n under the index. */
export const angleOf = (n, numbers = DIAL.numbers) => -wrapNumber(n, numbers) * (360 / numbers);

/** The score of number n set for the k-th number of a round: [1 | 0.7 | 0.3 | 0, 'perfect' | 'good' | 'close' | 'miss']. */
export function setScore(params, k, n) {
  const d = dialDist(n, params.targets[k], params.numbers);
  const band = params.tol.findIndex((t) => d <= t);
  return band < 0 ? [0, 'miss'] : [PART[band], MARK[band]];
}

/**
 * Whether lifting the finger with number n up sets the k-th number: only within its last scoring band (two off, three
 * in practice). A lift further off is the thumb letting go to take a new grip, which sets nothing (a dial turns more
 * than a thumb can in one go). The keyboard's Enter still sets any number.
 */
export function liftSets(params, k, n) {
  const target = params.targets[k];
  return target !== undefined && dialDist(n, target, params.numbers) <= params.tol.at(-1);
}

/** What the dial says with number n up while you look for the k-th: 'on' (two knocks), 'near' (one knock) or null. */
export function cueAt(params, k, n) {
  const target = params.targets[k];
  if (target === undefined) return null;
  const d = dialDist(n, target, params.numbers);
  return d === 0 ? 'on' : d <= params.near ? 'near' : null;
}

/**
 * Params for a seed. opts.practice: every scoring band one number wider and 1.3× the time. opts.reduced (the player
 * asked for reduced motion): the same round; the dial only turns when the player turns it, so nothing in it gets
 * slower or narrower. opts.sets: 1-3 (default 3). The same seed gives the same numbers either way.
 * → { v, numbers, step, start, targets: [n], limitMs, setGapMs, tol: [3], near, practice, reduced }
 */
function gen(seed, { practice = false, reduced = false, sets = MAX_SETS } = {}) {
  const rng = seededRandom(seed);
  const n = Math.min(MAX_SETS, Math.max(1, Math.floor(sets) || MAX_SETS));
  const start = randInt(rng, 0, DIAL.numbers - 1);
  const targets = [];
  let at = start;
  for (let k = 0; k < n; k++) {
    const away = randInt(rng, DIAL.travel[0], DIAL.travel[1]);
    at = wrapNumber(at + (rng() < 0.5 ? -away : away));
    targets.push(at);
  }
  const widen = practice ? DIAL.practice.widen : 0;
  return {
    v: 1,
    numbers: DIAL.numbers,
    step: DIAL.step,
    start,
    targets,
    limitMs: Math.round(DIAL.limitMs * (practice ? DIAL.practice.slow : 1)),
    setGapMs: DIAL.setGapMs,
    tol: DIAL.tol.map((t) => t + widen),
    near: DIAL.near,
    practice: !!practice,
    reduced: !!reduced
  };
}

/** Shape check only: { stops: [{ n: whole 0..39, at: finite ms }] } (missing inputs = no stops), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { stops: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const stops = inputs.stops ?? [];
  if (!Array.isArray(stops) || stops.length > 300) return null;
  const ok = (s) => s && typeof s === 'object' && !Array.isArray(s) && Number.isInteger(s.n) && s.n >= 0 && s.n < DIAL.numbers && isTime(s.at);
  if (!stops.every(ok)) return null;
  return { stops: stops.map((s) => ({ n: s.n, at: s.at })) };
}

/**
 * → { ok, parts: [1 | 0.7 | 0.3 | 0 per number], marks ('perfect' | 'good' | 'close' | 'miss'), set: [number set |
 * null], off: [numbers off, signed the short way | null], score, grade }. A number with no set (or one set after the
 * limit) scores 0.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const targets = params.targets;
  if (clean.stops.length > targets.length) return worstGrade('count');
  const parts = [];
  const marks = [];
  const set = [];
  const off = [];
  for (let k = 0; k < targets.length; k++) {
    const s = clean.stops[k];
    if (!s || s.at > params.limitMs) {
      parts.push(0);
      marks.push('miss');
      set.push(null);
      off.push(null);
      continue;
    }
    const [part, mark] = setScore(params, k, s.n);
    parts.push(part);
    marks.push(mark);
    set.push(s.n);
    const raw = wrapNumber(s.n - targets[k], params.numbers);
    off.push(raw > params.numbers / 2 ? raw - params.numbers : raw);
  }
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const grade = bandGrade(score, scaleBands(BANDS, targets.length, MAX_SETS), { practice: params.practice });
  return { ok: true, parts, marks, set, off, score, grade };
}

/** Inputs that set every number dead on, one set-gap apart (tests, bots). */
function ideal(params) {
  return { stops: params.targets.map((n, k) => ({ n, at: (k + 1) * params.setGapMs })) };
}

export default Object.freeze({
  id: 'dial',
  bands: BANDS,
  minGapMs: DIAL.setGapMs,
  maxInputs: MAX_SETS,
  gen,
  grade,
  sanitize,
  /** Nobody sets every number faster than the set gaps allow. */
  floorMs: (params) => Math.max(0, params.targets.length - 1) * params.setGapMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.stops.map((s) => s.at),
  count: (inputs) => inputs.stops.length,
  ideal
});
