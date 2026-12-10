// The Phone: the hub of the game once you own a burner (docs/PHONE.md). One view, #/phone[/<app>[/…]]:
//   - before the burner: the "No phone" screen at Two-Tone's pawn counter, one button to buy it;
//   - the first time after: a short boot sequence (black glass, SIM found, the apps pop in, the first text);
//   - then the home screen (live widgets, the app grid, the dock) and the apps, which reuse the game's views
//     (Jobs, Crew, Black Market, Fronts, The Ledger, The Wire) plus Messages, Contacts and Settings.
// The same markup serves both layouts: on phones the stage, the device and its screen dissolve (display: contents)
// and the phone fills the page above the tab bar; on desktop it is a handset on a dark desk (phone.css).
import { hasPhone, phoneAppRank, rankTitle, rankThreshold, upgradeCost, heatLevel, FRONTS_BY_ID, OPS_BY_ID } from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion } from '../util.js';
import { icon, medal, portrait, npcPortrait, bar } from '../ui.js';
import { store, economyAt, liveState } from '../store.js';
import { remote, fetchRemote } from '../remote.js';
import { act, registerActions } from '../actions.js';
import { liveMoney, isZeroMoney, phoneTime } from '../live.js';
import { hourlyFlow, statusChips, isOffline, announce, buzzPhone } from '../shell.js';
import { installWallpaper, installWideWallpaper } from '../wallpaper.js';
import { isBooted, markBooted, deliverTexts, unreadCount, appSeen, markAppSeen, seedApps, needsAppSeed } from '../phonebook.js';
import { burnerSVG } from './phone-art.js';
import { textTone, musicToggle, musicVolume } from '../music.js';
import { sfxToggle, sfxVolume } from '../sfx.js';
import { jobsView, isStreetRun, workRoute } from './ops.js';
import crewView from './crew.js';
import marketView, { payrollSection } from './market.js';
import frontsView from './fronts.js';
import { ledgerView, wireView } from './ledger.js';
import { playerView } from './dossier.js';
import { messagesApp, contactOf, threadIds, onMessagesChange } from './messages.js';
import { WIRE_KIND_LABEL, wireHot } from './common.js';
import { row, group, glyph, face, chevron as rowChevron, pill } from './phone-kit.js';

// ───────────────────────────── the apps ─────────────────────────────
/** Every app: label (the dock uses `short`), glyph, and for apps that open later a line for the locked preview. */
export const APPS = {
  jobs: { label: 'Jobs', ic: 'pistol-gun', desc: 'Product, iron, the avenue: the real work comes in by phone.' },
  crew: { label: 'Crew', ic: 'fedora-crew' },
  market: { label: 'Black Market', short: 'Market', ic: 'swap-bag' },
  msgs: { label: 'Messages', ic: 'chat-bubble' },
  fronts: { label: 'Fronts', ic: 'shop', desc: 'Buy a laundromat and wash your dirty money clean.' },
  contacts: { label: 'Contacts', ic: 'id-card', desc: 'Cops, clerks and judges who take an envelope and look the other way.' },
  ledger: { label: 'The Ledger', short: 'Ledger', ic: 'black-book' },
  wire: { label: 'The Wire', ic: 'newspaper' },
  settings: { label: 'Settings', ic: 'settings-knobs' }
};
const DOCK = ['jobs', 'crew', 'market', 'msgs'];
const GRID = ['fronts', 'contacts', 'ledger', 'settings'];
const isApp = (id) => Object.hasOwn(APPS, id);

/** The rank an app opens at: the lowest rank of anything inside it (shared/formulas.js phoneAppRank). */
export const appUnlockRank = (id) => phoneAppRank(id);
const isOpen = (id, v) => v.derived.rank.index >= appUnlockRank(id);

const contactsView = {
  render({ view: v }) {
    const rows = threadIds().map((id) => {
      const c = contactOf(id);
      return row({
        key: `ct-${id}`, href: `#/phone/msgs/${id}`,
        lead: face(npcPortrait(c.npc, { size: 96 })),
        title: esc(c.name), sub: esc(c.title), value: `<span class="prow__hint">${icon('chat-bubble')}Texts</span>`
      });
    });
    return `<div class="view view--contacts">${group(rows, { head: 'Your people', key: 'g-people' })}${payrollSection(v)}</div>`;
  }
};

