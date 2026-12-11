// MONTE (docs/plays/README.md §7, docs/plays/tips.md): three cards on a crate, the red queen shown face up, then
// turned and shuffled; tap the card she is under. Three levels (the first round, then a double, then a second double),
// each with more swaps in less time. Pure and public: the server grades with it, the stage draws and pre-grades with the
// same functions. The queen's place follows from the public params, as it does for a sharp eye at a real table: the
// game is honest, and the skill is keeping track.
//
// Input: { pick: 0..2, at } (offsets from GO), one tap on a slot (0 left, 1 middle, 2 right), no earlier than 150 ms
// after the shuffle ends and within 4 s of it. No pick at all is a loss.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, isTime, worstGrade } from './core.js';

export const MONTE = Object.freeze({
  slots: 3,
  showMs: 700, // the queen face up after GO
  flipMs: 300, // the cards turn face down
  // per level: [fewest swaps, most swaps, shuffle ms]
  levels: Object.freeze([Object.freeze([5, 8, 3000]), Object.freeze([7, 10, 2600]), Object.freeze([9, 12, 2200])]),
  moveShare: 0.86, // of each swap's slot in the shuffle, the part the two cards are moving
  openAfterMs: 150, // the pick opens this long after the shuffle ends
  pickMs: 4000, // and stays open this long after it ends
  practice: Object.freeze({ slow: 1.3 }), // the first round of the engine: a 1.3× slower shuffle
  maxSlow: 1.5 // opts.slow (a Dealer at the table) is held to this
});
const PAIRS = Object.freeze([[0, 1], [0, 2], [1, 2]]);
/** One pick: the queen is PERFECT, anything else is a MISS (there is no GOOD at a monte table). */
const BANDS = Object.freeze({ perfect: 1, good: 1 });

/**
 * Which card sits in each slot after the first `k` swaps (all of them by default): an array of three card ids, where
 * card 0 is the queen and cards 1 and 2 are the black ones.
 */
export function slotsAfter(params, k = Infinity) {
  const cards = [1, 2];
  const order = [0, 1, 2].map((slot) => (slot === params.start ? 0 : cards.shift()));
  const n = Math.min(params.swaps.length, Math.max(0, k));
  for (let i = 0; i < n; i++) {
    const { a, b } = params.swaps[i];
    [order[a], order[b]] = [order[b], order[a]];
  }
  return order;
}

/** The slot the queen ends up in. */
export const queenSlot = (params) => slotsAfter(params).indexOf(0);

/**
 * Where each card is `t` ms after GO, for drawing: { at: [x of card 0, 1, 2] in slots (0..2, fractional mid-swap),
 * lift: [-1..1, the arc of a moving card: one goes over, the other under], swap: index of the swap in motion or -1 }.
 */
export function cardsAt(params, t) {
  let k = 0;
  while (k < params.swaps.length && t >= params.swaps[k].at + params.swaps[k].ms) k++;
  const order = slotsAfter(params, k);
  const at = [0, 0, 0];
  order.forEach((card, slot) => { at[card] = slot; });
  const lift = [0, 0, 0];
  const s = params.swaps[k];
  if (s && t >= s.at) {
    const p = Math.min(1, Math.max(0, (t - s.at) / s.ms));
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2; // ease in and out
    const ca = order[s.a];
    const cb = order[s.b];
    at[ca] = s.a + (s.b - s.a) * e;
    at[cb] = s.b + (s.a - s.b) * e;
    const arc = Math.sin(Math.PI * p);
    lift[ca] = arc;
    lift[cb] = -arc;
    return { at, lift, swap: k };
  }
  return { at, lift, swap: -1 };
}

/**
 * Params for a seed. opts.level: 0 (the first round), 1 (a double) or 2 (the second double). opts.slow: the shuffle is
 * this much slower (a Dealer at the table: 1.1; held to 1-1.5). opts.practice: a 1.3× slower shuffle. opts.reduced is
 * kept on the params (the stage cross-fades the swaps) and changes no timing.
 * → { v, level, start, showMs, flipMs, shuffleEnd, openAt, limitMs, practice, reduced,
 *     swaps: [{ a, b: the two slots, at: ms after GO, ms: moving }] }
 */
function gen(seed, { level = 0, slow = 1, practice = false, reduced = false } = {}) {
  const rng = seededRandom(seed);
  const lv = Math.min(MONTE.levels.length - 1, Math.max(0, Math.floor(level) || 0));
  const [lo, hi, span] = MONTE.levels[lv];
  const pace = Math.min(MONTE.maxSlow, Math.max(1, Number(slow) || 1)) * (practice ? MONTE.practice.slow : 1);
  const shuffle = Math.round(span * pace);
  const n = randInt(rng, lo, hi);
  const start = randInt(rng, 0, MONTE.slots - 1);
  const from = MONTE.showMs + MONTE.flipMs;
  const step = shuffle / n;
  const swaps = [];
  let prev = -1;
  for (let k = 0; k < n; k++) {
    // Never the same pair twice running: the hands keep moving.
    const p = prev < 0 ? randInt(rng, 0, 2) : (prev + 1 + randInt(rng, 0, 1)) % 3;
    prev = p;
    const [a, b] = PAIRS[p];
    swaps.push({ a, b, at: from + Math.round(k * step), ms: Math.round(step * MONTE.moveShare) });
  }
  const shuffleEnd = from + shuffle;
  return {
    v: 1,
    level: lv,
    start,
    showMs: MONTE.showMs,
    flipMs: MONTE.flipMs,
    shuffleEnd,
    openAt: shuffleEnd + MONTE.openAfterMs,
    limitMs: shuffleEnd + MONTE.pickMs,
    practice: !!practice,
    reduced: !!reduced,
    swaps
  };
}

/** Shape check only: {} (no pick) or { pick: 0..2, at: finite ms } (missing inputs = no pick), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return {};
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  if (inputs.pick === undefined && inputs.at === undefined) return {};
  if (!Number.isInteger(inputs.pick) || inputs.pick < 0 || inputs.pick >= MONTE.slots || !isTime(inputs.at)) return null;
  return { pick: inputs.pick, at: inputs.at };
}

/**
 * → { ok, parts: [1 | 0], marks: ['queen' | 'wrong' | 'none'], pick, queen, score, grade }. A pick before the pick
 * opens is the worst grade (fault 'early'); no pick, or one after the limit, is a MISS.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const queen = queenSlot(params);
  if (clean.pick !== undefined && clean.at < params.openAt) return worstGrade('early');
  const picked = clean.pick !== undefined && clean.at <= params.limitMs;
  const right = picked && clean.pick === queen;
  const parts = [right ? 1 : 0];
  const score = roundScore(parts[0]);
  return {
    ok: true,
    parts,
    marks: [!picked ? 'none' : right ? 'queen' : 'wrong'],
    pick: picked ? clean.pick : null,
    queen,
    score,
    grade: bandGrade(score, BANDS, { practice: params.practice })
  };
}

/** The queen, picked the moment the pick opens (tests, bots). */
function ideal(params) {
  return { pick: queenSlot(params), at: params.openAt };
}

export default Object.freeze({
  id: 'monte',
  bands: BANDS,
  minGapMs: 0,
  maxInputs: 1,
  gen,
  grade,
  sanitize,
  /** Nobody picks before the shuffle is over. */
  floorMs: (params) => params.openAt,
  limitMs: (params) => params.limitMs,
  times: (inputs) => (inputs.pick === undefined ? [] : [inputs.at]),
  count: (inputs) => (inputs.pick === undefined ? 0 : 1),
  ideal
});
