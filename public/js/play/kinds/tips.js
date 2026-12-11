// Street Tips (PLAN §3.2, docs/plays/tips.md): while you are on the page the street drops a tip every 4-7 minutes,
// an offer with a burning fuse. On Operations and the Hideout it is a red card in the "Right now" rail (railCards);
// on any other page a 44 px fuse pill beside the pocket phone (pocketPill), and the pocket gives one short buzz.
// Take it opens the stage (a wallet on the NEEDLE, a running engine on the POUR's RPM gauge, a snitch in the WHACK's
// windows, three-card monte); Let it go, or a fuse that burns out, costs nothing and the card crumples to ash.
// "Street tips: quiet" (tips-quiet.js, in the Dossier's and the phone's Settings) means no buzz and no pill; the card
// still shows on Operations. The hooks are described in ./index.js.
//
// Only kinds/index.js may import this module (it imports play/rail.js, which imports kinds/index.js: loading this file
// first would close that cycle the wrong way round).
import { formatMoney } from '/shared/format.js';
import { isLive } from '/shared/play/features.js';
import { esc, cls, prefersReducedMotion } from '../../util.js';
import { icon, medal, npcPortrait, toast, modalOpen, onModalClosed } from '../../ui.js';
import { store, serverNow, subscribe, notify } from '../../store.js';
import { sfx, sfxPrefs } from '../../sfx.js';
import { act } from '../../actions.js';
import { startPlay } from '../start.js';
import { fuseRing } from '../rail.js';
import { tipsQuiet, setTipsQuiet } from '../tips-quiet.js';

/** Each kind of tip as the page draws it: the medal's icon, the engine to fetch ahead, the money chips' words. */
const KINDS = {
  wallet: { icon: 'robber-hand', engine: 'needle' },
  engine: { icon: 'car-key', engine: 'pour' },
  snitch: { icon: 'hooded-figure', engine: 'whack' },
  monte: { icon: 'card-ace-spades', engine: 'monte' }
};
const BURN_MS = 400; // after the fuse is out, the card crumples (250 ms) and then goes
const CRUMPLE_MS = 250;
const SEEN_KEY = 'rl.tips.seen'; // the tips this device has buzzed for (never twice)
const SEEN_MAX = 24;
const TURN_MS = 250; // after the last modal closes, the director's next one (a queued report, an event) opens first

const money = (n) => formatMoney(Math.max(0, Math.round(Number(n) || 0)));

/** Every word the page says about street tips (test/tips.test.js runs them through copyCheck). */
export const COPY = {
  kicker: 'Street tip',
  take: 'Take it',
  pass: 'Let it go',
  heat: (n) => (n > 0 ? `Heat +${n}` : 'No heat'),
  clean: 'Clean',
  perfect: 'Perfect',
  stake: 'Stake',
  win: 'Win',
  cool: 'Cools',
  heatOff: (n) => `Heat −${n}`,
  from: 'Rosa, The Last Call',
  pill: (name) => `Street tip: ${name}. Open it on Operations`,
  fresh: (name) => `New street tip: ${name}`,
  gone: 'The tip burnt out.',
  quiet: 'Rosa at The Last Call: "Street\'s gone quiet tonight."',
  odds: 'Odds',
  oddsText: (o) => `Honest game, every swap in plain sight. Stake ${money(o.stake)}; find the queen for ${money(o.pots?.[0])}, double to ${money(o.pots?.[1])}, then ${money(o.pots?.[2])}. A wrong card loses stake and pot.`,
  walk: (pot) => `Walk away · bank ${money(pot)}`,
  again: 'Double it',
  monteKicker: (level) => (level > 1 ? 'Street tip · Second double' : level === 1 ? 'Street tip · Double it' : 'Street tip · Three-Card Monte'),
  ladder: 'The pot'
};

/** The offer in the view, if it is a well-formed one this page can draw. */
function offerOf(v) {
  const o = v?.state?.tips?.offer;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !Object.hasOwn(KINDS, o.kind)) return null;
  if (!Number.isFinite(o.at) || !Number.isFinite(o.until)) return null;
  return o;
}
/** The offer, while its fuse (and the crumple after it) has not run out. */
function liveOffer(v, now) {
  const o = offerOf(v);
  return o && now <= o.until + BURN_MS ? o : null;
}

