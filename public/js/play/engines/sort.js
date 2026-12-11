// SORT on the stage (PLAN §3.1): six cards, one at a time, 300×200 on a 358×230 stage. Swipe a card right to take it
// in, left to turn it away (40 px is a call; the card tilts with the finger and flies off, wherever the thumb went
// down, the buttons too), or tap one of the two buttons in the thumb zone, or ← → on a keyboard. Every card burns
// down a fuse round its edge while it is up.
// - 'crates' (Check the Crates): an open crate on a dock; good iron goes in, a gun with an armory tag (its serial
//   still on it), rust or a cracked stock goes back.
// - 'door' (Work the Door): a guest at the Paradise Lounge, drawn with portraits.js from the card's seed; the cop (a
//   badge under the coat), the Herald's camera, the Vescari rose and the man on Roxie's list (her pinned note) are
//   turned away. Only men come to the door; the women who work at the Lounge are never on a card.
// Tells are drawn shapes (a badge, a camera, a rose, a pinned note, a tag, a rust bloom, a crack), never colour alone.
// A right call flashes the card's edge white-hot and throws six ember sparks; a wrong one shakes the stage. Cards are
// pre-rendered when the stage mounts (during READY), stacked face down; each is judged by the shared engine's own rule
// (callScore) and the next one shows when the engine says it does (nextShow), so what the stage shows is what the
// server grades.
//
// params (shared/play/sort.js gen): { deck, art, windowMs, gapMs, earlyMs, limitMs, practice, reduced, cards: [{ t, c, s, k? }] }.
// mount(el, params, api) → { slots, inputs(), frame(t), destroy() }; api is the stage's (play/stage.js).
import { truthOf, deckOf, nextShow, callScore } from '/shared/play/sort.js';
import { SORT_CALLS, cardLine } from '/shared/play/decks.js';
import { portraitSVG } from '../../portraits.js';
import { eventAge } from '../../gesture.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const CW = 300;
const CH = 200;
const SWIPE_PX = 40; // the least sideways travel that makes a call
const EXPIRE_GRACE = 50; // ms: a card burns out on screen this long after its window, so a late-dispatched in-time call still lands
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
/** Word-wraps a line to about `max` characters a row. */
function wrap(text, max) {
  const rows = [];
  let row = '';
  for (const w of String(text).split(' ')) {
    if (row && (row + ' ' + w).length > max) { rows.push(row); row = w; } else row = row ? `${row} ${w}` : w;
  }
  if (row) rows.push(row);
  return rows;
}
/** A rounded rectangle as one path, starting at the top centre and running clockwise (the card's fuse). */
function fusePath(x, y, w, h, r) {
  const cx = x + w / 2;
  return `M${cx} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w} ${y + r} V${y + h - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x} ${y + h - r} V${y + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
}
/** A lumpy closed blob round (cx, cy), `squash` as tall as it is wide: the rust bloom. */
function blob(rng, cx, cy, r, lobes = 9, squash = 0.8) {
  const pts = [];
  for (let k = 0; k < lobes; k++) {
    const a = (k / lobes) * Math.PI * 2 + rng() * 0.3;
    const rr = r * (0.62 + rng() * 0.5);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * squash]);
  }
  let d = '';
  for (let k = 0; k < pts.length; k++) {
    const p = pts[k];
    const q = pts[(k + 1) % pts.length];
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    d += k === 0 ? `M${f1(m[0])} ${f1(m[1])}` : '';
    const n = pts[(k + 1) % pts.length];
    const nn = pts[(k + 2) % pts.length];
    d += ` Q${f1(n[0])} ${f1(n[1])} ${f1((n[0] + nn[0]) / 2)} ${f1((n[1] + nn[1]) / 2)}`;
  }
  return `${d} Z`;
}
/** A jagged crack from a to b, with a short fork. */
function crackPath(rng, [x0, y0], [x1, y1], steps = 7) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let d = `M${f1(x0)} ${f1(y0)}`;
  let fork = null;
  for (let k = 1; k <= steps; k++) {
    const u = k / steps;
    const j = k === steps ? 0 : (rng() - 0.5) * 6;
    const px = x0 + dx * u + nx * j;
    const py = y0 + dy * u + ny * j;
    d += ` L${f1(px)} ${f1(py)}`;
    if (k === Math.ceil(steps / 2)) fork = [px, py];
  }
  if (fork) d += ` M${f1(fork[0])} ${f1(fork[1])} l${f1(nx * 7 + dx / len * 4)} ${f1(ny * 7 + dy / len * 4)} l${f1(dx / len * 3)} ${f1(dy / len * 3 + 1)}`;
  return d;
}

// ───────────────────────────── the guns (crates) ─────────────────────────────
// Each gun is drawn lying flat, muzzle to the right, in its own frame; anchors say where a tell sits on it: the
// trigger guard (the tag's string), a spot on the metal (rust), a line along the wood (the crack) and the serial plate.
function gunArt(kind, g) {
  const steel = `url(#${g}-steel)`;
  const wood = `url(#${g}-wood)`;
  const hi = 'rgba(236,227,211,.38)';
  const edge = '#0a0707';
  if (kind === 'tommy') {
    let fins = '';
    for (let x = 154; x < 196; x += 4) fins += `<line x1="${x}" x2="${x}" y1="13.5" y2="27.5" stroke="#0d0f12" stroke-width="1.4"/>`;
    return {
      w: 238, h: 66,
      svg: `<path d="M2 17 Q1 16 3 15 L64 20 L64 33 L10 45 Q3 46 2 43 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
        <path d="M6 21 L60 23 M8 30 L56 30 M10 38 L50 33" stroke="rgba(0,0,0,.35)" stroke-width=".7" fill="none"/>
        <rect x="0" y="15" width="5" height="30" rx="1.5" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
        <path d="M95 29 L111 29 L106 58 Q105 62 100 62 L91 61 Q88 60 89 56 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
        <path d="M95 34 L93 56 M100 34 L98 58 M105 34 L103 56" stroke="rgba(0,0,0,.3)" stroke-width=".6"/>
        <path d="M110 29 Q111 44 121 44 Q128 44 128 29" fill="none" stroke="${steel}" stroke-width="2.6"/>
        <path d="M117 29 L119 38" stroke="#22262b" stroke-width="2" stroke-linecap="round"/>
        <rect x="62" y="12" width="92" height="19" rx="3" fill="${steel}" stroke="${edge}" stroke-width=".8"/>
        <path d="M64 14.5 H150" stroke="${hi}" stroke-width="1"/>
        <rect x="74" y="8" width="7" height="5" rx="1" fill="${steel}"/>
        <rect x="150" y="13" width="48" height="15" rx="2" fill="${steel}" stroke="${edge}" stroke-width=".7"/>${fins}
        <rect x="196" y="17" width="28" height="7" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
        <path d="M198 18.5 H222" stroke="${hi}" stroke-width=".7"/>
        <rect x="222" y="14.5" width="16" height="12" rx="2" fill="${steel}" stroke="${edge}" stroke-width=".7"/>
        <line x1="226" x2="226" y1="15.5" y2="25.5" stroke="#0d0f12"/><line x1="230" x2="230" y1="15.5" y2="25.5" stroke="#0d0f12"/>
        <path d="M172 26 L186 26 L185 50 Q184 54 179 54 Q174 54 173 50 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
        <path d="M173 34 H185 M173 40 H185 M174 46 H184" stroke="rgba(0,0,0,.4)" stroke-width=".9"/>
        <circle cx="140" cy="44" r="19" fill="${steel}" stroke="${edge}" stroke-width=".9"/>
        <circle cx="140" cy="44" r="14" fill="none" stroke="#0d0f12" stroke-width="1.2"/>
        <circle cx="140" cy="44" r="5" fill="#2c3138" stroke="#0d0f12"/><circle cx="138.5" cy="42.5" r="1.6" fill="${hi}"/>
        <path d="M126 34 A19 19 0 0 1 150 27" stroke="${hi}" stroke-width="1.2" fill="none"/>`,
      tag: [123, 44], rust: [206, 21, 7], crack: [[10, 22], [58, 31]], plate: [86, 18, 26, 9], muzzle: [238, 20.5, 3.4]
    };
  }
  if (kind === 'rifle') {
    return {
      w: 240, h: 42,
      svg: `<path d="M1 15 Q0 14 2 13 L62 21 L84 21 L84 28 L196 22 L196 28 Q150 33 86 33 L62 30 L6 38 Q1 39 1 35 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
        <path d="M6 18 L58 24 M8 33 L56 28 M92 30 Q140 29 190 26" stroke="rgba(0,0,0,.35)" stroke-width=".7" fill="none"/>
        <rect x="0" y="13" width="4.5" height="25" rx="1.4" fill="${steel}"/>
        <rect x="60" y="13" width="54" height="10" rx="2" fill="${steel}" stroke="${edge}" stroke-width=".7"/>
        <rect x="112" y="15" width="128" height="5" rx="1" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
        <path d="M62 15 H110 M114 16.3 H236" stroke="${hi}" stroke-width=".8"/>
        <path d="M100 15 L110 26" stroke="${steel}" stroke-width="2.6" stroke-linecap="round"/><circle cx="111" cy="27.5" r="3.4" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
        <path d="M74 30 Q75 40 83 40 Q90 40 91 30" fill="none" stroke="${steel}" stroke-width="2.2"/>
        <path d="M81 30 L83 36" stroke="#22262b" stroke-width="1.8" stroke-linecap="round"/>
        <rect x="150" y="19" width="5" height="11" rx="1" fill="${steel}"/><rect x="186" y="19" width="5" height="9" rx="1" fill="${steel}"/>
        <rect x="232" y="11" width="3" height="5" fill="${steel}"/>`,
      tag: [86, 40], rust: [176, 17.5, 6], crack: [[10, 19], [54, 28]], plate: [66, 15, 24, 6], muzzle: [240, 17.5, 2.4]
    };
  }
  if (kind === 'pistol') {
    let serr = '';
    for (let x = 8; x < 30; x += 3) serr += `<line x1="${x}" x2="${x}" y1="6" y2="20" stroke="#0d0f12" stroke-width="1"/>`;
    let check = '';
    for (let k = 0; k < 7; k++) check += `<path d="M${8 + k * 4} 34 L${-2 + k * 4} 72" stroke="rgba(0,0,0,.35)" stroke-width=".6"/><path d="M${4 + k * 4} 34 L${14 + k * 4} 72" stroke="rgba(0,0,0,.28)" stroke-width=".6"/>`;
    return {
      w: 120, h: 82,
      svg: `<path d="M6 28 L40 28 L33 76 Q32 80 27 80 L4 78 Q-1 77 0 72 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
        <g clip-path="url(#${g}-grip)">${check}</g>
        <circle cx="22" cy="40" r="2" fill="${steel}"/><circle cx="16" cy="68" r="2" fill="${steel}"/>
        <path d="M40 30 Q41 46 52 46 Q62 46 62 30" fill="none" stroke="${steel}" stroke-width="2.4"/>
        <path d="M48 30 L50 39" stroke="#22262b" stroke-width="2" stroke-linecap="round"/>
        <rect x="2" y="22" width="92" height="9" rx="2" fill="${steel}" stroke="${edge}" stroke-width=".7"/>
        <rect x="0" y="3" width="118" height="20" rx="2.5" fill="${steel}" stroke="${edge}" stroke-width=".8"/>${serr}
        <path d="M2 5.5 H116" stroke="${hi}" stroke-width="1"/>
        <rect x="110" y="0" width="4" height="4" fill="${steel}"/><path d="M-4 5 L2 3 L4 12 Z" fill="${steel}"/>`,
      tag: [53, 46], rust: [86, 12, 6], crack: [[8, 36], [28, 70]], plate: [56, 24.5, 24, 5], muzzle: [118, 12.5, 3]
    };
  }
  // shotgun (pump)
  let ribs = '';
  for (let x = 132; x < 174; x += 5) ribs += `<line x1="${x}" x2="${x}" y1="18" y2="27" stroke="rgba(0,0,0,.45)" stroke-width="1.2"/>`;
  return {
    w: 240, h: 40,
    svg: `<path d="M1 14 Q0 13 2 12 L62 19 L62 29 L6 37 Q1 38 1 34 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>
      <path d="M6 17 L58 22 M8 32 L56 27" stroke="rgba(0,0,0,.35)" stroke-width=".7" fill="none"/>
      <rect x="0" y="12" width="5" height="25" rx="1.4" fill="#1a1a1c"/>
      <rect x="60" y="11" width="46" height="18" rx="3" fill="${steel}" stroke="${edge}" stroke-width=".8"/>
      <path d="M62 13.5 H104" stroke="${hi}" stroke-width="1"/>
      <rect x="104" y="12" width="136" height="6" rx="1.5" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
      <rect x="104" y="19" width="98" height="5" rx="1.5" fill="${steel}" stroke="${edge}" stroke-width=".6"/>
      <path d="M106 13.4 H238" stroke="${hi}" stroke-width=".7"/>
      <path d="M128 16 L178 16 Q181 16 181 19 L181 26 Q181 29 178 29 L128 29 Q125 29 125 26 L125 19 Q125 16 128 16 Z" fill="${wood}" stroke="${edge}" stroke-width=".8"/>${ribs}
      <path d="M72 29 Q73 38 81 38 Q88 38 89 29" fill="none" stroke="${steel}" stroke-width="2.2"/>
      <path d="M79 29 L81 35" stroke="#22262b" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="236" cy="11" r="1.6" fill="#d9d2c4"/>`,
    tag: [84, 38], rust: [212, 15, 6], crack: [[10, 18], [52, 28]], plate: [70, 16, 24, 7], muzzle: [240, 15, 2.8]
  };
}

/** The serial plate: filed into scratches on good iron, a readable number on a gun with its serial still on it. */
function plateArt([x, y, w, h], serial) {
  if (serial) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="#1a1d22" stroke="rgba(236,227,211,.5)" stroke-width=".5"/>
      <text class="sortc__serial" x="${x + w / 2}" y="${y + h - 1.6}" text-anchor="middle">${esc(serial)}</text>`;
  }
  let hatch = '';
  for (let k = 0; k < w; k += 2.4) hatch += `<path d="M${f1(x + k)} ${y + h} L${f1(x + k + 3)} ${y}" stroke="rgba(236,227,211,.22)" stroke-width=".5"/>`;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1" fill="#15171b" opacity=".9"/>${hatch}`;
}

/** A tell on a gun, in the gun's frame. */
function gunTell(t, art, rng, serial, g, words) {
  if (t === 'tag') {
    const [ax, ay] = art.tag;
    return `<g class="sortc__tell" transform="translate(${ax} ${ay})">
      <path d="M0 0 C1 4 4 7 9 8" fill="none" stroke="#d8c9a6" stroke-width=".9"/>
      <g transform="translate(9 8) rotate(7)">
        <path d="M0 -1.5 L5.5 -9 L40 -9 Q42 -9 42 -7 L42 7 Q42 9 40 9 L5.5 9 L0 1.5 Z" fill="url(#${g}-tag)" stroke="#4d3d26" stroke-width=".7"/>
        <circle cx="5.6" cy="0" r="3.2" fill="#b9a67f" stroke="#4d3d26" stroke-width=".5"/><circle cx="5.6" cy="0" r="1.5" fill="#120c0a"/>
        <text class="sortc__tagtext" x="24.5" y="-1.6" text-anchor="middle">${esc(words.tag)}</text>
        <text class="sortc__tagnum" x="24.5" y="6" text-anchor="middle">${esc(words.tagNo)} ${esc(serial)}</text>
      </g>
    </g>`;
  }
  if (t === 'rust') {
    // a bloom about twice the metal's height, long along the barrel, with a run of rust streaking back from it
    const [x, y, r0] = art.rust;
    const r = r0 * 2;
    let pits = '';
    for (let k = 0; k < 10; k++) pits += `<circle cx="${f1(x + (rng() - 0.5) * r * 1.4)}" cy="${f1(y + (rng() - 0.5) * r * 0.5)}" r="${f1(0.6 + rng() * 1.1)}" fill="#2a0d04"/>`;
    let flakes = '';
    for (let k = 0; k < 8; k++) flakes += `<circle cx="${f1(x + (rng() - 0.5) * r * 2.6)}" cy="${f1(y + (rng() - 0.5) * r * 0.9)}" r="${f1(0.6 + rng() * 0.9)}" fill="#e07a3a" opacity=".85"/>`;
    const run = `M${f1(x - r * 0.6)} ${f1(y + 0.6)} Q${f1(x - r * 1.6)} ${f1(y + 1.6)} ${f1(x - r * 2.8)} ${f1(y + 0.4)}`;
    return `<g class="sortc__tell">
      <path d="${run}" stroke="#8a3a12" stroke-width="${f1(r0 * 0.7)}" stroke-linecap="round" fill="none" opacity=".75"/>
      <path d="${run}" stroke="#d0672b" stroke-width="${f1(r0 * 0.25)}" stroke-linecap="round" fill="none" opacity=".7"/>
      <path d="${blob(rng, x, y, r * 1.3, 11, 0.5)}" fill="#5a2009" opacity=".6"/>
      <path d="${blob(rng, x, y, r, 11, 0.5)}" fill="url(#${g}-rust)" stroke="#2a0d04" stroke-width=".8"/>${pits}${flakes}
    </g>`;
  }
  if (t === 'crack') {
    const d = crackPath(rng, art.crack[0], art.crack[1]);
    return `<g class="sortc__tell" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path d="${d}" stroke="#e8c79c" stroke-opacity=".7" stroke-width="2.6" transform="translate(.6 .7)"/>
      <path d="${d}" stroke="#0b0402" stroke-width="1.7"/>
    </g>`;
  }
  return '';
}

function crateFace(card, deck, g, practice) {
  const rng = artRng(card.s);
  const kind = card.k || 'tommy';
  const art = gunArt(kind, g);
  const serial = `${1000 + (card.s % 8999)}-${'ABCDEFGH'[card.s % 8]}`;
  const scale = kind === 'pistol' ? 1.05 : 1.02;
  // tall guns tilt less, so no corner reaches the planks; a tagged gun is centred with its tag hanging under it
  const tilt = art.h > 60 ? 1 + (card.s % 3) : 3 + (card.s % 5);
  const rot = ((card.s >> 3) % 2 ? -1 : 1) * tilt;
  const tall = card.t === 'tag' ? Math.max(art.h, art.tag[1] + 24) : art.h;
  const [mx, my, mr] = art.muzzle;
  // straw under and over the gun
  let straw = '';
  let over = '';
  for (let k = 0; k < 70; k++) {
    const x = 24 + rng() * 252;
    const y = 44 + rng() * 88;
    const a = rng() * Math.PI;
    const l = 7 + rng() * 12;
    const c = rng() < 0.5 ? '#8f6b37' : rng() < 0.6 ? '#b48b4c' : '#5d421f';
    const s = `<path d="M${f1(x)} ${f1(y)} q${f1(Math.cos(a) * l * 0.5)} ${f1(Math.sin(a) * l * 0.5 - 2)} ${f1(Math.cos(a) * l)} ${f1(Math.sin(a) * l)}" stroke="${c}" stroke-opacity="${f1(0.35 + rng() * 0.4)}" stroke-width="${f1(0.6 + rng() * 0.7)}" fill="none"/>`;
    if (k < 58) straw += s;
    else if (x < 70 || x > 230) over += s;
  }
  let boards = '';
  for (let k = 0; k < 4; k++) {
    const y = 42 + k * 23;
    boards += `<rect x="22" y="${y}" width="256" height="23" fill="url(#${g}-board)" opacity="${f1(0.55 + (k % 2) * 0.15)}"/><line x1="22" x2="278" y1="${y}" y2="${y}" stroke="#000" stroke-opacity=".6"/>`;
  }
  const nails = [[28, 37], [272, 37], [28, 139], [272, 139]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.5" fill="#2a2a2c" stroke="#9a948c" stroke-width=".4"/>`).join('');
  const caption = wrap(cardLine(deck, card, { practice }), 48);
  return `
    <rect x="12" y="32" width="276" height="112" rx="3" fill="#0d0805"/>
    ${boards}
    <rect x="22" y="42" width="256" height="92" fill="url(#${g}-lamp)"/>
    ${straw}
    <g transform="translate(150 88) rotate(${rot}) scale(${scale}) translate(${-art.w / 2} ${f1(-tall / 2)})">
      <use href="#${g}-gun" filter="url(#${g}-cast)"/>
      <g id="${g}-gun">${art.svg}</g>
      <ellipse cx="${mx - mr * 0.3}" cy="${my}" rx="${f1(mr * 0.55)}" ry="${mr}" fill="#050506" stroke="#c9ccd1" stroke-opacity=".75" stroke-width=".7"/>
      ${plateArt(art.plate, card.t === 'tag' ? serial : '')}
      ${gunTell(card.t, art, rng, serial, g, deck.words)}
    </g>
    ${over}
    <path d="M12 32 H288 V42 H12 Z M12 134 H288 V144 H12 Z" fill="url(#${g}-plank)" stroke="#120a05" stroke-width=".8"/>
    <path d="M12 42 H22 V134 H12 Z M278 42 H288 V134 H278 Z" fill="url(#${g}-plankv)" stroke="#120a05" stroke-width=".8"/>
    <path d="M14 35 Q80 33 150 36 T286 35 M14 138 Q90 140 150 137 T286 139" stroke="rgba(0,0,0,.45)" stroke-width=".6" fill="none"/>
    <text class="sortc__stencil" x="150" y="141.4" text-anchor="middle">${esc(deck.words.stencil)}</text>
    ${nails}
    ${caption.map((row, k) => `<text class="sortc__line" x="16" y="${164 + k * 17}">${esc(row)}</text>`).join('')}`;
}

// ───────────────────────────── the door ─────────────────────────────
const DOOR_ROLES = ['lawyer', 'lawyer', 'accountant', 'muscle'];
const PX = 12; // the portrait's frame on the card
const PY = 30;
const PS = 156;

/** A tell drawn over the guest's portrait, in card units (the portrait's frame is PX, PY, PS). */
function doorTell(t, g, words) {
  if (t === 'badge') {
    // A detective's shield half out from under the lapel: a seven-point star in a shield, with a glint.
    return `<g class="sortc__tell" transform="translate(${PX + 40} ${PY + 118}) rotate(-12)">
      <path d="M0 -14 L11 -9 L11 3 Q11 12 0 17 Q-11 12 -11 3 L-11 -9 Z" fill="url(#${g}-brass)" stroke="#2a1d06" stroke-width="1"/>
      <path d="M0 -10 L8 -6.5 L8 3 Q8 10 0 13.6 Q-8 10 -8 3 L-8 -6.5 Z" fill="none" stroke="#5a4210" stroke-width=".7"/>
      <path d="M0 -5.5 L1.8 -1 L6.4 -1 L2.7 1.9 L4.1 6.4 L0 3.6 L-4.1 6.4 L-2.7 1.9 L-6.4 -1 L-1.8 -1 Z" fill="#3b2a08"/>
      <path d="M-6 -8 L-2 -10" stroke="#fff6dc" stroke-width="1.2" stroke-linecap="round"/>
      <path d="M-15 -20 L-4 22" stroke="#0d0909" stroke-width="7" stroke-linecap="round" opacity=".92"/>
    </g>`;
  }
  if (t === 'camera') {
    // A press camera held at the chest, below the chin: the box, the bellows and lens, and the flash dish low at its
    // side, so the face stays clear.
    return `<g class="sortc__tell" transform="translate(${PX + 98} ${PY + 120})">
      <path d="M2 30 L-8 44 M38 30 L48 44" stroke="#0d0b0b" stroke-width="7" stroke-linecap="round"/>
      <path d="M-4 8 L-14 4" stroke="#bdb6ad" stroke-width="2"/>
      <circle cx="-24" cy="4" r="12" fill="url(#${g}-dish)" stroke="#d9d2c4" stroke-width="1"/>
      <circle cx="-24" cy="4" r="7.5" fill="none" stroke="rgba(255,255,255,.35)" stroke-width=".8"/>
      <circle cx="-24" cy="4" r="3.4" fill="#fffaf0"/><circle cx="-24" cy="4" r="6" fill="#fffaf0" opacity=".25"/>
      <rect x="-4" y="0" width="46" height="32" rx="3" fill="url(#${g}-cam)" stroke="#d9d2c4" stroke-width="1"/>
      <rect x="2" y="4" width="34" height="24" rx="2" fill="#141416" stroke="rgba(236,227,211,.25)" stroke-width=".6"/>
      <circle cx="19" cy="16" r="10" fill="#0a0a0c" stroke="#d9d2c4" stroke-width="1.2"/>
      <circle cx="19" cy="16" r="6" fill="url(#${g}-lens)"/><circle cx="16.5" cy="13.5" r="1.8" fill="#fff" opacity=".7"/>
      <rect x="30" y="-5" width="10" height="6" rx="1" fill="#2a2a2e" stroke="#d9d2c4" stroke-width=".6"/>
    </g>`;
  }
  if (t === 'rose') {
    // A single rose pinned on the lapel: a spiral of petals on a stem, a dark leaf with a bone vein.
    return `<g class="sortc__tell" transform="translate(${PX + 104} ${PY + 126}) rotate(8)">
      <path d="M0 4 Q2 14 -1 22" stroke="#1f3a1c" stroke-width="2" fill="none"/>
      <path d="M0 13 Q10 8 13 15 Q6 19 0 13 Z" fill="#20351d" stroke="#c9bba5" stroke-width=".5"/>
      <path d="M1 14 L11 14.5" stroke="#c9bba5" stroke-width=".4"/>
      <circle cx="0" cy="0" r="9.5" fill="#6e0910" stroke="#2a0306" stroke-width=".8"/>
      <path d="M-8 1 Q-9 -8 0 -9 Q9 -8 8 1 Q6 7 0 7 Q-6 7 -8 1 Z" fill="url(#${g}-rose)"/>
      <path d="M-4 -1 Q-4 -5 0 -5 Q5 -5 4 0 Q3 3 0 3 Q-2 3 -2 1 Q-2 -1 0 -1" fill="none" stroke="#2a0306" stroke-width="1.1" stroke-linecap="round"/>
      <path d="M-8 1 Q-6 5 -2 6 M8 1 Q6 6 1 7" fill="none" stroke="#2a0306" stroke-width=".9"/>
      <path d="M-5 -6 Q-2 -8 1 -7.5" stroke="#ff8a92" stroke-width=".9" fill="none" stroke-linecap="round"/>
      <circle cx="0" cy="-12" r="1.4" fill="#d9d2c4"/>
    </g>`;
  }
  if (t === 'list') {
    // Roxie's note pinned to the corner of the photo: a torn slip, three lines in her hand and a cross over them.
    return `<g class="sortc__tell" transform="translate(${PX + PS - 30} ${PY + 26}) rotate(9)">
      <path d="M-24 -17 L24 -18 L23 -6 L25 1 L22 9 L24 17 L-23 18 L-25 6 L-22 -2 Z" fill="url(#${g}-tag)" stroke="#4d3d26" stroke-width=".7"/>
      <text class="sortc__note" x="-17" y="-6">${esc(words.note)}</text>
      <path d="M-18 1 Q-8 -1 4 1 T18 0 M-18 8 Q-4 6 10 8" stroke="#3a2a1a" stroke-width=".8" fill="none"/>
      <path d="M-13 -2 L13 15 M13 -3 L-11 15" stroke="#b0101c" stroke-width="3" stroke-linecap="round"/>
      <circle cx="0" cy="-15" r="3.4" fill="#b0101c" stroke="#3a0408" stroke-width=".7"/><circle cx="-1" cy="-16" r="1" fill="#ffd9d2"/>
    </g>`;
  }
  return '';
}

/** The velvet rope across the empty right half of a door card: two brass stanchions on round bases (drawn as solid
 * shapes, so their gradients have a box to fill) and a heavy rope sagging between them, with its shadow on the wall. */
function ropeArt(g) {
  const post = (x) => `<ellipse cx="${x}" cy="184" rx="13" ry="3.4" fill="#000" opacity=".55"/>
      <path d="M${x - 11} 183 Q${x - 11} 178 ${x} 177.5 Q${x + 11} 178 ${x + 11} 183 Z" fill="url(#${g}-brass)" stroke="#2a1d06" stroke-width=".7"/>
      <rect x="${x - 2.8}" y="128" width="5.6" height="50" rx="1.4" fill="url(#${g}-brassv)" stroke="#2a1d06" stroke-width=".6"/>
      <path d="M${x - 1.2} 130 V176" stroke="#fff0c2" stroke-opacity=".5" stroke-width=".8"/>
      <rect x="${x - 4.2}" y="127" width="8.4" height="3.4" rx="1" fill="url(#${g}-brass)" stroke="#2a1d06" stroke-width=".5"/>
      <circle cx="${x}" cy="122.5" r="5.4" fill="url(#${g}-brass)" stroke="#2a1d06" stroke-width=".6"/>
      <circle cx="${x - 1.8}" cy="120.6" r="1.5" fill="#fff6dc" opacity=".85"/>`;
  const rope = 'M200 132 Q236 160 272 132';
  return `<g class="sortc__rope">
      <path d="${rope}" fill="none" stroke="#000" stroke-width="7" stroke-linecap="round" opacity=".55" transform="translate(2 9)" filter="url(#${g}-blur)"/>
      ${post(196)}${post(276)}
      <path d="${rope}" fill="none" stroke="#2a0306" stroke-width="9" stroke-linecap="round"/>
      <path d="${rope}" fill="none" stroke="url(#${g}-velvet)" stroke-width="6.6" stroke-linecap="round"/>
      <path d="M205 136 Q236 156 267 136" fill="none" stroke="#ff8a92" stroke-opacity=".4" stroke-width="1"/>
      <path d="M196 129 L201 133 M276 129 L271 133" stroke="#d0a84e" stroke-width="2.4" stroke-linecap="round"/>
    </g>`;
}

function doorFace(card, deck, g, practice) {
  const role = DOOR_ROLES[card.s % DOOR_ROLES.length];
  const portrait = portraitSVG({ seed: card.s, gender: 'm', role }, { size: PS }).replace('<svg ', `<svg x="${PX}" y="${PY}" `);
  const caption = wrap(cardLine(deck, card, { practice }), 19);
  return `
    <rect x="${PX - 1}" y="${PY - 1}" width="${PS + 2}" height="${PS + 2}" rx="3" fill="#000"/>
    <g clip-path="url(#${g}-photo)">
      ${portrait}
      ${doorTell(card.t, g, deck.words)}
    </g>
    <rect x="${PX - 1}" y="${PY - 1}" width="${PS + 2}" height="${PS + 2}" rx="3" fill="none" stroke="rgba(236,227,211,.34)" stroke-width="1.2"/>
    ${caption.map((row, k) => `<text class="sortc__line" x="181" y="${54 + k * 17}">${esc(row)}</text>`).join('')}
    ${ropeArt(g)}`;
}

/** One card's face: the frame, the deck's art (its line in full on a practice round), the fuse and the two stamps. */
function cardSvg(card, i, n, deck, id, practice = false) {
  const g = `${id}-c${i}`;
  const face = deck.id === 'door' ? doorFace(card, deck, g, practice) : crateFace(card, deck, g, practice);
  const right = deck.id === 'door' ? deck.words.club : `${deck.words.lot} ${20 + (card.s % 70)}-${'BCDFGK'[card.s % 6]}`;
  return `<svg class="sortc" viewBox="0 0 ${CW} ${CH}" aria-hidden="true">
    <defs>
      <linearGradient id="${g}-paper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#211617"/><stop offset=".55" stop-color="#140e0e"/><stop offset="1" stop-color="#0b0808"/></linearGradient>
      <radialGradient id="${g}-sheen" cx="22%" cy="0%" r="90%"><stop offset="0" stop-color="#ffd9d2" stop-opacity=".09"/><stop offset="1" stop-color="#ffd9d2" stop-opacity="0"/></radialGradient>
      <linearGradient id="${g}-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b7480"/><stop offset=".35" stop-color="#343a43"/><stop offset=".7" stop-color="#1c2026"/><stop offset="1" stop-color="#0e1013"/></linearGradient>
      <linearGradient id="${g}-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a4a22"/><stop offset=".45" stop-color="#5a2c12"/><stop offset="1" stop-color="#2a1207"/></linearGradient>
      <linearGradient id="${g}-board" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2614"/><stop offset="1" stop-color="#1e130a"/></linearGradient>
      <linearGradient id="${g}-plank" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a77a45"/><stop offset=".5" stop-color="#7a5430"/><stop offset="1" stop-color="#4b321b"/></linearGradient>
      <linearGradient id="${g}-plankv" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#93693b"/><stop offset="1" stop-color="#4b321b"/></linearGradient>
      <radialGradient id="${g}-lamp" cx="50%" cy="10%" r="80%"><stop offset="0" stop-color="#ffd9d2" stop-opacity=".16"/><stop offset=".6" stop-color="#d4142a" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></radialGradient>
      <radialGradient id="${g}-rust" cx="40%" cy="40%" r="70%"><stop offset="0" stop-color="#d0672b"/><stop offset=".55" stop-color="#9a4316"/><stop offset="1" stop-color="#5e2309"/></radialGradient>
      <linearGradient id="${g}-tag" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1e6cc"/><stop offset="1" stop-color="#cbb995"/></linearGradient>
      <linearGradient id="${g}-brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0c2"/><stop offset=".4" stop-color="#d0a84e"/><stop offset="1" stop-color="#6e5218"/></linearGradient>
      <linearGradient id="${g}-brassv" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6e5218"/><stop offset=".45" stop-color="#e9cf86"/><stop offset="1" stop-color="#5a4210"/></linearGradient>
      <linearGradient id="${g}-velvet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5864"/><stop offset=".5" stop-color="#b0101c"/><stop offset="1" stop-color="#5a060c"/></linearGradient>
      <radialGradient id="${g}-dish" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset=".45" stop-color="#b9b6b0"/><stop offset="1" stop-color="#55524e"/></radialGradient>
      <linearGradient id="${g}-cam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a50"/><stop offset="1" stop-color="#141416"/></linearGradient>
      <radialGradient id="${g}-lens" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#6a7fa0"/><stop offset=".5" stop-color="#1c2533"/><stop offset="1" stop-color="#05070a"/></radialGradient>
      <radialGradient id="${g}-rose" cx="45%" cy="35%" r="70%"><stop offset="0" stop-color="#ff5864"/><stop offset=".6" stop-color="#b0101c"/><stop offset="1" stop-color="#5a060c"/></radialGradient>
      <filter id="${g}-blur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
      <filter id="${g}-cast" x="-10%" y="-20%" width="125%" height="160%"><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .75 0"/><feGaussianBlur stdDeviation="2.4"/><feOffset dx="3" dy="7"/></filter>
      <clipPath id="${g}-clip"><rect width="${CW}" height="${CH}" rx="11"/></clipPath>
      <clipPath id="${g}-photo"><rect x="${PX}" y="${PY}" width="${PS}" height="${PS}" rx="2.5"/></clipPath>
      <clipPath id="${g}-grip"><path d="M6 28 L40 28 L33 76 Q32 80 27 80 L4 78 Q-1 77 0 72 Z"/></clipPath>
    </defs>
    <rect width="${CW}" height="${CH}" rx="11" fill="url(#${g}-paper)"/>
    <g clip-path="url(#${g}-clip)">
      ${face}
      <rect width="${CW}" height="${CH}" fill="url(#${g}-sheen)"/>
    </g>
    <text class="sortc__kicker" x="16" y="20">${esc(deck.unit)} ${i + 1} / ${n}</text>
    <text class="sortc__head" x="${CW - 16}" y="20" text-anchor="end">${esc(right)}</text>
    <rect x=".75" y=".75" width="${CW - 1.5}" height="${CH - 1.5}" rx="10.5" fill="none" stroke="rgba(212,20,42,.55)" stroke-width="1.5"/>
    <rect x="4.5" y="4.5" width="${CW - 9}" height="${CH - 9}" rx="8" fill="none" stroke="rgba(236,227,211,.07)"/>
  </svg>
  <svg class="sortc sortc--over" viewBox="0 0 ${CW} ${CH}" aria-hidden="true">
    <defs><radialGradient id="${g}-spark"><stop offset="0" stop-color="#fff6f2"/><stop offset=".3" stop-color="#ff8a92" stop-opacity=".9"/><stop offset="1" stop-color="#ff3b4a" stop-opacity="0"/></radialGradient></defs>
    <path class="sortc__fuseglow" d="${fusePath(3, 3, CW - 6, CH - 6, 9)}" data-fuseglow/>
    <path class="sortc__fuse" d="${fusePath(3, 3, CW - 6, CH - 6, 9)}" data-fuse/>
    <g class="sortc__head-ember" transform="translate(${CW / 2} 3)" data-head><circle r="9" fill="url(#${g}-spark)"/><circle r="2.2" fill="#fff6f2"/></g>
    ${stampSvg('in', deck.stampIn, -11)}
    ${stampSvg('out', deck.stampOut, 10)}
  </svg>`;
}

/** A rubber stamp across the middle of a card, as wide as its word (Oswald caps at 23 px: about 16.5 px a letter). */
function stampSvg(dir, word, rot) {
  const w = Math.round(String(word).length * 16.5 + 30);
  return `<g class="sortc__stamp sortc__stamp--${dir}" transform="translate(150 96) rotate(${rot})" data-stamp="${dir}">
      <rect x="${-w / 2}" y="-20" width="${w}" height="40" rx="5"/><rect x="${-w / 2 + 4}" y="-16" width="${w - 8}" height="32" rx="3" class="sortc__stampin"/>
      <text x="0" y="9" text-anchor="middle">${esc(word)}</text>
    </g>`;
}

/** The back of a card: blood-red lattice, a medallion with the deck's mark. */
function backSvg(id, deck) {
  const g = `${id}-back`;
  return `<svg class="sortc sortc--back" viewBox="0 0 ${CW} ${CH}" aria-hidden="true">
    <defs>
      <linearGradient id="${g}-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5a060c"/><stop offset=".5" stop-color="#2a0306"/><stop offset="1" stop-color="#140204"/></linearGradient>
      <pattern id="${g}-lat" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0 H14 M0 0 V14" stroke="#ff3b4a" stroke-opacity=".16" stroke-width="1"/></pattern>
      <radialGradient id="${g}-med" cx="45%" cy="35%" r="70%"><stop offset="0" stop-color="#3a0408"/><stop offset="1" stop-color="#0b0606"/></radialGradient>
    </defs>
    <rect width="${CW}" height="${CH}" rx="11" fill="url(#${g}-bg)"/>
    <rect x="12" y="12" width="${CW - 24}" height="${CH - 24}" rx="6" fill="url(#${g}-lat)" stroke="rgba(236,227,211,.22)"/>
    <rect x="17" y="17" width="${CW - 34}" height="${CH - 34}" rx="4" fill="none" stroke="rgba(236,227,211,.12)"/>
    <circle cx="150" cy="100" r="36" fill="url(#${g}-med)" stroke="rgba(236,227,211,.4)" stroke-width="1.2"/>
    <circle cx="150" cy="100" r="30" fill="none" stroke="rgba(255,59,74,.5)" stroke-dasharray="2 3"/>
    <text class="sortc__backmark" x="150" y="108" text-anchor="middle">${deck.id === 'door' ? 'P' : 'RL'}</text>
    <rect x=".75" y=".75" width="${CW - 1.5}" height="${CH - 1.5}" rx="10.5" fill="none" stroke="rgba(212,20,42,.7)" stroke-width="1.5"/>
  </svg>`;
}

/** A crate seen from the front, for the dock behind the cards: planks, a cross brace, stencil marks. */
function crateBox(x, y, w, h, shade) {
  let planks = '';
  for (let k = 1; k < 4; k++) planks += `<line x1="${x}" x2="${x + w}" y1="${f1(y + (h * k) / 4)}" y2="${f1(y + (h * k) / 4)}" stroke="#000" stroke-opacity=".5"/>`;
  return `<g opacity="${shade}">
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#3b2614" stroke="#0d0805" stroke-width="1.2"/>${planks}
    <path d="M${x + 3} ${y + 3} L${x + w - 3} ${y + h - 3} M${x + w - 3} ${y + 3} L${x + 3} ${y + h - 3}" stroke="#5d421f" stroke-width="4"/>
    <rect x="${x}" y="${y}" width="5" height="${h}" fill="#4b321b"/><rect x="${x + w - 5}" y="${y}" width="5" height="${h}" fill="#4b321b"/>
  </g>`;
}

/** The stage behind the cards: crates stacked on the dock under a hanging lamp (crates), or the Lounge's brick wall
 * and its neon over the door (door). The cards cover most of it while they last; it is what is left when they are gone. */
function sceneSvg(id, deck) {
  const door = deck.id === 'door';
  let back = '';
  if (door) {
    for (let r = 0; r < 12; r++) {
      for (let c = -1; c < 10; c++) {
        const x = c * 40 + (r % 2 ? 20 : 0);
        back += `<rect x="${x + 1}" y="${r * 20 + 1}" width="38" height="18" rx="1.5" fill="#1d0d0d" opacity="${0.45 + ((r * 7 + c * 3) % 5) * 0.1}"/>`;
      }
    }
    back += `<rect x="129" y="92" width="100" height="138" rx="3" fill="#0b0606" stroke="#3a0408" stroke-width="2"/>
      <rect x="137" y="100" width="84" height="130" fill="#140808"/>
      <rect x="171" y="112" width="16" height="10" rx="1.5" fill="#2a0d0d" stroke="#5a060c"/>
      <circle cx="210" cy="168" r="3" fill="#d0a84e"/>
      <g filter="url(#${id}-neon)" opacity=".9"><text class="sort-neon" x="179" y="62" text-anchor="middle" fill="#ff3b4a" stroke="#ff3b4a" stroke-width="3">${esc(deck.words.sign)}</text></g>
      <text class="sort-neon" x="179" y="62" text-anchor="middle" fill="none" stroke="#ffd9d2" stroke-width="1.1">${esc(deck.words.sign)}</text>
      <path d="M104 72 H254" stroke="#ff3b4a" stroke-width="1.2" opacity=".55"/>
      <rect y="${H - 34}" width="${W}" height="34" fill="url(#${id}-wet)"/>`;
  } else {
    for (let k = 0; k < 7; k++) back += `<line x1="0" x2="${W}" y1="${12 + k * 14}" y2="${12 + k * 14}" stroke="#000" stroke-opacity=".55"/>`;
    back += `<rect y="104" width="${W}" height="${H - 104}" fill="url(#${id}-floor)"/>`;
    for (let k = 0; k < 9; k++) back += `<path d="M${-40 + k * 52} ${H} L${110 + k * 18} 104" stroke="rgba(0,0,0,.65)" stroke-width="1.4"/>`;
    back += crateBox(-10, 120, 62, 52, 0.9) + crateBox(-4, 172, 70, 60, 1) + crateBox(2, 74, 50, 46, 0.75)
      + crateBox(300, 128, 66, 54, 0.95) + crateBox(292, 182, 76, 52, 1)
      + `<path d="M179 0 V18" stroke="#2a2a2c" stroke-width="2"/>
      <path d="M163 30 L195 30 L187 18 L171 18 Z" fill="#1d1f23" stroke="#0b0b0d"/>
      <ellipse cx="179" cy="31" rx="8" ry="3" fill="#fff1d6"/>
      <path d="M163 30 L70 230 L288 230 L195 30 Z" fill="url(#${id}-beam)"/>`;
  }
  return `<svg class="sort-scene" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="${door ? 22 : 18}%" r="85%"><stop offset="0" stop-color="${door ? '#3a070d' : '#2e1a0e'}"/><stop offset=".55" stop-color="#120b0b"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <linearGradient id="${id}-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22160d"/><stop offset="1" stop-color="#070505"/></linearGradient>
      <linearGradient id="${id}-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9c8" stop-opacity=".16"/><stop offset="1" stop-color="#ffe9c8" stop-opacity="0"/></linearGradient>
      <linearGradient id="${id}-wet" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b4a" stop-opacity="0"/><stop offset="1" stop-color="#ff3b4a" stop-opacity=".12"/></linearGradient>
      <filter id="${id}-neon" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="3.2"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    ${back}
    <rect width="${W}" height="${H}" fill="none" stroke="rgba(255,217,210,.04)"/>
  </svg>`;
}

const padHtml = (hint, deck) => `<div class="sort-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="sort-pad__track" aria-hidden="true">
      <span class="sort-pad__chev sort-pad__chev--l"><i></i><i></i><i></i></span>
      <span class="sort-pad__ghost"><b>${esc(SORT_CALLS.swipe)}</b></span>
      <span class="sort-pad__chev sort-pad__chev--r"><i></i><i></i><i></i></span>
    </span>
    <span class="sort-pad__btns">
      <span class="sort-pad__btn sort-pad__btn--no" data-call="out"><em aria-hidden="true">‹</em>${esc(deck.no)}</span>
      <span class="sort-pad__btn sort-pad__btn--yes" data-call="in">${esc(deck.yes)}<em aria-hidden="true">›</em></span>
    </span>
    <span class="sort-pad__keys">← ${esc(deck.no)} · ${esc(deck.yes)} →</span>
  </div>`;

// ───────────────────────────── the round ─────────────────────────────
export default function mount(el, params, api) {
  const id = `sort${++uid}`;
  const deck = deckOf(params);
  const cards = params.cards || [];
  const n = cards.length;
  const reduced = !!api.reduced;

  // ── the art: the scene, the deck (every card pre-rendered now, face down), the fx layer ──
  const demoCard = { t: deck.id === 'door' ? 'badge' : 'rust', c: 0, s: 424242, k: 'rifle' };
  el.innerHTML = `<div class="sort-stage">${sceneSvg(id, deck)}
    <div class="sort-deck${reduced ? ' is-reduced' : ''}" data-deck="${deck.id}">
      ${cards.map((card, i) => `<div class="sort-card" data-i="${i}">${cardSvg(card, i, n, deck, id, !!params.practice)}<div class="sort-card__back">${backSvg(`${id}-${i}`, deck)}</div></div>`).join('')}
      ${api.practice ? `<div class="sort-card is-demo" data-i="demo">${cardSvg(demoCard, 0, n, deck, `${id}d`, true)}<div class="sort-card__back">${backSvg(`${id}-d`, deck)}</div><span class="ghost-finger sort-ghost"></span></div>` : ''}
    </div>
    <svg class="sort-fx" viewBox="0 0 ${W} ${H}" aria-hidden="true"><g data-fx></g></svg></div>`;
  api.thumb.innerHTML = padHtml(api.hint || deck.hint, deck);
  const deckEl = el.querySelector('.sort-deck');
  const cardEls = [...el.querySelectorAll('.sort-card:not(.is-demo)')];
  const demoEl = el.querySelector('.sort-card.is-demo');
  const fx = el.querySelector('[data-fx]');
  const btnNo = api.thumb.querySelector('.sort-pad__btn--no');
  const btnYes = api.thumb.querySelector('.sort-pad__btn--yes');
  const fuses = cardEls.map((c) => {
    const path = c.querySelector('[data-fuse]');
    return { path, glow: c.querySelector('[data-fuseglow]'), head: c.querySelector('[data-head]'), len: 0 };
  });

  const calls = [];
  let cur = 0; // the card being played (n when the round is over)
  let shownAt = 0; // when card `cur` shows (ms from GO)
  let up = false; // card `cur` is on screen and waiting for a call
  let over = false;
  let drag = null; // { id, x0, y0, card, dx, dy } the finger moving the card
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  /** Where each card sits: the top one in play, the next two peeking under it, the rest hidden under them. */
  function stack() {
    cardEls.forEach((c, i) => {
      const depth = i - cur;
      if (depth < 0) return;
      c.style.zIndex = String(20 - depth);
      c.dataset.depth = String(Math.min(depth, 3));
    });
  }
  stack();

  // ── juice ──
  function sparks(x, y, dir) {
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = (dir > 0 ? 0 : 180) + (k - 2.5) * 22 + (Math.random() * 12 - 6);
      html += `<g transform="translate(${f1(x)} ${f1(y + (k - 2.5) * 14)}) rotate(${f1(a)})"><line class="spark" x1="0" y1="0" x2="${f1(5 + Math.random() * 4)}" y2="0" style="--d:${(26 + Math.random() * 24).toFixed(0)}px;animation-delay:${k * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  /** The word for a call, on the card's head strip (clear of the face, so it never covers the next card's tell),
   * gone in under half a second; a new one replaces the last. */
  function callout(word, tone) {
    fx.querySelectorAll('.sort-fx__call').forEach((o) => o.remove());
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `sort-fx__call is-${tone}`);
    t.setAttribute('x', String(W / 2));
    t.setAttribute('y', '38');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 480);
  }
  function flash(cls) {
    deckEl.classList.remove('is-hit', 'is-miss');
    void deckEl.getBoundingClientRect();
    deckEl.classList.add(cls);
  }
  function lit(dir) {
    btnYes.classList.toggle('is-lit', dir === 'in');
    btnNo.classList.toggle('is-lit', dir === 'out');
  }

  // ── a card's life: shows, burns down, goes ──
  function show(i, t) {
    const c = cardEls[i];
    if (!c) return;
    up = true;
    c.classList.add('is-up');
    const f = fuses[i];
    if (!f.len) f.len = f.path.getTotalLength();
    f.path.style.strokeDasharray = `${f.len} ${f.len}`;
    f.glow.style.strokeDasharray = `${f.len} ${f.len}`;
    burn(i, t);
    api.sfx('key', { gain: 0.22 });
  }
  function burn(i, t) {
    const f = fuses[i];
    if (!f?.len) return;
    const left = Math.max(0, Math.min(1, 1 - (t - shownAt) / params.windowMs));
    const on = f.len * left;
    f.path.style.strokeDashoffset = '0';
    f.path.style.strokeDasharray = `${on.toFixed(1)} ${f.len.toFixed(1)}`;
    f.glow.style.strokeDasharray = `${on.toFixed(1)} ${f.len.toFixed(1)}`;
    const p = f.path.getPointAtLength(on);
    f.head.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    cardEls[i].classList.toggle('is-low', left < 0.3);
  }
  /** The card at `i` leaves: flung the way it was called (dir 1 in, −1 out), or burnt out (dir 0). */
  function leave(i, dir, good) {
    const c = cardEls[i];
    if (!c) return;
    up = false;
    c.classList.remove('is-up', 'is-low', 'is-drag');
    c.style.transform = '';
    c.style.removeProperty('--tilt');
    c.querySelectorAll('[data-stamp]').forEach((s) => { s.style.opacity = ''; });
    if (dir) c.querySelector(`[data-stamp="${dir > 0 ? 'in' : 'out'}"]`)?.classList.add('is-set');
    c.classList.add(dir > 0 ? 'is-gone-r' : dir < 0 ? 'is-gone-l' : 'is-burnt', good ? 'is-good' : 'is-bad');
    lit(null);
    later(() => { c.style.visibility = 'hidden'; }, reduced ? 200 : 520);
  }
  function next(t) {
    cur += 1;
    stack();
    if (cur >= n) {
      over = true;
      api.done();
      return;
    }
    if (t >= shownAt) show(cur, t);
  }

  /** Every card whose window ran out before `t` with no call burns out (the grade calls them 'slow'). */
  function sync(t, grace = 0) {
    while (!over && cur < n && up && t > shownAt + params.windowMs + grace) {
      if (settle()) continue;
      const i = cur;
      api.pip(i, 'miss');
      api.sfx('deny');
      api.shake();
      api.say(SORT_CALLS.slow);
      callout(SORT_CALLS.slow, 'miss');
      flash('is-miss');
      leave(i, 0, false);
      shownAt = nextShow(params, shownAt);
      if (drag) drag.card = -2; // the finger on it is spent: lift and swipe the next one
      next(t);
    }
  }

  /** A call on the card that is up, at `t` ms from GO; d is 'in' or 'out'. Returns whether it counted. */
  function call(t, d) {
    if (over || cur >= n || t < 0) return false;
    sync(t);
    if (!over && !up && t >= shownAt) show(cur, t); // due, though no frame has drawn it yet
    if (over || !up || t < shownAt || t > shownAt + params.windowMs) return false;
    const at = Math.round(t);
    const c = { i: cur, d, at };
    calls.push(c);
    const [part, mark] = callScore(params, cur, shownAt, c);
    const i = cur;
    const dir = d === 'in' ? 1 : -1;
    api.sfx('tap');
    if (part) {
      api.pip(i, 'perfect');
      api.vibrate(12);
      flash('is-hit');
      sparks(dir > 0 ? 330 : 28, 115, dir);
      callout(SORT_CALLS.right, 'perfect');
      api.say(`${dir > 0 ? deck.stampIn : deck.stampOut}. ${SORT_CALLS.right}`);
    } else {
      api.pip(i, 'miss');
      api.sfx('deny');
      api.shake();
      flash('is-miss');
      callout(SORT_CALLS[mark] || SORT_CALLS.wrong, 'miss');
      api.say(SORT_CALLS[mark] || SORT_CALLS.wrong);
    }
    leave(i, dir, !!part);
    shownAt = nextShow(params, shownAt, at);
    if (drag) drag.card = -2;
    next(t);
    return true;
  }

  // ── input: a finger on the stage moves the card (the stage's own capture keeps the pointer on the surface), even
  // one that lands on a button; a button press with no swipe calls as the thumb lifts, timed when it went down; the
  // arrow keys call at once ──
  const surface = api.area.closest('.stage__play') || api.area.parentElement;
  const timeOf = (e) => api.now() - eventAge(e);
  const inside = (b, e) => {
    const r = b.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  /** Far enough sideways, and more sideways than up or down, to be a call. */
  const swiped = (d) => Math.abs(d.dx) >= SWIPE_PX && Math.abs(d.dx) >= Math.abs(d.dy) * 0.5;
  /** A thumb still resting on a button when its card's window closes: its press is the call. */
  function settle() {
    const b = drag?.btn;
    if (!b || drag.card !== cur || swiped(drag)) return false;
    drag.btn = null;
    b.el.classList.remove('is-down');
    return call(b.t, b.d);
  }
  function dragTo(e) {
    if (!drag || drag.card !== cur || !up) return;
    drag.dx = e.clientX - drag.x0;
    drag.dy = e.clientY - drag.y0;
    const c = cardEls[cur];
    c.classList.add('is-drag');
    const tilt = reduced ? 0 : Math.max(-16, Math.min(16, drag.dx * 0.07));
    c.style.transform = `translate(${drag.dx.toFixed(1)}px, ${(reduced ? 0 : Math.abs(drag.dx) * 0.04).toFixed(1)}px) rotate(${tilt.toFixed(2)}deg)`;
    const k = Math.min(1, Math.abs(drag.dx) / (SWIPE_PX * 1.6));
    const sIn = c.querySelector('[data-stamp="in"]');
    const sOut = c.querySelector('[data-stamp="out"]');
    sIn.style.opacity = drag.dx > 0 ? k.toFixed(2) : '0';
    sOut.style.opacity = drag.dx < 0 ? k.toFixed(2) : '0';
    lit(Math.abs(drag.dx) >= SWIPE_PX ? (drag.dx > 0 ? 'in' : 'out') : drag.btn?.d ?? null);
  }
  function snapBack() {
    const c = cardEls[drag?.card];
    if (c && drag.card === cur) {
      c.classList.remove('is-drag');
      c.style.transform = '';
      c.querySelectorAll('[data-stamp]').forEach((s) => { s.style.opacity = ''; });
    }
    lit(null);
  }
  const onDown = (e) => {
    if (over || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = timeOf(e);
    if (t < 0) return; // before GO the stage says "Too early"; nothing moves
    let btn = null;
    for (const [b, d] of [[btnYes, 'in'], [btnNo, 'out']]) if (inside(b, e)) btn = { el: b, d, t };
    if (btn && drag) {
      // a second finger on a button while the first holds the card: a plain tap
      btn.el.classList.add('is-down');
      later(() => btn.el.classList.remove('is-down'), 140);
      call(t, btn.d);
      return;
    }
    if (drag) return; // one card, one finger
    sync(t);
    // A thumb that lands on a button may still swipe the card from there: the button's call (timed when it went
    // down) is made when the thumb lifts without a swipe, or when the card's window closes under a still thumb.
    if (btn) { btn.el.classList.add('is-down'); lit(btn.d); }
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, card: up ? cur : -1, dx: 0, dy: 0, btn };
  };
  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id || over) return;
    if (drag.card !== cur || !up) {
      // Pressed in the beat between two cards: the next card picks the finger up from where it is now.
      if (up && drag.card === -1) Object.assign(drag, { card: cur, x0: e.clientX, y0: e.clientY });
      else return;
    }
    dragTo(e);
  };
  const onUp = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const t = timeOf(e);
    const d = drag;
    drag = null;
    d.btn?.el.classList.remove('is-down');
    if (!over) {
      if (d.card === cur && up) {
        d.dx = e.clientX - d.x0;
        d.dy = e.clientY - d.y0;
        if (swiped(d) && call(t, d.dx > 0 ? 'in' : 'out')) return;
      }
      if (d.btn && !swiped(d) && call(d.btn.t, d.btn.d)) return;
    }
    drag = d;
    snapBack();
    drag = null;
  };
  const onCancel = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.btn?.el.classList.remove('is-down');
    snapBack();
    drag = null;
  };
  const onKey = (e) => {
    if (over || e.repeat || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    const t = timeOf(e);
    const b = e.key === 'ArrowRight' ? btnYes : btnNo;
    b.classList.add('is-down');
    later(() => b.classList.remove('is-down'), 140);
    call(t, e.key === 'ArrowRight' ? 'in' : 'out');
  };
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove);
  surface.addEventListener('pointerup', onUp);
  surface.addEventListener('pointercancel', onCancel);
  document.addEventListener('keydown', onKey);

  // ── the practice demo: a ghost finger swipes a card with a tell away before GO ──
  const demo = api.practice && demoEl && api.lead >= 1800 ? { show: 300, drag: 850, fling: 1250 } : null;
  let demoStep = 0;
  if (demoEl) {
    demoEl.style.zIndex = '30';
    if (!demo) demoEl.remove();
  }

  function frame(t) {
    if (t < 0) {
      if (!demo || !demoEl.isConnected) return;
      const tau = t + api.lead;
      if (demoStep === 0 && tau >= demo.show) { demoStep = 1; demoEl.classList.add('is-up'); }
      if (demoStep === 1 && tau >= demo.drag) { demoStep = 2; demoEl.classList.add('is-touch'); }
      if (demoStep === 2) {
        const k = Math.min(1, (tau - demo.drag) / (demo.fling - demo.drag));
        const dx = -70 * k;
        demoEl.style.transform = `translate(${dx.toFixed(1)}px, ${(Math.abs(dx) * 0.04).toFixed(1)}px) rotate(${(reduced ? 0 : dx * 0.07).toFixed(2)}deg)`;
        demoEl.querySelector('[data-stamp="out"]').style.opacity = String(Math.min(1, k * 1.4));
        if (k >= 1) {
          demoStep = 3;
          demoEl.style.transform = '';
          demoEl.classList.remove('is-up');
          demoEl.classList.add('is-gone-l', 'is-good');
          demoEl.querySelector('[data-stamp="out"]').classList.add('is-set');
          flash('is-hit');
          sparks(28, 115, -1);
          callout(SORT_CALLS.demo, 'perfect');
          later(() => demoEl.remove(), 600);
        }
      }
      return;
    }
    if (demoEl?.isConnected) demoEl.remove();
    if (over || cur >= n) return;
    // The card's window is the game's: it burns out a beat after its last moment, so an in-time call still lands.
    sync(Math.min(t, api.now()), EXPIRE_GRACE);
    if (over) return;
    if (!up && t >= shownAt) show(cur, t);
    if (up) burn(cur, t);
  }

  return {
    slots: n,
    inputs() {
      settle(); // a thumb still on a button: its press counts
      over = true; // time is up: nothing more counts
      return { calls: calls.map((c) => ({ ...c })) };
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
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}

export { truthOf };
