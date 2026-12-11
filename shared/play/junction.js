// JUNCTION (docs/plays/chase.md, PLAN §3.4): The Getaway's chase. Three street corners, one after the other. At each
// one, partway in, a cruiser's red-white light flashes down the blocked street (one at the first two corners, two at
// the last), and the player swipes to an open exit (left, up or right) inside the window after the light. A turn
// before the light has had a beat (reveal + 150 ms) is a guess and crashes; so does a turn after the window, a turn
// into the lights, and no turn at all. Pure and public: the server grades with it, the stage draws and pre-grades
// with the same functions.
//
// The board is public (the light has to be drawn), so a bot wins every chase it gets: what a chase is worth is bounded
// by the kind (server/game/kinds/chase.js), never by the engine.
//
// Input: { turns: [{ j, d: 'L' | 'U' | 'R', at }] }, offsets from GO, at most one turn per corner, in corner order.
import { seededRandom, randInt, pick } from './rand.js';
import { bandGrade, roundScore, isTime, worstGrade } from './core.js';

export const JUNCTION = Object.freeze({
  legs: 3, // corners
  legMs: 2600, // corner j starts at j × legMs
  practiceLegMs: 3600, // the tutorial's corners are longer: its windows are 1.8× wider
  revealMs: Object.freeze([500, 1200]), // seeded: the light comes this far into a corner
  windowMs: Object.freeze([1000, 850, 700]), // corner by corner: how long after the light a turn still counts
  wheelmanMs: 200, // a Wheelman on the job widens every window
  practice: 1.8, // the tutorial: windows and the light this much longer
  earlyMs: 150, // a turn sooner than this after the light is a guess, and a guess crashes
  lightMs: 350, // how long the light shows
  scannerMs: 100, // … plus this per Police Scanner level
  hintAtMs: 300, // a Wheelman calls a turn this far into each corner
  blocked: Object.freeze([1, 1, 2]), // blocked exits, corner by corner
  dirs: Object.freeze(['L', 'U', 'R'])
});
const MIN_GAP = 40; // two turns closer than this are one swipe read twice
/** Score bands: three clean corners is a getaway, two is a close call. */
const BANDS = Object.freeze({ perfect: 3, good: 2 });

/** The kinds of exit, with the card's icon and the Port Carmine streets each one can be. */
export const EXITS = Object.freeze({
  alley: Object.freeze({ name: 'Alley', icon: 'street-light', streets: Object.freeze(['Marlowe Alley', 'Tanner\'s Row', 'Back of Pell', 'Chandler Lane']) }),
  bridge: Object.freeze({ name: 'Bridge', icon: 'double-street-lights', streets: Object.freeze(['Carmine Bridge', 'Iron Bridge', 'Canal Bridge']) }),
  market: Object.freeze({ name: 'Market', icon: 'shop', streets: Object.freeze(['Fish Market', 'Mulberry Market', 'Union Market']) }),
  tunnel: Object.freeze({ name: 'Tunnel', icon: 'steel-door', streets: Object.freeze(['Harbor Tunnel', 'Ninth Street Tunnel', 'Rail Tunnel']) }),
  docks: Object.freeze({ name: 'Docks', icon: 'harbor-dock', streets: Object.freeze(['Pier Eleven', 'Coal Docks', 'Dock Road']) }),
  overpass: Object.freeze({ name: 'Overpass', icon: 'direction-signs', streets: Object.freeze(['Route 9 Overpass', 'Freight Overpass', 'Bay Overpass']) })
});
const EXIT_IDS = Object.freeze(Object.keys(EXITS));
/** Cross streets for the corner signs ("Ferris & Ninth"). */
export const CROSS_STREETS = Object.freeze(['Ferris', 'Ninth', 'Pell', 'Fourth', 'Mulberry', 'Canal', 'Harbor', 'Union', 'Bishop', 'Front', 'Water', 'Grand']);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number(v)) || 0));

