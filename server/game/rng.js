// Random number sources. The engine takes any `() => number in [0, 1)` so tests can be deterministic.
import { randomFillSync } from 'node:crypto';

const POOL_WORDS = 512;
const pool = new Uint32Array(POOL_WORDS);
let poolPos = POOL_WORDS;

/** Cryptographically strong uniform float in [0, 1) with 53 bits of precision. */
export function cryptoRandom() {
  if (poolPos + 2 > POOL_WORDS) {
    randomFillSync(pool);
    poolPos = 0;
  }
  const hi = pool[poolPos++] >>> 5; // 27 bits
  const lo = pool[poolPos++] >>> 6; // 26 bits
  return (hi * 67108864 + lo) / 9007199254740992;
}

// The seedable PRNG (mulberry32) and the small helpers live in shared/play/rand.js, where the play engines use them
// in the browser too; re-exported here so every existing import keeps working (mulberry32 is seededRandom by name).
export { seededRandom, mulberry32, randInt, pick } from '../../shared/play/rand.js';

/** Weighted pick: items with weightFn(item) > 0. Returns null for an empty/zero-weight list. */
export function weightedPick(rng, items, weightFn) {
  let total = 0;
  const weights = items.map((it) => {
    const w = Math.max(0, Number(weightFn(it)) || 0);
    total += w;
    return w;
  });
  if (total <= 0) return null;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0 && weights[i] > 0) return items[i];
  }
  for (let i = items.length - 1; i >= 0; i--) if (weights[i] > 0) return items[i];
  return null;
}
