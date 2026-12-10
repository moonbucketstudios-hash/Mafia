// The signed-in app frame: desktop nav rail + top status bar, mobile compact status bar + bottom tab bar, and the
// sub-page bar under the status bar (Business: Fronts | Black Market; The Ledger: Rankings | The Wire).
// The status bar's numbers are live (rolling counters, heat gauge, countdown chips) via live.js.
import { formatMoney, formatNumber } from '/shared/format.js';
import { heatLevel } from '/shared/formulas.js';
import { store, serverNow, economyAt, hideoutSeenLevel } from './store.js';
import { esc, cls } from './util.js';
import { icon, medal, portrait, bar, heatGauge } from './ui.js';
import { morph } from './morph.js';
import { liveMoney, isZeroMoney } from './live.js';
import { musicToggle } from './music.js';

/**
 * The five sections, identical on the desktop rail and the phone tab bar. `routes` are the views a section covers
 * (the first is where its tab leads); `sub` are its sub-pages, shown as a segmented bar under the status bar.
 * `focus` keys let the tutorial spotlight a section (shared/content.js TUTORIAL). The Dossier has no tab: it opens
 * from your portrait (the rail's profile card, the phone status bar) and from the rank block.
 */
export const NAV = [
  { id: 'hideout', label: 'Hideout', icon: 'family-house', focus: 'hideout', routes: ['hideout'] },
  { id: 'ops', label: 'Operations', short: 'Ops', icon: 'pistol-gun', focus: 'operations', routes: ['ops'] },
  { id: 'crew', label: 'Crew', icon: 'meeple-group', focus: 'crew', routes: ['crew'] },
  {
    id: 'business', label: 'Business', icon: 'briefcase', focus: 'business fronts market', routes: ['fronts', 'market'],
    sub: [{ route: 'fronts', label: 'Fronts', icon: 'shop' }, { route: 'market', label: 'Black Market', icon: 'swap-bag' }]
  },
  {
    id: 'ledger', label: 'The Ledger', short: 'Ledger', icon: 'black-book', focus: 'ledger wire', routes: ['ledger', 'wire', 'player'],
    sub: [{ route: 'ledger', label: 'Rankings', icon: 'laurels-trophy' }, { route: 'wire', label: 'The Wire', icon: 'newspaper' }]
  }
];
/** The section a route belongs to (null for the Dossier, which hangs off your portrait). */
export const sectionOf = (route) => NAV.find((n) => n.routes.includes(route)) || null;

let mounted = false;
let current = 'hideout'; // the route on screen (hideout, fronts, wire, dossier…)
let net = null; // null | 'offline'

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
        <nav class="subnav" id="subnav" hidden></nav>
        <main class="content" id="view" tabindex="-1"></main>
      </div>
      <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
    </div>`;
  mounted = true;
  watchStatusHeight();
  renderShell();
}

/** The sticky sub-page bar sits right under the sticky status bar, whose height changes (chips, phones). */
let sbObserver = null;
function watchStatusHeight() {
  sbObserver?.disconnect();
  const bar = document.getElementById('statusbar');
  const set = () => document.documentElement.style.setProperty('--sb-h', `${Math.round(bar.getBoundingClientRect().height)}px`);
  set();
  if (typeof ResizeObserver === 'function') {
    sbObserver = new ResizeObserver(set);
    sbObserver.observe(bar);
  }
}

export const viewRoot = () => document.getElementById('view');

/** The route on screen (a view name); the matching section lights up on the rail and the tab bar. */
export function setActiveNav(route) {
  current = route;
  renderShell(); // the nav and the status bar's portrait (lit on the Dossier)
}

function readyRuns(v, now) {
  return (v.state.active || []).filter((r) => r.endsAt <= now + 1000).length;
}

function renderNav() {
  const v = store.view;
  if (!v) return;
  const now = serverNow();
  const ready = readyRuns(v, now);
  const section = sectionOf(current)?.id || null;
  const h = v.derived.hideout;
  // live.js keeps the dot honest between renders (data-cost toggles .is-short once a second).
  const canMove = economyAt(now).cash >= h.nextCost;
  const badge = (id) => {
    if (id === 'ops' && ready) return `<span class="badge badge--hot" title="${ready} ready to collect">${ready}<span class="sr-only"> ready to collect</span></span>`;
    if (id === 'ops' && v.state.active.length) return `<span class="badge" title="${v.state.active.length} on the clock">${v.state.active.length}<span class="sr-only"> on the clock</span></span>`;
    if (id === 'hideout') {
      if (hideoutSeenLevel() >= h.level + 1) return '';
      return `<span class="${cls('navdot', !canMove && 'is-short')}" data-cost="${h.nextCost}" data-key="dot-${id}" title="You can afford a bigger hideout"><span class="sr-only">, you can afford a bigger hideout</span></span>`;
    }
    return '';
  };
  const href = (n) => `#/${n.routes[0]}`;
  const on = (n) => section === n.id;
  morph(document.getElementById('rail-nav'), NAV.map((n) => `
    <li><a class="${cls('rail__link', on(n) && 'is-active')}" href="${href(n)}" data-focus="${n.focus}" data-key="nav-${n.id}"${on(n) ? ' aria-current="page"' : ''}>
      ${icon(n.icon)}<span class="rail__label">${esc(n.label)}</span>${badge(n.id)}
    </a></li>`).join(''));

  morph(document.getElementById('tabbar'), NAV.map((n) => `
    <a class="${cls('tab', on(n) && 'is-active')}" href="${href(n)}" data-focus="${n.focus}" data-key="tab-${n.id}"${on(n) ? ' aria-current="page"' : ''}>
      <span class="tab__icon">${icon(n.icon)}</span><span class="tab__label">${esc(n.short || n.label)}</span>${badge(n.id)}
    </a>`).join(''));

  renderSubnav(sectionOf(current));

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

