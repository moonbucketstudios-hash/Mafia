// COUNT on the stage: counting cash by hand, in close-up. The target sits at the top of the tally (THE PRICE $120);
// the bills come off the stack one at a time, large in the hand. Flick a bill up (30 px, from anywhere on the stage,
// the pad too) and it flies onto the pile on the table with a paper snap, the brass counter rolls and the tape prints
// it; flick it left and it goes into the gutter. COUNT, TOSS and SQUARE in the thumb zone do the same (a tap calls as
// the thumb lifts, timed when it went down; a thumb on a button flicks only the way that button allows, SQUARE never:
// flickOf), and so do Up or Space, Left and Enter. Every finger is its own (countHands), and a thumb may rest on the
// bill across GO. When the counter reads the target, slap the pile square (SQUARE, Enter, or a tap on the pile): the
// bills knock square, a bank strap goes round them. A fake counted, a count past the target, or a slap short of it ends
// the round there. Each bill is judged by the shared engine's own walk (countWalk) and the slap by its par (parFor, a
// brass mark on the fuse), so what the stage shows is what the server grades.
// - 'roll': a street deal at a bar table under a pendant lamp: a gloved hand holding the bill's corner, a tumbler, a
//   cigarette burning in the tray, the price pencilled on a napkin;
// - 'envelope': a fat envelope torn open on a leather blotter under a brass desk lamp, a revolver beside it, what he
//   owes typed on a slip;
// - 'register': the liquor store's drawer pulled open under the register's key bank, sodium street light through the
//   blinds, the register's own tape.
// The bills are Port Carmine Reserve Notes, drawn here: an engraved border, an oval with a generic profile, the seal, a
// thread and big numerals in two corners. A fake lacks one of them or gets it wrong (no seal, a wrong-size numeral, a
// smeared border, no thread): shapes, never colour alone. On a practice round the tell is circled in pencil.
//
// params (shared/play/count.js gen): { art, label, scale, target, par, beat, gapMs, limitMs, practice, reduced,
// bills: [{ d, f, s }] }. mount(el, params, api) → { slots, inputs(), frame(t), end(t), destroy() }; api is the stage's.
import { COUNT, COUNT_ARTS, COUNT_FLICK, COUNT_LABELS, COUNT_TELLS, COUNT_WORDS, NOTE_WORDS, artOf, countHands, countHint, countWalk, flickOf, parFor, squareAt } from '/shared/play/count.js';
import { formatMoney } from '/shared/format.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const BW = 200; // a bill
const BH = 86;
const HX = 132; // the hand: the centre of the bill in play
const HY = 150;
const PX = 132; // the pile's centre on the table
const PY = 52;
const PS = 0.56; // the pile is further down the table
const PILE_ROT = -2.5; // a squared pile sits a little off true
const PILE_DY = 1.6; // each bill on the pile sits this much higher: the pile's edge thickens as you count
const TX = 262; // the tally column
const WHEELS = 4;
let uid = 0;

// ───────────────────────────── small helpers ─────────────────────────────
const f1 = (x) => (Math.round(x * 10) / 10).toString();
/** A tiny seeded stream for the art (never the round's own numbers). */
function artRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const money = (n) => formatMoney(n);
const cents = (n) => `${Math.round(n).toLocaleString('en-US')}.00`;

// ───────────────────────────── the bill ─────────────────────────────
/** Each note's inks: the engraving, the paper's two tones, the seal. */
const NOTE_LOOK = {
  1: { ink: '#2f2925', paper: ['#f4ecda', '#e0d3b6'], seal: '#6d6152' },
  5: { ink: '#5c2417', paper: ['#f5e9d3', '#e3cfb1'], seal: '#9a4a2a' },
  10: { ink: '#47381a', paper: ['#f3eacd', '#dfcfa8'], seal: '#9a7a2c' },
  20: { ink: '#6f0f19', paper: ['#f6e8d7', '#e5cfbb'], seal: '#b0101c' },
  50: { ink: '#252d45', paper: ['#efeee4', '#d6d2c0'], seal: '#3e4c74' },
  100: { ink: '#1f1713', paper: ['#f4eacf', '#e0cfa6'], seal: '#a8842e' },
  500: { ink: '#4a1232', paper: ['#f3e6e0', '#ddcac0'], seal: '#7a1f52' }
};
/** A generic classical profile facing left, centred on its oval (nobody in particular). */
const HEAD = 'M-3 -15.6 C-6.4 -14.6 -8.4 -11.6 -8.6 -7.6 C-8.7 -6.6 -9 -5.8 -9.6 -4.8 L-12 -0.4 C-12.3 0.3 -11.9 0.9 -11.2 1 L-9.6 1.3 C-9.4 2 -9.6 2.6 -10.2 3.3 C-9.7 3.8 -9.5 4.2 -9.8 4.8 C-9.5 5.4 -9.4 6.1 -9.2 6.8 C-9.4 8.2 -9.2 9.6 -8 10.8 C-6.4 11.8 -4.2 12 -2.6 11.8 L-3 15 C-3.4 17 -4.6 19 -7 21 L15 21 C12 18.6 9.6 15.4 9 12 C11.6 9.6 13.6 5.6 13.6 0.6 C13.6 -9 7.6 -16.6 -3 -15.6 Z';
const HAIR = 'M-2 -14 C3 -15 9 -12 11.6 -6 M-3.6 -11.4 C1.4 -12.6 7 -10 10.2 -4 M0 -8.6 C4 -9 8.6 -6 10.8 -1 M8.4 3.6 C10.2 4.4 11.8 6.4 12.2 8.6 M6.6 6.2 C8.2 7 9.2 8.6 9.4 10';
const EAR = 'M3.4 -2.8 C6 -4 8 -1.6 7.2 1.2 C6.7 3 5 3.6 4.2 2.6';
/** A laurel band round the head, back to front: leaf centres and turns. */
const LAUREL = [[10.6, -7, 60], [8, -10.8, 40], [4.6, -13.2, 20], [0.8, -14.4, 5], [-2.8, -14.2, -15]];

