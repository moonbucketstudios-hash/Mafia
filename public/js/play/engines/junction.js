// JUNCTION on the stage (PLAN §3.4): The Getaway, drawn as a police dispatch map of Port Carmine at night. Blood-red
// grid lines on black, rooftops with wet bone edges, your black sedan in a siren-red medal at the bottom, and a
// junction ahead with three exits (Alley, Bridge, Market, Tunnel, Docks or Overpass, each drawn at the end of its
// street). Partway into each corner a cruiser pulls across the blocked street with its light bar strobing red and
// white, and the light sweeps down the street (and across its exit card) for lightMs. The blocked street's card sinks
// back under the cruiser and a striped BLOCKED barrier while the open streets' arrows wake up, so the brightest card
// never reads as the way out. Swipe away from the lights (left, up or right), tap an exit card, or press ← ↑ →. A clean turn slides the map 200 px and the wheels squeal
// ('tap'); a crash cracks the windshield ('shot', a 4 px jolt) and you keep driving. Reduced motion: no slide, no
// jolt, no strobe; the light is a still outline with a word ("Lights on the bridge"), which the screen reader says too.
//
// Turns are graded by the shared engine (turnScore, the server's own), so the pip a corner gets here is the server's.
// params (shared/play/junction.js gen): { legMs, earlyMs, lightMs, limitMs, practice, reduced, wheel, junctions: [{ at,
// reveal, window, sign, exits: [{ d, kind, street }], blocked, hint }] }.
// mount(el, params, api) → { slots, inputs(), frame(t), destroy() }; api is the stage's (play/stage.js).
import { EXITS, openDirs, cornerAt, turnScore } from '/shared/play/junction.js';
import { esc, cls } from '../../util.js';
import { icon, portrait } from '../../ui.js';
import { capture, eventAge, swipeOf, SWIPE_MIN_PX } from '../../gesture.js';

const W = 358;
const H = 230;
const CX = 179; // the junction's centre
const CY = 100;
const RW = 22; // half a road
const CAR_Y = 198;
const ROT = { L: -90, U: 0, R: 90 };
const END = { L: 140, U: 66, R: 140 }; // where an exit's end art sits, from the centre
const SLIDE = { L: [200, 0], U: [0, 200], R: [-200, 0] }; // a clean turn moves the map the other way
const SWIPE_DIR = { left: 'L', up: 'U', right: 'R' };
const KEY_DIR = { ArrowLeft: 'L', ArrowUp: 'U', ArrowRight: 'R' };
const SVGNS = 'http://www.w3.org/2000/svg';
const BEAT_MS = 650; // after the last corner, before the stage counts it

/** Every word the chase shows (test/chase.test.js runs them through the copy check). */
export const COPY = Object.freeze({
  radio: 'All units: {a} and {b}, black sedan.',
  radioNext: 'Units to {a} and {b}. Do not lose that sedan.',
  wheelOpen: 'Hold on to something.',
  call: Object.freeze({ L: 'Left! Left!', U: 'Straight on!', R: 'Right, hard right!' }),
  dispatch: 'Dispatch',
  channel: 'Dispatch · ch 9',
  practice: 'Swipe away from the lights', // the tutorial's chip, and the rule line under the cards on a phone
  keys: 'Swipe or tap a street · ← ↑ →',
  ruleKeys: 'Away from the lights · ← ↑ →', // the rule line on a desk
  blocked: 'Blocked', // on the card of a street the cruiser has blocked, while its light is on
  lights: 'Lights on the {exit}',
  lightsTwo: 'Lights on the {a} and the {b}',
  marks: Object.freeze({ clean: 'Clean', early: 'Too soon', late: 'Too slow', blocked: 'Into the lights', hesitated: 'Froze' }),
  kicker: 'Getaway · Corner {n} of {of}'
});
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
/** "Ferris & Ninth" → ['Ferris', 'Ninth']. */
const crossOf = (sign) => String(sign || '').split(' & ');

let uid = 0;

// ───────────────────────────── art ─────────────────────────────

/** A small seeded stream for the rooftops (looks only: the round's own seed never reaches the client's art). */
function stream(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h >>>= 0) % 10000) / 10000;
  };
}

