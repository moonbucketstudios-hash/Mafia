// Jail terms, shared by busts and raids (engine.js), dialogue outcomes (events.js) and the plays that change a sentence
// already running: Do Your Time cuts it (docs/plays/yard.md), and The Getaway lengthens it for running and gives a
// bust's time back after a good run (chase.md).
//
// A term is s.jail = { since, until, bail, reason, yard, term }: `bail` is the full bail at `since` (bailCost scales it
// by the share of the stay still to come), `yard` is Do Your Time's count for this sentence (shared/play/yard.js yardOf:
// { call, env, cut, caught, first, long }), and `term` is the sentence's identity (termOf): the `since` of the fresh
// term it began as, kept when another term merges into it, so a play started on one sentence never lands on the next.
// Every change to a running sentence goes through shortenJail, lengthenJail or releaseJailBy, so bail stays
// proportional to the time left and stats.jailSeconds stays the time actually served.
import { bailCost } from '../../shared/formulas.js';
import { YARD, yardOf, freshYard } from '../../shared/play/yard.js';

const round2 = (x) => Math.round(x * 100) / 100;

/**
 * The identity of a sentence: `term` (the `since` of the fresh term it began as, kept through merges), or `since` for a
 * term from before identities. null when there is no term. Bail, a full release or the clock running out end a
 * sentence; the next bust starts a new one, with a new identity.
 */
export const termOf = (j) => (j && typeof j === 'object' ? (Number.isFinite(j.term) ? j.term : Number.isFinite(j.since) ? j.since : null) : null);

/**
 * Puts the boss in jail for `seconds` with `bail` set for this charge. Mutates `s`.
 *
 * Overlapping terms: the release time is the later of the two (sentences run concurrently), and the charges stack:
 * the new full bail is what was still owed on the running term (bailCost at `now`) plus the new charge, so a second,
 * smaller bust can never make bail cheaper. The reason shown is the charge that keeps the boss inside longest.
 * stats.jailSeconds only grows by the time actually added. Do Your Time's count (`yard`) and the sentence's identity
 * (`term`) carry over when a term merges into a running one, so a second bust cannot reset the call or the envelope; a
 * fresh term starts the count at nothing used, takes `now` as its identity, and marks the boss's very first term
 * (`first`: the envelope waits for the second).
 * Returns { until, added } (added = seconds the stay grew by).
 */
export function imposeJail(s, now, seconds, bail, reason) {
  const running = s.jail && s.jail.until > now ? s.jail : null;
  const end = now + Math.max(0, Math.round(seconds)) * 1000;
  const until = Math.max(running ? running.until : 0, end);
  const owed = running ? bailCost(running, now) : 0;
  const yard = running ? yardOf(running) : freshYard({ first: !((s.stats.jailSeconds || 0) > 0) });
  s.jail = {
    since: now,
    until,
    bail: Math.round(owed + Math.max(0, bail)),
    reason: running && running.until > end ? running.reason : reason,
    yard,
    term: running ? termOf(running) : now
  };
  const added = Math.max(0, Math.round((until - (running ? running.until : now)) / 1000));
  s.stats.jailSeconds = (s.stats.jailSeconds || 0) + added;
  return { until, added };
}

/** Milliseconds of the running sentence still to serve at `now` (0 when free). */
export function jailLeft(s, now) {
  return s.jail && s.jail.until > now ? s.jail.until - now : 0;
}

/**
 * Moves the release of the running term to `newUntil` (a cut never sooner than now + `floorMs`, 5 s unless the caller
 * says otherwise; a lengthen goes exactly where it is told): bail scales with the stay, so bailCost at `now` changes by
 * exactly the share of the time left that was cut or added, and stats.jailSeconds by the time itself.
 * → { until, ms, bail }: the new release, and the signed change in the time left (ms) and in what bail costs right now
 * ($). Nothing changes, and all three come back 0, when the boss is not in jail.
 */
