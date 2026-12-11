// GUARD on the stage (docs/plays/yard.md): the visiting room in Carmine County. The art is a dark red wooden table under
// the guard's wire-glass window, with his face in it (the police officer's head), an eye medallion that glows ember
// while he watches, his keys on a hook, and your visitor's hand waiting at the far end of a felt groove. Hold anywhere
// on the stage (the SLIDE plate in the thumb zone says so) and the bone envelope slides along the felt at the felt's
// pace; let go and it stops dead. His keys jingle (three clicks) 400 ms before he turns to look, and while he watches
// the envelope must not move (FREEZE: let go). Reach the hand and it slipped; move under his eye and you are caught.
// Space or Enter (the stage's thumb keys) or → hold it on a desk. Holding, not dragging: the felt allows 0.15 px/ms,
// so a drag would leave the thumb far ahead of the envelope, and a resting thumb's tremor would move it under his eye.
// The schedule, the pace and the catch rule come from the shared engine (watchAt, nextWatch, caughtAt), the same
// functions the server grades with, and the path the stage sends is the one it drew.
//
// A practice round (the first envelope) never catches: the envelope will not move while he watches, and the stage says
// what would have happened.
//
// params (shared/play/guard.js gen): { track, speed, tellMs, graceMs, still, stillMs, maxStep, slack, limitMs,
// practice, watches: [{ a, b }] }. mount(el, params, api) → { slots, holdAcrossGo, inputs(t), frame(t), press(t),
// release(t), end(t), destroy() }; api is the stage's.
import { GUARD, watchAt, nextWatch, caughtAt } from '/shared/play/guard.js';
import { SPRITE } from '../../sprite.js';
import { esc } from '../../util.js';

const W = 358;
const H = 230;
const X0 = 39; // where the envelope starts on the art (its centre)
const EY = 170; // the felt groove's centre line
const SAMPLE_MS = 45; // a sample every 45 ms while it moves (the server wants 30 at least)
let uid = 0;

/** Every word the visiting room shows or says (test/yard.test.js runs them through copyCheck). */
export const GUARD_UI = Object.freeze({
  hint: 'Hold to slide it while he looks away. Let go when he looks',
  room: 'Visiting room',
  rule: 'Nothing passes the table',
  you: 'You',
  visitor: 'Visitor',
  freeze: 'Freeze',
  away: 'He looks away',
  tell: 'He turns: let go',
  still: 'Let go',
  caught: 'Caught',
  slipped: 'Slipped',
  seen: 'He would have seen that',
  hold: 'Hold',
  holdSub: 'to slide',
  letGo: 'Let go',
  letGoSub: 'he is looking',
  keys: 'Hold anywhere · Space or → slides it'
});

const use = (name, x, y, s, extra = '') => `<use href="${SPRITE}#gi-${name}" x="${x}" y="${y}" width="${s}" height="${s}"${extra}/>`;

function envelope(id, { shadow = true } = {}) {
  return `${shadow ? '<ellipse cx="2" cy="17" rx="25" ry="4.5" fill="#000" opacity=".55"/>' : ''}
    <rect x="-16" y="-19" width="29" height="9" rx="1" fill="#b9ab92" transform="rotate(-4)"/>
    <rect x="-13" y="-17.5" width="23" height="6" rx=".8" fill="none" stroke="#7a1018" stroke-opacity=".7" stroke-width=".8" transform="rotate(-4)"/>
    <rect x="-23" y="-15" width="46" height="30" rx="2.5" fill="url(#${id}-bone)" stroke="#7d705c" stroke-width=".8"/>
    <path d="M-23 -14 L0 3 L23 -14" fill="none" stroke="#8d7f6a" stroke-width=".9"/>
    <path d="M-22 14.5 L-6 2 M22 14.5 L6 2" fill="none" stroke="#a89a82" stroke-width=".6"/>
    <circle cx="0" cy="2.5" r="4.8" fill="#a50f1c" stroke="#5a0710" stroke-width=".8"/>
    <circle cx="-1.2" cy="1.3" r="1.4" fill="#ff8a8a" opacity=".55"/>`;
}

