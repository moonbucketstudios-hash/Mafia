// The flash scene: Roxie on Pell Avenue throws her trench coat open for three seconds. A full-screen procedural
// illustration in the house style (rain, wet asphalt, a buzzing red hotel sign), played by dialogue.js when the
// event result carries `scene: 'flash'`, then the dialogue shows her closing line.
//
// Layers the owner can work with (README "Owner notes: the flash scene"):
// - <g id="flash-reveal" data-layer="reveal">: the torso under the coat. A plain skin-tone shape with soft shading
//   only; when FLASH.revealImage exists on the server it is drawn here instead, clipped to the same area.
// - <g id="flash-censor">: the red "PAID IN FULL" rubber-stamp bar across the chest, present while FLASH.censor is on.
// When the owner's own video (FLASH.video) is on the server, it plays instead of the drawn scene.
import { FLASH } from './flash-config.js';
import { openModal } from './ui.js';
import { prefersReducedMotion } from './util.js';
import { musicPrefs } from './music.js';

const HOLD_MS = 3000; // the look lasts three seconds once the coat is open
const OPEN_AT_MS = 450; // the coat starts to open
const OPEN_MS = 760; // closed panels fold away, then the open coat swings out
const f = (n) => Math.round(n * 10) / 10;

// ───────────────────────────── geometry helpers ─────────────────────────────
/** Smooth path through points (Catmull-Rom as cubic Béziers). A point [x, y, 1] is a sharp corner. */
function smooth(pts, closed = true, k = 1) {
  const n = pts.length;
  const at = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const c1 = p1[2] ? p1 : [p1[0] + ((p2[0] - p0[0]) / 6) * k, p1[1] + ((p2[1] - p0[1]) / 6) * k];
    const c2 = p2[2] ? p2 : [p2[0] - ((p3[0] - p1[0]) / 6) * k, p2[1] - ((p3[1] - p1[1]) / 6) * k];
    d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? d + 'Z' : d;
}
/** Mirror points around x = 300 (the figure's centre line). */
const mir = (pts) => pts.map(([x, y, c]) => (c ? [600 - x, y, c] : [600 - x, y]));

// ───────────────────────────── palette ─────────────────────────────
const C = {
  skin: '#c08a73', skinLit: '#e0b096', skinMid: '#9a6555', skinShade: '#5a3530', skinDeep: '#2e1a19',
  coat: '#4f3f31', coatLit: '#78624c', coatShade: '#281e17', coatDeep: '#140f0b',
  lining: '#4a0a10', liningLit: '#7a1820', liningShade: '#26050a', liningDeep: '#120204',
  hair: '#0c0909', black: '#0a0808', glove: '#120e0e', gloveLit: '#4a3f3d',
  lip: '#b3141f', lipDark: '#5e0810', neon: '#ff3b4a', neonCore: '#ffd9d2', warm: '#ffb877'
};

