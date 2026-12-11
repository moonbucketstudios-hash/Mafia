// SCAN (docs/plays/README.md, SCAN): night, through binoculars, across the street at a tenement facade of twelve lit
// windows (3 across, 4 floors), bigger than the view: drag to look around it, then steady the sights on his window and
// hold Mark him while the glasses drift in your hands. The rat is a
// man on the telephone (the receiver, its cord), his notes on the sill, eyes down on the unmarked car at the curb. The
// other windows hold ordinary lives: an old man and his paper, a woman ironing, a man shaving, a couple dancing,
// washing on a line, a cat on the sill, a dark window; and, after the first round, two that share one of his tells (a
// man on the phone to his bookie, a man at his crossword with a pencil): the read takes two tells, never colour alone.
// Pure and public: the server grades with it, the stage draws and pre-grades with the same functions.
//
// Input: { taps: [[t, w], …] }: a mark on window w (0-11, row by row from the top floor's left) at t ms from GO, in
// time order: the moment a steadied hold on that window was taken (the stage holds holdMs on one window first; par
// allows for it). The glasses come into focus over the first minMs: a mark before that is a guess and counts as a
// wrong window. Marking him ends the round; so does a second wrong window (he saw the glasses).
import { seededRandom, randInt } from './rand.js';
import { bandGrade, isTime, worstGrade } from './core.js';

export const SCAN = Object.freeze({
  cols: 3,
  rows: 4,
  minMs: 500, // the glasses come into focus: no mark counts before this
  holdMs: 450, // a mark is a steadied hold: the sights on one window this long (the stage's rule; never graded)
  parMs: 2500, // a PERFECT read: his window within parMs + parStepMs × how many windows he is from where the glasses open
  parStepMs: 450,
  startDist: 2, // the glasses never open closer to him than this many windows (rows + columns)
  limitMs: 6500,
  minGapMs: 100,
  wrongMax: 1, // one wrong window is forgiven (GOOD at best); the next is a MISS
  cold: 0.25, // the share of windows lit cold (a bare bulb) rather than warm
  practice: Object.freeze({ par: 1.4, limit: 1.35 }) // the first read: no lookalikes, more time
});

/** The windows' scenes: the rat, the two lookalikes (one tell each), and seven ordinary lives. */
export const SCAN_SCENES = Object.freeze(['rat', 'phone', 'notes', 'paper', 'iron', 'shave', 'dance', 'laundry', 'cat', 'dark']);
const DECOYS = Object.freeze(['phone', 'notes']);
const ORDINARY = Object.freeze(['paper', 'iron', 'shave', 'dance', 'laundry', 'cat', 'dark']);

/** Every word the read shows on its art and pad (test/play-lift-scan.test.js runs them through copyCheck). */
export const SCAN_UI = Object.freeze({
  hint: 'Find the man on the phone, notes on the sill, eyes on the car. Hold to mark him',
  short: 'On the phone, notes on the sill, eyes on the car',
  label: 'The rat',
  mark: 'Mark him',
  hold: 'Hold to mark',
  aim: 'Sights on a window',
  steady: 'Steady',
  focus: 'Focusing',
  quick: 'Quick read',
  slow: 'Take your time',
  found: 'That is him',
  wrong: 'Wrong window',
  burned: 'He saw the glasses',
  missed: 'Lost him',
  street: 'Delancey St.',
  keys: 'Drag or arrows to look · hold Enter to mark',
  demo: 'Drag to look around',
  // what a wrong window was, said as it is marked
  captions: Object.freeze({
    phone: 'On the phone to his bookie',
    notes: 'Just the crossword',
    paper: 'An old man and his paper',
    iron: 'Ironing tomorrow\'s shirts',
    shave: 'A man shaving',
    dance: 'A couple dancing',
    laundry: 'Washing on the line',
    cat: 'Just the cat',
    dark: 'Nobody home'
  })
});

/** The stage's default look per art (play/stage.js LOOKS): a feature's skin can override the title and the hint. */
export const SCAN_LOOKS = Object.freeze({
  tenement: Object.freeze({ title: 'Find the Rat', icon: 'binoculars', hint: SCAN_UI.hint })
});

const BANDS = Object.freeze({ perfect: 1, good: 0.7 });