/** One city block seen from above: rooftops, vents, a water tower, a few lit windows, the wet curb catching light. */
function block(x, y, w, h, rnd, id) {
  let out = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="url(#${id}-blk)"/>`;
  // Rooftops: a row of buildings across the block, each its own height of shade.
  let cx = x + 4;
  while (cx < x + w - 10) {
    const bw = Math.min(x + w - 4 - cx, 16 + Math.floor(rnd() * 26));
    const tone = 18 + Math.floor(rnd() * 14);
    out += `<rect x="${cx.toFixed(1)}" y="${y + 4}" width="${bw.toFixed(1)}" height="${h - 8}" rx="2" fill="rgb(${tone + 8},${tone - 4},${tone - 4})" stroke="rgba(7,6,6,.9)" stroke-width="1.4"/>`;
    // A parapet highlight on the street side, wet from the rain.
    out += `<line x1="${(cx + 1).toFixed(1)}" x2="${(cx + bw - 1).toFixed(1)}" y1="${y + 5}" y2="${y + 5}" stroke="rgba(236,227,211,.10)" stroke-width="1"/>`;
    const r = rnd();
    if (r < 0.34 && bw > 14 && h > 24) {
      out += `<circle cx="${(cx + bw / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" r="5.5" fill="#1d1414" stroke="rgba(236,227,211,.22)" stroke-width="1"/><circle cx="${(cx + bw / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" r="2.4" fill="none" stroke="rgba(236,227,211,.14)"/>`;
    } else if (r < 0.7) {
      const vx = cx + 3 + rnd() * Math.max(1, bw - 12);
      const vy = y + 8 + rnd() * Math.max(1, h - 20);
      out += `<rect x="${vx.toFixed(1)}" y="${vy.toFixed(1)}" width="7" height="5" rx="1" fill="#2a2020" stroke="rgba(7,6,6,.9)"/><line x1="${(vx + 1.5).toFixed(1)}" x2="${(vx + 5.5).toFixed(1)}" y1="${(vy + 2.5).toFixed(1)}" y2="${(vy + 2.5).toFixed(1)}" stroke="rgba(236,227,211,.18)"/>`;
    }
    // Skylights: a lit one now and then.
    for (let k = 0; k < 3; k++) {
      if (rnd() < 0.34) {
        const wx = cx + 3 + rnd() * Math.max(1, bw - 7);
        const wy = y + 8 + rnd() * Math.max(1, h - 16);
        out += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="3" height="2.4" fill="${rnd() < 0.5 ? '#ff6a5a' : '#ece3d3'}" opacity="${rnd() < 0.5 ? 0.45 : 0.22}"/>`;
      }
    }
    cx += bw + 2;
  }
  return `${out}<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="5" fill="none" stroke="rgba(236,227,211,.16)" stroke-width="1"/>`;
}

