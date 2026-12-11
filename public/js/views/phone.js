// The Phone: the burner in your pocket (docs/PHONE.md). Not a tab: the handset in your pocket (pocket.js; and the rail
// on desktop) opens it over the page you were on, and Back / Esc / "Put away" return there. One view,
// #/phone[/<app>[/…]]:
//   - before the burner: the "No phone" screen at Two-Tone's pawn counter, one button to buy it;
//   - the first time after: a short boot sequence (black glass, SIM found, the apps pop in, the first text);
//   - then the home screen, two pages that swipe sideways over a fixed dock: the apps (a grid of icons, with shortcuts
//     to the pages outside the phone) and the widgets (Recruits, On the clock, Messages, The Wire); and six apps:
//     Messages, Recruits (crew.js recruitsApp), the Black Market (market.js marketApp, the same counter as the Business
//     page), The Wire (ledger.js phoneWireView), Contacts (your people and the payroll) and Settings. The work, the
//     crew, the fronts and the Ledger are pages outside the phone.
// The same markup serves both layouts: on phones the stage, the device and its screen dissolve (display: contents)
// and the phone fills the page above the tab bar; on desktop it is a handset on a dark desk (phone.css).
import { hasPhone, phoneAppRank, rankTitle, rankThreshold, upgradeCost, bedsUsed, OPS_BY_ID } from '/shared/formulas.js';
import { ROLES } from '/shared/data.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock, prefersReducedMotion } from '../util.js';
import { icon, portrait, npcPortrait, bar, modalOpen } from '../ui.js';
import { store, economyAt, liveState } from '../store.js';
import { remote, fetchRemote } from '../remote.js';
import { act, registerActions } from '../actions.js';
import { liveMoney, isZeroMoney, phoneTime } from '../live.js';
import { statusChips, isOffline, announce, buzzPhone, phoneReturn } from '../shell.js';
import { installWallpaper, installWideWallpaper } from '../wallpaper.js';
import { isBooted, markBooted, deliverTexts, unreadCount, inbox, appSeen, markAppSeen, seedApps, needsAppSeed } from '../phonebook.js';
import { burnerSVG } from './phone-art.js';
import { textTone, musicToggle, musicVolume } from '../music.js';
import { sfxToggle, sfxVolume } from '../sfx.js';
import { tipsQuietToggle } from '../play/tips-quiet.js';
import { recruitsApp } from './crew.js';
import { payrollSection, marketApp } from './market.js';
import { phoneWireView } from './ledger.js';
import { messagesApp, contactOf, threadIds, onMessagesChange } from './messages.js';
import { WIRE_KIND_LABEL, wireHot } from './common.js';
import { row, group, glyph, face, pill } from './phone-kit.js';
import { roundReady } from '../play/kinds/work.js';

// ───────────────────────────── the apps ─────────────────────────────
/** Every app: label (`short` where the full name is too long under an icon), glyph, and for apps that open later a line for the locked preview. */
export const APPS = {
  msgs: { label: 'Messages', ic: 'chat-bubble' },
  recruits: { label: 'Recruits', ic: 'fedora-crew' },
  market: { label: 'Black Market', ic: 'swap-bag' },
  wire: { label: 'The Wire', ic: 'newspaper' },
  contacts: { label: 'Contacts', ic: 'id-card', desc: 'Cops, clerks and judges who take an envelope and look the other way.' },
  settings: { label: 'Settings', ic: 'settings-knobs' }
};
/** The dock: the four apps used most. It stays put while the home pages slide. */
const DOCK = ['msgs', 'recruits', 'market', 'settings'];
/**
 * Shortcuts on the home screen to the pages outside the phone, in the tab bar's order: tapping one puts the phone
 * away and opens the page. (Crew has no shortcut: Recruits is the crew's door in the phone, and the Crew page is one
 * tap away on the tab bar.)
 */