const settingsView = {
  render({ view: v }) {
    const s = v.state;
    const r = v.derived.rank;
    const profile = row({
      key: 'ph-profile', href: '#/dossier', extra: 'prow--profile',
      lead: face(portrait({ ...s.avatar, role: 'boss' }, { size: 112, slot: 'ph-profile' }), 'pface--lg'),
      title: esc(s.name), sub: `${icon(r.icon)}${esc(r.title)} · Open your dossier`
    });
    const sound = [
      `<li class="prow has-lead" data-key="set-music"><div class="prow__main">${glyph('saxophone')}<span class="prow__text"><span class="prow__title">Music</span><span class="prow__sub">"Smooth Criminals", on a loop<span class="kbd-hint"> · <kbd>M</kbd></span></span></span></div>
        <div class="prow__trail">${musicToggle({ extra: 'pswitch', key: 'set-music-sw' })}</div></li>`,
      `<li class="prow has-lead prow--vol" data-key="set-vol"><div class="prow__main">${glyph('sound-on')}${musicVolume()}</div></li>`,
      `<li class="prow has-lead" data-key="set-sfx"><div class="prow__main">${glyph('siren')}<span class="prow__text"><span class="prow__title">Sound effects</span><span class="prow__sub">Taps, typing, cash and sirens</span></span></div>
        <div class="prow__trail">${sfxToggle({ extra: 'pswitch', key: 'set-sfx-sw' })}</div></li>`,
      `<li class="prow has-lead prow--vol" data-key="set-sfx-vol"><div class="prow__main">${glyph('sound-on')}${sfxVolume()}</div></li>`
    ];
    const account = [
      row({ key: 'set-out', act: 'signout', chev: false, lead: glyph('exit-door'), title: 'Sign out' }),
      row({ key: 'set-out-all', act: 'signout-all', chev: false, lead: glyph('padlock', 'ember'), title: 'Sign out everywhere', sub: 'Every phone and browser on this boss', extra: 'prow--danger' })
    ];
    return `<div class="view view--settings">
      ${group(profile, { key: 'g-profile' })}
      ${group(sound, { head: 'Sound', key: 'g-sound' })}
      ${group(account, { head: 'Account', key: 'g-account' })}
    </div>`;
  }
};

/** The view module that draws an app's body, and the params it gets. */
function bodyFor(app, sub) {
  switch (app) {
    case 'jobs': return { view: jobsView, params: sub };
    case 'crew': return { view: crewView, params: sub };
    case 'market': return { view: marketView, params: [] };
    case 'fronts': return { view: frontsView, params: [] };
    case 'contacts': return { view: contactsView, params: [] };
    case 'ledger': return sub[0] ? { view: playerView, params: [sub[0]] } : { view: ledgerView, params: [] };
    case 'wire': return { view: wireView, params: [] };
    case 'msgs': return { view: messagesApp, params: sub };
    case 'settings': return { view: settingsView, params: [] };
    default: return null;
  }
}

/** Where Back (and Esc) goes from a page: a nested page goes to its app, an app to the home screen. */
function parentOf(app, sub) {
  if (app === 'ledger' && sub[0]) return { href: '#/phone/ledger', label: 'Back to The Ledger', short: 'Ledger' };
  if (app === 'msgs' && sub[0]) return { href: '#/phone/msgs', label: 'Back to Messages', short: 'Messages' };
  return { href: '#/phone', label: 'Back to the home screen', short: 'Home' };
}

function parse(params = []) {
  const app = isApp(params[0]) ? params[0] : '';
  return { app, sub: app ? params.slice(1) : [] };
}

// ───────────────────────────── module state ─────────────────────────────
let rerender = () => {};
/** main.js hands over how to redraw the shell and the page (timers here: the boot, the banner). */
export const setPhoneRerender = (fn) => { rerender = fn; onMessagesChange(fn); };

let here = { app: '', sub: [] }; // the page on screen
let onPhoneRoute = false;
let focusTitle = false; // an app just opened: its title takes the focus after the render
let focusIcon = ''; // back on the home screen: the icon of the app just closed takes the focus (if focus was lost)
let scrollBottom = false; // a thread just opened: show its newest text
let boot = null; // the boot sequence while it plays: { timer, onKey }
let holdHome = 0; // after the boot, the home screen shows for a moment before a deep-linked app opens (timer id)
let bootSoon = false; // reduced motion: no sequence, the phone is simply on
let banner = null; // { t: text, leaving }
let bannerTimers = [];
const glowUntil = {}; // appId → ms: an app that just unlocked glows once
// How the page on screen arrived (docs/PHONE.md, motion): 'open' zooms the app out of its icon, 'close' shrinks it back
// into the icon while the home screen settles, 'push'/'pop' slide a nested page in from the right/left, 'fade' for an
// app opened from another app. ox/oy: the icon's centre (the zoom's origin). Cleared once the motion has played.
let motion = { kind: '', from: '', ox: '', oy: '' };
let motionTimer = 0;

