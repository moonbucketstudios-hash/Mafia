// SORT (docs/plays/README.md §7, PLAN §3.1): six cards, one at a time; swipe right to take a card in, left to turn it
// away. Check the Crates (good iron in, a serial, rust or a cracked stock out) and Work the Door (guests in, the cop,
// the Herald's camera, the Vescari rose and the man on Roxie's list out) are the two decks (shared/play/decks.js).
// Pure and public: the server grades with it, the stage draws and pre-grades with the same functions.
//
// Input: { calls: [{ i, d: 'in' | 'out', at }] }, offsets from GO, in time order: card i's call. Card 0 shows at GO;
// card i shows `gapMs` after card i−1 is decided (its call) or gone (its window ran out), and stays up `windowMs`. A
// call sooner than `earlyMs` after its card showed is wrong (nobody reads a card that fast); a card with no call in
// its window is wrong; a call that names another card than the one up (a duplicate, or one out of order) is wrong. A
// call while no card is up (the beat between two cards) is impossible: the stage drops it, the grade is the worst.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, scaleBands, isTime, worstGrade } from './core.js';
import { SORT_DECKS, DECK_IDS } from './decks.js';

export const SORT = Object.freeze({
  cards: 6,
  windowMs: 1300, // each card is up this long
  gapMs: 250, // the next card shows this long after the last one is decided or gone
  earlyMs: 180, // a call sooner than this after its card showed is wrong (the human floor)
  outs: Object.freeze([2, 4]), // seeded: cards to turn away in a round of six
  practice: Object.freeze({ window: 1.5 }) // the first round of the engine: every card stays up 1.5× as long
});
const MAX_CARDS = SORT.cards;
/** Score bands for six cards: 6 right is PERFECT, 4-5 GOOD (fewer cards scale them down). */
const BANDS = Object.freeze({ perfect: 6, good: 4 });
const WORDS = Object.freeze(['in', 'out']);

/** The right call for a card: 'in' for a card with no tell, 'out' for one with a tell. */
export const truthOf = (card) => (card && card.t ? 'out' : 'in');

/** The deck a round was dealt from (crates for anything unknown). */
export const deckOf = (params) => SORT_DECKS[params?.deck] || SORT_DECKS.crates;

/** When the card after one that showed at `shownAt` shows: `decidedAt` (its call's time) or, with no call, its window's end. */
export function nextShow(params, shownAt, decidedAt = null) {
  return (decidedAt == null ? shownAt + params.windowMs : decidedAt) + params.gapMs;
}

/**
 * The score of one call on card i, which showed at `shownAt`: [1, 'right'] or [0, 'wrong' | 'early' | 'order'].
 * The stage calls it for instant feedback, the grade for every card: one rule for both.
 */
export function callScore(params, i, shownAt, call) {
  if (!call || call.i !== i) return [0, 'order'];
  if (call.at - shownAt < params.earlyMs) return [0, 'early'];
  return call.d === truthOf(params.cards[i]) ? [1, 'right'] : [0, 'wrong'];
}