function moveRelease(s, now, newUntil, floorMs = YARD.floorMs) {
  const j = s.jail && s.jail.until > now ? s.jail : null;
  if (!j || !Number.isFinite(newUntil)) return { until: j ? j.until : 0, ms: 0, bail: 0 };
  const cutting = newUntil < j.until;
  const target = Math.round(cutting ? Math.max(now + floorMs, newUntil) : newUntil);
  // A term inside its last 5 s is left alone: the floor would only make it longer.
  const until = cutting ? Math.min(j.until, target) : Math.max(j.until, target);
  if (until === j.until) return { until, ms: 0, bail: 0 };
  const before = bailCost(j, now);
  const span = Math.max(1, j.until - j.since);
  j.bail = round2(Math.max(0, j.bail) * Math.max(0, until - j.since) / span);
  const ms = until - j.until;
  j.until = until;
  s.stats.jailSeconds = Math.max(0, (s.stats.jailSeconds || 0) + Math.round(ms / 1000));
  return { until, ms, bail: bailCost(j, now) - before };
}

/**
 * Cuts `frac` (0..1) of the time left on the running sentence: newUntil = max(now + 5 s, now + left × (1 − frac)),
 * and never later than it was. Bail shrinks with it (bail × (newUntil − since) / (until − since), so bailCost at `now`
 * drops by the same share), and stats.jailSeconds by the seconds cut. → { until, ms (≤ 0), bail (≤ 0) }.
 */
export function shortenJail(s, now, frac) {
  const left = jailLeft(s, now);
  const f = Math.min(1, Math.max(0, Number(frac) || 0));
  if (!left || !f) return { until: left ? s.jail.until : 0, ms: 0, bail: 0 };
  return moveRelease(s, now, now + left * (1 - f));
}

/**
 * The mirror image: adds `frac` (≥ 0) of the time left to the running sentence, newUntil = now + left × (1 + frac).
 * Bail grows with it and stats.jailSeconds by the seconds added. → { until, ms (≥ 0), bail (≥ 0) }. Do Your Time's
 * CAUGHT uses it, and The Getaway (chase.md, through lengthenJailBy) for the penalty of running.
 */
export function lengthenJail(s, now, frac) {
  const left = jailLeft(s, now);
  const f = Math.max(0, Number(frac) || 0);
  if (!left || !f) return { until: left ? s.jail.until : 0, ms: 0, bail: 0 };
  return moveRelease(s, now, now + left * (1 + f));
}

/** shortenJail by a length of time (ms) rather than a share: cuts min(ms, time left), down to the 5 s floor. */
export function shortenJailBy(s, now, ms) {
  const left = jailLeft(s, now);
  return shortenJail(s, now, left ? Math.max(0, Number(ms) || 0) / left : 0);
}

/** lengthenJail by a length of time (ms) rather than a share. */
export function lengthenJailBy(s, now, ms) {
  const left = jailLeft(s, now);
  return lengthenJail(s, now, left ? Math.max(0, Number(ms) || 0) / left : 0);
}

/**
 * Gives back `ms` of the running sentence in full (The Getaway: the time a bust and the penalty for running added,
 * after a good run). Unlike shortenJailBy there is no 5 s floor, because this is time that is no longer owed: a give-back
 * that reaches the release lets the boss walk now (s.jail = null). Bail and stats.jailSeconds shrink with it.
 * → { until (0 once free), ms (≤ 0), bail (≤ 0) }.
 */
export function releaseJailBy(s, now, ms) {
  const left = jailLeft(s, now);
  const give = Math.max(0, Number(ms) || 0);
  if (!left || !give) return { until: left ? s.jail.until : 0, ms: 0, bail: 0 };
  if (give < left) return moveRelease(s, now, s.jail.until - give, 0);
  const bail = -bailCost(s.jail, now);
  s.jail = null;
  s.stats.jailSeconds = Math.max(0, (s.stats.jailSeconds || 0) - Math.round(left / 1000));
  return { until: 0, ms: -left, bail };
}
