// POUR on the stage (PLAN §3.1): a grey bench scale with a red-tinted pan, a clear bag on it and an ember target line.
// Hold (anywhere on the stage, or Space) and powder streams from the scoop; let go and it drifts on a moment before it
// settles. Two bags, each to its own weight; over the dashed line it is spilt. The bag's verdict flashes white-hot with
// six ember sparks when it is right on, and a spill shakes the stage. The fill comes from the shared engine (fillAt),
// the same curve the server grades with, and each bag is judged by the same tolerances (params.tol, params.spill).
//
// params (shared/play/pour.js gen): { exp, gapMs, limitMs, spill, tol: [3], practice, bags: [{ g, hit, drift }] }.
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), press(t), release(t), destroy() }; api is the
// stage's.
import { fillAt, POUR } from '/shared/play/pour.js';
import { esc } from '../../util.js';
import mountRpm from './pour-rpm.js';

const W = 358;
const H = 230;
// The bag: its inside runs from IN_B (empty) up to IN_T (1.25 × the target); the target sits at 80%.
const BX0 = 128;
const BX1 = 230;
const IN_T = 54;
const IN_B = 145;
const FULL = 1.25;
const TICK_MS = 110; // the scale's 'key' tick while pouring
const DX = 112; // the analog dial
const DY = 197;
const SX = 184; // where the powder leaves the scoop
const SY = 36;
let uid = 0;

/** A bag's mark (as shared/play/pour.js grades it) → [word, tone, sound]. A plain miss says which way it went. */
const CALL = {
  perfect: ['Perfect', 'perfect', 'coins'],
  good: ['Good', 'good', 'tap'],
  close: ['Close', 'close', 'deny'],
  spilt: ['Spilt', 'miss', 'deny']
};

const yFor = (ratio) => IN_B - Math.min(1.34, Math.max(0, ratio) / FULL) * (IN_B - IN_T);
const grams = (g, target) => (target < 10 ? g.toFixed(2) : g.toFixed(1));

/** The baggie's outline, `i` units inside it: a sealed top, sides that fill out towards the bottom, soft corners. */
function pouch(i = 0) {
  const l = BX0 + i;
  const r = BX1 - i;
  const top = 44 + i;
  const bot = IN_B + 1 - i;
  return `M${l + 5} ${top} L${r - 5} ${top} C${r - 3} ${top + 34} ${r + 3} ${bot - 40} ${r + 2} ${bot - 12} Q${r + 1} ${bot} ${r - 12} ${bot} L${l + 12} ${bot} Q${l - 1} ${bot} ${l - 2} ${bot - 12} C${l - 3} ${bot - 40} ${l + 3} ${top + 34} ${l + 5} ${top} Z`;
}

