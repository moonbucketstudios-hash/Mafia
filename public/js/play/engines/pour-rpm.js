// POUR as a running engine (PLAN §3.2, Street Tips: Running Engine; art 'rpm'). A coupe's dash at night: a semicircle
// tachometer with a green band where the engine catches, a perfect core inside it and a red alarm arc above 9,200
// r/min. Hold the key (the 96 px button in the thumb zone, anywhere on the stage, or Space): the needle climbs, and it
// keeps turning over a beat after you let go. Let go so it settles in the green, short of the alarm. The climb is the
// POUR's fill curve (fillAt, the same function the server grades with): r/min = 8,000 × fill ÷ the bag's target, so
// the needle sits on 8,000 exactly when the pour would be on its line, and each band is the POUR's tolerances
// (params.tol, params.spill) around it. Loaded by engines/pour.js when the stage's art is 'rpm'.
//
// mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), press(t), release(t), destroy() }.
import { fillAt, POUR } from '/shared/play/pour.js';
import { esc } from '../../util.js';
import { icon } from '../../ui.js';

const W = 358;
const H = 230;
const CX = 179;
const CY = 178;
const R = 124;
const TARGET = 80; // the needle's target, in hundreds of r/min
const MAX = 100;
const CRANK_MS = 150; // the starter's tick while it cranks
let uid = 0;