/** The far end of an exit, drawn pointing up from (0, 0) with the road at x −22…22 (rotated into place). */
function endArt(kind, id) {
  switch (kind) {
    case 'tunnel':
      return `<path d="M-40 6 L-40 -12 Q0 -48 40 -12 L40 6 Z" fill="#160e0e" stroke="rgba(236,227,211,.22)" stroke-width="1.2"/>
        <path d="M-24 6 L-24 -10 Q0 -34 24 -10 L24 6 Z" fill="url(#${id}-tun)" stroke="rgba(236,227,211,.34)" stroke-width="1"/>
        <circle cx="-18" cy="-12" r="1.6" fill="#ff6a5a"/><circle cx="18" cy="-12" r="1.6" fill="#ff6a5a"/>`;
    case 'bridge': {
      let posts = '';
      for (let y = 4; y > -46; y -= 8) posts += `<line x1="-25" x2="-29" y1="${y}" y2="${y}" stroke="rgba(236,227,211,.4)"/><line x1="25" x2="29" y1="${y}" y2="${y}" stroke="rgba(236,227,211,.4)"/>`;
      let ripples = '';
      for (let k = 0; k < 6; k++) ripples += `<line x1="${-58 + (k % 2) * 6}" x2="${-44 + (k % 2) * 6}" y1="${-4 - k * 7}" y2="${-4 - k * 7}" stroke="rgba(236,227,211,.12)"/><line x1="${40 + (k % 2) * 5}" x2="${54 + (k % 2) * 5}" y1="${-2 - k * 7}" y2="${-2 - k * 7}" stroke="rgba(236,227,211,.12)"/>`;
      return `<rect x="-64" y="-48" width="128" height="54" fill="url(#${id}-water)"/>${ripples}
        <rect x="-24" y="-48" width="48" height="54" fill="#0d0a0a"/>
        <line x1="-25" x2="-25" y1="6" y2="-48" stroke="rgba(236,227,211,.55)" stroke-width="1.6"/><line x1="25" x2="25" y1="6" y2="-48" stroke="rgba(236,227,211,.55)" stroke-width="1.6"/>${posts}
        <line x1="0" x2="0" y1="2" y2="-46" stroke="rgba(236,227,211,.25)" stroke-dasharray="6 6"/>`;
    }
    case 'docks': {
      let planks = '';
      for (let y = 2; y > -46; y -= 4.5) planks += `<line x1="-30" x2="30" y1="${y}" y2="${y}" stroke="rgba(7,6,6,.9)" stroke-width="1.2"/>`;
      return `<rect x="-64" y="-50" width="128" height="56" fill="url(#${id}-water)"/>
        <rect x="-30" y="-48" width="60" height="54" fill="#2a1c14"/>${planks}
        <rect x="-30" y="-48" width="60" height="54" fill="none" stroke="rgba(236,227,211,.22)"/>
        <circle cx="-26" cy="-40" r="2.6" fill="#120c0c" stroke="rgba(236,227,211,.35)"/><circle cx="26" cy="-40" r="2.6" fill="#120c0c" stroke="rgba(236,227,211,.35)"/>
        <path d="M-50 -30 l8 -4 M44 -18 l9 -3" stroke="rgba(236,227,211,.14)"/>`;
    }
    case 'market': {
      let awn = '';
      for (let k = 0; k < 5; k++) {
        const y = 2 - k * 9;
        awn += `<rect x="-42" y="${y - 7}" width="16" height="7" fill="${k % 2 ? '#6e0910' : '#5c5249'}" opacity=".9"/><rect x="26" y="${y - 7}" width="16" height="7" fill="${k % 2 ? '#5c5249' : '#6e0910'}" opacity=".9"/>`;
      }
      return `${awn}<rect x="-42" y="-43" width="16" height="45" fill="none" stroke="rgba(236,227,211,.25)"/><rect x="26" y="-43" width="16" height="45" fill="none" stroke="rgba(236,227,211,.25)"/>
        <rect x="-14" y="-38" width="7" height="6" fill="#3a2a1c" stroke="rgba(7,6,6,.9)"/><rect x="8" y="-30" width="7" height="6" fill="#3a2a1c" stroke="rgba(7,6,6,.9)"/>`;
    }
    case 'overpass':
      return `<rect x="-70" y="-34" width="140" height="22" fill="rgba(0,0,0,.55)"/>
        <rect x="-70" y="-40" width="140" height="20" fill="#1c1414" stroke="rgba(236,227,211,.3)"/>
        <line x1="-70" x2="70" y1="-30" y2="-30" stroke="rgba(236,227,211,.2)" stroke-dasharray="7 5"/>
        <rect x="-36" y="-20" width="5" height="10" fill="#120c0c" stroke="rgba(236,227,211,.25)"/><rect x="31" y="-20" width="5" height="10" fill="#120c0c" stroke="rgba(236,227,211,.25)"/>`;
    default: // alley: the walls close in, one lamp
      return `<path d="M-22 6 L-12 -46 L-60 -46 L-60 6 Z" fill="#170f0f" stroke="rgba(236,227,211,.16)"/><path d="M22 6 L12 -46 L60 -46 L60 6 Z" fill="#170f0f" stroke="rgba(236,227,211,.16)"/>
        <circle cx="10" cy="-24" r="14" fill="url(#${id}-lamp)"/><circle cx="10" cy="-24" r="2" fill="#fff3ee"/>
        <rect x="-20" y="-14" width="6" height="8" fill="#241818" stroke="rgba(7,6,6,.9)"/>`;
  }
}

/** A cruiser across the road with its light bar, and the light sweeping down the street (pointing up, rotated). */
function cruiser(id) {
  return `<g class="jx-beam" aria-hidden="true">
      <rect x="-${RW}" y="-150" width="${RW * 2}" height="120" fill="url(#${id}-beam)"/>
      <rect class="jx-beam__sweep" x="-${RW + 6}" y="-60" width="${RW * 2 + 12}" height="26" fill="url(#${id}-sweep)"/>
    </g>
    <g class="jx-car" transform="translate(0 -42)">
      <ellipse cx="0" cy="3" rx="22" ry="11" fill="rgba(0,0,0,.6)"/>
      <rect x="-19" y="-9" width="38" height="18" rx="5" fill="#ece3d3"/>
      <rect x="-19" y="-9" width="38" height="18" rx="5" fill="none" stroke="#1a1414" stroke-width="1.2"/>
      <rect x="-9" y="-8" width="18" height="16" rx="2" fill="#141010"/>
      <rect x="-15" y="-7" width="5" height="14" rx="1.5" fill="#3a3232"/><rect x="10" y="-7" width="5" height="14" rx="1.5" fill="#3a3232"/>
      <rect class="jx-bar jx-bar--r" x="-8" y="-3" width="7.5" height="6" rx="1.4" fill="#ff3b4a"/>
      <rect class="jx-bar jx-bar--w" x="0.5" y="-3" width="7.5" height="6" rx="1.4" fill="#fff6f2"/>
      <circle class="jx-bar__halo jx-bar__halo--r" cx="-4" cy="0" r="14" fill="url(#${id}-halor)"/>
      <circle class="jx-bar__halo jx-bar__halo--w" cx="4" cy="0" r="14" fill="url(#${id}-halow)"/>
    </g>
    <path class="jx-outline" d="M-${RW} -30 L-${RW} -150 M${RW} -30 L${RW} -150 M-${RW} -30 L${RW} -30" fill="none" stroke="#ff3b4a" stroke-width="2.4" stroke-dasharray="7 5"/>`;
}

