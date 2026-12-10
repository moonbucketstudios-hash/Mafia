// RED LEDGER sound effects, synthesized. Every sound is built here sample by sample from real-world acoustics: decaying
// partials (modal synthesis: inharmonic for metal, glass and coins), filtered noise for impacts, paper and air, pitch-
// dropping sine bodies for thumps, and a small Schroeder/Freeverb room. No recordings and no audio files.
//
// Pure and deterministic: no imports, no DOM. The same name, variant and sample rate always give the same samples
// (a seeded noise generator), so node renders and tests exactly what the browser plays (public/js/sfx.js renders a
// sound the first time it is needed and keeps the buffer; scripts/render-sfx.mjs writes them all to WAV).
//
// Levels (docs/DESIGN.md "Sound"): each sound is normalised to its own peak in dBFS, so UI ticks sit far below the
// payout and the bust. The loudest, BUSTED, peaks at -1.2 dBFS; nothing is ever louder than -1 dBFS.

const TAU = Math.PI * 2;

/** Seeded PRNG (mulberry32): uniform in [0, 1). */
export function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seedOf(name, variant) {
  let h = 2166136261;
  const s = `${name}#${variant}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export const dbToGain = (db) => 10 ** (db / 20);

// ───────────────────────────── filters ─────────────────────────────
/** RBJ cookbook biquad. Types: lp, hp, bp (0 dB peak), peak. */
class Biquad {
  constructor(sr) {
    this.sr = sr;
    this.x1 = 0; this.x2 = 0; this.y1 = 0; this.y2 = 0;
  }

  set(type, f, q = 0.707, gainDb = 0) {
    const w = (TAU * Math.min(Math.max(f, 10), this.sr * 0.45)) / this.sr;
    const cs = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    let b0; let b1; let b2; let a0; let a1; let a2;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
    else if (type === 'bp') { b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; }
    else {
      const A = 10 ** (gainDb / 40);
      b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A;
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
    return this;
  }

  tick(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

/**
 * Filters `a` in place. spec: { type, f, q, gain }. `f` may be [from, to]: an exponential sweep over `sweep` seconds
 * (default: the whole array), the coefficients updated every 16 samples.
 */
function filter(a, sr, spec) {
  const bq = new Biquad(sr);
  const { type, q = 0.707, gain = 0 } = spec;
  if (Array.isArray(spec.f)) {
    const [f0, f1] = spec.f;
    const span = Math.max(1, Math.round((spec.sweep ?? a.length / sr) * sr));
    for (let i = 0; i < a.length; i++) {
      if ((i & 15) === 0) bq.set(type, f0 * (f1 / f0) ** Math.min(1, i / span), q, gain);
      a[i] = bq.tick(a[i]);
    }
    return a;
  }
  bq.set(type, spec.f, q, gain);
  for (let i = 0; i < a.length; i++) a[i] = bq.tick(a[i]);
  return a;
}

/** Soft saturation, unity gain for small signals' shape: tanh(d·x)/tanh(d). */
function saturate(a, drive) {
  const k = 1 / Math.tanh(drive);
  for (let i = 0; i < a.length; i++) a[i] = Math.tanh(drive * a[i]) * k;
  return a;
}

// ───────────────────────────── layers ─────────────────────────────
// Every layer adds into `to` (default: the sound's output buffer) starting at `at` seconds.

/** A kit for one render: sample rate, output buffer, seeded randomness. */
function kit(sr, dur, seed) {
  const R = prng(seed);
  const n = Math.round(dur * sr);
  return {
    sr,
    n,
    out: new Float32Array(n),
    R,
    trim: 0, // dB applied after normalisation (variants that should sit lower)
    rand: (lo, hi) => lo + (hi - lo) * R()
  };
}

/**
 * One decaying partial, A·r^n·sin(ωn + φ), by the two-multiply resonator recurrence (cheap and exact). `attack`
 * (seconds) ramps the onset in linearly; a partial is skipped when it would alias.
 */
function mode(K, { at = 0, f, amp = 1, tau, phase = 0, attack = 0.0002, to = K.out }) {
  const { sr } = K;
  if (!(f > 0) || f >= sr * 0.47 || !amp) return;
  const i0 = Math.round(at * sr);
  const len = Math.min(to.length - i0, Math.ceil(tau * sr * 8.1)); // to -70 dB
  if (len <= 0) return;
  const w = (TAU * f) / sr;
  const r = Math.exp(-1 / (tau * sr));
  const c = 2 * r * Math.cos(w);
  const r2 = r * r;
  let y1 = (amp * Math.sin(phase - w)) / r;
  let y2 = (amp * Math.sin(phase - 2 * w)) / r2;
  const aN = Math.max(1, attack * sr);
  for (let i = 0; i < len; i++) {
    const y = c * y1 - r2 * y2;
    y2 = y1; y1 = y;
    to[i0 + i] += i < aN ? (y * i) / aN : y;
  }
}

/** A bank of partials: list of [ratio, amp, tau]. */
function modes(K, at, f, amp, list, { attack = 0.0002, to = K.out } = {}) {
  for (const [r, a, tau] of list) mode(K, { at, f: f * r, amp: amp * a, tau, attack, to });
}

/**
 * A sine body whose pitch falls from f0 towards f1 (time constant `glide`), with optional harmonics and soft drive:
 * the thump of a key, a drawer, a door, a drum.
 */
function thump(K, { at = 0, f0, f1 = f0, glide = 0.02, tau, attack = 0.001, amp = 1, harm = [], drive = 0, to = K.out }) {
  const { sr } = K;
  const i0 = Math.round(at * sr);
  const N = Math.min(to.length - i0, Math.ceil(tau * 9.3 * sr));
  const aN = Math.max(1, attack * sr);
  const kd = drive ? 1 / Math.tanh(drive) : 1;
  let ph = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    const f = f1 + (f0 - f1) * Math.exp(-t / glide);
    ph += (TAU * f) / sr;
    let s = Math.sin(ph);
    for (const [k, g] of harm) if (k * f < sr * 0.45) s += g * Math.sin(k * ph);
    let v = s * Math.exp(-t / tau) * (i < aN ? i / aN : 1);
    if (drive) v = Math.tanh(drive * v) * kd;
    to[i0 + i] += amp * v;
  }
}

/**
 * Filtered noise with a linear attack and an exponential decay (tau), or a fixed length. The filters run on the
 * enveloped noise plus 30 ms of silence, so their ringing is kept rather than cut.
 */
function burst(K, { at = 0, attack = 0.0003, tau, len, amp = 1, filters = [], to = K.out }) {
  const { sr, R } = K;
  const i0 = Math.round(at * sr);
  const body = Math.ceil((len ?? tau * 8) * sr);
  const N = Math.min(to.length - i0, body + Math.round(0.03 * sr));
  if (N <= 0) return;
  const tmp = new Float32Array(N);
  const aN = Math.max(1, attack * sr);
  for (let i = 0; i < Math.min(N, body); i++) {
    tmp[i] = (R() * 2 - 1) * Math.exp(-i / sr / tau) * (i < aN ? i / aN : 1);
  }
  for (const f of filters) filter(tmp, sr, f);
  for (let i = 0; i < N; i++) to[i0 + i] += amp * tmp[i];
}

// Freeverb tunings (samples at 44.1 kHz).
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];

/**
 * A mono Freeverb (8 damped combs into 4 allpasses): returns the wet signal for `input`. fb sets the decay (0.7 small
 * room … 0.9 long hall), damp the darkness of the tail, scale the room size, pre the pre-delay in seconds.
 */
function reverb(K, input, { fb = 0.8, damp = 0.4, scale = 1, pre = 0.008 } = {}) {
  const { sr } = K;
  const n = input.length;
  const s = (sr / 44100) * scale;
  const preN = Math.round(pre * sr);
  const out = new Float32Array(n);
  const combs = COMBS.map((d) => ({ buf: new Float32Array(Math.max(1, Math.round(d * s))), i: 0, store: 0 }));
  const aps = ALLPASSES.map((d) => ({ buf: new Float32Array(Math.max(1, Math.round(d * (sr / 44100)))), i: 0 }));
  for (let k = 0; k < n; k++) {
    const x = k >= preN ? input[k - preN] * 0.03 : 0;
    let acc = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.store = y * (1 - damp) + c.store * damp;
      c.buf[c.i] = x + c.store * fb;
      c.i = c.i + 1 === c.buf.length ? 0 : c.i + 1;
      acc += y;
    }
    for (const a of aps) {
      const b = a.buf[a.i];
      a.buf[a.i] = acc + b * 0.5;
      a.i = a.i + 1 === a.buf.length ? 0 : a.i + 1;
      acc = b - acc;
    }
    out[k] = acc;
  }
  return out;
}

/** Adds reverb of the whole output (or `src`) into the output. */
function room(K, mix, opts, src = K.out) {
  const wet = reverb(K, src, opts);
  for (let i = 0; i < K.n; i++) K.out[i] += mix * wet[i];
}

// ───────────────────────────── building blocks ─────────────────────────────
/** Glass, tapped with a fingernail: inharmonic partials, a few tens of ms. */
function glass(K, at, f, amp) {
  modes(K, at, f, amp, [[1, 1, 0.022], [1.54, 0.5, 0.016], [2.33, 0.32, 0.011], [3.45, 0.16, 0.007]], { attack: 0.0003 });
  burst(K, { at, tau: 0.0005, amp: 0.3 * amp, filters: [{ type: 'hp', f: 4000 }] });
}

// A coin: thin-disc modes (Chladni ratios), the lowest one split in two by the coin's imperfections (a shimmer).
const COIN = [[1, 1, 1], [1.0042, 0.45, 0.95], [1.73, 0.55, 0.8], [2.33, 0.48, 0.7], [2.96, 0.28, 0.55], [3.91, 0.22, 0.45], [4.11, 0.15, 0.4]];
function coin(K, at, f, amp, ring = 0.1) {
  burst(K, { at, tau: 0.0007, amp: 0.55 * amp, filters: [{ type: 'hp', f: 2500 }] });
  for (const [r, a, d] of COIN) mode(K, { at, f: f * r, amp: amp * a, tau: ring * d, attack: 0.00015, phase: K.rand(0, TAU) });
}

/** Banknotes riffled under a thumb: crisp paper flicks with a softer body, swelling then fading. */
function riffle(K, at, count, amp) {
  let t = at;
  for (let k = 0; k < count; k++) {
    const g = amp * Math.sin((Math.PI * (k + 0.5)) / count) ** 0.6 * K.rand(0.75, 1);
    burst(K, { at: t, tau: K.rand(0.0035, 0.006), attack: 0.0008, amp: g, filters: [{ type: 'bp', f: K.rand(3000, 4600), q: 0.7 }] });
    burst(K, { at: t, tau: 0.005, attack: 0.001, amp: g * 0.5, filters: [{ type: 'bp', f: K.rand(900, 1400), q: 0.8 }] });
    t += K.rand(0.019, 0.029);
  }
}

/** A small bright bell (handbell-like partials, the prime split for a slow shimmer). */
function bell(K, at, f, amp, tau = 0.32) {
  modes(K, at, f, amp, [[1, 1, tau], [1.0026, 0.55, tau * 0.94], [2.01, 0.45, tau * 0.5], [2.98, 0.34, tau * 0.36],
    [4.15, 0.2, tau * 0.2], [5.43, 0.12, tau * 0.12]], { attack: 0.0003 });
  burst(K, { at, tau: 0.0006, amp: 0.25 * amp, filters: [{ type: 'hp', f: 3000 }] });
}

/** A piano-ish note: stretched (stiff-string) partials, a detuned second string, brighter partials dying sooner. */
function piano(K, at, f0, amp, decay, bright = 2000) {
  const B = 0.00035;
  for (let n = 1; n <= 18; n++) {
    const f = n * f0 * Math.sqrt(1 + B * n * n);
    if (f > 5200) break;
    const a = amp * Math.exp(-f / bright) / n ** 0.75;
    if (a < amp * 0.01) break; // the rest is inaudible under the low partials
    const tau = decay / (1 + 0.25 * (n - 1));
    mode(K, { at, f, amp: a, tau, attack: 0.0025 });
    mode(K, { at, f: f * 1.0011, amp: a * 0.5, tau: tau * 0.9, attack: 0.0025 });
  }
}

/**
 * Strings bowed close together, quietly: band-limited saws with a slow vibrato each, a swell, and an optional
 * tremolo (fast bowing) that makes a cluster nervous.
 */
function strings(K, { at = 0, notes, amp, attack = 0.1, tau = 0.5, len = 1, trem = 0 }) {
  const { sr, out } = K;
  const i0 = Math.round(at * sr);
  const N = Math.min(out.length - i0, Math.round(len * sr));
  const tmp = new Float32Array(N);
  for (const f of notes) {
    let ph = K.rand(0, TAU);
    const rate = K.rand(4.8, 5.8);
    const vph = K.rand(0, TAU);
    for (let i = 0; i < N; i++) {
      const fi = f * (1 + 0.004 * Math.sin((TAU * rate * i) / sr + vph));
      ph += (TAU * fi) / sr;
      let v = 0;
      for (let k = 1; k <= 8 && k * fi < 7000; k++) v += Math.sin(k * ph) / k;
      tmp[i] += v;
    }
  }
  filter(tmp, sr, { type: 'hp', f: 200 });
  filter(tmp, sr, { type: 'lp', f: 2800 });
  const rel = Math.round(0.05 * sr); // the bows leave the strings
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    let e = (1 - Math.exp(-t / attack)) * Math.exp(-t / tau) * (trem ? 0.62 + 0.38 * Math.sin(TAU * trem * t) : 1);
    if (i > N - rel) e *= 0.5 - 0.5 * Math.cos((Math.PI * (N - i)) / rel);
    out[i0 + i] += amp * e * tmp[i];
  }
}

/** A timpani: a pitch-settling body plus the drum's membrane overtones (ratios 1.5, 1.98, 2.44…). */
function timpani(K, at, f, amp, tau = 0.38) {
  thump(K, { at, f0: f * 1.35, f1: f, glide: 0.03, tau, attack: 0.002, amp, drive: 1.2 });
  modes(K, at, f, amp, [[1.5, 0.35, tau * 0.8], [1.98, 0.25, tau * 0.66], [2.44, 0.15, tau * 0.52], [2.9, 0.08, tau * 0.4]], { attack: 0.003 });
  burst(K, { at, tau: 0.006, amp: amp * 0.4, filters: [{ type: 'lp', f: 1200 }] });
}

/** A soft FM ping (an electric-piano tine): bright for a moment, then nearly pure. */
function ping(K, at, f, amp, tau = 0.15) {
  const { sr, out } = K;
  const i0 = Math.round(at * sr);
  const N = Math.min(out.length - i0, Math.ceil(tau * 9.3 * sr));
  let ph = 0;
  for (let i = 0; i < N; i++) {
    const t = i / sr;
    ph += (TAU * f) / sr;
    const index = 1.4 * Math.exp(-t / 0.025) + 0.12;
    out[i0 + i] += amp * Math.sin(ph + index * Math.sin(ph)) * Math.min(1, t / 0.002) * Math.exp(-t / tau);
  }
  mode(K, { at, f: f * 2, amp: 0.12 * amp, tau: 0.06 });
  burst(K, { at, tau: 0.0007, amp: 0.15 * amp, filters: [{ type: 'hp', f: 3000 }] });
}

/** A tiny metal ratchet tooth (handcuffs, a carriage return). */
function tooth(K, at, amp, f = K.rand(3200, 4200)) {
  burst(K, { at, tau: 0.0006, amp, filters: [{ type: 'bp', f, q: 1.5 }] });
  mode(K, { at, f: f * K.rand(1.45, 1.6), amp: amp * 0.3, tau: 0.004 });
}

/**
 * Modes of a simply supported steel plate (a cell door): f ∝ m² + (n/aspect)², struck off-centre so each mode is
 * excited by its shape at the strike point. Returns [ratio, weight] sorted by frequency (lowest = 1).
 */
function plateModes(count, aspect = 2.1, x0 = 0.31, y0 = 0.42) {
  const list = [];
  for (let m = 1; m <= 8; m++) {
    for (let n = 1; n <= 8; n++) {
      list.push({ k: m * m + (n / aspect) ** 2, w: Math.abs(Math.sin(m * Math.PI * x0) * Math.sin(n * Math.PI * y0)) });
    }
  }
  list.sort((a, b) => a.k - b.k);
  const k0 = list[0].k;
  return list.slice(0, count).map((p) => [p.k / k0, p.w]);
}
const DOOR = plateModes(34);

// ───────────────────────────── the sounds ─────────────────────────────
// Button tap: a soft, short "tok" (a felt-damped plastic key), not a beep.
function tap(K, v) {
  const f0 = K.rand(520, 580) * [1, 0.94, 1.07][v];
  thump(K, { f0, f1: f0 * 0.62, glide: 0.004, tau: 0.0055, attack: 0.0006, harm: [[2, 0.2]] });
  burst(K, { tau: 0.004, attack: 0.0004, amp: 1.1, filters: [{ type: 'lp', f: 1500 }] });
  burst(K, { tau: 0.0018, attack: 0.0002, amp: 0.9, filters: [{ type: 'bp', f: K.rand(2300, 2900), q: 0.9 }] });
  burst(K, { tau: 0.0005, attack: 0.0001, amp: 0.3, filters: [{ type: 'hp', f: 5500 }] });
  mode(K, { f: K.rand(1100, 1300), amp: 0.14, tau: 0.005, attack: 0.0004 });
  filter(K.out, K.sr, { type: 'lp', f: 7000 });
}

// Primary action: a firmer mechanical "chunk": the switch, a weighted body, the latch settling.
function press(K, v) {
  const f0 = K.rand(270, 300) * [1, 0.95, 1.05][v];
  burst(K, { tau: 0.0016, amp: 1, filters: [{ type: 'bp', f: K.rand(2900, 3500), q: 1.1 }] });
  thump(K, { f0, f1: f0 * 0.55, glide: 0.006, tau: 0.012, attack: 0.001, harm: [[2, 0.35], [3, 0.12]], drive: 1.6 });
  burst(K, { tau: 0.007, attack: 0.0006, amp: 1.3, filters: [{ type: 'lp', f: 800 }] });
  mode(K, { f: K.rand(600, 660), amp: 0.3, tau: 0.009, attack: 0.0005 });
  mode(K, { f: K.rand(1250, 1380), amp: 0.14, tau: 0.006, attack: 0.0004 });
  burst(K, { at: K.rand(0.016, 0.021), tau: 0.0012, amp: 0.45, filters: [{ type: 'bp', f: K.rand(2200, 2600), q: 1.2 }] });
  thump(K, { at: 0.019, f0: f0 * 0.8, f1: f0 * 0.6, glide: 0.004, tau: 0.006, amp: 0.25 });
  filter(K.out, K.sr, { type: 'lp', f: 8000 });
}

// Refused / disabled: a dull, muted double tick ("tuk-tuk"), the second lower and softer.
function deny(K, v) {
  const base = K.rand(240, 265) * (v ? 0.95 : 1);
  for (const [at, g, p] of [[0, 1, 1], [0.078, 0.78, 0.9]]) {
    const f = base * p;
    thump(K, { at, f0: f, f1: f * 0.7, glide: 0.005, tau: 0.0065, attack: 0.0008, amp: g, harm: [[2, 0.15]] });
    burst(K, { at, tau: 0.004, attack: 0.0005, amp: 1.1 * g, filters: [{ type: 'lp', f: 1100 }] });
  }
  filter(K.out, K.sr, { type: 'lp', f: 2000 });
}

// Phone app opens: a breath of air rising, then two glassy ticks going up.
function open(K) {
  burst(K, { tau: 0.03, attack: 0.025, len: 0.075, amp: 0.4, filters: [{ type: 'bp', f: [800, 3200], q: 1.4, sweep: 0.07 }] });
  const g = K.rand(2250, 2450);
  glass(K, 0.004, g * 0.78, 0.45);
  glass(K, 0.026, g, 1);
}

// Phone app closes: the mirror image, a glassy tick stepping down and the air falling away.
function close(K) {
  const g = K.rand(2250, 2450);
  glass(K, 0, g, 0.9);
  glass(K, 0.022, g * 0.78, 0.5);
  burst(K, { at: 0.004, tau: 0.035, attack: 0.008, len: 0.08, amp: 0.32, filters: [{ type: 'bp', f: [3000, 800], q: 1.4, sweep: 0.08 }] });
}

// A text arrives: a short two-note ping, B5 then E6 (a fourth up), soft-edged.
function text(K) {
  ping(K, 0, 987.77, 0.85, 0.13);
  ping(K, 0.118, 1318.51, 1, 0.13);
}

// The burner vibrates on a hard surface: two pulses of a ~165 Hz motor (spin-up and spin-down) and the case
// rattling against the table once per turn.
function buzz(K) {
  const { sr, out, R } = K;
  const pulses = [[0, 0.19], [0.28, 0.19]];
  const rattle = new Float32Array(K.n);
  let ph = 0;
  for (let i = 0; i < K.n; i++) {
    const t = i / sr;
    let e = 0;
    let fr = 0;
    for (const [s, d] of pulses) {
      if (t < s || t >= s + d + 0.12) continue;
      const u = t - s;
      const rise = 1 - Math.exp(-Math.min(u, d) / 0.012);
      e = u < d ? rise : rise * Math.exp(-(u - d) / 0.022);
      fr = 168 - 52 * Math.exp(-u / 0.03) - (u > d ? 30 * (1 - Math.exp(-(u - d) / 0.03)) : 0);
    }
    if (!e) continue;
    ph += (TAU * fr) / sr;
    const s = Math.sin(ph) + 0.55 * Math.sin(2 * ph + 0.4) + 0.42 * Math.sin(3 * ph + 1.1) + 0.28 * Math.sin(4 * ph + 0.2)
      + 0.2 * Math.sin(5 * ph + 2) + 0.12 * Math.sin(7 * ph);
    out[i] += 0.5 * e * s;
    rattle[i] = e * Math.max(0, Math.sin(ph)) ** 6 * (R() * 2 - 1);
  }
  filter(rattle, sr, { type: 'bp', f: 2300, q: 0.9 });
  for (let i = 0; i < K.n; i++) out[i] += 0.9 * rattle[i];
  filter(out, sr, { type: 'hp', f: 110 });
  saturate(out, 1.4);
  filter(out, sr, { type: 'lp', f: 6000 });
}

// Typewriter keys. Variants 0-3: letters (the slug hits the platen: a sharp clack with a short metallic tick, the
// frame's thud, then the escapement stepping the carriage). Variants 4-5: the space bar, duller and lower.
function key(K, v) {
  const space = v >= 4;
  if (!space) {
    burst(K, { tau: K.rand(0.0012, 0.0018), amp: 1, filters: [{ type: 'bp', f: K.rand(2600, 3800), q: 0.8 }] });
    mode(K, { f: K.rand(3000, 4200), amp: 0.3, tau: K.rand(0.006, 0.009) });
    mode(K, { f: K.rand(5200, 6800), amp: 0.16, tau: 0.004 });
    mode(K, { f: K.rand(1700, 2300), amp: 0.22, tau: K.rand(0.01, 0.014), attack: 0.0003 });
    const f0 = K.rand(380, 520);
    thump(K, { f0, f1: f0 * 0.8, glide: 0.005, tau: 0.009, attack: 0.0006, amp: 0.55 });
    K.trim = [0, -1.2, -0.6, -2][v];
  } else {
    const f0 = K.rand(220, 250);
    thump(K, { f0, f1: f0 * 0.75, glide: 0.008, tau: 0.012, attack: 0.001, amp: 0.8, harm: [[2, 0.2]] });
    burst(K, { tau: 0.0028, amp: 0.7, filters: [{ type: 'lp', f: 2400 }] });
    mode(K, { f: K.rand(480, 560), amp: 0.25, tau: 0.012 });
    K.trim = -2.5;
  }
  mode(K, { f: K.rand(760, 880), amp: 0.12, tau: 0.022, attack: 0.0006 });
  const step = K.rand(0.012, 0.02);
  burst(K, { at: step, tau: 0.0008, amp: 0.32, filters: [{ type: 'hp', f: 3000 }] });
  mode(K, { at: step, f: K.rand(4400, 5600), amp: 0.1, tau: 0.004 });
  filter(K.out, K.sr, { type: 'hp', f: 140 });
}

// End of a typed line: the margin bell, then the lever throws the carriage back (a short ratchet, a soft thunk).
function carriage(K) {
  bell(K, 0, 2650, 0.3, 0.18);
  let t = 0.1;
  for (let k = 0; k < 5; k++) { tooth(K, t, 0.25 + 0.04 * k); t += 0.016 - 0.0015 * k; }
  const at = t + 0.012;
  thump(K, { at, f0: 150, f1: 105, glide: 0.015, tau: 0.035, attack: 0.001, amp: 0.85, harm: [[2, 0.3]], drive: 1.2 });
  mode(K, { at, f: 420, amp: 0.3, tau: 0.02 });
  mode(K, { at, f: 930, amp: 0.15, tau: 0.012 });
  burst(K, { at, tau: 0.004, amp: 0.5, filters: [{ type: 'lp', f: 1600 }] });
}

// A small payout: a few coins dropping onto a little pile, and one flick of a bill.
function coins(K) {
  const f = K.rand(2900, 3400);
  riffle(K, 0, 3, 0.2);
  coin(K, 0.004, f, 1, 0.1);
  coin(K, K.rand(0.075, 0.095), f * K.rand(1.08, 1.16), 0.72, 0.09);
  coin(K, K.rand(0.15, 0.175), f * K.rand(0.9, 0.96), 0.5, 0.08);
  coin(K, K.rand(0.205, 0.225), f * K.rand(1.2, 1.3), 0.22, 0.05);
}

// A clean job / a fat payout: the register's "ka-ching" (the drawer's latch and slide, the bell struck twice),
// a riffle of banknotes and coins settling, in a small room.
function cash(K) {
  burst(K, { tau: 0.0018, amp: 0.9, filters: [{ type: 'bp', f: 2800, q: 1.1 }] });
  mode(K, { f: 1650, amp: 0.3, tau: 0.02 });
  mode(K, { f: 2930, amp: 0.2, tau: 0.014 });
  thump(K, { at: 0.028, f0: 130, f1: 92, glide: 0.02, tau: 0.05, attack: 0.002, amp: 0.75, harm: [[2, 0.45], [3, 0.2]], drive: 1.3 });
  burst(K, { at: 0.028, tau: 0.008, amp: 0.45, filters: [{ type: 'lp', f: 900 }] });
  bell(K, 0.05, 1760, 0.62);
  bell(K, 0.105, 1760, 0.3);
  riffle(K, 0.07, 7, 0.32);
  const f = 3100;
  for (const [at, g, r] of [[0.16, 1, 0.95], [0.235, 0.75, 1.12], [0.3, 0.6, 1.03], [0.37, 0.42, 0.92], [0.43, 0.25, 1.21]]) {
    coin(K, at + K.rand(-0.006, 0.006), f * r, 0.55 * g, 0.09);
  }
  room(K, 0.12, { fb: 0.78, damp: 0.45, scale: 0.6 });
}

// A job gone wrong / the heat rising: a low tense sting. A piano cluster (D2, A♭2 a tritone up, D3, and E♭3 grinding
// a minor ninth over the root) on a muffled timpani, a rumble under it, high strings trembling a semitone apart, in a
// dark hall.
function sting(K) {
  piano(K, 0, 73.42, 0.55, 0.5, 2600);
  piano(K, 0.008, 103.83, 0.45, 0.46, 2600);
  piano(K, 0.004, 146.83, 0.35, 0.42, 2600);
  piano(K, 0.012, 155.56, 0.14, 0.38, 2600);
  timpani(K, 0, 68, 0.8, 0.32);
  burst(K, { tau: 0.012, amp: 0.4, filters: [{ type: 'lp', f: 500 }] });
  burst(K, { tau: 0.003, amp: 0.25, filters: [{ type: 'bp', f: 1800, q: 0.8 }] });
  // high strings a semitone apart, trembling (D5 against E♭5)
  strings(K, { at: 0.02, notes: [587.33, 622.25], amp: 0.05, attack: 0.12, tau: 0.5, len: 1.5, trem: 11 });
  burst(K, { at: 0.05, attack: 0.25, tau: 0.3, len: 1.0, amp: 0.25, filters: [{ type: 'lp', f: 260 }] });
  room(K, 0.22, { fb: 0.84, damp: 0.5, scale: 1 });
}

// BUSTED. A police siren (a whoop into a hi-lo two-tone, through a horn speaker, out in the street), the handcuffs'
// ratchet, then the cell door: a heavy steel slam (the thud of its mass, the air, the plate ringing in its own
// inharmonic modes, the bars rattling, the bolt) in a concrete corridor.
function busted(K) {
  const { sr } = K;
  const dry = K.out;
  const send = new Float32Array(K.n);

  // The siren.
  {
    const N = Math.round(0.74 * sr);
    const tmp = new Float32Array(N);
    let ph = 0;
    for (let i = 0; i < N; i++) {
      const t = i / sr;
      let f;
      if (t < 0.22) f = 520 + (440 * (1 - Math.exp(-t / 0.07))) / (1 - Math.exp(-0.22 / 0.07));
      else if (t < 0.36) f = 960;
      else f = 960 - 240 * Math.min(1, (t - 0.36) / 0.02) - 30 * Math.max(0, t - 0.42);
      ph += (TAU * f) / sr;
      let s = 0;
      for (let k = 1; k * f < 6500; k++) s += (Math.sin(k * ph) / k ** 1.15) * (k % 2 ? 1 : 0.55);
      const e = Math.min(1, t / 0.025) * (t > 0.6 ? Math.exp(-(t - 0.6) / 0.035) : 1);
      tmp[i] = s * e;
    }
    // the driver distorts, then the horn band-limits what reaches the street
    saturate(tmp, 1.6);
    filter(tmp, sr, { type: 'hp', f: 420 });
    filter(tmp, sr, { type: 'peak', f: 1500, q: 0.8, gain: 5 });
    filter(tmp, sr, { type: 'lp', f: 3600 });
    filter(tmp, sr, { type: 'lp', f: 5000 });
    for (let i = 0; i < N; i++) { dry[i] += 0.17 * tmp[i]; send[i] += 0.6 * tmp[i]; }
  }
  const sirenOnly = Float32Array.from(dry);

  // The handcuffs: a quick ratchet, then the lock.
  let t = 0.64;
  for (let k = 0; k < 6; k++) { tooth(K, t, 0.22 + 0.03 * k); t += 0.022 - 0.0016 * k; }
  t += 0.012;
  burst(K, { at: t, tau: 0.0009, amp: 0.45, filters: [{ type: 'hp', f: 2200 }] });
  modes(K, t, 2900, 0.3, [[1, 1, 0.02], [1.76, 0.6, 0.012]]);
  thump(K, { at: t, f0: 620, f1: 540, glide: 0.004, tau: 0.006, amp: 0.25 });

  // The cell door.
  const at = 0.92;
  burst(K, { at, tau: 0.006, amp: 0.9, filters: [{ type: 'lp', f: 5000 }] });
  burst(K, { at, tau: 0.022, attack: 0.001, amp: 0.8, filters: [{ type: 'lp', f: 1100 }] });
  thump(K, { at, f0: 72, f1: 52, glide: 0.04, tau: 0.16, attack: 0.0015, amp: 1.25, harm: [[2, 0.5], [3, 0.18]], drive: 1.8 });
  thump(K, { at, f0: 168, f1: 140, glide: 0.02, tau: 0.09, attack: 0.001, amp: 0.55, drive: 1.2 });
  // the bars shiver in the frame, then the bolt drops home
  for (const [d, g] of [[0.034, 0.3], [0.058, 0.22], [0.079, 0.16], [0.108, 0.1]]) {
    burst(K, { at: at + d, tau: 0.004, amp: g, filters: [{ type: 'bp', f: K.rand(1500, 2600), q: 2.5 }] });
    mode(K, { at: at + d, f: K.rand(900, 1300), amp: g * 0.5, tau: 0.03 });
  }
  modes(K, at + 0.135, 1450, 0.36, [[1, 1, 0.05], [1.64, 0.7, 0.04], [2.57, 0.4, 0.03]]);
  burst(K, { at: at + 0.135, tau: 0.004, amp: 0.5, filters: [{ type: 'bp', f: 2000, q: 1 }] });
  // the cuffs and the slam go to the corridor too
  for (let i = 0; i < K.n; i++) send[i] += 0.5 * (dry[i] - sirenOnly[i]);
  // the steel plate rings in its own modes, each with a slightly detuned twin (a slow shimmer)
  const f1 = 96;
  const ring = new Float32Array(K.n);
  for (const [r, w] of DOOR) {
    const f = f1 * r;
    const tau = Math.min(1.1, 0.95 * Math.sqrt(f1 / f) + 0.08);
    const amp = (0.12 + 0.3 * w) / r ** 0.35;
    mode(K, { at, f, amp, tau, attack: 0.0006, phase: K.rand(0, TAU), to: ring });
    mode(K, { at, f: f * 1.0031, amp: amp * 0.35, tau: tau * 0.9, attack: 0.0006, to: ring });
  }
  filter(ring, sr, { type: 'hp', f: 150 });
  for (let i = 0; i < K.n; i++) { dry[i] += 0.42 * ring[i]; send[i] += 0.35 * ring[i]; }
  room(K, 0.3, { fb: 0.86, damp: 0.35, scale: 1.2, pre: 0.014 }, send);
}

// A promotion: a short rising swell into a deep, confident hit (a boom, an open D major in the low piano, a mallet)
// with a gold arpeggio of bells (D, F♯, A, D) and a breath of cymbal, in a hall.
function rankup(K) {
  const hit = 0.16;
  burst(K, { attack: 0.15, tau: 1, len: hit + 0.004, amp: 0.9, filters: [{ type: 'bp', f: [300, 2500], q: 0.9, sweep: hit }] });
  thump(K, { at: hit, f0: 64, f1: 46, glide: 0.05, tau: 0.42, attack: 0.002, amp: 1, harm: [[2, 0.4], [3, 0.12]], drive: 1.3 });
  piano(K, hit, 73.42, 0.5, 0.75);
  piano(K, hit + 0.006, 110, 0.42, 0.7);
  piano(K, hit + 0.003, 146.83, 0.36, 0.66);
  piano(K, hit + 0.01, 185, 0.28, 0.6);
  burst(K, { at: hit, tau: 0.006, amp: 0.5, filters: [{ type: 'lp', f: 2500 }] });
  [587.33, 739.99, 880, 1174.66].forEach((f, i) => ping(K, hit + 0.03 + 0.045 * i, f, 0.24, 0.32));
  burst(K, { at: hit, attack: 0.004, tau: 0.5, amp: 0.07, filters: [{ type: 'hp', f: 5000 }, { type: 'peak', f: 7200, q: 2, gain: 6 }] });
  room(K, 0.26, { fb: 0.85, damp: 0.4, scale: 1.1, pre: 0.012 });
}

// Someone at the door (a dialogue event): three knuckle raps on a wooden door, heard from inside.
function knock(K) {
  let t = 0;
  for (let k = 0; k < 3; k++) {
    const g = [0.85, 0.8, 1][k] * K.rand(0.92, 1);
    burst(K, { at: t, tau: 0.0015, amp: 0.6 * g, filters: [{ type: 'bp', f: K.rand(1600, 2000), q: 0.7 }] });
    modes(K, t, K.rand(95, 105), g, [[1, 0.9, 0.05], [1.88, 0.7, 0.04], [2.74, 0.5, 0.03], [4.25, 0.35, 0.02], [7.1, 0.2, 0.012], [11.9, 0.12, 0.008]], { attack: 0.0006 });
    thump(K, { at: t, f0: 160, f1: 110, glide: 0.01, tau: 0.02, attack: 0.0008, amp: 0.7 * g });
    t += K.rand(0.142, 0.16);
  }
  filter(K.out, K.sr, { type: 'lp', f: 2600 });
  room(K, 0.18, { fb: 0.74, damp: 0.5, scale: 0.5 });
}

// A distant gunshot: the crack and boom dulled by distance, then the echoes off the buildings down the street.
function shot(K) {
  const { sr } = K;
  const src = new Float32Array(K.n);
  burst(K, { tau: 0.0025, attack: 0.0001, amp: 1.6, filters: [{ type: 'lp', f: 3500 }], to: src });
  burst(K, { tau: 0.006, attack: 0.0002, amp: 0.9, filters: [{ type: 'bp', f: 1100, q: 0.7 }], to: src });
  thump(K, { f0: 90, f1: 55, glide: 0.02, tau: 0.05, attack: 0.0008, amp: 0.45, drive: 1.5, to: src });
  burst(K, { tau: 0.03, attack: 0.0005, amp: 0.4, filters: [{ type: 'lp', f: 400 }], to: src });
  const out = K.out;
  for (let i = 0; i < K.n; i++) out[i] += src[i];
  for (const [d, g, lp] of [[0.11, 0.45, 1500], [0.19, 0.32, 1200], [0.31, 0.22, 1000], [0.46, 0.14, 850], [0.63, 0.08, 700]]) {
    const e = Float32Array.from(src);
    filter(e, sr, { type: 'lp', f: lp });
    const off = Math.round(d * sr);
    for (let i = off; i < K.n; i++) out[i] += g * e[i - off];
  }
  room(K, 0.35, { fb: 0.86, damp: 0.55, scale: 1.3, pre: 0.02 });
}

// ───────────────────────────── catalogue ─────────────────────────────
/**
 * Every sound: duration (s), peak (dBFS), number of variants, per-play variation [± cents, - dB], and the minimum gap
 * between two plays (s). `group`: ui (taps, the phone, the typewriter) or story (payouts, stings, the bust).
 */
export const SOUNDS = {
  tap: { dur: 0.05, peak: -20, variants: 3, vary: [60, 1.5], gap: 0.03, group: 'ui', render: tap },
  press: { dur: 0.1, peak: -17.5, variants: 3, vary: [45, 1.5], gap: 0.04, group: 'ui', render: press },
  deny: { dur: 0.14, peak: -21, variants: 2, vary: [40, 1], gap: 0.12, group: 'ui', render: deny },
  open: { dur: 0.18, peak: -22, variants: 2, vary: [50, 1], gap: 0.06, group: 'ui', render: open },
  close: { dur: 0.16, peak: -23, variants: 2, vary: [50, 1], gap: 0.06, group: 'ui', render: close },
  key: { dur: 0.08, peak: -24, variants: 6, vary: [90, 2.5], gap: 0, group: 'ui', render: key },
  carriage: { dur: 0.75, peak: -21, variants: 1, vary: [25, 1], gap: 0.3, group: 'ui', render: carriage },
  text: { dur: 0.72, peak: -15, variants: 1, vary: [0, 0.5], gap: 1, group: 'story', render: text },
  buzz: { dur: 0.6, peak: -16, variants: 1, vary: [30, 0.5], gap: 1, group: 'story', render: buzz },
  knock: { dur: 0.72, peak: -11, variants: 2, vary: [30, 1], gap: 1.5, group: 'story', render: knock },
  coins: { dur: 0.5, peak: -10, variants: 3, vary: [35, 1], gap: 0.12, group: 'story', render: coins },
  cash: { dur: 1.2, peak: -4, variants: 2, vary: [20, 0.5], gap: 0.2, group: 'story', render: cash },
  sting: { dur: 1.7, peak: -6, variants: 1, vary: [15, 0.5], gap: 0.8, group: 'story', render: sting },
  rankup: { dur: 2, peak: -3, variants: 1, vary: [0, 0], gap: 1, group: 'story', render: rankup },
  shot: { dur: 1.4, peak: -9, variants: 2, vary: [40, 1], gap: 0.5, group: 'story', render: shot },
  busted: { dur: 2.3, peak: -1.2, variants: 1, vary: [0, 0], gap: 1.5, group: 'story', render: busted }
};

export const SOUND_NAMES = Object.keys(SOUNDS);

/** Expected length in samples of a sound at a sample rate. */
export const soundLength = (name, sampleRate) => Math.round(SOUNDS[name].dur * sampleRate);

/**
 * Renders one sound (mono Float32Array at `sampleRate`): DC removed, faded in and out (no clicks), normalised to its
 * peak. Throws on an unknown name.
 */
export function renderSound(name, sampleRate = 48000, variant = 0) {
  const def = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null;
  if (!def) throw new Error(`Unknown sound: ${name}`);
  const v = ((Math.floor(variant) % def.variants) + def.variants) % def.variants;
  const K = kit(sampleRate, def.dur, seedOf(name, v));
  def.render(K, v);
  return finish(K.out, sampleRate, def.peak + K.trim);
}

function finish(a, sr, peakDb) {
  filter(a, sr, { type: 'hp', f: 18, q: 0.6 }); // no DC, no sub-audible drift
  const fin = Math.max(2, Math.round(0.0006 * sr));
  for (let i = 0; i < fin; i++) a[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fin);
  const fout = Math.min(a.length >> 2, Math.max(Math.round(0.012 * sr), Math.round(a.length * 0.04)));
  for (let i = 0; i < fout; i++) a[a.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fout);
  let peak = 0;
  for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
  const g = peak > 0 ? dbToGain(peakDb) / peak : 0;
  for (let i = 0; i < a.length; i++) a[i] *= g;
  return a;
}
