// Small pure helpers shared by every client module.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

/** Escapes any value for safe insertion into HTML text or a quoted attribute. Use it on ALL server text. */
export const esc = (v) => String(v ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);

/** Joins truthy class names. */
export const cls = (...parts) => parts.filter(Boolean).join(' ');

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

export const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Stable small hash of a string → unsigned int (for deterministic picks). */
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed() {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] & 0x7fffffff;
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const isMobile = () => window.matchMedia('(max-width: 759px)').matches;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** "a" / "an" */
export const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

/** Countdown text "4:05" style for short timers, formatDuration style beyond an hour. */
export function clock(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}
