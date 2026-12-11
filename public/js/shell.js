// The signed-in app frame: desktop nav rail + top status bar, mobile compact status bar + bottom tab bar, and the
// sub-page bar under the status bar (Crew: Roster | Recruit; Business: Fronts | Black Market; The Ledger: Rankings |
// The Wire). Five sections (Hideout, Operations, Crew, Business, The Ledger). The phone is not a section: it is the
// handset in your pocket (pocket.js: at the right end of the tab bar on phones, the bottom-right corner on a desk,
// and a rail entry on desktop) that opens the phone (#/phone, docs/PHONE.md) and comes back to where you were. The
// status bar's numbers are live (rolling counters, heat gauge, countdown chips) via live.js.
import { formatMoney, formatNumber } from '/shared/format.js';
import { heatLevel, hasPhone } from '/shared/formulas.js';
import { store, serverNow, economyAt, hideoutSeenLevel } from './store.js';
import { esc, cls } from './util.js';
import { icon, medal, portrait, bar, heatGauge } from './ui.js';
import { morph } from './morph.js';
import { liveMoney, isZeroMoney } from './live.js';
import { musicToggle } from './music.js';
import { unreadCount } from './phonebook.js';
import { pocketHtml, pocketRing, pocketQuiet, onPocketChange, isBuzzing } from './pocket.js';
import { pocketPill } from './play/kinds/index.js';

/**
 * The five sections, identical on the desktop rail and the phone tab bar. `routes` are the views a section covers
 * (the first is where its tab leads); `sub` are its sub-pages, shown as a segmented bar under the status bar (a page
 * is a view, or a view and its first param: 'crew/recruit'). `focus` keys let the tutorial spotlight a section
 * (shared/content.js TUTORIAL). The Dossier has no tab: it opens from your portrait (the rail's profile card, the
 * status bar) and from the rank block.
 */
export const NAV = [
  { id: 'hideout', label: 'Hideout', icon: 'family-house', focus: 'hideout', routes: ['hideout'] },
  { id: 'ops', label: 'Operations', short: 'Ops', icon: 'pistol-gun', focus: 'operations street', routes: ['ops'] },
  {
    id: 'crew', label: 'Crew', icon: 'fedora-crew', focus: 'crew', routes: ['crew'],
    sub: [{ route: 'crew', label: 'Roster', icon: 'id-card' }, { route: 'crew/recruit', label: 'Recruit', icon: 'team-upgrade', count: 'recruits' }]
  },
  {
    id: 'business', label: 'Business', icon: 'briefcase', focus: 'business fronts market', routes: ['fronts', 'market'],
    sub: [{ route: 'fronts', label: 'Fronts', icon: 'shop' }, { route: 'market', label: 'Black Market', icon: 'swap-bag' }]
  },
  {
    id: 'ledger', label: 'The Ledger', short: 'Ledger', icon: 'black-book', focus: 'ledger wire', routes: ['ledger', 'wire', 'player'],
    sub: [{ route: 'ledger', label: 'Rankings', icon: 'laurels-trophy' }, { route: 'wire', label: 'The Wire', icon: 'newspaper' }]
  }
];
/** The section a route belongs to (null for the phone and the Dossier, which have no tab). */
export const sectionOf = (route) => NAV.find((n) => n.routes.includes(route)) || null;

let mounted = false;
let current = 'hideout'; // the route on screen (hideout, ops, fronts, phone, dossier…)
let page = 'hideout'; // the sub-page on screen: the route, or route/param for a page inside a view ('crew/recruit')
let net = null; // null | 'offline'
let back = { hash: '#/hideout', route: 'hideout', page: 'hideout' }; // the last page that was not the phone: where the phone goes back to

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
        <nav class="subnav" id="subnav" hidden></nav>
        <main class="content" id="view" tabindex="-1"></main>
      </div>
      <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
      <div class="pocket" id="pocket"></div>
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

/**
 * Texts arrived while you are not looking at the phone: the handset in your pocket buzzes (a glow instead of the shake
 * with reduced motion), lifts and slides out a bubble with the newest one; the rail's Phone entry shakes with it.
 */
