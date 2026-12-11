// TEMP (client package P0-C): a stand-in for the server package's shared/play/pour.js, so the dev sandbox can run.
// POUR (PLAN §3.1): hold to pour powder onto the scale, release early: it drifts on. Two bags. The fill is
// g(t) = a·t^1.6 (t in seconds held), with `a` seeded so the target falls at 0.9-1.6 s of holding; after the release it
// drifts on for a seeded 200-450 ms. Targets from {3.5, 7, 14, 28} g. Error ≤ 1.5% = 1.0, ≤ 4% = 0.7, ≤ 8% = 0.3,
// beyond that or over the line (+15%) = 0, "spilt". The next bag slides in 500 ms after the release. A 9 s limit.
// Practice: 1.5× tolerances.
//
// Inputs: { holds: [[downMs, upMs]] } (ms from GO).
import { seededRandom, between, pickOf } from './rand.js';
import { gradeOf, timesOk, scoreOf } from './core.js';

const K = 1.6;
const TARGETS = [3.5, 7, 14, 28];
const GAP_MS = 500;
const LIMIT_MS = 9000;
const SPILL = 0.15;
const TOL = [[0.015, 1], [0.04, 0.7], [0.08, 0.3]];
const bands = { perfect: 1.8, good: 1.0 };

/** Grams on the pan after holding bag `i` for `ms` (before any drift). */
export function fill(params, i, ms) {
  const b = params.bags[i];
  return b ? b.a * (Math.max(0, ms) / 1000) ** params.k : 0;
}

/** Where bag `i` settles when released after `ms` held: the pour drifts on for the bag's drift. */
export const settle = (params, i, ms) => fill(params, i, ms + (params.bags[i]?.drift || 0));

/** The verdict on bag `i` released after `ms`: { grams, err (signed share of the target), spilt, part }. */
export function verdict(params, i, ms) {
  const b = params.bags[i];
  if (!b) return { grams: 0, err: -1, spilt: false, part: 0 };
  const grams = settle(params, i, ms);
  const err = (grams - b.target) / b.target;
  const spilt = err > SPILL;
  const loose = params.practice ? 1.5 : 1;
  let part = 0;
  if (!spilt) for (const [tol, p] of TOL) if (Math.abs(err) <= tol * loose) { part = p; break; }
  return { grams, err, spilt, part };
}

/** When bag `i` is on the pan (ms from GO), given the holds so far. */
export const bagStart = (params, i, holds) => (i === 0 ? 0 : (holds[i - 1]?.[1] ?? Infinity) + params.gapMs);

export default {
  id: 'pour',
  bands,
  minGapMs: 30,
  maxInputs: 2,
  spill: SPILL,
  gen(seed, { practice = false, bags = 2 } = {}) {
    const rng = seededRandom(seed);
    const n = Math.max(1, Math.min(2, bags | 0));
    return {
      k: K, gapMs: GAP_MS, limitMs: LIMIT_MS, practice: !!practice,
      bags: Array.from({ length: n }, () => {
        const target = pickOf(rng, TARGETS);
        const at = between(rng, 0.9, 1.6);
        return { target, a: Math.round((target / at ** K) * 10000) / 10000, drift: Math.round(between(rng, 200, 450)) };
      })
    };
  },
  fill,
  settle,
  verdict,
  bagStart,
  floorMs: (params) => (params.bags.length - 1) * params.gapMs + params.bags.length * 400,
  limitMs: (params) => params.limitMs,
  sanitize(inputs) {
    const holds = inputs?.holds;
    if (!Array.isArray(holds) || holds.length > 2) return null;
    if (!holds.every((h) => Array.isArray(h) && h.length === 2 && h.every((t) => Number.isFinite(t)))) return null;
    return { holds: holds.map(([d, u]) => [Math.round(d), Math.round(u)]) };
  },
  grade(params, inputs) {
    const holds = inputs?.holds || [];
    const flat = holds.flat();
    const ok = holds.length <= params.bags.length && timesOk(flat, 1) && holds.every((h, i) => h[0] >= bagStart(params, i, holds));
    const parts = params.bags.map((b, i) => {
      const h = holds[i];
      if (!ok || !h || h[1] > params.limitMs) return 0;
      return verdict(params, i, h[1] - h[0]).part;
    });
    const score = scoreOf(parts);
    return { ok, parts, score, grade: gradeOf(score, bands, { practice: params.practice }) };
  }
};