/** Fisher-Yates on a seeded stream. */
function shuffle(rng, list) {
  const a = list.slice();
  for (let k = a.length - 1; k > 0; k--) {
    const j = randInt(rng, 0, k);
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}

/**
 * Params for a seed. opts.deck: 'crates' (default) or 'door'. opts.practice: every card stays up 1.5× as long.
 * opts.reduced (the player asked for reduced motion): the same round, drawn without the tilt and the fling (the
 * windows are the game's pace, not the art's, so they stay as they are). opts.cards: 1-6 (default 6). The same seed
 * deals the same cards from the same deck either way.
 * → { v, deck, art, windowMs, gapMs, earlyMs, limitMs, practice, reduced,
 *     cards: [{ t: tell id or '' (a card to take in), c: line number, s: art seed, k?: the crate's gun }] }
 */
function gen(seed, { practice = false, reduced = false, deck = 'crates', cards = MAX_CARDS } = {}) {
  const rng = seededRandom(seed);
  const id = Object.hasOwn(SORT_DECKS, deck) ? deck : DECK_IDS[0];
  const D = SORT_DECKS[id];
  const n = Math.min(MAX_CARDS, Math.max(1, Math.floor(cards) || MAX_CARDS));
  const outs = n > 1 ? Math.max(1, Math.min(n - 1, Math.round((randInt(rng, SORT.outs[0], SORT.outs[1]) * n) / MAX_CARDS))) : 0;
  const out = new Set(shuffle(rng, [...Array(n).keys()]).slice(0, outs));
  // Every tell before any repeats, and no line twice in a round.
  const tellIds = Object.keys(D.tells);
  let tells = shuffle(rng, tellIds);
  const lines = { '': shuffle(rng, [...D.good.keys()]) };
  for (const t of tellIds) lines[t] = shuffle(rng, [...D.tells[t].lines.keys()]);
  const used = {};
  const list = [];
  for (let i = 0; i < n; i++) {
    let t = '';
    if (out.has(i)) {
      if (!tells.length) tells = shuffle(rng, tellIds);
      t = tells.shift();
    }
    const k = used[t] ?? 0;
    used[t] = k + 1;
    const c = lines[t][k % lines[t].length];
    const card = { t, c, s: randInt(rng, 1, 2147483646) };
    if (D.items) card.k = D.items[randInt(rng, 0, D.items.length - 1)];
    list.push(card);
  }
  const windowMs = Math.round(SORT.windowMs * (practice ? SORT.practice.window : 1));
  return {
    v: 1,
    deck: id,
    art: id,
    windowMs,
    gapMs: SORT.gapMs,
    earlyMs: SORT.earlyMs,
    limitMs: n * windowMs + (n - 1) * SORT.gapMs,
    practice: !!practice,
    reduced: !!reduced,
    cards: list
  };
}

/** Shape check only: { calls: [{ i: whole number, d: 'in' | 'out', at: finite ms }] } (missing = no calls), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { calls: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const calls = inputs.calls ?? [];
  if (!Array.isArray(calls) || calls.length > 300) return null;
  const ok = (c) => c && typeof c === 'object' && !Array.isArray(c) && Number.isInteger(c.i) && c.i >= 0 && c.i < 100
    && WORDS.includes(c.d) && isTime(c.at);
  if (!calls.every(ok)) return null;
  return { calls: calls.map((c) => ({ i: c.i, d: c.d, at: c.at })) };
}

/**
 * → { ok, parts: [1 | 0 per card], marks ('right' | 'wrong' | 'early' | 'slow' | 'order'), shown: [ms each card
 * showed], score, grade }. Walks the round as the stage plays it: each call goes to the card that is up when it comes;
 * a card with no call in its window is 'slow'. A call while no card is up is the worst grade (fault 'gap').
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const cards = params.cards;
  if (clean.calls.length > cards.length) return worstGrade('count');
  const parts = [];
  const marks = [];
  const shown = [];
  let at = 0;
  let next = 0; // the next call not yet spent
  for (let i = 0; i < cards.length; i++) {
    shown.push(at);
    const call = clean.calls[next];
    if (call && call.at <= at + params.windowMs) {
      if (call.at < at) return worstGrade('gap');
      next += 1;
      const [part, mark] = callScore(params, i, at, call);
      parts.push(part);
      marks.push(mark);
      at = nextShow(params, at, call.at);
    } else {
      parts.push(0);
      marks.push('slow');
      at = nextShow(params, at);
    }
  }
  // Calls left over came after the last card was gone: they win nothing (that card is already 'slow').
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const grade = bandGrade(score, scaleBands(BANDS, cards.length, MAX_CARDS), { practice: params.practice });
  return { ok: true, parts, marks, shown, score, grade };
}

/** Inputs that call every card right, 20 ms past the human floor (tests, bots, the stage's ghost-finger demo). */
function ideal(params) {
  const calls = [];
  let at = 0;
  params.cards.forEach((card, i) => {
    const t = at + params.earlyMs + 20;
    calls.push({ i, d: truthOf(card), at: t });
    at = nextShow(params, at, t);
  });
  return { calls };
}

export default Object.freeze({
  id: 'sort',
  bands: BANDS,
  minGapMs: SORT.gapMs,
  maxInputs: MAX_CARDS,
  decks: DECK_IDS,
  gen,
  grade,
  sanitize,
  /** Nobody gets through every card faster than they can show: a call at the very moment each one does. */
  floorMs: (params) => Math.max(0, params.cards.length - 1) * params.gapMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.calls.map((c) => c.at),
  count: (inputs) => inputs.calls.length,
  ideal
});
