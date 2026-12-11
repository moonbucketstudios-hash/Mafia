// WHACK on the stage (PLAN §3.2, Snitch in the Window): a tenement front at night, six lit windows in a 3×2 grid. A
// hooded figure rises behind one of them five times; tap that window while he shows (the window itself, its key on the
// pad in the thumb zone, or the number keys 1-6). A hit flashes the window white-hot, throws sparks, knocks (and buzzes
// the phone while sound is on); he ducks and the blind snaps down. A tap on an empty window costs −0.5: it flashes red
// and the stage shakes. When and where he shows comes from the shared engine (params.pops, popAt), the same params the
// server grades with; the page pre-grades each tap by the same rule (the first tap on his window while he shows, or
// within the grace after he ducks).
//
// params (shared/play/whack.js gen): { windows, cols, limitMs, graceMs, wild, practice, reduced, pops: [{ w, at, ms }] }.
// mount(el, params, api) → { slots, inputs(t), frame(t), press(t), end(t), destroy() }; api is the stage's.
import { WHACK } from '/shared/play/whack.js';
import { esc } from '../../util.js';
import { eventAge } from '../../gesture.js';

const W = 358;
const H = 230;
// A window: its frame at (x, y), the glass inside it.
const FW = 100;
const FH = 78;
const COLS = [15, 129, 243];
const ROWS = [24, 116];
const GX = 6; // glass inset
const GY = 5;
const GW = FW - GX * 2;
const GH = FH - 15;
const DROP = 66; // how far below the sill he hides
const RISE_MS = 90;
const DUCK_MS = 110;
let uid = 0;

const winXY = (w) => [COLS[w % 3], ROWS[Math.floor(w / 3)]];
const ease = (k) => 1 - (1 - k) ** 3;
const clamp01 = (k) => Math.min(1, Math.max(0, k));

/** The hooded figure, in the glass's own box (GW × GH): a peaked hood, a dark face, a hint of shoulders. */
function figure(id) {
  const cx = GW / 2;
  return `<path d="M${cx - 38} ${GH + 2} C${cx - 36} ${GH - 13} ${cx - 25} ${GH - 18} ${cx - 15} ${GH - 21} L${cx + 15} ${GH - 21} C${cx + 25} ${GH - 18} ${cx + 36} ${GH - 13} ${cx + 38} ${GH + 2} Z" fill="#050303"/>
    <path d="M${cx - 19} ${GH - 14} L${cx - 19} ${GH - 34} C${cx - 19} ${GH - 50} ${cx - 10} ${GH - 58} ${cx + 1} ${GH - 61} C${cx + 12} ${GH - 57} ${cx + 19} ${GH - 49} ${cx + 19} ${GH - 34} L${cx + 19} ${GH - 14} Z" fill="#060404"/>
    <path d="M${cx - 19} ${GH - 30} C${cx - 19} ${GH - 50} ${cx - 10} ${GH - 58} ${cx + 1} ${GH - 61}" fill="none" stroke="url(#${id}-rim)" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M${cx - 37} ${GH - 2} C${cx - 34} ${GH - 13} ${cx - 25} ${GH - 17} ${cx - 15} ${GH - 20}" fill="none" stroke="#ff3b4a" stroke-opacity=".38" stroke-width="1.2" stroke-linecap="round"/>
    <ellipse cx="${cx}" cy="${GH - 36}" rx="10.5" ry="13" fill="#000"/>
    <g class="whk__eyes"><circle cx="${cx - 4.2}" cy="${GH - 38}" r="1.25" fill="#ffd9d2"/><circle cx="${cx + 4.2}" cy="${GH - 38}" r="1.25" fill="#ffd9d2"/></g>`;
}