export function buzzPhone(fresh = []) {
  const list = Array.isArray(fresh) ? fresh : [fresh];
  if (!list.length) return;
  pocketRing(list);
  announce(list.length > 1 ? `${list.length} new texts on your phone.` : 'New text on your phone.');
}
onPocketChange(() => { if (mounted && store.view) { renderPocket(); renderNav(); } });

export const viewRoot = () => document.getElementById('view');

/** The sub-page a route and its params show: 'crew/recruit' when the section lists it, else the route. */
function pageOf(route, params = []) {
  const deep = params[0] ? `${route}/${params[0]}` : '';
  return deep && sectionOf(route)?.sub?.some((x) => x.route === deep) ? deep : route;
}

/** The route on screen (a view name, and its params); the matching section lights up on the rail and the tab bar. */
export function setActiveNav(route, params = []) {
  current = route;
  page = pageOf(route, params);
  // Every page but the phone is a place to come back to: the phone's way out leads there.
  if (route !== 'phone') back = { hash: location.hash || `#/${route}`, route, page };
  else pocketQuiet(); // the phone is out: no bubble beside an empty pocket
  renderShell(); // the nav, the status bar's portrait (lit on the Dossier) and the pocket
}

/** Where the phone goes back to (the page you opened it from), and that page's short name. */
export function phoneReturn() {
  const sec = sectionOf(back.route);
  const sub = sec?.sub?.find((x) => x.route === back.page && x.route !== sec.routes[0]);
  const label = back.route === 'dossier' || back.route === 'player' ? 'Dossier'
    : sub ? sub.label : sec ? (sec.short || sec.label) : 'Hideout';
  return { href: back.hash, label };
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
  const ready = runs.filter((r) => r.endsAt <= now + 1000).length;
  const section = sectionOf(current)?.id || null;
  const h = v.derived.hideout;
  // live.js keeps the dot honest between renders (data-cost toggles .is-short once a second).
  const canMove = economyAt(now).cash >= h.nextCost;
  const badge = (id) => {
    if (id === 'ops' && ready) return `<span class="badge badge--hot" title="${ready} ready to collect">${ready}<span class="sr-only"> ready to collect</span></span>`;
    if (id === 'ops' && runs.length) return `<span class="badge" title="${runs.length} on the clock">${runs.length}<span class="sr-only"> on the clock</span></span>`;
    if (id === 'hideout') {
      if (hideoutSeenLevel() >= h.level + 1) return '';
      return `<span class="${cls('navdot', !canMove && 'is-short')}" data-cost="${h.nextCost}" data-key="dot-${id}" title="You can afford a bigger hideout"><span class="sr-only">, you can afford a bigger hideout</span></span>`;
    }
    return '';
  };
  const href = (n) => `#/${n.routes[0]}`;
  const on = (n) => section === n.id;
  syncShellClasses(v);
  const ph = phoneButton(v);
  morph(document.getElementById('rail-nav'), NAV.map((n) => `
    <li><a class="${cls('rail__link', on(n) && 'is-active')}" href="${href(n)}" data-focus="${n.focus}" data-key="nav-${n.id}"${on(n) ? ' aria-current="page"' : ''}>
      ${icon(n.icon)}<span class="rail__label">${esc(n.label)}</span>${badge(n.id)}
    </a></li>`).join('') + `
    <li class="rail__sep" aria-hidden="true"></li>
    <li><a class="${cls('rail__link rail__link--phone', current === 'phone' && 'is-active', !ph.phone && 'is-locked', isBuzzing() && 'is-buzzing')}" href="#/phone" data-key="nav-phone" data-sfx="open" aria-label="${esc(ph.aria)}"${current === 'phone' ? ' aria-current="page"' : ''}>
      ${icon('smartphone')}<span class="rail__label">Phone</span>${ph.badge}
    </a></li>`);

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

/**
 * The rail entry's badge and label (desktop; the handset in the pocket draws its own). Before the burner a padlock
 * disc; after it, the unread texts in ember (a new text also shakes it, buzzPhone).
 */
function phoneButton(v) {
  const phone = hasPhone(v.state);
  const unread = phone ? unreadCount(v) : 0;
  const aria = !phone ? 'Phone, locked: buy a burner' : unread ? `Phone, ${unread} unread text${unread > 1 ? 's' : ''}` : 'Phone';
  const badge = !phone ? `<span class="tab__lock" aria-hidden="true">${icon('padlock')}</span>`
    : unread ? `<span class="badge badge--hot" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>` : '';
  return { phone, unread, aria, badge };
}

/** A sub-page's count (the Recruit tab: the candidates looking for work). */
function subCount(p, v) {
  if (p.count !== 'recruits') return '';
  const n = v.state.recruits?.list?.length || 0;
  return n ? `<span class="badge subnav__n" title="${n} looking for work">${n}<span class="sr-only"> looking for work</span></span>` : '';
}

/** Segmented sub-page bar (Roster | Recruit, Fronts | Black Market, Rankings | The Wire); hidden for sections without. */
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
  const on = current === 'player' ? 'ledger' : page;
  const key = (r) => r.replace('/', '-');
  morph(el, `<div class="subnav__in" data-key="sub-${sec.id}">
    <span class="subnav__section" aria-hidden="true">${icon(sec.icon)}${esc(sec.label)}</span>
    ${sec.sub.map((p) => `<a class="${cls('subnav__link', on === p.route && 'is-active')}" href="#/${p.route}" data-key="sub-${key(p.route)}" data-focus="${key(p.route)}"${on === p.route ? ' aria-current="page"' : ''}>${icon(p.icon)}<span>${esc(p.label)}</span>${subCount(p, store.view)}</a>`).join('')}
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

/**
 * The status chips (jail, laying low, a postponed event), for the status bar and for the phone's chip row under its
 * strip (the HUD is hidden on the phone route on small screens, so the phone carries them). Keys get a prefix.
 */
export function statusChips(v, now, { prefix = 'chip', lowHref = '#/market' } = {}) {
  const s = v.state;
  const chips = [];
  if (s.jail && s.jail.until > now) {
    chips.push(`<button class="schip schip--jail" type="button" data-act="bail-prompt" data-key="${prefix}-jail">
      ${icon('handcuffs')}<span><b>In jail</b> <span data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Release…">…</span></span><em>Bail</em></button>`);
  }
  if (s.layLowUntil && s.layLowUntil > now) {
    // The lay-low controls are on the Black Market (the page; inside the phone, its app).
    chips.push(`<a class="schip schip--low" href="${lowHref}" data-key="${prefix}-low">${icon('shadow-follower')}<span><b>Laying low</b> <span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="Done">…</span></span></a>`);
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
  // Most of what leaves the stash is going to the laundry, so the stash's minus is a transfer, not a loss. Judged
  // from the hourly rates (an hour's projection would let the payroll eat a small stash before the laundry runs).
  // When wages are what mostly drains it, the red stays.
  const m = d.mods;
  const washing = flow.stash < 0 && m.launderPerHour > Math.max(0, m.wagesPerHour + m.upkeepPerHour - m.dirtyPerHour);
  const r = d.rank;
  const heatLvl = heatLevel(Math.round(Math.max(0, Math.min(100, eco.heat))));
  const chips = statusChips(v, now);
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

/** The handset in your pocket (pocket.js); on the phone route its slot puts the phone away. */
function renderPocket() {
  const el = document.getElementById('pocket');
  if (!el || !store.view) return;
  morph(el, pocketHtml(store.view, { onPhone: current === 'phone', back: phoneReturn() }));
  renderPocketPill(el);
}

/** A play kind's pill (a street tip's fuse): a slot of its own beside the handset, never on it, only while there is one. */
function renderPocketPill(pocket) {
  const html = pocketPill(store.view, serverNow(), { route: current });
  let el = document.getElementById('pocket-pill');
  if (!html) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'pocket-pill';
    el.className = 'pocket-pill';
    pocket.after(el);
  }
  morph(el, html);
}

export function renderShell() {
  if (!mounted || !store.view) return;
  renderNav();
  renderStatus();
  renderPocket();
}

