// The signed-in app frame: desktop nav rail + top status bar, mobile compact status bar + bottom tab bar.
// Three sections: Hideout, the Phone (the hub: jobs, crew, the market and the rest are apps in it, docs/PHONE.md) and
// the Street. The status bar's numbers are live (rolling counters, heat gauge, countdown chips) via live.js.
import { formatMoney, formatNumber } from '/shared/format.js';
import { heatLevel, hasPhone } from '/shared/formulas.js';
import { store, serverNow, economyAt, hideoutSeenLevel } from './store.js';
import { esc, cls, prefersReducedMotion } from './util.js';
import { icon, medal, portrait, bar, heatGauge } from './ui.js';
import { morph } from './morph.js';
import { liveMoney, isZeroMoney } from './live.js';
import { musicToggle } from './music.js';
import { unreadCount } from './phonebook.js';
import { isStreetRun } from './views/ops.js';

/**
 * The three sections, identical on the desktop rail and the phone tab bar. `routes` are the views a section covers
 * (the first is where its tab leads). The Phone is the hero of the tab bar. `focus` keys let the tutorial spotlight a
 * section (shared/content.js TUTORIAL). The Dossier has no tab: it opens from your portrait (the rail's profile card,
 * the status bar) and from the phone's Settings app.
 */
export const NAV = [
  { id: 'hideout', label: 'Hideout', icon: 'family-house', focus: 'hideout', routes: ['hideout'] },
  { id: 'phone', label: 'Phone', icon: 'smartphone', focus: 'phone', routes: ['phone'], hero: true },
  { id: 'street', label: 'Street', icon: 'street-light', focus: 'street operations', routes: ['street'] }
];
/** The section a route belongs to (null for the Dossier, which hangs off your portrait). */
export const sectionOf = (route) => NAV.find((n) => n.routes.includes(route)) || null;

let mounted = false;
let current = 'hideout'; // the route on screen (hideout, phone, street, dossier)
let net = null; // null | 'offline'

/** Whether the server is unreachable right now (the phone strip says NO SERVICE). */
export const isOffline = () => net === 'offline';

/** main.js reports whether the server is reachable; the status bar shows a strip while it is not. */
export function setNetState(state) { net = state || null; }

export function mountShell(app) {
  app.innerHTML = `
    <div class="shell">
      <nav class="rail" aria-label="Main">
        <a class="rail__brand" href="#/hideout" aria-label="RED LEDGER home">
          <span class="brand-mark">${icon('gun-rose')}</span>
          <span class="rail__word"><b>RED</b> LEDGER</span>
        </a>
        <ul class="rail__nav" id="rail-nav"></ul>
        <div class="rail__me" id="rail-me"></div>
      </nav>
      <div class="main">
        <header class="statusbar" id="statusbar" aria-label="Your empire"></header>
        <main class="content" id="view" tabindex="-1"></main>
      </div>
      <nav class="tabbar tabbar--3" id="tabbar" aria-label="Main"></nav>
      <div class="sr-only" id="ph-live" aria-live="polite"></div>
    </div>`;
  mounted = true;
  watchHeights();
  renderShell();
}

/**
 * The status bar's and the tab bar's real heights (--sb-h, --tb-h): sticky and fixed things sit against them, and
 * both change (chips, safe areas, the HUD hiding on the phone route).
 */
let observer = null;
function watchHeights() {
  observer?.disconnect();
  const sb = document.getElementById('statusbar');
  const tb = document.getElementById('tabbar');
  const set = () => {
    const root = document.documentElement.style;
    root.setProperty('--sb-h', `${Math.round(sb.getBoundingClientRect().height)}px`);
    const t = Math.round(tb.getBoundingClientRect().height);
    if (t) root.setProperty('--tb-h', `${t}px`);
  };
  set();
  if (typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(set);
    observer.observe(sb);
    observer.observe(tb);
  }
}

/** Says something to screen readers (new texts, the phone booting). */
export function announce(text) {
  const el = document.getElementById('ph-live');
  if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 40);
}