// ───────────────────────────── background: Pell Avenue ─────────────────────────────
function backgroundSVG() {
  const bricks = [];
  for (let y = 0; y < 780; y += 22) {
    const off = (y / 22) % 2 ? 24 : 0;
    bricks.push(`M0 ${y}H1600`);
    for (let x = off; x < 1600; x += 48) bricks.push(`M${x} ${y}v22`);
  }
  // rain splashes on the asphalt: little rings that bloom and fade (CSS, see vice.css)
  const splashes = [[420, 905], [660, 948], [930, 890], [1120, 960], [250, 975], [1330, 915], [780, 985], [1010, 935], [560, 878], [1460, 980]]
    .map(([x, y], i) => `<ellipse class="fx-splash" style="animation-delay:${(i * 0.37) % 1.6}s" cx="${x}" cy="${y}" rx="14" ry="3.2"/>`).join('');
  const letters = 'HOTEL'.split('');
  return `<svg class="flash__bgsvg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="fx-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#060506"/><stop offset=".55" stop-color="#110c0c"/><stop offset="1" stop-color="#0b0808"/></linearGradient>
    <radialGradient id="fx-redglow" cx="616" cy="300" r="420" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff2a3a" stop-opacity=".34"/><stop offset=".45" stop-color="#b0101c" stop-opacity=".12"/><stop offset="1" stop-color="#b0101c" stop-opacity="0"/></radialGradient>
    <radialGradient id="fx-lampglow" cx="1012" cy="150" r="360" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffcf94" stop-opacity=".34"/><stop offset=".4" stop-color="#ffb877" stop-opacity=".08"/><stop offset="1" stop-color="#ffb877" stop-opacity="0"/></radialGradient>
    <linearGradient id="fx-door" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2818"/><stop offset=".6" stop-color="#231710"/><stop offset="1" stop-color="#120c09"/></linearGradient>
    <radialGradient id="fx-doorglow" cx="410" cy="600" r="280" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffb877" stop-opacity=".22"/><stop offset="1" stop-color="#ffb877" stop-opacity="0"/></radialGradient>
    <linearGradient id="fx-walk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#151010"/><stop offset=".5" stop-color="#110d0d"/><stop offset="1" stop-color="#080606"/></linearGradient>
    <linearGradient id="fx-street" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0909"/><stop offset="1" stop-color="#050404"/></linearGradient>
    <linearGradient id="fx-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf94" stop-opacity=".16"/><stop offset="1" stop-color="#ffcf94" stop-opacity="0"/></linearGradient>
    <linearGradient id="fx-refl-red" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".55"/><stop offset=".5" stop-color="#d4142a" stop-opacity=".2"/><stop offset="1" stop-color="#d4142a" stop-opacity="0"/></linearGradient>
    <linearGradient id="fx-refl-warm" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb877" stop-opacity=".4"/><stop offset="1" stop-color="#ffb877" stop-opacity="0"/></linearGradient>
    <filter id="fx-glow" x="-60%" y="-30%" width="220%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
    <filter id="fx-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter>
    <filter id="fx-smear" x="-50%" y="-10%" width="200%" height="120%"><feGaussianBlur stdDeviation="7 16"/></filter>
  </defs>
  <rect width="1600" height="1000" fill="#050505"/>
  <rect width="1600" height="785" fill="url(#fx-wall)"/>
  <path d="${bricks.join('')}" stroke="#1d1515" stroke-width="1.4" fill="none" opacity=".55"/>
  <rect width="1600" height="785" fill="url(#fx-redglow)"/>
  <rect width="1600" height="785" fill="url(#fx-lampglow)"/>
  <!-- upstairs windows: one lit behind blinds, one dark -->
  <g>
    <rect x="452" y="70" width="104" height="150" fill="#0a0707" stroke="#241b19" stroke-width="5"/>
    <rect x="1046" y="70" width="104" height="150" fill="#1d130c" stroke="#241b19" stroke-width="5"/>
    <path d="${Array.from({ length: 13 }, (_, i) => `M1049 ${80 + i * 11}h98`).join('')}" stroke="#3a2616" stroke-width="5"/>
    <rect x="1046" y="70" width="104" height="150" fill="url(#fx-doorglow)" opacity=".6"/>
  </g>
  <!-- the Hotel Marlowe entrance to her left: canopy, warm light inside -->
  <g>
    <rect x="300" y="330" width="220" height="470" fill="#0b0808"/>
    <rect x="318" y="352" width="184" height="448" fill="url(#fx-door)"/>
    <path d="M410 352v448M318 540h184" stroke="#0d0907" stroke-width="7"/>
    <rect x="318" y="352" width="184" height="448" fill="url(#fx-doorglow)"/>
    <path d="M272 330h276l-16 -40h-244z" fill="#140d0d"/>
    <path d="M272 330h276" stroke="#ff3b4a" stroke-opacity=".3" stroke-width="2"/>
    <text x="410" y="320" text-anchor="middle" style="font: 600 15px var(--f-ui, sans-serif); letter-spacing: .5em" fill="#6d5a4c">MARLOWE</text>
  </g>
  <!-- streetlamp -->
  <g>
    <path d="M1009 160V812" stroke="#141010" stroke-width="9"/>
    <path d="M1009 160c0-26 10-38 34-40" stroke="#141010" stroke-width="7" fill="none"/>
    <path d="M1027 112h36l-6 16h-24z" fill="#1d1715"/>
    <ellipse cx="1045" cy="131" rx="13" ry="4" fill="#ffe3bd"/>
    <circle cx="1045" cy="134" r="46" fill="#ffcf94" opacity=".25" filter="url(#fx-glow)"/>
    <path d="M1032 134L920 800h252L1058 134z" fill="url(#fx-cone)"/>
  </g>
  <!-- desktop-wide extras: a fire escape on the right, a hydrant by the lamp -->
  <g stroke="#171111" stroke-width="5" fill="none" opacity=".9">
    <path d="M1300 120h230M1300 300h230M1300 480h230M1320 120v360M1510 120v360M1320 160l190 140M1320 340l190 140"/>
    <path d="M1300 140h230M1300 320h230M1300 500h230" stroke-width="2"/>
  </g>
  <path d="M1086 800v-34c0-10 8-16 16-16s16 6 16 16v34zM1080 772h44" fill="#120d0d" stroke="#120d0d" stroke-width="6"/>
  <!-- the HOTEL blade sign: the T buzzes -->
  <g>
    <path d="M646 150h34M646 446h34" stroke="#1a1414" stroke-width="7"/>
    <rect x="580" y="128" width="70" height="340" rx="6" fill="#0d0a0a" stroke="#221a19" stroke-width="4"/>
    <rect x="588" y="136" width="54" height="324" rx="4" fill="none" stroke="${C.neon}" stroke-width="2" opacity=".55"/>
    <g class="fx-neon" font-family="Oswald, 'Arial Narrow', sans-serif" font-weight="600" font-size="50" text-anchor="middle">
      ${letters.map((ch, i) => `<g class="${i === 2 ? 'fx-buzz' : ''}">
        <text x="615" y="${200 + i * 60}" fill="${C.neon}" opacity=".75" filter="url(#fx-glow)">${ch}</text>
        <text x="615" y="${200 + i * 60}" fill="${C.neonCore}" stroke="${C.neon}" stroke-width="2.4" paint-order="stroke">${ch}</text></g>`).join('')}
    </g>
    <ellipse cx="615" cy="300" rx="120" ry="230" fill="#ff2a3a" opacity=".1" filter="url(#fx-glow)"/>
  </g>
  <!-- the wet sidewalk: slab joints, a curb at the very bottom -->
  <rect y="800" width="1600" height="200" fill="url(#fx-walk)"/>
  <path d="M0 800H1600" stroke="#2a2020" stroke-width="2"/>
  <path d="M0 872H1600M0 958H1600" stroke="#050404" stroke-width="2.4" opacity=".8"/>
  <path d="M120 800L60 1000M520 800L500 1000M1080 800L1100 1000M1480 800L1540 1000" stroke="#050404" stroke-width="2" opacity=".7"/>
  <path d="M0 992H1600" stroke="#3a2e2b" stroke-width="5"/>
  <!-- wet reflections -->
  <g filter="url(#fx-smear)">
    <rect class="fx-neonrefl" x="586" y="806" width="58" height="194" fill="url(#fx-refl-red)"/>
    <rect x="1010" y="806" width="70" height="194" fill="url(#fx-refl-warm)" opacity=".7"/>
    <rect x="330" y="806" width="160" height="190" fill="url(#fx-refl-warm)" opacity=".4"/>
  </g>
  <g fill="#ffd9d2" opacity=".06">
    <ellipse cx="460" cy="930" rx="190" ry="16"/><ellipse cx="1180" cy="965" rx="240" ry="15"/><ellipse cx="1000" cy="880" rx="120" ry="8"/>
  </g>
  <g class="fx-splashes" fill="none" stroke="#ffd9d2" stroke-width="1.2">${splashes}</g>
</svg>`;
}

