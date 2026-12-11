// The burner's memory: whether the phone has booted, which texts this boss has received and read, and which apps
// have had their unlock moment. Texts are derived on the client from shared/content.js PHONE_TEXTS.
//
// Two copies, merged both ways:
// - this browser's, per boss name in localStorage 'rl.phone' (at most 8 names, like 'rl.hqSeen'; memory only when
//   storage is blocked): { booted: <ms>, legacy: 1?, got: { <id>: <ms> }, read: { <id>: 1 }, apps: { <appId>: 1 } };
// - the server's, view.state.phone { booted, got, read } (POST /api/phone/sync), so another browser or device of the
//   same boss neither boots the phone again nor brings every text back unread.
// Storage is read afresh for every change (a second tab may have written since) and every merge is a union (read
// only grows, the earliest arrival time wins), so two tabs cannot undo each other. The per-boss maps have no
// prototype: a boss may be called "__proto__".
import { PHONE_TEXTS } from '/shared/content.js';
import { hasPhone, roxieReady } from '/shared/formulas.js';
import { RANKS } from '/shared/data.js';
import { store, setView } from './store.js';
import { post } from './api.js';

const KEY = 'rl.phone';
const KINGPIN = RANKS.length - 1; // rank indexes past the last named rank are Legend tiers
let mem = null; // the fallback when storage is blocked (private mode): this page only

const dict = (o) => {
  const d = Object.create(null);
  if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) d[k] = o[k];
  return d;
};
const own = (o, k) => !!o && Object.hasOwn(o, k);

function readAll() {
  let raw;
  try { raw = window.localStorage.getItem(KEY); } catch { return (mem ||= dict()); }
  let parsed = null;
  try { parsed = JSON.parse(raw || 'null'); } catch { parsed = null; }
  return dict(parsed);
}

function writeAll(all) {
  const names = Object.keys(all);
  if (names.length > 8) for (const n of names.slice(0, names.length - 8)) delete all[n];
  try { window.localStorage.setItem(KEY, JSON.stringify(all)); } catch { mem = all; }
}

const who = () => store.view?.state?.name || '';
const serverRec = (view = store.view) => {
  const p = view?.state?.phone;
  return p && typeof p === 'object' ? p : null;
};

function shape(r) {
  const out = r && typeof r === 'object' && !Array.isArray(r) ? r : {};
  out.booted = Number(out.booted) || 0;
  out.got = dict(out.got);
  out.read = dict(out.read);
  out.apps = dict(out.apps);
  return out;
}

/**
 * Runs `fn(record)` on this boss's record, fresh from storage and merged with the server's, and saves it when `fn`
 * (or the merge) changed something. Returns what `fn` returns. Without a signed-in boss, works on a throwaway.
 */
function withRecord(fn, { view = store.view } = {}) {
  const name = view?.state?.name || who();
  if (!name) return fn(shape(null));
  const all = readAll();
  const before = own(all, name) ? JSON.stringify(all[name]) : '';
  const r = shape(own(all, name) ? all[name] : null);
  mergeServer(r, view);
  const out = fn(r);
  if (JSON.stringify(r) !== before) {
    delete all[name]; // most recently used last, so the 8-name cap drops the oldest boss
    all[name] = r;
    writeAll(all);
  }
  return out;
}
const peek = (fn) => withRecord(fn);

/** The server's copy into this one: its boot time, every arrival (the earliest wins) and every read. */
function mergeServer(r, view) {
  const sp = serverRec(view);
  if (!sp) return;
  if (sp.booted > 0 && (!r.booted || sp.booted < r.booted)) {
    if (!r.booted) r.adopted = 1; // booted on another device: no boot sequence here, no unlock glow for open apps
    r.booted = sp.booted;
  }
  if (r.booted && view?.state?.flags?.phoneGrandfathered) r.legacy = 1;
  for (const [id, at] of Object.entries(sp.got || {})) if (at > 0 && (!r.got[id] || at < r.got[id])) r.got[id] = at;
  for (const id of Object.keys(sp.read || {})) if (r.got[id]) r.read[id] = 1;
}

