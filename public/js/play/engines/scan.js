// SCAN on the stage (docs/plays/README.md, SCAN): night, through binoculars, across the street at a tenement of
// twelve lit windows (3 across, 4 floors) under a sodium street light, an unmarked car at the curb. The facade is
// bigger than the glasses: drag anywhere (the art or the thumb zone) to look around it, with a glide when you let go.
// The rat is the man on the telephone (receiver to his ear, the cord to the stand), his notebook and a card on the
// sill, his head bowed to the car below; the other windows hold ordinary lives and, after the first read, two that
// share one tell each. Tap his window in the glasses to mark him, or put him in the sights and press Mark him (Enter
// or Space on a desk; the arrows step the glasses window to window). The glasses focus over the first half second: a
// mark before that is not taken. A wrong window is struck out and named; a second one burns the read.
//
// params (shared/play/scan.js gen): { label, street, cols, rows, rat, start, par, minMs, limitMs, wrongMax, practice,
// reduced, s, windows: [{ k, l, c }] }. markOf() is the grader's own rule, so what the stage says a mark was is what
// the server grades.
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), end(t), destroy() }; api is the stage's.
import { SCAN, SCAN_UI, markOf } from '/shared/play/scan.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const VW = 358;
const VH = 230;
const LENS = [[124, 115], [234, 115]]; // the two eyepieces (view units)
const LR = 108;
const CX = VW / 2; // the sights: the middle of the view, where the eyepieces overlap
const CY = VH / 2;
const Z = 0.94; // view units per facade unit
// the facade (its own units): three columns of windows 84 × 104, four floors, the street below
const WIN_W = 84;
const WIN_H = 104;
const COL_X = [78, 228, 378];
const ROW_Y = [96, 242, 388, 534];
const STREET_Y = 668;
// how far the glasses can look: every window can sit in the sights, and down to the car at the curb
const PAN = { x0: 96, x1: 444, y0: 118, y1: 712 };
const TAP_PX = 10;
const TAP_MS = 420;
const DETENT = 46; // facade units of looking per detent click
let uid = 0;

const f1 = (x) => (Math.round(x * 10) / 10).toString();
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };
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
const winRect = (w, cols = 3) => ({ x: COL_X[w % cols], y: ROW_Y[Math.floor(w / cols)], w: WIN_W, h: WIN_H });
const winCenter = (w) => { const r = winRect(w); return { x: r.x + r.w / 2, y: r.y + r.h / 2 }; };