// ───────────────────────────── the figure ─────────────────────────────
// Roxie, front on, in a 600 × 1000 box (centre line x = 300, heels on y ≈ 945). Key light from the street lamp on
// the right, red rim from the hotel sign on the left.
const FACE = [[300, 90], [322, 93], [336, 107], [340, 128], [339, 149], [333, 170], [322, 189], [310, 201], [300, 205], [290, 201], [278, 189], [267, 170], [261, 149], [260, 128], [264, 107], [278, 93]];
// Contrapposto: her weight on the leg on our left (that hip up and out), the other knee bent in, heel lifted.
// Torso from the base of the neck to under the briefs: the reveal area.
const TORSO = [[287, 222], [266, 232], [242, 240], [222, 254], [229, 290], [230, 318], [236, 346], [249, 372], [256, 396], [250, 416], [234, 440], [227, 456, 1], [373, 462, 1], [364, 444], [350, 420], [344, 398], [351, 372], [364, 346], [370, 318], [371, 290], [378, 254], [358, 240], [334, 232], [313, 222]];
const REVEAL_BOX = { x: 220, y: 220, w: 160, h: 234 };
const LEG_L = [[230, 446], [222, 500], [226, 560], [236, 620], [246, 662], [247, 690], [244, 730], [247, 780], [255, 830], [263, 866], [275, 875], [286, 866], [290, 830], [293, 780], [296, 734], [292, 690], [292, 660], [296, 610], [299, 560], [300, 524], [290, 490]];
const LEG_R = [[370, 452], [377, 505], [374, 560], [360, 620], [347, 664], [345, 692], [350, 736], [358, 790], [364, 830], [366, 858], [355, 869], [342, 861], [338, 830], [331, 790], [320, 744], [307, 700], [303, 664], [304, 620], [302, 560], [300, 524], [310, 490]];
const BOOT_L = [[246, 682], [270, 689], [294, 681, 1], [297, 712], [297, 740], [293, 790], [289, 836], [287, 864], [289, 890], [287, 916], [282, 938], [275, 945], [268, 938], [264, 914], [263, 890], [263, 864], [254, 826], [243, 778], [241, 730], [243, 700]];
const BOOT_R = [[348, 682], [324, 690], [305, 683, 1], [309, 704], [319, 740], [330, 786], [338, 828], [341, 858], [347, 884], [354, 908], [360, 928], [367, 939], [374, 935], [375, 914], [371, 888], [366, 858], [364, 826], [362, 780], [354, 734], [349, 704]];
const BRIEFS = [[249, 414], [300, 421], [351, 418, 1], [364, 442], [372, 462, 1], [354, 468], [333, 480], [316, 498], [305, 516], [300, 524], [295, 514], [284, 494], [266, 472], [246, 462], [228, 456, 1], [235, 436]];
// The open coat, our left half (the right half is mirrored): thrown wide like wings, her fists on the corners.
const FLAP_L = [[236, 300, 1], [200, 302], [164, 298], [122, 290, 1], [114, 360], [106, 480], [99, 620], [92, 802, 1], [150, 806], [222, 797, 1], [225, 700], [227, 600], [230, 500], [233, 420], [236, 350]];
const LAPEL_L = [[284, 228, 1], [254, 236], [226, 246], [214, 268], [236, 300, 1], [252, 286], [266, 258], [278, 240]];
const BACK = [[226, 254], [210, 420], [204, 640], [200, 796, 1], [400, 796, 1], [396, 640], [390, 420], [374, 254], [330, 232], [270, 232]];
const SLEEVE_OPEN_L = [[256, 240], [214, 246], [190, 254], [166, 260], [144, 262], [120, 259, 1], [122, 295, 1], [146, 296], [172, 294], [198, 292], [220, 296], [240, 304]];
// Shut: the coat wrapped round her, one hand holding it closed at the waist.
const COAT_SHUT_L = [[286, 226, 1], [262, 240], [230, 252, 1], [224, 330], [220, 420], [214, 520], [206, 640], [200, 796, 1], [308, 798, 1], [307, 520], [306, 330], [302, 262], [296, 236]];
const LAPEL_SHUT_L = [[286, 226, 1], [268, 238], [250, 254, 1], [266, 296], [290, 322, 1], [282, 286], [284, 250]];
const SLEEVE_SHUT_L = [[256, 242], [220, 250], [206, 290], [200, 330], [202, 370], [222, 398], [268, 412, 1], [276, 392, 1], [244, 378], [232, 342], [236, 302], [248, 280]];