// ───────────────────────────── small pieces ─────────────────────────────
const signal = (bars = 3) => `<svg class="sig" width="17" height="11" viewBox="0 0 17 11" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<rect class="sig__bar" x="${(i * 4.4).toFixed(1)}" y="${(8 - i * 2.6).toFixed(1)}" width="3" height="${(3 + i * 2.6).toFixed(1)}" rx=".8" fill="currentColor" fill-opacity="${i < bars ? 1 : 0.28}"/>`).join('')}</svg>`;
const battery = () => '<svg class="batt" width="26" height="12" viewBox="0 0 26 12" aria-hidden="true"><rect x=".6" y=".6" width="21.8" height="10.8" rx="3.2" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/><rect x="2.4" y="2.4" width="13.8" height="7.2" rx="1.8" fill="currentColor"/><path d="M24 4.2v3.6c.9-.3 1.4-1 1.4-1.8s-.5-1.5-1.4-1.8z" fill="currentColor" fill-opacity=".5"/></svg>';
const chevron = () => '<svg viewBox="0 0 12 21" aria-hidden="true"><path d="M10 1.8 1.8 10.5l8.2 8.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function rate(n, { wash = false } = {}) {
  if (Math.abs(n) < 0.5) return '<span class="rate rate--flat">steady</span>';
  if (wash && n < 0) return `<span class="rate rate--wash" title="Being washed into clean money">${esc(formatMoney(n, { sign: true }))}/h</span>`;
  return `<span class="${cls('rate', n < 0 && 'rate--neg')}">${esc(formatMoney(n, { sign: true }))}/h</span>`;
}

function strip() {
  const off = isOffline();
  return `<header class="pstrip" aria-hidden="true" data-key="ph-strip">
    <span class="pstrip__time" data-clock>${esc(phoneTime())}</span>
    <span class="pstrip__right"><span class="pstrip__carrier">${off ? 'No service' : 'Carmine Tel'}</span>${signal(off ? 0 : 3)}${battery()}</span>
  </header>`;
}

/** What the hidden HUD used to say (jail, laying low, a postponed event, no line to the city), under the strip. */
function chips(v, now) {
  const list = statusChips(v, now, { prefix: 'pc' });
  if (isOffline()) list.unshift(`<button class="schip schip--net" type="button" data-act="net-retry" data-key="pc-net">${icon('radio-tower')}<span><b>Lost contact</b> · retrying</span></button>`);
  return list.length ? `<div class="pchips" data-key="ph-chips">${list.join('')}</div>` : '';
}

function appIcon(id, v, { dock = false, badge = 0 } = {}) {
  const a = APPS[id];
  const open = isOpen(id, v);
  const unlockAt = rankTitle(appUnlockRank(id));
  // An app that opened since the last look gets its moment once: the padlock pops, the tile glows.
  if (open && appUnlockRank(id) > 0 && !appSeen(id) && markAppSeen(id)) glowUntil[id] = Date.now() + 1400;
  const glowing = (glowUntil[id] || 0) > Date.now() && !prefersReducedMotion();
  const aria = `${a.label}${badge && open ? `, ${badge} new` : ''}${open ? '' : `, locked until ${unlockAt}`}`;
  // The dock is a phone's dock: icons only (the name is still read out).
  const landing = motion.kind === 'close' && motion.from === id;
  return `<a class="${cls('app-ic', `app--${id}`, !open && 'is-locked', glowing && 'is-unlocking', landing && 'is-landing')}" href="#/phone/${id}" data-key="app-${id}" data-app="${id}" aria-label="${esc(aria)}">
    <span class="app-ic__tile">${icon(a.ic)}</span>${dock ? '' : `<span class="app-ic__label" aria-hidden="true">${esc(a.short || a.label)}</span>`}
    ${badge && open ? `<span class="badge" aria-hidden="true">${badge > 99 ? '99+' : badge}</span>` : ''}${!open || glowing ? `<span class="app-ic__lock" aria-hidden="true">${icon('padlock')}</span>` : ''}
  </a>`;
}

// ───────────────────────────── widgets ─────────────────────────────
function stashWidget(v, now) {
  const s = v.state;
  const m = v.derived.mods;
  const eco = economyAt(now);
  const flow = hourlyFlow();
  const washing = flow.stash < 0 && m.launderPerHour > Math.max(0, m.wagesPerHour + m.upkeepPerHour - m.dirtyPerHour);
  const owned = Object.entries(s.fronts || {}).filter(([, f]) => f.level > 0).map(([id]) => FRONTS_BY_ID[id]).filter(Boolean);
  const where = owned.length === 1 ? owned[0].name.replace(/^The /, '') : owned.length ? `${owned.length} fronts` : 'Your bookkeeper';
  const flowLine = m.launderPerHour >= 0.5
    ? `${icon('washing-machine')}<span class="wstash__where">${esc(where)}</span><span class="flowline" aria-hidden="true"></span><b>${esc(formatMoney(m.launderPerHour))}</b><span>/h washed</span>`
    : `${icon('washing-machine')}<span class="wstash__none">No front yet: every dollar stays dirty</span>`;
  const inner = `<div class="wstash">
      <div class="wstash__col"><span class="wdg__head">${icon('money-stack')}Stash<em>dirty</em></span><b class="${cls('wstash__big', isZeroMoney(eco.stash) && 'is-zero')}" data-live="stash">${esc(liveMoney(eco.stash))}</b>${rate(flow.stash, { wash: washing })}</div>
      <div class="wstash__col"><span class="wdg__head">${icon('bank')}Clean<em>safe</em></span><b class="${cls('wstash__mid', isZeroMoney(eco.clean) && 'is-zero')}" data-live="clean">${esc(liveMoney(eco.clean))}</b>${rate(flow.clean)}</div>
    </div>
    <div class="wstash__flow">${flowLine}</div>`;
  return isOpen('fronts', v)
    ? `<a class="wdg w-4x2 wdg--stash" href="#/phone/fronts" data-key="w-stash" aria-label="Your money: open Fronts">${inner}</a>`
    : `<section class="wdg w-4x2 wdg--stash" data-key="w-stash" aria-label="Your money">${inner}</section>`;
}

function heatWidget(v, now) {
  const s = v.state;
  const heat = Math.max(0, Math.min(100, economyAt(now).heat));
  const lvl = heatLevel(Math.round(heat));
  const low = s.layLowUntil && s.layLowUntil > now;
  const decay = v.derived.mods.heatDecayPerMin || 0;
  let sub;
  if (low) sub = `Laying low · <span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="done">…</span>`;
  else if (lvl.id === 'federal') sub = 'The Bureau is watching';
  else if (heat >= 0.5) sub = `Cooling ${esc(decay >= 10 ? Math.round(decay) : decay.toFixed(1))}/min`;
  else sub = 'Nobody is looking';
  const ticks = [25, 50, 75, 90].map((t) => `<i class="ring__tick" style="transform:rotate(${(-135 + t * 2.7).toFixed(1)}deg)"></i>`).join('');
  return `<a class="wdg w-2x2 wdg--heat" href="#/phone/market" data-key="w-heat" aria-label="${esc(`Heat ${Math.round(heat)}, ${lvl.label}: open the Black Market`)}">
    <span class="wdg__head">${icon('flame')}Heat</span>
    <span class="${cls('ring', `heat--${lvl.id}`)}" data-heat-gauge data-band="${lvl.id}" style="--h:${heat.toFixed(2)}%;--hn:${heat.toFixed(2)}" role="meter" aria-label="Heat" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(heat)}">
      <span class="ring__arc"></span><span class="ring__lit"></span>${ticks}<span class="ring__edge"></span>
      <span class="ring__mid"><b class="ring__num" data-live="heat">${Math.round(heat)}</b><span class="ring__band" data-heat-label>${esc(lvl.label)}</span></span>
    </span>
    <span class="wheat__sub">${sub}</span>
  </a>`;
}

function jobsWidget(v, now) {
  const state = liveState(now);
  const slots = v.derived.hideout.opSlots;
  const runs = state.active.slice().sort((a, b) => {
    const ra = a.endsAt <= now + 500;
    const rb = b.endsAt <= now + 500;
    return ra === rb ? a.endsAt - b.endsAt : ra ? -1 : 1;
  });
  const ready = runs.filter((r) => r.endsAt <= now + 500).length;
  // Find work is red while a job can start (a free slot, not in County, not laying low); otherwise it only looks.
  const canWork = state.active.length < slots && !(state.jail && state.jail.until > now) && !(state.layLowUntil > now);
  const rows = runs.slice(0, 2).map((r) => {
    const done = r.endsAt <= now + 500;
    const op = OPS_BY_ID[r.opId] || { name: 'Old business', icon: 'briefcase' };
    return `<li class="${cls('wjob', done && 'is-ready')}" data-key="wj-${esc(r.runId)}">${glyph(op.icon, done ? 'ember' : '')}
      <span class="wjob__name">${esc(op.name)}</span>
      <span class="wjob__time">${done ? 'Ready' : `<span data-cd="${r.endsAt}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">…</span>`}</span></li>`;
  }).join('');
  const more = runs.length > 2 ? `<li class="wjob__more">+${runs.length - 2} more</li>` : '';
  const action = ready
    ? `<button class="pbtn pbtn--primary pbtn--block" type="button" data-act="collect-all"><span class="pbtn__t">${ready > 1 ? `Collect all (${ready})` : 'Collect'}</span></button>`
    : `<a class="${cls('pbtn pbtn--block', canWork ? 'pbtn--primary' : 'pbtn--ghost')}" href="${workRoute(v)}"><span class="pbtn__t">Find work</span></a>`;
  return `<section class="wdg w-2x2 wdg--jobs" data-key="w-jobs" aria-label="Jobs on the clock">
    <span class="wdg__head">${icon('stopwatch')}On the clock<b>${state.active.length}/${slots}</b></span>
    ${runs.length ? `<ul class="wjobs">${rows}${more}</ul>` : '<p class="wjobs__empty">Nothing on the clock. The street is waiting.</p>'}
    ${action}
  </section>`;
}

/** The Wire: the newest headline, a whole row wide; it is how the Wire app opens from the home screen. */
function wireWidget() {
  const data = remote('wire');
  const it = data?.items?.[0];
  const text = it ? it.text : data ? 'Quiet night. Nothing on The Wire yet.' : 'Tuning in…';
  const kick = it ? `<em class="${cls(wireHot(it.kind) && 'is-hot')}">${esc(WIRE_KIND_LABEL(it.kind))}</em> · <span data-ago="${it.t}">…</span>` : '';
  return `<a class="${cls('wdg w-4x1 wdg--wire', motion.kind === 'close' && motion.from === 'wire' && 'is-landing')}" href="#/phone/wire" data-key="w-wire" data-app="wire" aria-label="${esc(`The Wire${it ? `: ${it.text}` : ''}`)}">
    <span class="wwire__mast" aria-hidden="true">${icon('newspaper')}</span>
    <span class="wwire__body"><span class="wwire__kick">The Wire${kick ? ` · ${kick}` : ''}</span><span class="wwire__text">${esc(text)}</span></span>
  </a>`;
}

function home(v, now) {
  const jobsReady = v.state.active.filter((r) => !isStreetRun(r) && r.endsAt <= now + 500).length;
  const unread = unreadCount(v);
  // One page, a strict four-column grid: widgets snap to it (Stash 4×2, Heat and Jobs 2×2, The Wire 4×1), the
  // wallpaper shows between them, the dock sits on the bottom.
  return `<section class="phome" aria-label="Home screen" data-key="ph-home">
    <div class="hgrid">
      ${stashWidget(v, now)}${heatWidget(v, now)}${jobsWidget(v, now)}
      <nav class="hgrid__apps" aria-label="Apps">${GRID.map((id) => appIcon(id, v)).join('')}</nav>
      ${wireWidget()}
    </div>
    <div class="hdots" aria-hidden="true"><i class="on"></i></div>
    <nav class="dock" aria-label="Dock">
      ${DOCK.map((id) => appIcon(id, v, { dock: true, badge: id === 'jobs' ? jobsReady : id === 'msgs' ? unread : 0 })).join('')}
    </nav>
  </section>`;
}

// ───────────────────────────── an open app ─────────────────────────────
function wallet(v, now) {
  const eco = economyAt(now);
  return `<div class="wallet" aria-label="Your money and heat">
    <span class="wallet__i wallet__i--cash" title="Stash (dirty)">${icon('money-stack')}<b class="${cls(isZeroMoney(eco.stash) && 'is-zero')}" data-live="stash">${esc(liveMoney(eco.stash))}</b></span>
    <span class="wallet__i wallet__i--cash wallet__i--clean" title="Clean money">${icon('bank')}<b class="${cls(isZeroMoney(eco.clean) && 'is-zero')}" data-live="clean">${esc(liveMoney(eco.clean))}</b></span>
    <span class="wallet__i wallet__i--heat" title="Heat">${icon('flame')}<b data-live="heat">${Math.round(eco.heat)}</b></span>
  </div>`;
}

function lockedBody(id, v) {
  const a = APPS[id];
  const at = appUnlockRank(id);
  const need = rankThreshold(at);
  const have = v.state.respect || 0;
  const progress = need > 0 ? Math.min(1, have / need) : 1;
  return `<div class="view view--applock">
    <div class="applock">
      <span class="applock__icon" aria-hidden="true">${icon(a.ic)}<i>${icon('padlock')}</i></span>
      <h2 class="applock__when">Opens at ${esc(rankTitle(at))}</h2>
      <p class="applock__desc">${esc(a.desc || 'Not yet.')}</p>
      <div class="applock__bar">${bar(progress, { label: `Respect toward ${rankTitle(at)}` })}
        <span>${esc(formatNumber(Math.floor(have)))} of ${esc(formatNumber(need))} respect</span></div>
      ${pill('Work the street', { href: '#/street', tone: 'ghost', ic: 'street-light' })}
    </div>
  </div>`;
}

/** The app's action in the navigation bar, if it has one (The Wire: refresh). */
const NAV_END = {
  wire: () => `<button class="navbar__btn" type="button" data-act="wire-refresh" aria-label="Refresh The Wire" title="Refresh">${icon('radio-tower')}</button>`
};

function appFrame(app, sub, v, now) {
  const a = APPS[app];
  const back = parentOf(app, sub);
  let body;
  if (!isOpen(app, v)) body = lockedBody(app, v);
  else {
    const b = bodyFor(app, sub);
    body = b.view.render({ view: v, now, params: b.params, frame: 'phone' });
  }
  const key = `${app}${sub[0] ? `-${sub[0]}` : ''}`;
  const nested = back.href !== '#/phone';
  const title = nested && app === 'msgs' ? contactOf(sub[0]).name : nested && app === 'ledger' ? 'Dossier' : a.label;
  return `<section class="app app--${app}" aria-labelledby="ph-title" data-key="ph-app-${esc(key)}">
    <header class="navbar" data-key="ph-head-${app}">
      <div class="navbar__row">
        <a class="navbar__back" href="${back.href}" aria-label="${esc(back.label)}">${chevron()}<span>${esc(back.short)}</span></a>
        <h1 class="navbar__title" id="ph-title" tabindex="-1">${esc(title)}</h1>
        <div class="navbar__end">${!nested && isOpen(app, v) && NAV_END[app] ? NAV_END[app]() : ''}</div>
      </div>
      ${wallet(v, now)}
    </header>
    <div class="app__body" data-key="ph-body-${esc(key)}">${body}</div>
  </section>`;
}

// ───────────────────────────── before the burner ─────────────────────────────
function noPhone(v, now) {
  const cost = upgradeCost('burners', 0);
  const cash = economyAt(now).cash;
  const p = Math.min(1, cash / cost);
  const short = cash < cost;
  const dim = (id) => `<span class="app-ic"><span class="app-ic__tile">${icon(APPS[id].ic)}</span><span class="app-ic__label">${esc(APPS[id].short || APPS[id].label)}</span></span>`;
  return `<div class="view view--nophone">
    <div class="nophone">
      <header class="nophone__head"><span class="kicker">${icon('pocket-watch')}Two-Tone's pawn counter · Saltmarket St.</span><h1>No phone.</h1></header>
      <figure class="nophone__art" data-pk="burner-art">${burnerSVG({ price: formatMoney(cost) })}<span class="nophone__signal">${signal(0)}No service</span></figure>
      <p class="nophone__line">Nobody can reach you. You can't reach anybody.</p>
      <div class="nophone__buy">
        <div class="nophone__goal"><span class="nophone__short"><b data-goal-left="${cost}">${esc(formatMoney(Math.max(0, Math.ceil(cost - cash))))}</b> to go</span><span class="nophone__ready">${icon('checked-shield')}Two-Tone is waiting.</span><span class="nophone__price">Burner <b>${esc(formatMoney(cost))}</b></span></div>
        <span class="bar bar--cash" data-goal="${cost}" role="progressbar" aria-label="Cash toward a burner" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.floor(p * 100)}"><i style="width:${(p * 100).toFixed(2)}%"></i></span>
        <button class="${cls('btn btn--primary btn--lg btn--block nophone__cta', short && 'is-short')}" type="button" data-act="phone-buy" data-cost="${cost}"${short ? ' disabled' : ''}>${icon('smartphone')}<span>Buy a burner</span><em>${esc(formatMoney(cost))}</em></button>
      </div>
      <p class="nophone__text">In this city the work, the crew and the black market all come through a phone. Nico "Two-Tone" keeps a drawer of burners behind the counter: prepaid, no name, no questions.</p>
      <div class="nophone__opens"><span class="kicker">What a phone opens</span>
        <div class="nophone__apps" aria-label="Jobs, Crew, Black Market, Fronts, The Ledger and The Wire">${['jobs', 'crew', 'market', 'fronts', 'ledger', 'wire'].map(dim).join('')}</div></div>
      <a class="link nophone__meanwhile" href="#/street">${icon('street-light')}Meanwhile, work the street</a>
    </div>
  </div>`;
}

// ───────────────────────────── boot, banner ─────────────────────────────
function startBoot() {
  if (boot || bootSoon || isBooted()) return;
  if (prefersReducedMotion()) {
    // No sequence: the phone is simply on, with the first text waiting.
    bootSoon = true;
    setTimeout(() => { bootSoon = false; finishBoot(true); }, 0);
    return;
  }
  const onKey = (e) => { if (!e.repeat) finishBoot(); };
  boot = { timer: setTimeout(() => finishBoot(false, { played: true }), 3200), onKey };
  document.addEventListener('keydown', onKey, true);
}

/**
 * The phone is on. `played`: the sequence ran to its end, so a deep-linked app (a purchase from #/crew/recruit…)
 * waits about a second: the new home screen is the moment, the app comes after it.
 */
function finishBoot(force = false, { played = false } = {}) {
  if (!boot && !force) return;
  if (boot) {
    clearTimeout(boot.timer);
    document.removeEventListener('keydown', boot.onKey, true);
    boot = null;
  }
  const v = store.view;
  if (!v || !hasPhone(v.state)) { rerender(); return; }
  markBooted(v);
  seedApps(Object.keys(APPS).filter((id) => isOpen(id, v)));
  const fresh = deliverTexts(v);
  const n = unreadCount(v);
  announce(`Phone unlocked.${n ? ` ${n} new message${n > 1 ? 's' : ''}.` : ''}`);
  if (fresh.length && onPhoneRoute) {
    showBanner(fresh);
    // the first text lands: a short buzz (only after a tap or click, as browsers require) and a soft tone if sound is on
    try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(60); } catch { /* no vibration */ }
    textTone();
  }
  if (played && here.app) {
    clearTimeout(holdHome);
    holdHome = setTimeout(() => { holdHome = 0; rerender(); }, 1000);
  }
  rerender();
}

function clearBanner() {
  for (const id of bannerTimers) clearTimeout(id);
  bannerTimers = [];
  banner = null;
}

/** A banner for texts that just arrived: the newest one, and how many came with it. */
function showBanner(texts) {
  for (const id of bannerTimers) clearTimeout(id);
  const list = Array.isArray(texts) ? texts : [texts];
  banner = { t: list[list.length - 1], n: list.length, from: new Set(list.map((x) => x.from)).size, leaving: false };
  const still = prefersReducedMotion();
  bannerTimers = [
    setTimeout(() => { if (banner && !still) { banner.leaving = true; rerender(); } }, 4000),
    setTimeout(() => { banner = null; rerender(); }, still ? 4000 : 4350)
  ];
}

function bannerHtml() {
  if (!banner) return '';
  const { t, n, from } = banner;
  const c = contactOf(t.from);
  // One sender: their name, "3 new" beside it. Several: "Messages", and the newest line says who sent it.
  const one = from <= 1;
  const title = one ? c.name : 'Messages';
  const more = n > 1 ? `<em>${n} new</em>` : '';
  const line = one ? t.text : `${c.name}: ${t.text}`;
  const href = one ? `#/phone/msgs/${t.from}` : '#/phone/msgs';
  const aria = n > 1 ? `${n} new texts. Newest from ${c.name}: ${t.text}` : `New text from ${c.name}: ${t.text}`;
  return `<a class="${cls('notif', banner.leaving && 'is-leaving')}" href="${href}" data-key="notif-${esc(t.id)}" aria-label="${esc(aria)}">
    <span class="notif__face">${npcPortrait(c.npc, { size: 80 })}</span>
    <span class="notif__main"><span class="notif__top"><b>${esc(title)}</b>${more}<time>now</time></span><span class="notif__text">${esc(line)}</span></span>
  </a>`;
}

