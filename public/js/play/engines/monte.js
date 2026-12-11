// MONTE on the stage (PLAN §3.2, Three-Card Monte): three cards on a fish crate under a street lamp. The red queen
// shows face up, the cards turn, and the dealer's hands swap them (each swap ticks like a carriage return; one card
// rides over, the other under). When the shuffle stops, tap the card the queen is under: the card itself, its key on
// the pad, or the keys 1-3. The pick turns every card over. Under reduced motion the swaps cross-fade instead of
// sliding. Where every card is comes from the shared engine (cardsAt, slotsAfter, queenSlot), the same params the
// server grades with: the game is honest, and the skill is keeping track.
//
// params (shared/play/monte.js gen): { level, start, showMs, flipMs, shuffleEnd, openAt, limitMs, practice, reduced,
// swaps: [{ a, b, at, ms }] }. mount(el, params, api) → { slots, inputs(t), frame(t), press(t), end(t), destroy() }.
import { cardsAt, slotsAfter, queenSlot, MONTE } from '/shared/play/monte.js';
import { esc } from '../../util.js';
import { eventAge } from '../../gesture.js';

const W = 358;
const H = 230;
const CW = 70;
const CH = 98;
const CY = 132; // the cards' centre line
const SLOT_X = [83, 179, 275];
const LIFT_PX = 18;
const REVEAL_MS = 240; // one card turning over
const LEVELS = ['First hand', 'Double', 'Second double'];
let uid = 0;

const xOf = (slot) => SLOT_X[0] + (SLOT_X[2] - SLOT_X[0]) * (slot / 2);
const clamp01 = (k) => Math.min(1, Math.max(0, k));

// ───────────────────────────── the cards, drawn in code ─────────────────────────────
const HEART = 'M0 .85C-.55 .45-1 .1-1-.35C-1-.75-.65-1-.35-1C-.15-1 0-.85 0-.65C0-.85.15-1 .35-1C.65-1 1-.75 1-.35C1 .1.55.45 0 .85Z';
const SPADE = 'M0-.95C.55-.5 1-.15 1 .25C1 .6.7.8.42.8C.22.8.08.7.02.55C.06.75.15.95.35 1.05L-.35 1.05C-.15.95-.06.75-.02.55C-.08.7-.22.8-.42.8C-.7.8-1 .6-1 .25C-1-.15-.55-.5 0-.95Z';
const CLUB = '<circle cx="0" cy="-.45" r=".4"/><circle cx="-.46" cy=".15" r=".4"/><circle cx=".46" cy=".15" r=".4"/><path d="M-.09.1L.09.1L.22 1.02L-.22 1.02Z"/>';
const CROWN = 'M-.95.42L-1.05-.5L-.52-.06L0-.78L.52-.06L1.05-.5L.95.42Z';
const suit = (kind, x, y, s, fill) => (kind === 'club'
  ? `<g transform="translate(${x} ${y}) scale(${s})" fill="${fill}">${CLUB}</g>`
  : `<path d="${kind === 'heart' ? HEART : SPADE}" transform="translate(${x} ${y}) scale(${s})" fill="${fill}"/>`);

function index(rank, kind, color) {
  return `<text class="mnt__idx" x="-${CW / 2 - 7}" y="-${CH / 2 - 17}" fill="${color}">${rank}</text>${suit(kind, -(CW / 2 - 11.5), -(CH / 2 - 25), 4.6, color)}`;
}

