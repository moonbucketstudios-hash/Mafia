// The live layer: rolling money counters (every animation frame), countdowns, progress bars and affordability
// (every second). Views only render markup with data attributes; this module keeps those nodes fresh in place,
// so nothing re-renders whole pages every second.
//
//   data-live="stash|clean|cash|empire|heat"   rolling counter text
//   data-heat-gauge                             heat gauge root (sets --h, unitless --hn and band classes)
//   data-heat-label                             heat band name ("Warm"), anywhere on the page
//   data-cd="<server ms>"                       countdown text; data-cd-done="Ready"; data-cd-on="run|refresh"
//                                               data-cd-fmt="clock" for 4:05 style
//   data-prog="<startMs>:<endMs>"               progress bar (.bar) fill
//   data-fuse="<startMs>:<endMs>"               burning fuse ring (play/rail.js fuseRing): --fuse goes 1 → 0, a
//                                               conic-gradient in play.css; .is-low for the last 10 s, .is-out when spent
//   data-cost="<dollars>"                       button disabled while live cash < cost (data-block="1" = keep disabled);
//                                               any other element gets .is-short while cash < cost
//   data-goal="<dollars>"                       progress bar of live cash toward a price (fill + aria-valuenow)
//   data-goal-left="<dollars>"                  "$1,234" still missing toward a price
//   data-hq-next="<level>"                      hideout panel: once affordable on screen, the nav dot goes out
//   data-ago="<server ms>"                      "3m ago" text
//   data-bail                                   current bail cost text
//   data-clock                                  the phone's local time ("21:47"), rewritten when the minute turns
import { formatMoney, formatDuration, timeAgo } from '/shared/format.js';
import { heatLevel, bailCost } from '/shared/formulas.js';
import { store, serverNow, economyAt, markHideoutSeen, hideoutSeenLevel } from './store.js';
import { prefersReducedMotion, clock } from './util.js';

const shown = new WeakMap();
const expireHandlers = new Map();
let rafId = 0;     // pending animation frame
let idleTimer = 0; // pending slow-tick timeout (while money/heat drift but nothing is rolling)
let lastFrame = 0;
let secondTimer = 0;
const IDLE_MS = 250;

/**
 * Money as the live counters show it: whole dollars rounded down, so the HUD never shows a dollar the player
 * cannot spend yet (a $3,600 price stays disabled at $3,599.70 instead of showing "$3,600").
 */
export const liveMoney = (n) => formatMoney(Math.floor(Math.max(0, Number(n) || 0)));
/** True when liveMoney shows "$0": an empty pocket is not dressed in money green (the counters get .is-zero). */
export const isZeroMoney = (n) => Math.floor(Math.max(0, Number(n) || 0)) === 0;

/**
 * One scheduler for the frame loop. At most one animation frame or one idle timeout is pending at any time, so
 * repeated wake() calls (every render) can never start parallel loops.
 */
function schedule(delay = 0) {
  if (rafId || document.hidden) return;
  if (delay > 0) {
    if (!idleTimer) idleTimer = setTimeout(() => { idleTimer = 0; schedule(0); }, delay);
    return;
  }
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = 0; }
  rafId = requestAnimationFrame(frame);
}

/** Registers what happens when a countdown with data-cd-on="<kind>" reaches zero. */
export function onExpire(kind, fn) { expireHandlers.set(kind, fn); }

function liveTarget(kind, eco, v = store.view) {
  switch (kind) {
    case 'stash': return eco.stash;
    case 'clean': return eco.clean;
    case 'cash': return eco.cash;
    case 'heat': return eco.heat;
    case 'empire': {
      if (!v) return 0;
      // The total carries the crew multiplier (empireValue), so live cash moves it by crewMult per dollar.
      return v.derived.empire.total + (eco.stash + eco.clean - (v.state.stash + v.state.clean)) * (v.derived.empire.crewMult || 1);
    }
    default: return 0;
  }
}