function windowSvg(id, w) {
  const [x, y] = winXY(w);
  // Each room is lit a little differently, and the blinds hang at different heights.
  const blind = [14, 9, 18, 11, 16, 8][w];
  const warm = ['#6b1a14', '#4e130f', '#5d1a12', '#541410', '#6f1d15', '#47100c'][w];
  return `<g class="whk__win" data-w="${w}" transform="translate(${x} ${y})">
      <rect x="-5" y="-8" width="${FW + 10}" height="9" rx="1" fill="url(#${id}-stone)"/>
      <path d="M${FW / 2 - 7} -8 L${FW / 2 + 7} -8 L${FW / 2 + 5} 1 L${FW / 2 - 5} 1 Z" fill="#5b4c45"/>
      <rect width="${FW}" height="${FH}" fill="#0a0707" stroke="#3b2e2a" stroke-width="1.2"/>
      <g transform="translate(${GX} ${GY})">
        <svg width="${GW}" height="${GH}" viewBox="0 0 ${GW} ${GH}" overflow="hidden">
          <rect width="${GW}" height="${GH}" fill="${warm}"/>
          <rect width="${GW}" height="${GH}" fill="url(#${id}-room)"/>
          <rect class="whk__lamp" width="${GW}" height="${GH}" fill="url(#${id}-lamp)"/>
          <g class="whk__fig" data-fig transform="translate(0 ${DROP})">${figure(id)}</g>
          <rect class="whk__blind" data-blind="${blind}" width="${GW}" height="${blind}" fill="url(#${id}-blind)"/>
          <rect class="whk__flash" width="${GW}" height="${GH}" fill="#fff6f2"/>
          <rect class="whk__bad" width="${GW}" height="${GH}" fill="#ff3b4a"/>
        </svg>
        <line x1="0" x2="${GW}" y1="${GH * 0.52}" y2="${GH * 0.52}" stroke="#120c0b" stroke-width="3.2"/>
        <line x1="${GW / 2}" x2="${GW / 2}" y1="0" y2="${GH}" stroke="#120c0b" stroke-width="2.4"/>
        <path d="M6 ${GH - 6} L${GW * 0.42} 6" stroke="#fff" stroke-opacity=".07" stroke-width="5" stroke-linecap="round"/>
        <rect width="${GW}" height="${GH}" fill="none" stroke="#000" stroke-opacity=".6" stroke-width="1.4"/>
      </g>
      <rect x="-6" y="${FH - 6}" width="${FW + 12}" height="8" rx="1" fill="url(#${id}-stone)"/>
      <rect x="-6" y="${FH + 1}" width="${FW + 12}" height="2" fill="#000" opacity=".55"/>
      <text class="whk__num" x="${FW / 2}" y="${FH + 0.5}" text-anchor="middle">${w + 1}</text>
      <rect class="whk__hot" x="-8" y="-10" width="${FW + 16}" height="${FH + 16}" fill="transparent"/>
    </g>`;
}

function streetSvg(id) {
  // Brick courses across the whole front, darker towards the street, and a stoop light at the foot.
  let bricks = '';
  for (let r = 0; r < 24; r++) {
    const y = r * 9.6;
    bricks += `<line x1="0" x2="${W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#000" stroke-opacity=".38" stroke-width=".8"/>`;
    for (let c = (r % 2) * 11; c < W; c += 22) bricks += `<line x1="${c}" x2="${c}" y1="${y.toFixed(1)}" y2="${(y + 9.6).toFixed(1)}" stroke="#000" stroke-opacity=".28" stroke-width=".8"/>`;
  }
  return `<rect width="${W}" height="${H}" fill="url(#${id}-brick)"/>
    <g>${bricks}</g>
    <rect width="${W}" height="${H}" fill="url(#${id}-dark)"/>
    <ellipse cx="179" cy="232" rx="170" ry="30" fill="#d4142a" opacity=".16" filter="url(#${id}-soft)"/>
    <rect x="0" y="${H - 22}" width="${W}" height="22" fill="url(#${id}-ledge)"/>
    <line x1="0" x2="${W}" y1="${H - 22}" y2="${H - 22}" stroke="#ff3b4a" stroke-opacity=".25"/>
    <path d="M150 ${H} L150 ${H - 14} Q179 ${H - 26} 208 ${H - 14} L208 ${H} Z" fill="#070505" stroke="#3b2e2a"/>
    <circle cx="179" cy="${H - 18}" r="2.2" fill="#ffd9d2"/><circle cx="179" cy="${H - 18}" r="9" fill="#ff3b4a" opacity=".22" filter="url(#${id}-soft)"/>`;
}

