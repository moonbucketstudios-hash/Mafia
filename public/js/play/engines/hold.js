// HOLD on the client (docs/plays/squeeze.md): the art of a squeeze, and the stage renderer the dev drill and the
// sandbox play it with. The Squeeze itself does not use the stage: it lives in the operation report
// (play/kinds/squeeze.js), and draws with the pieces exported here, so both look the same.
//
// - holdRing(id): the round hold button's face, a blood ring that fills over the full squeeze (stroke-dashoffset on a
//   pathLength 100 circle), 40 ticks on the bezel, and a crack that shows when he walks;
// - tellsSvg(id): the counterpart's tells, drawn as shapes over his portrait (never colour alone): a bead of sweat that
//   slides down as the hold goes on, ink slashes that burst out when he flares, the photo cracking when he walks;
// - bubbleSvg(): a speech bubble with its tail towards him, and the jagged burst it turns into at a flare;
// - beatGap(t): the heartbeat, a fixed curve from one beat a second to one every 0.35 s (never tied to the snap).
//
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), press(t), release(t), destroy() } is the stage's
// renderer: press anywhere (or Space), watch the take climb, let go. A drill has no snap: it grades how far you held.
import { shareAt, HOLD } from '/shared/play/hold.js';
import { portrait } from '../../ui.js';

/** The heartbeat: one beat a second at the press, quickening to one every 0.35 s by 2.6 s into the hold. */
export const BEAT = Object.freeze({ fromMs: 1000, toMs: 350, overMs: 2600 });
export const beatGap = (t) => BEAT.fromMs - (BEAT.fromMs - BEAT.toMs) * Math.min(1, Math.max(0, t) / BEAT.overMs);

let uid = 0;
/** A fresh id prefix for an SVG's gradients (many reports, and the stage, can be on one page). */
export const holdUid = () => `hold${++uid}`;

/** The hold button's face: bezel ticks, the track, the blood fill and the crack (CSS shows it). viewBox 0 0 120 120. */
export function holdRing(id) {
  let ticks = '';
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    const major = k % 10 === 0;
    const r0 = major ? 51 : 53;
    ticks += `<line x1="${(60 + r0 * Math.sin(a)).toFixed(2)}" y1="${(60 - r0 * Math.cos(a)).toFixed(2)}" x2="${(60 + 56 * Math.sin(a)).toFixed(2)}" y2="${(60 - 56 * Math.cos(a)).toFixed(2)}" stroke-opacity="${major ? 0.7 : 0.28}" stroke-width="${major ? 1.4 : 0.8}"/>`;
  }
  return `<svg class="hring" viewBox="0 0 120 120" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-face" cx="42%" cy="34%" r="78%"><stop offset="0" stop-color="#3a0d12"/><stop offset=".55" stop-color="#1a0709"/><stop offset="1" stop-color="#070404"/></radialGradient>
      <linearGradient id="${id}-blood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6b75"/><stop offset=".45" stop-color="#d4142a"/><stop offset="1" stop-color="#6e0910"/></linearGradient>
      <filter id="${id}-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.6"/></filter>
    </defs>
    <circle cx="60" cy="60" r="59" fill="#080505" stroke="#d4142a" stroke-opacity=".42" stroke-width="1"/>
    <g class="hring__ticks" stroke="#ece3d3">${ticks}</g>
    <circle class="hring__track" cx="60" cy="60" r="45" fill="none" stroke="#2a080c" stroke-width="9"/>
    <circle class="hring__glow" cx="60" cy="60" r="45" fill="none" stroke="#ff3b4a" stroke-width="9" pathLength="100" filter="url(#${id}-glow)" transform="rotate(-90 60 60)"/>
    <circle class="hring__fill" cx="60" cy="60" r="45" fill="none" stroke="url(#${id}-blood)" stroke-width="9" stroke-linecap="round" pathLength="100" transform="rotate(-90 60 60)"/>
    <circle cx="60" cy="60" r="39" fill="url(#${id}-face)" stroke="#000" stroke-opacity=".6"/>
    <path d="M33 44 A31 31 0 0 1 78 31" fill="none" stroke="#ffd9d2" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/>
    <g class="hring__crack" fill="none" stroke-linejoin="bevel">
      <path d="M57 1 L61 13 L54 22 L62 31 L57 40 M61 13 L70 17 M54 22 L46 21 M98 92 L88 84 L91 74 L80 70 L84 61 M88 84 L86 95 M91 74 L102 72 M14 70 L25 66 L30 76 L40 72" stroke="#050303" stroke-width="3.4"/>
      <path d="M57 1 L61 13 L54 22 L62 31 L57 40 M61 13 L70 17 M54 22 L46 21 M98 92 L88 84 L91 74 L80 70 L84 61 M88 84 L86 95 M91 74 L102 72 M14 70 L25 66 L30 76 L40 72" stroke="#ff8c8c" stroke-opacity=".55" stroke-width=".9"/>
    </g>
  </svg>`;
}