function formatLive(kind, value) {
  if (kind === 'heat') return String(Math.round(value));
  return liveMoney(value);
}

/**
 * Counters only flash (and roll) on a real change of fortune: a payout, a purchase, a seizure, a bail. Those arrive
 * as a new server view. The steady drift between views (laundering, front income, wages, heat cooling) is predicted
 * locally by economyAt and ticks in place in its resting colour, so a stash that launders all day stays money-green
 * instead of sitting in the red "falling" flash.
 *
 * A jump is measured, not guessed: when a new view arrives, the old view is projected to the moment the new one was
 * taken and only their difference counts (less whatever a change in the hourly rates over that gap could explain).
 * Drift that built up while the tab was hidden, a clock-offset re-sync, a slow response or a free rate change
 * therefore never flash; a plain 10 s refresh differs by rounding only.
 *
 * Per element: cur (shown), dir and until (the flash).
 */
const FLASH_MS = 900;
let lastView = null;

function frame(ts) {
  rafId = 0;
  if (document.hidden || !store.view) return;
  const dt = lastFrame ? Math.min(0.25, (ts - lastFrame) / 1000) : 0.016;
  lastFrame = ts;
  const view = store.view;
  const changed = lastView !== view;
  // Another boss's snapshot (the shared cookie signed in elsewhere) is not a change of fortune: land quietly.
  const otherBoss = changed && lastView && lastView.state?.name !== view.state?.name;
  const prevView = changed && !otherBoss ? lastView : null;
  lastView = view;
  const eco = economyAt(serverNow(), view);
  // The old view projected to the moment the new snapshot was taken (where the new one is exact). Projecting both
  // further would read a free rate change (dropping a payroll contact, firing a bookkeeper) as money arriving.
  let ecoNew = null;
  let ecoOld = null;
  let slack = null;
  if (prevView) {
    const at = Math.max(view.now || 0, prevView.now || 0);
    ecoNew = economyAt(at, view);
    ecoOld = economyAt(at, prevView);
    // The server re-reads its rates every 10-minute step (a crew member out of jail starts laundering again); the
    // old view assumed its rates held for the whole gap. Whatever a rate change could explain is not a jump.
    const a = prevView.derived.mods;
    const b = view.derived.mods;
    const hours = Math.max(0, at - (prevView.now || at)) / 3_600_000;
    const d = (k) => Math.abs((b[k] || 0) - (a[k] || 0));
    const money = hours * (d('dirtyPerHour') + d('cleanPerHour') + d('launderPerHour') + d('wagesPerHour') + d('upkeepPerHour'));
    slack = { money, empire: money * Math.max(1, view.derived.empire?.crewMult || 1), heat: (hours * 60) * d('heatDecayPerMin') };
  }
  const reduce = prefersReducedMotion();
  let moving = false;
  for (const el of document.querySelectorAll('[data-live]')) {
    const kind = el.getAttribute('data-live');
    const target = liveTarget(kind, eco, view);
    let s = shown.get(el);
    if (!s || reduce || otherBoss) {
      s = { cur: target, dir: 0, until: 0 };
      shown.set(el, s);
    } else {
      let fresh = false;
      if (prevView) {
        const change = liveTarget(kind, ecoNew, view) - liveTarget(kind, ecoOld, prevView);
        // $1 (or a millionth of a huge sum) absorbs rounding between the server's tick and our projection; the empire
        // total is rounded to whole dollars on both sides, so it gets $2.
        const extra = kind === 'heat' ? slack.heat : kind === 'empire' ? slack.empire : slack.money;
        if (Math.abs(change) >= Math.max(kind === 'empire' ? 2 : 1, Math.abs(target) * 1e-6) + extra) {
          s.dir = Math.sign(change);
          s.until = ts + FLASH_MS;
          fresh = true;
        }
      }
      if (ts < s.until) {
        // Roll toward the new figure while the flash lasts, then land on it. The first step is always a small one,
        // so a jump that arrives after an idle gap still rolls instead of landing at once.
        const diff = target - s.cur;
        s.cur = Math.abs(diff) < 0.5 ? target : s.cur + diff * Math.min(1, (fresh ? 0.016 : dt) * 7);
        moving = true;
      } else {
        s.cur = target;
        s.dir = 0;
      }
    }
    const text = formatLive(kind, s.cur);
    if (el.textContent !== text) el.textContent = text;
    const dir = kind === 'heat' ? 0 : s.dir;
    el.classList.toggle('is-rising', dir > 0);
    el.classList.toggle('is-falling', dir < 0);
    if (kind !== 'heat') el.classList.toggle('is-zero', isZeroMoney(s.cur));
  }
  for (const g of document.querySelectorAll('[data-heat-gauge]')) paintHeat(g, eco.heat);
  // The band name follows the same rounded number the counters show ("25" is Warm, never Cold).
  const label = heatLevel(Math.round(Math.max(0, Math.min(100, eco.heat)))).label;
  for (const el of document.querySelectorAll('[data-heat-label]')) if (el.textContent !== label) el.textContent = label;
  // Keep animating while counters roll or money/heat accrues; otherwise idle at ~4 fps.
  const m = store.view.derived.mods;
  const flowing = m.dirtyPerHour || m.cleanPerHour || m.wagesPerHour || m.upkeepPerHour || eco.heat > 0;
  if (moving) schedule(0);
  else if (flowing) schedule(IDLE_MS);
}

