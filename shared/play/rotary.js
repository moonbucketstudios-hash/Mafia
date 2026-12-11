// ROTARY (docs/plays/yard.md): one phone call from County, dialled from memory on a rotary phone. A paper slip shows
// the number (the 555 exchange and four seeded digits) for 1.5 s after GO, then it is gone; put a finger in each
// digit's hole and drag it clockwise to the finger stop. Digit n (1-9, and 0 as 10) travels n × 30°, a release past
// 80% of that counts, and the wheel springs back at ten holes a second ((d || 10) × 100 ms) before the next digit can
// start. All seven right connects; one wrong digit is a wrong number. Pure and public: the server grades with it, the
// stage draws and pre-grades with the same functions.
//
// Input: { digits: [{ d: 0..9, at }] }, `at` the release in ms from GO. Each digit comes at least 250 ms (a drag)
// after the slip is gone (the first) or after the wheel is back from the one before (the rest).
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, isTime, worstGrade } from './core.js';

export const ROTARY = Object.freeze({
  exchange: '555',
  length: 7,
  showMs: 1500, // the slip is on the dial this long after GO
  practiceShowMs: 2500, // the first call: longer, and the slip stays pinned on the phone (params.pin)
  stepDeg: 30, // each hole is 30° further from the finger stop than the one before
  countAt: 0.8, // a release past 80% of the travel dials the digit
  returnPerStepMs: 100, // the wheel springs back at ten holes a second
  dragMinMs: 250, // the least a finger takes to pull the next hole round
  limitMs: 25_000,
  practiceLimitMs: 30_000
});
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Holes a digit travels: 1-9, and 0 is 10. */
export const steps = (d) => (d === 0 ? 10 : d);
/** How far (degrees) digit d's hole travels to the finger stop. */
export const travelDeg = (d) => steps(d) * ROTARY.stepDeg;
/** How long the wheel takes to spring back from digit d (ms). */
export const returnMs = (d) => steps(d) * ROTARY.returnPerStepMs;

/**
 * The earliest a digit may be released: 250 ms after the slip is gone for the first one, else 250 ms after the wheel
 * is back from the one before (`prev` = { d, at }).
 */
export const earliestAt = (params, prev) => (prev ? prev.at + returnMs(prev.d) : params.showMs) + (params.dragMinMs ?? ROTARY.dragMinMs);

/** The digit a release dials: d when the wheel turned past 80% of its travel, else null (it springs back, nothing dialled). */
export const dialled = (d, turnedDeg) => (turnedDeg >= travelDeg(d) * ROTARY.countAt - 1e-9 ? d : null);

/**
 * Params for a seed. opts.practice: the slip stays 2.5 s and stays pinned on the phone (pin) for the whole call, with a
 * 30 s limit. → { v, digits: '555' + 4 seeded digits, showMs, pin, stepDeg, countAt, returnPerStepMs, dragMinMs,
 * limitMs, practice }. The pace is the player's, so reduced motion changes nothing.
 */
function gen(seed, { practice = false } = {}) {
  const rng = seededRandom(seed);
  let tail = '';
  for (let k = 0; k < ROTARY.length - ROTARY.exchange.length; k++) tail += String(randInt(rng, 0, 9));
  return {
    v: 1,
    digits: ROTARY.exchange + tail,
    showMs: practice ? ROTARY.practiceShowMs : ROTARY.showMs,
    pin: !!practice,
    stepDeg: ROTARY.stepDeg,
    countAt: ROTARY.countAt,
    returnPerStepMs: ROTARY.returnPerStepMs,
    dragMinMs: ROTARY.dragMinMs,
    limitMs: practice ? ROTARY.practiceLimitMs : ROTARY.limitMs,
    practice: !!practice
  };
}

/** Shape check only: { digits: [{ d: 0..9, at: finite }] } (missing inputs = nothing dialled), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { digits: [] };
  if (!isObj(inputs)) return null;
  const list = inputs.digits ?? [];
  if (!Array.isArray(list) || list.length > 300) return null;
  if (!list.every((x) => isObj(x) && Number.isInteger(x.d) && x.d >= 0 && x.d <= 9 && isTime(x.at))) return null;
  return { digits: list.map((x) => ({ d: x.d, at: x.at })) };
}

const BANDS = Object.freeze({ perfect: ROTARY.length, good: ROTARY.length });

/**
 * → { ok, parts: [1 | 0 per digit of the number], marks ('perfect' | 'wrong' | 'miss'), dialled (the digits as
 * dialled), wrongAt (the first position that is not the number's, or -1), score, grade }. All seven right is PERFECT,
 * anything less a MISS (a practice round never grades below GOOD). A digit missing, or released after the limit,
 * scores 0; one released sooner than the wheel allows (earliestAt) makes the inputs impossible: the worst grade.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const number = String(params.digits);
  if (clean.digits.length > number.length) return worstGrade('count');
  let prev = null;
  for (const x of clean.digits) {
    if (x.at < earliestAt(params, prev)) return worstGrade('gap');
    prev = x;
  }
  const parts = [];
  const marks = [];
  let wrongAt = -1;
  for (let k = 0; k < number.length; k++) {
    const x = clean.digits[k];
    const ok = !!x && x.at <= params.limitMs && x.d === Number(number[k]);
    parts.push(ok ? 1 : 0);
    marks.push(ok ? 'perfect' : x && x.at <= params.limitMs ? 'wrong' : 'miss');
    if (!ok && wrongAt < 0) wrongAt = k;
  }
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const dial = clean.digits.filter((x) => x.at <= params.limitMs).map((x) => x.d).join('');
  return { ok: true, parts, marks, dialled: dial, wrongAt, score, grade: bandGrade(score, BANDS, { practice: params.practice }) };
}

/** The number dialled as early as the wheel allows (tests, bots, the stage's demo). */
function ideal(params) {
  const digits = [];
  let prev = null;
  for (const ch of String(params.digits)) {
    prev = { d: Number(ch), at: earliestAt(params, prev) };
    digits.push(prev);
  }
  return { digits };
}

export default Object.freeze({
  id: 'rotary',
  bands: BANDS,
  minGapMs: ROTARY.returnPerStepMs + ROTARY.dragMinMs, // a 1 springs back in 100 ms, and the next drag takes 250
  maxInputs: ROTARY.length,
  gen,
  grade,
  sanitize,
  /** Nobody dials the whole number faster than the slip and the wheel allow. */
  floorMs: (params) => ideal(params).digits.at(-1)?.at ?? 0,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.digits.map((x) => x.at),
  count: (inputs) => inputs.digits.length,
  ideal
});
