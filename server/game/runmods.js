// Per-run modifiers in one clamp (docs/plays/README.md §12). A run remembers its planned length; plays that
// move it (Work It's shave today; Crew Calls' pay and risk in Release 2) write run.mods through addRunMod, and
// applyRunMods is the only function that rewrites endsAt from them:
//   endsAt = max(now + 1000, startedAt + planned × (1 − shave)), and never later than before when the mods shorten it
// Shave is always recomputed from the planned time, never subtracted twice. The client needs no formula: it re-reads
// endsAt from the view.
import { clamp } from '../../shared/formulas.js';

/** Upper bounds per run: at most 20% of the planned time shaved, +3 heat and +3 loyalty from its plays. */
export const RUN_MOD_CAPS = Object.freeze({ shave: 0.2, heat: 3, loyalty: 3 });
/** Whatever the mods, a run lasts between these shares of its planned time. */
export const RUN_TIME_FACTOR = Object.freeze([0.75, 1.3]);

export function freshMods() {
  return { shave: 0, heat: 0, loyalty: 0 };
}

/** Work It rounds for a run of this planned length (ms): 0 under 20 s, 1 under 60 s, 2 under 180 s, else 3. */
export function workRounds(plannedMs) {
  const sec = plannedMs / 1000;
  if (!(sec >= 20)) return 0;
  if (sec < 60) return 1;
  if (sec < 180) return 2;
  return 3;
}

/** The new fields of a run just started (engine.startOp): planned ms, empty mods and its Work It rounds. Mutates run. */
export function planRun(run, plannedMs) {
  run.planned = Math.max(0, Math.round(plannedMs));
  run.mods = freshMods();
  run.work = { n: workRounds(run.planned), done: [], lastAt: 0 };
  return run;
}

/**
 * Defaults for a saved run (normalizeState). A run started before plays existed gets its planned time from its own
 * clock and n = 0 Work It rounds. A planned time longer than the run's own clock can account for (its span ÷ its mods'
 * factor: a bad save) is cut back to it, so applyRunMods never reads it as a reason to push the job's end later.
 * Mutates run.
 */
export function normalizeRun(run) {
  const span = Math.max(0, (Number(run.endsAt) || 0) - (Number(run.startedAt) || 0));
  if (!Number.isFinite(run.planned) || run.planned < 0) run.planned = span;
  const m = run.mods && typeof run.mods === 'object' ? run.mods : {};
  run.mods = { ...m };
  for (const [k, cap] of Object.entries(RUN_MOD_CAPS)) run.mods[k] = Number.isFinite(m[k]) ? clamp(m[k], 0, cap) : 0;
  run.planned = Math.min(run.planned, Math.ceil(span / timeFactor(run)));
  const w = run.work && typeof run.work === 'object' ? run.work : {};
  run.work = {
    ...w,
    n: Number.isInteger(w.n) && w.n >= 0 ? Math.min(w.n, 3) : 0,
    done: Array.isArray(w.done) ? w.done.filter((g) => typeof g === 'string').slice(0, 3) : [],
    lastAt: Number.isFinite(w.lastAt) ? w.lastAt : 0
  };
  return run;
}

/**
 * Adds `delta` to one of the run's mods, clamped to [0, cap]. Returns what was actually added (0 once the cap is
 * reached), so the caller applies exactly that much heat or loyalty. Mutates run.
 */
export function addRunMod(run, key, delta) {
  if (!Object.hasOwn(RUN_MOD_CAPS, key)) throw new Error(`addRunMod: unknown mod ${key}`);
  const before = run.mods[key] || 0;
  const after = clamp(before + (Number(delta) || 0), 0, RUN_MOD_CAPS[key]);
  run.mods[key] = Math.round(after * 1e6) / 1e6;
  return run.mods[key] - before;
}

/**
 * The share of its planned time the run lasts with its mods: 1 − shave, the shave held to its cap (a mod written
 * without addRunMod cannot go past it either) and the factor kept inside RUN_TIME_FACTOR.
 */
export function timeFactor(run) {
  const shave = clamp(Number(run.mods?.shave) || 0, 0, RUN_MOD_CAPS.shave);
  return clamp(1 - shave, RUN_TIME_FACTOR[0], RUN_TIME_FACTOR[1]);
}

/**
 * Rewrites run.endsAt from its mods: max(now + 1000, startedAt + planned × timeFactor). A run that has already
 * finished is left alone (a mod never brings a finished job back on the clock), and a clock the mods shorten never
 * ends later than it did (a shave on a job with under a second left does not wind it back to now + 1000). Returns
 * endsAt. Mutates run.
 */
export function applyRunMods(run, now) {
  if (run.endsAt <= now) return run.endsAt;
  const target = Math.round(run.startedAt + run.planned * timeFactor(run));
  run.endsAt = target >= run.endsAt ? target : Math.min(run.endsAt, Math.max(now + 1000, target));
  return run.endsAt;
}
