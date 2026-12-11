// RED LEDGER browser client entry: boot, sign-in, the app shell, hash routing, polling and global actions.
import { bailCost } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { store, setView, serverNow, subscribe, clearSession, economyAt } from './store.js';
import { get, post, onAuthLost } from './api.js';
import { icon, toast, confirmDialog, closeAllModals, closeModalsIn, hydrateLazy, preloadScenes, modalOpen } from './ui.js';
import { morph } from './morph.js';
import { startLive, onExpire, refreshNow } from './live.js';
import { act, registerActions, installDelegation, setRefresher } from './actions.js';
import { mountShell, renderShell, setActiveNav, viewRoot, setNetState } from './shell.js';
import { startDirector, stopDirector, pump, openSnoozedEvent, onDirectorChange } from './director.js';
import { renderTitle } from './title.js';
import { requireAge } from './agegate.js';
import { onRemote, clearRemote } from './remote.js';
import { initMusic } from './music.js';
import { initSfx, sfxTexts } from './sfx.js';
import { esc } from './util.js';
import { aliasOf } from './routes.js';

import { deliverTexts } from './phonebook.js';
import { actions as playActions } from './play/kinds/index.js';
import { blockerExtras } from './play/kinds/index.js'; // the jail chip's dialog offers what a kind can do about the sentence
import { stageOpen, onStageClosed, preloadEngines } from './play/stage.js';

import hideout from './views/hideout.js';
import ops from './views/ops.js';
import crew from './views/crew.js';
import fronts from './views/fronts.js';
import market from './views/market.js';
import { ledgerView, wireView } from './views/ledger.js';
import phone, { setPhoneRerender, phoneNotify } from './views/phone.js';
import { phoneHost } from './views/phone-kit.js';
import { dossierView, playerView } from './views/dossier.js';

// Five sections (Hideout, Operations, Crew: the Roster and Recruit, Business: Fronts and the Black Market, The Ledger:
// Rankings and The Wire), the Dossier, and the phone (#/phone/<app>: Messages, Recruits, The Wire, Contacts,
// Settings), opened from the handset in your pocket (pocket.js).
const VIEWS = {
  hideout, ops, crew, fronts, market, ledger: ledgerView, wire: wireView, player: playerView, phone, dossier: dossierView
};
const POLL_MS = 10_000;

const app = document.getElementById('app');
let active = null; // { name, view, params }
let pollTimer = 0;
let inGame = false;
let failures = 0;
let refreshTimer = 0;
let lastRefresh = 0;
let offline = false;
let retryTimer = 0;

/** A failure that means "cannot reach the server" rather than "the server said no". */
const isOutage = (e) => e?.code === 'network' || !e?.status || e.status >= 500 || e.status === 429;

// ───────────────────────────── routing ─────────────────────────────
// Own keys only: "#/constructor" must not find Object's constructor on the prototype.
const isView = (name) => Object.hasOwn(VIEWS, name);

const hashParts = () => (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
  try { return decodeURIComponent(p); } catch { return p; }
});

function parseHash() {
  const parts = (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  const name = isView(parts[0]) ? parts[0] : 'hideout';
  return { name, params: parts.slice(1) };
}

function route() {
  if (!inGame) return;
  const alias = aliasOf(hashParts());
  if (alias) history.replaceState(null, '', alias);
  let { name, params } = parseHash();
  if (!isView(parts0())) history.replaceState(null, '', '#/hideout');
  const redirect = VIEWS[name].redirect?.(params);
  if (redirect) {
    history.replaceState(null, '', redirect);
    ({ name, params } = parseHash());
  }
  const prev = active;
  const changed = !prev || prev.name !== name || prev.params.join('/') !== params.join('/');
  const samePage = prev && prev.name === name;
  if (prev && !samePage) prev.view.leave?.();
  active = { name, view: VIEWS[name], params };
  setActiveNav(name, params);
  document.title = `${active.view.titleFor?.(params) || active.view.title} · RED LEDGER`;
  if (changed) {
    // A sheet that rose inside the handset (or, on a phone, over the whole screen) belongs to the page it opened on.
    closeModalsIn(viewRoot(), '.modal--phone');
    active.view.enter?.(params);
    if (!samePage) {
      viewRoot().replaceChildren();
      viewRoot().classList.remove('is-entering');
      void viewRoot().offsetWidth;
      viewRoot().classList.add('is-entering');
      window.scrollTo(0, 0);
    } else if (active.view.resetScroll?.(prev.params, params)) window.scrollTo(0, 0);
  }
  renderView();
}
const parts0 = () => (location.hash || '').replace(/^#\/?/, '').split('/')[0];

function renderView() {
  if (!active || !store.view) return;
  const now = serverNow();
  let html;
  try {
    html = active.view.render({ view: store.view, params: active.params, now });
  } catch (e) {
    console.error('[view] render failed', e);
    html = `<div class="empty">${icon('hazard-sign')}<h3>Something broke</h3><p>${esc(e.message)}</p></div>`;
  }
  morph(viewRoot(), html);
  hydrateLazy(viewRoot());
  try { active.view.afterRender?.(viewRoot(), { params: active.params }); } catch (e) { console.warn('[view] afterRender failed', e); }
  refreshNow();
}

// ───────────────────────────── state refresh ─────────────────────────────
async function refresh() {
  if (!inGame) return;
  lastRefresh = Date.now();
  try {
    const data = await get('/state', { quiet: true });
    if (!inGame) return;
    failures = 0;
    setView(data.view);
    setOffline(false);
  } catch (e) {
    if (e.code === 'auth' || !inGame) return;
    failures += 1;
    if (!isOutage(e)) return;
    setOffline(true);
    // Retry sooner than the regular poll while the line is down: 2s, 4s, 6s… up to the poll interval.
    refreshSoon(Math.min(POLL_MS, 2000 * failures));
  }
}

/** Sticky "lost contact" strip under the status bar while polls fail; a short toast once they work again. */
function setOffline(on) {
  if (on === offline) return;
  offline = on;
  document.documentElement.classList.toggle('is-offline', on);
  setNetState(on ? 'offline' : null);
  renderShell();
  renderView(); // the phone carries its own "No service" strip and chip
  if (!on) toast('Back in contact with the city.', 'success', { ic: 'radio-tower' });
}

function refreshSoon(ms = 700) {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refresh, ms);
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
}
function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = 0;
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && inGame) refresh();
});
// Coming back to this window (another tab or window may have changed things): re-sync, at most every 2 s.
window.addEventListener('focus', () => {
  if (inGame && !document.hidden && Date.now() - lastRefresh > 2000) refresh();
});