/** Your car: a black sedan from above in a siren-red medal, headlights up the road. */
function carMedal(id) {
  return `<g class="jx-you" transform="translate(${CX} ${CAR_Y})">
      <path d="M-11 -14 L-34 -96 L34 -96 L11 -14 Z" fill="url(#${id}-head)"/>
      <circle r="27" fill="url(#${id}-medal)" stroke="#d4142a" stroke-width="2.4" filter="url(#${id}-glow)"/>
      <circle r="22" fill="none" stroke="rgba(255,59,74,.45)" stroke-width="1"/>
      <g class="jx-you__car">
        <rect x="-8.5" y="-17" width="17" height="34" rx="6" fill="#0c0a0a" stroke="rgba(236,227,211,.75)" stroke-width="1.1"/>
        <path d="M-6.5 -9 Q0 -12 6.5 -9 L6 -4 L-6 -4 Z" fill="rgba(236,227,211,.38)"/>
        <rect x="-6" y="-2" width="12" height="9" rx="1.5" fill="#1a1515"/>
        <path d="M-6 9 L6 9 L5.5 12 L-5.5 12 Z" fill="rgba(236,227,211,.22)"/>
        <rect x="-7" y="-17" width="3.5" height="2" rx="1" fill="#fff6f2"/><rect x="3.5" y="-17" width="3.5" height="2" rx="1" fill="#fff6f2"/>
        <rect x="-7" y="15" width="3.5" height="1.6" fill="#ff3b4a"/><rect x="3.5" y="15" width="3.5" height="1.6" fill="#ff3b4a"/>
      </g>
    </g>`;
}

/** The map of one corner: roads, blocks, crossings, puddles, exit art and plates, and a hidden cruiser per exit. */
function cornerMap(corner, id) {
  const rnd = stream(corner.sign);
  const gx0 = CX - RW - 6;
  const gx1 = CX + RW + 6;
  const gy0 = CY - RW - 6;
  const gy1 = CY + RW + 6;
  let out = '';
  // The roads: kerbs and centre dashes.
  out += `<path d="M0 ${CY - RW} H${W} M0 ${CY + RW} H${W} M${CX - RW} 0 V${H} M${CX + RW} 0 V${H}" stroke="rgba(236,227,211,.07)" stroke-width="1"/>`;
  out += `<path d="M0 ${CY} H${CX - RW - 12} M${CX + RW + 12} ${CY} H${W} M${CX} 0 V${CY - RW - 12} M${CX} ${CY + RW + 12} V${CAR_Y - 30}" stroke="rgba(236,227,211,.2)" stroke-width="1.2" stroke-dasharray="8 7"/>`;
  // The blocks.
  out += block(0, -6, gx0, gy0 + 6, rnd, id) + block(gx1, -6, W - gx1, gy0 + 6, rnd, id);
  out += block(0, gy1, gx0, H - gy1 + 6, rnd, id) + block(gx1, gy1, W - gx1, H - gy1 + 6, rnd, id);
  // Zebra crossings at the four mouths.
  let zebra = '';
  for (let k = -3; k <= 3; k++) {
    const o = k * 6;
    zebra += `<rect x="${CX + o - 2}" y="${gy0 - 8}" width="3.4" height="8" /><rect x="${CX + o - 2}" y="${gy1}" width="3.4" height="8" />`;
    zebra += `<rect x="${gx0 - 8}" y="${CY + o - 2}" width="8" height="3.4" /><rect x="${gx1}" y="${CY + o - 2}" width="8" height="3.4" />`;
  }
  out += `<g fill="rgba(236,227,211,.13)">${zebra}</g>`;
  // Puddles catching the city's light (and the cruisers', when they come).
  out += `<g class="jx-puddles"><ellipse cx="${CX - 64}" cy="${CY + 9}" rx="15" ry="3.6" fill="url(#${id}-pud)"/><ellipse cx="${CX + 80}" cy="${CY - 8}" rx="12" ry="3" fill="url(#${id}-pud)"/><ellipse cx="${CX + 9}" cy="${CY - 52}" rx="4" ry="11" fill="url(#${id}-pud)"/><ellipse cx="${CX - 8}" cy="${CY + 58}" rx="4" ry="12" fill="url(#${id}-pud)"/></g>`;
  // Each exit: its end art, its cruiser (hidden until the light), its plate.
  for (const e of corner.exits) {
    const a = ROT[e.d];
    const [ex, ey] = e.d === 'U' ? [CX, CY - END.U] : [CX + (e.d === 'L' ? -END.L : END.R), CY];
    out += `<g transform="translate(${ex} ${ey}) rotate(${a})">${endArt(e.kind, id)}</g>`;
    out += `<g class="jx-cop" data-cop="${e.d}" transform="translate(${CX} ${CY}) rotate(${a})">${cruiser(id)}</g>`;
  }
  for (const e of corner.exits) {
    const name = EXITS[e.kind]?.name || e.kind;
    const [px, py] = e.d === 'U' ? [CX, 13] : [e.d === 'L' ? 36 : W - 36, CY - RW - 12];
    const w = 12 + name.length * 7.4;
    out += `<g class="jx-plate" data-plate="${e.d}" transform="translate(${px} ${py})"><rect x="${(-w / 2).toFixed(1)}" y="-8.5" width="${w.toFixed(1)}" height="17" rx="2.5"/><text text-anchor="middle" y="4">${esc(name)}</text></g>`;
  }
  return out;
}