// ───────────────────────────── the scenes (window units: 84 × 104, the sill at 104) ─────────────────────────────
const SCENES = {
  // the rat: standing at the glass, receiver to his ear, the cord down to the stand; head bowed to the street
  rat: (ink, id) => `
    <path d="M10 104 h16 l-2 -3.5 h-12 z" fill="${ink}"/><rect x="16.5" y="80" width="3.2" height="21" fill="${ink}"/>
    <path d="M13.5 80 h9 l-1.6 -5.5 h-5.8 z" fill="${ink}"/>
    <path d="M40 104 C40 88 44 70 52 62 C58 57 68 57 74 61 C81 67 84 86 84 104 Z" fill="${ink}"/>
    <path d="M57 62 l3 9 l3 -9" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="1.6"/>
    <g transform="translate(54 47) rotate(-34)"><ellipse rx="8.6" ry="9.8" fill="${ink}"/><path d="M-8 -1 l-5.2 4.2 l5.6 1.8 z" fill="${ink}"/><path d="M-3 -9.5 q6 -3 11 1.5" stroke="${ink}" stroke-width="2.6" fill="none"/></g>
    <path d="M64 64 C56 66 47 62 44 52 L48.5 49 C51 56 56 59 63 59 Z" fill="${ink}"/>
    <g transform="translate(45 46) rotate(-22)"><rect x="-2.4" y="-7" width="4.8" height="13" rx="2" fill="${ink}"/><rect x="-1.6" y="-6.4" width="1" height="11" fill="#fff" opacity=".22"/></g>
    <path d="M43.5 52 c-3 3 -6 2 -8 5 s-1 5 -4 7 s-4 2 -6 5 s-2 5 -4.5 7 s-1.5 3 -2.5 4" fill="none" stroke="${ink}" stroke-width="1.1"/>
    <path d="M70 100 q6 -4.5 13 -.5 v4.5 h-13 z" fill="${ink}"/>
    <g transform="translate(57 88)">
      <rect x="0" y="0" width="13" height="16" rx="1" fill="#efe6d6"/><rect x="13" y="0" width="12" height="16" rx="1" fill="#e2d8c4"/>
      <path d="M2 4 h9 M2 7 h8 M2 10 h9 M15 4 h8 M15 7 h6" stroke="#3a2a22" stroke-width=".7" stroke-opacity=".7"/>
      <path d="M12.6 1 v14" stroke="#7a6a58" stroke-width=".8" stroke-dasharray="1 1"/>
      <path d="M19 10.5 l1.1 2.2 2.4 .3 -1.8 1.6 .5 2.4 -2.2 -1.2 -2.2 1.2 .5 -2.4 -1.8 -1.6 2.4 -.3 z" fill="#c9a45c" stroke="#7a5a26" stroke-width=".4"/>
    </g>`,
  // a man on the phone to his bookie: in his chair, leaning back laughing, cigar smoke; no notes
  phone: (ink) => `
    <path d="M30 104 V70 q0 -8 8 -8 h22 q8 0 8 8 V104 Z" fill="${ink}" opacity=".85"/>
    <path d="M38 104 C38 86 42 76 50 72 C56 69 64 70 68 74 C72 80 72 92 72 104 Z" fill="${ink}"/>
    <g transform="translate(52 56) rotate(22)"><ellipse rx="8.4" ry="9.6" fill="${ink}"/><path d="M-7.5 -2 l-4.6 1 l4.2 3 z" fill="${ink}"/></g>
    <path d="M62 76 C60 68 56 62 50 58 L46 61 C50 64 54 70 56 78 Z" fill="${ink}"/>
    <g transform="translate(47 56) rotate(30)"><rect x="-2.4" y="-7" width="4.8" height="13" rx="2" fill="${ink}"/></g>
    <path d="M45 62 c4 8 10 12 14 20 s6 12 6 16" fill="none" stroke="${ink}" stroke-width="1.1"/>
    <rect x="62" y="88" width="16" height="16" fill="${ink}" opacity=".9"/><path d="M66 88 h8 l-1 -3 h-6 z M69 85 v-10 h2 v10" fill="${ink}"/>
    <path d="M40 60 l-6 -1" stroke="#ffb15a" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M33 58 q-4 -6 0 -12 q4 -6 0 -12" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1.4"/>`,
  // a man at his crossword: head down to the paper on the sill, a pencil, a cup; no phone
  notes: (ink) => `
    <path d="M14 104 C14 86 18 74 28 70 C34 67 42 67 47 71 C53 77 54 92 54 104 Z" fill="${ink}"/>
    <g transform="translate(33 58) rotate(18)"><ellipse rx="8.4" ry="9.6" fill="${ink}"/><path d="M7.6 1 l4.4 2.6 l-4.6 1.6 z" fill="${ink}"/></g>
    <path d="M44 80 C52 84 58 90 62 96 L58 99 C54 94 48 88 42 86 Z" fill="${ink}"/>
    <g transform="translate(48 94) rotate(-4)">
      <rect width="30" height="10" fill="#d9d0bf"/>
      <path d="M2 2 h8 v6 h-8 z M12 2 h6 v3 h-6 z M20 2 h8 v6 h-8 z" fill="none" stroke="#2a201a" stroke-width=".5"/>
      <path d="M2 5 h8 M6 2 v6 M24 2 v6 M20 5 h8" stroke="#2a201a" stroke-width=".4"/>
      <path d="M14 1 l10 -6" stroke="#c9a45c" stroke-width="1.2" stroke-linecap="round"/>
    </g>
    <path d="M70 104 v-9 h8 v9 z M78 97 q4 0 3 3 t-3 2" fill="${ink}"/>
    <path d="M73 92 q-2 -4 0 -8" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="1"/>`,
  // an old man in his wing chair behind his paper, the standard lamp on
  paper: (ink) => `
    <path d="M18 104 V62 q0 -10 10 -12 h26 q10 2 10 12 V104 Z" fill="${ink}" opacity=".8"/>
    <path d="M12 70 q0 -8 8 -8 v42 h-8 z M70 70 q0 -8 -8 -8 v42 h8 z" fill="${ink}"/>
    <ellipse cx="41" cy="58" rx="9" ry="7" fill="${ink}"/><path d="M31.5 58 q-3 -4 -1 -7 M50.5 58 q3 -4 1 -7" stroke="#e8e2d4" stroke-opacity=".5" stroke-width="1.2" fill="none"/>
    <path d="M22 62 L60 62 L62 90 L20 90 Z" fill="#e6dccb"/><path d="M41 62 V90" stroke="#9a8e7c" stroke-width=".8"/>
    <path d="M25 67 h13 M25 70 h13 M25 73 h10 M25 78 h13 M25 81 h12 M44 67 h14 M44 70 h14 M44 74 h9 M44 79 h14 M44 82 h11" stroke="#4a4036" stroke-width=".8" stroke-opacity=".7"/>
    <path d="M25 64.5 h33" stroke="#2a201a" stroke-width="1.6"/>
    <path d="M24 90 q-2 -4 1 -6 M58 90 q2 -4 -1 -6" stroke="${ink}" stroke-width="3" stroke-linecap="round" fill="none"/>
    <path d="M76 104 V40" stroke="${ink}" stroke-width="1.6"/><path d="M68 40 h16 l-3 -12 h-10 z" fill="${ink}" opacity=".9"/>
    <ellipse cx="76" cy="42" rx="9" ry="3" fill="#fff6d0" opacity=".55"/>`,
  // a woman ironing: the board, the iron, a shirt on a hanger in the window, a curl of steam
  iron: (ink) => `
    <path d="M50 28 l6 4 h-12 z" fill="none" stroke="${ink}" stroke-width="1"/>
    <path d="M44 32 h24 l4 26 h-8 l-2 -12 v38 h-12 v-38 l-2 12 h-8 z" fill="#efe6d6" opacity=".85"/>
    <path d="M56 33 v40" stroke="#b8ad98" stroke-width=".8"/><circle cx="56" cy="40" r=".9" fill="#8a7e6a"/><circle cx="56" cy="48" r=".9" fill="#8a7e6a"/>
    <path d="M6 104 C6 84 9 70 16 64 C20 61 27 61 30 64 C35 70 37 84 38 104 Z" fill="${ink}"/>
    <path d="M10 104 q8 -26 22 -26 q6 8 10 26 z" fill="${ink}"/>
    <ellipse cx="22" cy="54" rx="7.4" ry="8.6" fill="${ink}"/><circle cx="17.5" cy="47.5" r="4.4" fill="${ink}"/>
    <path d="M28 70 C34 74 38 78 42 80 L41 84 C36 82 31 78 27 75 Z" fill="${ink}"/>
    <path d="M22 84 L80 80 L80 84 L24 88 Z" fill="${ink}" opacity=".95"/><path d="M40 86 L34 104 M66 82 L72 104" stroke="${ink}" stroke-width="1.6"/>
    <path d="M40 80 h11 l2 -4 h-9 q-4 0 -4 4 z" fill="${ink}"/><path d="M44 76 q1 -3 5 -3" stroke="${ink}" stroke-width="1.6" fill="none"/>
    <path d="M47 72 q-3 -5 0 -9 q3 -5 0 -9" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.3"/>`,
  // a man shaving at his mirror: undershirt, a towel over his shoulder, lather on his jaw
  shave: (ink) => `
    <ellipse cx="16" cy="54" rx="10" ry="13" fill="#c9d5dc" opacity=".55" stroke="${ink}" stroke-width="1.4"/>
    <path d="M30 104 C30 84 34 72 42 68 C48 65 58 65 63 68 C70 74 72 88 72 104 Z" fill="${ink}"/>
    <path d="M42 70 q4 10 4 34 M63 70 q-4 10 -4 34" stroke="#efe6d6" stroke-opacity=".5" stroke-width="1.6" fill="none"/>
    <path d="M60 66 q10 2 12 14 l-6 2 q-2 -8 -8 -12 z" fill="#efe6d6" opacity=".85"/>
    <ellipse cx="50" cy="52" rx="8.6" ry="10" fill="${ink}"/><path d="M42 53 l-3.6 2 l3.8 1 z" fill="${ink}"/>
    <path d="M42 56 q3 7 10 6 q5 -1 6 -6" fill="#f4efe6" stroke="#f4efe6" stroke-width="1.2"/>
    <path d="M38 74 C34 70 33 64 36 58 L40 59 C38 64 39 68 42 71 Z" fill="${ink}"/>
    <path d="M37 58 l2.5 -5" stroke="#d8d0c0" stroke-width="2" stroke-linecap="round"/>`,
  // a couple dancing, cheek to cheek, dressed for it; the gramophone's horn on the table
  dance: (ink) => `
    <path d="M24 104 C24 88 26 72 32 66 C36 62 44 62 48 66 C52 72 52 88 52 104 Z" fill="${ink}"/>
    <ellipse cx="39" cy="54" rx="8" ry="9.4" fill="${ink}"/><path d="M33 47 q6 -5 12 0 v-3 q-6 -4 -12 0 z" fill="${ink}"/>
    <path d="M46 104 L50 84 C50 76 54 68 58 66 C62 64 66 66 66 70 L66 84 L74 104 Z" fill="${ink}"/>
    <ellipse cx="55" cy="54" rx="7" ry="8.4" fill="${ink}"/><path d="M50 50 q4 -8 11 -4 q3 4 1 9 q-3 -5 -12 -5 z" fill="${ink}"/>
    <path d="M47 70 C52 66 58 66 62 68" stroke="${ink}" stroke-width="3.4" fill="none" stroke-linecap="round"/>
    <path d="M34 66 C30 62 31 56 34 52" stroke="${ink}" stroke-width="3" fill="none" stroke-linecap="round"/>
    <rect x="70" y="86" width="12" height="18" fill="${ink}" opacity=".9"/><path d="M73 86 q-2 -10 6 -18 q6 2 4 8 q-6 2 -6 10 z" fill="${ink}"/>
    <path d="M8 30 l2 3 M14 24 q2 4 -1 6" stroke="#fff" stroke-opacity=".3" stroke-width="1" fill="none"/>`,
  // washing on a line across the window
  laundry: (ink) => `
    <path d="M-2 24 Q42 34 86 24" stroke="${ink}" stroke-width=".9" fill="none"/>
    <path d="M8 27 l-6 6 l4 3 l2 -2 v20 h16 v-20 l2 2 l4 -3 l-6 -6 q-8 4 -16 0 z" fill="#e8e0cf" opacity=".9"/>
    <path d="M38 30 l-4 5 l3 2 l1 -1 v30 h12 v-30 l1 1 l3 -2 l-4 -5 q-6 3 -12 0 z" fill="#b84a3a" opacity=".85"/>
    <path d="M62 29 h6 v14 l4 4 l-3 2 l-5 -5 h-2 z M72 28 h5 v12 l4 3 l-2 2 l-5 -4 h-2 z" fill="#d6cdbc" opacity=".85"/>
    <rect x="13" y="24.5" width="1.6" height="4" fill="${ink}"/><rect x="21" y="25" width="1.6" height="4" fill="${ink}"/><rect x="41" y="27.5" width="1.6" height="4" fill="${ink}"/><rect x="47" y="27.5" width="1.6" height="4" fill="${ink}"/>
    <path d="M60 104 v-22 h18 v22" fill="${ink}" opacity=".55"/>`,
  // the cat on the sill, a pot of geraniums
  cat: (ink) => `
    <path d="M40 104 C38 94 40 86 46 82 C44 76 45 70 48 66 L50 60 L53 66 L57 66 L60 60 L61 68 C63 74 62 80 58 84 C64 88 66 96 64 104 Z" fill="${ink}"/>
    <path d="M64 102 C74 102 78 96 74 90 C72 87 68 88 69 91" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="51.6" cy="71" r="1" fill="#e8d870" opacity=".8"/><circle cx="56.4" cy="71" r="1" fill="#e8d870" opacity=".8"/>
    <path d="M12 104 l2 -12 h12 l2 12 z" fill="#8a3a28"/><circle cx="16" cy="88" r="3.4" fill="#c0303a"/><circle cx="22" cy="86" r="3" fill="#d8404a"/><circle cx="19" cy="83" r="2.6" fill="#b02a34"/>
    <path d="M14 92 q-2 -6 2 -8 M26 92 q3 -6 -1 -9" stroke="#2f4a26" stroke-width="1.4" fill="none"/>`,
  // nobody home: the blind half down, the street lamp in the glass
  dark: () => `
    <path d="M-4 10 L30 -4 L40 -4 L-4 20 Z M-4 40 L60 -4 L66 -4 L-4 46 Z" fill="#ffb15a" opacity=".07"/>`
};