function artSvg(id) {
  let grain = '';
  for (let k = 0; k < 9; k++) {
    const y = 136 + k * 10.5;
    grain += `<path d="M0 ${y} C 80 ${y - 3 + (k % 3)} 160 ${y + 4} 240 ${y + 1} S 330 ${y - 3} 358 ${y + 2}" fill="none" stroke="#000" stroke-opacity="${k % 2 ? 0.22 : 0.14}" stroke-width="${k % 3 ? 0.8 : 1.4}"/>`;
  }
  let ticks = '';
  for (let k = 1; k < 10; k++) ticks += `<line x1="${X0 + k * 28}" x2="${X0 + k * 28}" y1="${EY + 12}" y2="${EY + 15}" stroke="#ece3d3" stroke-opacity=".16" stroke-width="1"/>`;
  return `<svg class="grd-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <pattern id="${id}-blocks" width="64" height="36" patternUnits="userSpaceOnUse">
        <rect width="64" height="36" fill="#1a1314"/>
        <rect x="1" y="1" width="30" height="16" fill="#211819"/><rect x="33" y="1" width="30" height="16" fill="#1e1617"/>
        <rect x="-15" y="19" width="30" height="16" fill="#1d1516"/><rect x="17" y="19" width="30" height="16" fill="#221919"/><rect x="49" y="19" width="30" height="16" fill="#1d1516"/>
        <path d="M0 17.5H64M0 35.5H64M32 0V18M16 18V36M48 18V36" stroke="#0a0707" stroke-width="2"/>
      </pattern>
      <pattern id="${id}-mesh" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H9M0 0V9" stroke="#ece3d3" stroke-opacity=".13" stroke-width=".7"/></pattern>
      <linearGradient id="${id}-wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a1418"/><stop offset=".12" stop-color="#3f0c10"/><stop offset=".7" stop-color="#2a0709"/><stop offset="1" stop-color="#140304"/></linearGradient>
      <linearGradient id="${id}-felt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c0606"/><stop offset=".5" stop-color="#1c0a0c"/><stop offset="1" stop-color="#2a0d10"/></linearGradient>
      <linearGradient id="${id}-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d8d4ce"/><stop offset=".45" stop-color="#6d6965"/><stop offset=".6" stop-color="#3e3a37"/><stop offset="1" stop-color="#a9a49d"/></linearGradient>
      <linearGradient id="${id}-bone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6efe2"/><stop offset=".6" stop-color="#e4d9c4"/><stop offset="1" stop-color="#c8b99f"/></linearGradient>
      <radialGradient id="${id}-room" cx="50%" cy="20%" r="80%"><stop offset="0" stop-color="#3a0a0f" stop-opacity=".55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-inside" cx="50%" cy="55%" r="70%"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".55"/><stop offset=".6" stop-color="#7a0a14" stop-opacity=".35"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".45"/><stop offset="1" stop-color="#ff3b4a" stop-opacity="0"/></linearGradient>
      <radialGradient id="${id}-vig" cx="50%" cy="48%" r="75%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".72"/></radialGradient>
      <filter id="${id}-glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4"/></filter>
      <filter id="${id}-soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.5"/></filter>
    </defs>
    <rect width="${W}" height="132" fill="url(#${id}-blocks)"/>
    <rect y="100" width="${W}" height="32" fill="#3d090e" opacity=".55"/>
    <rect y="99" width="${W}" height="2" fill="#d4142a" opacity=".35"/>
    <rect width="${W}" height="132" fill="url(#${id}-room)"/>
    <text class="grd__stencil" x="22" y="58">${esc(GUARD_UI.room)}</text>
    <text class="grd__stencil grd__stencil--s" x="22" y="74">${esc(GUARD_UI.rule)}</text>

    <polygon class="grd__beam" points="214,96 314,96 352,214 168,214" fill="url(#${id}-beam)"/>
    <g class="grd__window">
      <rect x="206" y="10" width="116" height="88" rx="4" fill="url(#${id}-chrome)"/>
      <rect x="212" y="16" width="104" height="76" rx="2" fill="#07080a"/>
      <rect class="grd__inside" x="212" y="16" width="104" height="76" fill="url(#${id}-inside)"/>
      <g class="grd__guard">${use('police-officer-head', 238, 22, 52)}</g>
      <rect x="212" y="16" width="104" height="76" fill="url(#${id}-mesh)"/>
      <path d="M214 18 L250 18 L214 50 Z" fill="#fff" opacity=".05"/>
      <rect x="200" y="96" width="128" height="6" rx="1.5" fill="url(#${id}-chrome)"/>
    </g>
    <g class="grd__eyeset" transform="translate(176 52)">
      <circle class="grd__eyeglow" r="24" fill="#ff3b4a" filter="url(#${id}-glow)"/>
      <circle r="19" fill="#120708" stroke="url(#${id}-chrome)" stroke-width="3"/>
      <g class="grd__eye">${use('all-seeing-eye', -13, -13, 26)}</g>
      <path class="grd__lid" d="M-11 1 Q0 6 11 1" fill="none" stroke="#6d6965" stroke-width="1.6" stroke-linecap="round"/>
    </g>
    <g class="grd__keys" transform="translate(334 100)">
      <line x1="0" y1="-4" x2="0" y2="2" stroke="#6d6965" stroke-width="1.4"/>
      <g class="grd__keyring"><circle cy="6" r="4" fill="none" stroke="#a9a49d" stroke-width="1.3"/>${use('key', -9, 7, 18, ' class="grd__key"')}</g>
    </g>

    <polygon points="0,128 ${W},128 ${W},${H} 0,${H}" fill="url(#${id}-wood)"/>
    ${grain}
    <rect y="126" width="${W}" height="3" fill="#7a1a20" opacity=".8"/>
    <rect x="22" y="${EY - 19}" width="314" height="38" rx="19" fill="url(#${id}-felt)" stroke="#000" stroke-opacity=".6"/>
    <rect x="22" y="${EY - 19}" width="314" height="38" rx="19" fill="none" stroke="#ff8c8c" stroke-opacity=".1" transform="translate(0 1)"/>
    ${ticks}
    <rect class="grd__trail" data-trail x="${X0}" y="${EY - 1.5}" width="0" height="3" rx="1.5" fill="#ff3b4a"/>
    <g transform="translate(${X0 + GUARD.track} ${EY})">
      <circle class="grd__handglow" r="30" fill="#ff3b4a" filter="url(#${id}-glow)"/>
      <circle r="24" fill="#ece3d3" fill-opacity=".06" stroke="#ece3d3" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="3 3"/>
      <g class="grd__hand">${use('shaking-hands', -17, -17, 34)}</g>
    </g>
    <text class="grd__tiny" x="${X0}" y="${EY + 32}" text-anchor="middle">${esc(GUARD_UI.you)}</text>
    <text class="grd__tiny" x="${X0 + GUARD.track}" y="${EY + 38}" text-anchor="middle">${esc(GUARD_UI.visitor)}</text>
    <g class="grd__env" data-env transform="translate(${X0} ${EY})">${envelope(id)}</g>
    <text class="grd__freeze" x="${W / 2}" y="146" text-anchor="middle">${esc(GUARD_UI.freeze)}</text>
    <rect width="${W}" height="${H}" fill="url(#${id}-vig)" pointer-events="none"/>
    <text class="grd__hud" x="16" y="${H - 10}">${esc(GUARD_UI.room)}</text>
    <text class="grd__hud grd__hud--r" x="${W - 16}" y="${H - 10}" text-anchor="end" data-state></text>
    <rect class="grd__flash" width="${W}" height="${H}" fill="#ff3b4a"/>
    <g data-fx></g>
  </svg>`;
}

