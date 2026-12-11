// COUNT (docs/plays/README.md §7): counting cash by hand. A target is shown ("THE PRICE $120", "HE OWES $740"); bills
// come off a seeded stack one at a time. Flick a bill up onto the table pile to count it, or left into the gutter when
// it is a fake: no seal, a wrong-size numeral, a smeared border or no thread (drawn shapes, never colour alone). When
// the pile is the target, slap it square. The target is the sum of the first 5-8 good bills, with 0-2 fakes mixed in
// among them (nine bills at most to the target) and 2-3 good bills after them (count one more and you are over). Pure and public: the server grades with
// it, the stage draws and pre-grades with the same functions. The stage's gesture rule (flickOf) is here too, pure, so
// the tests hold what a finger does.
//
// Input: { calls: [[t, 'U' | 'L'], …], at? }, offsets from GO in time order. Call j is bill j's: 'U' counts it onto
// the pile, 'L' tosses it. `at` is the slap (left out: never slapped). Bill 0 is up at GO and each next one the moment
// the last is called; no two inputs (the slap included) come closer than gapMs, the human floor between two flicks.
//
// The grade has three parts: square (the slap lands on the target with no fake in the pile), clean (no good bill
// tossed: one is a slip, half the part) and pace (slapped within the seeded par: slow is half the part). A miss on the
// square takes the other two with it. PERFECT is all three; GOOD a square with one slip or a slow one; a short, an
// over, a fake in the pile or no slap is a MISS.
import { seededRandom, randInt, pick } from './rand.js';
import { bandGrade, roundScore, isTime, worstGrade } from './core.js';

export const COUNT = Object.freeze({
  good: Object.freeze([5, 8]), // seeded: the good bills that make the target
  need: 9, // the most bills to the target, fakes included (two fakes: five to seven good bills), so the par stays under 7 s
  fakes: Object.freeze([0, 1, 1, 2, 2]), // seeded pick: the fakes mixed in among them (one or two in most rounds)
  extra: Object.freeze([2, 3]), // seeded: good bills left on the stack past the target
  gapMs: 120, // the human floor between two inputs (two flicks, or the last flick and the slap)
  leadMs: 900, // par: the first look at the stack and the slap
  beatMs: Object.freeze([520, 600]), // par: seeded, a beat per bill (a real look for the four tells, and a flick)
  fakeMs: 300, // par: a fake takes a second look
  limitMs: 8000, // the limit: 1.4× the par (a careful count of a big stack is slow, never out of time), 8-10 s
  limitPace: 1.4,
  limitMaxMs: 10000,
  practice: Object.freeze({ pace: 1.5, good: Object.freeze([5, 6]), fakes: 1 }) // the engine's first round: 1.5× the par and the limit, a short stack, one fake
});

/**
 * The notes by scale: the feature picks the scale for its job (opts.scale), the art picks one when it does not. The
 * weights say how often each note comes up; a fake is always one of the two biggest (nobody prints a single).
 */
export const COUNT_SCALES = Object.freeze({
  1: Object.freeze({ name: 'street', notes: Object.freeze([1, 5, 10, 20]), weight: Object.freeze([1, 3, 3, 3]) }), // a street deal: $35-$100 in most rounds ($13-$150)
  2: Object.freeze({ name: 'store', notes: Object.freeze([5, 10, 20, 50]), weight: Object.freeze([2, 3, 3, 2]) }), // a register: $60-$200 ($30-$330)
  3: Object.freeze({ name: 'rackets', notes: Object.freeze([10, 20, 50, 100]), weight: Object.freeze([1, 2, 3, 3]) }), // what he owes: $190-$530 ($70-$750)
  4: Object.freeze({ name: 'take', notes: Object.freeze([50, 100, 500]), weight: Object.freeze([1, 3, 2]) }) // the take: $500-$2,350 ($300-$3,600)
});

/** The fakes' tells, by id: what each one is called on the stage (the practice round circles it in pencil). */
export const COUNT_TELLS = Object.freeze({
  seal: 'No seal',
  numeral: 'Wrong numeral',
  border: 'Smeared border',
  thread: 'No thread'
});
export const TELL_IDS = Object.freeze(Object.keys(COUNT_TELLS));

/** The words over the target (params.label): "THE PRICE $120". A feature picks one, else its art does. */
export const COUNT_LABELS = Object.freeze({
  price: 'The price',
  owes: 'He owes',
  take: 'The take',
  tape: 'The tape says',
  cut: 'Your cut'
});