/** Segmented sub-page bar (Fronts | Black Market, Rankings | The Wire); hidden for sections without sub-pages. */
function renderSubnav(sec) {
  const el = document.getElementById('subnav');
  if (!el) return;
  if (!sec?.sub) {
    if (!el.hidden) { el.hidden = true; el.replaceChildren(); }
    return;
  }
  el.hidden = false;
  el.setAttribute('aria-label', sec.label.replace(/^The /, ''));
  el.dataset.section = sec.id;
  morph(el, `<div class="subnav__in" data-key="sub-${sec.id}">
    <span class="subnav__section" aria-hidden="true">${icon(sec.icon)}${esc(sec.label)}</span>
    ${sec.sub.map((p) => `<a class="${cls('subnav__link', current === p.route && 'is-active')}" href="#/${p.route}" data-key="sub-${p.route}"${current === p.route ? ' aria-current="page"' : ''}>${icon(p.icon)}<span>${esc(p.label)}</span></a>`).join('')}
  </div>`);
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

function renderStatus() {
  const v = store.view;
  if (!v) return;
  const s = v.state;
  const d = v.derived;
  const now = serverNow();
  const eco = economyAt(now);
  const flow = hourlyFlow();
  // Most of what leaves the stash is going to the laundry, so the stash's minus is a transfer, not a loss. Judged
  // from the hourly rates (an hour's projection would let the payroll eat a small stash before the laundry runs).
  // When wages are what mostly drains it, the red stays.
  const m = d.mods;
  const washing = flow.stash < 0 && m.launderPerHour > Math.max(0, m.wagesPerHour + m.upkeepPerHour - m.dirtyPerHour);
  const r = d.rank;
  const heatLvl = heatLevel(Math.round(Math.max(0, Math.min(100, eco.heat))));
  const chips = [];
  if (s.jail && s.jail.until > now) {
    chips.push(`<button class="schip schip--jail" type="button" data-act="bail-prompt" data-key="chip-jail">
      ${icon('handcuffs')}<span><b>In jail</b> <span data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Release…">…</span></span><em>Bail</em></button>`);
  }
  if (s.layLowUntil && s.layLowUntil > now) {
    chips.push(`<a class="schip schip--low" href="#/market" data-key="chip-low">${icon('shadow-follower')}<span><b>Laying low</b> <span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Done">…</span></span></a>`);
  }
  if (v.event && document.documentElement.classList.contains('event-snoozed')) {
    chips.push(`<button class="schip schip--event" type="button" data-act="open-event" data-key="chip-event">${icon('envelope')}<span><b>Someone wants a word</b></span></button>`);
  }
  const pos = d.position ? `<a class="schip schip--pos" href="#/ledger" data-key="chip-pos" title="Your position on The Ledger">${icon('laurels-trophy')}<span><b>#${d.position}</b> <em class="hide-sm">on The Ledger</em></span></a>` : '';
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