function faceSvg(id, card) {
  const red = '#c8102e';
  const ink = '#141010';
  const base = `<rect x="${-CW / 2}" y="${-CH / 2}" width="${CW}" height="${CH}" rx="6" fill="url(#${id}-paper)" stroke="#2b1d18" stroke-width="1"/>
    <rect x="${-CW / 2 + 4}" y="${-CH / 2 + 4}" width="${CW - 8}" height="${CH - 8}" rx="3.5" fill="none" stroke="${card === 0 ? red : ink}" stroke-opacity=".28" stroke-width=".8"/>`;
  if (card === 0) {
    // The red queen: a court frame, a crown over a great heart, and her letter.
    const corner = index('Q', 'heart', red);
    return `${base}
      <rect x="-21" y="-30" width="42" height="60" rx="3" fill="#f7dcd6" stroke="${red}" stroke-opacity=".55" stroke-width="1"/>
      <path d="M-21 0 L21 0" stroke="${red}" stroke-opacity=".25" stroke-width=".8"/>
      <path d="${CROWN}" transform="translate(0 -16) scale(11)" fill="#e0a83a" stroke="#7a1010" stroke-width=".07"/>
      <circle cx="0" cy="-24.5" r="1.6" fill="${red}"/><circle cx="-11.3" cy="-21.5" r="1.3" fill="${red}"/><circle cx="11.3" cy="-21.5" r="1.3" fill="${red}"/>
      ${suit('heart', 0, 6, 15, red)}
      <path d="M-6 -1 Q0 -6 6 -1" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width="1.4" stroke-linecap="round"/>
      <text class="mnt__q" x="0" y="27" text-anchor="middle" fill="${red}">Queen</text>
      ${corner}<g transform="rotate(180)">${corner}</g>`;
  }
  const kind = card === 1 ? 'spade' : 'club';
  const corner = index('J', kind, ink);
  return `${base}${suit(kind, 0, 0, 17, ink)}
    <path d="M-17 -30 L17 -30 M-17 30 L17 30" stroke="${ink}" stroke-opacity=".18" stroke-width=".8"/>
    ${corner}<g transform="rotate(180)">${corner}</g>`;
}

function backSvg(id) {
  return `<rect x="${-CW / 2}" y="${-CH / 2}" width="${CW}" height="${CH}" rx="6" fill="#f1e7da" stroke="#2b1d18" stroke-width="1"/>
    <rect x="${-CW / 2 + 4}" y="${-CH / 2 + 4}" width="${CW - 8}" height="${CH - 8}" rx="3.5" fill="url(#${id}-back)"/>
    <rect x="${-CW / 2 + 4}" y="${-CH / 2 + 4}" width="${CW - 8}" height="${CH - 8}" rx="3.5" fill="url(#${id}-lattice)"/>
    <rect x="${-CW / 2 + 7}" y="${-CH / 2 + 7}" width="${CW - 14}" height="${CH - 14}" rx="2" fill="none" stroke="#ffd9d2" stroke-opacity=".45" stroke-width=".8"/>
    <circle r="11" fill="#3a0408" stroke="#ffd9d2" stroke-opacity=".6" stroke-width="1"/>
    <path d="${SPADE}" transform="scale(5.4)" fill="#ffd9d2" fill-opacity=".8"/>`;
}

function crateSvg(id) {
  let planks = '';
  const ys = [26, 66, 106, 146, 186];
  ys.forEach((y, k) => {
    planks += `<rect x="-4" y="${y}" width="${W + 8}" height="38" fill="url(#${id}-plank${k % 2})"/>
      <path d="M0 ${y + 11 + k * 3} C90 ${y + 6 + k} 170 ${y + 19} ${W} ${y + 9 + k * 2}" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="1"/>
      <path d="M0 ${y + 27 - k} C120 ${y + 31} 240 ${y + 22 + k} ${W} ${y + 29}" fill="none" stroke="#ffb08a" stroke-opacity=".05" stroke-width="1"/>
      <line x1="0" x2="${W}" y1="${y + 38}" y2="${y + 38}" stroke="#000" stroke-opacity=".85" stroke-width="2"/>
      <circle cx="14" cy="${y + 19}" r="2" fill="#160d09" stroke="#6b5a4e" stroke-width=".7"/><circle cx="${W - 14}" cy="${y + 19}" r="2" fill="#160d09" stroke="#6b5a4e" stroke-width=".7"/>`;
  });
  return `<rect width="${W}" height="${H}" fill="#0b0605"/>
    ${planks}
    <text class="mnt__stencil" x="300" y="214" text-anchor="end" transform="rotate(-4 300 214)">Port Carmine Fish Co.</text>
    <text class="mnt__stencil mnt__stencil--sm" x="26" y="58" transform="rotate(3 26 58)">Fragile · This side up</text>
    <rect width="${W}" height="${H}" fill="url(#${id}-lamp)"/>
    <rect width="${W}" height="${H}" fill="url(#${id}-vig)"/>`;
}