function figureSVG({ censor, reveal }) {
  const fig = [];
  const P = (d, fill, extra = '') => fig.push(`<path d="${d}" fill="${fill}"${extra}/>`);
  const S = (d, stroke, w, extra = '') => fig.push(`<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="none" stroke-linecap="round"${extra}/>`);
  // ground shadow
  fig.push(`<ellipse cx="310" cy="944" rx="132" ry="11" fill="#000" opacity=".65" filter="url(#fy-soft)"/>`);
  // coat back panel (lining in shadow) and the collar turned up behind her neck
  P(smooth(BACK, true, 0.8), 'url(#fy-back)');
  P('M262 250C254 226 258 204 272 188L300 198L328 188C342 204 346 226 338 250L316 232H284Z', 'url(#fy-collar)');
  S('M272 190C262 206 260 228 264 248', C.neon, 1.6, ' stroke-opacity=".5"');
  // the bob, back part (behind the neck)
  P(smooth([[240, 150], [360, 150], [370, 198], [352, 214], [300, 222], [248, 214], [230, 198]]), C.hair);
  // legs: skin to the stocking tops, sheer black stockings, knee boots
  for (const [leg, boot, side] of [[LEG_L, BOOT_L, 'l'], [LEG_R, BOOT_R, 'r']]) {
    const d = smooth(leg, true, 0.9);
    P(d, `url(#fy-thigh-${side})`);
    P(d, 'url(#fy-cyl)');
    fig.push(`<path d="${d}" fill="url(#fy-stocking-${side})" clip-path="url(#fy-below-welt-${side})"/>`);
    const bd = smooth(boot, true, 0.9);
    P(bd, 'url(#fy-boot)');
  }
  // knee shading, stocking welts, shin sheen
  S('M258 652C266 660 278 662 286 656', C.warm, 3, ' stroke-opacity=".12" filter="url(#fy-blur1)"');
  S('M310 658C318 666 330 668 340 660', C.warm, 3, ' stroke-opacity=".16" filter="url(#fy-blur1)"');
  S('M229 584C250 593 280 594 298 586', '#060404', 9);
  S('M303 592C322 600 350 600 368 590', '#060404', 9);
  S('M229 580C250 589 280 590 298 582M303 588C322 596 350 596 368 586', '#4a3634', 1.1, ' stroke-dasharray="2 3"');
  S('M281 602C286 625 288 646 284 668', C.warm, 6, ' stroke-opacity=".16" filter="url(#fy-soft)"');
  S('M334 610C340 630 340 650 334 668', C.warm, 6, ' stroke-opacity=".2" filter="url(#fy-soft)"');
  S('M374 506C376 540 372 570 362 612', C.warm, 2.4, ' stroke-opacity=".3" filter="url(#fy-blur1)"');
  S('M230 600C232 630 238 650 246 664', C.neon, 1.6, ' stroke-opacity=".45"');
  // boot shine, rims and stiletto heels
  S('M283 694C289 740 288 800 283 860M339 700C344 740 352 790 360 852', '#9a8f8b', 2, ' stroke-opacity=".45"');
  S('M247 694C244 740 250 800 260 858', C.neon, 1.5, ' stroke-opacity=".55"');
  S('M262 900L259 942M347 886L344 932', '#030202', 3.4);
  S('M265 870C266 880 270 886 276 888M342 862C344 872 350 878 357 880', '#0a0808', 1.2, ' stroke-opacity=".9"');
  // torso (the reveal layer), briefs, garter straps, the censor on top
  fig.push(reveal);
  P(smooth(BRIEFS, true, 0.9), 'url(#fy-satin)');
  S('M251 418C266 423 284 425 300 425C318 425 336 423 349 421', '#2d2424', 1.6);
  S('M330 432C340 444 348 452 356 460', '#6d5e5b', 1.4, ' stroke-opacity=".5"');
  S('M242 464L245 586M282 494L282 590M318 500L318 596M361 468L357 594', '#0b0909', 2.4);
  fig.push('<path d="M242 580h6v9h-6zM279 584h6v9h-6zM315 590h6v9h-6zM354 588h6v9h-6z" fill="#8a7c76"/>');
  if (censor) fig.push(censorBar());
  // the coat, open (lining out, arms wide) and shut (folds away first); each half pivots on its side seam
  const half = (side) => {
    const m = side === 'r' ? mir : (p) => p;
    const flap = smooth(m(FLAP_L), true, 0.85);
    const s = side === 'l' ? 1 : -1;
    const fold = (pts, stroke, w, op) => `<path d="${smooth(m(pts), false)}" stroke="${stroke}" stroke-width="${w}" stroke-opacity="${op}" fill="none" stroke-linecap="round" filter="url(#fy-blur1)"/>`;
    const open = `<g class="fx-open fx-open--${side}">
      <path d="${smooth(m(SLEEVE_OPEN_L), true, 0.85)}" fill="url(#fy-sleeve-${side})"/>
      ${fold([[232, 262], [204, 270], [182, 276]], '#000', 4, 0.35)}
      ${fold([[186, 266], [178, 280], [180, 292]], '#000', 3, 0.4)}
      <path d="${flap}" fill="url(#fy-lining-${side})"/>
      ${fold([[128, 300], [118, 480], [106, 640], [100, 790]], '#000', 8, 0.4)}
      ${fold([[132, 300], [138, 470], [144, 640], [146, 796]], C.liningLit, 3, 0.3)}
      ${fold([[136, 298], [160, 450], [186, 620], [202, 790]], '#000', 7, 0.38)}
      ${fold([[142, 298], [178, 400], [210, 520], [222, 640]], C.liningLit, 2.4, 0.22)}
      ${fold([[152, 300], [196, 360], [228, 430]], '#000', 6, 0.3)}
      <path d="${smooth(m([[236, 300], [200, 302], [164, 298], [122, 290]]), false)}" stroke="url(#fy-edge-${side})" stroke-width="5" fill="none"/>
      <path d="${smooth(m([[122, 290], [114, 360], [106, 480], [99, 620], [92, 802]]), false)}" stroke="url(#fy-edge-${side})" stroke-width="6" fill="none"/>
      <path d="${smooth(m([[92, 802], [150, 806], [222, 797]]), false)}" stroke="#1c120e" stroke-width="4" fill="none"/>
      <path d="${smooth(m(LAPEL_L), true, 0.6)}" fill="url(#fy-coat-${side})"/>
      <path d="${smooth(m([[218, 248], [250, 254]]), false)}" stroke="#3a2c22" stroke-width="8" stroke-linecap="round" fill="none"/>
      <path d="${smooth(m([[124, 261], [126, 294]]), false)}" stroke="#241b14" stroke-width="9" fill="none"/>
      ${glove(side === 'l' ? 114 : 486, 286, s, 1.2)}
    </g>`;
    const shut = `<g class="fx-shut fx-shut--${side}">
      <path d="${smooth(m(COAT_SHUT_L), true, 0.8)}" fill="url(#fy-coat-${side})"/>
      ${fold([[262, 440], [258, 600], [252, 780]], '#000', 6, 0.35)}
      <path d="${smooth(m(LAPEL_SHUT_L), true, 0.6)}" fill="url(#fy-sleeve-${side})"/>
      <path d="M${side === 'l' ? '218 420H306' : '382 420H294'}" stroke="#2d2219" stroke-width="16"/>
      <path d="${smooth(m(SLEEVE_SHUT_L), true, 0.85)}" fill="url(#fy-sleeve-${side})"/>
      ${glove(side === 'l' ? 280 : 320, 404, -s, 1.1)}
    </g>`;
    return open + shut;
  };
  fig.push(half('l'), half('r'));
  fig.push('<g class="fx-shut fx-shut--c"><rect x="290" y="411" width="20" height="18" rx="2" fill="none" stroke="#a08a6f" stroke-width="2.4"/></g>');
  // head on top: neck, face, features, hair (tilted a touch)
  fig.push(head());
  return fig.join('');
}