const bootHtml = () => `<div class="phboot" data-key="ph-boot" data-act="phone-boot-skip">
  <span class="phboot__mark" aria-hidden="true">${icon('gun-rose')}<span class="phboot__word"><b>RED</b> LEDGER</span></span>
  <span class="phboot__sim" aria-hidden="true"><span class="phboot__nosim">No SIM</span><span class="phboot__found">${signal(4)}Carmine Tel</span><i class="phboot__line"></i></span>
  <button class="phboot__skip" type="button" data-act="phone-boot-skip">Skip</button>
</div>`;

/**
 * New texts arrived (main.js, after each view). On the phone a banner drops in; anywhere else the Phone tab buzzes.
 */
export function phoneNotify(fresh) {
  if (!fresh?.length || boot) return;
  const newest = fresh[fresh.length - 1];
  const c = contactOf(newest.from);
  if (onPhoneRoute) {
    announce(fresh.length > 1 ? `${fresh.length} new texts.` : `New text from ${c.name}.`);
    // texts landing in the thread on screen need no banner
    const unseen = fresh.filter((t) => !(here.app === 'msgs' && messagesApp.thread === t.from));
    if (unseen.length) showBanner(unseen);
  } else buzzPhone();
}

// ───────────────────────────── desktop: the handset fits the stage ─────────────────────────────
/**
 * The handset's screen keeps a phone's proportions (at least 640px tall, phone.css --dev-screen-h). When the stage
 * is shorter than the handset (a 720px-high window), the whole device is zoomed out to fit instead of cutting the
 * screen down. Phones: the device dissolves into the page, nothing to fit.
 */
