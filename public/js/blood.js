// RED LEDGER — procedural blood spatter for the operation report of a violent job (shared/data.js: op.violent).
// Stylised, not gory: one splash built from overlapping lobes with a few runs that end in beads, drops thrown off
// in one direction, a thumb-smear dragged out of it, all in deep matte oxblood (#5e0b0b to #8a0f0f) with a darker
// dried edge and no gloss. Pure function of the seed (the client passes a hash of the run id).
import { seeded } from './util.js';

let SEQ = 0;
const f1 = (v) => String(Math.round(v * 10) / 10);

/**
 * A spatter as a complete <svg> (viewBox 0 0 240 140). The splash sits right of centre and throws its drops up and
 * to the right; the smear runs off to the left, so the whole thing can sit over the corner of the rubber stamp.
 * @param {number} seed
 */
export function bloodSVG(seed = 1) {
  const R = seeded(seed >>> 0 || 1);
  const r = (a, b) => a + (b - a) * R();
  const id = `bl${(seed >>> 0).toString(36)}${(SEQ = (SEQ + 1) % 1e6).toString(36)}`;
  const cx = r(134, 144), cy = r(66, 74), R0 = r(19, 22);
  const spray = r(-0.7, -0.35); // radians: drops fly up and to the right
  const sq = 0.88; // the paper is seen a little from above

  let body = `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(R0 * 0.82)}"/>`;
  // lobes around the core make the outline lumpy rather than round
  const lobes = Math.round(r(10, 13));
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + r(-0.35, 0.35), toward = Math.max(0, Math.cos(a - spray));
    const d = R0 * r(0.35, 0.8) * (1 + toward * 0.25), rad = R0 * r(0.22, 0.52);
    body += `<circle cx="${f1(cx + Math.cos(a) * d)}" cy="${f1(cy + Math.sin(a) * d * sq)}" r="${f1(rad)}"/>`;
  }
  // runs: thin, uneven tapers thrown out of the splash, a few ending in a bead
  const fingers = Math.round(r(4, 6));
  for (let i = 0; i < fingers; i++) {
    const a = spray + r(-1.3, 1.3) + (i % 2 ? Math.PI * r(0.6, 1) : 0) * (i > 2 ? 1 : 0);
    const len = R0 * r(1.05, i % 2 ? 1.5 : 2.2), w0 = R0 * r(0.12, 0.24), bead = R0 * r(0.06, 0.13);
    const c = Math.cos(a), s = Math.sin(a), px = -s, py = c, bend = r(-0.25, 0.25) * len;
    const bx = cx + c * R0 * 0.55, by = cy + s * R0 * 0.55 * sq, ex = cx + c * len, ey = cy + s * len * sq;
    const mx = (bx + ex) / 2 + px * bend * 0.3, my = (by + ey) / 2 + py * bend * 0.3, mw = w0 * 0.38;
    body += `<path d="M${f1(bx + px * w0)} ${f1(by + py * w0)}Q${f1(mx + px * mw)} ${f1(my + py * mw)} ${f1(ex + px * bead * 0.4)} ${f1(ey + py * bead * 0.4)}L${f1(ex - px * bead * 0.4)} ${f1(ey - py * bead * 0.4)}Q${f1(mx - px * mw)} ${f1(my - py * mw)} ${f1(bx - px * w0)} ${f1(by - py * w0)}Z"/>`;
    if (i % 3 !== 2) body += `<circle cx="${f1(ex + c * bead * 0.3)}" cy="${f1(ey + s * bead * 0.3)}" r="${f1(bead)}"/>`;
  }
  // thrown drops: smaller and more stretched the further they flew, each a teardrop whose tail points home
  const count = Math.round(r(13, 18));
  for (let i = 0; i < count; i++) {
    const a = spray + r(-0.85, 0.85) * (i % 4 === 0 ? 1.7 : 1);
    const dist = R0 * r(2.3, 5);
    const far = (dist / R0 - 2.3) / 2.7;
    const s = R0 * r(0.06, 0.15) * (1 - far * 0.5), stretch = 1 + far * r(0.8, 1.8), t = s * stretch * 2.2;
    body += `<path transform="translate(${f1(cx + Math.cos(a) * dist)} ${f1(cy + Math.sin(a) * dist * sq)}) rotate(${f1((a * 180) / Math.PI)})" d="M${f1(s)} 0C${f1(s)} ${f1(s * 1.1)} ${f1(-s * 0.6)} ${f1(s * 0.9)} ${f1(-t)} 0C${f1(-s * 0.6)} ${f1(-s * 0.9)} ${f1(s)} ${f1(-s * 1.1)} ${f1(s)} 0Z"/>`;
  }
  for (let i = 0; i < 14; i++) {
    const a = spray + r(-1.5, 1.5), dist = R0 * r(1.8, 6);
    body += `<circle cx="${f1(cx + Math.cos(a) * dist)}" cy="${f1(cy + Math.sin(a) * dist * sq)}" r="${f1(r(0.45, 1.1))}"/>`;
  }

  // a dry-brush smear dragged left out of the splash: a few uneven strokes that thin out and fade
  const sx = cx - R0 * 0.4, sy = cy + r(1, 6), len = r(64, 84), dip = r(-4, 6), ex = sx - len;
  let smear = '';
  for (let i = 0; i < 7; i++) {
    const o = -6 + i * 2 + r(-0.8, 0.8), l = len * r(0.45, 1), w = r(1.2, 3.6) * (1 - Math.abs(i - 3) * 0.12);
    smear += `<path d="M${f1(sx)} ${f1(sy + o)}C${f1(sx - l * 0.35)} ${f1(sy + o + dip * 0.2)} ${f1(sx - l * 0.7)} ${f1(sy + o * 0.8 + dip * 0.6)} ${f1(sx - l)} ${f1(sy + o * 0.6 + dip * (l / len))}" stroke-width="${f1(w)}" stroke-opacity="${f1(r(0.55, 0.9))}"/>`;
  }
  const seedN = Math.floor(r(1, 999));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140" aria-hidden="true" focusable="false">`
    + `<defs>`
    + `<radialGradient id="${id}g" gradientUnits="userSpaceOnUse" cx="${f1(cx - 3)}" cy="${f1(cy - 3)}" r="${f1(R0 * 5)}"><stop offset="0" stop-color="#7e0e0e"/><stop offset=".25" stop-color="#6e0c0d"/><stop offset="1" stop-color="#5e0b0b"/></radialGradient>`
    + `<linearGradient id="${id}s" gradientUnits="userSpaceOnUse" x1="${f1(sx)}" y1="0" x2="${f1(ex)}" y2="0"><stop offset="0" stop-color="#6e0c0d"/><stop offset=".5" stop-color="#5e0b0b" stop-opacity=".7"/><stop offset="1" stop-color="#5e0b0b" stop-opacity="0"/></linearGradient>`
    // organic edges (a little turbulence), and the darker ring blood leaves where it dries on paper
    + `<filter id="${id}f" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".11" numOctaves="2" seed="${seedN}" result="n"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="n" scale="4.5" xChannelSelector="R" yChannelSelector="G" result="d"/>`
    + `<feMorphology in="d" operator="erode" radius="1.1" result="e"/><feComposite in="d" in2="e" operator="out" result="ring"/>`
    + `<feFlood flood-color="#2e0405" flood-opacity=".75"/><feComposite in2="ring" operator="in" result="rc"/>`
    + `<feMerge><feMergeNode in="d"/><feMergeNode in="rc"/></feMerge></filter>`
    + `</defs>`
    + `<g class="blood__smear" fill="none" stroke="url(#${id}s)" stroke-linecap="round">${smear}</g>`
    + `<g class="blood__splash" fill="url(#${id}g)" filter="url(#${id}f)">${body}</g>`
    + `</svg>`;
}