function glove(x, y, s, k = 1) {
  // a gloved fist gripping the coat edge; s = 1 for the left hand (knuckles out to the left), -1 mirrored
  const t = `translate(${x} ${y}) scale(${s * k} ${k})`;
  return `<g transform="${t}">
    <path d="M-9 -16C-15 -14 -19 -6 -18 3C-17 12 -12 18 -4 19C5 20 12 16 13 8C14 1 12 -8 6 -14C2 -18 -4 -18 -9 -16Z" fill="${C.glove}"/>
    <path d="M-16 -3C-12 -2 -9 -2 -6 -4M-17 4C-13 5 -9 5 -5 3M-14 11C-10 12 -7 12 -4 10" stroke="${C.gloveLit}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
    <path d="M4 -12C10 -8 12 -2 11 5" stroke="${C.gloveLit}" stroke-width="1.6" fill="none" stroke-opacity=".8"/>
  </g>`;
}

function censorBar() {
  // A narrow rubber-stamp bar: opaque oxblood base (always covers), worn crimson ink, a thin border and the words.
  return `<g id="flash-censor" transform="rotate(-7 300 318)">
    <rect x="238" y="300" width="124" height="34" rx="2" fill="#4a070d"/>
    <g mask="url(#fy-worn)">
      <rect x="238" y="300" width="124" height="34" rx="2" fill="#c3121f"/>
      <rect x="242.5" y="304.5" width="115" height="25" rx="1" fill="none" stroke="#f3e6d6" stroke-opacity=".85" stroke-width="1.4"/>
      <text x="300" y="323.5" text-anchor="middle" fill="#f3e6d6" style="font: 700 15.5px Oswald, 'Arial Narrow', sans-serif; letter-spacing: .16em">PAID IN FULL</text>
    </g>
  </g>`;
}

function head() {
  const face = smooth(FACE, true, 1);
  return `<g class="fx-head" transform="rotate(-3 300 232) translate(300 232) scale(.93) translate(-300 -232)">
    <path d="M286 192L284 236C292 242 308 242 316 236L314 192Z" fill="url(#fy-neck)"/>
    <path d="M286 200C292 212 308 212 314 200V214C306 222 294 222 286 214Z" fill="${C.skinDeep}" opacity=".55"/>
    <path d="${face}" fill="url(#fy-face)"/>
    <path d="${face}" fill="url(#fy-facerim)"/>
    <!-- cheek contour, nose, eye sockets -->
    <path d="M266 152C270 168 280 182 292 190C282 178 276 166 274 152Z" fill="${C.skinShade}" opacity=".45"/>
    <path d="M321 158C328 154 333 150 336 145" stroke="${C.skinLit}" stroke-opacity=".55" stroke-width="3" stroke-linecap="round" fill="none"/>
    <path d="M297.5 148C296 156 294.5 162 294 166C296.5 169 300 170 304 169" stroke="${C.skinShade}" stroke-width="2" fill="none" stroke-linecap="round" opacity=".6"/>
    <path d="M293 170C297 173 303 173 307 170" stroke="${C.skinDeep}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".8"/>
    <path d="M306 147C307 155 308 161 306 166" stroke="${C.skinLit}" stroke-opacity=".5" stroke-width="2" fill="none" stroke-linecap="round"/>
    <ellipse cx="283" cy="139.5" rx="14" ry="7.5" fill="#2a1414" opacity=".42"/>
    <ellipse cx="317" cy="139.5" rx="14" ry="7.5" fill="#2a1414" opacity=".32"/>
    <ellipse cx="322" cy="163" rx="10" ry="5" fill="#c0505a" opacity=".16" filter="url(#fy-blur1)"/>
    <ellipse cx="277" cy="163" rx="9" ry="5" fill="#a03a44" opacity=".14" filter="url(#fy-blur1)"/>
    <!-- eyes: half-lidded, winged liner -->
    <path d="M272 142.6C277 139.6 289 139.4 295 142.2C289 145.8 278 146.2 272 142.6Z" fill="#d6c6b4" opacity=".82"/>
    <path d="M305 142.2C311 139.4 323 139.6 328 142.6C322 146.2 311 145.8 305 142.2Z" fill="#d6c6b4" opacity=".82"/>
    <circle cx="285.5" cy="142.6" r="3.7" fill="#24130f"/><circle cx="316.5" cy="142.6" r="3.7" fill="#24130f"/><circle cx="285.5" cy="142.6" r="1.8" fill="#050303"/><circle cx="316.5" cy="142.6" r="1.8" fill="#050303"/>
    <circle cx="286.2" cy="141.4" r=".9" fill="#fff" opacity=".85"/><circle cx="317.2" cy="141.4" r=".9" fill="#fff" opacity=".85"/>
    <path d="M267 138.6C275 135.4 288 135.6 296.5 142C288 139.4 278.5 139.2 271.5 142.8Z" fill="#050303"/>
    <path d="M333 138.6C325 135.4 312 135.6 303.5 142C312 139.4 321.5 139.2 328.5 142.8Z" fill="#050303"/>
    <path d="M272 138C278 134.4 289 134.6 295 138.6M305 138.6C311 134.6 322 134.4 328 138" stroke="#3a1a1c" stroke-width="2.4" stroke-opacity=".55" fill="none" filter="url(#fy-blur1)"/>
    <path d="M272 141.6L265 137.6L271 140.2Z" fill="#050303"/><path d="M328 141.6L335 137.6L329 140.2Z" fill="#050303"/>
    <path d="M274 144.5C280 146.6 289 146.4 294 144" stroke="#3a2220" stroke-width=".9" fill="none"/>
    <path d="M306 144C311 146.4 320 146.6 326 144.5" stroke="#3a2220" stroke-width=".9" fill="none"/>
    <!-- brows: the right one up, she has heard that line before -->
    <path d="M294.5 133C288 129.2 279 128.6 270.5 131.4C278.5 130.4 287 131 294.5 134.8Z" fill="#0d0807"/>
    <path d="M305.5 132.6C312 127.6 321.5 126.6 330 130.4C322 129.6 313.5 130.6 305.5 134.4Z" fill="#0d0807"/>
    <!-- red lips, a smirk pulling up on her left -->
    <path d="M287 183.5C291 180 296 179 300 180.6C304 178.8 310 178.4 315 180.2C311 183.4 305 184.4 300 184.2C295 184.6 291 184.4 287 183.5Z" fill="${C.lipDark}"/>
    <path d="M287 183.5C292 184.4 296 184.6 300 184.2C305 184.4 311 183.4 315 180.2C312 186.6 306 190.4 300 190.4C293.6 190.4 289.6 187.6 287 183.5Z" fill="${C.lip}"/>
    <path d="M295 187.4C298 188.4 303 188.2 306 186.8" stroke="#ff8f86" stroke-opacity=".5" stroke-width="1.4" fill="none" stroke-linecap="round"/>
    <path d="M315.6 179.4C317.4 178.6 318.6 177.4 319 176" stroke="${C.skinShade}" stroke-width="1.2" fill="none" stroke-linecap="round" opacity=".8"/>
    <!-- the bob: glossy, a blunt fringe, the ends curling under at the jaw -->
    <path d="${smooth([[300, 70], [336, 73], [360, 89], [374, 114], [374, 146], [373, 176], [369, 197], [361, 209, 1], [351, 207], [342, 200], [337, 180], [335, 152], [336, 130], [339, 121, 1], [326, 119.4], [313, 118.4], [300, 118], [287, 118.4], [274, 119.4], [261, 121, 1], [264, 130], [265, 152], [263, 180], [258, 200], [249, 207], [239, 209, 1], [231, 197], [227, 176], [226, 146], [228, 114], [240, 89], [264, 73]], true, 0.95)}" fill="url(#fy-hair)"/>
    <path d="M240 108C254 86 278 77 304 77C330 77 352 89 362 108C348 97 328 90 304 90C280 90 256 97 240 108Z" fill="url(#fy-sheen)" opacity=".7" filter="url(#fy-blur1)"/>
    <path d="M232 140C231 118 238 98 252 86M246 128C250 108 262 94 280 86M324 86C342 94 356 110 360 130M368 150C370 172 367 190 360 202M232 170C233 186 238 198 246 204M350 116C356 140 358 170 352 196" stroke="#3a3030" stroke-width="1.1" fill="none" stroke-linecap="round" opacity=".55"/>
    <path d="M228 136C226 166 230 190 242 206" stroke="${C.neon}" stroke-width="2.4" fill="none" stroke-linecap="round" opacity=".85"/>
    <path d="M372 122C375 150 373 180 364 202" stroke="${C.warm}" stroke-width="1.6" fill="none" stroke-linecap="round" opacity=".5"/>
    <!-- hoops peeking under the bob -->
    <path d="M249 206C247 216 252 223 259 221M351 206C353 216 348 223 341 221" stroke="#d9b56a" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  </g>`;
}