// ───────────────────────────── the rail card ─────────────────────────────
/** The money chips: what Clean and Perfect pay, the Monte's stake and first win, the Snitch's heat off. */
function chips(o) {
  const chip = (label, value, hot = false) => `<span class="${cls('tipchip', hot && 'tipchip--hot')}"><i>${esc(label)}</i> ${esc(value)}</span>`;
  if (o.kind === 'monte') return chip(COPY.stake, money(o.stake)) + chip(COPY.win, money(o.pots?.[0] ?? o.clean), true);
  if (o.kind === 'snitch') {
    const r = o.relief || { clean: 6, perfect: 10 };
    return chip(COPY.clean, COPY.heatOff(r.clean)) + chip(COPY.perfect, COPY.heatOff(r.perfect), true);
  }
  return chip(COPY.clean, money(o.clean)) + chip(COPY.perfect, money(o.perfect), true);
}

/** The card's sub: the move and the heat, in caps ("LIFT IT · HEAT +2"). */
function sub(o) {
  return `${esc(o.move || '')} · ${esc(COPY.heat(Number(o.heat) || 0))}`;
}

function cardHtml(o, now) {
  const K = KINDS[o.kind];
  const inner = o.first
    ? npcPortrait('bartender', { size: 96, extra: 'tipcard__face', label: COPY.from })
    : medal(K.icon, { size: 'md', tone: 'ember', extra: 'tipcard__medal' });
  const odds = o.kind === 'monte'
    ? `<button class="tipcard__odds" type="button" data-act="tip-odds" aria-label="${esc(COPY.odds)}" title="${esc(COPY.odds)}">?</button>`
    : '';
  const lead = o.first
    ? `<p class="tipcard__line"><b>${esc(COPY.from)}:</b> ${esc(o.line)}</p>${o.coach ? `<p class="tipcard__coach">${esc(o.coach)}</p>` : ''}`
    : '';
  return `<article class="${cls('tipcard', `tipcard--${o.kind}`, o.first && 'tipcard--first')}" data-tip="${esc(o.id)}" aria-label="${esc(`${COPY.kicker}: ${o.title}`)}">
    ${fuseRing(o.at, o.until, inner, { size: 56, extra: 'tipcard__fuse', now })}
    <div class="tipcard__text">
      <span class="tipcard__sub">${sub(o)}</span>
      <h4 class="tipcard__title" title="${esc(o.line || '')}">${esc(o.title)}</h4>
      <span class="tipcard__chips">${chips(o)}${odds}</span>
    </div>
    <div class="tipcard__acts">
      <button class="btn btn--primary btn--sm tipcard__take" type="button" data-act="tip-take" data-tip="${esc(o.id)}" data-engine="${K.engine}">${icon(K.icon)}<span>${esc(COPY.take)}</span></button>
      <button class="btn btn--ghost btn--sm tipcard__pass" type="button" data-act="tip-pass" data-tip="${esc(o.id)}" data-sfx="close" aria-label="${esc(COPY.pass)}">${icon('dust-cloud')}<span>${esc(COPY.pass)}</span></button>
    </div>
    ${lead}
  </article>`;
}

// ───────────────────────────── arrival: one buzz per tip, never twice ─────────────────────────────
function readSeen() {
  try {
    const list = JSON.parse(window.localStorage.getItem(SEEN_KEY) || '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string').slice(-SEEN_MAX) : [];
  } catch {
    return [];
  }
}
let seen = readSeen();
function remember(k) {
  seen = [...readSeen().filter((x) => x !== k), k].slice(-SEEN_MAX);
  try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* private mode: this visit only */ }
}
const isSeen = (k) => seen.includes(k) || readSeen().includes(k);

/** The pocket handset gives one short shake (the same as a text's), in time with the 'buzz'. */
function buzzPocket() {
  const el = document.getElementById('pocket');
  if (!el) return;
  el.classList.remove('is-tipbuzz');
  void el.offsetWidth;
  el.classList.add('is-tipbuzz');
  setTimeout(() => el.classList.remove('is-tipbuzz'), 640);
}

function arrive(o) {
  if (!tipsQuiet()) {
    sfx('buzz');
    buzzPocket();
    // Vibration only while sound is on, and only once the page has had a tap (browsers refuse it before).
    if (sfxPrefs().on && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && navigator.userActivation?.hasBeenActive) {
      try { navigator.vibrate([24, 70, 24]); } catch { /* not allowed here */ }
    }
  }
  if (o.fresh) toast(COPY.fresh(o.name), 'info', { ic: KINDS[o.kind].icon, ms: 4200 });
}