// ───────────────────────────── to the server ─────────────────────────────
const sent = { booted: 0, got: new Set(), read: new Set(), boss: '' };
let syncing = false;
/** What this device knows and the server does not yet, sent once (fire and forget; the next poll carries it). */
function pushToServer(view = store.view) {
  if (!view || !hasPhone(view.state) || syncing) return;
  const name = view.state.name;
  if (sent.boss !== name) { sent.boss = name; sent.booted = 0; sent.got.clear(); sent.read.clear(); }
  const sp = serverRec(view) || {};
  const body = {};
  const got = {};
  const read = [];
  peek((r) => {
    if (!r.booted) return;
    if (!(sp.booted > 0) && sent.booted !== r.booted) body.booted = r.booted;
    for (const [id, at] of Object.entries(r.got)) if (!own(sp.got, id) && !sent.got.has(id)) got[id] = at;
    for (const id of Object.keys(r.read)) if (!own(sp.read, id) && !sent.read.has(id)) read.push(id);
  });
  if (Object.keys(got).length) body.got = got;
  if (read.length) body.read = read;
  if (!Object.keys(body).length) return;
  if (body.booted) sent.booted = body.booted;
  for (const id of Object.keys(got)) sent.got.add(id);
  for (const id of read) sent.read.add(id);
  syncing = true;
  post('/phone/sync', body, { quiet: true })
    .then((data) => { if (data?.view && store.view?.state?.name === name) setView(data.view); })
    .catch((e) => {
      if (e?.status >= 400 && e.status < 500 && e.status !== 429) return; // refused: sending it again will not help
      // the line or the server: try again with the next view
      sent.booted = 0;
      for (const id of Object.keys(got)) sent.got.delete(id);
      for (const id of read) sent.read.delete(id);
    })
    .finally(() => { syncing = false; });
}

// ───────────────────────────── the texts ─────────────────────────────
export const isBooted = () => peek((r) => !!r.booted);

/** Legend tier (0 below the first one). */
const legendTier = (view) => Math.max(0, (view?.derived?.rank?.index || 0) - KINGPIN);

/** Every text with a concrete id: the Legend text is one per tier reached (legend.1, legend.2, …). */
function catalogue(view) {
  const out = [];
  for (const t of PHONE_TEXTS || []) {
    if (t.when === 'legend') {
      const tier = legendTier(view);
      for (let n = 1; n <= tier; n++) out.push({ ...t, id: `${t.id}.${n}`, when: `legend:${n}` });
    } else out.push(t);
  }
  return out;
}

/** Whether a text's trigger holds for this view (docs/PHONE.md 7.3). */
function triggered(t, view, rec) {
  const s = view.state;
  const [kind, arg] = String(t.when).split(':');
  const n = Number(arg) || 0;
  switch (kind) {
    case 'boot': return !!rec.booted && !rec.legacy;
    case 'legacy': return !!rec.booted && !!rec.legacy;
    case 'rank': return (view.derived?.rank?.index || 0) >= n;
    case 'crew': return (s.crew?.length || 0) >= n;
    case 'heat': return (s.heat || 0) >= n;
    // In County, once any chase from the bust is settled: a boss who may still get away is not texted about his time.
    case 'jail': return !!(s.jail && s.jail.until > view.now) && !s.plays?.chase;
    case 'legend': return legendTier(view) >= n;
    case 'roxie': return roxieReady(s);
    default: return false;
  }
}

/**
 * A boss who already had the phone running on some other device before the server kept its memory: no boot here,
 * and the history arrives as already read, except the newest two texts.
 */
function adoptQuietly(r, view) {
  r.booted = Date.now() - 60_000;
  r.adopted = 1;
  let k = 0;
  const texts = catalogue(view).filter((t) => triggered(t, view, r));
  texts.forEach((t, i) => {
    r.got[t.id] ||= r.booted + 1000 * k++;
    if (i < texts.length - 2) r.read[t.id] = 1;
  });
}