/** Where the slap lands, by label: the hint's last words ("Slap it square on what he owes"). */
export const COUNT_ON = Object.freeze({
  price: 'on the price',
  owes: 'on what he owes',
  take: 'on the take',
  tape: 'on the tape',
  cut: 'on your cut'
});
/** The hint for a round, from its label: a feature that picks the label gets the words to match without a skin hint. */
export const countHint = (label) => `Flick up to count, left to toss a fake. Slap it square ${COUNT_ON[label] || COUNT_ON.price}`;

/**
 * The three looks (params.art): their stage title, medal and hint (public/js/play/stage.js LOOKS), and the label and
 * scale a round on them gets when the feature names none.
 * - roll: a rubber-banded roll in a gloved hand over a bar table (a street deal);
 * - envelope: a fat envelope torn open under a desk lamp (protection, a debt);
 * - register: a cash drawer pulled open, the register's tape (the liquor store).
 */
export const COUNT_ARTS = Object.freeze({
  roll: Object.freeze({ title: 'Count the Roll', icon: 'money-stack', hint: countHint('price'), label: 'price', scale: 1 }),
  envelope: Object.freeze({ title: 'Count the Envelope', icon: 'envelope', hint: countHint('owes'), label: 'owes', scale: 3 }),
  register: Object.freeze({ title: 'Empty the Drawer', icon: 'banknote', hint: countHint('tape'), label: 'tape', scale: 2 })
});
export const ART_IDS = Object.freeze(Object.keys(COUNT_ARTS));
/** The stage's default looks, by art (stage.js LOOKS.count). */
export const COUNT_LOOKS = Object.freeze(Object.fromEntries(ART_IDS.map((id) => [id, Object.freeze({ title: COUNT_ARTS[id].title, icon: COUNT_ARTS[id].icon, hint: COUNT_ARTS[id].hint })])));

/** Every word on the art and the stage's cues (the renderer shows nothing else). */
export const COUNT_WORDS = Object.freeze({
  bank: 'Port Carmine',
  note: 'Reserve Note',
  fakes: 'Fakes', // over the four tells in the pad
  count: 'Count',
  toss: 'Toss',
  square: 'Square',
  swipe: 'Flick up to count · left to toss',
  keys: 'Up / Space count · Left toss · Enter square',
  nose: 'On the nose', // squared, clean, in par
  squared: 'Square', // squared, with a slip or slow
  short: 'Short',
  over: 'Over',
  fake: 'Fake in the stack',
  time: 'Out of time',
  tossed: 'Fake. Tossed.',
  slip: 'That one was good',
  demo: 'Like that',
  early: 'Too early', // a flick, a button or a key before GO (a thumb resting on the bill at GO is fine)
  par: 'Square it before the fuse burns past the brass mark', // the par, marked on the stage's fuse
  noSale: 'No sale', // the register's keys
  total: 'Total',
  stamp: 'Fake' // stamped across a fake that made the pile
});
/** The notes' words ("Twenty" under the portrait). */
export const NOTE_WORDS = Object.freeze({ 1: 'One', 5: 'Five', 10: 'Ten', 20: 'Twenty', 50: 'Fifty', 100: 'One Hundred', 500: 'Five Hundred' });

const MAX_BILLS = COUNT.need + COUNT.extra[1];
/** Score bands: square, clean and pace all full is PERFECT; one of them at half is GOOD. */
const BANDS = Object.freeze({ perfect: 3, good: 2.5 });
const WORDS = Object.freeze(['U', 'L']);

/** The stage's flick: the least travel that flicks a bill, how far a tap may wander (px), and how long a tap lasts (ms). */
export const COUNT_FLICK = Object.freeze({ swipe: 30, slop: 12, tapMs: 300 });

/**
 * The stage's gesture rule (pure, so the tests hold it): what a finger's travel from where it went down does to the
 * bill in the hand. → 'U' (count it), 'L' (toss it) or null (nothing yet). `btn`: the button the finger went down on
 * ('count' | 'toss' | 'square'), or null for the art, the pile or the pad. A finger off the buttons flicks either way.
 * On a button it never turns into the dangerous call it did not choose: SQUARE never flicks (a slap that rolls up is
 * still a slap), TOSS never counts (a press that drifts up is still a toss), and COUNT counts up or tosses on a clear
 * flick left (a thumb that flicks from rest on the big middle button; a toss is the safe call: a good bill tossed is a
 * slip, a fake counted ends the round). A button finger that never flicks acts as its button when it lifts.
 */