function stageSvg(id, n) {
  let wins = '';
  for (let w = 0; w < n; w++) wins += windowSvg(id, w);
  return `<svg class="whk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-brick" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1210"/><stop offset=".6" stop-color="#1d0d0b"/><stop offset="1" stop-color="#0d0606"/></linearGradient>
      <radialGradient id="${id}-dark" cx="50%" cy="35%" r="75%"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".7"/></radialGradient>
      <linearGradient id="${id}-stone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6d5d55"/><stop offset=".45" stop-color="#433732"/><stop offset="1" stop-color="#211a18"/></linearGradient>
      <linearGradient id="${id}-ledge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1a1010"/><stop offset="1" stop-color="#050303"/></linearGradient>
      <radialGradient id="${id}-room" cx="50%" cy="20%" r="85%"><stop offset="0" stop-color="#ffb08a" stop-opacity=".22"/><stop offset=".55" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
      <radialGradient id="${id}-lamp" cx="50%" cy="55%" r="60%"><stop offset="0" stop-color="#ffd9c0" stop-opacity=".55"/><stop offset=".5" stop-color="#ff6a4a" stop-opacity=".2"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <linearGradient id="${id}-blind" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1411"/><stop offset=".85" stop-color="#3a1c17"/><stop offset="1" stop-color="#14090a"/></linearGradient>
      <linearGradient id="${id}-rim" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff3b4a" stop-opacity=".1"/><stop offset="1" stop-color="#ff8c7a" stop-opacity=".75"/></linearGradient>
      <filter id="${id}-soft" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
    </defs>
    ${streetSvg(id)}
    <text class="whk__hud" x="16" y="15" data-hud-left></text>
    <text class="whk__hud whk__hud--r" x="${W - 16}" y="15" text-anchor="end">Empty window −${esc(String(WHACK.wild))}</text>
    ${wins}
    <g data-fx></g>
  </svg>`;
}

const padHtml = (hint, n) => `<div class="whk-pad" data-sfx="off">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="whk-pad__grid">${Array.from({ length: n }, (_, w) => `<span class="whk-pad__key" data-w="${w}"><b>${w + 1}</b></span>`).join('')}<span class="ghost-finger" aria-hidden="true"></span></span>
    <span class="whk-pad__keys">Tap his window · keys 1-6</span>
  </div>`;