/**
 * Hands out every text whose trigger has come true since the last look. Runs after each new view. Returns the
 * newly arrived texts (oldest first) so the phone can show a banner or buzz the tab.
 */
export function deliverTexts(view = store.view) {
  if (!view || !hasPhone(view.state)) return [];
  const fresh = withRecord((rec) => {
    // No record here or on the server, and a burner bought before the server noted when (flags.burnerAt): the
    // phone booted on another device before the server kept its memory. A grandfathered boss is not one of these:
    // his phone arrives with its own welcome.
    const f = view.state.flags || {};
    if (!rec.booted && !serverRec(view)?.booted && !f.burnerAt && !f.phoneGrandfathered) adoptQuietly(rec, view);
    if (!rec.booted) return [];
    const now = Date.now();
    const out = [];
    let boots = 0;
    // Arrival times only move forward, so a thread reads in the order its texts came in.
    let last = Math.max(0, ...Object.values(rec.got));
    for (const t of catalogue(view)) {
      if (rec.got[t.id] || !triggered(t, view, rec)) continue;
      // The texts that greet a new number arrive a second apart, in order (they come first in PHONE_TEXTS).
      const at = t.when === 'boot' ? rec.booted + 1000 * boots++ : Math.max(now, last + 1);
      rec.got[t.id] = at;
      last = Math.max(last, at);
      out.push(t);
    }
    return out;
  }, { view });
  pushToServer(view);
  return fresh;
}

/**
 * The phone has finished booting for this boss. A grandfathered boss (already in business when the phone arrived)
 * gets the history of everything already true as read, and one unread "welcome back" text instead of the lessons.
 */
export function markBooted(view = store.view) {
  if (!view) return;
  withRecord((rec) => {
    if (rec.booted) return;
    rec.booted = Date.now();
    if (view.state.flags?.phoneGrandfathered) {
      rec.legacy = 1;
      let k = 0;
      for (const t of catalogue(view)) {
        if (t.when === 'boot' || t.when === 'legacy' || !triggered(t, view, rec)) continue;
        rec.got[t.id] = rec.booted - 60_000 + k++;
        rec.read[t.id] = 1;
      }
    }
  }, { view });
  pushToServer(view);
}

/** Apps whose unlock moment is not news: the ones open when the phone booted (here or on another device). */
export const needsAppSeed = () => peek((r) => !!r.booted && !r.seeded);
export function seedApps(ids) {
  withRecord((rec) => {
    rec.seeded = 1;
    for (const id of ids) rec.apps[id] = 1;
  });
}

export const appSeen = (id) => peek((r) => !!r.apps[id]);
export function markAppSeen(id) {
  return withRecord((rec) => {
    if (rec.apps[id]) return false;
    rec.apps[id] = 1;
    return true;
  });
}

/** The texts this boss has, oldest first: { ...text, at, unread }. Optionally only one sender's. */
export function inbox(view = store.view, from = '') {
  if (!view) return [];
  const order = new Map((PHONE_TEXTS || []).map((t, i) => [t.id, i]));
  return peek((rec) => catalogue(view)
    .filter((t) => rec.got[t.id] && (!from || t.from === from))
    .map((t) => ({ ...t, at: rec.got[t.id], unread: !rec.read[t.id] }))
    .sort((a, b) => a.at - b.at || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
}

/** Unread texts, counted from the same list the threads show (a text the threads no longer list is not counted). */
export function unreadCount(view = store.view) {
  if (!view || !hasPhone(view.state) || !isBooted()) return 0;
  return inbox(view).filter((t) => t.unread).length;
}

export function markRead(ids) {
  const changed = withRecord((rec) => {
    let any = false;
    for (const id of ids) if (rec.got[id] && !rec.read[id]) { rec.read[id] = 1; any = true; }
    return any;
  });
  if (changed) pushToServer();
  return changed;
}