let burnTimer = 0;
let burnFor = '';
/** Redraws once the fuse is out and the card has crumpled, so it leaves the rail before the next poll. */
function scheduleBurn(o, key) {
  if (burnFor === key) return;
  burnFor = key;
  clearTimeout(burnTimer);
  const ms = o.until + BURN_MS + 30 - serverNow();
  if (ms > 0 && ms < 10 * 60_000) burnTimer = setTimeout(() => { if (burnFor === key) notify(); }, ms);
}

// A tip that lands while something holds the screen (an operation report with a squeeze being held, the stage, a
// dialogue, a sheet) waits its turn: no buzz, shake or toast over it. They come once the last modal has closed and the
// director has had its chance to open what it had queued; a tip whose fuse burnt out meanwhile never buzzes.
let waiting = '';
function arriveOrWait(o, key, now) {
  if (modalOpen()) { waiting = key; return; }
  waiting = '';
  remember(key);
  if (now <= o.until) arrive(o);
}
function yourTurn() {
  if (!waiting || modalOpen()) return;
  const o = offerOf(store.view);
  const key = o ? `${o.id}@${o.at}` : '';
  if (key !== waiting || isSeen(key)) { waiting = ''; return; }
  arriveOrWait(o, key, serverNow());
}
onModalClosed(() => { if (waiting) setTimeout(yourTurn, TURN_MS); });

let quietSeen = null;
function onView(v) {
  if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
  const t = v?.state?.tips;
  if (!t || !isLive('tip')) return;
  const now = serverNow();
  const o = offerOf(v);
  if (o) {
    const key = `${o.id}@${o.at}`;
    scheduleBurn(o, key);
    if (!isSeen(key)) arriveOrWait(o, key, now);
  }
  // Rosa's line at the daily cap: once per quiet night, and only when it is news.
  if (Number.isFinite(t.quietAt) && t.quietAt !== quietSeen) {
    const k = `quiet@${t.quietAt}`;
    quietSeen = t.quietAt;
    if (!isSeen(k)) {
      remember(k);
      if (now - t.quietAt < 10 * 60_000) toast(COPY.quiet, 'info', { ic: 'tavern-sign', ms: 5200 });
    }
  }
}
subscribe(onView);

/** A red flash around the screen's edge (a fumble, a lost hand). */
function edgeFlash() {
  if (typeof document === 'undefined' || !document.body) return;
  const el = document.createElement('div');
  el.className = cls('tipflash', prefersReducedMotion() && 'is-still');
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 700);
}

/** The Monte's pot ladder over the stage: the win, the double, the second double; this round's lit. */
function ladder(m) {
  const pots = Array.isArray(m.pots) ? m.pots : [];
  const level = Number.isInteger(m.level) ? m.level : 0;
  return `<div class="tipladder" aria-label="${esc(COPY.ladder)}">${medal('card-ace-spades', { size: 'xs', tone: 'ember' })}${pots.map((p, i) => `<span class="${cls('tipladder__step', i < level && 'is-won', i === level && 'is-now')}">${esc(money(p))}</span>`).join('<i aria-hidden="true">›</i>')}</div>`;
}
/** What a tip promised, over the stage: Clean and Perfect, or the Snitch's heat. */
function stakes(m) {
  if (m.kind === 'snitch') {
    const r = m.relief || { clean: 6, perfect: 10 };
    return `<div class="tipladder">${medal('hooded-figure', { size: 'xs', tone: 'ember' })}<span class="tipladder__step is-now">${esc(COPY.clean)} ${esc(COPY.heatOff(r.clean))}</span><i aria-hidden="true">·</i><span class="tipladder__step">${esc(COPY.perfect)} ${esc(COPY.heatOff(r.perfect))}</span></div>`;
  }
  const K = KINDS[m.kind] || KINDS.wallet;
  return `<div class="tipladder">${medal(K.icon, { size: 'xs', tone: 'ember' })}<span class="tipladder__step is-now">${esc(COPY.clean)} ${esc(money(m.clean))}</span><i aria-hidden="true">·</i><span class="tipladder__step">${esc(COPY.perfect)} ${esc(money(m.perfect))}</span></div>`;
}

/**
 * The hooks. `live` is the feature switch (LIVE.tip): off, the page draws no card and no pill (and onView no buzz).
 * Tests build them with their own switch.
 */