function scaleSvg(id, tol, spill) {
  const yT = yFor(1);
  const yS = yFor(1 + spill);
  const zone = (lo, hi, op) => `<rect x="${BX0 - 4}" y="${yFor(hi).toFixed(2)}" width="${BX1 - BX0 + 8}" height="${(yFor(lo) - yFor(hi)).toFixed(2)}" fill="#ff3b4a" opacity="${op}"/>`;
  let dial = '';
  for (let k = 0; k <= 10; k++) {
    const a = ((-120 + k * 24) * Math.PI) / 180;
    const r0 = k % 5 ? 15.5 : 13.5;
    dial += `<line x1="${(DX + r0 * Math.sin(a)).toFixed(1)}" y1="${(DY - r0 * Math.cos(a)).toFixed(1)}" x2="${(DX + 18 * Math.sin(a)).toFixed(1)}" y2="${(DY - 18 * Math.cos(a)).toFixed(1)}" stroke="#ece3d3" stroke-opacity="${k % 5 ? 0.35 : 0.75}" stroke-width="${k % 5 ? 0.8 : 1.3}"/>`;
  }
  let grain = '';
  for (let k = 0; k < 26; k++) grain += `<circle cx="${(k * 37) % 22 + 1}" cy="${(k * 53) % 22 + 1}" r="${k % 3 ? 0.5 : 0.75}" fill="#7d7264" opacity="${k % 2 ? 0.35 : 0.2}"/>`;
  return `<svg class="pour" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="42%" r="80%"><stop offset="0" stop-color="#2a080c"/><stop offset=".55" stop-color="#110b0b"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <radialGradient id="${id}-lamp" cx="50%" cy="0%" r="75%"><stop offset="0" stop-color="#ffd9d2" stop-opacity=".16"/><stop offset=".5" stop-color="#ff3b4a" stop-opacity=".05"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6a6766"/><stop offset=".12" stop-color="#3f3d3c"/><stop offset=".7" stop-color="#232121"/><stop offset="1" stop-color="#121111"/></linearGradient>
      <linearGradient id="${id}-lip" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2f2d2c"/><stop offset=".5" stop-color="#8d8984"/><stop offset="1" stop-color="#2f2d2c"/></linearGradient>
      <linearGradient id="${id}-pan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a2f36"/><stop offset=".5" stop-color="#4c1015"/><stop offset="1" stop-color="#22060a"/></linearGradient>
      <linearGradient id="${id}-powder" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbf3"/><stop offset=".35" stop-color="#efe8dc"/><stop offset="1" stop-color="#c9bfae"/></linearGradient>
      <linearGradient id="${id}-bag" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ece3d3" stop-opacity=".2"/><stop offset=".14" stop-color="#ece3d3" stop-opacity=".05"/><stop offset=".8" stop-color="#ece3d3" stop-opacity=".02"/><stop offset="1" stop-color="#ece3d3" stop-opacity=".14"/></linearGradient>
      <radialGradient id="${id}-hub" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#d9d9dc"/><stop offset="1" stop-color="#2a2a2c"/></radialGradient>
      <linearGradient id="${id}-scoop" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d4d2cf"/><stop offset=".5" stop-color="#7a7774"/><stop offset="1" stop-color="#3a3836"/></linearGradient>
      <pattern id="${id}-grain" width="24" height="24" patternUnits="userSpaceOnUse">${grain}</pattern>
      <clipPath id="${id}-inside"><path d="${pouch(2.5)}"/></clipPath>
      <filter id="${id}-glow" x="-30%" y="-400%" width="160%" height="900%"><feGaussianBlur stdDeviation="3.2"/></filter>
      <filter id="${id}-soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
      <filter id="${id}-dust" x="-200%" y="-10%" width="500%" height="120%"><feGaussianBlur stdDeviation="1.6"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-lamp)"/>
    <ellipse cx="179" cy="150" rx="128" ry="28" fill="#d4142a" opacity=".13" filter="url(#${id}-soft)"/>
    <text class="pour__hud" x="16" y="24" data-hud-left></text>
    <text class="pour__hud pour__hud--r" x="${W - 16}" y="24" text-anchor="end" data-hud-right></text>

    <g class="pour__bag" data-bag>
      <g clip-path="url(#${id}-inside)">
        <path data-powder fill="url(#${id}-powder)"/>
        <path data-powder-grain fill="url(#${id}-grain)"/>
      </g>
      <g clip-path="url(#${id}-inside)">${zone(1 - tol[1], 1 + tol[1], 0.12)}${zone(1 - tol[0], 1 + tol[0], 0.26)}</g>
      <path d="${pouch()}" fill="url(#${id}-bag)" stroke="#ece3d3" stroke-opacity=".42" stroke-width="1.1" stroke-linejoin="round"/>
      <path d="M${BX0 + 9} 62 C${BX0 + 7} 88 ${BX0 + 4} 112 ${BX0 + 6} ${IN_B - 14}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="3" stroke-linecap="round"/>
      <path d="M${BX1 - 14} 70 L${BX1 - 30} 96 M${BX0 + 30} 118 L${BX0 + 44} 104" fill="none" stroke="#fff" stroke-opacity=".06" stroke-width="1.4" stroke-linecap="round"/>
      <path d="M${BX0 + 5} 44 L${BX1 - 5} 44" stroke="#ece3d3" stroke-opacity=".55" stroke-width="2.4" stroke-dasharray="1.6 1.4"/>
      <line x1="${BX0 + 6}" x2="${BX1 - 6}" y1="51" y2="51" stroke="#d4142a" stroke-opacity=".9" stroke-width="2.4"/>
      <line x1="${BX0 + 6}" x2="${BX1 - 6}" y1="54.5" y2="54.5" stroke="#ece3d3" stroke-opacity=".22" stroke-width="1"/>
      <rect x="${BX1 - 40}" y="62" width="30" height="16" rx="1.5" fill="#ece3d3" fill-opacity=".1" stroke="#ece3d3" stroke-opacity=".22" stroke-width=".7"/>
      <path d="M${BX1 - 36} 71 q4 -4 8 0 t8 0 t6 -1" fill="none" stroke="#d4142a" stroke-opacity=".55" stroke-width="1"/>
      <line class="pour__spill" x1="${BX0 - 10}" x2="${BX1 + 10}" y1="${yS.toFixed(2)}" y2="${yS.toFixed(2)}" stroke="#d4142a" stroke-width="1.2" stroke-dasharray="4 3"/>
      <text class="pour__tiny" x="${BX0 - 14}" y="${(yS + 3).toFixed(2)}" text-anchor="end">Spill</text>
      <line class="pour__targetglow" x1="${BX0 - 14}" x2="${BX1 + 14}" y1="${yT.toFixed(2)}" y2="${yT.toFixed(2)}" stroke="#ff3b4a" stroke-width="6" filter="url(#${id}-glow)"/>
      <line class="pour__target" x1="${BX0 - 14}" x2="${BX1 + 14}" y1="${yT.toFixed(2)}" y2="${yT.toFixed(2)}" stroke="#ff7a84" stroke-width="1.6"/>
      <g transform="translate(${BX1 + 16} ${yT.toFixed(2)})">
        <path d="M0 0 L7 -9 L44 -9 Q48 -9 48 -5 L48 5 Q48 9 44 9 L7 9 Z" fill="#2a0508" stroke="#ff3b4a" stroke-width="1"/>
        <text class="pour__tag" x="28" y="4" text-anchor="middle" data-target></text>
      </g>
      <text class="pour__tiny pour__tiny--ember" x="${BX0 - 18}" y="${(yT + 3).toFixed(2)}" text-anchor="end">Target</text>
      <path class="pour__flash" d="${pouch(-3)}" fill="#fff6f2"/>
    </g>

    <g class="pour__stream" data-stream></g>
    <g class="pour__scoop" transform="translate(${SX + 12} ${SY - 4}) rotate(-16)">
      <path d="M8 -2 L66 -12" stroke="url(#${id}-scoop)" stroke-width="5" stroke-linecap="round"/>
      <path d="M-22 -4 Q-21 10 0 10 Q20 10 21 -4 Z" fill="url(#${id}-scoop)" stroke="#2a2826" stroke-width=".8"/>
      <ellipse cx="0" cy="-4" rx="21.5" ry="4.5" fill="#1a1918" stroke="#a9a6a2" stroke-width=".8"/>
      <ellipse cx="0" cy="-4.6" rx="16" ry="2.6" fill="#efe8dc" opacity=".85"/>
    </g>

    <ellipse cx="179" cy="157" rx="84" ry="8" fill="#000" opacity=".55"/>
    <ellipse cx="179" cy="151" rx="90" ry="10" fill="url(#${id}-pan)" stroke="#ff8c8c" stroke-opacity=".4" stroke-width="1"/>
    <ellipse cx="179" cy="149.5" rx="76" ry="6" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="1.4"/>
    <rect x="171" y="159" width="16" height="9" fill="#1c1b1a"/>
    <path d="M66 168 L292 168 L304 222 L54 222 Z" fill="url(#${id}-steel)"/>
    <rect x="62" y="165" width="234" height="6" rx="2" fill="url(#${id}-lip)"/>
    <line x1="60" x2="298" y1="219" y2="219" stroke="#000" stroke-opacity=".5"/>
    <rect x="70" y="221" width="22" height="5" rx="1.5" fill="#0b0a0a"/><rect x="266" y="221" width="22" height="5" rx="1.5" fill="#0b0a0a"/>
    <circle cx="${DX}" cy="${DY}" r="22.5" fill="#0d0c0c" stroke="#8a8784" stroke-width="1.6"/>
    ${dial}
    <g data-dial transform="translate(${DX} ${DY}) rotate(-120)"><path d="M-1.4 3 L0 -17 L1.4 3 Z" fill="#ff3b4a"/></g>
    <circle cx="${DX}" cy="${DY}" r="3.2" fill="url(#${id}-hub)"/>
    <text class="pour__plate" x="216" y="181" text-anchor="middle">Carmine Scale Co.</text>
    <rect x="160" y="186" width="112" height="26" rx="4" fill="#050404" stroke="#d4142a" stroke-opacity=".45"/>
    <text class="pour__lcd" x="252" y="206" text-anchor="end" data-readout>0.0</text>
    <text class="pour__unit" x="257" y="206">g</text>
    <g data-fx></g>
  </svg>`;
}