function stageSvg(id) {
  return `<svg class="jx" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="46%" r="75%"><stop offset="0" stop-color="#1a0b0d"/><stop offset=".55" stop-color="#0d0808"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <pattern id="${id}-grid" width="18" height="18" patternUnits="userSpaceOnUse"><path d="M18 0 H0 V18" fill="none" stroke="rgba(212,20,42,.16)" stroke-width=".8"/></pattern>
      <linearGradient id="${id}-blk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1c1212"/><stop offset="1" stop-color="#0e0909"/></linearGradient>
      <radialGradient id="${id}-pud" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="rgba(236,227,211,.2)"/><stop offset=".6" stop-color="rgba(255,59,74,.08)"/><stop offset="1" stop-color="rgba(236,227,211,0)"/></radialGradient>
      <linearGradient id="${id}-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05070a"/><stop offset="1" stop-color="#0a0c10"/></linearGradient>
      <radialGradient id="${id}-tun" cx="50%" cy="80%" r="70%"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#120b0b"/></radialGradient>
      <radialGradient id="${id}-lamp"><stop offset="0" stop-color="rgba(255,236,214,.55)"/><stop offset="1" stop-color="rgba(255,236,214,0)"/></radialGradient>
      <linearGradient id="${id}-beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="rgba(255,59,74,.55)"/><stop offset=".5" stop-color="rgba(255,59,74,.18)"/><stop offset="1" stop-color="rgba(255,59,74,0)"/></linearGradient>
      <linearGradient id="${id}-sweep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,246,242,0)"/><stop offset=".5" stop-color="rgba(255,246,242,.75)"/><stop offset="1" stop-color="rgba(255,246,242,0)"/></linearGradient>
      <radialGradient id="${id}-halor"><stop offset="0" stop-color="rgba(255,59,74,.9)"/><stop offset="1" stop-color="rgba(255,59,74,0)"/></radialGradient>
      <radialGradient id="${id}-halow"><stop offset="0" stop-color="rgba(255,246,242,.95)"/><stop offset="1" stop-color="rgba(255,246,242,0)"/></radialGradient>
      <linearGradient id="${id}-head" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="rgba(255,246,236,.32)"/><stop offset="1" stop-color="rgba(255,246,236,0)"/></linearGradient>
      <radialGradient id="${id}-medal" cx="45%" cy="38%" r="70%"><stop offset="0" stop-color="#2a0a0e"/><stop offset="1" stop-color="#080505"/></radialGradient>
      <filter id="${id}-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/><feComposite in="SourceGraphic"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-grid)"/>
    <g class="jx-map" data-map></g>
    ${carMedal(id)}
    <g data-fx></g>
    <g class="jx-hud">
      <text class="jx-hud__txt" x="14" y="${H - 12}">${esc(COPY.channel)}</text>
      <circle class="jx-ring__bg" cx="${W - 22}" cy="${H - 22}" r="10"/>
      <circle class="jx-ring" data-ring cx="${W - 22}" cy="${H - 22}" r="10" stroke-dasharray="62.83" stroke-dashoffset="0" transform="rotate(-90 ${W - 22} ${H - 22})"/>
    </g>
    <g class="jx-cue" data-cue hidden><rect x="${CX - 120}" y="${CY - 15}" width="240" height="30" rx="3"/><text x="${CX}" y="${CY + 5}" text-anchor="middle" data-cue-text></text></g>
    <g class="jx-crack" data-crack></g>
  </svg>`;
}