/** `list` in a seeded order (Fisher-Yates on the round's own stream). */
function shuffled(rng, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = randInt(rng, 0, i);
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

/** The exits of a corner nobody is blocking, in L-U-R order. */
export const openDirs = (corner) => JUNCTION.dirs.filter((d) => !corner.blocked.includes(d));

/** The corner a time (ms from GO) falls in: 0..legs-1, clamped. */
export function cornerAt(params, t) {
  const n = params.junctions.length;
  return Math.min(n - 1, Math.max(0, Math.floor(Math.max(0, t) / params.legMs)));
}

/**
 * One corner's turn: [1, 'clean'] or [0, why]. `turn` is { d, at } or undefined. A turn before reveal + earlyMs is a
 * guess ('early'), after reveal + window too slow ('late'), into the lights 'blocked'; no turn 'hesitated'.
 */
export function turnScore(corner, turn, earlyMs = JUNCTION.earlyMs) {
  if (!turn) return [0, 'hesitated'];
  if (turn.at < corner.reveal + earlyMs) return [0, 'early'];
  if (turn.at > corner.reveal + corner.window) return [0, 'late'];
  if (corner.blocked.includes(turn.d)) return [0, 'blocked'];
  return [1, 'clean'];
}

/**
 * Params for a seed. opts.practice (the tutorial chase): windows and the light 1.8× longer, and 3.6 s corners.
 * opts.wheel ({ name, skill 0-100, face, gender }: the best Wheelman on the job) widens every window by 200 ms and calls
 * a turn 300 ms into each corner, right 50% + skill/2 of the time (wrong, the call is a blocked one). opts.scanner (Police
 * Scanner level 0-5) keeps the light up 100 ms longer per level. opts.reduced only marks the round (the stage draws the
 * light as a still outline with a word): the pace is the game's and stays the same, so it is never easier in time.
 * → { v, legMs, earlyMs, lightMs, limitMs, practice, reduced, wheel: { name, face, gender } | null,
 *     junctions: [{ at, reveal, window, sign, exits: [{ d, kind, street }], blocked: [d], hint: { d, at } | null }] }
 * (every time in ms from GO).
 */
function gen(seed, { practice = false, reduced = false, wheel = null, scanner = 0 } = {}) {
  const rng = seededRandom(seed);
  const slow = practice ? JUNCTION.practice : 1;
  const legMs = practice ? JUNCTION.practiceLegMs : JUNCTION.legMs;
  const w = isObj(wheel) ? wheel : null;
  const skill = w ? clampInt(w.skill, 0, 100) : 0;
  const cross = shuffled(rng, CROSS_STREETS);
  let last = [];
  const junctions = [];
  for (let j = 0; j < JUNCTION.legs; j++) {
    const at = j * legMs;
    // Three exits, never the same three kinds twice running.
    const kinds = shuffled(rng, EXIT_IDS.filter((k) => !last.includes(k))).slice(0, 2);
    kinds.push(pick(rng, EXIT_IDS.filter((k) => !kinds.includes(k))));
    last = kinds;
    const order = shuffled(rng, kinds);
    const exits = JUNCTION.dirs.map((d, i) => ({ d, kind: order[i], street: pick(rng, EXITS[order[i]].streets) }));
    const blocked = shuffled(rng, JUNCTION.dirs).slice(0, JUNCTION.blocked[j]).sort((a, b) => JUNCTION.dirs.indexOf(a) - JUNCTION.dirs.indexOf(b));
    const corner = {
      at,
      reveal: at + randInt(rng, JUNCTION.revealMs[0], JUNCTION.revealMs[1]),
      window: Math.round(JUNCTION.windowMs[j] * slow) + (w ? JUNCTION.wheelmanMs : 0),
      sign: `${cross[2 * j]} & ${cross[2 * j + 1]}`,
      exits,
      blocked,
      hint: null
    };
    if (w) {
      const right = rng() < 0.5 + skill / 200;
      corner.hint = { d: pick(rng, right ? openDirs(corner) : blocked), at: at + JUNCTION.hintAtMs };
    }
    junctions.push(corner);
  }
  return {
    v: 1,
    legMs,
    earlyMs: JUNCTION.earlyMs,
    lightMs: Math.round((JUNCTION.lightMs + JUNCTION.scannerMs * clampInt(scanner, 0, 5)) * slow),
    limitMs: JUNCTION.legs * legMs,
    practice: !!practice,
    reduced: !!reduced,
    wheel: w ? { name: String(w.name ?? '').slice(0, 40), face: Number(w.face) || 0, gender: w.gender === 'f' ? 'f' : 'm' } : null,
    junctions
  };
}

/**
 * Shape check only: { turns: [{ j: corner index, d: 'L'|'U'|'R', at: finite ms }] } with the corners strictly
 * increasing (one turn per corner, in order). Missing inputs = no turns. Anything else: null.
 */
function sanitize(inputs) {
  if (inputs === undefined) return { turns: [] };
  if (!isObj(inputs)) return null;
  const turns = inputs.turns ?? [];
  if (!Array.isArray(turns) || turns.length > 300) return null;
  const out = [];
  let prev = -1;
  for (const t of turns) {
    if (!isObj(t) || !Number.isSafeInteger(t.j) || t.j <= prev || !JUNCTION.dirs.includes(t.d) || !isTime(t.at)) return null;
    prev = t.j;
    out.push({ j: t.j, d: t.d, at: t.at });
  }
  return { turns: out };
}

/**
 * → { ok, parts: [1 | 0 per corner], marks: ['clean' | 'early' | 'late' | 'blocked' | 'hesitated'], score, clean (the
 * clean corners), grade }. PERFECT is three clean corners (GOT AWAY), GOOD two (WINGED); the tutorial never grades
 * below GOOD. A turn for a corner the round does not have is malformed.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const corners = params.junctions;
  if (clean.turns.length > corners.length) return worstGrade('count');
  if (clean.turns.some((t) => t.j >= corners.length)) return worstGrade('malformed');
  const parts = [];
  const marks = [];
  corners.forEach((corner, j) => {
    const [part, mark] = turnScore(corner, clean.turns.find((t) => t.j === j), params.earlyMs);
    parts.push(part);
    marks.push(mark);
  });
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  return { ok: true, parts, marks, score, clean: score, grade: bandGrade(score, BANDS, { practice: params.practice }) };
}

/** Clean turns at every corner as early as they count (tests, bots, the stage's demo). */
function ideal(params) {
  return { turns: params.junctions.map((c, j) => ({ j, d: openDirs(c)[0], at: c.reveal + params.earlyMs })) };
}

export default Object.freeze({
  id: 'junction',
  bands: BANDS,
  minGapMs: MIN_GAP,
  maxInputs: JUNCTION.legs,
  gen,
  grade,
  sanitize,
  /** Nobody gets through the last corner before it starts. */
  floorMs: (params) => params.junctions[params.junctions.length - 1].at,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.turns.map((t) => t.at),
  count: (inputs) => inputs.turns.length,
  ideal
});