function figureDefs() {
  const lin = (id, x1, y1, x2, y2, stops) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}"${a < 1 ? ` stop-opacity="${a}"` : ''}/>`).join('')}</linearGradient>`;
  const sides = ['l', 'r'].map((s) => {
    const L = s === 'l';
    // lit from the right: the right half of everything is warmer; the left half catches the red sign at its edge
    return [
      // satin lining mostly in shadow; it only catches light toward the edge she holds out
      lin(`fy-lining-${s}`, L ? 1 : 0, 0, L ? 0 : 1, 0.25, L ? [[0, C.liningDeep], [0.45, C.liningShade], [0.82, C.lining], [1, '#7e1720']] : [[0, C.liningDeep], [0.45, C.liningShade], [0.8, C.lining], [1, C.liningLit]]),
      lin(`fy-edge-${s}`, 0, 0, 1, 0, L ? [[0, '#5a1d1d'], [1, C.coatShade]] : [[0, C.coat], [1, C.coatLit]]),
      lin(`fy-coat-${s}`, 0, 0, 1, 0, L ? [[0, C.coatDeep], [0.6, C.coatShade], [1, C.coat]] : [[0, C.coat], [0.5, C.coatLit], [1, C.coatShade]]),
      lin(`fy-sleeve-${s}`, 0, 0, 1, 0.3, L ? [[0, C.coatDeep], [0.25, '#5a1d1d'], [0.4, C.coatShade], [1, C.coat]] : [[0, C.coatShade], [0.55, C.coatLit], [0.85, C.coat], [1, C.coatShade]]),
      lin(`fy-thigh-${s}`, 0, 0, 1, 0, L ? [[0, C.skinDeep], [0.35, C.skinShade], [1, C.skinMid]] : [[0, C.skinMid], [0.6, C.skin], [1, C.skinShade]]),
      lin(`fy-stocking-${s}`, 0, 0, 1, 0, L ? [[0, '#050304', 0.98], [0.55, '#120a0b', 0.9], [0.8, '#2a1c1c', 0.82], [1, '#0b0707', 0.95]] : [[0, '#0b0707', 0.95], [0.3, '#2a1c1c', 0.82], [0.55, '#3b2826', 0.78], [1, '#050304', 0.98]])
    ].join('');
  }).join('');
  return `<defs>
    ${sides}
    ${lin('fy-back', 0, 0, 0, 1, [[0, '#2a0609'], [0.5, '#1c0407'], [1, '#100204']])}
    ${lin('fy-collar', 0, 0, 1, 0, [[0, C.coatDeep], [0.5, C.coatShade], [1, C.coat]])}
    ${lin('fy-boot', 0, 0, 1, 0, [[0, '#050404'], [0.55, '#141010'], [0.8, '#2a2322'], [1, '#080606']])}
    ${lin('fy-satin', 0, 0, 1, 0.4, [[0, '#050404'], [0.55, '#151010'], [0.75, '#3a2e2d'], [1, '#0a0808']])}
    ${lin('fy-neck', 0, 0, 1, 0, [[0, C.skinDeep], [0.45, C.skinShade], [1, C.skinMid]])}
    ${lin('fy-face', 0, 0, 1, 0, [[0, C.skinShade], [0.35, C.skinMid], [0.7, C.skin], [1, C.skinLit]])}
    ${lin('fy-facerim', 0, 0, 1, 0, [[0, C.neon, 0.55], [0.08, C.neon, 0], [1, C.neon, 0]])}
    ${lin('fy-torso', 0, 0, 1, 0.15, [[0, C.skinDeep], [0.12, '#7a3a34'], [0.3, C.skinShade], [0.6, C.skinMid], [0.85, C.skin], [1, C.skinMid]])}
    ${lin('fy-torso-v', 0, 0, 0, 1, [[0, '#000', 0.3], [0.12, '#000', 0], [0.9, '#000', 0], [1, '#000', 0.35]])}
    ${lin('fy-cyl', 0, 0, 1, 0, [[0, '#000', 0.5], [0.22, '#000', 0.08], [0.62, '#fff', 0.07], [0.8, '#000', 0], [1, '#000', 0.4]])}
    ${lin('fy-hair', 0, 0, 1, 0, [[0, '#1a0c0d'], [0.3, C.hair], [0.75, '#110d0c'], [1, '#2a211d']])}
    ${lin('fy-sheen', 0, 0, 1, 0, [[0, C.neon, 0.85], [0.3, C.neon, 0.25], [0.55, '#ffd9d2', 0.12], [0.8, C.warm, 0.55], [1, C.warm, 0.3]])}
    <clipPath id="fy-below-welt-l"><rect x="0" y="584" width="300" height="420"/></clipPath>
    <clipPath id="fy-below-welt-r"><rect x="300" y="591" width="300" height="420"/></clipPath>
    <clipPath id="fy-reveal-clip"><path d="${smooth(TORSO, true, 0.9)}"/></clipPath>
    <filter id="fy-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>
    <filter id="fy-blur1" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="2.2"/></filter>
    <filter id="fy-noise" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -1.7 1.78"/></filter>
    <mask id="fy-worn" maskUnits="userSpaceOnUse" x="230" y="290" width="140" height="56"><rect x="230" y="290" width="140" height="56" fill="#fff" filter="url(#fy-noise)"/></mask>
  </defs>`;
}