const padHtml = (hint) => `<div class="pour-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="pour-pad__btn">
      <svg class="pour-pad__ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="pour-pad__track" cx="60" cy="60" r="55"/><circle class="pour-pad__mark" cx="60" cy="60" r="55" pathLength="100"/><circle class="pour-pad__fill" cx="60" cy="60" r="55" pathLength="100"/></svg>
      <span class="pour-pad__cap"><b>Hold</b><em>to pour</em></span>
      <span class="ghost-finger" aria-hidden="true"></span>
    </span>
    <span class="pour-pad__keys">Hold anywhere on the stage · Space</span>
  </div>`;

export default function mount(el, params, api) {
  // A running engine (Street Tips): the same POUR on a tachometer (engines/pour-rpm.js).
  if (api.art === 'rpm' || params.art === 'rpm') return mountRpm(el, params, api);
  const id = `pour${++uid}`;
  const n = params.bags?.length || 0;
  const exp = params.exp ?? POUR.exp;
  const tol = params.tol || POUR.tol;
  const spill = params.spill ?? POUR.spill;
  const fill = (i, ms) => (params.bags[i] ? fillAt(params.bags[i], ms, exp) : 0);
  const gap = params.gapMs ?? POUR.gapMs;
  const minHold = Math.max(1, api.engine?.minGapMs || 20); // the server wants a release at least this long after the press
  const limit = params.limitMs ?? api.limit;
  const spillAt = 1 + spill;
  /** What the server will make of a hold of `held` ms on bag i: { grams, err, mark, part }. */
  function verdict(i, held) {
    const b = params.bags[i];
    const grams = fill(i, held + b.drift);
    const err = (grams - b.g) / b.g;
    const band = tol.findIndex((x) => Math.abs(err) <= x);
    const mark = band >= 0 ? ['perfect', 'good', 'close'][band] : err > spill ? 'spilt' : 'miss';
    return { grams, err, mark, part: band >= 0 ? [1, 0.7, 0.3][band] : 0 };
  }

  el.innerHTML = scaleSvg(id, tol, spill);
  api.thumb.innerHTML = padHtml(api.hint || 'Hold to pour. Let go before the line');
  const svg = el.querySelector('svg');
  const $ = (sel) => svg.querySelector(sel);
  const powder = $('[data-powder]');
  const grain = $('[data-powder-grain]');
  const bagEl = $('[data-bag]');
  const stream = $('[data-stream]');
  const readout = $('[data-readout]');
  const dial = $('[data-dial]');
  const fx = $('[data-fx]');
  const ring = api.thumb.querySelector('.pour-pad__fill');
  const mark = api.thumb.querySelector('.pour-pad__mark');
  const ghost = api.thumb.querySelector('.ghost-finger');
  // A tick on the ring at the target (a full ring is the spill line).
  mark.style.strokeDasharray = `0 ${(100 / spillAt - 0.7).toFixed(2)} 1.4 100`;

  const holds = [];
  let bag = 0;
  let down = null; // this bag's press (ms from GO)
  let up = null; // and its release
  let judged = false;
  let lastTick = -1e9;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  function setBag(i) {
    const b = params.bags[i];
    if (!b) return;
    $('[data-hud-left]').textContent = n > 1 ? `Bag ${i + 1} of ${n}` : 'One bag';
    $('[data-hud-right]').textContent = `Target ${b.g} g`;
    $('[data-target]').textContent = `${b.g} g`;
    draw(0, 0);
  }

  // ── drawing ──
  const STREAM = Array.from({ length: 16 }, (_, k) => ({ ph: (k * 0.618) % 1, dx: ((k * 37) % 9) - 4, r: k % 3 ? 1.1 : 1.6 }));
  function draw(g, flow, t = 0) {
    const b = params.bags[bag] || params.bags[n - 1];
    const ratio = b ? g / b.g : 0;
    const y = yFor(ratio);
    const heap = Math.min(10, 3 + ratio * 6);
    const d = ratio <= 0.001 ? '' : `M${BX0 - 8} ${(y + heap).toFixed(2)} Q179 ${(y - heap).toFixed(2)} ${BX1 + 8} ${(y + heap).toFixed(2)} L${BX1 + 8} ${IN_B + 8} L${BX0 - 8} ${IN_B + 8} Z`;
    powder.setAttribute('d', d);
    grain.setAttribute('d', d);
    readout.textContent = b ? grams(g, b.g) : '0.0';
    const err = b ? (g - b.g) / b.g : -1;
    svg.classList.toggle('is-on', Math.abs(err) <= tol[0]);
    svg.classList.toggle('is-over', err > spill);
    dial.setAttribute('transform', `translate(${DX} ${DY}) rotate(${(-120 + Math.min(1.08, ratio / FULL) * 240).toFixed(1)})`);
    ring.style.strokeDashoffset = (100 - Math.min(1, ratio / spillAt) * 100).toFixed(2);
    // The stream from the scoop to the top of the pile, thinning out as the flow stops.
    if (flow > 0.02) {
      const top = Math.max(SY + 4, y - heap + 2);
      const w = 0.8 + 2.6 * flow;
      let html = `<path d="M${SX} ${SY} L${SX} ${top.toFixed(1)}" stroke="#fffbf3" stroke-opacity="${(0.45 * flow).toFixed(2)}" stroke-width="${(w * 3).toFixed(2)}" filter="url(#${id}-dust)"/>`
        + `<path d="M${SX} ${SY} L${SX} ${top.toFixed(1)}" stroke="#fffbf3" stroke-opacity="${(0.85 * flow).toFixed(2)}" stroke-width="${w.toFixed(2)}" stroke-linecap="round"/>`
        + `<ellipse cx="${SX}" cy="${(top + 1).toFixed(1)}" rx="${(4 + 6 * flow).toFixed(1)}" ry="${(1.5 + 1.5 * flow).toFixed(1)}" fill="#fffbf3" opacity="${(0.5 * flow).toFixed(2)}" filter="url(#${id}-dust)"/>`;
      for (const p of STREAM) {
        const k = ((t / 380) + p.ph) % 1;
        html += `<circle cx="${(SX + p.dx * k * flow * 0.8).toFixed(1)}" cy="${(SY + k * (top - SY)).toFixed(1)}" r="${p.r}" fill="#fffbf3" opacity="${(flow * (0.5 + 0.5 * (1 - k))).toFixed(2)}"/>`;
      }
      stream.innerHTML = html;
    } else if (stream.firstChild) stream.replaceChildren();
  }

  // ── juice ──
  function sparks(y) {
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = -90 + (k - 2.5) * 32 + (Math.random() * 12 - 6);
      html += `<g transform="translate(${(179 + (k - 2.5) * 9).toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(24 + Math.random() * 22).toFixed(0)}px;animation-delay:${k * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(word, tone) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `pour__call is-${tone}`);
    t.setAttribute('x', '179');
    t.setAttribute('y', '112');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 1000);
  }
  function flash(cls) {
    svg.classList.remove('is-hit', 'is-miss');
    void svg.getBoundingClientRect();
    svg.classList.add(cls);
  }

  function judge() {
    judged = true;
    const v = verdict(bag, Math.min(up, limit) - down);
    const [word, tone, sound] = CALL[v.mark] || [v.err < 0 ? 'Light' : 'Heavy', 'miss', 'deny'];
    const target = params.bags[bag].g;
    api.pip(bag, tone);
    callout(word, tone);
    api.say(`${word}, ${grams(v.grams, target)} grams`);
    api.sfx(sound);
    if (v.part >= 0.7) {
      flash('is-hit');
      sparks(yFor(v.grams / target));
      api.vibrate(12);
    } else {
      flash('is-miss');
      if (v.part === 0) api.shake();
    }
    if (bag + 1 >= n) api.done();
  }

  function nextBag() {
    bag += 1;
    down = null;
    up = null;
    judged = false;
    bagEl.classList.add('is-leaving');
    later(() => {
      setBag(bag);
      bagEl.classList.remove('is-leaving');
      bagEl.classList.add('is-arriving');
      void bagEl.getBoundingClientRect();
      bagEl.classList.remove('is-arriving');
    }, api.reduced ? 0 : 240);
  }

  // ── the practice demo: a ghost finger pours the first bag to the line before GO ──
  const demo = (() => {
    if (!api.practice || !params.bags[0]) return null;
    const b = params.bags[0];
    const h = Math.max(minHold, b.hit - b.drift); // the hold that lands it on the line
    const from = 300;
    return from + h + b.drift + 250 < api.lead ? { from, to: from + h, drift: b.drift } : null;
  })();
  let demoFlash = false;

  setBag(0);

  function frame(t) {
    if (t < 0) {
      if (!demo) return;
      const tau = t + api.lead;
      const held = tau < demo.from ? 0 : Math.min(tau, demo.to + demo.drift) - demo.from;
      const pouring = tau >= demo.from && tau < demo.to;
      ghost.classList.toggle('is-hold', pouring);
      api.thumb.classList.toggle('is-down', pouring);
      const flow = pouring ? 1 : tau >= demo.to && tau < demo.to + demo.drift ? 1 - (tau - demo.to) / demo.drift : 0;
      draw(fill(0, held), flow, tau);
      if (!demoFlash && tau >= demo.to + demo.drift) {
        demoFlash = true;
        flash('is-hit');
        callout('Like that', 'perfect');
      }
      if (t > -60) { ghost.classList.remove('is-hold'); api.thumb.classList.remove('is-down'); draw(0, 0); }
      return;
    }
    if (bag >= n) return;
    if (down != null && up == null) {
      const g = fill(bag, t - down);
      draw(g, 1, t);
      if (t - lastTick >= TICK_MS) { lastTick = t; api.sfx('key', { gain: 0.3 }); }
      // Past the spill line there is nothing left to save: the hand comes off by itself.
      if (g >= params.bags[bag].g * (spillAt + 0.04)) release(t);
    } else if (up != null) {
      const b = params.bags[bag];
      const since = t - up;
      draw(fill(bag, (up - down) + Math.min(b.drift, since)), since < b.drift ? 1 - since / b.drift : 0, t);
      if (!judged && since >= b.drift) judge();
      if (judged && bag + 1 < n && t >= up + gap) nextBag();
    }
  }

  function press(t) {
    if (bag >= n || down != null) return;
    const start = bag === 0 ? 0 : holds[bag - 1][1] + gap;
    if (t < start) return;
    down = t;
    lastTick = t;
    svg.classList.add('is-pouring');
  }
  function release(t) {
    if (down == null || up != null) return;
    up = Math.max(down + minHold, Math.round(t));
    holds.push([down, up]);
    svg.classList.remove('is-pouring');
  }

  return {
    slots: n,
    holdAcrossGo: true, // a finger already down at GO pours from GO
    inputs(t) {
      // Time ran out with the hand still down: the hold ends where the round did.
      if (down != null && up == null) release(t);
      return { holds: holds.map((h) => h.slice()) };
    },
    frame,
    press,
    release,
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