/**
 * The counterpart's tells over his portrait (viewBox 0 0 100 100, cropped like the portrait in a tall frame, so the marks
 * sit inside x 22..78): sweat, the flare's ink slashes, the crack.
 */
export function tellsSvg(id) {
  const slash = (x, y, a, len) => `<path transform="translate(${x} ${y}) rotate(${a})" d="M0 -1.6 L${len} -0.4 L${len + 3} 0 L${len} 0.4 L0 1.6 Z"/>`;
  return `<svg class="tells" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="${id}-drop" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#ece3d3"/><stop offset="1" stop-color="#8b7f76"/></linearGradient></defs>
    <g class="tells__sweat"><path class="tells__trail" d="M0.3 -5 C-0.4 -10 0.6 -15 -0.2 -21" fill="none" stroke="#ece3d3" stroke-width="1.1" stroke-linecap="round"/><path d="M0 -6 C2.6 -1.6 4 1.2 4 3.2 A4 4 0 0 1 -4 3.2 C-4 1.2 -2.6 -1.6 0 -6Z" fill="url(#${id}-drop)" stroke="#070606" stroke-width=".8"/><ellipse cx="-1.3" cy="2.4" rx=".9" ry="1.4" fill="#fff" opacity=".85"/></g>
    <g class="tells__burst">
      <g fill="#070606" stroke="#070606" stroke-width="2.4" stroke-linejoin="round">${slash(70, 15, -40, 9)}${slash(75, 27, -12, 8)}${slash(62, 8, -72, 7)}${slash(30, 15, -140, 9)}${slash(25, 28, -168, 7)}</g>
      <g fill="#ff3b4a">${slash(70, 15, -40, 9)}${slash(75, 27, -12, 8)}${slash(62, 8, -72, 7)}${slash(30, 15, -140, 9)}${slash(25, 28, -168, 7)}</g>
    </g>
    <g class="tells__crack" fill="none" stroke-linejoin="bevel">
      <path d="M64 0 L58 14 L66 24 L55 38 L61 47 L52 60 L58 73 L49 87 L54 100 M58 14 L48 17 M66 24 L74 28 M55 38 L40 36 M61 47 L72 52 M58 73 L68 78" stroke="#050303" stroke-width="2.6"/>
      <path d="M64 0 L58 14 L66 24 L55 38 L61 47 L52 60 L58 73 L49 87 L54 100 M58 14 L48 17 M66 24 L74 28 M55 38 L40 36 M61 47 L72 52 M58 73 L68 78" stroke="#ece3d3" stroke-opacity=".7" stroke-width=".7"/>
    </g>
  </svg>`;
}