function billSvg(b, g, practice) {
  const L = NOTE_LOOK[b.d] || NOTE_LOOK[20];
  const rng = artRng(b.s);
  const ink = L.ink;
  const num = String(b.d);
  const big = num.length === 1 ? 27 : num.length === 2 ? 23 : 17.5;
  const word = NOTE_WORDS[b.d] || num;
  const letters = 'ABCDEFGHKLMN';
  const serial = `${letters[b.s % 12]}${String(b.s % 100000000).padStart(8, '0')}${letters[(b.s >>> 5) % 12]}`;
  const fake = b.f || '';
  // the guilloche: fine waves across the middle panel
  let waves = '';
  for (let k = 0; k < 7; k++) {
    const y = 26 + k * 6;
    const a = 7 + (k % 3) * 2;
    waves += `<path d="M8 ${y} C30 ${y - a} 48 ${y + a} 70 ${y} S112 ${y - a} 134 ${y} S176 ${y + a} 192 ${y}" stroke="${ink}" stroke-opacity=".13" stroke-width=".45" fill="none"/>`;
  }
  // the left rosette
  let rosette = '';
  for (let k = 0; k < 6; k++) rosette += `<ellipse rx="8.6" ry="3.1" transform="rotate(${k * 30})" fill="none" stroke="${ink}" stroke-opacity=".55" stroke-width=".42"/>`;
  // the seal: a toothed ring, an inner ring and the port's anchor
  let teeth = '';
  for (let k = 0; k < 36; k++) {
    const a = (k * 10 * Math.PI) / 180;
    const r = k % 2 ? 11.2 : 12.8;
    teeth += `${k ? 'L' : 'M'}${f1(Math.cos(a) * r)} ${f1(Math.sin(a) * r)} `;
  }
  const seal = fake === 'seal' ? '' : `<g class="cntb__seal" transform="translate(160 41)">
      <path d="${teeth}Z" fill="${L.seal}" fill-opacity=".86" stroke="${ink}" stroke-width=".5"/>
      <circle r="9.2" fill="none" stroke="${L.paper[0]}" stroke-opacity=".8" stroke-width=".7"/>
      <circle r="7.6" fill="none" stroke="${L.paper[0]}" stroke-opacity=".45" stroke-width=".4" stroke-dasharray=".8 .9"/>
      <g fill="none" stroke="${L.paper[0]}" stroke-width="1.15" stroke-linecap="round">
        <circle cx="0" cy="-5.2" r="1.5"/><path d="M0 -3.7 V5.6 M-3.6 -2.2 H3.6 M-5.4 1.8 Q-4.6 6.2 0 6.2 Q4.6 6.2 5.4 1.8"/>
        <path d="M-6.4 3 L-5.4 1.6 L-4.2 2.8 M6.4 3 L5.4 1.6 L4.2 2.8" stroke-width=".9"/>
      </g>
    </g>`;
  const thread = fake === 'thread' ? '' : `<g class="cntb__thread"><rect x="50.6" y="7.5" width="4.8" height="71" fill="${ink}" fill-opacity=".92"/>
      ${Array.from({ length: 12 }, (_, k) => `<rect x="52.2" y="${f1(10 + k * 5.8)}" width="1.6" height="2.6" fill="${L.paper[0]}" fill-opacity=".75"/>`).join('')}</g>`;
  const brSize = fake === 'numeral' ? f1(big * 0.5) : big;
  // the border band: crisp all round, or smeared down the left side on a fake
  const band = `<path d="M3 3 H197 V83 H3 Z M7.5 7.5 V78.5 H192.5 V7.5 Z" fill="url(#${g}-band)" fill-rule="evenodd"/>`;
  const smear = fake === 'border' ? `<g class="cntb__smear">
      <rect x="0" y="0" width="74" height="86" fill="url(#${g}-paperv)"/>
      <g filter="url(#${g}-smear)" opacity=".85">
        <path d="M5 4 C3 18 8 30 4 46 S7 70 4 82 M9 6 C12 20 7 36 10 52 S8 72 11 80" stroke="${ink}" stroke-width="3.2" fill="none"/>
        <path d="M6 3.5 H70 M5 82.5 H66" stroke="${ink}" stroke-width="2.6" fill="none"/>
        <path d="M12 3 C30 5 44 2 62 4 M14 84 C30 82 44 85 60 83" stroke="${ink}" stroke-width="1.6" fill="none" opacity=".7"/>
      </g>
      <path d="M2.4 3 H72 M2.4 83 H70 M3 3 V83" stroke="${ink}" stroke-opacity=".5" stroke-width=".9" fill="none" transform="translate(1.6 1.2)"/>
    </g>` : '';
  // age: a fold, and sometimes a dog-eared corner
  const fold = 64 + (b.s % 70);
  const dog = (b.s >>> 3) % 3 === 0;
  // practice: the tell circled in pencil
  const ring = { seal: [160, 41, 17, 17], numeral: [174, 69, 20, 12], border: [10, 43, 11, 40], thread: [53, 43, 8, 40] }[fake];
  const pencil = practice && ring ? `<g class="cntb__pencil" fill="none" stroke="#3b3733" stroke-linecap="round">
      <ellipse cx="${ring[0]}" cy="${ring[1]}" rx="${ring[2]}" ry="${ring[3]}" stroke-width="1.5" stroke-opacity=".85" transform="rotate(-6 ${ring[0]} ${ring[1]})"/>
      <ellipse cx="${ring[0] + 0.8}" cy="${ring[1] - 0.6}" rx="${ring[2] + 1.4}" ry="${ring[3] + 0.8}" stroke-width=".9" stroke-opacity=".6" transform="rotate(4 ${ring[0]} ${ring[1]})"/>
    </g>` : '';
  let fibres = '';
  for (let k = 0; k < 14; k++) {
    const x = rng() * 30;
    const y = rng() * 30;
    const a = rng() * Math.PI;
    fibres += `<path d="M${f1(x)} ${f1(y)} q${f1(Math.cos(a) * 2)} ${f1(Math.sin(a) * 2 - 0.6)} ${f1(Math.cos(a) * 3.4)} ${f1(Math.sin(a) * 3.4)}" stroke="${k % 2 ? '#b0101c' : '#3e4c74'}" stroke-opacity=".3" stroke-width=".35" fill="none"/>`;
  }
  return `<svg class="cntb" viewBox="0 0 ${BW} ${BH}" aria-hidden="true">
    <defs>
      <linearGradient id="${g}-paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${L.paper[0]}"/><stop offset=".6" stop-color="${L.paper[1]}"/><stop offset="1" stop-color="${L.paper[1]}"/></linearGradient>
      <linearGradient id="${g}-paperv" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${L.paper[0]}"/><stop offset=".8" stop-color="${L.paper[0]}"/><stop offset="1" stop-color="${L.paper[0]}" stop-opacity="0"/></linearGradient>
      <radialGradient id="${g}-age" cx="50%" cy="48%" r="70%"><stop offset=".55" stop-color="#7a6040" stop-opacity="0"/><stop offset="1" stop-color="#7a6040" stop-opacity=".32"/></radialGradient>
      <pattern id="${g}-band" width="4.5" height="4.5" patternUnits="userSpaceOnUse"><rect width="4.5" height="4.5" fill="${ink}" fill-opacity=".1"/><circle cx="2.25" cy="2.25" r="1.45" fill="none" stroke="${ink}" stroke-width=".55"/><circle cx="2.25" cy="2.25" r=".45" fill="${ink}"/></pattern>
      <pattern id="${g}-hatch" width="3" height="1.5" patternUnits="userSpaceOnUse"><path d="M0 .75 H3" stroke="${ink}" stroke-opacity=".5" stroke-width=".42"/></pattern>
      <pattern id="${g}-fibre" width="30" height="30" patternUnits="userSpaceOnUse">${fibres}</pattern>
      <clipPath id="${g}-oval"><ellipse cx="100" cy="47" rx="16" ry="18.5"/></clipPath>
      ${fake === 'border' ? `<filter id="${g}-smear" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.5"/></filter>` : ''}
    </defs>
    <rect width="${BW}" height="${BH}" rx="2.5" fill="url(#${g}-paper)"/>
    <rect width="${BW}" height="${BH}" fill="url(#${g}-fibre)"/>
    ${waves}
    ${band}
    <rect x="3" y="3" width="194" height="80" rx="1.5" fill="none" stroke="${ink}" stroke-width="1.05"/>
    <rect x="7.5" y="7.5" width="185" height="71" fill="none" stroke="${ink}" stroke-width=".6"/>
    ${smear}
    <text class="cntb__bank" x="100" y="16.6" text-anchor="middle" fill="${ink}">${esc(COUNT_WORDS.bank)}</text>
    <text class="cntb__note" x="100" y="22.6" text-anchor="middle" fill="${ink}">${esc(COUNT_WORDS.note)}</text>
    <g class="cntb__oval">
      <ellipse cx="100" cy="47" rx="18.8" ry="21.3" fill="none" stroke="${ink}" stroke-width=".7" stroke-dasharray=".9 .7"/>
      <ellipse cx="100" cy="47" rx="16" ry="18.5" fill="${L.paper[0]}" stroke="${ink}" stroke-width="1"/>
      <g clip-path="url(#${g}-oval)">
        <rect x="80" y="26" width="40" height="42" fill="url(#${g}-hatch)"/>
        <g transform="translate(101 47.5) scale(1.02)">
          <path d="${HEAD}" fill="${ink}" fill-opacity=".9"/>
          <path d="M-12 19.5 C-8 15.6 10 15.2 16 19.5 L16 24 L-12 24 Z" fill="${ink}" fill-opacity=".9"/>
          <path d="${HAIR}" stroke="${L.paper[0]}" stroke-opacity=".5" stroke-width=".5" fill="none" stroke-linecap="round"/>
          <path d="${EAR}" stroke="${L.paper[0]}" stroke-opacity=".6" stroke-width=".6" fill="none"/>
          <path d="M-7.6 -5.3 L-5.4 -5" stroke="${L.paper[0]}" stroke-opacity=".7" stroke-width=".55" stroke-linecap="round"/>
          <path d="M-8.2 -7.4 C-7.4 -7.9 -6.2 -7.9 -5.2 -7.4" stroke="${L.paper[0]}" stroke-opacity=".4" stroke-width=".45" fill="none"/>
          <path d="M-2.6 11.8 C1 12.6 5 12.4 9 12" stroke="${L.paper[0]}" stroke-opacity=".3" stroke-width=".45" fill="none"/>
          ${LAUREL.map(([x, y, r]) => `<ellipse cx="${x}" cy="${y}" rx="2.6" ry="1.05" transform="rotate(${r} ${x} ${y})" fill="${L.paper[0]}" fill-opacity=".55"/>`).join('')}
        </g>
      </g>
    </g>
    <g transform="translate(29 53)">${rosette}<circle r="2.2" fill="${ink}" fill-opacity=".75"/></g>
    <path d="M70 70 H130 L127 73.6 L130 77.2 H70 L73 73.6 Z" fill="${ink}" fill-opacity=".1" stroke="${ink}" stroke-width=".5"/>
    <text class="cntb__word" x="100" y="75.7" text-anchor="middle" fill="${ink}">${esc(word)}</text>
    <text class="cntb__num" x="11" y="${num.length === 3 ? 28 : 31}" font-size="${big}" fill="${ink}">${num}</text>
    <text class="cntb__num" x="189.5" y="${fake === 'numeral' ? 71 : 76}" font-size="${brSize}" text-anchor="end" fill="${ink}">${num}</text>
    <text class="cntb__serial" x="189" y="16" text-anchor="end" fill="${L.seal}">${serial}</text>
    <text class="cntb__serial" x="12" y="75" fill="${L.seal}">${serial}</text>
    ${thread}
    ${seal}
    <path d="M${fold} 0 V${BH}" stroke="#fff" stroke-opacity=".3" stroke-width=".8"/><path d="M${fold + 0.9} 0 V${BH}" stroke="#2a1d10" stroke-opacity=".12" stroke-width=".9"/>
    <rect width="${BW}" height="${BH}" rx="2.5" fill="url(#${g}-age)"/>
    ${dog ? `<path d="M${BW - 9} 0 L${BW} 0 L${BW} 9 Z" fill="#000" fill-opacity=".55"/><path d="M${BW - 9} 0 L${BW} 9 L${BW - 8} 8 Z" fill="${L.paper[1]}" stroke="#2a1d10" stroke-opacity=".3" stroke-width=".4"/>` : ''}
    ${pencil}
    <g class="cntb__stamp" transform="translate(100 44) rotate(-9)"><rect x="-44" y="-13" width="88" height="26" rx="3"/><text y="7" text-anchor="middle">${esc(COUNT_WORDS.stamp)}</text></g>
  </svg>`;
}

// ───────────────────────────── the scenes ─────────────────────────────
/** Wood grain across the frame: long soft waves, light and dark. */
function grain(rng, { y0 = 0, y1 = H, n = 20, light = '#4a2412', dark = '#0b0402' } = {}) {
  let s = '';
  for (let k = 0; k < n; k++) {
    const y = y0 + ((y1 - y0) * (k + rng() * 0.8)) / n;
    const a = 2 + rng() * 5;
    s += `<path d="M-10 ${f1(y)} C80 ${f1(y - a)} 170 ${f1(y + a)} 260 ${f1(y - a * 0.5)} S340 ${f1(y + a)} 370 ${f1(y)}" stroke="${k % 3 ? dark : light}" stroke-opacity="${f1(0.25 + rng() * 0.35)}" stroke-width="${f1(0.5 + rng() * 1.8)}" fill="none"/>`;
  }
  return s;
}

/** What is left of the roll, lying on the bar past the hand: rolled notes, two red rubber bands; it thins as you count. */
function rollArt(id) {
  return `<g class="cnt-roll" data-roll>
      <ellipse cx="206" cy="224" rx="64" ry="9" fill="#000" opacity=".6" filter="url(#${id}-soft)"/>
      <g data-roll-body>
        <rect x="150" y="194" width="104" height="30" rx="5" fill="url(#${id}-rollside)" stroke="#2a1d10" stroke-width=".8"/>
        <path d="M154 199 H250 M154 207 H250 M154 215 H250" stroke="#6f5a3c" stroke-opacity=".35" stroke-width=".6"/>
        <path d="M156 196 L186 196 L183 222 L153 222 Z" fill="#6f0f19" fill-opacity=".1"/>
        <ellipse cx="152" cy="209" rx="8" ry="15" fill="url(#${id}-rollend)" stroke="#2a1d10" stroke-width=".8"/>
        <path d="M152 196 C158 199 158 219 152 222 M152 200 C155.4 202 155.4 216 152 218 M152 204.6 C153.6 206 153.6 212 152 213.4" stroke="#5a4630" stroke-width=".7" fill="none"/>
        <rect x="176" y="192.5" width="7" height="33" rx="2" fill="url(#${id}-band)"/>
        <rect x="222" y="192.5" width="7" height="33" rx="2" fill="url(#${id}-band)"/>
        <path d="M177.5 194 V224 M223.5 194 V224" stroke="#ff8a92" stroke-opacity=".45" stroke-width=".8"/>
      </g>
    </g>`;
}

/**
 * Over the bills in the hand (the roll's look): a black leather glove holds the stack, its thumb across the lower-left
 * corner of the bill on top (a seam, the knuckle catching the light), the glove's wrist strap and a shirt cuff with a
 * brass link at the frame's corner. The thumb lifts a hair as each bill slides out from under it.
 */
function overSvg(id, art) {
  if (art !== 'roll') return '';
  return `<svg class="cnt-over" viewBox="0 0 ${W} ${H}" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-glove" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#030202"/><stop offset=".38" stop-color="#1a1414"/><stop offset=".62" stop-color="#3a3030"/><stop offset=".8" stop-color="#1c1616"/><stop offset="1" stop-color="#060404"/></linearGradient>
      <linearGradient id="${id}-back" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a2222"/><stop offset=".5" stop-color="#110d0d"/><stop offset="1" stop-color="#030202"/></linearGradient>
      <linearGradient id="${id}-shirt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4ecda"/><stop offset="1" stop-color="#b9ad98"/></linearGradient>
      <linearGradient id="${id}-tbrassc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".5" stop-color="#d0a84e"/><stop offset="1" stop-color="#5a4210"/></linearGradient>
      <filter id="${id}-tblur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="2.6"/></filter>
    </defs>
    <g class="cnt-hand" data-thumb>
      <path d="M64 160 C72 170 58 190 40 206 L10 232 L-6 226 Z" fill="#000" opacity=".55" filter="url(#${id}-tblur)" transform="translate(5 5)"/>
      <g transform="translate(58 168) rotate(37)">
        <path d="M-10.5 5 C-10.5 -4 -5.6 -9.6 0 -9.6 C5.6 -9.6 10.5 -4 10.5 5 L11.8 34 C12.3 44 11.4 52 9.6 60 L-13 60 C-13.5 50 -13.2 42 -12 34 Z" fill="url(#${id}-glove)" stroke="#000" stroke-width=".8"/>
        <path d="M-7.6 -2.6 C-5 -8 5 -8 7.6 -2.6" stroke="#c9bbb0" stroke-opacity=".55" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <path d="M6.4 -4.6 C9.4 6 10.2 22 10 40" stroke="#a89890" stroke-opacity=".5" stroke-width="1.6" fill="none" stroke-linecap="round"/>
        <path d="M-10.6 19 C-4 21.4 5 21.4 11.2 18.6 M-10.8 23 C-3.6 25.4 5 25.2 11.4 22.6" stroke="#000" stroke-opacity=".7" stroke-width=".9" fill="none"/>
        <path d="M-10.2 20.4 C-4 22.6 5 22.6 11 20" stroke="#7a6c66" stroke-opacity=".55" stroke-width=".55" fill="none"/>
        <ellipse cx="4.2" cy="21.6" rx="4.4" ry="2" fill="#d8ccc2" opacity=".22"/>
        <path d="M-1.4 -8.6 C-2.4 8 -2.6 36 -2.4 60" stroke="#3a3232" stroke-width=".7" stroke-dasharray="1.4 1.2" fill="none"/>
      </g>
      <path d="M-14 190 C2 184 20 188 31 198 C40 206 44 218 44 234 L-14 234 Z" fill="url(#${id}-back)" stroke="#000" stroke-width=".8"/>
      <path d="M6 194 C16 195 25 200 31 208" stroke="#8a7a72" stroke-opacity=".45" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <path d="M-2 202 C10 203 19 209 24 219" stroke="#000" stroke-opacity=".6" stroke-width=".8" fill="none" stroke-dasharray="1.6 1.3"/>
      <path d="M-14 208 C-2 202 12 206 21 218 L24 234 L-14 234 Z" fill="#0b0808" stroke="#000" stroke-width=".7"/>
      <path d="M-12 210.6 C-1 205.4 11 209 18.6 219.4" stroke="#4a4040" stroke-width=".7" stroke-dasharray="1.6 1.2" fill="none"/>
      <path d="M-14 219 C-6 215 3 217 9.4 225 L11 234 L-14 234 Z" fill="url(#${id}-shirt)" stroke="#5a4630" stroke-opacity=".6" stroke-width=".6"/>
      <circle cx="-3" cy="225.6" r="2.5" fill="url(#${id}-tbrassc)" stroke="#2a1d06" stroke-width=".5"/>
    </g>
  </svg>`;
}

/** The envelope, torn open: kraft paper, a jagged mouth with the notes' edges in it, a broken wax seal. */
function envelopeArt(id) {
  let tear = 'M30 196';
  for (let x = 30, k = 0; x < 236; k++) {
    x += 5 + (k % 3) * 2;
    tear += ` L${Math.min(236, x)} ${k % 2 ? 196 : 191 + (k % 4)}`;
  }
  return `<g class="cnt-env">
      <ellipse cx="134" cy="232" rx="118" ry="12" fill="#000" opacity=".6" filter="url(#${id}-soft)"/>
      <path d="M38 191 L230 190 L232 200 L36 201 Z" fill="#efe3c6" stroke="#5a4630" stroke-width=".6"/>
      <path d="M44 189 L224 188 L226 196 L42 197 Z" fill="#e4d6b6" stroke="#5a4630" stroke-width=".5"/>
      <path d="M44 189 H224 M42 197 H226" stroke="#6f0f19" stroke-opacity=".5" stroke-width=".8"/>
      <path d="${tear} L236 240 L30 240 Z" fill="url(#${id}-kraft)" stroke="#3a2a16" stroke-width=".8"/>
      <path d="${tear}" fill="none" stroke="#f3e2bf" stroke-opacity=".6" stroke-width=".9" transform="translate(0 1.4)"/>
      <path d="M30 214 L133 226 L236 214" fill="none" stroke="#5a4020" stroke-opacity=".55" stroke-width="1"/>
      <g transform="translate(133 222)"><path d="M-9 -5 C-11 1 -6 8 0 8 C7 8 11 2 9 -5 C6 -9 -6 -9 -9 -5 Z" fill="#6e0910"/><path d="M-5 -3 L4 4 M3 -4 L-2 2" stroke="#2a0306" stroke-width="1"/><path d="M-6 -5 C-3 -7 2 -7 5 -5" stroke="#ff8a92" stroke-opacity=".4" stroke-width=".8" fill="none"/></g>
      <path d="M44 236 C60 230 90 232 120 230" stroke="#2a1d10" stroke-opacity=".25" stroke-width="5" fill="none" filter="url(#${id}-soft)"/>
    </g>`;
}

/** The register's cash drawer pulled open: slots of notes under spring clips, coin cups, the steel front and its lock. */
function drawerArt(id) {
  let slots = '';
  for (let k = 0; k < 5; k++) {
    const x = 22 + k * 44;
    slots += `<rect x="${x}" y="186" width="40" height="22" rx="2" fill="#0b0909" stroke="#3a3536" stroke-width=".8"/>
      <rect x="${x + 4}" y="188" width="32" height="18" fill="#d9ccb0" opacity="${f1(0.55 + (k % 3) * 0.12)}"/>
      <path d="M${x + 4} 191 H${x + 36} M${x + 4} 195 H${x + 36}" stroke="#6f5a3c" stroke-opacity=".4" stroke-width=".5"/>
      <path d="M${x + 20} 186 V201" stroke="url(#${id}-chrome)" stroke-width="3" stroke-linecap="round"/>
      <circle cx="${x + 20}" cy="201.5" r="2.4" fill="url(#${id}-chrome)" stroke="#111" stroke-width=".5"/>`;
  }
  let cups = '';
  for (let k = 0; k < 5; k++) {
    const x = 42 + k * 44;
    cups += `<ellipse cx="${x}" cy="219" rx="17" ry="6.5" fill="#0d0b0b" stroke="#4a4546" stroke-width=".8"/>`;
    for (let c = 0; c < 4; c++) cups += `<ellipse cx="${x - 8 + c * 5.4}" cy="${f1(219 + (c % 2) * 1.4)}" rx="4" ry="1.8" fill="${k < 2 ? '#d0a84e' : '#b9b6b0'}" stroke="#2a2a2a" stroke-width=".4"/>`;
  }
  return `<g class="cnt-drawer">
      <path d="M0 170 H268 V240 H0 Z" fill="#070606"/>
      <path d="M0 170.6 H268" stroke="url(#${id}-chrome)" stroke-width="1.6"/>
      <path d="M4 172 V240 M264 172 V240" stroke="#2a2627" stroke-width="3"/><path d="M5.6 172 V240 M262.4 172 V240" stroke="#8d8984" stroke-opacity=".45" stroke-width=".6"/>
      <rect x="10" y="180" width="248" height="60" rx="3" fill="url(#${id}-tray)" stroke="#000" stroke-width="1"/>
      <rect x="10" y="180" width="248" height="4" fill="url(#${id}-chrome)" opacity=".8"/>
      ${slots}${cups}
      <rect x="6" y="226" width="256" height="12" rx="2" fill="url(#${id}-chrome)" stroke="#111" stroke-width=".6"/>
      <circle cx="134" cy="232" r="3.4" fill="#2a2a2c" stroke="#d9d2c4" stroke-width=".7"/><path d="M134 230 V234" stroke="#d9d2c4" stroke-width=".9"/>
    </g>`;
}

/** Each scene's light: a bar lamp's amber, a desk lamp's brass, the street's sodium through the store's blinds. */
const LIGHT = { roll: '#ffc27a', envelope: '#ffe0a0', register: '#ff9a3c' };

/**
 * A hanging bar lamp at the top of the frame (the roll): an enamel shade, its lit rim and bulb, the light falling on
 * the table in a cone. Or a brass desk lamp on an arm from the left (the envelope), aimed at the blotter.
 */
function lampSvg(id, kind) {
  if (kind === 'pendant') {
    return `<g class="cnt-lampg">
      <path d="M22 26 L-30 236 L250 236 L96 26 Z" fill="url(#${id}-cone)" filter="url(#${id}-haze)" opacity=".75"/>
      <path d="M58 -12 V-2" stroke="#3a3232" stroke-width="1.6"/>
      <path d="M44 -4 L72 -4 L98 22 C80 27 36 27 18 22 Z" fill="#14100f" stroke="#000" stroke-width=".8"/>
      <path d="M46 -2.6 L52 -2.6 L30 20.6 L24 20" fill="#8a7a72" opacity=".35"/>
      <path d="M70 -3 L96 21" stroke="#d0a84e" stroke-opacity=".5" stroke-width=".8"/>
      <ellipse cx="58" cy="22.6" rx="40" ry="6.2" fill="#fff0c2" stroke="#2a2020" stroke-width="1"/>
      <ellipse cx="58" cy="22" rx="34" ry="4.6" fill="#ffd9a0"/>
      <ellipse cx="58" cy="21.4" rx="14" ry="4.4" fill="url(#${id}-bulbglow)"/>
      <ellipse cx="58" cy="26" rx="62" ry="16" fill="url(#${id}-bulbglow)" opacity=".35" filter="url(#${id}-blur)"/>
    </g>`;
  }
  return `<g class="cnt-lampg">
      <path d="M36 36 L-24 236 L232 236 L86 28 Z" fill="url(#${id}-cone)" filter="url(#${id}-haze)" opacity=".7"/>
      <ellipse cx="104" cy="132" rx="96" ry="52" fill="${LIGHT.envelope}" opacity=".12" filter="url(#${id}-blur)"/>
      <path d="M-14 74 C0 58 10 42 20 22" stroke="url(#${id}-brassv)" stroke-width="4.4" fill="none" stroke-linecap="round"/>
      <path d="M-13 72.6 C1 56.6 10.6 41 19.6 21.4" stroke="#fff0c2" stroke-opacity=".55" stroke-width=".8" fill="none"/>
      <circle cx="20" cy="21" r="3.8" fill="url(#${id}-brass)" stroke="#2a1d06" stroke-width=".6"/>
      <g transform="translate(50 22) rotate(26)">
        <path d="M-34 6 C-32 -10 -16 -20 0 -20 C16 -20 32 -10 34 6 Z" fill="url(#${id}-brass)" stroke="#2a1d06" stroke-width=".9"/>
        <path d="M-28 0 C-24 -10 -12 -16 0 -16" stroke="#fffaf0" stroke-opacity=".7" stroke-width="1.4" fill="none" stroke-linecap="round"/>
        <path d="M-33 6 C-31 -2 -26 -8 -20 -12" stroke="#5a4210" stroke-width=".6" fill="none"/>
        <ellipse cx="0" cy="6" rx="34" ry="6" fill="#fff6dc" stroke="#5a4210" stroke-width="1"/>
        <ellipse cx="0" cy="5.6" rx="28" ry="4.2" fill="#ffe7b0"/>
        <ellipse cx="0" cy="5.2" rx="11" ry="3.6" fill="url(#${id}-bulbglow)"/>
      </g>
      <ellipse cx="64" cy="42" rx="60" ry="22" fill="url(#${id}-bulbglow)" opacity=".3" filter="url(#${id}-blur)"/>
    </g>`;
}

/** The scene for an art: the surface, its light, its props, the gutter on the left, the source at the bottom. */
function sceneSvg(id, art) {
  const rng = artRng(art === 'roll' ? 11 : art === 'envelope' ? 23 : 37);
  const defs = `
    <radialGradient id="${id}-pool" cx="${PX}" cy="70" r="190" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffd2a0" stop-opacity=".3"/><stop offset=".4" stop-color="#d4142a" stop-opacity=".07"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <radialGradient id="${id}-vig" cx="45%" cy="40%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>
    <linearGradient id="${id}-brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".4" stop-color="#d0a84e"/><stop offset="1" stop-color="#5a4210"/></linearGradient>
    <linearGradient id="${id}-brassv" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a4210"/><stop offset=".45" stop-color="#e9cf86"/><stop offset="1" stop-color="#4a360c"/></linearGradient>
    <linearGradient id="${id}-chrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9e6e1"/><stop offset=".45" stop-color="#8d8984"/><stop offset=".55" stop-color="#5d5a57"/><stop offset="1" stop-color="#2a2827"/></linearGradient>
    <linearGradient id="${id}-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b7480"/><stop offset=".35" stop-color="#343a43"/><stop offset=".7" stop-color="#1c2026"/><stop offset="1" stop-color="#0e1013"/></linearGradient>
    <radialGradient id="${id}-hand" cx="${HX}" cy="${HY - 6}" r="150" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${LIGHT[art]}" stop-opacity=".34"/><stop offset=".45" stop-color="${LIGHT[art]}" stop-opacity=".12"/><stop offset="1" stop-color="${LIGHT[art]}" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${LIGHT[art]}" stop-opacity=".42"/><stop offset=".55" stop-color="${LIGHT[art]}" stop-opacity=".12"/><stop offset="1" stop-color="${LIGHT[art]}" stop-opacity="0"/></linearGradient>
    <radialGradient id="${id}-bulbglow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#fffaf0"/><stop offset=".3" stop-color="${LIGHT[art]}" stop-opacity=".9"/><stop offset="1" stop-color="${LIGHT[art]}" stop-opacity="0"/></radialGradient>
    <filter id="${id}-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="${id}-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7"/></filter>
    <filter id="${id}-haze" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>`;
  let body = '';
  let extra = '';
  if (art === 'envelope') {
    extra = `
      <linearGradient id="${id}-desk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e0e08"/><stop offset="1" stop-color="#0c0504"/></linearGradient>
      <linearGradient id="${id}-leather" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4a0f14"/><stop offset=".55" stop-color="#2e080b"/><stop offset="1" stop-color="#1c0507"/></linearGradient>
      <linearGradient id="${id}-kraft" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c49a5e"/><stop offset=".5" stop-color="#9c7440"/><stop offset="1" stop-color="#6a4a24"/></linearGradient>
      <radialGradient id="${id}-bulb" cx="22%" cy="0%" r="80%"><stop offset="0" stop-color="#fff6dc" stop-opacity=".7"/><stop offset=".35" stop-color="#ffd2a0" stop-opacity=".35"/><stop offset="1" stop-color="#ffd2a0" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-grip" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6a3416"/><stop offset=".6" stop-color="#3e1c0a"/><stop offset="1" stop-color="#1e0c04"/></linearGradient>`;
    let tooled = '';
    for (let k = 0; k < 26; k++) tooled += `<circle cx="${30 + k * 9}" cy="9" r=".8" fill="#d0a84e" opacity=".45"/>`;
    body = `<rect width="${W}" height="${H}" fill="url(#${id}-desk)"/>
      ${grain(rng, { n: 16, light: '#3a1a0c', dark: '#050201' })}
      <rect x="20" y="-4" width="244" height="${H + 8}" rx="4" fill="url(#${id}-leather)" stroke="#0a0203" stroke-width="2"/>
      <rect x="26" y="2" width="232" height="${H - 4}" rx="2" fill="none" stroke="#d0a84e" stroke-opacity=".4" stroke-width=".8"/>
      <rect x="29" y="5" width="226" height="${H - 10}" rx="1.5" fill="none" stroke="#d0a84e" stroke-opacity=".22" stroke-width=".5"/>
      ${tooled}
      <path d="M20 -4 L44 -4 L20 22 Z M264 -4 L240 -4 L264 22 Z" fill="#140406" opacity=".9"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-pool)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-hand)"/>
      <g class="cnt-gun" transform="translate(186 22) rotate(-12) scale(1.22)">
        <path d="M6 9 L60 4 L60 10 L28 13 L12 28 L0 27 Z" fill="#000" opacity=".55" transform="translate(4 7)" filter="url(#${id}-soft)"/>
        <path d="M6 8 C3 13 0 19 -2 24 C-2.6 25.6 -1 26.6 1 26.4 L6.6 26 C8 25.8 8.6 24.8 8.4 23.6 C8.2 19 9.4 14 12 10 Z" fill="url(#${id}-grip)" stroke="#120804" stroke-width=".6"/>
        <path d="M2.6 16 L8.6 14.6 M1.4 19 L8 17.6 M0.4 22 L7.6 20.8 M4 12.6 L1 24.6 M6.8 12.4 L4 25.6" stroke="#1a0a04" stroke-opacity=".7" stroke-width=".45"/>
        <path d="M4 -1 L26 -1 L26 9 L19 10 C17.6 10.2 16 10.4 14 10.4 L7 10.6 C5.6 10.6 4.6 9.6 4.4 8.2 Z" fill="url(#${id}-steel)" stroke="#05070a" stroke-width=".6"/>
        <path d="M26 0 H60 V4.6 H26 Z" fill="url(#${id}-steel)" stroke="#05070a" stroke-width=".6"/>
        <path d="M26 4.6 H44 C45 4.6 45.6 5.4 45.4 6.4 L45 7.4 H26 Z" fill="#23272d" stroke="#05070a" stroke-width=".5"/>
        <path d="M57 0 L58.4 -2 L59.6 0 Z" fill="#3a3f46"/>
        <rect x="11" y="-0.6" width="14" height="10.4" rx="2" fill="#2a2f36" stroke="#05070a" stroke-width=".6"/>
        <path d="M12.4 2 H23.6 M12.4 4.6 H23.6 M12.4 7.2 H23.6" stroke="#0b0d10" stroke-width=".8"/>
        <path d="M12.4 1.2 H23.6" stroke="#c9ccd1" stroke-opacity=".35" stroke-width=".5"/>
        <path d="M4.4 -1 L2 -4.4 C1.6 -5.2 2.4 -5.8 3.2 -5.2 L7 -1 Z" fill="#2a2f36" stroke="#05070a" stroke-width=".5"/>
        <path d="M12 10.4 C12 15.6 20.4 16 21.4 10.2" stroke="url(#${id}-steel)" stroke-width="1.5" fill="none"/>
        <path d="M15 10.4 C15.4 12.6 16.8 13.4 17.6 13.2" stroke="#2a2f36" stroke-width="1.1" fill="none" stroke-linecap="round"/>
        <path d="M27 0.8 H59" stroke="#e6e9ee" stroke-opacity=".45" stroke-width=".6"/>
        <circle cx="8" cy="3" r=".8" fill="#8d939b"/>
      </g>
      <g class="cnt-pen" transform="translate(222 150) rotate(62)">
        <rect x="0" y="-2.4" width="44" height="4.8" rx="2.4" fill="#120808" stroke="#3a0408" stroke-width=".5"/>
        <rect x="28" y="-2.6" width="3" height="5.2" fill="url(#${id}-brassv)"/>
        <path d="M44 -2 L52 0 L44 2 Z" fill="url(#${id}-brass)"/>
        <path d="M3 -1.4 H40" stroke="#fff" stroke-opacity=".22" stroke-width=".6"/>
      </g>
      ${envelopeArt(id)}
      ${lampSvg(id, 'desk')}`;
  } else if (art === 'register') {
    extra = `
      <linearGradient id="${id}-counter" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1416"/><stop offset="1" stop-color="#0d0909"/></linearGradient>
      <linearGradient id="${id}-enamel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2426"/><stop offset=".6" stop-color="#151112"/><stop offset="1" stop-color="#050404"/></linearGradient>
      <linearGradient id="${id}-tray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a3536"/><stop offset="1" stop-color="#151213"/></linearGradient>
      <radialGradient id="${id}-key" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffaf0"/><stop offset=".7" stop-color="#d9cfbd"/><stop offset="1" stop-color="#8f8676"/></radialGradient>
      <linearGradient id="${id}-brassr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".45" stop-color="#d0a84e"/><stop offset="1" stop-color="#6a4e14"/></linearGradient>
      <pattern id="${id}-fleck" width="14" height="14" patternUnits="userSpaceOnUse"><circle cx="3" cy="4" r=".6" fill="#ece3d3" opacity=".08"/><circle cx="10" cy="9" r=".5" fill="#ff3b4a" opacity=".1"/><circle cx="7" cy="12" r=".4" fill="#ece3d3" opacity=".06"/></pattern>`;
    // the key bank: two rows of amount keys, NO SALE in red, the brass TOTAL bar; the tape curls out of its slot
    const amounts = [['1', '2', '5', '10', '20', '50', '100'], ['.01', '.05', '.10', '.25', '.50', '1', '5']];
    let keys = '';
    amounts.forEach((row, r) => row.forEach((a, k) => {
      const x = 8 + k * 17;
      const y = -3 + r * 12;
      keys += `<rect x="${x}" y="${y}" width="14" height="9" rx="2" fill="#0b0909" stroke="url(#${id}-chrome)" stroke-width="1"/><rect x="${x + 1.4}" y="${y + 1}" width="11.2" height="6.4" rx="1.4" fill="url(#${id}-key)"/>
        <text class="cnt__key" x="${x + 7}" y="${y + 6.2}" text-anchor="middle">${a}</text>`;
    }));
    let blinds = '';
    for (let k = 0; k < 7; k++) blinds += `<path d="M${-60 + k * 40} -10 L${-38 + k * 40} -10 L${132 + k * 40} 240 L${110 + k * 40} 240 Z"/>`;
    body = `<rect width="${W}" height="${H}" fill="url(#${id}-counter)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-fleck)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-pool)"/>
      <g class="cnt-blinds" fill="${LIGHT.register}" opacity=".13" filter="url(#${id}-haze)">${blinds}</g>
      <rect width="${W}" height="${H}" fill="url(#${id}-hand)"/>
      <ellipse cx="300" cy="10" rx="120" ry="70" fill="#ff3b4a" opacity=".16" filter="url(#${id}-blur)"/>
      <ellipse cx="250" cy="120" rx="70" ry="14" fill="#ff3b4a" opacity=".07" filter="url(#${id}-blur)"/>
      <g class="cnt-regbody" transform="translate(0 6)">
        <path d="M-6 -10 H272 V24 C272 28 270 30 266 30 H-6 Z" fill="url(#${id}-enamel)" stroke="#000" stroke-width="1"/>
        <path d="M2 -10 V25 H262" fill="none" stroke="#d0a84e" stroke-opacity=".4" stroke-width=".6"/>
        <path d="M-6 30 H268" stroke="url(#${id}-chrome)" stroke-width="2.6"/>
        ${keys}
        <rect x="130" y="-3" width="26" height="21" rx="2.4" fill="#0b0909" stroke="url(#${id}-chrome)" stroke-width="1.1"/>
        <rect x="131.6" y="-1.6" width="22.8" height="18.2" rx="1.8" fill="#9c0d1d"/>
        <path d="M132 -1 H154" stroke="#ffd9d2" stroke-opacity=".45" stroke-width=".7"/>
        <text class="cnt__key cnt__key--red" x="143" y="6.4" text-anchor="middle">${esc(COUNT_WORDS.noSale.split(' ')[0])}</text>
        <text class="cnt__key cnt__key--red" x="143" y="12.6" text-anchor="middle">${esc(COUNT_WORDS.noSale.split(' ').slice(1).join(' '))}</text>
        <rect x="162" y="-2" width="58" height="19" rx="3" fill="url(#${id}-brassr)" stroke="#2a1d06" stroke-width=".9"/>
        <path d="M165 0 H217" stroke="#fffaf0" stroke-opacity=".6" stroke-width=".8"/>
        <text class="cnt__key cnt__key--total" x="191" y="11" text-anchor="middle">${esc(COUNT_WORDS.total)}</text>
        <rect x="230" y="2" width="30" height="5" rx="1" fill="#050404" stroke="url(#${id}-chrome)" stroke-width=".8"/>
        <path d="M236 6 C236 16 240 22 246 30 C250 36 252 42 250 50 L258 50 C260 42 258 34 254 28 C249 20 246 14 246 6 Z" fill="#ece3d3" stroke="#8f8676" stroke-width=".5"/>
        <path d="M239 12 H246 M240.6 17 H248 M243 22 H251" stroke="#2a2420" stroke-opacity=".45" stroke-width=".7"/>
      </g>
      <g class="cnt-bottle" transform="translate(236 72)">
        <ellipse cx="0" cy="34" rx="13" ry="4" fill="#000" opacity=".6" filter="url(#${id}-soft)"/>
        <path d="M-9 34 L-9 4 Q-9 -2 -3 -6 L-3 -22 L3 -22 L3 -6 Q9 -2 9 4 L9 34 Z" fill="#3a1206" fill-opacity=".85" stroke="#d0a84e" stroke-opacity=".35" stroke-width=".7"/>
        <rect x="-8" y="8" width="16" height="16" fill="#ece3d3" opacity=".85"/><path d="M-6 12 H6 M-5 16 H5 M-6 20 H6" stroke="#6e0910" stroke-width="1"/>
        <rect x="-3.6" y="-26" width="7.2" height="5" rx="1" fill="#6e0910"/>
        <path d="M-6 -2 Q-7 14 -6 30" stroke="#fff" stroke-opacity=".3" stroke-width="1.2" fill="none"/>
        <path d="M5 -2 Q6.4 14 5.4 30" stroke="${LIGHT.register}" stroke-opacity=".5" stroke-width="1" fill="none"/>
      </g>
      ${drawerArt(id)}`;
  } else {
    extra = `
      <linearGradient id="${id}-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c140b"/><stop offset=".55" stop-color="#1e0d07"/><stop offset="1" stop-color="#120604"/></linearGradient>
      <linearGradient id="${id}-rollside" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfc2a2"/><stop offset=".3" stop-color="#efe5cc"/><stop offset=".7" stop-color="#d9caa7"/><stop offset="1" stop-color="#8f7c5c"/></linearGradient>
      <radialGradient id="${id}-rollend" cx="40%" cy="40%" r="70%"><stop offset="0" stop-color="#efe5cc"/><stop offset="1" stop-color="#a8956f"/></radialGradient>
      <linearGradient id="${id}-band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a060c"/><stop offset=".5" stop-color="#d4142a"/><stop offset="1" stop-color="#5a060c"/></linearGradient>
      <radialGradient id="${id}-whisky" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#e0902e" stop-opacity=".85"/><stop offset="1" stop-color="#7a3a0c" stop-opacity=".8"/></radialGradient>`;
    body = `<rect width="${W}" height="${H}" fill="url(#${id}-wood)"/>
      ${grain(rng, { n: 22 })}
      <rect width="${W}" height="${H}" fill="url(#${id}-pool)"/>
      <rect width="${W}" height="${H}" fill="url(#${id}-hand)"/>
      <g class="cnt-glass" transform="translate(46 70)">
        <ellipse cx="4" cy="6" rx="22" ry="20" fill="#000" opacity=".55" filter="url(#${id}-soft)"/>
        <circle r="20" fill="#ece3d3" fill-opacity=".06" stroke="#ece3d3" stroke-opacity=".55" stroke-width="1.2"/>
        <circle r="16.5" fill="url(#${id}-whisky)"/>
        <rect x="-7" y="-8" width="12" height="11" rx="2" transform="rotate(18)" fill="#fffaf0" fill-opacity=".35" stroke="#fffaf0" stroke-opacity=".6" stroke-width=".6"/>
        <path d="M-14 -8 A16 16 0 0 1 -4 -16" stroke="#fff" stroke-opacity=".75" stroke-width="1.6" fill="none" stroke-linecap="round"/>
        <circle r="18.4" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="2.4"/>
      </g>
      <g class="cnt-tray" transform="translate(236 30)">
        <ellipse cx="3" cy="5" rx="19" ry="14" fill="#000" opacity=".55" filter="url(#${id}-soft)"/>
        <ellipse rx="18" ry="13" fill="#1a1414" stroke="#8a7a72" stroke-opacity=".6" stroke-width="1.2"/>
        <ellipse rx="12" ry="8" fill="#0a0808"/>
        <circle cx="-3" cy="1" r="2" fill="#5a5250" opacity=".7"/><circle cx="2" cy="-1" r="1.4" fill="#6a625e" opacity=".6"/>
        <g transform="rotate(-24)"><rect x="-26" y="-1.8" width="24" height="3.6" rx="1" fill="#ece3d3"/><rect x="-10" y="-1.8" width="8" height="3.6" fill="#c9a26a"/>
          <circle cx="-26" cy="0" r="2.2" fill="#ff3b4a" class="cnt-ember"/><circle cx="-26" cy="0" r="5" fill="#ff3b4a" opacity=".25" class="cnt-ember"/></g>
      </g>
      <g class="cnt-smoke" fill="none" stroke="#ece3d3" stroke-linecap="round">
        <path d="M212 40 C206 30 218 22 210 12 S214 -4 206 -10" stroke-opacity=".16" stroke-width="3"/>
        <path d="M213 40 C209 32 216 26 212 18 S216 6 210 -4" stroke-opacity=".12" stroke-width="1.4"/>
      </g>
      <g class="cnt-gutter"><rect x="0" y="0" width="16" height="${H}" fill="#060303"/>
        ${Array.from({ length: 26 }, (_, k) => `<path d="M1.5 ${4 + k * 9} H14.5" stroke="#2a2020" stroke-width="2"/>`).join('')}
        <path d="M16.5 0 V${H}" stroke="url(#${id}-brassv)" stroke-width="2.2"/><path d="M1 0 V${H}" stroke="#4a360c" stroke-width="1"/></g>
      ${rollArt(id)}
      ${lampSvg(id, 'pendant')}`;
  }
  return `<svg class="cnt-scene" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>${defs}${extra}</defs>
    ${body}
    <ellipse cx="${PX}" cy="${PY + 6}" rx="70" ry="26" fill="#000" opacity=".28" filter="url(#${id}-soft)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-vig)"/>
  </svg>`;
}