export const SHORTCUTS = {
  hideout: { label: 'Hideout', ic: 'family-house', href: '#/hideout' },
  ops: { label: 'Operations', ic: 'pistol-gun', href: '#/ops' },
  fronts: { label: 'Fronts', ic: 'shop', href: '#/fronts' },
  ledger: { label: 'The Ledger', ic: 'black-book', href: '#/ledger' }
};
/** The first home page, top left to bottom right: the shortcuts, then the apps that are not in the dock. */
export const HOME_GRID = ['hideout', 'ops', 'fronts', 'ledger', 'wire', 'contacts'];
/** The home screen's pages, in order (the dots name them). */
const PAGES = [{ id: 'apps', label: 'Apps' }, { id: 'widgets', label: 'Widgets' }];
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
    // Street tips: quiet (the same switch as the Dossier's, kept on this device).
    const tips = [
      `<li class="prow has-lead" data-key="set-tips"><div class="prow__main">${glyph('robber-hand')}<span class="prow__text"><span class="prow__title">Street tips: quiet</span><span class="prow__sub">No buzz. Tips wait on Operations</span></span></div>
        <div class="prow__trail">${tipsQuietToggle({ extra: 'pswitch', key: 'set-tips-sw' })}</div></li>`
    ];
    const account = [
      row({ key: 'set-out', act: 'signout', chev: false, lead: glyph('exit-door'), title: 'Sign out' }),
      row({ key: 'set-out-all', act: 'signout-all', chev: false, lead: glyph('padlock', 'ember'), title: 'Sign out everywhere', sub: 'Every phone and browser on this boss', extra: 'prow--danger' })
    ];
    return `<div class="view view--settings">
      ${group(profile, { key: 'g-profile' })}
      ${group(sound, { head: 'Sound', key: 'g-sound' })}
      ${group(tips, { head: 'Street tips', key: 'g-tips' })}
      ${group(account, { head: 'Account', key: 'g-account' })}
    </div>`;
  }
};

/** The view module that draws an app's body, and the params it gets. */
function bodyFor(app, sub) {
  switch (app) {
    case 'msgs': return { view: messagesApp, params: sub };
    case 'recruits': return { view: recruitsApp, params: [] };
    case 'market': return { view: marketApp, params: [] };
    case 'wire': return { view: phoneWireView, params: [] };
    case 'contacts': return { view: contactsView, params: [] };
    case 'settings': return { view: settingsView, params: [] };
    default: return null;
  }
}

