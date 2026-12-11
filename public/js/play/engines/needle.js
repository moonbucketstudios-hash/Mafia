// NEEDLE on the stage (PLAN §3.1): an ivory hand sweeps a black rail across a red glowing band (art 'sweep'), or a
// bone needle with an ember trail swings over a steel pressure dial with a crimson zone (art 'gauge'). Tap anywhere
// on the stage (Space or Enter on a desk) when it crosses the red; three stops, each faster and narrower. A hit flashes
// the band white-hot and throws six ember sparks; a miss shakes the stage. The hand's path and each stop's score come
// from the shared engine (needleAt and stopScore), the same functions the server grades with.
//
// params (shared/play/needle.js gen): { track, restartMs, limitMs, close, practice, reduced, stops: [{ c, w, p, ph }] }.
// mount(el, params, api) → { slots, inputs(), frame(t), press(t), destroy() }; api is the stage's (play/stage.js).
import { needleAt, stopScore, closeOf, NEEDLE } from '/shared/play/needle.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
/** A stop's mark → what the stage says and plays. */
const CALL = {
  perfect: ['Perfect', 'coins'],
  good: ['Good', 'key'],
  close: ['Close', 'tap'],
  miss: ['Miss', 'deny']
};
let uid = 0;

// ───────────────────────────── art: the rail ─────────────────────────────
const RX0 = 29;
const RX1 = 329;
const RY = 132;

function skyline() {
  // A low Port Carmine roofline behind the rail: dark brick, a crimson rim, a few lit windows.
  const tops = [196, 184, 190, 170, 178, 160, 188, 174, 194, 166, 182, 176, 192, 168, 186, 198];
  let d = `M0 ${H}`;
  let win = '';
  const step = W / tops.length;
  tops.forEach((y, k) => {
    const x = k * step;
    d += ` L${x.toFixed(1)} ${y} L${(x + step).toFixed(1)} ${y}`;
    for (let r = y + 8; r < H - 6; r += 11) {
      for (let c = x + 4; c < x + step - 5; c += 7) {
        if (((k * 7 + r * 3 + c) | 0) % 5 === 0) win += `<rect x="${c.toFixed(1)}" y="${r}" width="2.6" height="3.6" fill="${(k + r) % 3 ? '#ff6a5a' : '#ece3d3'}" opacity="${(k + r) % 3 ? 0.34 : 0.16}"/>`;
      }
    }
  });
  d += ` L${W} ${H} Z`;
  return `<path d="${d}" fill="#100707" stroke="rgba(212,20,42,.22)" stroke-width="1"/>${win}`;
}

