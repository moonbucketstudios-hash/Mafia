// NEEDLE (docs/plays/README.md §7): a needle sweeps a 0-1000 track back and forth; tap when it crosses the
// red band. Three stops, each faster and narrower than the last. Pure and public: the server grades with it, the stage
// draws and pre-grades with the same functions.
//
// Input: { taps: [ms] }, offsets from GO. Stop k uses tap k. The needle of stop 0 starts moving at GO; after each tap it
// restarts from its own seeded phase `restartMs` later, so a tap during that pause is impossible (the stage drops it).
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, scaleBands, isTime, worstGrade } from './core.js';

export const NEEDLE = Object.freeze({
  track: 1000,
  sweepMs: Object.freeze([1100, 900, 750]), // one full back-and-forth, stop by stop
  halfWidth: Object.freeze([90, 70, 50]), // band half-widths: 18%, 14% and 10% of the track
  centre: Object.freeze([250, 750]), // seeded band centres
  restartMs: 600,
  limitMs: 6000,
  core: 0.35, // |d| ≤ 0.35 × half-width = 1.0; inside the band = 0.7
  close: 60, // within this many units of the band = 0.3 ("close"); else 0
  practice: Object.freeze({ band: 1.5, sweep: 1.3 }), // the first round of the engine: wider bands, slower sweep
  // A player who asks for reduced motion: the sweep is this much slower and the limit this much longer, and the bands
  // and the close margin are this much narrower, so every window lasts as many ms as in the normal round. The needle
  // moves slower on screen, never easier in time: reduced motion is not a difficulty switch.
  reduced: 1.4
});
const MAX_STOPS = 3;
/** Score bands for three stops (fewer stops scale them down). */
const BANDS = Object.freeze({ perfect: 2.7, good: 1.5 });

/** Needle position (0..track) `ms` after a stop's needle started moving. A triangle wave: up, then back down. */
export function needleAt(stop, ms) {
  const u = stop.ph + Math.max(0, ms) / stop.p;
  const f = u - Math.floor(u);
  return NEEDLE.track * (f < 0.5 ? 2 * f : 2 - 2 * f);
}

/** A round's close margin (track units): params.close, or the default for params dealt before it was there. */
export const closeOf = (params) => (Number.isFinite(params?.close) ? params.close : NEEDLE.close);

/** The score of one stop with the needle at `pos`: 1 / 0.7 / 0.3 / 0, and its mark. `close`: closeOf(params). */
export function stopScore(stop, pos, close = NEEDLE.close) {
  const d = Math.abs(pos - stop.c);
  if (d <= NEEDLE.core * stop.w) return [1, 'perfect'];
  if (d <= stop.w) return [0.7, 'good'];
  if (d <= stop.w + close) return [0.3, 'close'];
  return [0, 'miss'];
}
const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Params for a seed. opts.practice: 1.5× bands and a 1.3× slower sweep. opts.reduced (the player asked for reduced
 * motion): a 1.4× slower sweep, on top of practice, and a 1.4× longer limit, with the bands and the close margin 1.4×
 * narrower, so each window (perfect, good, close) lasts the same number of ms as in the normal round. opts.stops: 1-3
 * (default 3). The same seed gives the same centres and phases either way.
 * → { v, track, restartMs, limitMs, close, practice, reduced,
 *     stops: [{ c: band centre, w: half-width, p: sweep ms, ph: phase 0..1 }] }
 */
function gen(seed, { practice = false, reduced = false, stops = MAX_STOPS } = {}) {
  const rng = seededRandom(seed);
  const n = Math.min(MAX_STOPS, Math.max(1, Math.floor(stops) || MAX_STOPS));
  const pace = reduced ? NEEDLE.reduced : 1;
  const slow = (practice ? NEEDLE.practice.sweep : 1) * pace;
  const out = [];
  for (let k = 0; k < n; k++) {
    out.push({
      c: randInt(rng, NEEDLE.centre[0], NEEDLE.centre[1]),
      w: round2((NEEDLE.halfWidth[k] * (practice ? NEEDLE.practice.band : 1)) / pace),
      p: Math.round(NEEDLE.sweepMs[k] * slow),
      ph: randInt(rng, 0, 999) / 1000
    });
  }
  return {
    v: 1,
    track: NEEDLE.track,
    restartMs: NEEDLE.restartMs,
    limitMs: Math.round(NEEDLE.limitMs * pace),
    close: round2(NEEDLE.close / pace),
    practice: !!practice,
    reduced: !!reduced,
    stops: out
  };
}

/** Shape check only: { taps: [finite ms] } (missing inputs = no taps), else null. */
function sanitize(inputs) {
  if (inputs === undefined) return { taps: [] };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const taps = inputs.taps ?? [];
  if (!Array.isArray(taps) || taps.length > 300 || !taps.every(isTime)) return null;
  return { taps: [...taps] };
}

/**
 * → { ok, parts: [1 | 0.7 | 0.3 | 0 per stop], marks, pos: [needle position at each tap | null], score, grade }.
 * A stop with no tap (or one after the limit) scores 0. A tap before GO or during a restart pause is malformed.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const stops = params.stops;
  if (clean.taps.length > stops.length) return worstGrade('count');
  const parts = [];
  const marks = [];
  const pos = [];
  const close = closeOf(params);
  let from = 0;
  for (let k = 0; k < stops.length; k++) {
    const t = clean.taps[k];
    if (t === undefined || t > params.limitMs) {
      parts.push(0);
      marks.push('miss');
      pos.push(null);
      continue;
    }
    if (t < from) return worstGrade('gap');
    const p = needleAt(stops[k], t - from);
    const [part, mark] = stopScore(stops[k], p, close);
    parts.push(part);
    marks.push(mark);
    pos.push(Math.round(p));
    from = t + params.restartMs;
  }
  const score = roundScore(parts.reduce((a, b) => a + b, 0));
  const grade = bandGrade(score, scaleBands(BANDS, stops.length, MAX_STOPS), { practice: params.practice });
  return { ok: true, parts, marks, pos, score, grade };
}

/** Inputs that hit the centre of every band as early as possible (tests, bots, the stage's ghost-finger demo). */
function ideal(params) {
  const taps = [];
  let from = 0;
  for (const stop of params.stops) {
    const up = stop.c / (2 * NEEDLE.track); // phase on the way up where the needle is on the centre
    const wait = Math.min(...[up, 1 - up].map((f) => ((((f - stop.ph) % 1) + 1) % 1) * stop.p));
    const t = Math.round(from + wait);
    taps.push(t);
    from = t + params.restartMs;
  }
  return { taps };
}

export default Object.freeze({
  id: 'needle',
  bands: BANDS,
  minGapMs: NEEDLE.restartMs,
  maxInputs: MAX_STOPS,
  gen,
  grade,
  sanitize,
  /** Nobody makes all the stops faster than the restart pauses allow. */
  floorMs: (params) => Math.max(0, params.stops.length - 1) * params.restartMs,
  limitMs: (params) => params.limitMs,
  times: (inputs) => inputs.taps,
  count: (inputs) => inputs.taps.length,
  ideal
});