function fitDevice(root = document) {
  const dev = root.querySelector('.device');
  const stage = root.querySelector('.phone-stage');
  if (!dev || !stage) return;
  if (!window.matchMedia('(min-width: 760px)').matches) { dev.style.zoom = ''; return; }
  const cs = getComputedStyle(stage);
  const top = stage.getBoundingClientRect().top + window.scrollY;
  const room = window.innerHeight - top - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  dev.style.zoom = ''; // measured at its natural size (a re-render drops the inline style anyway)
  const natural = dev.getBoundingClientRect().height;
  const z = natural > 0 && room > 0 ? Math.max(0.6, Math.min(1, room / natural)) : 1;
  dev.style.zoom = z < 0.995 ? z.toFixed(3) : '';
}
window.addEventListener('resize', () => { if (onPhoneRoute) fitDevice(); });

// ───────────────────────────── motion ─────────────────────────────
/** The icon (or widget) an app opens from on the home screen, if it is on screen. */
const launcher = (root, id) => root.querySelector(`.phome .app-ic[data-app="${id}"] .app-ic__tile, .phome .wdg[data-app="${id}"]`)
  || root.querySelector(`.phome .app-ic[data-app="${id}"]`);

/**
 * An element's centre as a transform-origin for the phone: a share of the handset's screen on a desk (immune to the
 * device's zoom), pixels from the top of the page on a phone (the page is back at the top when an app opens).
 */
