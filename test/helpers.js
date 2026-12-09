// Shared test helpers (not a test file itself).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seededRandom } from '../server/game/rng.js';
import { createPlayerState } from '../server/game/engine.js';

export const T0 = Date.UTC(2026, 0, 1, 12, 0, 0);
export const MIN = 60_000;
export const HOUR = 3_600_000;

/** An rng that returns the scripted values first, then falls back to a seeded stream. */
export function scripted(values, seed = 7) {
  const queue = [...values];
  const fallback = seededRandom(seed);
  const rng = () => (queue.length ? queue.shift() : fallback());
  rng.remaining = () => queue.length;
  return rng;
}

/** A fresh player state at T0 (deterministic). */
export function newState(overrides = {}, { now = T0, seed = 1 } = {}) {
  const { state } = createPlayerState({ name: 'Test Boss', avatar: { seed: 5, gender: 'm' }, now, rng: seededRandom(seed) });
  return Object.assign(state, overrides);
}

let memberSeq = 1000;
/** A crew member literal. */
export function member(role, extra = {}) {
  memberSeq += 1;
  return {
    id: `m${memberSeq}`, name: `Pat Tester${memberSeq}`, nick: null, gender: 'm', seed: memberSeq, role, level: 1, xp: 0,
    skill: 50, loyalty: 70, invested: 1000, hiredAt: T0, runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1, ...extra
  };
}

export function tempDir(prefix = 'rl-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