function stageSvg(id) {
  const cards = [0, 1, 2].map((c) => `<g class="mnt__card" data-card="${c}">
      <ellipse class="mnt__shadow" cx="0" cy="${CH / 2 - 2}" rx="${CW / 2 + 2}" ry="7" fill="#000" opacity=".55" filter="url(#${id}-blur)"/>
      <g data-flip>
        <g data-face>${faceSvg(id, c)}</g>
        <g data-back>${backSvg(id)}</g>
      </g>
      <rect class="mnt__flash" x="${-CW / 2}" y="${-CH / 2}" width="${CW}" height="${CH}" rx="6" fill="#fff6f2"/>
      <rect class="mnt__glow" x="${-CW / 2 - 3}" y="${-CH / 2 - 3}" width="${CW + 6}" height="${CH + 6}" rx="8" fill="none" stroke="#ff3b4a" stroke-width="2.4"/>
      <rect class="mnt__hot" x="${-CW / 2 - 10}" y="${-CH / 2 - 14}" width="${CW + 20}" height="${CH + 28}" fill="transparent"/>
    </g>`).join('');
  return `<svg class="mnt" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <linearGradient id="${id}-plank0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a2a1b"/><stop offset=".5" stop-color="#3a2015"/><stop offset="1" stop-color="#22130c"/></linearGradient>
      <linearGradient id="${id}-plank1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#43261a"/><stop offset=".5" stop-color="#341c13"/><stop offset="1" stop-color="#1f110b"/></linearGradient>
      <radialGradient id="${id}-lamp" cx="50%" cy="8%" r="80%"><stop offset="0" stop-color="#ffd9c0" stop-opacity=".2"/><stop offset=".45" stop-color="#ff3b4a" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${id}-vig" cx="50%" cy="50%" r="72%"><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".78"/></radialGradient>
      <linearGradient id="${id}-paper" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf5ea"/><stop offset="1" stop-color="#e6dccb"/></linearGradient>
      <linearGradient id="${id}-back" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b0101c"/><stop offset=".55" stop-color="#8a0b14"/><stop offset="1" stop-color="#5a060c"/></linearGradient>
      <pattern id="${id}-lattice" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0 L0 7 M0 0 L7 0" stroke="#ffd9d2" stroke-opacity=".28" stroke-width=".9"/></pattern>
      <filter id="${id}-blur" x="-30%" y="-200%" width="160%" height="500%"><feGaussianBlur stdDeviation="3"/></filter>
    </defs>
    ${crateSvg(id)}
    <text class="mnt__hud" x="16" y="17" data-hud-left></text>
    <text class="mnt__hud mnt__hud--r" x="${W - 16}" y="17" text-anchor="end" data-hud-right></text>
    <g data-cards>${cards}</g>
    <g data-fx></g>
  </svg>`;
}

/**
 * The pad: the hint, a key per place on the crate (its number and where it is), and the keyboard's word. On an upright
 * phone each key carries a card back like the ones on the crate (drawn with the art's own gradient and lattice, `id`),
 * standing as tall as the console lets it (play-tips.css), so the console is the dealer's table under the thumb.
 */
const padHtml = (hint, id) => `<div class="mnt-pad" data-sfx="off">
    <span class="stage__hint">${esc(hint)}</span>
    <span class="mnt-pad__row">${['Left', 'Middle', 'Right'].map((w, s) => `<span class="mnt-pad__key" data-slot="${s}"><svg class="mnt-pad__card" viewBox="${-CW / 2 - 1} ${-CH / 2 - 1} ${CW + 2} ${CH + 2}" aria-hidden="true">${backSvg(id)}</svg><span class="mnt-pad__tag"><b>${s + 1}</b><em>${w}</em></span></span>`).join('')}</span>
    <span class="mnt-pad__keys">Tap her card · keys 1-3</span>
  </div>`;