export function flickOf({ dx = 0, dy = 0, btn = null } = {}, swipe = COUNT_FLICK.swipe) {
  if (btn === 'square') return null;
  const up = -dy >= swipe && -dy >= Math.abs(dx);
  const left = -dx >= swipe && -dx > Math.abs(dy);
  if (up) return btn === 'toss' ? null : 'U';
  if (left) return 'L';
  return null;
}

/**
 * The stage's fingers, pure (the renderer feeds it pointer events, the tests feed it numbers). Every finger is its own,
 * so a thumb resting on the stage never blocks the other one, and alternating thumbs never lose a flick. Positions in
 * px, times in ms from GO.
 * - down(id, { x, y, t, btn, pile }): a finger lands (btn: the button under it, or null; pile: on the pile).
 * - move(id, { x, y, t }) → null, { flick: 'U' | 'L', t } (the moment it crossed: a thumb set down before GO flicks
 *   when it moves after GO) or { early: true } (it crossed before GO: nothing happens).
 * - up(id, { x, y, t }) → null, { act: 'count' | 'toss' | 'square', t } (a button that never flicked: timed when it
 *   went down, or as it lifts when it went down before GO; a tap on the pile is 'square'), { tap: true } (a plain,
 *   quick tap on the bill: show the way; a thumb that rested and lifts is no tap) or { early: true } (a button let go
 *   before GO).
 * - cancel(id); held(t) → [{ act, t }]: the buttons still down when time runs out, in the order they went down.
 * - rebase(): after any call, every finger still down starts afresh from where it is (no half-flick carries over to
 *   the next bill). `owner`: the finger the bill in the hand rides (the last to move past the slop; never SQUARE).
 */
export function countHands({ swipe = COUNT_FLICK.swipe, slop = COUNT_FLICK.slop, tapMs = COUNT_FLICK.tapMs } = {}) {
  const fingers = new Map();
  let owner = null;
  const from = (f, t) => (f.t0 >= 0 ? f.t0 : t);
  return {
    get owner() { return owner; },
    get size() { return fingers.size; },
    finger: (id) => fingers.get(id) || null,
    down(id, { x, y, t, btn = null, pile = false }) {
      if (fingers.has(id)) return null;
      fingers.set(id, { id, x0: x, y0: y, x, y, t0: t, btn, pile: !btn && !!pile, done: false });
      return null;
    },
    move(id, { x, y, t }) {
      const f = fingers.get(id);
      if (!f) return null;
      f.x = x;
      f.y = y;
      if (f.done) return null;
      const dx = x - f.x0;
      const dy = y - f.y0;
      if (owner !== id && f.btn !== 'square' && Math.hypot(dx, dy) >= slop) owner = id;
      const d = flickOf({ dx, dy, btn: f.btn }, swipe);
      if (!d) return null;
      f.done = true;
      if (owner === id) owner = null;
      return t < 0 ? { early: true } : { flick: d, t };
    },
    up(id, { x, y, t }) {
      const f = fingers.get(id);
      if (!f) return null;
      fingers.delete(id);
      if (owner === id) owner = null;
      if (f.done) return null;
      if (f.btn) return t < 0 ? { early: true } : { act: f.btn, t: from(f, t) };
      if (t < 0 || Math.hypot(x - f.x0, y - f.y0) >= slop) return null;
      if (f.pile) return { act: 'square', t: from(f, t) };
      return t - f.t0 <= tapMs ? { tap: true } : null;
    },
    cancel(id) {
      fingers.delete(id);
      if (owner === id) owner = null;
    },
    held(t) {
      const list = [...fingers.values()].filter((f) => f.btn && !f.done).sort((a, b) => a.t0 - b.t0).map((f) => ({ act: f.btn, t: from(f, t) }));
      fingers.clear();
      owner = null;
      return list;
    },
    rebase() {
      for (const f of fingers.values()) {
        if (f.done) continue;
        f.x0 = f.x;
        f.y0 = f.y;
      }
      owner = null;
    }
  };
}

/** The art a round is drawn with (roll for anything unknown). */
export const artOf = (params) => (Object.hasOwn(COUNT_ARTS, params?.art) ? params.art : ART_IDS[0]);

/** How many bills an honest count calls before the slap: through the last good bill of the target. */
export function squareAt(params) {
  let sum = 0;
  for (let j = 0; j < params.bills.length; j++) {
    const b = params.bills[j];
    if (!b.f) sum += b.d;
    if (sum >= params.target) return j + 1;
  }
  return params.bills.length;
}