const revealImageTag = (href) => `<image href="${href}" x="${REVEAL_BOX.x}" y="${REVEAL_BOX.y}" width="${REVEAL_BOX.w}" height="${REVEAL_BOX.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#fy-reveal-clip)"/>`;
/** The reveal layer: plain skin with soft shading, or the owner's image clipped to the same area. */
function revealLayer(href) {
  const d = smooth(TORSO, true, 0.9);
  const body = href
    ? revealImageTag(href)
    : `<path d="${d}" fill="url(#fy-torso)"/><path d="${d}" fill="url(#fy-torso-v)"/>
       <path d="${d}" fill="url(#fy-cyl)"/>
       <path d="M234 268C232 300 236 336 248 370" stroke="${C.neon}" stroke-opacity=".45" stroke-width="2.4" fill="none" filter="url(#fy-blur1)"/>
       <path d="M366 262C368 300 362 340 352 372C348 392 352 410 362 432" stroke="${C.warm}" stroke-opacity=".22" stroke-width="3" fill="none" filter="url(#fy-blur1)"/>
       <path d="M262 236C248 262 240 290 238 300M338 236C352 262 360 290 362 300" stroke="#000" stroke-opacity=".35" stroke-width="7" fill="none" filter="url(#fy-soft)"/>`;
  return `<g id="flash-reveal" data-layer="reveal">${body}</g>`;
}

/**
 * The scene markup: background, rain and the figure.
 * @param {{ censor?: boolean, revealHref?: string|null, state?: 'open'|'shut' }} [opts]
 */
export function flashSceneHTML({ censor = FLASH.censor, revealHref = null, state = 'shut' } = {}) {
  const label = `Night on Pell Avenue under a buzzing red hotel sign. Roxie throws her trench coat wide${censor ? '; a red PAID IN FULL stamp covers her chest' : ''}.`;
  return `<div class="flash is-${state}">
    <div class="flash__bg">${backgroundSVG()}</div>
    <div class="flash__rain flash__rain--far" aria-hidden="true"><div class="rain rain--far"></div></div>
    <div class="flash__fig">
      <svg class="flash__figsvg" viewBox="0 0 600 1000" preserveAspectRatio="xMidYMax meet" role="img" aria-label="${label}" focusable="false">
        ${figureDefs()}
        <g class="fx-figure">${figureSVG({ censor, reveal: revealLayer(revealHref) })}</g>
      </svg>
    </div>
    <div class="flash__rain flash__rain--near" aria-hidden="true"><div class="rain rain--near"></div></div>
    <div class="flash__vignette" aria-hidden="true"></div>
    <div class="flash__hud" aria-hidden="true"><span class="flash__timer"><i></i></span><span class="flash__hint">Tap or press any key to look away</span></div>
  </div>`;
}