export const makeTipHooks = ({ live = () => isLive('tip') } = {}) => ({
  kind: 'tip',
  COPY, // for the copy check (test/tips.test.js reaches this module through kinds/index.js only)
  runExtras: () => '',

  /** The offer as a red card with a burning fuse, first in the rail. */
  railCards(v, now) {
    if (!live()) return [];
    const o = liveOffer(v, now);
    return o ? [{ key: `tip-${o.id}`, html: cardHtml(o, now), ready: true, order: -1 }] : [];
  },

  blockerExtras: () => '',

  /** Off Operations and the Hideout: a 44 px fuse pill beside the pocket (never while quiet). */
  pocketPill(v, now, { route } = {}) {
    if (!live() || tipsQuiet() || route === 'ops' || route === 'hideout' || route === 'phone') return '';
    const o = offerOf(v);
    if (!o || now > o.until) return '';
    const K = KINDS[o.kind];
    return `<button class="${cls('tippill', `tippill--${o.kind}`)}" type="button" data-act="tip-open" data-tip="${esc(o.id)}" data-sfx="open" data-key="tippill-${esc(o.id)}" aria-label="${esc(COPY.pill(o.name))}" title="${esc(COPY.pill(o.name))}">${fuseRing(o.at, o.until, icon(K.icon), { size: 44, extra: 'tippill__fuse', now })}</button>`;
  },

  outcomeExtra: () => null,

  /** On the stage: the kind's name in the kicker; what it pays over the play; the Monte's ladder and its buttons. */
  stage(play) {
    const m = play?.meta && typeof play.meta === 'object' ? play.meta : {};
    if (!Object.hasOwn(KINDS, m.kind)) return null;
    if (m.kind !== 'monte') return { kicker: `${COPY.kicker} · ${m.name || ''}`, bar: stakes(m) };
    const level = Number.isInteger(m.level) ? m.level : 0;
    const pot = Array.isArray(m.pots) ? m.pots[level] : 0;
    return { kicker: COPY.monteKicker(level), bar: ladder(m), nextLabels: { walk: COPY.walk(pot), again: COPY.again } };
  },

  /** A fumble or a lost hand flashes the screen's edge red. */
  onReport(report) {
    if (report?.grade === 'FUMBLED' || report?.grade === 'LOST') edgeFlash();
    return false;
  },

  stamps: {
    CLEAN: { icon: 'hand-ok', cls: 'stamp--good', label: 'Clean', sound: 'coins' },
    FUMBLED: { icon: 'broken-skull', cls: 'stamp--miss', label: 'Fumbled', sound: 'deny' },
    WON: { icon: 'card-ace-spades', cls: 'stamp--perfect', label: 'Won', sound: 'cash' },
    LOST: { icon: 'broken-skull', cls: 'stamp--miss', label: 'Lost', sound: 'deny' }
  },

  actions: {
    /** Take it: arms the tip and opens the stage (the director opens it from the result). */
    'tip-take': (el) => {
      const id = el.getAttribute('data-tip');
      if (!id) return;
      startPlay('tip', id, { btn: el, engine: el.getAttribute('data-engine') || undefined });
    },
    /** Let it go: the card crumples to ash, then the server lets the offer go. */
    'tip-pass': (el) => {
      const id = el.getAttribute('data-tip');
      if (!id) return;
      const card = el.closest('.tipcard');
      card?.classList.add('is-crumpling');
      setTimeout(() => {
        act('/play/pass', { kind: 'tip', ref: id }, { btn: el }).then((d) => { if (!d) card?.classList.remove('is-crumpling'); });
      }, prefersReducedMotion() ? 0 : CRUMPLE_MS);
    },
    /** The pocket pill: to Operations, where the card waits (scrolled into view, with a flash). */
    'tip-open': (el) => {
      const id = el.getAttribute('data-tip');
      if (location.hash !== '#/ops') location.hash = '#/ops';
      let tries = 0;
      const find = () => {
        const card = document.querySelector(`.tipcard[data-tip="${CSS.escape(id || '')}"]`);
        if (card) {
          card.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          card.classList.remove('is-called');
          void card.offsetWidth;
          card.classList.add('is-called');
          card.querySelector('.tipcard__take')?.focus({ preventScroll: true });
        } else if (++tries < 12) setTimeout(find, 60);
      };
      setTimeout(find, 30);
    },
    /** The Monte's odds, in plain words. */
    'tip-odds': () => {
      const o = offerOf(store.view);
      if (o?.kind === 'monte') toast(COPY.oddsText(o), 'info', { ic: 'card-ace-spades', ms: 7000 });
    },
    /** Street tips: quiet (the Dossier's and the phone's Settings). */
    'tips-quiet': () => {
      setTipsQuiet(!tipsQuiet());
      notify();
    }
  }
});

export default makeTipHooks();
