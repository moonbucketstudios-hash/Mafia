// Seedable randomness shared by the server and the browser (docs/plays/README.md). The play engines turn a play's
// 32-bit seed into its public params with these, so the server and the stage draw the same round from the same seed.
// Pure: no Math.random, no clock. server/game/rng.js re-exports seededRandom, randInt and pick from here.

/** Small, fast, seedable PRNG (mulberry32) for plays, tests and reproducible simulations. */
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
export const mulberry32 = seededRandom;

/** Integer in [min, max], inclusive. */
export function randInt(rng, min, max) {
  if (max < min) [min, max] = [max, min];
  return min + Math.floor(rng() * (max - min + 1));
}

/** Uniform pick from a non-empty array. */
export function pick(rng, list) {
  return list[Math.floor(rng() * list.length) % list.length];
}

/** A play seed: 32 bits drawn from any [0, 1) source (the server's injected rng). */
export function seed32(rng) {
  return Math.floor(rng() * 4294967296) >>> 0;
}