/** A text arrived while you are not looking at the phone: the Phone tab buzzes once. */
export function buzzPhone() {
  if (prefersReducedMotion()) return;
  for (const el of document.querySelectorAll('[data-key="tab-phone"], [data-key="nav-phone"]')) {
    el.classList.remove('is-buzzing');
    void el.offsetWidth;
    el.classList.add('is-buzzing');
    el.addEventListener('animationend', () => el.classList.remove('is-buzzing'), { once: true });
  }
}

export const viewRoot = () => document.getElementById('view');

/** The route on screen (a view name); the matching section lights up on the rail and the tab bar. */
export function setActiveNav(route) {
  current = route;
  renderShell(); // the nav and the status bar's portrait (lit on the Dossier)
}

/** Route and phone classes on the shell: the phone route hides the HUD on small screens (phone.css). */
function syncShellClasses(v) {
  const shell = document.querySelector('.shell');
  if (!shell) return;
  for (const c of [...shell.classList]) if (c.startsWith('route-') && c !== `route-${current}`) shell.classList.remove(c);
  shell.classList.add(`route-${current}`);
  const phone = !!v && hasPhone(v.state);
  shell.classList.toggle('has-phone', phone);
  shell.classList.toggle('no-phone', !phone);
}

function renderNav() {
  const v = store.view;
  if (!v) return;
  const now = serverNow();
  const runs = v.state.active || [];
  const isReady = (r) => r.endsAt <= now + 1000;
  const streetRuns = runs.filter(isStreetRun);
  const streetReady = streetRuns.filter(isReady).length;
  const jobsReady = runs.filter((r) => !isStreetRun(r) && isReady(r)).length;
  const phone = hasPhone(v.state);
  const unread = unreadCount(v);
  const section = sectionOf(current)?.id || null;
  const h = v.derived.hideout;
  // live.js keeps the dot honest between renders (data-cost toggles .is-short once a second).
  const canMove = economyAt(now).cash >= h.nextCost;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const badge = (id) => {
    if (id === 'street' && streetReady) return `<span class="badge badge--hot" title="${streetReady} ready to collect">${streetReady}<span class="sr-only"> ready to collect</span></span>`;
    if (id === 'street' && streetRuns.length) return `<span class="badge" title="${streetRuns.length} on the clock">${streetRuns.length}<span class="sr-only"> on the clock</span></span>`;
    if (id === 'phone') {
      if (!phone) return `<span class="tab__lock" aria-hidden="true">${icon('padlock')}</span>`;
      const n = jobsReady + unread;
      if (!n) return '';
      const says = [jobsReady && plural(jobsReady, 'job ready to collect', 'jobs ready to collect'), unread && plural(unread, 'unread text', 'unread texts')].filter(Boolean).join(', ');
      return `<span class="badge badge--hot" title="${esc(says)}">${n}<span class="sr-only">: ${esc(says)}</span></span>`;
    }
    if (id === 'hideout') {
      if (hideoutSeenLevel() >= h.level + 1) return '';
      return `<span class="${cls('navdot', !canMove && 'is-short')}" data-cost="${h.nextCost}" data-key="dot-${id}" title="You can afford a bigger hideout"><span class="sr-only">, you can afford a bigger hideout</span></span>`;
    }
    return '';
  };
  const href = (n) => `#/${n.routes[0]}`;
  const on = (n) => section === n.id;
  const locked = (n) => n.id === 'phone' && !phone;
  const label = (n) => (locked(n) ? ' aria-label="Phone, locked: buy a burner"' : '');
  syncShellClasses(v);
  morph(document.getElementById('rail-nav'), NAV.map((n) => `
    <li><a class="${cls('rail__link', on(n) && 'is-active', locked(n) && 'is-locked')}" href="${href(n)}" data-focus="${n.focus}" data-key="nav-${n.id}"${on(n) ? ' aria-current="page"' : ''}${label(n)}>
      ${icon(n.icon)}<span class="rail__label">${esc(n.label)}</span>${badge(n.id)}
    </a></li>`).join(''));

  morph(document.getElementById('tabbar'), NAV.map((n) => `
    <a class="${cls('tab', n.hero && 'tab--hero', on(n) && 'is-active', locked(n) && 'is-locked')}" href="${href(n)}" data-focus="${n.focus}" data-key="tab-${n.id}"${on(n) ? ' aria-current="page"' : ''}${label(n)}>
      <span class="tab__icon">${icon(n.icon)}</span><span class="tab__label">${esc(n.short || n.label)}</span>${badge(n.id)}
    </a>`).join(''));

  const s = v.state;
  const r = v.derived.rank;
  const me = current === 'dossier';
  morph(document.getElementById('rail-me'), `
    <a class="${cls('me-card', me && 'is-active')}" href="#/dossier" data-key="me-card" aria-label="Your dossier: ${esc(s.name)}, ${esc(r.title)}"${me ? ' aria-current="page"' : ''}>
      ${portrait({ ...s.avatar, role: 'boss' }, { size: 64, slot: 'rail', extra: 'me-card__face' })}
      <span class="me-card__text">
        <b class="me-card__name">${esc(s.name)}</b>
        <span class="me-card__rank">${icon(r.icon)}${esc(r.title)}</span>
        ${bar(r.progress, { extra: 'me-card__bar', label: 'Rank progress' })}
      </span>
    </a>`);
}