export default function mount(el, params, api) {
  const id = `mnt${++uid}`;
  const swaps = Array.isArray(params.swaps) ? params.swaps : [];
  const showMs = params.showMs ?? MONTE.showMs;
  const flipMs = params.flipMs ?? MONTE.flipMs;
  const openAt = params.openAt ?? 0;
  const limit = params.limitMs ?? api.limit;
  const reduced = !!api.reduced;
  const queen = queenSlot(params);
  const level = Math.min(2, Math.max(0, Number(params.level) || 0));

  el.innerHTML = stageSvg(id);
  api.thumb.innerHTML = padHtml(api.hint || 'Watch the red queen, then tap her', id);
  const svg = el.querySelector('svg');
  const fx = svg.querySelector('[data-fx]');
  const layer = svg.querySelector('[data-cards]');
  const cards = [...svg.querySelectorAll('.mnt__card')];
  const flips = cards.map((c) => c.querySelector('[data-flip]'));
  const faces = cards.map((c) => c.querySelector('[data-face]'));
  const backs = cards.map((c) => c.querySelector('[data-back]'));
  const keys = [...api.thumb.querySelectorAll('.mnt-pad__key')];
  const hudL = svg.querySelector('[data-hud-left]');
  const hudR = svg.querySelector('[data-hud-right]');
  hudR.textContent = LEVELS[level];

  let pick = null; // { pick, at }
  let revealAt = null; // when the cards turn over (ms), after the pick or at the end
  let over = false;
  let aim = null;
  let aimTimer = 0;
  let lastSwap = -1;
  let phase = '';
  let zOrder = '';
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };

  if (level > 0) api.sfx('sting');

  function setPhase(p, text) {
    if (phase === p) return;
    phase = p;
    hudL.textContent = text;
    svg.classList.toggle('is-open', p === 'open');
    for (const k of keys) k.classList.toggle('is-open', p === 'open');
  }

  // ── juice ──
  function sparks(x, y) {
    let html = '';
    for (let k = 0; k < 8; k++) {
      const a = -90 + (k - 3.5) * 26 + (Math.random() * 12 - 6);
      html += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(5 + Math.random() * 4).toFixed(1)}" y2="0" style="--d:${(28 + Math.random() * 26).toFixed(0)}px;animation-delay:${k * 10}ms"/></g>`;
    }
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.innerHTML = html;
    fx.appendChild(g);
    later(() => g.remove(), 700);
  }
  function callout(x, word, tone) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('class', `mnt__call is-${tone}`);
    t.setAttribute('x', Math.min(W - 56, Math.max(56, x)).toFixed(1));
    t.setAttribute('y', '44');
    t.setAttribute('text-anchor', 'middle');
    t.textContent = word;
    fx.appendChild(t);
    later(() => t.remove(), 1100);
  }
  function mark(card, cls) {
    const c = cards[card];
    c.classList.remove('is-hit', 'is-bad');
    void c.getBoundingClientRect();
    c.classList.add(cls);
  }

  // ── drawing ──
  /** How face-up each card is at t: 1 face up, 0 face down (a turn runs through 0.5, edge on). */
  function faceUp(t) {
    if (revealAt != null && t >= revealAt) {
      // The picked card turns first, the others a beat later.
      return [0, 1, 2].map((c) => {
        const first = pick ? slotsAfter(params)[pick.pick] === c : true;
        return clamp01((t - revealAt - (first ? 0 : 140)) / REVEAL_MS);
      });
    }
    const k = t < showMs ? 1 : 1 - clamp01((t - showMs) / flipMs);
    return [k, k, k];
  }
  function draw(t) {
    const at = t < 0 ? cardsAt(params, 0) : cardsAt(params, t);
    const up = faceUp(Math.max(0, t));
    const pos = at.at.slice();
    const alpha = [1, 1, 1];
    if (reduced && at.swap >= 0) {
      // A cross-fade: the two cards fade out where they were and in where they land.
      const s = swaps[at.swap];
      const p = clamp01((t - s.at) / s.ms);
      const before = slotsAfter(params, at.swap);
      const after = slotsAfter(params, at.swap + 1);
      for (const slot of [s.a, s.b]) {
        const c = (p < 0.5 ? before : after)[slot];
        pos[c] = slot;
        alpha[c] = Math.abs(1 - 2 * p);
      }
    }
    const lift = reduced ? [0, 0, 0] : at.lift;
    const picked = pick ? slotsAfter(params)[pick.pick] : -1;
    for (let c = 0; c < 3; c++) {
      const raise = c === picked && revealAt != null ? -10 : 0;
      const y = CY - lift[c] * LIFT_PX + raise;
      const s = 1 + lift[c] * 0.06;
      cards[c].setAttribute('transform', `translate(${xOf(pos[c]).toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(3)})`);
      cards[c].style.opacity = alpha[c] < 1 ? alpha[c].toFixed(2) : '';
      // A turn: the card narrows to its edge and widens again showing the other side.
      const f = up[c];
      const showFace = f >= 0.5;
      flips[c].setAttribute('transform', `scale(${Math.max(0.02, f > 0 && f < 1 ? Math.abs(2 * f - 1) : 1).toFixed(3)} 1)`);
      faces[c].style.display = showFace ? '' : 'none';
      backs[c].style.display = showFace ? 'none' : '';
    }
    // The card riding over goes on top.
    const order = [0, 1, 2].sort((a, b) => lift[a] - lift[b] || (a === picked ? 1 : b === picked ? -1 : 0)).join('');
    if (order !== zOrder) {
      zOrder = order;
      for (const c of order) layer.appendChild(cards[Number(c)]);
    }
  }

  function frame(t) {
    if (t < 0) { draw(t); setPhase('show', 'Watch the queen'); return; }
    draw(t);
    if (over && revealAt == null) return;
    // A tick for each swap as the hands move.
    if (!pick) {
      let k = -1;
      for (let i = 0; i < swaps.length; i++) if (t >= swaps[i].at) k = i;
      if (k > lastSwap) {
        lastSwap = k;
        if (k >= 0) api.sfx('carriage', { gain: 0.45 });
      }
      if (t < showMs) setPhase('show', 'Watch the queen');
      else if (t < openAt) setPhase('shuffle', `Shuffling · ${swaps.length} swaps`);
      else if (t <= limit) {
        if (phase !== 'open') api.sfx('key', { gain: 0.5 });
        setPhase('open', 'Pick a card');
      }
    }
  }

  function choose(slot, t) {
    if (over || pick || t < openAt || t > limit) {
      if (!over && !pick && t >= 0 && t < openAt) {
        keys[slot]?.classList.add('is-wait');
        later(() => keys[slot]?.classList.remove('is-wait'), 260);
      }
      return;
    }
    pick = { pick: slot, at: Math.round(t) };
    over = true;
    revealAt = t;
    setPhase('picked', 'Turning the cards');
    const card = slotsAfter(params)[slot];
    keys[slot]?.classList.add('is-picked');
    const x = xOf(slot);
    if (slot === queen) {
      api.pip(0, 'perfect');
      api.sfx('coins');
      api.vibrate(20);
      later(() => { mark(card, 'is-hit'); sparks(x, CY - CH / 2); }, REVEAL_MS / 2);
      callout(x, 'The queen!', 'perfect');
      api.say('The queen');
    } else {
      api.pip(0, 'miss');
      api.sfx('deny');
      later(() => { mark(card, 'is-bad'); mark(0, 'is-hit'); }, REVEAL_MS / 2);
      callout(x, 'Wrong card', 'miss');
      api.shake();
      api.say('Wrong card');
    }
    later(() => api.done(), REVEAL_MS + 220);
  }

  /** The stage stops drawing when the round is over: the cards finish turning over on their own frames. */
  let raf = 0;
  function settle() {
    cancelAnimationFrame(raf);
    const step = () => {
      raf = 0;
      const t = api.now();
      draw(t);
      if (revealAt != null && t < revealAt + REVEAL_MS + 200) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  const onAim = (e) => {
    const hit = e.target?.closest?.('[data-card], [data-slot]');
    if (!hit) { aim = null; return; }
    if (hit.hasAttribute('data-slot')) aim = Number(hit.getAttribute('data-slot'));
    else {
      // A card is where the shuffle put it: its slot right now.
      const c = Number(hit.getAttribute('data-card'));
      aim = slotsAfter(params).indexOf(c);
    }
    clearTimeout(aimTimer);
    aimTimer = setTimeout(() => { aim = null; }, 0);
  };
  el.addEventListener('pointerdown', onAim);
  api.thumb.addEventListener('pointerdown', onAim);
  const onKey = (e) => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const d = Number(e.key);
    if (!Number.isInteger(d) || d < 1 || d > 3 || e.key.length !== 1) return;
    e.preventDefault();
    choose(d - 1, api.now() - eventAge(e));
  };
  document.addEventListener('keydown', onKey);

  draw(-1);
  setPhase('show', 'Watch the queen');

  return {
    slots: 1,
    inputs: () => (pick ? { pick: pick.pick, at: pick.at } : {}),
    frame,
    press(t) {
      if (aim == null) return;
      const slot = aim;
      aim = null;
      choose(slot, t);
    },
    /** Time ran out with no pick: the cards turn over, and the queen shows where she was. */
    end(t) {
      if (!pick) {
        over = true;
        revealAt = Math.max(openAt, t);
        api.pip(0, 'miss');
        mark(0, 'is-hit');
        setPhase('picked', 'No pick');
      }
      settle();
    },
    destroy() {
      over = true;
      cancelAnimationFrame(raf);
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