function railSvg(id) {
  let ticks = '';
  for (let u = 0; u <= 1000; u += 50) {
    const x = RX0 + (u / 1000) * (RX1 - RX0);
    const major = u % 250 === 0;
    ticks += `<line x1="${x}" x2="${x}" y1="${major ? 103 : 109}" y2="114" stroke="#ece3d3" stroke-opacity="${major ? 0.42 : 0.2}" stroke-width="${major ? 1.4 : 1}"/>`;
    ticks += `<line x1="${x}" x2="${x}" y1="150" y2="${major ? 159 : 154}" stroke="#ece3d3" stroke-opacity="${major ? 0.3 : 0.14}"/>`;
  }
  return `<svg class="ndl ndl--sweep" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="56%" r="78%"><stop offset="0" stop-color="#2c070c"/><stop offset=".5" stop-color="#130b0b"/><stop offset="1" stop-color="#060505"/></radialGradient>
      <linearGradient id="${id}-rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset=".42" stop-color="#1d1515"/><stop offset=".58" stop-color="#0c0909"/><stop offset="1" stop-color="#000"/></linearGradient>
      <linearGradient id="${id}-band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5864"/><stop offset=".5" stop-color="#d4142a"/><stop offset="1" stop-color="#6e0910"/></linearGradient>
      <linearGradient id="${id}-core" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3ee"/><stop offset=".45" stop-color="#ff9aa1"/><stop offset="1" stop-color="#ff3b4a"/></linearGradient>
      <linearGradient id="${id}-ivory" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9c8f7e"/><stop offset=".4" stop-color="#fffaf0"/><stop offset=".62" stop-color="#ece3d3"/><stop offset="1" stop-color="#857867"/></linearGradient>
      <radialGradient id="${id}-knob" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffaf0"/><stop offset=".55" stop-color="#d9cdb8"/><stop offset="1" stop-color="#6d6254"/></radialGradient>
      <filter id="${id}-glow" x="-60%" y="-300%" width="220%" height="700%"><feGaussianBlur stdDeviation="7"/></filter>
      <filter id="${id}-shadow" x="-200%" y="-20%" width="500%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter>
      <pattern id="${id}-rain" width="16" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(12)"><line x1="8" y1="0" x2="8" y2="10" stroke="#ece3d3" stroke-opacity=".05" stroke-width="1"/></pattern>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-rain)"/>
    ${skyline()}
    <rect x="0" y="0" width="${W}" height="${H}" fill="none" stroke="rgba(255,217,210,.04)"/>
    <text class="ndl__hud" x="20" y="28" data-hud-left></text>
    <text class="ndl__hud ndl__hud--r" x="${W - 20}" y="28" text-anchor="end">Tap in the red</text>
    <g>${ticks}</g>
    <rect x="18" y="119" width="${W - 36}" height="26" rx="13" fill="url(#${id}-rail)" stroke="rgba(212,20,42,.5)" stroke-width="1.2"/>
    <line x1="32" x2="${W - 32}" y1="124.5" y2="124.5" stroke="#ffd9d2" stroke-opacity=".08"/>
    <g class="ndl__band" data-band>
      <rect class="ndl__glow" y="108" height="48" fill="#d4142a" opacity=".6" filter="url(#${id}-glow)" data-w="glow"/>
      <rect class="ndl__closezone" y="121" height="22" rx="4" fill="rgba(255,59,74,.07)" stroke="rgba(255,59,74,.38)" stroke-dasharray="2 3" data-w="close"/>
      <rect y="121" height="22" rx="3" fill="url(#${id}-band)" data-w="band"/>
      <rect y="121" height="22" rx="2" fill="url(#${id}-core)" data-w="core"/>
      <rect class="ndl__flash" y="114" height="36" rx="6" fill="#fff6f2" data-w="flash"/>
    </g>
    <g class="ndl__trail" data-trail></g>
    <g data-hand>
      <path d="M2 64 L5.5 96 L2.5 141 L0 147 L-1 141 L-2.6 96 L-0.6 64 Z" fill="#000" opacity=".55" filter="url(#${id}-shadow)" transform="translate(3 3)"/>
      <path class="ndl__blade" d="M-1.9 62 L1.9 62 L3.6 96 L1.2 140 L0 147 L-1.2 140 L-3.6 96 Z" fill="url(#${id}-ivory)" stroke="#5c5552" stroke-width=".5"/>
      <circle cx="0" cy="56" r="7.5" fill="url(#${id}-knob)" stroke="#4d4540" stroke-width=".8"/>
      <circle cx="0" cy="56" r="2.2" fill="#2a2120"/>
      <circle class="ndl__contact" cx="0" cy="${RY}" r="3.4" fill="#fff6f2"/>
    </g>
    <g data-fx></g>
  </svg>`;
}

