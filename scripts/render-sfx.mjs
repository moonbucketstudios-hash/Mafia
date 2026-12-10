// Renders every sound effect (public/js/sfx-synth.js, the same code the browser runs) to 16-bit WAV files and prints
// a level report: sample peak and an oversampled true-peak estimate (dBFS), the loudest 50 ms (RMS dBFS), DC offset,
// the first and last samples, and how far the sound has decayed where its fade-out starts.
//
//   node scripts/render-sfx.mjs [outDir=sfx-out] [sampleRate=48000] [--variants]
//
// With --variants every variant is written (name-1.wav, …); otherwise variant 0 only (all are still checked).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SOUNDS, SOUND_NAMES, renderSound, soundLength } from '../public/js/sfx-synth.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = new Set(process.argv.slice(2).filter((a) => a.startsWith('--')));
const outDir = args[0] || 'sfx-out';
const sr = Number(args[1]) || 48000;
mkdirSync(outDir, { recursive: true });

const dB = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : '-inf');

function wav16(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    // TPDF dither: two uniform values, ±1 LSB
    const d = (Math.random() - Math.random()) / 32768;
    const v = Math.max(-1, Math.min(1, samples[i] + d));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

/** 4× oversampled peak (windowed sinc, 32 taps): catches the inter-sample peaks a DAC or resampler will produce. */
function truePeak(a) {
  const taps = 16;
  let peak = 0;
  for (let i = 0; i < a.length; i++) {
    peak = Math.max(peak, Math.abs(a[i]));
    for (let p = 1; p < 4; p++) {
      const x = p / 4;
      let s = 0;
      for (let k = -taps + 1; k <= taps; k++) {
        const j = i + k;
        if (j < 0 || j >= a.length) continue;
        const u = x - k;
        const sinc = Math.sin(Math.PI * u) / (Math.PI * u);
        const w = 0.5 + 0.5 * Math.cos((Math.PI * u) / taps);
        s += a[j] * sinc * w;
      }
      peak = Math.max(peak, Math.abs(s));
    }
  }
  return peak;
}

function analyse(a) {
  let peak = 0;
  let sum = 0;
  for (const v of a) { peak = Math.max(peak, Math.abs(v)); sum += v; }
  const win = Math.round(0.05 * sr);
  let maxRms = 0;
  let acc = 0;
  for (let i = 0; i < a.length; i++) {
    acc += a[i] * a[i];
    if (i >= win) acc -= a[i - win] * a[i - win];
    if (i >= win - 1 || i === a.length - 1) maxRms = Math.max(maxRms, Math.sqrt(Math.max(0, acc) / Math.min(win, i + 1)));
  }
  // level just before the fade-out begins (same rule as sfx-synth.js finish())
  const fout = Math.min(a.length >> 2, Math.max(Math.round(0.012 * sr), Math.round(a.length * 0.04)));
  const end = a.length - fout;
  const seg = a.subarray(Math.max(0, end - Math.round(0.02 * sr)), end);
  const tail = Math.sqrt(seg.reduce((s, v) => s + v * v, 0) / Math.max(1, seg.length));
  return { peak, tp: truePeak(a), maxRms, dc: sum / a.length, first: Math.abs(a[0]), last: Math.abs(a[a.length - 1]), tail };
}

const rows = [];
let worst = -Infinity;
for (const name of SOUND_NAMES) {
  const def = SOUNDS[name];
  for (let v = 0; v < def.variants; v++) {
    const t0 = performance.now();
    const a = renderSound(name, sr, v);
    const ms = performance.now() - t0;
    if (a.length !== soundLength(name, sr)) throw new Error(`${name}: length ${a.length} != ${soundLength(name, sr)}`);
    const r = analyse(a);
    worst = Math.max(worst, dB(r.tp));
    if (v === 0 || flags.has('--variants')) writeFileSync(join(outDir, `${name}${v ? `-${v}` : ''}.wav`), wav16(a, sr));
    rows.push({ name: v ? `${name}-${v}` : name, dur: def.dur, ms, ...r });
  }
}

console.log(`sample rate ${sr} Hz, files in ${outDir}`);
console.log('sound        dur s  peak  tpeak  rms50  tail(dB rel peak)  dc         first/last  render ms');
for (const r of rows) {
  console.log(`${r.name.padEnd(12)} ${r.dur.toFixed(2).padStart(5)}  ${f1(dB(r.peak)).padStart(5)}  ${f1(dB(r.tp)).padStart(5)}  ${f1(dB(r.maxRms)).padStart(5)}  ${f1(dB(r.tail) - dB(r.peak)).padStart(6)}             ${r.dc.toExponential(1).padStart(8)}  ${r.first.toExponential(0)}/${r.last.toExponential(0)}  ${r.ms.toFixed(1)}`);
}
console.log(`highest true peak: ${f1(worst)} dBFS`);
if (worst > -1) { console.error('A sound peaks above -1 dBFS.'); process.exitCode = 1; }