/** Projected change of stash / clean over the next hour (clamped like the server tick). */
export function hourlyFlow() {
  const now = serverNow();
  const a = economyAt(now);
  const b = economyAt(now + 3_600_000);
  return { stash: b.stash - a.stash, clean: b.clean - a.clean };
}

// wash: the stash is shrinking only because fronts move it into clean money. That is a transfer, not a loss, so
// it is not painted in the red of a real loss.
function rate(n, { wash = false } = {}) {
  if (Math.abs(n) < 0.5) return '<span class="rate rate--flat">steady</span>';
  if (wash && n < 0) return `<span class="rate rate--wash" title="Being washed into clean money">${esc(formatMoney(n, { sign: true }))}/h</span>`;
  return `<span class="${cls('rate', n < 0 && 'rate--neg')}">${esc(formatMoney(n, { sign: true }))}/h</span>`;
}

/**
 * The status chips (jail, laying low, a postponed event), for the status bar and for the phone's chip row under its
 * strip (the HUD is hidden on the phone route on small screens, so the phone carries them). Keys get a prefix.
 */
export function statusChips(v, now, { prefix = 'chip' } = {}) {
  const s = v.state;
  const phone = hasPhone(s);
  const chips = [];
  if (s.jail && s.jail.until > now) {
    chips.push(`<button class="schip schip--jail" type="button" data-act="bail-prompt" data-key="${prefix}-jail">
      ${icon('handcuffs')}<span><b>In jail</b> <span data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Release…">…</span></span><em>Bail</em></button>`);
  }
  if (s.layLowUntil && s.layLowUntil > now) {
    // The lay-low controls are in the phone's Black Market; before the burner the chip is just a timer.
    const inner = `${icon('shadow-follower')}<span><b>Laying low</b> <span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Done">…</span></span>`;
    chips.push(phone ? `<a class="schip schip--low" href="#/phone/market" data-key="${prefix}-low">${inner}</a>` : `<span class="schip schip--low" data-key="${prefix}-low">${inner}</span>`);
  }
  if (v.event && document.documentElement.classList.contains('event-snoozed')) {
    chips.push(`<button class="schip schip--event" type="button" data-act="open-event" data-key="${prefix}-event">${icon('envelope')}<span><b>Someone wants a word</b></span></button>`);
  }
  return chips;
}