/** Where Back (and Esc) goes from a page: a nested page goes to its app, an app to the home screen. */
function parentOf(app, sub) {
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
let motion = { kind: '', from: '', ox: '', oy: '', ghost: '' };
let motionTimer = 0;
// The home page on screen (0: apps, 1: widgets). Remembered while the phone stays out; putting it away resets it.
let homePage = 0;
let lastTap = null; // { app, el }: the icon or widget just tapped, where its app zooms out of

// ───────────────────────────── small pieces ─────────────────────────────
const signal = (bars = 3) => `<svg class="sig" width="17" height="11" viewBox="0 0 17 11" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<rect class="sig__bar" x="${(i * 4.4).toFixed(1)}" y="${(8 - i * 2.6).toFixed(1)}" width="3" height="${(3 + i * 2.6).toFixed(1)}" rx=".8" fill="currentColor" fill-opacity="${i < bars ? 1 : 0.28}"/>`).join('')}</svg>`;
const battery = () => '<svg class="batt" width="26" height="12" viewBox="0 0 26 12" aria-hidden="true"><rect x=".6" y=".6" width="21.8" height="10.8" rx="3.2" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.2"/><rect x="2.4" y="2.4" width="13.8" height="7.2" rx="1.8" fill="currentColor"/><path d="M24 4.2v3.6c.9-.3 1.4-1 1.4-1.8s-.5-1.5-1.4-1.8z" fill="currentColor" fill-opacity=".5"/></svg>';
const chevron = () => '<svg viewBox="0 0 12 21" aria-hidden="true"><path d="M10 1.8 1.8 10.5l8.2 8.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/**
 * The status strip: the clock, the carrier, the signal, the battery. On the home screen its left end is the way off
 * the phone, drawn the way a phone shows the app you came from ("◀ Hideout", where the clock sits): it goes back to
 * the page the phone was opened over (shell.js phoneReturn). In an app the clock is back.
 */
function strip({ away = false } = {}) {
  const off = isOffline();
  const r = away ? phoneReturn() : null;
  const left = r
    ? `<a class="pstrip__back" href="${r.href}" data-key="ph-away" data-sfx="close" aria-label="${esc(`Put the phone away: back to ${r.label}`)}"><svg class="pstrip__tri" viewBox="0 0 8 10" aria-hidden="true"><path d="M7 .8v8.4L.9 5z" fill="currentColor"/></svg><span>${esc(r.label)}</span></a>`
    : `<span class="pstrip__time" data-clock data-key="ph-clock" aria-hidden="true">${esc(phoneTime())}</span>`;
  return `<header class="pstrip" data-key="ph-strip">
    ${left}
    <span class="pstrip__right" aria-hidden="true"><span class="pstrip__carrier">${off ? 'No service' : 'Carmine Tel'}</span>${signal(off ? 0 : 3)}${battery()}</span>
  </header>`;
}

/** What the hidden HUD used to say (jail, laying low, a postponed event, no line to the city), under the strip. */
function chips(v, now) {
  const list = statusChips(v, now, { prefix: 'pc', lowHref: '#/phone/market' });
  if (isOffline()) list.unshift(`<button class="schip schip--net" type="button" data-act="net-retry" data-key="pc-net">${icon('radio-tower')}<span><b>Lost contact</b> · retrying</span></button>`);
  return list.length ? `<div class="pchips" data-key="ph-chips">${list.join('')}</div>` : '';
}

/** A shortcut to a page outside the phone: an icon like the apps', the tab bar's red glyph on dark glass. */
function shortcutIcon(id, { badge = 0, badgeLabel = '' } = {}) {
  const sc = SHORTCUTS[id];
  const aria = `${sc.label}${badge ? `, ${badgeLabel}` : ''}: opens the page`;
  return `<a class="app-ic app-ic--page app--${id}" href="${sc.href}" data-key="app-${id}" data-sfx="close" aria-label="${esc(aria)}">
    <span class="app-ic__tile">${icon(sc.ic)}</span><span class="app-ic__label" aria-hidden="true">${esc(sc.short || sc.label)}</span>
    ${badge ? `<span class="badge" aria-hidden="true">${badge > 99 ? '99+' : badge}</span>` : ''}
  </a>`;
}

function appIcon(id, v, { badge = 0 } = {}) {
  const a = APPS[id];
  const open = isOpen(id, v);
  const unlockAt = rankTitle(appUnlockRank(id));
  // An app that opened since the last look gets its moment once: the padlock pops, the tile glows.
  if (open && appUnlockRank(id) > 0 && !appSeen(id) && markAppSeen(id)) glowUntil[id] = Date.now() + 1400;
  const glowing = (glowUntil[id] || 0) > Date.now() && !prefersReducedMotion();
  const aria = `${a.label}${badge && open ? `, ${badge} new` : ''}${open ? '' : `, locked until ${unlockAt}`}`;
  // Every icon is named, in the dock too: the point of the home screen is that everything is easy to find.
  const landing = motion.kind === 'close' && motion.from === id;
  return `<a class="${cls('app-ic', `app--${id}`, !open && 'is-locked', glowing && 'is-unlocking', landing && 'is-landing')}" href="#/phone/${id}" data-key="app-${id}" data-app="${id}" aria-label="${esc(aria)}">
    <span class="app-ic__tile">${icon(a.ic)}</span><span class="app-ic__label" aria-hidden="true">${esc(a.short || a.label)}</span>
    ${badge && open ? `<span class="badge" aria-hidden="true">${badge > 99 ? '99+' : badge}</span>` : ''}${!open || glowing ? `<span class="app-ic__lock" aria-hidden="true">${icon('padlock')}</span>` : ''}
  </a>`;
}

// ───────────────────────────── widgets ─────────────────────────────
/** Recruits: who is looking for work (faces, roles), when new faces turn up and the beds left; it opens the app. */
function recruitsWidget(v, now) {
  const s = v.state;
  const list = s.recruits.list;
  const h = v.derived.hideout;
  const beds = bedsUsed(s);
  const faces = list.slice(0, 3).map((c) => `<span class="wrec__who" data-key="wr-${esc(c.id)}">
      ${portrait({ seed: c.seed, gender: c.gender, role: c.role }, { size: 96, slot: 'wrec' })}
      <span class="wrec__role">${icon(ROLES[c.role].icon)}${esc(ROLES[c.role].name)}</span></span>`).join('');
  const landing = motion.kind === 'close' && motion.from === 'recruits';
  return `<a class="${cls('wdg w-4x2 wdg--recruits', landing && 'is-landing')}" href="#/phone/recruits" data-key="w-recruits" data-app="recruits" aria-label="${esc(`Recruits: ${list.length} looking for work`)}">
    <span class="wdg__head">${icon('fedora-crew')}Recruits<b>${list.length ? `${list.length} looking` : 'Nobody yet'}</b></span>
    <span class="wrec__faces">${faces || '<span class="wrec__none">Everyone worth hiring already signed.</span>'}</span>
    <span class="wrec__foot"><span>${icon('hourglass')}New faces <b data-cd="${s.recruits.refreshAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="soon">${clock((s.recruits.refreshAt - now) / 1000)}</b></span>
      <span class="${cls('wrec__beds', beds >= h.crewCap && 'is-full')}">${icon(h.icon)}${beds}/${h.crewCap} beds</span></span>
  </a>`;
}

/** On the clock: the jobs running, how long they have left; it opens the full card at the top of Operations. */
function clockWidget(v, now) {
  const state = liveState(now);
  const slots = v.derived.hideout.opSlots;
  const runs = state.active.slice().sort((a, b) => {
    const ra = a.endsAt <= now + 500;
    const rb = b.endsAt <= now + 500;
    return ra === rb ? a.endsAt - b.endsAt : ra ? -1 : 1;
  });
  const ready = runs.filter((r) => r.endsAt <= now + 500).length;
  const work = runs.filter((r) => r.endsAt > now + 500 && roundReady(r, v, now)).length;
  const rows = runs.slice(0, 2).map((r) => {
    const done = r.endsAt <= now + 500;
    const op = OPS_BY_ID[r.opId] || { name: 'Old business', icon: 'briefcase' };
    return `<li class="${cls('wjob', done && 'is-ready')}" data-key="wj-${esc(r.runId)}">${glyph(op.icon, done ? 'ember' : '')}
      <span class="wjob__name">${esc(op.name)}</span>
      <span class="wjob__time">${done ? 'Ready' : `<span data-cd="${r.endsAt}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">…</span>`}${!done && roundReady(r, v, now) ? '<span class="wjob__work"><i aria-hidden="true"></i>Work it</span>' : ''}</span></li>`;
  }).join('');
  const more = runs.length > 2 ? `<li class="wjob__more">+${runs.length - 2} more</li>` : '';
  const foot = ready ? `<span class="wclock__go is-ready">${icon('receive-money')}${ready > 1 ? `${ready} ready to collect` : 'Ready to collect'}</span>`
    : `<span class="wclock__go">${icon('pistol-gun')}Operations</span>`;
  return `<a class="wdg w-2x2 wdg--jobs" href="#/ops" data-key="w-jobs" aria-label="${esc(`On the clock: ${state.active.length} of ${slots} slots${ready ? `, ${ready} ready to collect` : ''}${work ? `, ${work} ${work > 1 ? 'rounds' : 'round'} to work` : ''}. Open Operations`)}">
    <span class="wdg__head">${icon('stopwatch')}On the clock<b>${state.active.length}/${slots}</b></span>
    ${runs.length ? `<ul class="wjobs">${rows}${more}</ul>` : '<p class="wjobs__empty">Nothing on the clock. The street is waiting.</p>'}
    ${foot}
  </a>`;
}

/** Messages: the newest text and who sent it; it opens the app (or straight into that thread when it is unread). */
function msgsWidget(v) {
  const all = inbox(v);
  const t = all.length ? all.reduce((a, b) => (b.at >= a.at ? b : a)) : null;
  const unread = unreadCount(v);
  const c = t ? contactOf(t.from) : null;
  const landing = motion.kind === 'close' && motion.from === 'msgs';
  return `<a class="${cls('wdg w-2x2 wdg--msgs', unread && 'has-unread', landing && 'is-landing')}" href="#/phone/msgs${t && unread ? `/${t.from}` : ''}" data-key="w-msgs" data-app="msgs" aria-label="${esc(`Messages${unread ? `, ${unread} unread` : ''}${c ? `. Newest from ${c.name}` : ''}`)}">
    <span class="wdg__head">${icon('chat-bubble')}<span class="wdg__name">Messages</span>${unread ? `<b class="wmsg__n">${unread > 99 ? '99+' : unread}<span class="wmsg__new"> new</span></b>` : ''}</span>
    ${t ? `<span class="wmsg__from">${npcPortrait(c.npc, { size: 56 })}<b>${esc(c.name)}</b></span><span class="wmsg__text">${esc(t.text)}</span>`
      : '<span class="wmsg__text">No texts yet.</span>'}
  </a>`;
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

/** The badges on the home screen: unread texts, candidates looking for work, runs ready to collect. */
function homeBadges(v, now) {
  const ready = liveState(now).active.filter((r) => r.endsAt <= now + 1000).length;
  return { msgs: unreadCount(v), recruits: v.state.recruits.list.length, ops: ready };
}

/** The first page: app icons only, on the grid (shortcuts to the pages first, then the phone's own apps). */
function appsPage(v, badges) {
  const icons = HOME_GRID.map((id) => (SHORTCUTS[id]
    ? shortcutIcon(id, { badge: badges[id] || 0, badgeLabel: id === 'ops' ? `${badges.ops} ready to collect` : '' })
    : appIcon(id, v, { badge: badges[id] || 0 }))).join('');
  return `<section class="hpage hpage--apps" data-key="hp-apps" aria-label="Apps, page 1 of ${PAGES.length}">
      <div class="hgrid hgrid--apps">${icons}</div>
    </section>`;
}

/** The second page: the widgets, snapped to the same grid. */
function widgetsPage(v, now) {
  return `<section class="hpage hpage--widgets" data-key="hp-widgets" aria-label="Widgets, page 2 of ${PAGES.length}">
      <div class="hgrid hgrid--widgets">${recruitsWidget(v, now)}${clockWidget(v, now)}${msgsWidget(v)}${wireWidget()}</div>
    </section>`;
}

function home(v, now) {
  const badges = homeBadges(v, now);
  // Two pages that slide sideways (CSS scroll-snap: a swipe, a trackpad, a mouse drag, the dots, the arrow keys),
  // the dots under them, the dock fixed at the bottom. Every page snaps to one four-column grid.
  const dots = PAGES.map((p, i) => `<button class="${cls('hdot', i === homePage && 'is-on')}" type="button" data-act="home-page" data-page="${i}" data-key="hdot-${p.id}" aria-label="${esc(`Page ${i + 1} of ${PAGES.length}: ${p.label}`)}"${i === homePage ? ' aria-current="true"' : ''}><i></i></button>`).join('');
  // (the way off the phone is in the status strip, where a phone shows the app you came from: strip())
  return `<section class="phome" aria-label="Home screen" data-key="ph-home">
    <div class="${cls('hpager', drag?.moved && 'is-dragging')}" role="group" data-key="ph-pager" aria-label="Home screen: swipe, or use the arrow keys, for the other page">
      ${appsPage(v, badges)}${widgetsPage(v, now)}
    </div>
    <div class="hdots" role="group" aria-label="Home screen pages" data-key="ph-dots">${dots}</div>
    <nav class="dock" aria-label="Dock">
      ${DOCK.map((id) => appIcon(id, v, { badge: badges[id] || 0 })).join('')}
    </nav>
  </section>`;
}

// ───────────────────────────── the home pages: swipe, drag, dots, keys ─────────────────────────────
const pagerOf = (root = document) => root.querySelector('.phome .hpager');

/** The dots follow the page on screen (set directly: the scroll does not wait for a render). */
function setHomePage(i, root = document) {
  homePage = Math.max(0, Math.min(PAGES.length - 1, i));
  for (const d of root.querySelectorAll('.phome .hdot')) {
    const on = Number(d.dataset.page) === homePage;
    d.classList.toggle('is-on', on);
    if (on) d.setAttribute('aria-current', 'true');
    else d.removeAttribute('aria-current');
  }
}

/** Slide to page `i` (smoothly, unless motion is reduced). */
export function goHomePage(i, { instant = false } = {}) {
  const pager = pagerOf();
  const n = Math.max(0, Math.min(PAGES.length - 1, i));
  if (!pager) { homePage = n; return; }
  pager.scrollTo({ left: n * pager.clientWidth, behavior: instant || prefersReducedMotion() ? 'auto' : 'smooth' });
  setHomePage(n);
}

let drag = null; // a mouse drag in progress: { pager, x, left, scale, moved, samples }
let swallowClick = false;

function onPagerScroll(e) {
  const pager = e.currentTarget;
  if (!pager.clientWidth) return;
  const i = Math.round(pager.scrollLeft / pager.clientWidth);
  if (i !== homePage) setHomePage(i);
}

/** A mouse drags the pages like a finger (touch and trackpads scroll natively). */
function onPagerDown(e) {
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  const pager = e.currentTarget;
  const scale = pager.getBoundingClientRect().width / (pager.clientWidth || 1) || 1; // the handset may be zoomed out
  drag = { pager, x: e.clientX, left: pager.scrollLeft, scale, moved: false, samples: [{ x: e.clientX, t: e.timeStamp }] };
  window.addEventListener('pointermove', onPagerMove);
  window.addEventListener('pointerup', onPagerUp);
  window.addEventListener('pointercancel', onPagerUp);
}

function onPagerMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < 6) return;
    drag.moved = true;
    drag.pager.classList.add('is-dragging');
  }
  drag.pager.scrollLeft = drag.left - dx / drag.scale;
  drag.samples.push({ x: e.clientX, t: e.timeStamp });
  if (drag.samples.length > 5) drag.samples.shift();
}

function onPagerUp(e) {
  window.removeEventListener('pointermove', onPagerMove);
  window.removeEventListener('pointerup', onPagerUp);
  window.removeEventListener('pointercancel', onPagerUp);
  const d = drag;
  drag = null;
  if (!d || !d.moved) return;
  swallowClick = true; // the drag ends on an icon: no click
  setTimeout(() => { swallowClick = false; }, 0);
  const w = d.pager.clientWidth || 1;
  const first = d.samples[0];
  const last = d.samples[d.samples.length - 1];
  const v = (last.x - first.x) / Math.max(1, last.t - first.t); // px/ms, + to the right
  const dx = (e.clientX - d.x) / d.scale;
  let target = Math.round(d.pager.scrollLeft / w);
  // a flick or a third of the way: the next page in the direction of the drag
  if (Math.abs(v) > 0.35 || Math.abs(dx) > w / 3) target = Math.round(d.left / w) + (dx < 0 ? 1 : -1);
  target = Math.max(0, Math.min(PAGES.length - 1, target));
  const pager = d.pager;
  const settle = () => pager.classList.remove('is-dragging');
  pager.scrollTo({ left: target * w, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  setHomePage(target);
  pager.addEventListener('scrollend', settle, { once: true });
  setTimeout(settle, 700);
}

/** Left and right arrows page the home screen (from the pages, the dots, or nowhere in particular). */
function onHomeKey(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if (!onPhoneRoute || here.app || boot || modalOpen()) return;
  const t = e.target;
  if (t !== document.body && !t.closest?.('.phome')) return;
  const next = homePage + (e.key === 'ArrowRight' ? 1 : -1);
  if (next < 0 || next >= PAGES.length) return;
  e.preventDefault();
  goHomePage(next);
  // keep the focus on the page that is now on screen, if it was on the one that left
  const pager = pagerOf();
  if (pager && t.closest?.('.hpager')) pager.querySelectorAll('.hpage')[next]?.querySelector('a, button')?.focus({ preventScroll: true });
}
document.addEventListener('keydown', onHomeKey);

/**
 * Wires a freshly drawn pager once, and puts it back on the page that was on screen. A re-render (the 10-second poll,
 * a banner's timers) keeps the same node, so it is left alone: no second set of listeners, and no jump back while a
 * finger or the mouse is moving the pages. Kept in JS, not in an attribute (morph.js drops attributes the markup does
 * not carry); the drag's class is drawn from `drag` by home().
 */
const wiredPagers = new WeakSet();
function wirePager(root) {
  const pager = pagerOf(root);
  if (!pager || wiredPagers.has(pager)) return;
  wiredPagers.add(pager);
  pager.addEventListener('scroll', onPagerScroll, { passive: true });
  pager.addEventListener('pointerdown', onPagerDown);
  pager.addEventListener('dragstart', (e) => e.preventDefault()); // a dragged link would steal the drag
  pager.addEventListener('click', (e) => { if (swallowClick) { e.preventDefault(); e.stopPropagation(); } }, true);
  const ph = pager.closest('.phome');
  // where an app zooms out of: the icon (or widget) just tapped
  ph.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-app]');
    if (a && !swallowClick) lastTap = { app: a.dataset.app, el: a.querySelector('.app-ic__tile') || a };
  }, true);
  if (homePage) pager.scrollLeft = homePage * pager.clientWidth;
  setHomePage(homePage, root);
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
      ${pill('Work the street', { href: '#/ops/street', tone: 'ghost', ic: 'street-light' })}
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
  const title = nested && app === 'msgs' ? contactOf(sub[0]).name : a.label;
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
/** What a burner opens: the rackets past the street, recruits, the market, fronts and the phone's own apps. */
const NOPHONE_OPENS = [['pistol-gun', 'Rackets'], ['fedora-crew', 'Recruits'], ['swap-bag', 'Market'], ['shop', 'Fronts'], ['chat-bubble', 'Messages'], ['id-card', 'Contacts']];
function noPhone(v, now) {
  const cost = upgradeCost('burners', 0);
  const cash = economyAt(now).cash;
  const p = Math.min(1, cash / cost);
  const short = cash < cost;
  const dim = ([ic, label]) => `<span class="app-ic"><span class="app-ic__tile">${icon(ic)}</span><span class="app-ic__label">${esc(label)}</span></span>`;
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
        <div class="nophone__apps" aria-label="The rackets, recruits, the Black Market, fronts, Messages and Contacts">${NOPHONE_OPENS.map(dim).join('')}</div></div>
      <a class="link nophone__meanwhile" href="#/ops/street">${icon('street-light')}Meanwhile, work the street</a>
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
  // Any key skips it, and that keystroke does nothing else (an arrow would also turn the new home screen's page).
  const onKey = (e) => {
    if (e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    finishBoot();
  };
  boot = { timer: setTimeout(() => finishBoot(false, { played: true }), 3200), onKey };
  document.addEventListener('keydown', onKey, true);
}

/**
 * The phone is on. `played`: the sequence ran to its end, so a deep-linked app (a purchase from #/phone/recruits…)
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
 * New texts arrived (main.js, after each view). On the phone a banner drops in; anywhere else the handset in your
 * pocket buzzes and slides a bubble out (shell.js buzzPhone, pocket.js).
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
  } else buzzPhone(fresh);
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
/**
 * The icon (or widget) an app opens from on the home screen: the one just tapped, else the first one on screen (the
 * home page that slid away does not count; the dock always does).
 */
function launcher(root, id) {
  if (lastTap && lastTap.app === id && lastTap.el.isConnected) return lastTap.el;
  const pager = pagerOf(root);
  const box = pager?.getBoundingClientRect();
  const seen = (el) => {
    if (!box || !el.closest('.hpager')) return true;
    const r = el.getBoundingClientRect();
    return r.right > box.left + 1 && r.left < box.right - 1;
  };
  return [...root.querySelectorAll(`.phome .app-ic[data-app="${id}"] .app-ic__tile, .phome .wdg[data-app="${id}"]`)].find(seen) || null;
}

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

/**
 * Where the closing app's ghost lands: on the icon (or widget) it came from, at its size, with its corners and its
 * colours, so the app shrinks back into the icon and becomes it (phone.css .ph-ghost). Custom properties, kept in
 * `motion` so a re-render in the meantime draws the same.
 */
function ghostAim(ghost, tile) {
  const g = ghost.getBoundingClientRect();
  const t = tile.getBoundingClientRect();
  if (!g.width || !g.height || !t.width || !t.height) return '';
  const z = g.width / (ghost.offsetWidth || g.width) || 1; // the handset may be zoomed out to fit a short desk
  const cs = getComputedStyle(tile);
  const bg = cs.backgroundImage && cs.backgroundImage !== 'none' ? cs.backgroundImage.replace(/"/g, "'") : 'none';
  return [
    `--gx:${((t.left - g.left) / z).toFixed(1)}px`, `--gy:${((t.top - g.top) / z).toFixed(1)}px`,
    `--gsx:${(t.width / g.width).toFixed(4)}`, `--gsy:${(t.height / g.height).toFixed(4)}`,
    `--gr:${cs.borderTopLeftRadius || '16px'}`, `--gbc:${cs.backgroundColor}`, `--gbg:${bg}`
  ].join(';');
}

function setMotion(kind, extra = {}) {
  clearTimeout(motionTimer);
  motion = { kind, from: '', ox: '', oy: '', ghost: '', ...extra };
  if (kind) motionTimer = setTimeout(() => { motion = { kind: '', from: '', ox: '', oy: '', ghost: '' }; }, 700);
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
  /** Esc: from a nested page to its app, from an app to the home screen, from there back to the page underneath. */
  parentRoute(params) {
    const { app, sub } = parse(params);
    return app ? parentOf(app, sub).href : phoneReturn().href;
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
    lastTap = null;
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
    homePage = 0; // the phone comes out of the pocket on its first page
    lastTap = null;
    drag = null;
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
      <div class="phone-stage__side" aria-hidden="true"><span class="kbdhint"><kbd>Esc</kbd>${showApp ? (nested ? 'Back' : 'Home screen') : esc(`Back to ${phoneReturn().label}`)}</span></div>
      <div class="device">
        <span class="device__btn device__btn--action"></span><span class="device__btn device__btn--up"></span><span class="device__btn device__btn--down"></span><span class="device__btn device__btn--power"></span>
        <div class="${cls('device__screen', booting && 'is-booting')}" data-key="dev-screen">
          <span class="device__cam" aria-hidden="true"></span>
          <div class="phone__wall" aria-hidden="true"></div>
          <div class="${cls('phone', showApp ? 'phone--app' : 'phone--home', motion.kind && `ph-in--${motion.kind}`)}" data-key="ph-${esc(key)}"${motion.ox ? ` style="--ox:${motion.ox};--oy:${motion.oy}"` : ''}>
            ${strip({ away: !showApp })}
            ${chips(v, now)}
            ${inner}
            ${!showApp && motion.kind === 'close' ? `<div class="ph-ghost" aria-hidden="true" data-key="ph-ghost"${motion.ghost ? ` style="${esc(motion.ghost)}"` : ''}></div>` : ''}
          </div>
          ${showApp ? '<a class="homebar" href="#/phone" aria-label="Home screen" data-key="ph-homebar"><i></i></a>' : '<span class="homebar homebar--home" aria-hidden="true" data-key="ph-homebar-home"><i></i></span>'}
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
    wirePager(root);
    if (motion.kind === 'close' && motion.from && !motion.ox) {
      const ph = root.querySelector('.phone--home');
      const tile = launcher(root, motion.from);
      if (ph && tile) {
        // measured at rest: the settle and the landing pop have already started scaling the icon up
        ph.classList.add('is-still');
        const o = originOf(tile);
        const ghost = ph.querySelector('.ph-ghost');
        const aim = ghost ? ghostAim(ghost, tile) : '';
        ph.classList.remove('is-still');
        Object.assign(motion, o, { ghost: aim });
        ph.style.setProperty('--ox', o.ox);
        ph.style.setProperty('--oy', o.oy);
        if (aim) ghost.setAttribute('style', aim);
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
      // the icon or widget on screen (the one on the page that slid away would hold an invisible focus)
      const el = launcher(root, focusIcon)?.closest('a[data-app]') || null;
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
  // No toast: the boot sequence is the feedback. Bought from a page (the Black Market, a burner card), the phone
  // comes out of the pocket so the boot plays.
  'phone-buy': async (el) => {
    const res = await act('/upgrades/buy', { upgradeId: 'burners', level: 0 }, { btn: el });
    if (res && !location.hash.startsWith('#/phone')) location.hash = '#/phone';
  },
  'phone-boot-skip': () => finishBoot(),
  'home-page': (el) => goHomePage(Number(el.dataset.page) || 0)
});