function originOf(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const screen = el.closest('.device__screen');
  if (screen && window.matchMedia('(min-width: 760px)').matches) {
    const b = screen.getBoundingClientRect();
    return { ox: `${(((cx - b.left) / b.width) * 100).toFixed(2)}%`, oy: `${(((cy - b.top) / b.height) * 100).toFixed(2)}%` };
  }
  return { ox: `${cx.toFixed(1)}px`, oy: `${cy.toFixed(1)}px` };
}

function setMotion(kind, extra = {}) {
  clearTimeout(motionTimer);
  motion = { kind, from: '', ox: '', oy: '', ...extra };
  if (kind) motionTimer = setTimeout(() => { motion = { kind: '', from: '', ox: '', oy: '' }; }, 700);
}

/** What the move from one phone page to the next looks like. */
function motionFor(a, b) {
  if (prefersReducedMotion() || boot || holdHome) return '';
  if (!a.app && b.app) return 'open';
  if (a.app && !b.app) return 'close';
  if (a.app !== b.app) return 'fade';
  const nestedA = parentOf(a.app, a.sub).href !== '#/phone';
  const nestedB = parentOf(b.app, b.sub).href !== '#/phone';
  if (!nestedA && nestedB) return 'push';
  if (nestedA && !nestedB) return 'pop';
  return ''; // a racket or a tab inside the same app: the segmented control is the feedback
}

