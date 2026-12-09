// Jail terms, shared by busts and raids (engine.js) and dialogue outcomes (events.js).
import { bailCost } from '../../shared/formulas.js';

/**
 * Puts the boss in jail for `seconds` with `bail` set for this charge. Mutates `s`.
 *
 * Overlapping terms: the release time is the later of the two (sentences run concurrently), and the charges stack:
 * the new full bail is what was still owed on the running term (bailCost at `now`) plus the new charge, so a second,
 * smaller bust can never make bail cheaper. The reason shown is the charge that keeps the boss inside longest.
 * stats.jailSeconds only grows by the time actually added to the stay.
 * Returns { until, added } (added = seconds the stay grew by).
 */
export function imposeJail(s, now, seconds, bail, reason) {
  const running = s.jail && s.jail.until > now ? s.jail : null;
  const end = now + Math.max(0, Math.round(seconds)) * 1000;
  const until = Math.max(running ? running.until : 0, end);
  const owed = running ? bailCost(running, now) : 0;
  s.jail = {
    since: now,
    until,
    bail: Math.round(owed + Math.max(0, bail)),
    reason: running && running.until > end ? running.reason : reason
  };
  const added = Math.max(0, Math.round((until - (running ? running.until : now)) / 1000));
  s.stats.jailSeconds = (s.stats.jailSeconds || 0) + added;
  return { until, added };
}
