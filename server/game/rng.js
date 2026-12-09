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

/** Small, fast, seedable PRNG (mulberry32) for tests and reproducible simulations. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [min, max], inclusive. */
export function randInt(rng, min, max) {
  if (max < min) [min, max] = [max, min];
  return min + Math.floor(rng() * (max - min + 1));
}

/** Uniform pick from a non-empty array. */
export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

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