/** The car at the curb: a plain dark sedan with a spotlight by the windscreen and a whip aerial (facade units). */
function carSvg() {
  return `<g transform="translate(176 706)">
    <ellipse cx="96" cy="60" rx="108" ry="8" fill="#000" opacity=".55"/>
    <path d="M6 50 C6 38 14 32 30 30 L58 28 C66 14 80 8 104 8 C128 8 142 14 152 28 L176 30 C190 32 196 40 196 50 L196 56 L6 56 Z" fill="#111217"/>
    <path d="M66 28 C72 16 84 12 102 12 L102 28 Z M108 12 C126 12 138 16 146 28 L108 28 Z" fill="#2a2e38"/>
    <path d="M66 28 C72 16 84 12 102 12" stroke="#ffb15a" stroke-opacity=".35" stroke-width="1" fill="none"/>
    <path d="M30 30 L176 30" stroke="#ffb15a" stroke-opacity=".28" stroke-width="1"/>
    <path d="M8 44 C40 40 150 40 194 44" stroke="#ffcf8f" stroke-opacity=".22" stroke-width="1.4" fill="none"/>
    <circle cx="44" cy="56" r="13" fill="#060608"/><circle cx="44" cy="56" r="6" fill="#2a2a30"/><circle cx="156" cy="56" r="13" fill="#060608"/><circle cx="156" cy="56" r="6" fill="#2a2a30"/>
    <rect x="186" y="38" width="9" height="6" rx="2" fill="#ffe6b0" opacity=".85"/><rect x="5" y="40" width="6" height="5" rx="1.5" fill="#7a0c14"/>
    <path d="M62 26 l-6 -8 h-4" stroke="#1d1f26" stroke-width="2.4" fill="none"/><circle cx="51" cy="18" r="3.2" fill="#2a2e38" stroke="#ffb15a" stroke-opacity=".4" stroke-width=".7"/>
    <path d="M20 30 Q16 0 26 -30" stroke="#2a2e38" stroke-width=".9" fill="none"/>
    <ellipse cx="88" cy="22" rx="6" ry="7" fill="#08080a"/><ellipse cx="124" cy="22" rx="6" ry="7" fill="#08080a"/>
    <path d="M82 18 h12 M118 18 h12" stroke="#08080a" stroke-width="3"/>
  </g>`;
}

/** A fire escape on a pier: a landing at each floor's sill, rails and a ladder between (facade units). */
function fireEscape(x, w, flip) {
  let s = '';
  for (let r = 0; r < 4; r++) {
    const y = ROW_Y[r] + WIN_H + 4;
    s += `<rect x="${x}" y="${y}" width="${w}" height="3" fill="#0d0a0a"/><rect x="${x}" y="${y - 24}" width="${w}" height="1.6" fill="#0d0a0a"/>`;
    for (let k = 0; k <= 6; k++) s += `<rect x="${f1(x + (k * w) / 6 - 0.6)}" y="${y - 24}" width="1.2" height="24" fill="#0d0a0a"/>`;
    s += `<path d="M${x} ${y - 22.4} H${x + w}" stroke="#ffb15a" stroke-opacity=".18" stroke-width=".8"/>`;
    if (r < 3) {
      const y2 = ROW_Y[r + 1] + WIN_H + 4;
      const a = flip ? x + w - 8 : x + 8;
      const b = flip ? x + 10 : x + w - 10;
      s += `<path d="M${a} ${y} L${b} ${y2} M${a + 6} ${y} L${b + 6} ${y2}" stroke="#0d0a0a" stroke-width="1.6"/>`;
      for (let k = 1; k < 9; k++) {
        const ax = a + ((b - a) * k) / 9;
        const ay = y + ((y2 - y) * k) / 9;
        s += `<path d="M${f1(ax)} ${f1(ay)} h6" stroke="#0d0a0a" stroke-width="1.2"/>`;
      }
    }
  }
  return s;
}