/** A window's place on the facade: { r: floor from the top, c: column from the left }. */
export const cellOf = (params, w) => ({ r: Math.floor(w / params.cols), c: w % params.cols });
/** How many windows apart two windows are (floors plus columns). */
export function windowDist(params, a, b) {
  const p = cellOf(params, a);
  const q = cellOf(params, b);
  return Math.abs(p.r - q.r) + Math.abs(p.c - q.c);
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
 * Params for a seed. opts.practice: no lookalikes, par ×1.4 and a 1.35× longer limit. opts.reduced: the same layout and
 * times, flagged so the stage pans without a glide, a focus pull or a drift in the hands. opts.label: the stage's word
 * for him (a feature's copy; 'The rat' by default); opts.street: the street sign under the windows.
 * → { v, art, label, street, cols, rows, rat, start (the window the glasses open on), par, minMs, holdMs, limitMs,
 *     wrongMax, practice, reduced, s (art seed), windows: [{ k: scene, l: 'w' warm | 'c' cold | 'd' dark, c: curtain
 *     0-3 }] }
 */
function gen(seed, { practice = false, reduced = false, label, street } = {}) {
  const rng = seededRandom(seed);
  const n = SCAN.cols * SCAN.rows;
  const P = { cols: SCAN.cols };
  const rat = randInt(rng, 0, n - 1);
  const far = [...Array(n).keys()].filter((w) => windowDist(P, w, rat) >= SCAN.startDist);
  const start = far[randInt(rng, 0, far.length - 1)];
  const scenes = Array(n).fill('');
  scenes[rat] = 'rat';
  const free = shuffle(rng, [...Array(n).keys()].filter((w) => w !== rat));
  if (!practice) for (const d of DECOYS) scenes[free.shift()] = d;
  const pool = [...shuffle(rng, ORDINARY), ...shuffle(rng, ORDINARY.filter((k) => k !== 'dark'))];
  for (const w of free) scenes[w] = pool.shift();
  const windows = scenes.map((k) => ({
    k,
    l: k === 'dark' ? 'd' : rng() < SCAN.cold ? 'c' : 'w',
    c: randInt(rng, 0, 3)
  }));
  const k = practice ? SCAN.practice.par : 1;
  return {
    v: 1,
    art: 'tenement',
    label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 16) : SCAN_UI.label,
    street: typeof street === 'string' && street.trim() ? street.trim().slice(0, 20) : SCAN_UI.street,
    cols: SCAN.cols,
    rows: SCAN.rows,
    rat,
    start,
    par: Math.round((SCAN.parMs + SCAN.parStepMs * windowDist(P, start, rat)) * k),
    minMs: SCAN.minMs,
    holdMs: SCAN.holdMs,
    limitMs: Math.round(SCAN.limitMs * (practice ? SCAN.practice.limit : 1)),
    wrongMax: SCAN.wrongMax,
    practice: !!practice,
    reduced: !!reduced,
    s: randInt(rng, 1, 2147483646),
    windows
  };
}

/** Shape check only: { taps: [[t, w], …] } of finite numbers (missing inputs = no marks), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { taps: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const taps = inputs.taps ?? [];
  if (!Array.isArray(taps) || taps.length > 300) return null;
  if (!taps.every((x) => Array.isArray(x) && x.length === 2 && isTime(x[0]) && isTime(x[1]))) return null;
  return { taps: taps.map((x) => [x[0], x[1]]) };
}

/**
 * What one mark is, in order: 'found' (his window, in focus), 'early' (before the glasses focused: a guess, counted as
 * a wrong window) or 'wrong'. The stage calls it for instant feedback, the grade for every tap: one rule for both.
 */
export function markOf(params, t, w) {
  if (t < params.minMs) return 'early';
  return w === params.rat ? 'found' : 'wrong';
}

/**
 * → { ok, parts: [1 | 0.7 | 0], marks: ['perfect' | 'good' | 'burned' | 'missed'], foundAt (ms or null), wrong (how
 * many wrong windows), wild: [the wrong windows], taps (marks that counted), par, score, grade }. His window within
 * par with no wrong one = PERFECT; his window with at most wrongMax wrong ones, or after par = GOOD; a wrong window past
 * that (burned) or no mark on him by the limit (missed) = MISS (a practice round never grades below GOOD). A mark on
 * no window (not a whole number from 0 to 11) is malformed; marks after the limit, or after the one that ended the
 * round, do not count.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const n = params.cols * params.rows;
  if (!clean.taps.every(([, w]) => Number.isInteger(w) && w >= 0 && w < n)) return worstGrade('malformed');
  let foundAt = null;
  let wrong = 0;
  let taps = 0;
  const wild = [];
  for (const [t, w] of clean.taps) {
    if (t > params.limitMs || foundAt !== null || wrong > params.wrongMax) break;
    taps += 1;
    if (markOf(params, t, w) === 'found') foundAt = t;
    else {
      wrong += 1;
      wild.push(w);
    }
  }
  let part = 0;
  let mark;
  if (foundAt !== null && wrong <= params.wrongMax) {
    part = wrong === 0 && foundAt <= params.par ? 1 : 0.7;
    mark = part === 1 ? 'perfect' : 'good';
  } else mark = wrong > params.wrongMax ? 'burned' : 'missed';
  return {
    ok: true,
    parts: [part],
    marks: [mark],
    foundAt: foundAt === null ? null : Math.round(foundAt),
    wrong,
    wild,
    taps,
    par: params.par,
    score: part,
    grade: bandGrade(part, BANDS, { practice: params.practice })
  };
}

/** Inputs that mark him the moment the glasses focus (tests, bots). */
function ideal(params) {
  return { taps: [[params.minMs, params.rat]] };
}

export default Object.freeze({
  id: 'scan',
  bands: BANDS,
  minGapMs: SCAN.minGapMs,
  maxInputs: SCAN.wrongMax + 1, // at most: the forgiven wrong window, then him or the one that burns the read
  arts: Object.freeze(['tenement']),
  gen,
  grade,
  sanitize,
  /** Nobody marks him before the glasses come into focus. */
  floorMs: (params) => params.minMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.taps.map((x) => x[0]),
  count: (inputs) => inputs.taps.length,
  ideal
});