// ───────────────────────────── the view ─────────────────────────────
export default {
  id: 'phone',
  title: 'Phone',
  titleFor(params) {
    const { app } = parse(params);
    return app ? APPS[app].label : 'Phone';
  },
  /** #/phone/<unknown> goes home. */
  redirect(params) {
    return params[0] && !isApp(params[0]) ? '#/phone' : null;
  },
  /** Esc: from a nested page to its app, from an app to the home screen. */
  parentRoute(params) {
    const { app, sub } = parse(params);
    return app ? parentOf(app, sub).href : null;
  },
  /** A different app (or page in it) starts at the top. */
  resetScroll(prev, next) {
    const a = parse(prev);
    const b = parse(next);
    return a.app !== b.app || (a.sub[0] || '') !== (b.sub[0] || '');
  },
  enter(params) {
    const { app, sub } = parse(params);
    if (boot) finishBoot(); // going somewhere mid-boot: the phone is on
    if (holdHome) { clearTimeout(holdHome); holdHome = 0; } // the player chose: no pause
    if (here.app === 'msgs' && app !== 'msgs') messagesApp.leave();
    if (onPhoneRoute && (app !== here.app || (sub[0] || '') !== (here.sub[0] || ''))) {
      const kind = motionFor(here, { app, sub });
      if (kind === 'open') setMotion('open', originOf(launcher(document, app)) || {});
      else if (kind === 'close') setMotion('close', { from: here.app });
      else setMotion(kind);
    } else setMotion('');
    if (app !== here.app || (sub[0] || '') !== (here.sub[0] || '')) {
      focusTitle = !!app;
      focusIcon = !app && here.app ? here.app : '';
      scrollBottom = app === 'msgs' && !!sub[0];
    }
    if (banner && app === 'msgs') clearBanner();
    here = { app, sub };
    if (!app) fetchRemote('wire');
    const b = app ? bodyFor(app, sub) : null;
    b?.view.enter?.(b.params);
  },
  /** Leaving the phone (another tab, or the whole game: sign-out, a lost session). */
  leave() {
    onPhoneRoute = false;
    if (here.app === 'msgs') messagesApp.leave();
    here = { app: '', sub: [] };
    if (boot) finishBoot();
    if (holdHome) { clearTimeout(holdHome); holdHome = 0; }
    clearBanner();
    focusTitle = false;
    focusIcon = '';
    scrollBottom = false;
  },
  render({ view: v, now, params }) {
    onPhoneRoute = true;
    if (!hasPhone(v.state)) return noPhone(v, now);
    installWallpaper();
    if (window.matchMedia('(min-width: 760px)').matches) installWideWallpaper();
    startBoot();
    // Booted on another device (or before apps were remembered): what is open now is not news here.
    if (!boot && needsAppSeed()) seedApps(Object.keys(APPS).filter((id) => isOpen(id, v)));
    const booting = !!boot;
    const { app, sub } = parse(params);
    const showApp = app && !booting && !holdHome;
    const key = showApp ? `${app}${sub[0] ? `-${sub[0]}` : ''}` : 'home';
    const inner = showApp ? appFrame(app, sub, v, now) : home(v, now);
    const nested = showApp && parentOf(app, sub).href !== '#/phone';
    return `<div class="${cls('phone-stage', booting && 'is-booting')}" data-key="dev-stage">
      <div class="phone-stage__bg" aria-hidden="true"></div>
      <div class="phone-stage__side" aria-hidden="true">${showApp ? `<span class="kbdhint"><kbd>Esc</kbd>${nested ? 'Back' : 'Home screen'}</span>` : ''}</div>
      <div class="device">
        <span class="device__btn device__btn--action"></span><span class="device__btn device__btn--up"></span><span class="device__btn device__btn--down"></span><span class="device__btn device__btn--power"></span>
        <div class="${cls('device__screen', booting && 'is-booting')}" data-key="dev-screen">
          <span class="device__cam" aria-hidden="true"></span>
          <div class="phone__wall" aria-hidden="true"></div>
          <div class="${cls('phone', showApp ? 'phone--app' : 'phone--home', motion.kind && `ph-in--${motion.kind}`)}" data-key="ph-${esc(key)}"${motion.ox ? ` style="--ox:${motion.ox};--oy:${motion.oy}"` : ''}>
            ${strip()}
            ${chips(v, now)}
            ${inner}
            ${!showApp && motion.kind === 'close' ? '<div class="ph-ghost" aria-hidden="true" data-key="ph-ghost"></div>' : ''}
          </div>
          ${showApp ? '<a class="homebar" href="#/phone" aria-label="Home screen" data-key="ph-homebar"><i></i></a>' : ''}
          ${booting ? '' : bannerHtml()}
          ${booting ? bootHtml() : ''}
          <span class="device__glare" aria-hidden="true"></span>
        </div>
      </div>
      <div class="phone-stage__side phone-stage__side--right" aria-hidden="true"></div>
    </div>`;
  },
  afterRender(root, { params } = {}) {
    fitDevice(root);
    if (motion.kind === 'close' && motion.from && !motion.ox) {
      const o = originOf(launcher(root, motion.from));
      const ph = root.querySelector('.phone--home');
      if (o && ph) {
        Object.assign(motion, o);
        ph.style.setProperty('--ox', o.ox);
        ph.style.setProperty('--oy', o.oy);
      }
    }
    const { app, sub } = parse(params);
    const b = app && !boot && !holdHome && store.view && hasPhone(store.view.state) && isOpen(app, store.view) ? bodyFor(app, sub) : null;
    try { b?.view.afterRender?.(root, { params: b.params }); } catch (e) { console.warn('[phone] app afterRender failed', e); }
    const title = root.querySelector('.navbar__title');
    if (focusTitle && title) {
      focusTitle = false;
      title.focus({ preventScroll: true });
    }
    if (focusIcon) {
      const el = root.querySelector(`[data-key="app-${focusIcon}"]`);
      focusIcon = '';
      const lost = !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected;
      if (el && lost) el.focus({ preventScroll: true });
    }
    if (scrollBottom && app === 'msgs') {
      scrollBottom = false;
      const scroller = root.querySelector('.device__screen .phone');
      requestAnimationFrame(() => {
        if (scroller && scroller.scrollHeight > scroller.clientHeight + 1 && getComputedStyle(scroller).overflowY !== 'visible') scroller.scrollTop = scroller.scrollHeight;
        else window.scrollTo(0, document.documentElement.scrollHeight);
      });
    }
  }
};

registerActions({
  // No toast: the boot sequence is the feedback.
  'phone-buy': (el) => act('/upgrades/buy', { upgradeId: 'burners', level: 0 }, { btn: el }),
  'phone-boot-skip': () => finishBoot()
});

