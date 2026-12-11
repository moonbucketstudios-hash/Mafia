// The parts every play engine shares (docs/plays/README.md): the grade words, band grading, the generic timing rules
// a play's inputs must keep, and the stub that stands in for an engine that is not built yet. Pure and public, like
// everything under shared/: the server grades with these, and the stage uses the same functions for instant feedback.

/** Engines grade in these words; a kind may name them its own way (a tip says CLEAN where Work It says GOOD). */
export const GRADES = Object.freeze(['PERFECT', 'GOOD', 'MISS']);

/** Scores are sums of parts like 0.7 + 1 + 1: compared after rounding, so 2.7 is 2.7 and not 2.6999999999999997. */
export const roundScore = (x) => Math.round(x * 1000) / 1000;

export const isTime = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * The grade for a score: PERFECT at bands.perfect or more, GOOD at bands.good or more, else MISS. A practice round
 * (the first of each engine) never scores below GOOD.
 */
export function bandGrade(score, bands, { practice = false } = {}) {
  const s = roundScore(score);
  const grade = s >= bands.perfect ? 'PERFECT' : s >= bands.good ? 'GOOD' : 'MISS';
  return practice && grade === 'MISS' ? 'GOOD' : grade;
}

/** Score bands for an engine that grades `n` parts, scaled from bands written for `of` parts. */
export function scaleBands(bands, n, of) {
  if (n === of) return bands;
  return { perfect: roundScore((bands.perfect * n) / of), good: roundScore((bands.good * n) / of) };
}

/**
 * The generic timing rules of a play's inputs: at most `maxInputs` inputs; every timestamp finite, ≥ 0, strictly
 * increasing and at least `minGapMs` after the one before; the last one no later than `maxAt` (the server's elapsed
 * time since GO plus a little slack: nothing from the future). Returns null when they hold, else the rule that broke:
 * 'count' | 'time' | 'gap' | 'future'.
 */
export function timingFault(times, count, { minGapMs = 0, maxInputs = Infinity, maxAt = Infinity } = {}) {
  if (!(count <= maxInputs)) return 'count';
  let prev = null;
  for (const t of times) {
    if (!isTime(t) || t < 0) return 'time';
    if (prev !== null && (t <= prev || t - prev < minGapMs)) return 'gap';
    prev = t;
  }
  if (prev !== null && prev > maxAt) return 'future';
  return null;
}

/** The worst grade: what malformed, too-early or impossible inputs get (`fault` says why). */
export function worstGrade(fault) {
  return { ok: false, parts: [], marks: [], score: 0, grade: 'MISS', ...(fault ? { fault } : {}) };
}

/** The last input may be this much later than the elapsed time since GO it is checked against (no inputs from the future). */
export const FUTURE_SLACK_MS = 400;

/**
 * A round's grade from its inputs, `elapsedMs` after GO: the finish checks every play passes (docs/plays/README.md
 * §3, steps 3-5), then the engine's grade. Sooner than the engine's floorMs is the worst grade (fault 'early'); inputs
 * that fail the engine's shape check (or are null) are 'malformed'; inputs that break the timing rules get the rule's
 * fault; else engine.grade(params, inputs). The server runs it with its own elapsed time when a finish arrives, and
 * the stage with its local one, so the instant feedback on the page is the grade the server gives the same inputs.
 */
export function gradeRound(engine, params, inputs, elapsedMs, { slackMs = FUTURE_SLACK_MS } = {}) {
  if (!engine || engine.stub) return worstGrade('engine');
  if (!(elapsedMs >= engine.floorMs(params))) return worstGrade('early');
  const clean = inputs === null ? null : engine.sanitize(inputs);
  if (!clean) return worstGrade('malformed');
  const fault = timingFault(engine.times(clean), engine.count(clean), {
    minGapMs: engine.minGapMs, maxInputs: engine.maxInputs, maxAt: elapsedMs + slackMs
  });
  if (fault) return worstGrade(fault);
  return engine.grade(params, clean);
}

/**
 * An engine that is not built yet (docs/plays/README.md): its package replaces this line in shared/play/index.js.
 * It generates nothing and grades everything as "not open".
 */
export function stubEngine(id) {
  return Object.freeze({
    id,
    stub: true,
    bands: Object.freeze({ perfect: Infinity, good: Infinity }),
    minGapMs: 0,
    maxInputs: 0,
    gen: () => ({ v: 0, open: false }),
    grade: () => worstGrade('not open'),
    floorMs: () => 0,
    limitMs: () => 0,
    sanitize: () => null,
    times: () => [],
    count: () => 0
  });
}