/** The limit for a par at the normal pace: 1.4× it, 8-10 s. */
const limitFor = (par) => Math.min(COUNT.limitMaxMs, Math.max(COUNT.limitMs, Math.round(par * COUNT.limitPace)));

/** The par for a count that went through `used` bills: every bill past the honest count adds a beat. */
export const parFor = (params, used) => params.par + Math.max(0, used - squareAt(params)) * params.beat;

/**
 * Walks the calls over the stack, the way the stage plays them: → { pile ($ counted), slips (good bills tossed), end
 * (null, or 'fake' when a fake was counted, 'over' when the pile went past the target: the count stops there), used
 * (bills called), bills (per bill: 'count' | 'toss' (a fake tossed) | 'slip' | 'fake' | 'over') }. A call after the
 * limit (or past the last bill) is not made. The renderer calls it after every flick; the grade on the whole round.
 */
export function countWalk(params, calls, limitMs = params.limitMs) {
  let pile = 0;
  let slips = 0;
  let end = null;
  let used = 0;
  const bills = [];
  for (const [t, d] of calls) {
    if (used >= params.bills.length || t > limitMs) break;
    const b = params.bills[used];
    used += 1;
    if (d === 'U') {
      pile += b.d;
      if (b.f) { bills.push('fake'); end = 'fake'; break; }
      if (pile > params.target) { bills.push('over'); end = 'over'; break; }
      bills.push('count');
    } else if (b.f) bills.push('toss');
    else {
      slips += 1;
      bills.push('slip');
    }
  }
  return { pile, slips, end, used, bills };
}

