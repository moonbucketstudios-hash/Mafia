// TEMP (client package P0-C): a stand-in for the server package's shared/play/needle.js, so the dev sandbox can run.
// NEEDLE (PLAN §3.1): a hand sweeps a 0-1000 track back and forth; tap when it crosses the red band. Three stops;
// one full back-and-forth takes 1,100, then 900, then 750 ms; band half-widths 90/70/50 around seeded centres in
// 250-750. After each tap the needle restarts from a seeded phase 600 ms later. Per stop: inside 35% of the band 1.0,
// inside the band 0.7, within 60 units of it 0.3, else 0. A 6 s limit. Practice: 1.5× bands, a 1.3× slower sweep;
// reduced motion: a 1.4× slower sweep.
//
// Inputs: { taps: [ms from GO] }.
import { seededRandom, between } from './rand.js';
import { gradeOf, timesOk, scoreOf } from './core.js';

const TRACK = 1000;
const PERIODS = [1100, 900, 750];
const HALF = [90, 70, 50];
const GAP_MS = 600;
const LIMIT_MS = 6000;
const CLOSE = 60;
const bands = { perfect: 2.7, good: 1.5 };

/** Where the hand is (0-1000) `ms` into stop `i` (ms counted from that stop's start). A triangle wave. */
export function pos(params, i, ms) {
  const s = params.stops[i];
  if (!s) return 0;
  const u = (((Math.max(0, ms) / s.period) + s.phase) % 1 + 1) % 1;
  return (u < 0.5 ? u * 2 : (1 - u) * 2) * params.track;
}

/** When stop `i` starts (ms from GO), given the taps so far. */
export const stopStart = (params, i, taps) => (i === 0 ? 0 : (taps[i - 1] ?? Infinity) + params.gapMs);

/** One stop's score for the hand at `x`: 1.0 in the core (35% of the band), 0.7 in the band, 0.3 close, else 0. */
export function part(params, i, x) {
  const s = params.stops[i];
  if (!s) return 0;
  const d = Math.abs(x - s.c);
  if (d <= s.hw * 0.35) return 1;
  if (d <= s.hw) return 0.7;
  if (d <= s.hw + CLOSE) return 0.3;
  return 0;
}

export default {
  id: 'needle',
  bands,
  minGapMs: GAP_MS,
  maxInputs: 3,
  gen(seed, { practice = false, reduced = false, stops = 3 } = {}) {
    const rng = seededRandom(seed);
    const n = Math.max(1, Math.min(3, stops | 0));
    const slow = (practice ? 1.3 : 1) * (reduced ? 1.4 : 1);
    return {
      track: TRACK, gapMs: GAP_MS, limitMs: LIMIT_MS, practice: !!practice,
      stops: Array.from({ length: n }, (_, i) => ({
        c: Math.round(between(rng, 250, 750)),
        hw: Math.round(HALF[i] * (practice ? 1.5 : 1)),
        period: Math.round(PERIODS[i] * slow),
        phase: Math.round(rng() * 1000) / 1000
      }))
    };
  },
  pos,
  part,
  stopStart,
  floorMs: (params) => (params.stops.length - 1) * params.gapMs + 300,
  limitMs: (params) => params.limitMs,
  sanitize(inputs) {
    const taps = inputs?.taps;
    if (!Array.isArray(taps) || taps.length > 3 || !taps.every((t) => Number.isFinite(t))) return null;
    return { taps: taps.map((t) => Math.round(t)) };
  },
  grade(params, inputs) {
    const taps = inputs?.taps || [];
    const ok = timesOk(taps, params.gapMs) && taps.length <= params.stops.length;
    const parts = params.stops.map((s, i) => {
      const t = taps[i];
      if (!ok || t == null || t > params.limitMs) return 0;
      const start = stopStart(params, i, taps);
      return t < start ? 0 : part(params, i, pos(params, i, t - start));
    });
    const score = scoreOf(parts);
    return { ok, parts, score, grade: gradeOf(score, bands, { practice: params.practice }) };
  }
};
