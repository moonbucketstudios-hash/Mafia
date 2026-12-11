// HOLD (docs/plays/README.md §7, docs/plays/squeeze.md): press, hold while the take climbs, and let go in time. The
// grader of The Squeeze. Pure and public: the server grades with it, the client rolls the take up with the same curve.
//
// Input: { holdMs }, one whole number of ms from the press to the release (0-3,600); no holdMs at all is "no hold".
// The engine knows only the public side of a round: the curve and the flares the counterpart shows. Where he snaps is
// the kind's secret (server/game/kinds/squeeze.js), so the engine grades the hold itself (how much of the full squeeze
// it reached) and the kind turns that into SQUEEZED, FOLDED or WALKED against its secret.
import { seededRandom, randInt } from './rand.js';
import { bandGrade, roundScore, worstGrade } from './core.js';

export const HOLD = Object.freeze({
  fullMs: 3200, // a hold this long is the whole squeeze
  maxMs: 3600, // the longest hold a finish may report
  cap: 0.2, // the bonus at the full hold: +20% of the take
  exp: 0.8, // bonus = cap × (hold / full)^exp
  flareMs: Object.freeze([300, 2700]), // a dealt flare falls in here (ms into the hold)
  bluffGapMs: 500, // a bluff flare comes at least this long before the real one
  limitMs: 6000 // a drill's window to press and hold (the Squeeze sets its own: 60 s from the collect)
});
const MAX_FLARES = 4;
/** Score bands: the share of the full squeeze the hold reached (a drill has no snap to fear). */
const BANDS = Object.freeze({ perfect: 0.9, good: 0.5 });

/** How much of the full squeeze a hold of `holdMs` reached: (hold / full)^exp, 0..1. */
export function shareAt(params, holdMs) {
  const full = params?.full || HOLD.fullMs;
  const h = Math.max(0, Math.min(full, Number(holdMs) || 0));
  return (h / full) ** (params?.exp ?? HOLD.exp);
}

/** The bonus a hold of `holdMs` is worth, as a fraction of the take: cap × shareAt (0..0.20). */
export const bonusAt = (params, holdMs) => (params?.cap ?? HOLD.cap) * shareAt(params, holdMs);

/** Flare times as the engine keeps them: whole ms inside the full hold, ascending, at most four. */
function cleanFlares(list, full) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => Number.isFinite(t) && t >= 0 && t < full).map((t) => Math.round(t)).sort((a, b) => a - b).slice(0, MAX_FLARES);
}

/**
 * Params for a round. opts.flares: the flares the counterpart shows (the Squeeze deals them on its own rng, with its
 * secret); without them a drill draws a public demo set from the seed (a real flare, and one time in four a bluff
 * before it). opts.limitMs: GO → deadline. opts.practice only softens a drill's grade.
 * → { v, full, max, cap, exp, flares: [ms], limitMs, practice }
 */
function gen(seed, { flares, limitMs, practice = false } = {}) {
  let out = flares;
  if (!Array.isArray(out)) {
    const rng = seededRandom(seed);
    const real = randInt(rng, HOLD.flareMs[0], HOLD.flareMs[1]);
    out = [real];
    if (rng() < 0.25 && real - HOLD.bluffGapMs > HOLD.flareMs[0]) out.unshift(randInt(rng, HOLD.flareMs[0], real - HOLD.bluffGapMs));
  }
  return {
    v: 1, full: HOLD.fullMs, max: HOLD.maxMs, cap: HOLD.cap, exp: HOLD.exp, flares: cleanFlares(out, HOLD.fullMs),
    limitMs: Number.isFinite(limitMs) && limitMs > 0 ? Math.round(limitMs) : HOLD.limitMs, practice: !!practice
  };
}

/** Shape check only: { holdMs } a whole number of ms in 0-3,600, or no hold at all (undefined, or no holdMs). */
function sanitize(inputs) {
  if (inputs === undefined) return { holdMs: null };
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) return null;
  const h = inputs.holdMs;
  if (h === undefined || h === null) return { holdMs: null };
  if (!Number.isInteger(h) || h < 0 || h > HOLD.maxMs) return null;
  return { holdMs: h };
}

/**
 * → { ok, holdMs (or null), full (the hold reached the full squeeze), share, bonus (fraction of the take), parts:
 * [share], marks: ['full' | 'held' | 'none'], score, grade }. No hold scores 0.
 */
function grade(params, inputs) {
  const clean = sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  if (clean.holdMs === null) {
    return { ok: true, holdMs: null, full: false, share: 0, bonus: 0, parts: [0], marks: ['none'], score: 0, grade: bandGrade(0, BANDS, { practice: params.practice }) };
  }
  const h = clean.holdMs;
  const full = h >= (params.full || HOLD.fullMs);
  const share = roundScore(shareAt(params, h));
  return {
    ok: true, holdMs: h, full, share, bonus: roundScore(bonusAt(params, h)), parts: [share], marks: [full ? 'full' : 'held'],
    score: share, grade: bandGrade(share, BANDS, { practice: params.practice })
  };
}

export default Object.freeze({
  id: 'hold',
  bands: BANDS,
  minGapMs: 0,
  maxInputs: 1,
  gen,
  grade,
  sanitize,
  /** A hold can be let go of at once: nothing about the round makes a finish come later. */
  floorMs: () => 0,
  limitMs: (params) => params.limitMs,
  /** The hold's length: it can be no longer than the time since the round was dealt (the future check). */
  times: (inputs) => (inputs.holdMs === null ? [] : [inputs.holdMs]),
  count: (inputs) => (inputs.holdMs === null ? 0 : 1),
  /** The full squeeze, the best a hold can score (a drill has no snap; the Squeeze's secret may still make it a walk). */
  ideal: (params) => ({ holdMs: params.full || HOLD.fullMs })
});