/** A speech bubble (tail to the left, towards him) and the jagged burst it becomes at a flare. viewBox 0 0 200 60. */
export function bubbleSvg() {
  return `<svg class="hbubble" viewBox="0 0 200 60" preserveAspectRatio="none" aria-hidden="true">
    <path class="hbubble__calm" d="M16 2 H192 Q198 2 198 8 V52 Q198 58 192 58 H16 Q10 58 10 52 V34 L1 27 L10 22 V8 Q10 2 16 2 Z"/>
    <path class="hbubble__burst" d="M12 4 L30 8 L44 1 L60 7 L78 2 L96 8 L114 1 L132 7 L150 2 L166 8 L184 3 L192 12 L199 20 L193 30 L199 41 L191 50 L196 59 L176 54 L160 59 L142 53 L124 59 L106 53 L88 59 L70 53 L52 59 L34 53 L16 58 L12 46 L1 28 L10 20 Z"/>
  </svg>`;
}

/** A counterpart's portrait in the three moods a squeeze shows: calm, hot (he flares) and cold (he walked). */
export function moodFaces(who, size) {
  const face = who?.npc ? { npc: who.npc } : { seed: Number(who?.seed) || 0, gender: 'm', role: who?.look || undefined };
  return ['calm', 'hot', 'cold'].map((m) => `<span class="moodface moodface--${m}">${portrait(face, { size, mood: m === 'calm' ? undefined : m, slot: 'hold' })}</span>`).join('');
}

// ───────────────────────────── the stage (drill and sandbox) ─────────────────────────────

export default function mount(el, params, api) {
  const id = holdUid();
  const full = params.full || HOLD.fullMs;
  const flares = Array.isArray(params.flares) ? params.flares : [];
  el.innerHTML = `<div class="holdstage">
      <div class="holdstage__face">${moodFaces({ npc: 'fence' }, 150)}${tellsSvg(id)}</div>
      <div class="holdstage__meter">${holdRing(id)}<b class="holdstage__pct" data-pct>+0%</b></div>
    </div>`;
  api.thumb.innerHTML = `<div class="pour-pad">
      <span class="stage__hint">Hold. Let go before he snaps</span>
      <span class="pour-pad__btn"><span class="pour-pad__cap"><b>Hold</b><em>to squeeze</em></span></span>
      <span class="pour-pad__keys">Hold anywhere on the stage · Space</span>
    </div>`;
  const root = el.querySelector('.holdstage');
  const fill = el.querySelector('.hring__fill');
  const glow = el.querySelector('.hring__glow');
  const pct = el.querySelector('[data-pct]');
  let down = null;
  let up = null;
  let nextBeat = 0;
  let flare = 0;

  function draw(h) {
    const off = (100 - Math.min(1, h / full) * 100).toFixed(2);
    fill.style.strokeDashoffset = off;
    glow.style.strokeDashoffset = off;
    pct.textContent = `+${Math.round(shareAt(params, h) * 20)}%`;
    root.style.setProperty('--tension', Math.min(1, h / full).toFixed(3));
  }
  draw(0);

  function frame(t) {
    if (down == null || up != null || t < down) return;
    const h = t - down;
    draw(h);
    while (h >= nextBeat && nextBeat < full) {
      api.sfx('knock', { gain: 0.3, cut: 0.28, free: true });
      nextBeat += beatGap(nextBeat);
    }
    while (flare < flares.length && h >= flares[flare]) {
      flare += 1;
      root.classList.remove('is-flare');
      void root.getBoundingClientRect();
      root.classList.add('is-flare', 'is-hot');
      api.sfx('knock', { gain: 1, free: true });
      api.vibrate(40);
      api.shake();
    }
    if (h >= full) release(down + full);
  }
  function press(t) {
    if (down != null) return;
    down = t;
    nextBeat = 0;
    root.classList.add('is-held');
  }
  function release(t) {
    if (down == null || up != null) return;
    up = Math.max(down, Math.min(Math.round(t), down + full));
    root.classList.remove('is-held');
    draw(up - down);
    api.pip(0, up - down >= full ? 'perfect' : 'good');
    api.done();
  }
  return {
    slots: 1,
    holdAcrossGo: true,
    inputs(t) {
      if (down != null && up == null) release(t);
      return down == null ? {} : { holdMs: Math.min(HOLD.maxMs, Math.max(0, Math.round(up - down))) };
    },
    frame,
    press,
    release,
    destroy() {
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