export default function mount(el, params, api) {
  const id = `whk${++uid}`;
  const pops = Array.isArray(params.pops) ? params.pops : [];
  const n = pops.length;
  const nWin = params.windows || WHACK.windows;
  const grace = params.graceMs ?? WHACK.graceMs;
  const limit = params.limitMs ?? api.limit;
  const minGap = Math.max(1, api.engine?.minGapMs || WHACK.minGapMs);
  const maxTaps = api.engine?.maxInputs || WHACK.maxInputs;
  const reduced = !!api.reduced;

  el.innerHTML = stageSvg(id, nWin);
  api.thumb.innerHTML = padHtml(api.hint || 'Tap the window he shows in', nWin);
  const svg = el.querySelector('svg');
  const fx = svg.querySelector('[data-fx]');
  const hud = svg.querySelector('[data-hud-left]');
  const wins = [...svg.querySelectorAll('.whk__win')];
  const figs = wins.map((g) => g.querySelector('[data-fig]'));
  const blinds = wins.map((g) => g.querySelector('[data-blind]'));
  const keys = [...api.thumb.querySelectorAll('.whk-pad__key')];
  const ghost = api.thumb.querySelector('.ghost-finger');

  const hits = []; // { w, at } as sent
  const hitAt = pops.map(() => null); // when each pop was hit (ms), or null
  const resolved = pops.map(() => false);
  let spooked = 0;
  let over = false;
  let aim = null; // the window a pointer just went down on (the stage's press follows it)
  let aimTimer = 0;
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  const snapUntil = new Array(nWin).fill(-1); // the blind is down until then (ms)

  const setHud = () => { hud.textContent = `Spooked ${spooked} of ${n}`; };
  setHud();

  // ── juice ──
  function centre(w) {
    const [x, y] = winXY(w);
    return [x + FW / 2, y + FH / 2];
  }
  function flash(w, cls) {
    const g = wins[w];
    if (!g) return;
    g.classList.remove('is-hit', 'is-bad');
    void g.getBoundingClientRect();
    g.classList.add(cls);
  }
  function sparks(w) {
    const [x, y] = centre(w);
    let html = '';
    for (let k = 0; k < 7; k++) {
      const a = -90 + (k - 3) * 30 + (Math.random() * 14 - 7);
      html += `<g transform="translate(${x.toFixed(1)} ${(y - 6).toFixed(1)}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(26 + Math.random() * 24).toFixed(0)}px;animation-delay:${k * 10}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(w, word, tone) {
    const [x, y] = winXY(w);
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `whk__call is-${tone}`);
    t.setAttribute('x', (x + FW / 2).toFixed(1));
    t.setAttribute('y', (y + FH / 2 + 6).toFixed(1));
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 950);
  }
  function keyFlash(w, cls) {
    const k = keys[w];
    if (!k) return;
    k.classList.remove('is-hit', 'is-bad');
    void k.offsetWidth;
    k.classList.add(cls);
    later(() => k.classList.remove(cls), 320);
  }

  // ── drawing ──
  /** How far up he is in window w at t (0 hidden … 1 full), and whether he is up at all. */
  function riseOf(k, t) {
    const p = pops[k];
    if (t < p.at) return 0;
    if (hitAt[k] != null) return 1 - clamp01((t - hitAt[k]) / (DUCK_MS * 0.8));
    const up = clamp01((t - p.at) / RISE_MS);
    const down = clamp01((t - (p.at + p.ms - DUCK_MS * 0.4)) / DUCK_MS);
    return reduced ? (up > 0 && down < 1 ? 1 : 0) : ease(up) * (1 - down * down);
  }
  function draw(t, demo = null) {
    const lift = new Array(nWin).fill(0);
    if (demo) lift[demo.w] = demo.k;
    else for (let k = 0; k < n; k++) lift[pops[k].w] = Math.max(lift[pops[k].w], riseOf(k, t));
    for (let w = 0; w < nWin; w++) {
      const k = lift[w];
      if (reduced) {
        figs[w].setAttribute('transform', 'translate(0 0)');
        figs[w].style.opacity = k > 0.5 ? '1' : '0';
      } else {
        figs[w].setAttribute('transform', `translate(0 ${((1 - k) * DROP).toFixed(1)})`);
      }
      wins[w].classList.toggle('is-up', k > 0.35);
      keys[w]?.classList.toggle('is-up', k > 0.35);
      const base = Number(blinds[w].getAttribute('data-blind'));
      const snapped = t < snapUntil[w];
      blinds[w].setAttribute('height', String(snapped ? GH : base));
    }
  }

  // ── the practice demo: before GO he shows in a window and a ghost finger taps it ──
  const demo = api.practice && api.lead >= 900 && n ? { w: pops[0].w === 0 ? 4 : 0, from: 250, to: Math.min(api.lead - 200, 950) } : null;
  let demoDone = false;

  function frame(t) {
    if (t < 0) {
      if (!demo) { draw(-1, { w: 0, k: 0 }); return; }
      const tau = t + api.lead;
      const k = tau < demo.from ? 0 : tau < demo.to ? ease(clamp01((tau - demo.from) / RISE_MS)) : 1 - clamp01((tau - demo.to) / DUCK_MS);
      draw(t, { w: demo.w, k });
      if (!demoDone && tau >= demo.from + 260) {
        demoDone = true;
        ghost.classList.add('is-tap');
        later(() => ghost.classList.remove('is-tap'), 380);
        flash(demo.w, 'is-hit');
        sparks(demo.w);
        callout(demo.w, 'Like that', 'perfect');
      }
      return;
    }
    draw(t);
    // A pop that has gone unhit is a miss.
    for (let k = 0; k < n; k++) {
      if (resolved[k] || t <= pops[k].at + pops[k].ms + grace) continue;
      resolved[k] = true;
      api.pip(k, 'miss');
    }
    if (!over && resolved.every(Boolean) && t >= pops[n - 1].at) {
      over = true;
      later(() => api.done(), 260);
    }
  }

  /** A tap on window w at t: the first unhit pop showing there (grace included) is a hit; anything else is wild. */
  function tap(w, t) {
    if (over || t < 0 || t > limit || hits.length >= maxTaps) return;
    if (hits.length && t - hits[hits.length - 1].at < minGap) return; // a bounce, not a second tap
    hits.push({ w, at: Math.round(t) });
    const k = pops.findIndex((p, i) => hitAt[i] == null && p.w === w && t >= p.at && t <= p.at + p.ms + grace);
    if (k >= 0) {
      hitAt[k] = t;
      resolved[k] = true;
      spooked += 1;
      setHud();
      snapUntil[w] = t + 520;
      api.pip(k, 'perfect');
      api.sfx('knock');
      api.vibrate(20);
      flash(w, 'is-hit');
      keyFlash(w, 'is-hit');
      sparks(w);
      callout(w, spooked === n ? 'Spooked!' : 'Spooked', 'perfect');
      api.say('Spooked');
    } else {
      api.sfx('deny');
      flash(w, 'is-bad');
      keyFlash(w, 'is-bad');
      callout(w, `Empty −${WHACK.wild}`, 'miss');
      api.shake();
      api.say('Empty window');
    }
  }

  // Which window a pointer went down on: the window itself on the stage, or its key on the pad. The stage's own
  // capture (on an ancestor) follows with press(t), which takes it.
  const onAim = (e) => {
    const hit = e.target?.closest?.('[data-w]');
    aim = hit ? Number(hit.getAttribute('data-w')) : null;
    clearTimeout(aimTimer);
    aimTimer = setTimeout(() => { aim = null; }, 0);
  };
  el.addEventListener('pointerdown', onAim);
  api.thumb.addEventListener('pointerdown', onAim);
  // The number keys 1-6 (the stage itself only takes Space and Enter).
  const onKey = (e) => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const d = Number(e.key);
    if (!Number.isInteger(d) || d < 1 || d > nWin || e.key.length !== 1) return;
    e.preventDefault();
    tap(d - 1, api.now() - eventAge(e));
  };
  document.addEventListener('keydown', onKey);

  draw(-1);

  return {
    slots: n,
    inputs: () => ({ hits: hits.map((h) => ({ w: h.w, at: h.at })) }),
    frame,
    /** The stage's press: a pointer that went down on a window (or its key) taps it; Space or a stray tap does nothing. */
    press(t) {
      if (aim == null) return;
      const w = aim;
      aim = null;
      tap(w, t);
    },
    end() { over = true; },
    destroy() {
      over = true;
      clearTimeout(aimTimer);
      for (const t of timers) clearTimeout(t);
      timers.clear();
      document.removeEventListener('keydown', onKey);
      el.removeEventListener('pointerdown', onAim);
      api.thumb.removeEventListener('pointerdown', onAim);
      el.replaceChildren();
      api.thumb.replaceChildren();
    }
  };
}