const padHtml = (id, hint) => `<div class="grd-pad">
    <span class="stage__hint">${hint}</span>
    <div class="grd-lamp" data-lamp><i aria-hidden="true"></i><b data-lamp-text>${esc(GUARD_UI.away)}</b></div>
    <span class="grd-slide" aria-hidden="true">
      <span class="grd-slide__cap"><b data-slide-word>${esc(GUARD_UI.hold)}</b><em data-slide-sub>${esc(GUARD_UI.holdSub)}</em></span>
      <span class="grd-slide__chev"><svg viewBox="0 0 54 24"><path d="M3 3l9 9-9 9M21 3l9 9-9 9M39 3l9 9-9 9"/></svg></span>
    </span>
    <div class="grd-rail" data-rail>
      <span class="grd-rail__fill" data-fill></span>
      <span class="grd-rail__hand"><svg class="icon" aria-hidden="true"><use href="${SPRITE}#gi-shaking-hands"></use></svg></span>
      <span class="grd-rail__env" data-handle><svg viewBox="-27 -23 54 46" aria-hidden="true"><defs><linearGradient id="${id}-bone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6efe2"/><stop offset=".6" stop-color="#e4d9c4"/><stop offset="1" stop-color="#c8b99f"/></linearGradient></defs>${envelope(id, { shadow: false })}</svg></span>
    </div>
    <span class="grd-pad__keys">${esc(GUARD_UI.keys)}</span>
  </div>`;