function windowSvg(id, params, w, rng) {
  const win = params.windows[w];
  const r = winRect(w, params.cols);
  const lit = win.l !== 'd';
  const ink = win.l === 'c' ? '#0e131a' : '#1a0e09';
  const scene = (SCENES[win.k] || SCENES.dark)(ink, id);
  const curtain = [
    '',
    `<path d="M0 0 h16 q-4 40 4 70 q-6 4 -10 0 q-8 -30 -10 -70 z M84 0 h-16 q4 40 -4 70 q6 4 10 0 q8 -30 10 -70 z" fill="${win.l === 'c' ? '#3a4a5a' : '#6a1a1c'}" opacity=".9"/>`,
    `<rect x="0" y="0" width="84" height="${16 + Math.round(rng() * 8)}" fill="${win.l === 'c' ? '#c8ccc6' : '#d8b87a'}" opacity=".9"/><path d="M40 ${18 + 4} h4 v4 h-4 z" fill="#3a2a1a" opacity=".5"/>`,
    `<path d="M0 0 h84 v10 q-6 4 -12 0 q-6 4 -12 0 q-6 4 -12 0 q-6 4 -12 0 q-6 4 -12 0 q-6 4 -12 0 q-6 4 -12 0 z" fill="#f2ece0" opacity=".55"/>`
  ][win.c] || '';
  const back = lit ? `url(#${id}-${win.l === 'c' ? 'cold' : 'warm'})` : `url(#${id}-dark)`;
  const blind = !lit ? `<rect x="0" y="0" width="84" height="58" fill="#1c1a1e"/><path d="M0 58 h84" stroke="#2c2a30" stroke-width="2"/><circle cx="42" cy="62" r="2" fill="#2c2a30"/>` : '';
  return `<g data-win="${w}" transform="translate(${r.x} ${r.y})">
    <rect x="-9" y="-16" width="102" height="10" fill="#6d5a4c"/><rect x="-9" y="-16" width="102" height="2" fill="#a08a72" opacity=".6"/>
    <rect x="-5" y="-6" width="94" height="116" fill="#140c0a"/>
    <svg x="0" y="0" width="84" height="104" viewBox="0 0 84 104" overflow="hidden">
      <rect width="84" height="104" fill="${back}"/>
      ${lit ? `<ellipse cx="${win.l === 'c' ? 42 : 30}" cy="20" rx="44" ry="30" fill="url(#${id}-bulb)" opacity="${win.l === 'c' ? 0.5 : 0.7}"/>` : ''}
      ${blind}
      ${scene}
      ${curtain}
      <rect width="84" height="104" fill="url(#${id}-glass)"/>
    </svg>
    <path d="M0 50 h84 M42 0 v50" stroke="#100a08" stroke-width="3"/>
    <rect x="0" y="0" width="84" height="104" fill="none" stroke="#100a08" stroke-width="3.4"/>
    <rect x="-10" y="104" width="104" height="8" fill="#7a6656"/><rect x="-10" y="104" width="104" height="1.6" fill="#c9b49a" opacity=".55"/><rect x="-10" y="111" width="104" height="3" fill="#000" opacity=".45"/>
  </g>`;
}

function worldSvg(id, params) {
  const rng = artRng(params.s || 1);
  let wins = '';
  for (let w = 0; w < params.cols * params.rows; w++) wins += windowSvg(id, params, w, rng);
  // the neighbours: darker brick, a few windows long asleep
  let side = '';
  for (let k = 0; k < 4; k++) {
    side += `<rect x="-78" y="${ROW_Y[k] + 6}" width="44" height="80" fill="#0d0b0e"/><rect x="584" y="${ROW_Y[k] + 6}" width="44" height="80" fill="${k === 2 ? '#3a2614' : '#0d0b0e'}"/>`;
  }
  return `<g data-world>
    <rect x="-140" y="-80" width="820" height="980" fill="url(#${id}-sky)"/>
    <circle cx="470" cy="-30" r="16" fill="#efe9da" opacity=".85"/><circle cx="470" cy="-30" r="40" fill="url(#${id}-moon)"/>
    <path d="M90 -40 v-14 h40 v14 M96 -54 l14 -16 l14 16" stroke="#0a090c" stroke-width="3" fill="#0a090c"/>
    <rect x="-140" y="10" width="118" height="740" fill="#1a1012"/><rect x="562" y="-6" width="140" height="760" fill="#170f11"/>
    <rect x="-140" y="10" width="118" height="740" fill="url(#${id}-brick)" opacity=".5"/><rect x="562" y="-6" width="140" height="760" fill="url(#${id}-brick)" opacity=".45"/>
    ${side}
    <rect x="-22" y="30" width="584" height="${STREET_Y - 30}" fill="#4a2018"/>
    <rect x="-22" y="30" width="584" height="${STREET_Y - 30}" fill="url(#${id}-brick)"/>
    <rect x="-22" y="30" width="584" height="${STREET_Y - 30}" fill="url(#${id}-wash)"/>
    <rect x="-30" y="14" width="600" height="18" fill="#5a4a40"/><rect x="-30" y="14" width="600" height="3" fill="#a89078" opacity=".5"/>
    <path d="M-30 32 h600" stroke="#000" stroke-opacity=".5" stroke-width="3"/>
    ${[...Array(30).keys()].map((k) => `<rect x="${-26 + k * 20}" y="32" width="9" height="7" fill="#3e3028"/>`).join('')}
    ${[0, 1, 2].map((r) => `<rect x="-22" y="${ROW_Y[r] + WIN_H + 22}" width="584" height="5" fill="#5a3e30" opacity=".8"/>`).join('')}
    ${wins}
    ${fireEscape(4, 58, false)}${fireEscape(478, 58, true)}
    <rect x="-22" y="${STREET_Y}" width="584" height="44" fill="#140c0c"/>
    <rect x="40" y="${STREET_Y + 6}" width="160" height="32" fill="#2a1612"/><rect x="340" y="${STREET_Y + 6}" width="160" height="32" fill="#1a1418"/>
    <path d="M40 ${STREET_Y + 10} h160 M40 ${STREET_Y + 16} h160 M40 ${STREET_Y + 22} h160 M40 ${STREET_Y + 28} h160 M40 ${STREET_Y + 34} h160" stroke="#000" stroke-opacity=".4"/>
    <rect x="234" y="${STREET_Y + 2}" width="72" height="42" fill="#0a0708"/><rect x="250" y="${STREET_Y - 6}" width="40" height="6" fill="#5a1a1c"/>
    <rect x="-140" y="${STREET_Y + 44}" width="820" height="18" fill="#2b2522"/><rect x="-140" y="${STREET_Y + 44}" width="820" height="2" fill="#6a5a4c" opacity=".7"/>
    <rect x="-140" y="${STREET_Y + 62}" width="820" height="6" fill="#4a4038"/>
    <rect x="-140" y="${STREET_Y + 68}" width="820" height="140" fill="#100e10"/>
    <rect x="-140" y="${STREET_Y + 68}" width="820" height="140" fill="url(#${id}-wet)"/>
    ${carSvg()}
    <g transform="translate(520 0)">
      <rect x="-2.5" y="560" width="5" height="${STREET_Y + 62 - 560}" fill="#141214"/>
      <path d="M0 562 q0 -12 -14 -14 h-8" stroke="#141214" stroke-width="3.4" fill="none"/>
      <path d="M-30 548 h18 l-3 6 h-12 z" fill="#1e1a1a"/>
      <ellipse cx="-21" cy="556" rx="7" ry="3" fill="#ffd38a"/>
      <circle cx="-21" cy="560" r="90" fill="url(#${id}-lamp)"/>
      <g transform="translate(-30 ${STREET_Y - 2})"><rect width="60" height="14" rx="1.5" fill="#1d3a2a" stroke="#d8ccb0" stroke-width=".8"/>
        <text x="30" y="10.4" text-anchor="middle" class="scan__sign">${esc(params.street)}</text></g>
    </g>
    <rect x="-140" y="-80" width="820" height="980" fill="url(#${id}-night)"/>
    <g data-marks></g>
  </g>`;
}

