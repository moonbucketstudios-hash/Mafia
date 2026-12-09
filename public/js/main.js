// RED LEDGER browser client entry: boot, sign-in, the app shell, hash routing, polling and global actions.
import { bailCost } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { store, setView, serverNow, subscribe, clearSession, economyAt } from './store.js';
import { get, post, onAuthLost } from './api.js';
import { icon, toast, openModal, confirmDialog, closeAllModals, hydrateLazy } from './ui.js';
import { morph } from './morph.js';
import { startLive, onExpire, refreshNow } from './live.js';
import { act, registerActions, installDelegation, setRefresher } from './actions.js';
import { mountShell, renderShell, setActiveNav, viewRoot, NAV, setNetState } from './shell.js';
import { startDirector, stopDirector, pump, openSnoozedEvent, onDirectorChange } from './director.js';
import { renderTitle } from './title.js';
import { onRemote, clearRemote } from './remote.js';
import { initMusic, musicControls } from './music.js';
import { esc, cls } from './util.js';

import hideout from './views/hideout.js';
import ops from './views/ops.js';
import crew from './views/crew.js';
import fronts from './views/fronts.js';
import market from './views/market.js';
import { ledgerView, wireView } from './views/ledger.js';
import { dossierView, playerView } from './views/dossier.js';

const VIEWS = { hideout, ops, crew, fronts, market, ledger: ledgerView, wire: wireView, dossier: dossierView, player: playerView };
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
function parseHash() {
  const parts = (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map((p) => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  const name = VIEWS[parts[0]] ? parts[0] : 'hideout';
  return { name, params: parts.slice(1) };
}

function route() {
  if (!inGame) return;
  let { name, params } = parseHash();
  if (!VIEWS[parts0()]) {
    history.replaceState(null, '', '#/hideout');
  } else if (name === 'player' && !params[0]) {
    // "#/player/" names nobody: show The Ledger instead of asking the server for an empty id.
    name = 'ledger';
    params = [];
    history.replaceState(null, '', '#/ledger');
  }
  const changed = !active || active.name !== name || active.params.join('/') !== params.join('/');
  const samePage = active && active.name === name;
  active = { name, view: VIEWS[name], params };
  setActiveNav(name === 'player' ? 'ledger' : name);
  document.title = `${active.view.title} · RED LEDGER`;
  if (changed) {
    active.view.enter?.(params);
    if (!samePage) {
      viewRoot().replaceChildren();
      viewRoot().classList.remove('is-entering');
      void viewRoot().offsetWidth;
      viewRoot().classList.add('is-entering');
      window.scrollTo(0, 0);
    }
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
  inGame = true;
  failures = 0;
  offline = false;
  setNetState(null);
  mountShell(app);
  setView(data.view);
  if (!location.hash || !VIEWS[parts0()]) history.replaceState(null, '', '#/hideout');
  route();
  startLive();
  startPolling();
  startDirector();
}

function showTitle(tab) {
  inGame = false;
  active = null;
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
    ic: 'exit-door'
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
function openMore() {
  const items = NAV.filter((n) => n.more);
  const m = openModal({
    kind: 'sheet',
    label: 'More',
    extra: 'modal--more',
    html: `<div class="more">
      <h2 class="more__title">${icon('settings-knobs')}More</h2>
      <nav class="more__grid">${items.map((n) => `<a class="${cls('more__item', active?.name === n.id && 'is-active')}" href="#/${n.id}" data-modal-close data-focus="${n.focus}">${icon(n.icon)}<span>${esc(n.label)}</span></a>`).join('')}</nav>
      <section class="more__sound">
        <h3 class="more__sub">${icon('saxophone')}Sound</h3>
        ${musicControls()}
      </section>
      <button class="btn btn--quiet btn--block" type="button" data-act="signout" data-modal-close>${icon('exit-door')}Sign out</button>
    </div>`
  });
  return m;
}

async function bailPrompt(el) {
  const v = store.view;
  if (!v?.state.jail || v.state.jail.until <= serverNow()) { refresh(); return; }
  const cost = bailCost(v.state.jail, serverNow());
  if (cost > economyAt().cash) {
    toast(`Bail is ${formatMoney(cost)}. You do not have it. Sit tight; it gets cheaper.`, 'error', { ic: 'handcuffs' });
    return;
  }
  const ok = await confirmDialog({
    title: 'Post bail?',
    text: `${formatMoney(cost)} and you walk out today. Your lawyer will complain about the paperwork.`,
    confirm: `Pay ${formatMoney(cost)}`,
    ic: 'padlock-open'
  });
  if (ok) act('/jail/bail', {}, { btn: el?.isConnected ? el : null, success: 'Bail posted. Back on the street.', successIcon: 'padlock-open' });
}

registerActions({
  'net-retry': () => refresh(),
  more: () => openMore(),
  signout: () => signOut(),
  'signout-all': (el) => signOutEverywhere(el),
  'bail-prompt': (el) => bailPrompt(el),
  'open-event': () => openSnoozedEvent()
});

// ───────────────────────────── wiring ─────────────────────────────
installDelegation(document);
initMusic();
setRefresher(() => refresh());
window.addEventListener('hashchange', route);
subscribe(() => {
  if (!inGame) return;
  renderShell();
  renderView();
  pump();
});
onRemote(() => { if (inGame) renderView(); });
onDirectorChange(() => renderShell());
onExpire('run', () => { renderShell(); renderView(); });
onExpire('refresh', () => refreshSoon());

/**
 * The server cannot be reached (network down, 5xx, overloaded). Not the same as being signed out: keep the
 * session, say so, and retry on our own every few seconds (or right away from the button).
 */
function showUnreachable(retry) {
  inGame = false;
  active = null;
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

