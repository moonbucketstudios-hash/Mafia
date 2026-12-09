// RED LEDGER browser client entry: boot, sign-in, the app shell, hash routing, polling and global actions.
import { bailCost } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { store, setView, serverNow, subscribe, clearSession, economyAt } from './store.js';
import { get, post, onAuthLost } from './api.js';
import { icon, toast, openModal, confirmDialog, closeAllModals, hydrateLazy } from './ui.js';
import { morph } from './morph.js';
import { startLive, onExpire, refreshNow } from './live.js';
import { act, registerActions, installDelegation } from './actions.js';
import { mountShell, renderShell, setActiveNav, viewRoot, NAV } from './shell.js';
import { startDirector, stopDirector, pump, openSnoozedEvent, onDirectorChange } from './director.js';
import { renderTitle } from './title.js';
import { onRemote, clearRemote } from './remote.js';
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
  const { name, params } = parseHash();
  if (!VIEWS[parts0()]) {
    history.replaceState(null, '', '#/hideout');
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
  refreshNow();
}

// ───────────────────────────── state refresh ─────────────────────────────
async function refresh() {
  if (!inGame) return;
  try {
    const data = await get('/state', { quiet: true });
    failures = 0;
    setView(data.view);
  } catch (e) {
    if (e.code === 'auth') return;
    failures += 1;
    if (failures === 3) toast('Lost contact with the city. Retrying…', 'error', { ic: 'radio-tower' });
  }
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

// ───────────────────────────── sign in / out ─────────────────────────────
async function enterGame(me) {
  store.me = me;
  let data;
  try {
    data = await get('/state');
  } catch {
    showTitle();
    return;
  }
  inGame = true;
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
  more: () => openMore(),
  signout: () => signOut(),
  'bail-prompt': (el) => bailPrompt(el),
  'open-event': () => openSnoozedEvent()
});

// ───────────────────────────── wiring ─────────────────────────────
installDelegation(document);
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

async function boot() {
  let me = null;
  try {
    // A public endpoint tells us whether the session cookie is valid without logging a 401 on the title screen.
    const lb = await get('/leaderboard?limit=1', { quiet: true });
    if (lb.you) me = (await get('/me', { quiet: true })).me;
  } catch { /* signed out or offline: show the title */ }
  if (me) await enterGame(me);
  else showTitle();
}

boot();