// ───────────────────────────── sign in / out ─────────────────────────────
async function enterGame(me) {
  // A browser still signed in skips the title screen, not the 18+ question (agegate.js).
  await requireAge(app);
  store.me = me;
  let data;
  try {
    data = await get('/state', { quiet: true });
  } catch (e) {
    if (isOutage(e)) showUnreachable(() => enterGame(me));
    else showTitle('login');
    return;
  }
  clearTimeout(retryTimer);
  preloadScenes(); // the hideout scenes module, kept off the title screen
  inGame = true;
  failures = 0;
  offline = false;
  setNetState(null);
  mountShell(app);
  setView(data.view);
  if (!location.hash || !(isView(parts0()) || aliasOf(hashParts()))) history.replaceState(null, '', '#/hideout');
  route();
  startLive();
  startPolling();
  startDirector();
  preloadEngines(); // the play renderers, while the browser is idle: the first round never waits on a download
}

/** The page on screen is going away (sign-out, lost session, no line to the server): let it clean up. */
function dropActive() {
  try { active?.view.leave?.(); } catch (e) { console.warn('[view] leave failed', e); }
  active = null;
}

function showTitle(tab) {
  inGame = false;
  dropActive();
  clearTimeout(retryTimer);
  clearTimeout(refreshTimer);
  offline = false;
  document.documentElement.classList.remove('is-offline');
  stopPolling();
  stopDirector();
  closeAllModals();
  clearSession();
  clearRemote();
  document.title = 'RED LEDGER';
  renderTitle(app, { tab, onSignedIn: (me) => enterGame(me) });
}

async function signOut() {
  try { await post('/auth/logout', {}, { quiet: true }); } catch { /* the cookie is gone either way */ }
  history.replaceState(null, '', location.pathname);
  showTitle('login');
}

/** Ends every session of this account (other phones and browsers too), then back to the title screen. */
async function signOutEverywhere(el) {
  const ok = await confirmDialog({
    title: 'Sign out everywhere?',
    text: 'Every phone and browser signed in to this boss gets cut off, this one included.',
    confirm: 'Sign out everywhere',
    danger: true,
    ic: 'exit-door',
    host: phoneHost(el)
  });
  if (!ok) return;
  el?.classList.add('is-busy');
  try {
    await post('/auth/logout-all', {});
  } catch {
    el?.classList.remove('is-busy');
    return; // api.js already told the player what went wrong; nothing was signed out
  }
  history.replaceState(null, '', location.pathname);
  showTitle('login');
  toast('Signed out on every device.', 'success', { ic: 'exit-door' });
}

onAuthLost(() => {
  if (!inGame) return;
  toast('Your session ended. Sign in again.', 'info', { ic: 'padlock' });
  showTitle('login');
});