function scanSvg(id, params) {
  // the glasses: everything outside the two eyepieces is the dark of the binoculars
  const h = Math.sqrt(LR * LR - ((LENS[1][0] - LENS[0][0]) / 2) ** 2);
  const union = `M${CX} ${f1(CY - h)} A${LR} ${LR} 0 1 0 ${CX} ${f1(CY + h)} A${LR} ${LR} 0 1 0 ${CX} ${f1(CY - h)} Z`;
  const tickArc = (cx, a0, a1) => {
    const p = (a) => [cx + (LR - 5) * Math.cos(a), CY + (LR - 5) * Math.sin(a)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M${f1(x0)} ${f1(y0)} A${LR - 5} ${LR - 5} 0 0 1 ${f1(x1)} ${f1(y1)}`;
  };
  return `<svg class="scan" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#090a12"/><stop offset=".3" stop-color="#120d14"/><stop offset="1" stop-color="#0a0708"/></linearGradient>
      <radialGradient id="${id}-moon"><stop offset="0" stop-color="#efe9da" stop-opacity=".35"/><stop offset="1" stop-color="#efe9da" stop-opacity="0"/></radialGradient>
      <pattern id="${id}-brick" width="24" height="12" patternUnits="userSpaceOnUse">
        <rect width="24" height="12" fill="#5a2a1e"/><rect x="0" y="0" width="11" height="5" fill="#6a3424"/><rect x="12" y="0" width="12" height="5" fill="#5e2c20"/>
        <rect x="-6" y="6" width="11" height="5" fill="#64301f"/><rect x="6" y="6" width="11" height="5" fill="#6e3828"/><rect x="18" y="6" width="11" height="5" fill="#582819"/>
        <path d="M0 5.5 h24 M0 11.5 h24 M11.5 0 v5.5 M5.5 6 v5.5 M17.5 6 v5.5" stroke="#2a1410" stroke-width=".9"/>
      </pattern>
      <radialGradient id="${id}-wash" cx="92%" cy="88%" r="90%"><stop offset="0" stop-color="#ffb15a" stop-opacity=".34"/><stop offset=".45" stop-color="#d9772f" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></radialGradient>
      <linearGradient id="${id}-night" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0a1020" stop-opacity=".35"/><stop offset=".6" stop-color="#0a1020" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}-lamp"><stop offset="0" stop-color="#ffc06a" stop-opacity=".55"/><stop offset=".3" stop-color="#ff9a3a" stop-opacity=".18"/><stop offset="1" stop-color="#ff9a3a" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-wet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb15a" stop-opacity=".12"/><stop offset=".5" stop-color="#000" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-warm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd590"/><stop offset=".55" stop-color="#e79a48"/><stop offset="1" stop-color="#9a4a1c"/></linearGradient>
      <linearGradient id="${id}-cold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4eef4"/><stop offset=".55" stop-color="#9fb4c4"/><stop offset="1" stop-color="#4e6272"/></linearGradient>
      <linearGradient id="${id}-dark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#121117"/><stop offset="1" stop-color="#08070a"/></linearGradient>
      <radialGradient id="${id}-bulb"><stop offset="0" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
      <linearGradient id="${id}-sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#cfe0ff" stop-opacity=".2"/><stop offset=".5" stop-color="#cfe0ff" stop-opacity="0"/></linearGradient>
      <filter id="${id}-focus" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur data-blur stdDeviation="0"/></filter>
    </defs>
    <g data-view>${worldSvg(id, params)}</g>
    ${[[44, 0.12], [28, 0.14], [16, 0.18], [7, 0.3]].map(([w, o]) => `<path d="${union}" fill="none" stroke="#000" stroke-opacity="${o}" stroke-width="${w}"/>`).join('')}
    <path d="M${f1(LENS[0][0] - 70)} 52 A84 84 0 0 1 ${f1(LENS[0][0] + 10)} 22" stroke="url(#${id}-sheen)" stroke-width="10" fill="none" stroke-linecap="round" opacity=".7"/>
    <path d="M${f1(LENS[1][0] - 60)} 40 A90 90 0 0 1 ${f1(LENS[1][0] + 20)} 20" stroke="#cfe0ff" stroke-opacity=".06" stroke-width="6" fill="none" stroke-linecap="round"/>
    <path d="M-10 -10 H${VW + 10} V${VH + 10} H-10 Z ${union}" fill="#050405" fill-rule="evenodd"/>
    <path d="${union}" fill="none" stroke="#1d1416" stroke-width="2.4"/>
    <g class="scan__sights" data-sights>
      <path d="M${CX - 16} ${CY} h9 M${CX + 7} ${CY} h9 M${CX} ${CY - 16} v9 M${CX} ${CY + 7} v9" stroke="#ece3d3" stroke-opacity=".55" stroke-width="1"/>
      <path d="M${CX - 46} ${CY - 54} h-8 v14 M${CX + 46} ${CY - 54} h8 v14 M${CX - 46} ${CY + 54} h-8 v-14 M${CX + 46} ${CY + 54} h8 v-14" stroke="#ece3d3" stroke-opacity=".38" stroke-width="1.2" fill="none" data-brackets/>
    </g>
    <path class="scan__par" data-par d="${tickArc(LENS[1][0], -0.15, 1.05)}" pathLength="100" stroke="#c9a45c" stroke-width="2" fill="none" stroke-linecap="round"/>
    <text class="scan__note" data-note x="${VW - 14}" y="${VH - 12}" text-anchor="end">${esc(SCAN_UI.focus)}</text>
    <text class="scan__label" x="14" y="${VH - 12}">${esc(params.label)}</text>
    <rect class="scan__flash" width="${VW}" height="${VH}" fill="#ff3b4a"/>
    <g data-fx></g>
  </svg>`;
}

function padHtml(id, params, hint) {
  // the map: the facade in small, its windows lit as they are, and a frame for where the glasses are
  let wins = '';
  for (let w = 0; w < params.cols * params.rows; w++) {
    const r = winRect(w, params.cols);
    const l = params.windows[w].l;
    wins += `<rect data-mw="${w}" x="${f1(r.x / 10 + 2)}" y="${f1(r.y / 10)}" width="8.4" height="10.4" rx=".8" fill="${l === 'd' ? '#141216' : l === 'c' ? '#9fb4c4' : '#e7a24e'}" opacity="${l === 'd' ? 1 : 0.75}"/>`;
  }
  return `<div class="scan-pad">
    <span class="stage__hint scan-pad__hint">${esc(hint)}</span>
    <span class="stage__hint scan-pad__short">${esc(SCAN_UI.short)}</span>
    <div class="scan-pad__row">
      <div class="scan-map" aria-hidden="true">
        <svg viewBox="0 0 58 76">
          <rect x="0" y="2" width="58" height="${STREET_Y / 10 - 2}" rx="1.5" fill="#3a1a14" stroke="#6d5a4c" stroke-width=".6"/>
          ${wins}
          <rect x="-4" y="${STREET_Y / 10}" width="66" height="8" fill="#141012"/><rect x="19" y="${STREET_Y / 10 + 4.2}" width="20" height="4.6" rx="1.6" fill="#2a2e38"/>
          <rect data-frame x="0" y="0" width="${f1(VW / Z / 10)}" height="${f1(VH / Z / 10)}" rx="6" fill="none" stroke="#ff3b4a" stroke-width="1"/>
        </svg>
        <span class="ghost-finger"></span>
      </div>
      <button type="button" class="scan-mark" data-mark tabindex="-1">
        <span class="scan-mark__ring" aria-hidden="true"></span>
        <b>${esc(SCAN_UI.mark)}</b>
      </button>
    </div>
    <span class="scan-pad__keys">${esc(SCAN_UI.keys)}</span>
  </div>`;
}

export default function mount(el, params, api) {
  const id = `scan${++uid}`;
  const n = params.cols * params.rows;
  const minMs = params.minMs ?? SCAN.minMs;
  const limit = params.limitMs ?? api.limit;
  const wrongMax = params.wrongMax ?? SCAN.wrongMax;
  const reduced = !!api.reduced;

  el.innerHTML = scanSvg(id, params);
  api.thumb.innerHTML = padHtml(`${id}p`, params, api.hint || SCAN_UI.hint);
  const svg = el.querySelector('svg');
  const $ = (sel) => svg.querySelector(sel);
  const worldEl = $('[data-world]');
  const viewEl = $('[data-view]');
  const marksEl = $('[data-marks]');
  const blurEl = $('[data-blur]');
  const parEl = $('[data-par]');
  const noteEl = $('[data-note]');
  const sightsEl = $('[data-sights]');
  const fx = $('[data-fx]');
  const pad = api.thumb.querySelector('.scan-pad');
  const frameEl = pad.querySelector('[data-frame]');
  const markBtn = pad.querySelector('[data-mark]');
  const ghost = pad.querySelector('.ghost-finger');
  const surface = api.area.closest('.stage__play') || api.area;

  const taps = []; // [[t, w], …]: the inputs
  let wrong = 0;
  let over = false;
  let outcome = '';
  let lastTap = -Infinity;
  const timers = new Set();
  const later = (fn, ms) => { const h = setTimeout(() => { timers.delete(h); fn(); }, ms); timers.add(h); };

  // where the glasses look (facade units), how fast they glide, where a glide or a step is headed
  const s0 = winCenter(params.start);
  const view = { x: clamp(s0.x, PAN.x0, PAN.x1), y: clamp(s0.y, PAN.y0, PAN.y1), vx: 0, vy: 0 };
  let aim = null; // { x, y, from: { x, y }, t0, ms }: a keyboard step or the demo
  let detent = 0;
  let drag = null;
  let lastT = 0;
  let focusK = 0;
  let pull = null; // a short focus pull after a fast look settles: { t0 }
  let shownView = '';

  // ── geometry ──
  function pxPerUnit() {
    const r = svg.getBoundingClientRect();
    return Math.min(r.width / VW, r.height / VH) || 1;
  }
  /** A point on the screen → { vx, vy } in view units (null when it is off the art). */
  function toView(clientX, clientY) {
    const r = svg.getBoundingClientRect();
    const k = Math.min(r.width / VW, r.height / VH);
    if (!k) return null;
    const ox = r.left + (r.width - VW * k) / 2;
    const oy = r.top + (r.height - VH * k) / 2;
    return { vx: (clientX - ox) / k, vy: (clientY - oy) / k };
  }
  const inLens = (vx, vy) => LENS.some(([x, y]) => Math.hypot(vx - x, vy - y) <= LR - 2);
  const toWorld = (vx, vy) => ({ x: view.x + (vx - CX) / Z, y: view.y + (vy - CY) / Z });
  const toScreen = (x, y) => ({ vx: CX + (x - view.x) * Z, vy: CY + (y - view.y) * Z });
  /** The window at a facade point (a little slack round each), or -1. */
  function windowAt(x, y, slack = 8) {
    for (let w = 0; w < n; w++) {
      const r = winRect(w, params.cols);
      if (x >= r.x - slack && x <= r.x + r.w + slack && y >= r.y - slack - 8 && y <= r.y + r.h + slack + 6) return w;
    }
    return -1;
  }
  /** The window in the sights: the one under the middle, else the nearest one close to it, else -1. */
  function windowInSights() {
    const hit = windowAt(view.x, view.y, 14);
    if (hit >= 0) return hit;
    let best = -1;
    let bd = 76;
    for (let w = 0; w < n; w++) {
      const c = winCenter(w);
      const d = Math.hypot(c.x - view.x, c.y - view.y);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  // ── looking ──
  function lookBy(dx, dy) {
    const x = clamp(view.x + dx, PAN.x0, PAN.x1);
    const y = clamp(view.y + dy, PAN.y0, PAN.y1);
    detent += Math.hypot(x - view.x, y - view.y);
    view.x = x;
    view.y = y;
    if (detent >= DETENT) {
      detent %= DETENT;
      api.sfx('key', { gain: 0.16 });
    }
  }
  function stepTo(w, t) {
    const c = winCenter(w);
    aim = { x: clamp(c.x, PAN.x0, PAN.x1), y: clamp(c.y, PAN.y0, PAN.y1), from: { x: view.x, y: view.y }, t0: t, ms: reduced ? 0 : 200 };
    view.vx = 0;
    view.vy = 0;
  }

  // ── marking ──
  function mark(t, w, from) {
    if (over || w < 0 || w >= n) return;
    if (t < 0 || t > limit) return;
    if (t < minMs) {
      // the glasses are still coming into focus: not a mark
      sightsEl.classList.remove('is-nudge');
      void sightsEl.getBoundingClientRect();
      sightsEl.classList.add('is-nudge');
      api.sfx('tap', { gain: 0.3 });
      return;
    }
    if (t - lastTap < SCAN.minGapMs) return;
    if (taps.some(([, x]) => x === w)) return; // already struck out
    const tt = Math.max(Math.round(t), taps.length ? taps[taps.length - 1][0] + SCAN.minGapMs : 0);
    lastTap = tt;
    taps.push([tt, w]);
    const what = markOf(params, tt, w);
    api.sfx('knock', { gain: 0.7 });
    if (what === 'found') found(tt, w);
    else miss(tt, w, from);
  }
  function found(t, w) {
    over = true;
    outcome = wrong === 0 && t <= params.par ? 'perfect' : 'good';
    pencil(w, 'is-found');
    const c = winCenter(w);
    const p = toScreen(c.x, c.y);
    sparks(p.vx, p.vy);
    flash('is-hit');
    callout(SCAN_UI.found, outcome);
    api.sfx('coins');
    api.vibrate(12);
    api.pip(0, outcome);
    api.say(SCAN_UI.found);
    pad.classList.add('is-found');
    later(() => api.done(), reduced ? 420 : 760);
  }
  function miss(t, w) {
    wrong += 1;
    strike(w);
    flash('is-miss');
    api.sfx('deny', { gain: 0.7 });
    api.shake();
    if (wrong > wrongMax) {
      over = true;
      outcome = 'burned';
      callout(SCAN_UI.burned, 'miss');
      api.pip(0, 'miss');
      api.say(SCAN_UI.burned);
      later(() => reveal(), 260);
      later(() => api.done(), reduced ? 700 : 1100);
    } else {
      callout(SCAN_UI.wrong, 'miss');
      api.say(`${SCAN_UI.wrong}. ${SCAN_UI.captions[params.windows[w].k] || ''}`);
    }
  }
  /** A pencil ring round a window (him: ember; after the read: bone, dashed). */
  function pencil(w, cls) {
    const r = winRect(w, params.cols);
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', `scan__ring ${cls}`);
    g.innerHTML = `<ellipse cx="${r.x + r.w / 2}" cy="${r.y + r.h / 2 + 2}" rx="${r.w / 2 + 16}" ry="${r.h / 2 + 16}" pathLength="100" transform="rotate(-4 ${r.x + r.w / 2} ${r.y + r.h / 2})"/>
      ${cls === 'is-told' ? `<text class="scan__tag" x="${r.x + r.w / 2}" y="${r.y + r.h + 34}" text-anchor="middle">${esc(params.label)}</text>` : ''}`;
    marksEl.appendChild(g);
  }
  /** A wrong window: struck through in red pencil, and named. */
  function strike(w) {
    const r = winRect(w, params.cols);
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'scan__strike');
    g.innerHTML = `<path d="M${r.x - 4} ${r.y + 6} L${r.x + r.w + 4} ${r.y + r.h - 4}" pathLength="100"/><path d="M${r.x + r.w + 2} ${r.y + 4} L${r.x - 2} ${r.y + r.h - 2}" pathLength="100" style="animation-delay:90ms"/>
      <text class="scan__caption" x="${r.x + r.w / 2}" y="${r.y + r.h + 32}" text-anchor="middle">${esc(SCAN_UI.captions[params.windows[w].k] || '')}</text>`;
    marksEl.appendChild(g);
    const mw = pad.querySelector(`[data-mw="${w}"]`);
    if (mw) mw.classList.add('is-struck');
  }
  /** After a lost read: where he was (the glasses swing to him). */
  function reveal() {
    pencil(params.rat, 'is-told');
    const c = winCenter(params.rat);
    stepTo(params.rat, lastT);
    aim = { ...aim, x: clamp(c.x, PAN.x0, PAN.x1), y: clamp(c.y, PAN.y0, PAN.y1), ms: reduced ? 0 : 420 };
  }

  // ── juice ──
  function sparks(x, y) {
    let html = '';
    for (let k = 0; k < 8; k++) {
      const a = k * 45 + (Math.random() * 16 - 8);
      html += `<g transform="translate(${f1(x)} ${f1(y)}) rotate(${f1(a)})"><line class="spark" x1="${f1(30 + Math.random() * 8)}" y1="0" x2="${f1(36 + Math.random() * 6)}" y2="0" style="--d:${(18 + Math.random() * 16).toFixed(0)}px;animation-delay:${k * 10}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(word, tone) {
    fx.querySelectorAll('.scan__call').forEach((o) => o.remove());
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `scan__call is-${tone}`);
    t.setAttribute('x', String(CX));
    t.setAttribute('y', '42');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 1100);
  }
  function flash(cls) {
    svg.classList.remove('is-hit', 'is-miss');
    void svg.getBoundingClientRect();
    svg.classList.add(cls);
  }

  // ── input: drag to look (the art or the thumb zone), a tap on a window in the glasses marks it; Mark him marks the
  //    window in the sights; on a desk the arrows step window to window and Enter or Space marks ──
  const timeOf = (e) => api.now() - eventAge(e);
  const onDown = (e) => {
    if (drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const onBtn = !!e.target?.closest?.('[data-mark]');
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t0: timeOf(e), at: performance.now(), moved: 0, onBtn, k: pxPerUnit(), v: [] };
    aim = null;
    view.vx = 0;
    view.vy = 0;
    if (onBtn) markBtn.classList.add('is-down');
    pad.classList.add('is-looking');
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const all = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
    for (const c of all.length ? all : [e]) {
      const dx = c.clientX - drag.x;
      const dy = c.clientY - drag.y;
      drag.x = c.clientX;
      drag.y = c.clientY;
      drag.moved = Math.max(drag.moved, Math.hypot(c.clientX - drag.x0, c.clientY - drag.y0));
      if (drag.onBtn && drag.moved < TAP_PX) continue;
      if (api.now() < 0) continue; // before GO the glasses stay put
      const ux = -dx / drag.k / Z;
      const uy = -dy / drag.k / Z;
      lookBy(ux, uy);
      drag.v.push([c.timeStamp, ux, uy]);
      while (drag.v.length > 2 && c.timeStamp - drag.v[0][0] > 90) drag.v.shift();
    }
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    markBtn.classList.remove('is-down');
    pad.classList.remove('is-looking');
    const tap = d.moved < TAP_PX && performance.now() - d.at < TAP_MS && e.type === 'pointerup';
    if (tap) {
      if (d.onBtn) mark(d.t0, windowInSights(), 'sights');
      else {
        const p = toView(d.x0, d.y0);
        if (p && p.vx >= 0 && p.vx <= VW && p.vy >= 0 && p.vy <= VH && inLens(p.vx, p.vy)) {
          const q = toWorld(p.vx, p.vy);
          const w = windowAt(q.x, q.y);
          if (w >= 0) mark(d.t0, w, 'tap');
        }
      }
      return;
    }
    // a flick glides on
    if (!reduced && d.v.length >= 2) {
      const [a, b] = [d.v[0], d.v[d.v.length - 1]];
      const ms = Math.max(16, b[0] - a[0]);
      let sx = 0;
      let sy = 0;
      for (const v of d.v.slice(1)) { sx += v[1]; sy += v[2]; }
      view.vx = clamp(sx / ms, -1.6, 1.6);
      view.vy = clamp(sy / ms, -1.6, 1.6);
      if (Math.hypot(view.vx, view.vy) > 0.5) pull = { t0: null, k: Math.min(1, Math.hypot(view.vx, view.vy) / 1.4) };
    }
  };
  const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target?.closest?.('input, textarea, select, a') || (e.target?.closest?.('button') && !e.target.closest('.stage__thumb'))) return;
    const t = timeOf(e);
    if (KEYS[e.key]) {
      e.preventDefault();
      if (over || t < 0) return;
      const [dc, dr] = KEYS[e.key];
      const here = windowInSights();
      const base = here >= 0 ? here : params.start;
      const c = clamp((base % params.cols) + dc, 0, params.cols - 1);
      const r = Math.floor(base / params.cols) + dr;
      if (r >= params.rows && dr > 0) {
        // past the ground floor: look down at the street
        aim = { x: view.x, y: PAN.y1, from: { x: view.x, y: view.y }, t0: t, ms: reduced ? 0 : 220 };
      } else stepTo(clamp(r, 0, params.rows - 1) * params.cols + c, t);
      api.sfx('key', { gain: 0.22 });
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      if (over || t < 0) return;
      mark(t, windowInSights(), 'sights');
    }
  };
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onUp);
  surface.addEventListener('pointercancel', onUp);
  document.addEventListener('keydown', onKey);

  // ── the practice demo: before GO the glasses look round two windows and back (never resting on him) ──
  const demo = api.practice && api.lead >= 2600;
  const demoStops = (() => {
    if (!demo) return [];
    const near = [...Array(n).keys()].filter((w) => w !== params.rat && w !== params.start).sort((a, b) => {
      const da = Math.abs(winCenter(a).y - s0.y) + Math.abs(winCenter(a).x - s0.x);
      const db = Math.abs(winCenter(b).y - s0.y) + Math.abs(winCenter(b).x - s0.x);
      return da - db;
    });
    return [near[0], near[2] ?? near[1], params.start].map(winCenter);
  })();
  let demoSaid = false;
  function demoFrame(t) {
    const tau = t + api.lead; // ms since the stage opened
    // three looks, all inside the Watch before the 3-2-1 (scaled to the lead the round has)
    const k = Math.min(1, (api.lead - 1300) / 2200);
    const legs = [[300, 900], [1100, 1700], [1850, 2200]].map(([a, b]) => [a * k, b * k]);
    let from = s0;
    let ghostOn = false;
    for (let k = 0; k < legs.length; k++) {
      const [a, b] = legs[k];
      const to = demoStops[k];
      if (tau >= a && tau < b) {
        const q = smooth((tau - a) / (b - a));
        view.x = clamp(from.x + (to.x - from.x) * q, PAN.x0, PAN.x1);
        view.y = clamp(from.y + (to.y - from.y) * q, PAN.y0, PAN.y1);
        ghostOn = true;
        if (!demoSaid) { demoSaid = true; callout(SCAN_UI.demo, 'good'); }
      } else if (tau >= b) {
        view.x = clamp(to.x, PAN.x0, PAN.x1);
        view.y = clamp(to.y, PAN.y0, PAN.y1);
      }
      from = to;
    }
    ghost.classList.toggle('is-hold', ghostOn);
    pad.classList.toggle('is-demo', ghostOn);
  }

  // ── the loop ──
  function frame(t) {
    const dt = clamp(t - lastT, 0, 50);
    lastT = t;
    if (demo && t < 0 && !drag) demoFrame(t);
    else if (demo && pad.classList.contains('is-demo')) { pad.classList.remove('is-demo'); ghost.classList.remove('is-hold'); }
    // a step or a reveal glides to its window; a flick slows to a stop
    if (aim) {
      const q = aim.ms ? smooth((t - aim.t0) / aim.ms) : 1;
      const x = aim.from.x + (aim.x - aim.from.x) * q;
      const y = aim.from.y + (aim.y - aim.from.y) * q;
      lookBy(x - view.x, y - view.y);
      if (q >= 1) aim = null;
    } else if (!drag && (view.vx || view.vy)) {
      lookBy(view.vx * dt, view.vy * dt);
      const f = Math.pow(0.9, dt / 16);
      view.vx *= f;
      view.vy *= f;
      if (Math.hypot(view.vx, view.vy) < 0.02) {
        view.vx = 0;
        view.vy = 0;
        if (pull && pull.t0 === null) pull.t0 = t;
      }
    }
    // focus: the glasses come into focus over minMs after GO; a fast look settles with a short pull
    // (before GO the glasses are out of focus: nobody reads the facade on the count)
    let blur = 0;
    if (reduced) blur = t < minMs ? 2.6 : 0; // reduced motion: in focus at once, no pull
    else {
      if (t < minMs) blur = 2.6 * (1 - smooth(t / minMs));
      if (pull && pull.t0 !== null) {
        const q = (t - pull.t0) / 240;
        blur = Math.max(blur, 1.1 * pull.k * (1 - smooth(q)));
        if (q >= 1) pull = null;
      }
    }
    const fk = Math.round(blur * 10) / 10;
    if (fk !== focusK) {
      focusK = fk;
      blurEl.setAttribute('stdDeviation', String(fk));
      if (fk > 0) viewEl.setAttribute('filter', `url(#${id}-focus)`);
      else viewEl.removeAttribute('filter');
    }
    // the facade under the glasses
    const tr = `translate(${f1(CX - view.x * Z)} ${f1(CY - view.y * Z)}) scale(${Z})`;
    if (tr !== shownView) {
      shownView = tr;
      worldEl.setAttribute('transform', tr);
      frameEl.setAttribute('x', f1((view.x - VW / Z / 2) / 10 + 2));
      frameEl.setAttribute('y', f1((view.y - VH / Z / 2) / 10));
    }
    // the sights brighten on a window; the quick-read arc burns down to par
    const sights = windowInSights();
    sightsEl.classList.toggle('is-on', sights >= 0 && !over && t >= minMs);
    const parLeft = clamp(1 - Math.max(0, t) / params.par, 0, 1);
    parEl.setAttribute('stroke-dasharray', `${f1(parLeft * 100)} 100`);
    parEl.classList.toggle('is-gone', parLeft <= 0 || wrong > 0);
    const note = t < minMs ? SCAN_UI.focus : wrong > 0 || parLeft <= 0 ? SCAN_UI.slow : SCAN_UI.quick;
    if (noteEl.textContent !== note && !over) noteEl.textContent = note;
  }

  frame(-api.lead || -1);
  return {
    slots: 1,
    holdAcrossGo: true, // a finger looking round at GO is looking, not tapping too early
    inputs() {
      return { taps: taps.map((x) => x.slice()) };
    },
    frame,
    end(t) {
      if (!over) {
        outcome = 'missed';
        callout(SCAN_UI.missed, 'miss');
        api.pip(0, 'miss');
        api.sfx('deny', { gain: 0.6 });
        lastT = t;
        reveal();
      }
      over = true;
      drag = null;
    },
    destroy() {
      over = true;
      for (const h of timers) clearTimeout(h);
      timers.clear();
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove);
      surface.removeEventListener('pointerup', onUp);
      surface.removeEventListener('pointercancel', onUp);
      document.removeEventListener('keydown', onKey);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
