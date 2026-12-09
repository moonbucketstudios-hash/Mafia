// The signed-in app frame: desktop nav rail + top status bar, mobile compact status bar + bottom tab bar.
// The status bar's numbers are live (rolling counters, heat gauge, countdown chips) via live.js.
import { formatMoney, formatNumber } from '/shared/format.js';
import { heatLevel } from '/shared/formulas.js';
import { store, serverNow, economyAt } from './store.js';
import { esc, cls } from './util.js';
import { icon, medal, portrait, bar, heatGauge } from './ui.js';
import { morph } from './morph.js';
import { liveMoney } from './live.js';
import { musicToggle } from './music.js';

export const NAV = [
  { id: 'hideout', label: 'Hideout', icon: 'family-house', focus: 'hideout' },
  { id: 'ops', label: 'Operations', short: 'Ops', icon: 'pistol-gun', focus: 'operations' },
  { id: 'crew', label: 'Crew', icon: 'meeple-group', focus: 'crew' },
  { id: 'fronts', label: 'Fronts', icon: 'shop', focus: 'fronts' },
  { id: 'market', label: 'Black Market', short: 'Market', icon: 'swap-bag', focus: 'market', more: true },
  { id: 'ledger', label: 'The Ledger', short: 'Ledger', icon: 'black-book', focus: 'ledger', more: true },
  { id: 'wire', label: 'The Wire', short: 'Wire', icon: 'newspaper', focus: 'wire', more: true },
  { id: 'dossier', label: 'Dossier', icon: 'id-card', focus: 'dossier', more: true }
];
const MORE_IDS = NAV.filter((n) => n.more).map((n) => n.id);

let mounted = false;
let current = 'hideout';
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
        <main class="content" id="view" tabindex="-1"></main>
      </div>
      <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
    </div>`;
  mounted = true;
  renderShell();
}

export const viewRoot = () => document.getElementById('view');

export function setActiveNav(id) {
  current = id;
  if (mounted) renderNav();
}

function readyRuns(v, now) {
  return (v.state.active || []).filter((r) => r.endsAt <= now + 1000).length;
}

function renderNav() {
  const v = store.view;
  if (!v) return;
  const now = serverNow();
  const ready = readyRuns(v, now);
  const badge = (id) => {
    if (id === 'ops' && ready) return `<span class="badge badge--hot" title="${ready} ready to collect">${ready}</span>`;
    if (id === 'ops' && v.state.active.length) return `<span class="badge">${v.state.active.length}</span>`;
    return '';
  };
  const railNav = document.getElementById('rail-nav');
  morph(railNav, NAV.map((n) => `
    <li><a class="${cls('rail__link', current === n.id && 'is-active')}" href="#/${n.id}" data-focus="${n.focus}" data-key="nav-${n.id}"${current === n.id ? ' aria-current="page"' : ''}>
      ${icon(n.icon)}<span class="rail__label">${esc(n.label)}</span>${badge(n.id)}
    </a></li>`).join(''));

  const moreActive = MORE_IDS.includes(current) || current === 'player';
  const tabs = NAV.filter((n) => !n.more).map((n) => `
    <a class="${cls('tab', current === n.id && 'is-active')}" href="#/${n.id}" data-focus="${n.focus}" data-key="tab-${n.id}"${current === n.id ? ' aria-current="page"' : ''}>
      <span class="tab__icon">${icon(n.icon)}${badge(n.id)}</span><span class="tab__label">${esc(n.short || n.label)}</span>
    </a>`).join('') + `
    <button class="${cls('tab', moreActive && 'is-active')}" type="button" data-act="more" data-focus="market ledger wire dossier" data-key="tab-more" aria-haspopup="dialog">
      <span class="tab__icon">${icon('settings-knobs')}</span><span class="tab__label">More</span>
    </button>`;
  morph(document.getElementById('tabbar'), tabs);

  const s = v.state;
  const r = v.derived.rank;
  morph(document.getElementById('rail-me'), `
    <a class="me-card" href="#/dossier" data-key="me-card">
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

function rate(n) {
  if (Math.abs(n) < 0.5) return '<span class="rate rate--flat">steady</span>';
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
    <a class="status-brand" href="#/hideout" aria-label="Hideout" data-key="sb-brand"><span class="brand-mark">${icon('gun-rose')}</span></a>
    <div class="sb sb--stash" data-focus="status-cash" data-key="sb-stash" title="Dirty cash: the police can seize part of it on a bust">
      ${medal('money-stack', { size: 'sm' })}
      <div class="sb__text"><span class="sb__label">Stash <em>dirty</em></span><b class="sb__value" data-live="stash">${esc(liveMoney(eco.stash))}</b>${rate(flow.stash)}</div>
    </div>
    <div class="sb sb--clean" data-focus="status-cash" data-key="sb-clean" title="Clean money: untouchable">
      ${medal('bank', { size: 'sm', tone: 'bone' })}
      <div class="sb__text"><span class="sb__label">Clean <em>safe</em></span><b class="sb__value" data-live="clean">${esc(liveMoney(eco.clean))}</b>${rate(flow.clean)}</div>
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

