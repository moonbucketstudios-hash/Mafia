// TEMP (client package P0-C): a stand-in for the server package's shared/play/rand.js, so the dev sandbox can run.
// The seeded PRNG (mulberry32) every play engine draws its public params from (PLAN §4.2).

/** Small, fast, seedable PRNG (mulberry32): () => float in [0, 1). */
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

/** Uniform float in [lo, hi). */
export const between = (rng, lo, hi) => lo + rng() * (hi - lo);

/** Integer in [lo, hi], inclusive. */
export const intBetween = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));

/** Uniform pick from a non-empty array. */
export const pickOf = (rng, list) => list[Math.floor(rng() * list.length) % list.length];
