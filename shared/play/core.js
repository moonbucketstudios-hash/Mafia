// TEMP (client package P0-C): a stand-in for the server package's shared/play/core.js, so the dev sandbox can run.
// Timestamp checks and band grading shared by every play engine (PLAN §4.2).

export const GRADES = ['PERFECT', 'GOOD', 'MISS'];

/** 'PERFECT' | 'GOOD' | 'MISS' for a score against { perfect, good }. A practice round never grades below GOOD. */
export function gradeOf(score, bands, { practice = false } = {}) {
  if (score >= bands.perfect) return 'PERFECT';
  if (score >= bands.good || practice) return 'GOOD';
  return 'MISS';
}

/** Finite numbers, ≥ 0, strictly increasing and at least `minGap` apart. */
export function timesOk(list, minGap = 0) {
  let prev = -Infinity;
  for (const t of list) {
    if (!Number.isFinite(t) || t < 0) return false;
    if (prev > -Infinity && t - prev < Math.max(minGap, 1e-9)) return false;
    prev = t;
  }
  return true;
}

/** The sum of the parts, rounded to a tenth of a point (floating error never decides a grade). */
export const scoreOf = (parts) => Math.round(parts.reduce((a, b) => a + b, 0) * 1000) / 1000;