// ───────────────────────────── art: the gauge ─────────────────────────────
const GX = 179;
const GY = 204;
const GR = 150;
const ang = (u) => 180 + (u / 1000) * 180; // degrees: 0 at nine o'clock, 1000 at three o'clock
const polar = (r, a) => [GX + r * Math.cos((a * Math.PI) / 180), GY + r * Math.sin((a * Math.PI) / 180)];
function arc(r, u0, u1) {
  const a0 = ang(Math.max(0, u0));
  const a1 = ang(Math.min(1000, u1));
  const [x0, y0] = polar(r, a0);
  const [x1, y1] = polar(r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function gaugeSvg(id) {
  let ticks = '';
  for (let u = 0; u <= 1000; u += 25) {
    const major = u % 100 === 0;
    const a = ang(u);
    const [x0, y0] = polar(GR - 22, a);
    const [x1, y1] = polar(GR - (major ? 36 : u % 50 === 0 ? 30 : 27), a);
    ticks += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#ece3d3" stroke-opacity="${major ? 0.7 : 0.28}" stroke-width="${major ? 1.8 : 1}"/>`;
    if (major) {
      const [tx, ty] = polar(GR - 50, a);
      ticks += `<text class="ndl__num" x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle">${u / 100}</text>`;
    }
  }
  const [fx0] = polar(GR + 14, 180);
  const [fx1] = polar(GR + 14, 360);
  return `<svg class="ndl ndl--gauge" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="85%" r="85%"><stop offset="0" stop-color="#1c1616"/><stop offset=".6" stop-color="#0d0b0b"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <radialGradient id="${id}-face" cx="50%" cy="100%" r="100%"><stop offset="0" stop-color="#4a4a4d"/><stop offset=".45" stop-color="#2d2d30"/><stop offset="1" stop-color="#161618"/></radialGradient>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9c9cc"/><stop offset=".3" stop-color="#5b5b5f"/><stop offset=".55" stop-color="#e2e2e4"/><stop offset=".8" stop-color="#3a3a3d"/><stop offset="1" stop-color="#9a9a9e"/></linearGradient>
      <linearGradient id="${id}-bone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset=".5" stop-color="#ece3d3"/><stop offset="1" stop-color="#9c8f7e"/></linearGradient>
      <radialGradient id="${id}-hub" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#f4f4f5"/><stop offset=".5" stop-color="#77777b"/><stop offset="1" stop-color="#1e1e20"/></radialGradient>
      <filter id="${id}-glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>
      <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter>
      <filter id="${id}-ember" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    <path d="M${fx0.toFixed(1)} ${GY} A${GR + 14} ${GR + 14} 0 0 1 ${fx1.toFixed(1)} ${GY} Z" fill="url(#${id}-face)"/>
    <path d="${arc(GR + 14, 0, 1000)}" fill="none" stroke="url(#${id}-chrome)" stroke-width="7"/>
    <path d="${arc(GR + 9.5, 0, 1000)}" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="2"/>
    <line x1="${fx0 - 4}" x2="${fx1 + 4}" y1="${GY + 0.5}" y2="${GY + 0.5}" stroke="url(#${id}-chrome)" stroke-width="5"/>
    <g data-band>
      <path class="ndl__glow" fill="none" stroke="#d4142a" stroke-width="26" opacity=".55" filter="url(#${id}-glow)" data-arc="glow"/>
      <path fill="none" stroke="#ff3b4a" stroke-width="2.4" filter="url(#${id}-ember)" data-arc="edge"/>
      <path class="ndl__closezone" fill="none" stroke="rgba(255,59,74,.4)" stroke-width="1.4" stroke-dasharray="2 3" data-arc="close"/>
      <path fill="none" stroke="#b0101c" stroke-width="16" data-arc="band"/>
      <path fill="none" stroke="#ff5a66" stroke-width="16" stroke-opacity=".9" data-arc="core"/>
      <path class="ndl__flash" fill="none" stroke="#fff6f2" stroke-width="22" data-arc="flash"/>
    </g>
    <g>${ticks}</g>
    <text class="ndl__dialname" x="${GX - 26}" y="${GY + 20}" text-anchor="end">Pressure</text>
    <text class="ndl__dialsub" x="${GX + 26}" y="${GY + 20}">×100 lbs</text>
    <text class="ndl__hud" x="16" y="24" data-hud-left></text>
    <g class="ndl__trail" data-trail filter="url(#${id}-ember)"></g>
    <g data-hand>
      <path d="M-8 -5 L-8 5 L${GR - 30} 1.4 L${GR - 22} 0 L${GR - 30} -1.4 Z" fill="#000" opacity=".5" filter="url(#${id}-soft)" transform="translate(3 4)"/>
      <path class="ndl__blade" d="M-8 -4.6 L-8 4.6 L${GR - 30} 1.5 L${GR - 22} 0 L${GR - 30} -1.5 Z" fill="url(#${id}-bone)" stroke="#5c5552" stroke-width=".5"/>
      <circle cx="-8" cy="0" r="5" fill="url(#${id}-bone)" stroke="#5c5552" stroke-width=".6"/>
    </g>
    <circle cx="${GX}" cy="${GY}" r="16" fill="url(#${id}-hub)" stroke="#111" stroke-width="1"/>
    <circle cx="${GX}" cy="${GY}" r="4" fill="#141416"/>
    <path d="${arc(GR - 3, 70, 400)}" fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="2.4" stroke-linecap="round"/>
    <g data-fx></g>
  </svg>`;
}

// ───────────────────────────── the thumb pad ─────────────────────────────
const padHtml = (hint) => `<div class="ndl-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="ndl-pad__ring"><span class="ndl-pad__core"><b>Tap</b></span><span class="ghost-finger" aria-hidden="true"></span></span>
    <span class="ndl-pad__keys">Anywhere on the stage · Space</span>
  </div>`;

export default function mount(el, params, api) {
  const id = `ndl${++uid}`;
  const n = params.stops?.length || 0;
  const gauge = api.art === 'gauge';
  const posOf = (i, ms) => needleAt(params.stops[i], ms);
  const gap = params.restartMs ?? NEEDLE.restartMs;
  const near = closeOf(params);

  el.innerHTML = gauge ? gaugeSvg(id) : railSvg(id);
  api.thumb.innerHTML = padHtml(api.hint || 'Tap when it crosses the red');
  const svg = el.querySelector('svg');
  const hand = svg.querySelector('[data-hand]');
  const band = svg.querySelector('[data-band]');
  const trail = svg.querySelector('[data-trail]');
  const fx = svg.querySelector('[data-fx]');
  const hud = svg.querySelector('[data-hud-left]');
  const ghost = api.thumb.querySelector('.ghost-finger');

  const taps = [];
  let stop = 0; // the stop being played
  let rest = null; // { x0, x1, from, to }: the hand gliding back to the next stop's start during the gap
  let lastX = posOf(0, 0);
  const history = []; // recent hand positions for the motion trail
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  // ── drawing ──
  const railX = (u) => RX0 + (u / (params.track || 1000)) * (RX1 - RX0);
  function setBand(i) {
    const s = params.stops[i];
    if (!s) return;
    hud.textContent = n > 1 ? `Stop ${i + 1} of ${n}` : 'One shot';
    if (gauge) {
      const core = s.w * NEEDLE.core;
      const spans = { glow: [s.c - s.w - 10, s.c + s.w + 10, GR - 14], edge: [s.c - s.w, s.c + s.w, GR + 5], close: [s.c - s.w - near, s.c + s.w + near, GR - 1], band: [s.c - s.w, s.c + s.w, GR - 14], core: [s.c - core, s.c + core, GR - 14], flash: [s.c - s.w, s.c + s.w, GR - 14] };
      for (const p of band.querySelectorAll('[data-arc]')) {
        const [u0, u1, r] = spans[p.getAttribute('data-arc')];
        p.setAttribute('d', arc(r, u0, u1));
      }
      return;
    }
    const spans = { glow: s.w + 14, close: s.w + near, band: s.w, core: s.w * NEEDLE.core, flash: s.w + 4 };
    for (const r of band.querySelectorAll('[data-w]')) {
      const half = spans[r.getAttribute('data-w')];
      const x0 = railX(Math.max(0, s.c - half));
      const x1 = railX(Math.min(params.track || 1000, s.c + half));
      r.setAttribute('x', x0.toFixed(2));
      r.setAttribute('width', Math.max(1, x1 - x0).toFixed(2));
    }
  }
  function place(u) {
    if (gauge) hand.setAttribute('transform', `translate(${GX} ${GY}) rotate(${ang(u).toFixed(2)})`);
    else hand.setAttribute('transform', `translate(${railX(u).toFixed(2)} 0)`);
  }
  function drawTrail() {
    if (api.reduced) return;
    let html = '';
    history.forEach((u, k) => {
      const o = ((k + 1) / (history.length + 1)) * 0.38;
      if (gauge) {
        const [x0, y0] = polar(20, ang(u));
        const [x1, y1] = polar(GR - 24, ang(u));
        html += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#ff3b4a" stroke-opacity="${o.toFixed(2)}" stroke-width="${2 + k * 0.6}" stroke-linecap="round"/>`;
      } else {
        const x = railX(u);
        html += `<line x1="${x.toFixed(1)}" y1="64" x2="${x.toFixed(1)}" y2="140" stroke="#ece3d3" stroke-opacity="${(o * 0.7).toFixed(2)}" stroke-width="${1.5 + k * 0.5}" stroke-linecap="round"/>`;
      }
    });
    trail.innerHTML = html;
  }
  function draw(u) {
    place(u);
    history.push(lastX);
    if (history.length > 5) history.shift();
    lastX = u;
    drawTrail();
  }

  // ── juice ──
  function tipXY(u) {
    return gauge ? polar(GR - 22, ang(u)) : [railX(u), RY];
  }
  function sparks(u) {
    const [x, y] = tipXY(u);
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = gauge ? ang(u) + 180 + (k - 2.5) * 26 + (Math.random() * 10 - 5) : -90 + (k - 2.5) * 34 + (Math.random() * 12 - 6);
      const d = 26 + Math.random() * 22;
      html += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${d.toFixed(0)}px;animation-delay:${(k * 12)}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(u, word, tone) {
    const [x, y] = tipXY(u);
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `ndl__call is-${tone}`);
    t.setAttribute('x', Math.min(W - 40, Math.max(40, x)).toFixed(1));
    t.setAttribute('y', (gauge ? Math.max(40, y - 16) : 92).toFixed(1));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 950);
  }
  function flash(cls) {
    svg.classList.remove('is-hit', 'is-miss');
    void svg.getBoundingClientRect();
    svg.classList.add(cls);
  }

  // ── the practice demo: a ghost finger taps the first stop while the hand sweeps, before GO ──
  const demoTap = (() => {
    if (!api.practice || api.lead < 900) return null;
    const s = params.stops[0];
    for (let tau = 350; tau < api.lead - 250; tau += 5) if (Math.abs(posOf(0, tau) - s.c) < s.w * 0.2) return tau;
    return null;
  })();
  let demoDone = false;
  let live = false;

  setBand(0);
  place(lastX);

  function frame(t) {
    if (t < 0) {
      if (demoTap == null) return;
      const tau = t + api.lead;
      draw(posOf(0, Math.max(0, tau)));
      if (!demoDone && tau >= demoTap) {
        demoDone = true;
        ghost.classList.add('is-tap');
        later(() => ghost.classList.remove('is-tap'), 380);
        flash('is-hit');
        sparks(lastX);
        callout(lastX, 'Like that', 'perfect');
      }
      return;
    }
    if (stop >= n) return;
    const start = stop === 0 ? 0 : taps[stop - 1] + gap;
    if (t < start) {
      // The gap after a tap: hold still for a beat, then glide to where the next sweep starts.
      if (rest && t >= rest.from) {
        const k = Math.min(1, (t - rest.from) / (rest.to - rest.from));
        const e = 1 - (1 - k) ** 3;
        draw(rest.x0 + (rest.x1 - rest.x0) * e);
      }
      return;
    }
    if (!live) { live = true; history.length = 0; } // the demo's trail stays behind at GO
    rest = null;
    draw(posOf(stop, t - start));
  }

  function press(t) {
    if (stop >= n) return;
    const start = stop === 0 ? 0 : taps[stop - 1] + gap;
    if (t < start) return; // the hand is between sweeps: a tap now does nothing
    const u = posOf(stop, t - start);
    draw(u);
    const [, tone] = stopScore(params.stops[stop], u, near);
    taps.push(t);
    const [word, sound] = CALL[tone] || CALL.miss;
    api.pip(stop, tone);
    api.sfx(sound);
    callout(u, word, tone);
    if (tone === 'perfect' || tone === 'good') {
      flash('is-hit');
      sparks(u);
      api.vibrate(12);
    } else {
      flash('is-miss');
      if (tone === 'miss') api.shake();
    }
    api.say(word);
    stop += 1;
    if (stop >= n) { api.done(); return; }
    // Next stop: the band moves after a beat; the hand glides to its new start and sweeps on at start + gap.
    const next = stop;
    later(() => setBand(next), Math.min(260, gap / 2));
    rest = { x0: u, x1: posOf(next, 0), from: t + gap * 0.45, to: t + gap };
  }

  return {
    slots: n,
    inputs: () => ({ taps: taps.slice() }),
    frame,
    press,
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