export function paintHeat(g, heat) {
  const h = Math.max(0, Math.min(100, heat));
  // Band from the displayed (rounded) value so colour, label and number always agree at the thresholds.
  const lvl = heatLevel(Math.round(h));
  g.style.setProperty('--h', `${h.toFixed(2)}%`);
  g.style.setProperty('--hn', h.toFixed(2)); // unitless, for the phone's heat ring (degrees = --hn × 2.7)
  g.setAttribute('aria-valuenow', String(Math.round(h)));
  if (g.dataset.band !== lvl.id) {
    g.dataset.band = lvl.id;
    for (const id of ['cold', 'warm', 'hot', 'blazing', 'federal']) g.classList.toggle(`heat--${id}`, id === lvl.id);
  }
}

/** At least a third of the element (or 120px of it) shows between the sticky status bar and the phone tab bar. */
function onScreen(el) {
  const r = el.getBoundingClientRect();
  const sb = document.getElementById('statusbar')?.getBoundingClientRect();
  const tb = document.getElementById('tabbar')?.getBoundingClientRect(); // fixed, so offsetParent can't tell
  const tbTop = tb && tb.height > 0 ? tb.top : window.innerHeight;
  const top = Math.max(0, sb ? sb.bottom : 0);
  const bottom = Math.min(window.innerHeight, tbTop);
  const visible = Math.min(r.bottom, bottom) - Math.max(r.top, top);
  return visible > 0 && visible >= Math.min(120, r.height / 3);
}