function renderStatus() {
  const v = store.view;
  if (!v) return;
  const s = v.state;
  const d = v.derived;
  const now = serverNow();
  const eco = economyAt(now);
  const flow = hourlyFlow();
  const phone = hasPhone(s);
  // Most of what leaves the stash is going to the laundry, so the stash's minus is a transfer, not a loss. Judged
  // from the hourly rates (an hour's projection would let the payroll eat a small stash before the laundry runs).
  // When wages are what mostly drains it, the red stays.
  const m = d.mods;
  const washing = flow.stash < 0 && m.launderPerHour > Math.max(0, m.wagesPerHour + m.upkeepPerHour - m.dirtyPerHour);
  const r = d.rank;
  const heatLvl = heatLevel(Math.round(Math.max(0, Math.min(100, eco.heat))));
  const chips = statusChips(v, now);
  // The Ledger is a phone app: before the burner your position is shown, not linked.
  const posInner = `${icon('laurels-trophy')}<span><b>#${d.position}</b> <em class="hide-sm">on The Ledger</em></span>`;
  const pos = !d.position ? ''
    : phone ? `<a class="schip schip--pos" href="#/phone/ledger" data-key="chip-pos" title="Your position on The Ledger">${posInner}</a>`
    : `<span class="schip schip--pos" data-key="chip-pos-x" title="Your position on The Ledger">${posInner}</span>`;
  morph(document.getElementById('statusbar'), `
    <a class="${cls('status-me', current === 'dossier' && 'is-active')}" href="#/dossier" aria-label="Your dossier" title="Your dossier" data-key="sb-me"${current === 'dossier' ? ' aria-current="page"' : ''}>${portrait({ ...s.avatar, role: 'boss' }, { size: 64, slot: 'sb', extra: 'status-me__face' })}</a>
    <div class="sb sb--stash" data-focus="status-cash" data-key="sb-stash" title="Dirty cash: the police can seize part of it on a bust">
      ${medal('money-stack', { size: 'sm' })}
      <div class="sb__text"><span class="sb__label">Stash <em>dirty</em></span><b class="${cls('sb__value', isZeroMoney(eco.stash) && 'is-zero')}" data-live="stash">${esc(liveMoney(eco.stash))}</b>${rate(flow.stash, { wash: washing })}</div>
    </div>
    <div class="sb sb--clean" data-focus="status-cash" data-key="sb-clean" title="Clean money: untouchable">
      ${medal('bank', { size: 'sm', tone: 'bone' })}
      <div class="sb__text"><span class="sb__label">Clean <em>safe</em></span><b class="${cls('sb__value', isZeroMoney(eco.clean) && 'is-zero')}" data-live="clean">${esc(liveMoney(eco.clean))}</b>${rate(flow.clean)}</div>
    </div>
    <div class="sb sb--heat" data-focus="status-heat" data-key="sb-heat" title="${esc(heatLvl.desc)}">
      ${medal('flame', { size: 'sm', tone: 'ember' })}
      <div class="sb__text sb__text--grow">
        <span class="sb__label">Heat <em data-heat-label>${esc(heatLvl.label)}</em><b class="sb__num" data-live="heat">${Math.round(eco.heat)}</b></span>
        ${heatGauge(eco.heat)}
      </div>
    </div>
    <a class="sb sb--rank" href="#/dossier" data-key="sb-rank" title="Respect ${esc(formatNumber(Math.floor(s.respect)))} / ${esc(formatNumber(Math.round(r.next)))}">
      ${medal(r.icon, { size: 'sm' })}
      <div class="sb__text sb__text--grow">
        <span class="sb__label">Rank <em>${esc(r.title)}</em></span>
        ${bar(r.progress, { extra: 'sb__bar', label: 'Respect to next rank' })}
        <span class="sb__sub">${esc(formatNumber(Math.floor(s.respect)))} / ${esc(formatNumber(Math.round(r.next)))} respect</span>
      </div>
    </a>
    ${chips.length ? `<div class="sb-chips" data-key="sb-chips">${chips.join('')}</div>` : ''}${pos}
    ${musicToggle({ extra: 'music-btn--round sb-music', key: 'sb-music' })}
    ${net === 'offline' ? `<div class="netbar" data-key="sb-net" role="status">${icon('radio-tower')}<span><b>Lost contact with the city.</b> <em>Retrying…</em></span><button class="btn btn--ghost btn--sm" type="button" data-act="net-retry">Retry now</button></div>` : ''}`);
}

export function renderShell() {
  if (!mounted || !store.view) return;
  renderNav();
  renderStatus();
}