const chevron = (d) => `<svg class="jx-chev jx-chev--${d}" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function cardsHtml(corner) {
  return corner.exits.map((e) => {
    const x = EXITS[e.kind] || { name: e.kind, icon: 'direction-signs' };
    return `<div class="jx-card" data-d="${e.d}">
      <i class="jx-card__light" aria-hidden="true"></i>
      ${chevron(e.d)}
      <span class="jx-card__icon">${icon(x.icon)}</span>
      <b class="jx-card__name">${esc(x.name)}</b>
      <span class="jx-card__street">${esc(e.street)}</span>
      <i class="jx-card__block" aria-hidden="true">${icon('police-car')}<i class="jx-card__bar"><b>${esc(COPY.blocked)}</b></i></i>
    </div>`;
  }).join('');
}

function padHtml(params) {
  const w = params.wheel;
  const face = w
    ? `<span class="jx-radio__face">${portrait({ seed: w.face, gender: w.gender, role: 'driver' }, { size: 56 })}</span><span class="jx-radio__who">${esc(w.name)}</span>`
    : `<span class="jx-radio__face jx-radio__face--set">${icon('walkie-talkie')}</span><span class="jx-radio__who">${esc(COPY.dispatch)}</span>`;
  return `<div class="${cls('jx-pad', w && 'has-wheel')}">
    <div class="jx-radio"><div class="jx-radio__id">${face}</div><p class="jx-radio__bubble"><span data-bubble></span></p></div>
    <div class="jx-cards" data-cards></div>
    ${params.practice
    ? `<span class="jx-keys">${esc(COPY.keys)}</span>
    <span class="jx-practice" data-practice>${icon('direction-signs')}<span>${esc(COPY.practice)}</span></span>`
    : `<span class="jx-keys jx-keys--rule"><span class="jx-keys__touch">${esc(COPY.practice)}</span><span class="jx-keys__desk">${esc(COPY.ruleKeys)}</span></span>`}
  </div>`;
}

// ───────────────────────────── the round ─────────────────────────────

export default function mount(el, params, api) {
  const id = `jx${++uid}`;
  const corners = params.junctions || [];
  const n = corners.length;
  const reduced = !!(api.reduced || params.reduced);
  el.innerHTML = stageSvg(id);
  api.thumb.innerHTML = padHtml(params);
  const svg = el.querySelector('svg');
  const map = svg.querySelector('[data-map]');
  const fx = svg.querySelector('[data-fx]');
  const ring = svg.querySelector('[data-ring]');
  const cue = svg.querySelector('[data-cue]');
  const cueText = svg.querySelector('[data-cue-text]');
  const crack = svg.querySelector('[data-crack]');
  const you = svg.querySelector('.jx-you__car');
  const cards = api.thumb.querySelector('[data-cards]');
  const bubble = api.thumb.querySelector('[data-bubble]');
  const practiceEl = api.thumb.querySelector('[data-practice]');
  const stageEl = el.closest('.stage');
  const kickerEl = stageEl?.querySelector('.stage__kicker');
  const titleEl = stageEl?.querySelector('.stage__title');
  const playEl = el.parentElement;
  svg.classList.toggle('is-reduced', reduced);
  api.thumb.classList.add('jx-thumb');

  const turns = []; // { j, d, at }
  const resolved = new Array(n).fill(false);
  const shown = { corner: -1, hint: -1, light: -1, dark: -1 };
  let over = false;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  let typing = 0;

  // ── words ──
  function say(text, { type = true } = {}) {
    clearInterval(typing);
    if (!bubble) return;
    bubble.parentElement.classList.remove('is-in');
    void bubble.offsetWidth;
    bubble.parentElement.classList.add('is-in');
    if (!type || reduced) { bubble.textContent = text; return; }
    // A fast typewriter: the whole line inside a quarter second.
    let k = 0;
    const step = Math.max(1, Math.ceil(text.length / 14));
    bubble.textContent = '';
    typing = setInterval(() => {
      k = Math.min(text.length, k + step);
      bubble.textContent = text.slice(0, k);
      if (k >= text.length) clearInterval(typing);
    }, 16);
  }
  function setHead(j) {
    if (kickerEl) kickerEl.textContent = fill(COPY.kicker, { n: j + 1, of: n });
    if (titleEl) titleEl.textContent = corners[j].sign;
  }

  // ── a corner ──
  function drawCorner(j, { slideIn = true } = {}) {
    const c = corners[j];
    map.innerHTML = cornerMap(c, id);
    map.style.transition = 'none';
    map.style.opacity = '1';
    map.style.transform = slideIn && !reduced ? 'translate(0px, -70px)' : 'none';
    if (slideIn && !reduced) {
      map.style.opacity = '0';
      void map.getBoundingClientRect();
      map.style.transition = 'transform .36s cubic-bezier(.2,.8,.3,1), opacity .3s ease-out';
      map.style.transform = 'none';
      map.style.opacity = '1';
    }
    cards.innerHTML = cardsHtml(c);
    cards.classList.remove('is-done', 'is-lights');
    you?.removeAttribute('transform');
    setHead(j);
  }
  function enterCorner(j) {
    shown.corner = j;
    if (j > 0) drawCorner(j);
    else setHead(0);
    api.vibrate(15);
    if (!params.wheel) {
      const [a, b] = crossOf(corners[j].sign);
      say(fill(j === 0 ? COPY.radio : COPY.radioNext, { a, b }));
    } else if (j > 0) {
      say('…', { type: false });
    }
    practiceEl?.classList.toggle('is-on', !!params.practice);
  }
  function showHint(j) {
    shown.hint = j;
    const h = corners[j].hint;
    if (!h || resolved[j]) return;
    say(COPY.call[h.d] || '');
  }
  function lightNames(c) {
    return c.blocked.map((d) => (EXITS[c.exits.find((e) => e.d === d)?.kind]?.name || '').toLowerCase());
  }
  function showLight(j) {
    shown.light = j;
    const c = corners[j];
    const names = lightNames(c);
    const text = names.length > 1 ? fill(COPY.lightsTwo, { a: names[0], b: names[1] }) : fill(COPY.lights, { exit: names[0] });
    svg.style.setProperty('--light', `${params.lightMs}ms`);
    cards.style.setProperty('--light', `${params.lightMs}ms`);
    for (const d of c.blocked) {
      map.querySelector(`[data-cop="${d}"]`)?.classList.add('is-on');
      cards.querySelector(`.jx-card[data-d="${d}"]`)?.classList.add('is-lit');
    }
    svg.classList.add('is-lights');
    cards.classList.add('is-lights'); // the open streets' arrows wake up
    if (reduced) {
      cueText.textContent = text;
      cue.removeAttribute('hidden');
    }
    api.say(text);
    if (params.practice && !resolved[j]) practiceEl?.classList.add('is-go');
  }
  function hideLight(j) {
    shown.dark = j;
    for (const cop of map.querySelectorAll('.jx-cop.is-on')) cop.classList.replace('is-on', 'is-gone');
    for (const card of cards.querySelectorAll('.jx-card.is-lit')) card.classList.remove('is-lit');
    svg.classList.remove('is-lights');
    cards.classList.remove('is-lights');
    cue.setAttribute('hidden', '');
  }

  // ── juice ──
  function callout(word, tone) {
    const t = document.createElementNS(SVGNS, 'text');
    t.setAttribute('class', `jx-call is-${tone}`);
    t.setAttribute('x', String(CX));
    t.setAttribute('y', String(CAR_Y - 40));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 900);
  }
  function skid(d) {
    if (reduced) return;
    const g = document.createElementNS(SVGNS, 'g');
    const base = d === 'L' ? 0 : d === 'R' ? 180 : 90;
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = base + (k - 2.5) * 22 + (Math.random() * 10 - 5);
      html += `<g transform="translate(${CX} ${CAR_Y}) rotate(${a.toFixed(1)})"><line class="spark" x1="18" y1="0" x2="${(24 + Math.random() * 5).toFixed(1)}" y2="0" style="--d:${(22 + Math.random() * 20).toFixed(0)}px;animation-delay:${k * 14}ms"/></g>`;
    }
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function slide(d) {
    if (reduced) return;
    const [dx, dy] = SLIDE[d];
    map.style.transition = 'transform .42s cubic-bezier(.55,0,.8,.4), opacity .42s ease-in';
    map.style.transform = `translate(${dx}px, ${dy}px)`;
    map.style.opacity = '0.12';
    you?.setAttribute('transform', `rotate(${d === 'L' ? -32 : d === 'R' ? 32 : 0})`);
    later(() => you?.removeAttribute('transform'), 420);
  }
  function smash() {
    // A windshield crack from a point near the top of the glass: long radial cracks, short branches, a ring.
    const x0 = CX + (Math.random() * 120 - 60);
    const y0 = 70 + Math.random() * 40;
    let d = '';
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + Math.random() * 0.4;
      let x = x0;
      let y = y0;
      d += `M${x.toFixed(1)} ${y.toFixed(1)}`;
      const len = 60 + Math.random() * 120;
      for (let s = 1; s <= 4; s++) {
        x = x0 + Math.cos(a + (Math.random() - 0.5) * 0.3) * (len * s) / 4;
        y = y0 + Math.sin(a + (Math.random() - 0.5) * 0.3) * (len * s) / 4;
        d += ` L${x.toFixed(1)} ${y.toFixed(1)}`;
        if (s === 2 && Math.random() < 0.6) {
          const b = a + (Math.random() < 0.5 ? 0.7 : -0.7);
          d += ` M${x.toFixed(1)} ${y.toFixed(1)} l${(Math.cos(b) * 22).toFixed(1)} ${(Math.sin(b) * 22).toFixed(1)} M${x.toFixed(1)} ${y.toFixed(1)}`;
        }
      }
    }
    crack.innerHTML = `<rect class="jx-crack__flash" width="${W}" height="${H}"/>
      <path class="jx-crack__glow" d="${d}"/><path class="jx-crack__line" d="${d}"/>
      <circle class="jx-crack__line" cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="9"/><circle class="jx-crack__line" cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="17" stroke-dasharray="6 5"/>`;
    crack.classList.remove('is-on');
    void crack.getBoundingClientRect();
    crack.classList.add('is-on');
    later(() => { crack.classList.remove('is-on'); crack.innerHTML = ''; }, 950);
  }

  // ── a turn (or none) ──
  function resolve(j, d, mark) {
    if (resolved[j]) return;
    resolved[j] = true;
    const clean = mark === 'clean';
    api.pip(j, clean ? 'perfect' : 'miss');
    callout(COPY.marks[mark] || mark, clean ? 'clean' : 'crash');
    api.say(COPY.marks[mark] || mark);
    practiceEl?.classList.remove('is-go');
    const card = d ? cards.querySelector(`.jx-card[data-d="${d}"]`) : null;
    card?.classList.add(clean ? 'is-picked' : 'is-crashed');
    cards.classList.add('is-done');
    if (clean) {
      api.sfx('tap');
      skid(d);
      slide(d);
    } else {
      api.sfx('shot');
      api.shake();
      smash();
      api.vibrate(40);
    }
    if (j === n - 1 && !over) {
      over = true;
      later(() => api.done(), BEAT_MS);
    }
  }
  function turn(d, t) {
    if (over || !(t >= 0) || t > params.limitMs) return;
    const j = cornerAt(params, t);
    if (resolved[j] || turns.some((x) => x.j === j)) return;
    const at = Math.max(0, Math.round(t));
    turns.push({ j, d, at });
    api.sfx('press');
    const [, mark] = turnScore(corners[j], { d, at }, params.earlyMs);
    resolve(j, d, mark);
  }

  // ── input: swipes (recognised as soon as the finger has travelled 40 px), taps on the cards, and the arrow keys ──
  let armed = false; // a finger is down and has not swiped yet
  const gest = capture(playEl, {
    press() { armed = true; },
    move(i) {
      if (!armed) return;
      const s = swipeOf(i, { min: SWIPE_MIN_PX });
      if (!s || !SWIPE_DIR[s.dir]) return;
      armed = false;
      turn(SWIPE_DIR[s.dir], i.t);
    },
    release(i) {
      const was = armed;
      armed = false;
      if (!was || i.cancelled) return;
      const s = swipeOf(i, { min: SWIPE_MIN_PX });
      if (s && SWIPE_DIR[s.dir]) { turn(SWIPE_DIR[s.dir], i.t); return; }
      if (s) return;
      // A tap (or a press that stayed put) on an exit card: timed from when the finger came down.
      const box = playEl.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + i.x, box.top + i.y)?.closest?.('.jx-card');
      if (hit && cards.contains(hit)) turn(hit.getAttribute('data-d'), i.t - Math.max(0, i.ms));
    }
  }, { clock: api.now, every: 0, multi: true });
  const onKey = (e) => {
    const d = KEY_DIR[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.repeat) return;
    turn(d, api.now() - eventAge(e));
  };
  document.addEventListener('keydown', onKey, true);

  drawCorner(0, { slideIn: false });
  if (params.wheel) say(COPY.wheelOpen);
  else {
    const [a, b] = crossOf(corners[0]?.sign);
    say(fill(COPY.radio, { a, b }));
  }
  api.sfx('buzz', { gain: 0.6 });

  function frame(t) {
    if (t < 0) return;
    const j = cornerAt(params, t);
    const c = corners[j];
    if (!c) return;
    if (shown.corner < j) enterCorner(j);
    if (c.hint && shown.hint < j && t >= c.hint.at) showHint(j);
    if (shown.light < j && t >= c.reveal) showLight(j);
    if (shown.dark < j && t >= c.reveal + params.lightMs) hideLight(j);
    // No turn by the end of the window: the corner is lost (a crash), and the car drives on.
    if (!resolved[j] && t > c.reveal + c.window) resolve(j, null, 'hesitated');
    // The corner's clock, as a ring in the corner of the map.
    const k = Math.min(1, Math.max(0, (t - c.at) / params.legMs));
    ring?.setAttribute('stroke-dashoffset', (62.83 * k).toFixed(2));
  }

  return {
    slots: n,
    inputs: () => ({ turns: turns.map((x) => ({ ...x })) }),
    frame,
    end() {
      // The round is over: let go of the play area, so the result's buttons (Close after a dead line) take a mouse
      // click (the swipe capture would otherwise grab the pointer and swallow it).
      over = true;
      gest.destroy();
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      clearInterval(typing);
      gest.destroy();
      document.removeEventListener('keydown', onKey, true);
      el.replaceChildren();
      api.thumb.replaceChildren();
      api.thumb.classList.remove('jx-thumb');
    }
  };
}