/** The angle (degrees, 0 = straight up) of a reading 0..MAX on the half dial. */
const ang = (v) => -90 + (Math.min(MAX * 1.04, Math.max(0, v)) / MAX) * 180;
const polar = (r, a) => [CX + r * Math.sin((a * Math.PI) / 180), CY - r * Math.cos((a * Math.PI) / 180)];
function arc(r, v0, v1) {
  const [x0, y0] = polar(r, ang(v0));
  const [x1, y1] = polar(r, ang(v1));
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** A reading's mark (as shared/play/pour.js grades the fill) → [word, tone, sound]. */
const CALL = {
  perfect: ['Purring', 'perfect', 'coins'],
  good: ['Caught', 'good', 'tap'],
  close: ['Rough', 'close', 'deny'],
  spilt: ['Alarm!', 'miss', 'deny']
};

function dashSvg(id, bands) {
  const { lo, hi, plo, phi, alarm } = bands;
  let ticks = '';
  for (let v = 0; v <= MAX; v += 2) {
    const major = v % 10 === 0;
    const a = ang(v);
    const [x0, y0] = polar(R - (major ? 17 : 10), a);
    const [x1, y1] = polar(R - 3, a);
    ticks += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${v >= alarm ? '#ff3b4a' : '#ece3d3'}" stroke-opacity="${major ? 0.85 : 0.38}" stroke-width="${major ? 1.8 : 0.9}"/>`;
    if (major) {
      const [tx, ty] = polar(R - 30, a);
      ticks += `<text class="rpm__num" x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="middle">${v / 10}</text>`;
    }
  }
  return `<svg class="rpm" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <radialGradient id="${id}-bg" cx="50%" cy="70%" r="85%"><stop offset="0" stop-color="#2a080c"/><stop offset=".55" stop-color="#110909"/><stop offset="1" stop-color="#040303"/></radialGradient>
      <linearGradient id="${id}-dash" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1514"/><stop offset="1" stop-color="#070505"/></linearGradient>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9e6e1"/><stop offset=".3" stop-color="#6d6a67"/><stop offset=".55" stop-color="#c9c6c2"/><stop offset="1" stop-color="#3a3837"/></linearGradient>
      <radialGradient id="${id}-face" cx="50%" cy="90%" r="95%"><stop offset="0" stop-color="#1e1414"/><stop offset=".7" stop-color="#0c0909"/><stop offset="1" stop-color="#050404"/></radialGradient>
      <radialGradient id="${id}-hub" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#e2e0dd"/><stop offset="1" stop-color="#2a2a2c"/></radialGradient>
      <filter id="${id}-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3.2"/></filter>
      <filter id="${id}-soft" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="7"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#${id}-bg)"/>
    <path d="M0 18 Q179 -8 358 18" fill="none" stroke="#ffd9d2" stroke-opacity=".06" stroke-width="10"/>
    <path d="M0 ${H} L0 ${CY + 6} Q179 ${CY - 18} ${W} ${CY + 6} L${W} ${H} Z" fill="url(#${id}-dash)"/>
    <path d="M0 ${CY + 14} Q179 ${CY - 10} ${W} ${CY + 14}" fill="none" stroke="#ece3d3" stroke-opacity=".18" stroke-width=".8" stroke-dasharray="3 3"/>
    <ellipse cx="${CX}" cy="${CY - 40}" rx="150" ry="70" fill="#d4142a" opacity=".1" filter="url(#${id}-soft)"/>
    <text class="rpm__hud" x="16" y="24" data-hud-left>Ignition</text>
    <text class="rpm__hud rpm__hud--r" x="${W - 16}" y="24" text-anchor="end">Green ${lo / 10}-${hi / 10}</text>

    <path d="M${CX - R - 12} ${CY} A${R + 12} ${R + 12} 0 0 1 ${CX + R + 12} ${CY} Z" fill="url(#${id}-face)"/>
    <path d="${arc(R + 8, 0, MAX)}" fill="none" stroke="url(#${id}-chrome)" stroke-width="5"/>
    <path d="${arc(R + 11, 0, MAX)}" fill="none" stroke="#000" stroke-opacity=".7" stroke-width="1.2"/>
    <path class="rpm__greenglow" d="${arc(R - 8, lo, hi)}" fill="none" stroke="var(--cash, #7cd35b)" stroke-width="14" filter="url(#${id}-glow)"/>
    <path class="rpm__green" d="${arc(R - 8, lo, hi)}" fill="none" stroke="var(--cash-dim, #63ad4b)" stroke-width="9"/>
    <path class="rpm__core" d="${arc(R - 8, plo, phi)}" fill="none" stroke="var(--cash-hot, #bff59e)" stroke-width="9"/>
    <path class="rpm__alarm" d="${arc(R - 8, alarm, MAX)}" fill="none" stroke="#d4142a" stroke-width="9"/>
    <path class="rpm__alarmglow" d="${arc(R - 8, alarm, MAX)}" fill="none" stroke="#ff3b4a" stroke-width="16" filter="url(#${id}-glow)"/>
    ${ticks}
    <text class="rpm__unit" x="${CX}" y="${CY - 64}" text-anchor="middle">× 1000 r/min</text>
    <g class="rpm__lamp" transform="translate(${CX + 74} ${CY - 26})"><circle r="7" fill="#2a0508" stroke="#5c1a1f"/><circle class="rpm__lampon" r="5" fill="#ff3b4a"/></g>
    <text class="rpm__tiny" x="${CX + 74}" y="${CY - 10}" text-anchor="middle">Alarm</text>
    <g data-trail></g>
    <g data-needle transform="translate(${CX} ${CY}) rotate(-90)">
      <path d="M-2.6 10 L-1.1 ${-(R - 12)} L1.1 ${-(R - 12)} L2.6 10 Z" fill="#ece3d3"/>
      <path d="M-1.1 ${-(R - 12)} L1.1 ${-(R - 12)} L1.6 ${-(R - 40)} L-1.6 ${-(R - 40)} Z" fill="#ff3b4a"/>
    </g>
    <circle cx="${CX}" cy="${CY}" r="9" fill="url(#${id}-hub)" stroke="#000" stroke-opacity=".6"/>
    <circle cx="${CX}" cy="${CY}" r="2.4" fill="#0b0909"/>
    <rect x="${CX - 50}" y="${CY + 15}" width="100" height="27" rx="4" fill="#050404" stroke="#d4142a" stroke-opacity=".45"/>
    <text class="rpm__lcd" x="${CX + 40}" y="${CY + 35}" text-anchor="end" data-readout>0</text>
    <text class="rpm__lcdunit" x="${CX - 42}" y="${CY + 32}">r/min</text>
    <text class="rpm__plate" x="14" y="${H - 10}">Port Carmine Motors</text>
    <text class="rpm__plate" x="${W - 14}" y="${H - 10}" text-anchor="end">Coupe</text>
    <g data-fx></g>
  </svg>`;
}

const padHtml = (hint) => `<div class="rpm-pad">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="rpm-pad__btn">
      <svg class="rpm-pad__ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="rpm-pad__track" cx="60" cy="60" r="55"/><circle class="rpm-pad__green" cx="60" cy="60" r="55" pathLength="100"/><circle class="rpm-pad__fill" cx="60" cy="60" r="55" pathLength="100"/></svg>
      <span class="rpm-pad__cap">${icon('car-key')}<b>Hold</b><em>the key</em></span>
      <span class="ghost-finger" aria-hidden="true"></span>
    </span>
    <span class="rpm-pad__keys">Hold anywhere on the stage · Space</span>
  </div>`;

export default function mountRpm(el, params, api) {
  const id = `rpm${++uid}`;
  const n = params.bags?.length || 0;
  const exp = params.exp ?? POUR.exp;
  const tol = params.tol || POUR.tol;
  const spill = params.spill ?? POUR.spill;
  const minHold = Math.max(1, api.engine?.minGapMs || 20);
  const limit = params.limitMs ?? api.limit;
  const gap = params.gapMs ?? POUR.gapMs;
  const bagOf = (i) => params.bags[Math.min(i, n - 1)];
  /** The reading (hundreds of r/min) after `ms` of cranking, drift included by the caller. */
  const rpmAt = (i, ms) => { const b = bagOf(i); return b ? (TARGET * fillAt(b, ms, exp)) / b.g : 0; };
  const r1 = (x) => Math.round(x * 10) / 10;
  const bands = {
    lo: r1(TARGET * (1 - tol[1])), hi: r1(TARGET * (1 + tol[1])),
    plo: r1(TARGET * (1 - tol[0])), phi: r1(TARGET * (1 + tol[0])),
    alarm: r1(TARGET * (1 + spill))
  };
  /** What the server will make of a hold of `held` ms: { rpm, err, mark, part }. */
  function verdict(i, held) {
    const b = bagOf(i);
    const rpm = rpmAt(i, held + b.drift);
    const err = (rpm - TARGET) / TARGET;
    const band = tol.findIndex((x) => Math.abs(err) <= x);
    const mark = band >= 0 ? ['perfect', 'good', 'close'][band] : err > spill ? 'spilt' : 'miss';
    return { rpm, err, mark, part: band >= 0 ? [1, 0.7, 0.3][band] : 0 };
  }

  el.innerHTML = dashSvg(id, bands);
  api.thumb.innerHTML = padHtml(api.hint || 'Hold the key. Let go in the green, before the alarm');
  const svg = el.querySelector('svg');
  const $ = (sel) => svg.querySelector(sel);
  const needle = $('[data-needle]');
  const trail = $('[data-trail]');
  const readout = $('[data-readout]');
  const hud = $('[data-hud-left]');
  const fx = $('[data-fx]');
  const ring = api.thumb.querySelector('.rpm-pad__fill');
  const greenRing = api.thumb.querySelector('.rpm-pad__green');
  const ghost = api.thumb.querySelector('.ghost-finger');
  // The ring fills to the alarm; its green stretch is the band.
  const full = bands.alarm;
  greenRing.style.strokeDasharray = `0 ${((bands.lo / full) * 100).toFixed(2)} ${(((bands.hi - bands.lo) / full) * 100).toFixed(2)} 100`;

  const holds = [];
  let bag = 0;
  let down = null;
  let up = null;
  let judged = false;
  let caught = false;
  let lastTick = -1e9;
  let settleFrom = null; // { at, v }: a stalled engine's needle falling back
  const history = [];
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  function draw(v, t = 0, live = false) {
    // A running engine never sits dead still: a hair of jitter on the needle (drawn only, never judged).
    const shake = live && !api.reduced ? Math.sin(t / 23) * 0.35 + Math.sin(t / 7.3) * 0.2 : 0;
    const a = ang(v + shake);
    needle.setAttribute('transform', `translate(${CX} ${CY}) rotate(${a.toFixed(2)})`);
    readout.textContent = (Math.round((v * 100) / 50) * 50).toLocaleString('en-US');
    svg.classList.toggle('is-green', v >= bands.lo && v <= bands.hi);
    svg.classList.toggle('is-core', v >= bands.plo && v <= bands.phi);
    svg.classList.toggle('is-alarm', v >= bands.alarm);
    ring.style.strokeDashoffset = (100 - Math.min(1, v / full) * 100).toFixed(2);
    if (!api.reduced) {
      history.push(a);
      if (history.length > 5) history.shift();
      trail.innerHTML = history.map((h, k) => {
        const [x, y] = polar(R - 16, h);
        return `<line x1="${CX}" y1="${CY}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#ff3b4a" stroke-opacity="${(((k + 1) / (history.length + 1)) * 0.3).toFixed(2)}" stroke-width="${2 + k * 0.6}" stroke-linecap="round"/>`;
      }).join('');
    }
  }

  // ── juice ──
  function sparks(v) {
    const [x, y] = polar(R - 8, ang(v));
    let html = '';
    for (let k = 0; k < 6; k++) {
      const a = ang(v) - 90 + (k - 2.5) * 30 + (Math.random() * 12 - 6);
      html += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(24 + Math.random() * 22).toFixed(0)}px;animation-delay:${k * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(word, tone) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `rpm__call is-${tone}`);
    t.setAttribute('x', String(CX));
    t.setAttribute('y', String(CY - 84));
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
    const [word, tone, sound] = CALL[v.mark] || [v.err < 0 ? 'Stalled' : 'Flooded', 'miss', 'deny'];
    api.pip(bag, tone);
    callout(word, tone);
    api.say(word);
    api.sfx(sound);
    hud.textContent = word;
    if (v.part >= 0.7) {
      flash('is-hit');
      sparks(v.rpm);
      api.vibrate(14);
    } else {
      flash('is-miss');
      if (v.part === 0) api.shake();
      if (v.err < 0) settleFrom = { at: up + bagOf(bag).drift, v: v.rpm }; // it dies: the needle falls back
    }
    if (bag + 1 >= n) api.done();
  }

  // ── the practice demo: a ghost hand holds the key until the needle settles on 8,000 ──
  const demo = (() => {
    if (!api.practice || !params.bags[0]) return null;
    const b = params.bags[0];
    const h = Math.max(minHold, b.hit - b.drift);
    const from = 300;
    return from + h + b.drift + 250 < api.lead ? { from, to: from + h, drift: b.drift } : null;
  })();
  let demoFlash = false;

  draw(0);

  function frame(t) {
    if (t < 0) {
      if (!demo) return;
      const tau = t + api.lead;
      const held = tau < demo.from ? 0 : Math.min(tau, demo.to + demo.drift) - demo.from;
      const cranking = tau >= demo.from && tau < demo.to;
      ghost.classList.toggle('is-hold', cranking);
      api.thumb.classList.toggle('is-down', cranking);
      draw(rpmAt(0, held), tau, held > 0);
      if (!demoFlash && tau >= demo.to + demo.drift) {
        demoFlash = true;
        flash('is-hit');
        callout('Like that', 'perfect');
      }
      if (t > -60) { ghost.classList.remove('is-hold'); api.thumb.classList.remove('is-down'); history.length = 0; draw(0); }
      return;
    }
    if (bag >= n) return;
    if (down != null && up == null) {
      const v = rpmAt(bag, t - down);
      draw(v, t, true);
      if (!caught && v >= bands.lo) {
        caught = true;
        hud.textContent = 'Running';
        api.sfx('key');
      } else if (!caught && t - lastTick >= CRANK_MS) {
        lastTick = t;
        api.sfx('tap', { gain: 0.25 });
      }
      // Past the alarm there is nothing left to save: the hand comes off the key by itself.
      if (v >= bands.alarm * 1.04) release(t);
    } else if (up != null) {
      const b = bagOf(bag);
      const since = t - up;
      let v = rpmAt(bag, (up - down) + Math.min(b.drift, since));
      if (!caught && v >= bands.lo) { caught = true; api.sfx('key'); }
      if (settleFrom) v = settleFrom.v * Math.max(0, 1 - (t - settleFrom.at) / 600);
      draw(v, t, !settleFrom);
      if (!judged && since >= b.drift) judge();
      if (judged && bag + 1 < n && t >= up + gap) {
        // The next engine (two in the sandbox's plain POUR rounds; a street tip has one).
        bag += 1;
        down = null;
        up = null;
        judged = false;
        caught = false;
        settleFrom = null;
        history.length = 0;
        hud.textContent = `Engine ${bag + 1} of ${n}`;
        draw(0);
      }
    }
  }

  function press(t) {
    if (bag >= n || down != null) return;
    const start = bag === 0 ? 0 : holds[bag - 1][1] + gap;
    if (t < start) return;
    down = t;
    lastTick = t;
    hud.textContent = 'Cranking';
    svg.classList.add('is-cranking');
    api.sfx('key', { gain: 0.6 });
  }
  function release(t) {
    if (down == null || up != null) return;
    up = Math.max(down + minHold, Math.round(t));
    holds.push([down, up]);
    svg.classList.remove('is-cranking');
  }

  return {
    slots: n,
    holdAcrossGo: true, // a hand already on the key at GO cranks from GO
    inputs(t) {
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