// ───────────────────────────── the tally: the target, the counter, the tape ─────────────────────────────
function tallySvg(id, art, label, target) {
  const brass = art === 'register' ? `url(#${id}-tchrome)` : `url(#${id}-tbrass)`;
  let wheels = '';
  for (let k = 0; k < WHEELS; k++) {
    const x = 286 + k * 15;
    let strip = '';
    for (let d = 0; d <= 10; d++) strip += `<text class="cnt__digit" x="${x + 6.5}" y="${88 + d * 20}" text-anchor="middle">${d % 10}</text>`;
    wheels += `<rect x="${x}" y="68" width="13" height="26" rx="1.5" fill="#0b0909"/>
      <g clip-path="url(#${id}-win)"><g class="cnt__wheel" data-wheel="${k}">${strip}</g></g>`;
  }
  const head = {
    roll: `<g transform="rotate(-3 310 32)">
        <path d="M270 8 L350 6 L352 56 L272 58 Z" fill="url(#${id}-napkin)" stroke="#8f8676" stroke-opacity=".5" stroke-width=".6"/>
        <path d="M272 14 L350 12 M273 52 L351 50" stroke="#b9ad98" stroke-opacity=".5" stroke-width=".5" stroke-dasharray="1.6 1.4"/>
        <text class="cnt__pencil cnt__pencil--label" x="311" y="26" text-anchor="middle">${esc(COUNT_LABELS[label])}</text>
        <text class="cnt__pencil cnt__pencil--sum" x="311" y="47" text-anchor="middle" data-target>${esc(money(target))}</text>
        <path d="M284 50 Q311 54 340 49" stroke="#3b3733" stroke-opacity=".7" stroke-width="1" fill="none"/>
      </g>`,
    envelope: `<g transform="rotate(2 310 32)">
        <rect x="271" y="8" width="78" height="48" rx="1.5" fill="url(#${id}-napkin)" stroke="#5a4630" stroke-opacity=".5" stroke-width=".6"/>
        <path d="M278 4 L278 22 Q278 25 281 25 L285 25 Q288 25 288 22 L288 8" fill="none" stroke="url(#${id}-tbrass)" stroke-width="1.6"/>
        <text class="cnt__type cnt__type--label" x="311" y="31" text-anchor="middle">${esc(COUNT_LABELS[label])}</text>
        <text class="cnt__type cnt__type--sum" x="310" y="49" text-anchor="middle" data-target>${esc(money(target))}</text>
      </g>`,
    register: `<g>
        <rect x="268" y="6" width="84" height="52" rx="3" fill="#0b0909" stroke="url(#${id}-tchrome)" stroke-width="1.6"/>
        <text class="cnt__flaglabel" x="310" y="20" text-anchor="middle">${esc(COUNT_LABELS[label])}</text>
        <rect x="274" y="25" width="72" height="26" rx="1.5" fill="#1c1617"/>
        <text class="cnt__flags" x="310" y="45" text-anchor="middle" data-target>${esc(money(target))}</text>
        <path d="M274 38 H346" stroke="#000" stroke-opacity=".35" stroke-width=".6"/>
      </g>`
  }[art];
  const pencil = art === 'roll';
  return `<svg class="cnt-tally" viewBox="${TX} 0 ${W - TX} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-tbrass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".35" stop-color="#d0a84e"/><stop offset=".75" stop-color="#8a6a20"/><stop offset="1" stop-color="#4a360c"/></linearGradient>
      <linearGradient id="${id}-tchrome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2efea"/><stop offset=".45" stop-color="#9a9691"/><stop offset=".55" stop-color="#666360"/><stop offset="1" stop-color="#2a2827"/></linearGradient>
      <linearGradient id="${id}-napkin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f6efe0"/><stop offset="1" stop-color="#d9ceb8"/></linearGradient>
      <linearGradient id="${id}-roller" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".85"/><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></linearGradient>
      <linearGradient id="${id}-paper" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#d9ceb8"/><stop offset=".2" stop-color="#f3ecdd"/><stop offset=".85" stop-color="#ece3d3"/><stop offset="1" stop-color="#c9bba5"/></linearGradient>
      <linearGradient id="${id}-fade" x1="0" y1="0" x2="0" y2="1"><stop offset=".7" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <mask id="${id}-tapefade"><rect x="${TX}" y="96" width="${W - TX}" height="${H - 96}" fill="url(#${id}-fade)"/></mask>
      <clipPath id="${id}-win"><rect x="${TX}" y="68" width="${W - TX}" height="26"/></clipPath>
      <clipPath id="${id}-tapeclip"><rect x="276" y="98" width="68" height="${H - 98}"/></clipPath>
      <filter id="${id}-tsoft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2"/></filter>
    </defs>
    <g mask="url(#${id}-tapefade)">
      <path d="M278 100 L342 100 L344 ${H} L276 ${H} Z" fill="#000" opacity=".5" filter="url(#${id}-tsoft)" transform="translate(3 4)"/>
      <rect x="276" y="96" width="68" height="${H - 96}" fill="${pencil ? `url(#${id}-napkin)` : `url(#${id}-paper)`}"/>
      ${pencil ? Array.from({ length: 12 }, (_, k) => `<path d="M278 ${112 + k * 11} H342" stroke="#9fb4c8" stroke-opacity=".35" stroke-width=".5"/>`).join('') + `<path d="M290 98 V${H}" stroke="#d4142a" stroke-opacity=".3" stroke-width=".6"/>` : ''}
      <g clip-path="url(#${id}-tapeclip)"><g class="cnt__lines" data-lines></g></g>
    </g>
    ${head}
    <g class="cnt__counter">
      <rect x="270" y="62" width="80" height="38" rx="5" fill="#000" opacity=".5" filter="url(#${id}-tsoft)" transform="translate(2 3)"/>
      <rect x="270" y="62" width="80" height="38" rx="5" fill="${brass}" stroke="#2a1d06" stroke-width=".8"/>
      <rect x="273" y="65" width="74" height="32" rx="3.5" fill="none" stroke="#fff6dc" stroke-opacity=".35" stroke-width=".6"/>
      <text class="cnt__dollar" x="279.5" y="87" text-anchor="middle">$</text>
      ${wheels}
      <rect x="286" y="68" width="58" height="26" fill="url(#${id}-roller)" pointer-events="none"/>
      <path d="M285 81 H345" stroke="#ff3b4a" stroke-opacity=".25" stroke-width=".5"/>
      <rect class="cnt__glass" x="285" y="67" width="60" height="28" rx="2" fill="none" stroke="#000" stroke-width="1.2"/>
    </g>
  </svg>`;
}

const padHtml = (hint) => `<div class="cnt-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="cnt-pad__tells"><b>${esc(COUNT_WORDS.fakes)}</b> ${Object.values(COUNT_TELLS).map((t) => `<i>${esc(t)}</i>`).join('')}</span>
    <span class="cnt-pad__par"><i aria-hidden="true"></i>${esc(COUNT_WORDS.par)}</span>
    <span class="cnt-pad__cue" aria-hidden="true"><span class="cnt-pad__chev cnt-pad__chev--l"><i></i><i></i></span><b>${esc(COUNT_WORDS.swipe)}</b><span class="cnt-pad__chev cnt-pad__chev--u"><i></i><i></i></span></span>
    <span class="cnt-pad__btns">
      <span class="cnt-pad__btn cnt-pad__btn--toss" data-c="toss"><em aria-hidden="true"></em>${esc(COUNT_WORDS.toss)}</span>
      <span class="cnt-pad__btn cnt-pad__btn--count" data-c="count"><em aria-hidden="true"></em>${esc(COUNT_WORDS.count)}</span>
      <span class="cnt-pad__btn cnt-pad__btn--square" data-c="square"><em aria-hidden="true"></em>${esc(COUNT_WORDS.square)}</span>
    </span>
    <span class="cnt-pad__keys">${esc(COUNT_WORDS.keys)}</span>
  </div>`;

// ───────────────────────────── the round ─────────────────────────────
export default function mount(el, params, api) {
  const id = `cnt${++uid}`;
  const art = Object.hasOwn(COUNT_ARTS, api.art) ? api.art : artOf(params);
  const label = Object.hasOwn(COUNT_LABELS, params.label) ? params.label : COUNT_ARTS[art].label;
  const bills = params.bills || [];
  const n = bills.length;
  const target = params.target;
  const gap = params.gapMs ?? COUNT.gapMs;
  const limit = params.limitMs ?? api.limit;
  const reduced = !!api.reduced;
  const floor = squareAt(params) * gap;

  // ── the art: the scene, the tally, the bills (all drawn now, during READY), the fx layer ──
  const demo = api.practice && api.lead >= 1800;
  const demoBills = demo ? [{ d: bills.find((b) => !b.f)?.d || 20, f: '', s: 77001 }, { d: bills.find((b) => b.f)?.d || 20, f: 'seal', s: 77002 }] : [];
  el.innerHTML = `<div class="cnt-stage cnt-stage--${art}${reduced ? ' is-reduced' : ''}">
    ${sceneSvg(id, art)}
    ${tallySvg(id, art, label, target)}
    <svg class="cnt-pile" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      <g transform="translate(${PX} ${PY}) rotate(${PILE_ROT})"><ellipse class="cnt-pile__shadow" data-pile-shadow cx="2" cy="10" rx="62" ry="26" style="opacity:0"/><g data-pile></g></g>
    </svg>
    <div class="cnt-bills">
      ${bills.map((b, i) => `<div class="cnt-bill" data-i="${i}">${billSvg(b, `${id}-b${i}`, !!params.practice)}</div>`).join('')}
      ${demoBills.map((b, i) => `<div class="cnt-bill is-demo" data-demo="${i}">${billSvg(b, `${id}-d${i}`, true)}<span class="ghost-finger cnt-ghost"></span></div>`).join('')}
    </div>
    ${overSvg(id, art)}
    <svg class="cnt-fx" viewBox="0 0 ${W} ${H}" aria-hidden="true">
      <defs><linearGradient id="${id}-strap" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a060c"/><stop offset=".5" stop-color="#b0101c"/><stop offset="1" stop-color="#5a060c"/></linearGradient></defs>
      <g class="cnt-strap" transform="translate(${PX} ${PY}) rotate(${PILE_ROT})" data-strap>
        <rect x="-8" y="-27" width="16" height="54" rx="1" fill="url(#${id}-strap)" stroke="#2a0306" stroke-width=".6"/>
        <path d="M-6.4 -27 V27 M6.4 -27 V27" stroke="#ffd9d2" stroke-opacity=".5" stroke-width=".5"/>
        <text class="cnt__strap" transform="rotate(-90)" x="0" y="2.6" text-anchor="middle">${esc(money(target))}</text>
      </g>
      <g data-fx></g>
    </svg>
  </div>`;
  // The hint: the skin's or the kind's own, else the words for this round's label (a feature that picks 'take' on the
  // roll gets "…on the take", not the roll's "…on the price").
  const hint = api.hint && api.hint !== COUNT_ARTS[art].hint ? api.hint : countHint(label);
  api.thumb.innerHTML = padHtml(hint);
  api.thumb.setAttribute('aria-label', hint);
  const stageEl = el.querySelector('.cnt-stage');
  const tally = el.querySelector('.cnt-tally');
  const fx = el.querySelector('[data-fx]');
  const strap = el.querySelector('[data-strap]');
  const linesEl = el.querySelector('[data-lines]');
  const wheelEls = [...el.querySelectorAll('[data-wheel]')];
  const billEls = [...el.querySelectorAll('.cnt-bill:not(.is-demo)')];
  const demoEls = [...el.querySelectorAll('.cnt-bill.is-demo')];
  const rollBody = el.querySelector('[data-roll-body]');
  const cueEl = api.thumb.querySelector('.cnt-pad__cue');
  const pileEl = el.querySelector('[data-pile]');
  const pileShadow = el.querySelector('[data-pile-shadow]');
  const thumbEl = el.querySelector('[data-thumb]');
  // The par, as a brass mark on the stage's fuse: square it before the ember burns past the mark for the pace. It
  // marks a moment, never a target to tap on; it moves a beat on for every bill counted past the honest count.
  const fuseEl = el.closest('.stage')?.querySelector('.stage__fuse');
  const parMark = fuseEl ? document.createElement('b') : null;
  if (parMark) {
    parMark.className = 'cnt-par';
    parMark.setAttribute('aria-hidden', 'true');
    fuseEl.appendChild(parMark);
  }
  let parNow = params.par;
  function setPar(used) {
    parNow = parFor(params, used);
    if (parMark) parMark.style.left = `${(100 * Math.max(0, 1 - parNow / limit)).toFixed(2)}%`;
  }
  const btn = {
    toss: api.thumb.querySelector('[data-c="toss"]'),
    count: api.thumb.querySelector('[data-c="count"]'),
    square: api.thumb.querySelector('[data-c="square"]')
  };

  const calls = [];
  let slapAt = null;
  let cur = 0; // the bill in the hand (n when the stack is spent)
  let piled = 0; // bills on the pile
  let lastAt = -Infinity; // the last input's recorded time
  let over = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  // ── where a bill sits: in the hand (the stack under it), on the pile, in the gutter ──
  const pct = (dx, dy) => `translate(${f1((dx / BW) * 100)}%, ${f1((dy / BH) * 100)}%)`;
  const homeRot = (b) => ((b.s % 7) - 3) * 0.45;
  /** A bill's place on the pile: a little off square, each one higher than the last. */
  function pileSpot(i, k, squared = false) {
    const r = artRng(bills[i]?.s || 7 + k);
    const jx = squared ? 0 : (r() - 0.5) * 16;
    const jy = squared ? 0 : (r() - 0.5) * 9;
    const rot = squared ? PILE_ROT : PILE_ROT + (r() - 0.5) * 18;
    return `${pct(PX - HX + jx, PY - HY + jy - k * PILE_DY)} rotate(${f1(rot)}deg) scale(${PS})`;
  }
  function stack() {
    billEls.forEach((c, i) => {
      const depth = i - cur;
      if (depth < 0) return;
      const k = Math.min(depth, 3);
      c.dataset.depth = String(k);
      c.style.zIndex = String(50 - Math.min(depth, 40));
      if (!c.classList.contains('is-drag')) c.style.transform = k === 0 ? `rotate(${f1(homeRot(bills[i]))}deg)` : `translate(${f1(k * 0.6)}%, ${f1(k * 4.2)}%) rotate(${f1(homeRot(bills[i]) * 1.6)}deg) scale(${f1(1 - k * 0.012)})`;
    });
    if (rollBody) rollBody.style.transform = `scaleY(${f1(0.62 + 0.38 * Math.max(0, n - cur) / Math.max(1, n))})`;
  }
  stack();
  setPar(0);

  /** The pile's edge: a sheet of paper more for every bill on it, in two tones, and a deeper shadow under it. */
  function growPile(k) {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    r.setAttribute('class', `cnt-pile__sheet${k % 2 ? ' is-alt' : ''}`);
    r.setAttribute('x', f1(-(BW * PS) / 2));
    r.setAttribute('y', f1(-(BH * PS) / 2 - k * PILE_DY));
    r.setAttribute('width', f1(BW * PS));
    r.setAttribute('height', f1(BH * PS));
    r.setAttribute('rx', '.8');
    pileEl.appendChild(r);
    pileShadow.style.opacity = f1(Math.min(0.75, 0.3 + k * 0.05));
  }
  /** The gloved thumb on the roll lets the bill go: it lifts a hair and settles back. */
  function lift() {
    if (!thumbEl || reduced) return;
    thumbEl.classList.remove('is-lift');
    void thumbEl.getBoundingClientRect();
    thumbEl.classList.add('is-lift');
  }

  // ── the tally: the wheels roll to the pile, the tape prints ──
  function setCounter(v, state = '') {
    const digits = String(Math.max(0, Math.min(10 ** WHEELS - 1, v))).padStart(WHEELS, '0');
    wheelEls.forEach((w, k) => {
      const d = Number(digits[k]);
      w.style.transform = `translateY(${-d * 20}px)`;
      w.classList.toggle('is-lead', digits.slice(0, k + 1).split('').every((c) => c === '0') && k < WHEELS - 1);
    });
    tally.classList.toggle('is-on', state === 'on');
    tally.classList.toggle('is-over', state === 'over');
  }
  setCounter(0);
  function print(text, tone = '') {
    for (const l of linesEl.querySelectorAll('text')) {
      const y = Number(l.getAttribute('data-y')) + 12.5;
      l.setAttribute('data-y', String(y));
      l.style.transform = `translateY(${y - 112}px)`;
      if (y > H + 10) l.remove();
    }
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `cnt__line${art === 'roll' ? ' cnt__line--pencil' : ''}${tone ? ` is-${tone}` : ''}`);
    t.setAttribute('x', '340');
    t.setAttribute('y', '112');
    t.setAttribute('data-y', '112');
    t.setAttribute('text-anchor', 'end');
    t.textContent = text;
    linesEl.appendChild(t);
  }

  // ── juice ──
  function sparks(x, y, dir = -90, spread = 30, count = 6) {
    let html = '';
    for (let k = 0; k < count; k++) {
      const a = dir + (k - (count - 1) / 2) * spread + (Math.random() * 12 - 6);
      html += `<g transform="translate(${f1(x + (k - (count - 1) / 2) * 6)} ${f1(y)}) rotate(${f1(a)})"><line class="spark" x1="0" y1="0" x2="${f1(5 + Math.random() * 4)}" y2="0" style="--d:${(22 + Math.random() * 22).toFixed(0)}px;animation-delay:${k * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function dust(x, y, count = 5, spread = 26) {
    if (reduced) return;
    let html = '';
    for (let k = 0; k < count; k++) {
      const dx = (k - (count - 1) / 2) * (spread / count) + (Math.random() - 0.5) * 4;
      html += `<circle class="cnt-dust" cx="${f1(x + dx)}" cy="${f1(y + (Math.random() - 0.5) * 6)}" r="${f1(1.2 + Math.random() * 1.6)}" style="--dx:${f1(dx * 0.6)}px;--dy:${f1(-4 - Math.random() * 6)}px;animation-delay:${k * 14}ms"/>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 800);
  }
  function float(text, x, y, tone = '') {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `cnt-float${tone ? ` is-${tone}` : ''}`);
    t.setAttribute('x', f1(x));
    t.setAttribute('y', f1(y));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = text;
    fx.appendChild(t);
    later(() => t.remove(), 800);
  }
  /** The word over the art on a dark plate: a bill's call (small, quick) or the count's end (big, held). */
  function callout(word, tone, { big = false, sub = '' } = {}) {
    fx.querySelectorAll('.cnt-call').forEach((o) => o.remove());
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `cnt-call${big ? ' is-big' : ''} is-${tone}`);
    const y = big ? 98 : 94;
    g.innerHTML = `<text class="cnt-call__word" x="${HX}" y="${y}" text-anchor="middle">${esc(word)}</text>${sub ? `<text class="cnt-call__sub" x="${HX}" y="${y + (big ? 16 : 13)}" text-anchor="middle">${esc(sub)}</text>` : ''}`;
    fx.appendChild(g);
    // the plate: sized to the words as drawn (the group animates as a whole, so its own box is the words' box)
    try {
      const b = g.getBBox();
      if (b.width > 0) {
        const plate = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        plate.setAttribute('class', 'cnt-call__plate');
        for (const [k, v] of [['x', b.x - 9], ['y', b.y - 4], ['width', b.width + 18], ['height', b.height + 8]]) plate.setAttribute(k, f1(v));
        plate.setAttribute('rx', '3');
        g.insertBefore(plate, g.firstChild);
      }
    } catch { /* not drawn yet: the words' own stroke carries them */ }
    later(() => g.remove(), big ? 1400 : 620);
  }
  function flash(cls) {
    stageEl.classList.remove('is-hit', 'is-miss', 'is-slap', 'is-toss');
    void stageEl.getBoundingClientRect();
    stageEl.classList.add(cls);
  }
  function press(name) {
    const b = btn[name];
    if (!b) return;
    b.classList.add('is-down');
    later(() => b.classList.remove('is-down'), 140);
  }
  function lit(name) {
    for (const [k, b] of Object.entries(btn)) b.classList.toggle('is-lit', k === name);
  }

  // ── the count ──
  /** An input's recorded time: at least gapMs after the last (a flick that beats the next bill is timed as it lands). */
  const stampAt = (t) => Math.max(Math.round(t), lastAt + gap);
  /** The round is over at `at` (ms from GO): the stage finishes once that moment, and the engine's floor, have passed. */
  function finish(at) {
    over = true;
    lit(null);
    const wait = Math.max(0, Math.max(at, floor) + 30 - api.now());
    later(() => api.done(), wait);
  }
  function endCue(end, w, at) {
    const short = target - w.pile;
    if (end === 'square') {
      const fast = at <= parFor(params, w.used);
      const clean = w.slips === 0;
      callout(fast && clean ? COUNT_WORDS.nose : COUNT_WORDS.squared, fast && clean ? 'perfect' : 'good', { big: true, sub: money(target) });
      api.pip(0, 'perfect');
      api.pip(1, clean ? 'perfect' : w.slips === 1 ? 'good' : 'miss');
      api.pip(2, fast ? 'perfect' : 'good');
      api.say(`${fast && clean ? COUNT_WORDS.nose : COUNT_WORDS.squared}. ${money(target)}`);
      return;
    }
    const word = { short: COUNT_WORDS.short, over: COUNT_WORDS.over, fake: COUNT_WORDS.fake, time: COUNT_WORDS.time }[end] || COUNT_WORDS.short;
    const sub = end === 'short' ? `${money(short)} ${COUNT_WORDS.short.toLowerCase()}` : end === 'over' ? `${money(w.pile - target)} ${COUNT_WORDS.over.toLowerCase()}` : '';
    callout(word, 'miss', { big: true, sub });
    for (let k = 0; k < 3; k++) api.pip(k, 'miss');
    api.say(sub ? `${word}. ${sub}` : word);
  }

  /** A flick: d 'U' counts the bill in the hand onto the pile, 'L' tosses it. Returns whether it counted. */
  function call(t, d) {
    if (over || t < 0 || cur >= n) return false;
    const at = stampAt(t);
    if (at > limit) return false;
    calls.push([at, d]);
    lastAt = at;
    const i = cur;
    const c = billEls[i];
    const w = countWalk(params, calls);
    const mark = w.bills[i];
    cur += 1;
    c.classList.remove('is-drag');
    c.removeAttribute('data-depth');
    if (d === 'U') {
      c.classList.add('is-counted');
      c.style.zIndex = String(200);
      c.style.transform = pileSpot(i, piled);
      const k = piled;
      c.dataset.k = String(k); // its place in the pile, for the slap that squares it
      piled += 1;
      later(() => { c.style.zIndex = String(60 + k); c.classList.add('is-landed'); growPile(k); }, reduced ? 0 : 230);
      lift();
      api.sfx('key', { gain: 0.32 });
      print(`${art === 'roll' ? '' : '+'}${art === 'roll' ? bills[i].d : cents(bills[i].d)}`);
      later(() => dust(PX, PY + 22, 4, 40), reduced ? 0 : 200);
      if (mark === 'count') {
        float(`+${money(bills[i].d)}`, PX + 54, PY - 4 - k * PILE_DY);
        api.vibrate(12);
        flash('is-hit');
        // The counter only counts: reading it against the target, and stopping there, is the player's job.
        setCounter(w.pile);
        api.say(money(w.pile));
      } else {
        // a fake in the pile, or a count past the target: the round ends here
        setCounter(w.pile, 'over');
        api.sfx('deny');
        api.shake();
        flash('is-miss');
        if (mark === 'fake') later(() => c.classList.add('is-fake'), reduced ? 0 : 200);
        print(mark === 'fake' ? COUNT_WORDS.stamp : COUNT_WORDS.over, 'bad');
        endCue(mark, w, at);
        finish(at);
        stack();
        return true;
      }
    } else {
      c.classList.add('is-tossed');
      c.style.zIndex = String(210);
      c.style.transform = `${pct(-178, 14)} rotate(-34deg) scale(.74)`;
      later(() => { c.style.visibility = 'hidden'; }, reduced ? 220 : 520);
      lift();
      api.sfx('tap');
      if (mark === 'toss') {
        api.vibrate(12);
        flash('is-toss');
        sparks(20, HY - 10, 180, 22);
        callout(COUNT_WORDS.tossed, 'perfect', { sub: COUNT_TELLS[bills[i].f] || '' });
        api.say(`${COUNT_WORDS.tossed} ${COUNT_TELLS[bills[i].f] || ''}`);
      } else {
        api.shake();
        flash('is-miss');
        callout(COUNT_WORDS.slip, 'miss');
        api.pip(1, w.slips === 1 ? 'good' : 'miss');
        api.say(COUNT_WORDS.slip);
      }
    }
    stack();
    setPar(w.used);
    // The stack is spent and the pile is short of the target: nothing left to count.
    if (cur >= n && w.pile < target) {
      endCue('short', w, at);
      api.sfx('deny');
      finish(at);
    }
    return true;
  }

  /** The slap: square on the target, or short of it. */
  function slap(t) {
    if (over || t < 0) return false;
    const at = stampAt(t);
    if (at > limit) return false;
    slapAt = at;
    lastAt = at;
    const w = countWalk(params, calls);
    press('square');
    if (w.pile === target) {
      stageEl.classList.add('is-square');
      billEls.forEach((c, i) => {
        if (!c.classList.contains('is-counted')) return;
        c.style.transform = pileSpot(i, Number(c.dataset.k) || 0, true);
      });
      api.sfx('coins');
      api.vibrate(12);
      flash('is-slap');
      later(() => {
        strap.classList.add('is-on');
        sparks(PX, PY - 22, -90, 28, 7);
        dust(PX, PY + 24, 7, 90);
      }, reduced ? 0 : 120);
      print(`${cents(target)} ✱`, 'total');
      setCounter(w.pile, 'on');
      endCue('square', w, at);
    } else {
      api.sfx('deny');
      api.shake();
      flash('is-miss');
      setCounter(w.pile, 'over');
      endCue('short', w, at);
    }
    finish(at);
    return true;
  }

  // ── input: every finger is its own (countHands, the shared tracker the tests hold). A finger anywhere on the stage
  // flicks the bill in the hand by the shared rule (flickOf: on a button only the way that button allows, SQUARE
  // never), and the finger that moves owns the bill, so a thumb resting on the stage or the other thumb never blocks a
  // flick. A finger on a button that never flicked acts as its button when it lifts, timed when it went down; a tap on
  // the pile slaps it; a plain tap on the bill shows the way. A thumb set down before GO waits (holdAcrossGo: the stage
  // says nothing): it flicks when it moves after GO, a button it holds acts as it lifts; a flick, a button or a key
  // that lands before GO says "Too early" here and does nothing. ──
  const surface = api.area.closest('.stage__play') || api.area.parentElement;
  const timeOf = (e) => api.now() - eventAge(e);
  const inside = (r, e) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  const hands = countHands();
  let riding = null; // the finger the bill is drawn on
  let unit = { w: 200, h: 86 }; // a bill's size on the screen (px)
  function onPile(e) {
    const r = stageEl.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    return piled > 0 && Math.abs(x - PX) < 66 && y > PY - 34 - piled * PILE_DY && y < PY + 34;
  }
  function buttonAt(e) {
    for (const [name, b] of Object.entries(btn)) if (inside(b.getBoundingClientRect(), e)) return name;
    return null;
  }
  /** A call from any hand (a flick, a button, a key): the bill moves on, and every finger still down starts afresh. */
  const act = (name, t) => {
    const ok = name === 'count' ? call(t, 'U') : name === 'toss' ? call(t, 'L') : slap(t);
    if (ok) {
      hands.rebase();
      riding = null;
    }
    return ok;
  };
  /** The bill rides the finger, only the way that finger can flick it (a TOSS press never lifts it). */
  function ride(f) {
    const c = billEls[cur];
    if (!c) return;
    let dx = f.x - f.x0;
    let dy = f.y - f.y0;
    if (f.btn === 'toss') { dx = Math.min(0, dx); dy = 0; }
    c.classList.add('is-drag');
    const tilt = reduced ? 0 : Math.max(-12, Math.min(12, dx * 0.06));
    c.style.transform = `translate(${f1((dx / unit.w) * 100)}%, ${f1((dy / unit.h) * 100)}%) rotate(${f1(homeRot(bills[cur]) + tilt)}deg)`;
    const d = flickOf({ dx, dy, btn: f.btn }, COUNT_FLICK.swipe * 0.6);
    lit(d === 'U' ? 'count' : d === 'L' ? 'toss' : f.btn);
  }
  function snapBack() {
    const c = billEls[cur];
    if (c) c.classList.remove('is-drag');
    stack();
    lit(null);
  }
  /** The bill goes home when the finger it rode lets go of it (or another finger takes it). */
  function unride() {
    if (riding === null) return;
    riding = null;
    snapBack();
  }
  /** A flick, a button or a key before GO: the count says so, and nothing moves. */
  function early() {
    callout(COUNT_WORDS.early, 'miss');
    api.sfx('deny', { gain: 0.4 });
    api.say(COUNT_WORDS.early);
  }
  /**
   * A plain tap on the bill does nothing but show how: the bill lifts a hair, COUNT (and the flick cue, where it shows)
   * pulses.
   */
  function nudge() {
    const c = billEls[cur];
    if (!c || over) return;
    for (const x of [c, btn.count, cueEl]) {
      if (!x) continue;
      x.classList.remove('is-nudge');
      void x.offsetWidth;
      x.classList.add('is-nudge');
    }
    later(() => [c, btn.count, cueEl].forEach((x) => x?.classList.remove('is-nudge')), 760);
  }
  const at = (e) => ({ x: e.clientX, y: e.clientY, t: timeOf(e) });
  const onDown = (e) => {
    if (over || hands.finger(e.pointerId) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = at(e);
    const b = buttonAt(e);
    if (b) {
      btn[b].classList.add('is-down');
      if (p.t >= 0) lit(b);
    }
    const r = stageEl.getBoundingClientRect();
    unit = { w: (r.width * BW) / W || 200, h: (r.height * BH) / H || 86 };
    hands.down(e.pointerId, { ...p, btn: b, pile: !b && onPile(e) });
  };
  const onMove = (e) => {
    const f = hands.finger(e.pointerId);
    if (!f || over) return;
    const r = hands.move(e.pointerId, at(e));
    if (r) {
      if (f.btn) btn[f.btn].classList.remove('is-down');
      unride();
      if (r.early) early();
      else if (cur < n) act(r.flick === 'U' ? 'count' : 'toss', r.t);
      lit(null);
      return;
    }
    if (f.done || cur >= n) return;
    if (hands.owner === f.id) {
      if (riding !== f.id) snapBack();
      riding = f.id;
      ride(f);
    }
  };
  const onUp = (e) => {
    const f = hands.finger(e.pointerId);
    if (!f) return;
    if (f.btn) btn[f.btn].classList.remove('is-down');
    const r = over ? null : hands.up(e.pointerId, at(e));
    if (over) hands.cancel(e.pointerId);
    if (riding === f.id) unride();
    if (!r) return;
    if (r.early) early();
    else if (r.tap) nudge();
    else act(r.act, r.t);
    lit(null);
  };
  const onCancel = (e) => {
    const f = hands.finger(e.pointerId);
    if (!f) return;
    if (f.btn) btn[f.btn].classList.remove('is-down');
    hands.cancel(e.pointerId);
    if (riding === f.id) unride();
  };
  const onKey = (e) => {
    if (over || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const name = e.key === 'ArrowUp' || e.key === ' ' ? 'count' : e.key === 'ArrowLeft' ? 'toss' : e.key === 'Enter' ? 'square' : null;
    if (!name) return;
    if (e.target?.closest?.('button, a, input, select') && !e.target.closest('.stage__thumb')) return;
    e.preventDefault();
    const t = timeOf(e);
    if (t < 0) {
      early();
      return;
    }
    press(name);
    act(name, t);
  };
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onUp);
  surface.addEventListener('pointercancel', onCancel);
  document.addEventListener('keydown', onKey);

  // ── the practice demo: a ghost finger counts a good bill and tosses a fake (its tell circled) before GO ──
  const D = { show: 250, flickUp: [520, 820], fake: 1000, flickLeft: [1250, 1520], clear: 1780 };
  let demoStep = 0;
  if (!demo) demoEls.forEach((c) => c.remove());
  else demoEls.forEach((c) => { c.style.zIndex = '120'; });
  function demoFrame(tau) {
    const [good, fake] = demoEls;
    if (!good) return;
    if (demoStep === 0 && tau >= D.show) { demoStep = 1; good.classList.add('is-up'); }
    if (demoStep === 1 && tau >= D.flickUp[0]) {
      const k = Math.min(1, (tau - D.flickUp[0]) / (D.flickUp[1] - D.flickUp[0]));
      good.classList.add('is-touch', 'is-drag');
      good.style.transform = `translate(0, ${f1(-k * 34)}%)`;
      if (k >= 1) {
        demoStep = 2;
        good.classList.remove('is-touch', 'is-drag');
        good.classList.add('is-counted');
        good.style.transform = pileSpot(0, 0);
        api.sfx('key', { gain: 0.32 });
        float(`+${money(bills.find((b) => !b.f)?.d || 20)}`, PX + 54, PY - 4);
        callout(COUNT_WORDS.count, 'good');
      }
    }
    if (demoStep === 2 && tau >= D.fake) { demoStep = 3; fake.classList.add('is-up'); }
    if (demoStep === 3 && tau >= D.flickLeft[0]) {
      const k = Math.min(1, (tau - D.flickLeft[0]) / (D.flickLeft[1] - D.flickLeft[0]));
      fake.classList.add('is-touch', 'is-drag');
      fake.style.transform = `translate(${f1(-k * 22)}%, 0) rotate(${f1(-k * 4)}deg)`;
      if (k >= 1) {
        demoStep = 4;
        fake.classList.remove('is-touch', 'is-drag');
        fake.classList.add('is-tossed');
        fake.style.transform = `${pct(-178, 14)} rotate(-34deg) scale(.74)`;
        api.sfx('tap');
        sparks(20, HY - 10, 180, 22);
        callout(COUNT_WORDS.tossed, 'perfect', { sub: COUNT_TELLS.seal });
      }
    }
    if (demoStep === 4 && tau >= D.clear) {
      demoStep = 5;
      good.classList.add('is-gone');
      callout(COUNT_WORDS.demo, 'perfect');
    }
  }

  function frame(t) {
    parMark?.classList.toggle('is-past', t > parNow);
    if (t < 0) {
      if (demo) demoFrame(t + api.lead);
      return;
    }
    if (demoEls.length && demoEls[0].isConnected) demoEls.forEach((c) => c.remove());
  }

  /**
   * Time ran out: a thumb still resting on a button acts as it went down (or at the limit, when it went down before
   * GO); then the count says how it ended, unless that press already ended it.
   */
  function settle(t) {
    if (over) return;
    Object.values(btn).forEach((b) => b.classList.remove('is-down'));
    riding = null;
    for (const h of hands.held(t)) if (!over) act(h.act, h.t);
    if (over) return;
    const w = countWalk(params, calls);
    over = true;
    lit(null);
    endCue(w.pile === target ? 'time' : 'short', w, t);
    api.sfx('deny', { gain: 0.6 });
  }

  return {
    slots: 3,
    holdAcrossGo: true, // a thumb resting on the bill (or a button) at GO is no tap: it acts when it moves or lifts
    inputs(t) {
      settle(t);
      over = true;
      return { calls: calls.map((c) => c.slice()), ...(slapAt === null ? {} : { at: slapAt }) };
    },
    frame,
    destroy() {
      over = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerup', onUp);
      surface.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKey);
      parMark?.remove();
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