/** A note from the scale's weights. */
function note(rng, scale) {
  const total = scale.weight.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let k = 0; k < scale.notes.length; k++) {
    r -= scale.weight[k];
    if (r < 0) return scale.notes[k];
  }
  return scale.notes[scale.notes.length - 1];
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
 * Params for a seed. opts.art (or opts.deck, the drill's word for it): 'roll' (default), 'envelope' or 'register'.
 * opts.scale: 1-4 (COUNT_SCALES), else the art's. opts.label: a COUNT_LABELS id, else the art's. The limit is 1.4× the
 * par, 8-10 s. opts.practice: 1.5× the par and the limit, five or six good bills and one fake. opts.reduced (the player asked for reduced motion): the
 * same round, drawn without the flights and the shake (the player sets the pace here, so nothing else changes).
 * → { v, art, label, scale, target, par, beat, gapMs, limitMs, practice, reduced,
 *     bills: [{ d: the note, f: tell id or '' (a good bill), s: art seed }] }
 */
function gen(seed, { practice = false, reduced = false, art, deck, scale, label } = {}) {
  const rng = seededRandom(seed);
  const a = Object.hasOwn(COUNT_ARTS, art) ? art : Object.hasOwn(COUNT_ARTS, deck) ? deck : ART_IDS[0];
  const tier = Object.hasOwn(COUNT_SCALES, String(scale)) && Number.isInteger(scale) ? scale : COUNT_ARTS[a].scale;
  const S = COUNT_SCALES[tier];
  const lbl = typeof label === 'string' && Object.hasOwn(COUNT_LABELS, label) ? label : COUNT_ARTS[a].label;
  const P = COUNT.practice;
  const fakeN = practice ? P.fakes : pick(rng, COUNT.fakes);
  const goodN = practice ? randInt(rng, P.good[0], P.good[1]) : randInt(rng, COUNT.good[0], Math.min(COUNT.good[1], COUNT.need - fakeN));
  const extraN = randInt(rng, COUNT.extra[0], COUNT.extra[1]);
  const goods = Array.from({ length: goodN }, () => note(rng, S));
  const need = goodN + fakeN;
  // The fakes sit among the good bills, never last: the bill that makes the target is a good one.
  const fakeAt = new Set(shuffle(rng, [...Array(need - 1).keys()]).slice(0, fakeN));
  const tells = shuffle(rng, TELL_IDS);
  const big = S.notes.slice(-2);
  const bills = [];
  let g = 0;
  for (let j = 0; j < need; j++) {
    if (fakeAt.has(j)) bills.push({ d: pick(rng, big), f: tells[bills.filter((b) => b.f).length % tells.length], s: 0 });
    else bills.push({ d: goods[g++], f: '', s: 0 });
  }
  // Past the target: good bills of the notes already in the count, so a good bill tossed can still be made up.
  for (let k = 0; k < extraN; k++) bills.push({ d: pick(rng, goods), f: '', s: 0 });
  for (const b of bills) b.s = randInt(rng, 1, 2147483646);
  const beat = randInt(rng, COUNT.beatMs[0], COUNT.beatMs[1]);
  const pace = practice ? P.pace : 1;
  const target = goods.reduce((x, y) => x + y, 0);
  const par = COUNT.leadMs + need * beat + fakeN * COUNT.fakeMs;
  return {
    v: 1,
    art: a,
    label: lbl,
    scale: tier,
    target,
    par: Math.round(par * pace),
    beat: Math.round(beat * pace),
    gapMs: COUNT.gapMs,
    limitMs: Math.round(limitFor(par) * pace),
    practice: !!practice,
    reduced: !!reduced,
    bills
  };
}

/** Shape check only: { calls: [[finite ms, 'U' | 'L']], at?: finite ms } (missing = no input), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { calls: [], at: null };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const calls = inputs.calls ?? [];
  if (!Array.isArray(calls) || calls.length > 300) return null;
  if (!calls.every((c) => Array.isArray(c) && c.length === 2 && isTime(c[0]) && WORDS.includes(c[1]))) return null;
  const at = inputs.at ?? null;
  if (at !== null && !isTime(at)) return null;
  return { calls: calls.map((c) => [c[0], c[1]]), at };
}

/**
 * → { ok, parts: [square, clean, pace], marks: [the count's end: 'square' | 'short' | 'over' | 'fake' | 'time', 'clean'
 * | 'slip' | 'slips' | 'none', 'fast' | 'slow' | 'none'], score, grade, pile, target, slips, at (the slap, or null),
 * par, bills (countWalk's per bill) }. 'time': the pile was on the target, but never slapped. A call or slap before 0,
 * out of order, or a call after the slap is the worst grade (fault 'time' or 'gap'); one after the limit is not made.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const { calls, at } = clean;
  if (calls.length > params.bills.length) return worstGrade('count');
  let prev = -Infinity;
  for (const [t] of calls) {
    if (t < 0) return worstGrade('time');
    if (t <= prev) return worstGrade('gap');
    prev = t;
  }
  if (at !== null && at < 0) return worstGrade('time');
  if (at !== null && at <= prev) return worstGrade('gap');
  const w = countWalk(params, calls);
  const slap = at !== null && at <= params.limitMs ? at : null;
  const on = w.pile === params.target;
  const end = w.end || (slap === null ? (on ? 'time' : 'short') : on ? 'square' : 'short');
  const sq = end === 'square';
  const par = parFor(params, w.used);
  const fast = sq && slap <= par;
  const parts = sq ? [1, w.slips === 0 ? 1 : w.slips === 1 ? 0.5 : 0, fast ? 1 : 0.5] : [0, 0, 0];
  const marks = [end, sq ? (w.slips === 0 ? 'clean' : w.slips === 1 ? 'slip' : 'slips') : 'none', sq ? (fast ? 'fast' : 'slow') : 'none'];
  const score = roundScore(parts.reduce((x, y) => x + y, 0));
  const g = bandGrade(score, BANDS, { practice: params.practice });
  return { ok: true, parts, marks, score, grade: g, pile: w.pile, target: params.target, slips: w.slips, at: slap, par, bills: w.bills };
}

/** Inputs that square it clean at the human floor (tests, bots): every bill of the honest count gapMs apart, then the slap. */
function ideal(params) {
  const need = squareAt(params);
  const calls = [];
  for (let j = 0; j < need; j++) calls.push([(j + 1) * params.gapMs, params.bills[j].f ? 'L' : 'U']);
  return { calls, at: (need + 1) * params.gapMs };
}

export default Object.freeze({
  id: 'count',
  bands: BANDS,
  minGapMs: COUNT.gapMs,
  maxInputs: MAX_BILLS + 1,
  decks: ART_IDS, // the drill's ref names the art like a deck: count:envelope
  gen,
  grade,
  sanitize,
  /** Nobody squares it faster than a flick a beat for every bill of the honest count, and the slap a beat later. */
  floorMs: (params) => squareAt(params) * params.gapMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => [...inputs.calls.map((c) => c[0]), ...(inputs.at === null ? [] : [inputs.at])],
  count: (inputs) => inputs.calls.length + (inputs.at === null ? 0 : 1),
  ideal
});