// ───────────────────────────── the owner's reveal image ─────────────────────────────
let probe = null;
/** Finds the owner's reveal image once per visit (null when there is none). Never logs: the server answers 204. */
export function findRevealImage(path = FLASH.revealImage) {
  if (!path) return Promise.resolve(null);
  if (probe) return probe;
  const base = path.replace(/\.(webp|png|jpe?g)$/i, '');
  const first = path.slice(base.length) || '.webp';
  const exts = [...new Set([first, '.webp', '.png', '.jpg'])];
  probe = (async () => {
    for (const ext of exts) {
      try {
        const r = await fetch(base + ext, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
        if (r.status === 200 && /^image\//.test(r.headers.get('content-type') || '')) return base + ext;
      } catch { /* offline: no image */ }
    }
    return null;
  })();
  return probe;
}

/** Loads an image before it is swapped in, so a broken file never shows. */
function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(src);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// ───────────────────────────── the owner's video ─────────────────────────────
const videoProbes = new Map();
const wideScreen = () => typeof matchMedia === 'function' && matchMedia('(min-aspect-ratio: 1/1)').matches;

/**
 * The owner's video for this screen (FLASH.videoWide on a landscape screen when there is one, else FLASH.video), or
 * null. Each path is asked about once per visit; a missing file answers 204, so nothing is logged.
 */
export function findFlashVideo() {
  const path = (wideScreen() && FLASH.videoWide) || FLASH.video;
  if (!path) return Promise.resolve(null);
  if (!videoProbes.has(path)) {
    videoProbes.set(path, fetch(path, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' })
      .then((r) => (r.status === 200 && /^video\//.test(r.headers.get('content-type') || '') ? path : null))
      .catch(() => null));
  }
  return videoProbes.get(path);
}

/**
 * Plays the owner's video full-screen, start to finish, then closes. Its sound follows the game's music switch (on:
 * at the music volume; off, or a browser that refuses sound: muted). A tap, a key or Escape ends it early. A file
 * that fails before it starts (broken, a format the browser cannot play, or still not playing after 8 s) closes the
 * video instead of trapping the player, and resolves with `failed` so the drawn scene plays in its place.
 * @returns {Promise<{ v: unknown, failed: boolean }>}
 */
function playVideo(src) {
  const wide = src === FLASH.videoWide;
  const poster = !wide && FLASH.poster ? ` poster="${FLASH.poster}"` : '';
  const m = openModal({
    kind: 'flash',
    extra: 'modal--flash',
    label: 'Roxie opens her coat on Pell Avenue',
    html: `<div class="flash flash--video${wide ? ' is-wide' : ''}">
      <video class="flash__video" playsinline preload="auto" disablepictureinpicture disableremoteplayback${poster} src="${src}" aria-hidden="true"></video>
      <div class="flash__hud" aria-hidden="true"><span class="flash__timer"><i></i></span><span class="flash__hint">Tap or press any key to look away</span></div>
    </div>`
  });
  const scene = m.panel.querySelector('.flash');
  const video = scene.querySelector('video');
  const end = () => { if (m.open) m.close('done'); };
  let started = false;
  let failed = false;
  const fail = () => { if (!started) failed = true; end(); };
  const prefs = musicPrefs();
  video.muted = !prefs.on;
  if (prefs.on) video.volume = Math.min(1, Math.max(0, Number(prefs.vol) || 0.6));
  video.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(video.duration)) scene.style.setProperty('--hold', `${Math.round(video.duration * 1000)}ms`);
    if (video.videoWidth && video.videoHeight) video.style.setProperty('--video-ar', `${video.videoWidth} / ${video.videoHeight}`);
  }, { once: true });
  video.addEventListener('playing', () => { started = true; scene.classList.add('is-held'); }, { once: true });
  video.addEventListener('ended', end);
  video.addEventListener('error', fail);
  video.play()
    .catch(() => {
      if (video.muted) throw new Error('blocked');
      video.muted = true; // sound refused (autoplay rules): play it silently
      return video.play();
    })
    .catch(fail);
  const watchdog = setTimeout(() => { if (video.paused || video.readyState < 2) fail(); }, 8000);
  const onKey = (e) => {
    if (!m.open || ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(e.key)) return; // Escape: ui.js closes it
    e.preventDefault();
    e.stopPropagation();
    end();
  };
  document.addEventListener('keydown', onKey, true);
  m.panel.addEventListener('click', end);
  return m.closed.then((v) => {
    const result = { v, failed };
    clearTimeout(watchdog);
    document.removeEventListener('keydown', onKey, true);
    video.removeEventListener('error', fail);
    video.pause();
    video.removeAttribute('src');
    video.load(); // let the browser drop the decoder and the buffered file
    return result;
  });
}

// ───────────────────────────── playing it ─────────────────────────────
/**
 * Plays the flash: the owner's video when there is one (opts.video = false skips it), otherwise the drawn scene. The
 * drawn scene also plays when the video fails before it starts. Resolves when it has closed.
 * @param {{ censor?: boolean, revealImage?: string, hold?: number, video?: boolean }} [opts]
 */
export async function playFlash({ video = true, ...opts } = {}) {
  const src = video ? await findFlashVideo() : null;
  if (src) {
    const { v, failed } = await playVideo(src);
    if (!failed) return v;
  }
  return playDrawn(opts);
}

/**
 * The drawn scene, full-screen: the coat opens, holds for three seconds, then the scene fades. A tap, a key or
 * Escape ends it early. Resolves when it has closed.
 * @param {{ censor?: boolean, revealImage?: string, hold?: number }} [opts]
 */
function playDrawn({ censor = FLASH.censor, revealImage: imagePath = FLASH.revealImage, hold = HOLD_MS } = {}) {
  const still = prefersReducedMotion();
  const m = openModal({
    kind: 'flash',
    extra: 'modal--flash',
    label: 'Roxie opens her coat for three seconds',
    html: flashSceneHTML({ censor, state: still ? 'open' : 'shut' })
  });
  const scene = m.panel.querySelector('.flash');
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const end = () => { if (m.open) m.close('done'); };
  // the owner's image, if there is one, replaces the plain reveal shape as soon as it is known
  findRevealImage(imagePath).then((src) => (src ? loadImage(src) : null)).then((src) => {
    const layer = m.panel.querySelector('#flash-reveal');
    if (!src || !layer || !m.open) return;
    layer.innerHTML = revealImageTag(src);
  });
  const startHold = () => {
    scene.classList.add('is-held');
    scene.style.setProperty('--hold', `${hold}ms`);
    later(() => {
      if (still) { end(); return; }
      scene.classList.add('is-leaving');
      later(end, 420);
    }, hold);
  };
  if (still) startHold();
  else {
    later(() => { scene.classList.remove('is-shut'); scene.classList.add('is-opening'); }, OPEN_AT_MS);
    later(() => { scene.classList.remove('is-opening'); scene.classList.add('is-open'); startHold(); }, OPEN_AT_MS + OPEN_MS);
  }
  const onKey = (e) => {
    if (!m.open || ['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'Escape'].includes(e.key)) return; // Escape: ui.js closes it
    e.preventDefault();
    e.stopPropagation();
    end();
  };
  document.addEventListener('keydown', onKey, true);
  m.panel.addEventListener('click', end);
  return m.closed.then((v) => {
    for (const t of timers) clearTimeout(t);
    document.removeEventListener('keydown', onKey, true);
    return v;
  });
}