/** Local wall-clock time as a phone shows it: the locale's hour cycle, without AM/PM ("9:47" or "21:47"). */
let clockFmt = null;
export function phoneTime(d = new Date()) {
  try {
    clockFmt ||= new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
    return clockFmt.formatToParts(d).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  } catch {
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function second() {
  if (!store.view) return;
  const time = phoneTime();
  for (const el of document.querySelectorAll('[data-clock]')) if (el.textContent !== time) el.textContent = time;
  const now = serverNow();
  const eco = economyAt(now);
  const fired = new Set();
  for (const el of document.querySelectorAll('[data-cd]')) {
    const end = Number(el.getAttribute('data-cd'));
    const left = (end - now) / 1000;
    let text;
    if (left > 0) text = el.getAttribute('data-cd-fmt') === 'clock' ? clock(left) : formatDuration(left);
    else text = el.getAttribute('data-cd-done') || '0s';
    if (el.textContent !== text) el.textContent = text;
    if (left <= 0 && el.getAttribute('data-cd-fired') !== String(end)) {
      el.setAttribute('data-cd-fired', String(end));
      const kind = el.getAttribute('data-cd-on');
      if (kind) fired.add(kind);
    }
  }
  for (const el of document.querySelectorAll('[data-prog]')) {
    const [s, e] = el.getAttribute('data-prog').split(':').map(Number);
    const p = e > s ? Math.max(0, Math.min(1, (now - s) / (e - s))) : 1;
    const i = el.firstElementChild;
    if (i) i.style.width = `${(p * 100).toFixed(2)}%`;
    el.classList.toggle('is-done', p >= 1);
  }
  for (const el of document.querySelectorAll('[data-fuse]')) {
    const [s, e] = el.getAttribute('data-fuse').split(':').map(Number);
    const left = e > s ? Math.max(0, Math.min(1, (e - now) / (e - s))) : 0;
    el.style.setProperty('--fuse', left.toFixed(4));
    el.classList.toggle('is-low', left > 0 && e - now <= 10_000);
    el.classList.toggle('is-out', left <= 0);
  }
  for (const el of document.querySelectorAll('[data-cost]')) {
    // Same comparison as the server (cost > stash + clean); no tolerance, or the server refuses a "fine" click.
    const short = Number(el.getAttribute('data-cost')) > eco.cash + 1e-6;
    el.classList.toggle('is-short', short);
    if (el.tagName === 'BUTTON') el.disabled = short || el.getAttribute('data-block') === '1';
  }
  // The hideout panel is on screen and the next move is affordable: the Hideout nav dot has done its job.
  const hq = document.querySelector('[data-hq-next]');
  const hqNext = hq ? Number(hq.getAttribute('data-hq-next')) : 0;
  if (hq && !document.hidden && !hq.classList.contains('is-short') && hideoutSeenLevel() < hqNext && onScreen(hq) && markHideoutSeen(hqNext)) {
    for (const dot of document.querySelectorAll('.navdot')) dot.remove();
    hq.classList.add('is-news'); // it became affordable on screen: give it its moment
  }
  for (const el of document.querySelectorAll('[data-goal]')) {
    const goal = Number(el.getAttribute('data-goal'));
    const p = goal > 0 ? Math.max(0, Math.min(1, eco.cash / goal)) : 1;
    const i = el.firstElementChild;
    if (i) i.style.width = `${(p * 100).toFixed(2)}%`;
    el.setAttribute('aria-valuenow', String(Math.floor(p * 100)));
  }
  for (const el of document.querySelectorAll('[data-goal-left]')) {
    const text = formatMoney(Math.max(0, Math.ceil(Number(el.getAttribute('data-goal-left')) - eco.cash)));
    if (el.textContent !== text) el.textContent = text;
  }
  const jail = store.view.state.jail;
  if (jail) {
    const text = formatMoney(bailCost(jail, now));
    for (const el of document.querySelectorAll('[data-bail]')) if (el.textContent !== text) el.textContent = text;
  }
  for (const el of document.querySelectorAll('[data-ago]')) {
    const text = timeAgo(Number(el.getAttribute('data-ago')), now);
    if (el.textContent !== text) el.textContent = text;
  }
  for (const kind of fired) expireHandlers.get(kind)?.();
}

/** Kick the frame loop (after a render or a new view). */
export function wake() {
  schedule(0);
}

/** Run the per-second pass right now (after a render, so fresh nodes never show stale text). */
export function refreshNow() {
  second();
  wake();
}

export function startLive() {
  if (secondTimer) return;
  // Align to the wall-clock second so countdowns tick together.
  const tickAligned = () => {
    second();
    secondTimer = setTimeout(tickAligned, 1000 - (Date.now() % 1000) + 5);
  };
  tickAligned();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { lastFrame = 0; refreshNow(); }
  });
  wake();
}