// ───────────────────────────── global actions ─────────────────────────────
async function bailPrompt(el) {
  const v = store.view;
  if (!v?.state.jail || v.state.jail.until <= serverNow()) { refresh(); return; }
  const cost = bailCost(v.state.jail, serverNow());
  const short = cost > economyAt().cash;
  // What a play kind can do about the sentence (Do Your Time's call and envelope) goes under the price, so the jail
  // chip leads to it too; it closes this dialog when it starts.
  const row = blockerExtras('jail', v, serverNow());
  if (short && !row) {
    toast(`Bail is ${formatMoney(cost)}. You do not have it. Sit tight; it gets cheaper.`, 'error', { ic: 'handcuffs' });
    return;
  }
  const ok = await confirmDialog({
    title: short ? 'Sitting in County' : 'Post bail?',
    text: short ? `Bail is ${formatMoney(cost)}. You do not have it. Sit tight; it gets cheaper.`
      : `${formatMoney(cost)} and you walk out today. Your lawyer will complain about the paperwork.`,
    confirm: short ? '' : `Pay ${formatMoney(cost)}`,
    cancel: short ? 'Close' : 'Never mind',
    ic: short ? 'handcuffs' : 'padlock-open',
    extra: row ? `<div class="confirm__extra">${row}</div>` : '',
    host: phoneHost(el)
  });
  if (ok) act('/jail/bail', {}, { btn: el?.isConnected ? el : null, success: 'Bail posted. Back on the street.', successIcon: 'padlock-open' });
}

registerActions({
  'net-retry': () => refresh(),
  signout: () => signOut(),
  'signout-all': (el) => signOutEverywhere(el),
  'bail-prompt': (el) => bailPrompt(el),
  'open-event': () => openSnoozedEvent()
});
// The play kinds' buttons (Work it, Take it, Do your time…): play/kinds/index.js.
registerActions(playActions);

// Esc steps back: inside the phone from a page to its app, from an app to the home screen and from there to the page the
// phone was opened over; a public dossier goes back to the rankings. Not while a dialogue or sheet is open (they close
// on Esc themselves) or while typing.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !inGame || !active || e.defaultPrevented || modalOpen()) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const up = active.view.parentRoute?.(active.params);
  if (up) location.hash = up;
});

// ───────────────────────────── wiring ─────────────────────────────
installDelegation(document);
initMusic();
initSfx();
setRefresher(() => refresh());
window.addEventListener('hashchange', route);
/**
 * Draws the shell and the page, unless a play stage is up: then once, when it closes. A page redraw can hold the main
 * thread for tens of ms on a slow phone, and during a round that is exactly when a tap has to land.
 */
let heldBack = false;
function redraw() {
  if (stageOpen()) {
    heldBack = true;
    return;
  }
  renderShell();
  renderView();
}
onStageClosed(() => {
  if (!heldBack || !inGame) return;
  heldBack = false;
  renderShell();
  renderView();
});

subscribe(() => {
  if (!inGame) return;
  // The burner hears about promotions, a first crew member, heat… before anything is drawn (badges count them).
  const fresh = deliverTexts(store.view);
  redraw();
  phoneNotify(fresh);
  sfxTexts(fresh);
  pump();
});
setPhoneRerender(() => { if (inGame) redraw(); });
onRemote(() => {
  if (!inGame) return;
  if (stageOpen()) heldBack = true;
  else renderView();
});
// Snoozing or reopening an event changes the phone's chips as well as the bars (never mid-round: the stage covers them).
onDirectorChange(() => { if (inGame) { renderShell(); renderView(); } });
onExpire('run', () => redraw());
onExpire('refresh', () => refreshSoon());

/**
 * The server cannot be reached (network down, 5xx, overloaded). Not the same as being signed out: keep the
 * session, say so, and retry on our own every few seconds (or right away from the button).
 */
function showUnreachable(retry) {
  inGame = false;
  dropActive();
  stopPolling();
  stopDirector();
  closeAllModals();
  clearTimeout(retryTimer);
  document.title = 'RED LEDGER';
  const wait = 5;
  app.innerHTML = `
    <div class="boot boot--down" role="alert">
      <div class="boot__mark" aria-hidden="true"></div>
      <div class="boot__name">RED LEDGER</div>
      <p class="boot__line">${icon('radio-tower')}The line to Port Carmine went dead.</p>
      <p class="boot__sub">Nothing is lost. Trying again in <b data-retry-left>${wait}</b>s…</p>
      <button class="btn btn--primary" type="button" data-retry>${icon('radio-tower')}Try again now</button>
    </div>`;
  let left = wait;
  let busy = false;
  const go = async () => {
    if (busy) return;
    busy = true;
    clearTimeout(retryTimer);
    const b = app.querySelector('[data-retry]');
    b?.classList.add('is-busy');
    await retry();
    busy = false;
  };
  const tick = () => {
    const el = app.querySelector('[data-retry-left]');
    if (!el) return;
    left -= 1;
    if (left <= 0) { go(); return; }
    el.textContent = String(left);
    retryTimer = setTimeout(tick, 1000);
  };
  app.querySelector('[data-retry]').addEventListener('click', go);
  retryTimer = setTimeout(tick, 1000);
}

async function boot() {
  let me = null;
  try {
    // A public endpoint tells us whether the session cookie is valid without logging a 401 on the title screen.
    const lb = await get('/leaderboard?limit=1', { quiet: true });
    if (lb.you) me = (await get('/me', { quiet: true })).me;
  } catch (e) {
    // Offline or the server is down: that is not "signed out", so do not show the sign-in form.
    if (e?.code !== 'auth' && isOutage(e)) { showUnreachable(boot); return; }
  }
  if (me) await enterGame(me);
  else showTitle();
}

boot();