export default function mount(el, params, api) {
  const id = `grd${++uid}`;
  const track = params.track ?? GUARD.track;
  const speed = params.speed ?? GUARD.speed;
  const tellMs = params.tellMs ?? GUARD.tellMs;
  const graceMs = params.graceMs ?? GUARD.graceMs;
  const practice = !!params.practice;
  const watches = Array.isArray(params.watches) ? params.watches : [];

  el.innerHTML = artSvg(id);
  api.thumb.innerHTML = padHtml(`${id}p`, esc(api.hint || GUARD_UI.hint));
  const art = el.querySelector('svg');
  const envEl = art.querySelector('[data-env]');
  const trail = art.querySelector('[data-trail]');
  const stateEl = art.querySelector('[data-state]');
  const fx = art.querySelector('[data-fx]');
  const pad = api.thumb.querySelector('.grd-pad');
  const lampText = api.thumb.querySelector('[data-lamp-text]');
  const rail = api.thumb.querySelector('[data-rail]');
  const slideWord = api.thumb.querySelector('[data-slide-word]');
  const slideSub = api.thumb.querySelector('[data-slide-sub]');

  const path = []; // [[t, x], …]: the inputs
  let x = 0; // the envelope (0 … track)
  let last = { t: 0, x: 0 }; // the last sample (GO at the start line, implicitly)
  let lastFrame = null; // the last frame's time
  let moving = false;
  let stopOwed = false; // it stopped and the stop is not in the path yet
  let holding = false; // a finger on the stage, or Space / Enter (the stage's press and release)
  let keyHold = false; // → on a desk
  let over = false;
  let mode = '';
  let told = -1; // the watch whose keys have jingled
  let nudgeAt = -1e9;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  function push(t, px) {
    const p = [Math.round(t), Math.round(px * 100) / 100];
    if (p[0] - last.t < GUARD.minGapMs || path.length >= GUARD.maxSamples - 1) return false;
    path.push(p);
    last = { t: p[0], x: p[1] };
    return true;
  }

  function setMode(m, text) {
    if (m === mode) return;
    mode = m;
    art.dataset.mode = m;
    pad.dataset.mode = m;
    lampText.textContent = text;
    stateEl.textContent = text;
    // The plate says what the thumb should do: hold to slide, or let go while he looks.
    const watching = m === 'watch';
    slideWord.textContent = watching ? GUARD_UI.letGo : GUARD_UI.hold;
    slideSub.textContent = watching ? GUARD_UI.letGoSub : GUARD_UI.holdSub;
  }

  function draw() {
    envEl.setAttribute('transform', `translate(${(X0 + x).toFixed(2)} ${EY})`);
    trail.setAttribute('width', Math.max(0, x).toFixed(2));
    rail.style.setProperty('--p', (x / track).toFixed(4));
  }

  function sparks(cx, cy, k = 7) {
    let html = '';
    for (let i = 0; i < k; i++) {
      const a = (360 / k) * i + Math.random() * 24;
      html += `<g transform="translate(${cx} ${cy}) rotate(${a.toFixed(0)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(22 + Math.random() * 18).toFixed(0)}px;animation-delay:${i * 12}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function flash(cls, ms = 600) {
    art.classList.remove(cls);
    void art.getBoundingClientRect();
    art.classList.add(cls);
    later(() => art.classList.remove(cls), ms);
  }

  // ── the outcome, as the shared rule sees the path so far ──
  function check(t) {
    if (over || practice) return;
    const c = caughtAt(params, path, t);
    if (c === null) return;
    over = true;
    holding = false;
    keyHold = false;
    setMode('caught', GUARD_UI.caught);
    art.classList.add('is-caught');
    flash('is-flash', 700);
    api.shake();
    api.vibrate(80);
    api.pip(0, 'miss');
    api.say(GUARD_UI.caught);
    later(() => api.done(), 420);
  }
  function slipped() {
    over = true;
    holding = false;
    keyHold = false;
    setMode('slipped', GUARD_UI.slipped);
    art.classList.add('is-slipped');
    sparks(X0 + track, EY, 8);
    api.vibrate(30);
    api.pip(0, 'perfect');
    api.say(GUARD_UI.slipped);
    later(() => api.done(), 480);
  }

  // ── input: hold anywhere on the stage (the stage's press and release, fingers and Space / Enter), or → ──
  function hold(on) {
    if (on && over) return;
    const was = holding || keyHold;
    if (on) holding = true;
    else holding = false;
    const now = holding || keyHold;
    pad.classList.toggle('is-holding', now);
    if (now && !was) api.vibrate(8);
  }
  const keyOk = (e) => e.key === 'ArrowRight' && !e.ctrlKey && !e.metaKey && !e.altKey
    && !(e.target?.closest?.('button, a, input, textarea, select') && !e.target.closest('.stage__thumb'));
  const onKeyDown = (e) => {
    if (!keyOk(e)) return;
    e.preventDefault();
    if (!over) keyHold = true;
    pad.classList.toggle('is-holding', holding || keyHold);
  };
  const onKeyUp = (e) => {
    if (e.key !== 'ArrowRight') return;
    keyHold = false;
    pad.classList.toggle('is-holding', holding);
  };
  const letGo = () => { keyHold = false; pad.classList.toggle('is-holding', holding); };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', letGo);

  function frame(t) {
    if (t < 0) {
      setMode('away', GUARD_UI.away);
      draw();
      return;
    }
    // what the guard is doing
    const w = watchAt(params, t);
    const nw = w ? null : nextWatch(params, t);
    if (!over) {
      if (w) setMode('watch', practice ? GUARD_UI.still : GUARD_UI.freeze);
      else if (nw && nw.a - t <= tellMs) setMode('tell', GUARD_UI.tell);
      else setMode('away', GUARD_UI.away);
      const k = nw ? watches.indexOf(nw) : -1;
      if (nw && nw.a - t <= tellMs && told !== k) {
        told = k;
        for (let i = 0; i < 3; i++) api.sfx('key', { delay: i * 0.09, gain: 0.8 });
        flash('is-jingle', 520);
      }
      if (w && art.dataset.watchFor !== String(w.a)) {
        art.dataset.watchFor = String(w.a);
        api.vibrate(15);
      }
    }
    const dt = lastFrame == null ? 0 : Math.max(0, t - lastFrame);
    const prevFrame = lastFrame;
    lastFrame = t;
    // Held: the felt's pace; let go: dead still.
    let want = holding || keyHold ? Infinity : 0;
    if (over || t > (params.limitMs ?? GUARD.limitMs)) want = 0;
    if (practice && w && w.a + graceMs <= t && want > 0) {
      // the practice guard only glares: the envelope stays put, and the stage says why
      want = 0;
      if (t - nudgeAt > 900) { nudgeAt = t; flash('is-nudge', 500); api.say(GUARD_UI.seen); }
    }
    const allowed = speed * dt;
    const step = Math.max(-allowed, Math.min(allowed, want));
    const nx = Math.max(0, Math.min(track, x + step));
    if (Math.abs(nx - x) > 1e-6) {
      // Starting again after a rest: the path stays flat until the frame before the move.
      if (!moving && prevFrame != null && prevFrame - last.t >= GUARD.minGapMs) push(prevFrame, x);
      moving = true;
      stopOwed = false;
      x = nx;
      art.classList.add('is-moving');
      pad.classList.add('is-moving');
      if (t - last.t >= SAMPLE_MS || x >= track) push(t, x);
    } else if (moving) {
      moving = false;
      stopOwed = true;
      art.classList.remove('is-moving');
      pad.classList.remove('is-moving');
    }
    if (stopOwed && Math.abs(last.x - x) > 1e-6 && push(t, x)) stopOwed = false;
    else if (stopOwed && Math.abs(last.x - x) <= 1e-6) stopOwed = false;
    // at the hand: once the arrival is in the path, it slipped (unless he saw it on the way)
    if (!over && x >= track && last.x >= track) {
      check(t);
      if (!over) slipped();
    } else if (!over && path.length && watches.some((v) => v.a + graceMs <= t)) check(t);
    draw();
  }

  setMode('away', GUARD_UI.away);
  draw();
  return {
    slots: 1,
    holdAcrossGo: true, // a thumb (or Space) held through GO slides from GO, and no "Too early" for a thumb resting there
    press() { hold(true); },
    release() { hold(false); },
    inputs(t) {
      // The round ended mid-slide: the last stretch goes in, when the gap allows.
      if (!over && Math.abs(last.x - x) > 1e-6) push(Math.max(t, last.t + GUARD.minGapMs), x);
      return { path: path.map((p) => p.slice()) };
    },
    frame,
    end() {
      over = true;
      holding = false;
      keyHold = false;
      pad.classList.remove('is-holding', 'is-moving');
    },
    destroy() {
      for (const t of timers) clearTimeout(t);
      timers.clear();
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', letGo);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
