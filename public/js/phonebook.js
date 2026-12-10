// The burner's memory: which texts this boss has received and read, whether the phone has booted, and which apps
// have had their unlock moment. Texts are derived on the client from shared/content.js PHONE_TEXTS (no server state),
// kept per boss name in localStorage 'rl.phone' (at most 8 names, like 'rl.hqSeen'; memory only when storage is
// blocked): { booted: <ms>, legacy: 1?, got: { <id>: <ms> }, read: { <id>: 1 }, apps: { <appId>: 1 } }.
import { PHONE_TEXTS } from '/shared/content.js';
import { hasPhone } from '/shared/formulas.js';
import { RANKS } from '/shared/data.js';
import { store } from './store.js';

const KEY = 'rl.phone';
const KINGPIN = RANKS.length - 1; // rank indexes past the last named rank are Legend tiers
let mem = null;

function readAll() {
  if (mem) return mem;
  try { mem = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch { mem = null; }
  if (!mem || typeof mem !== 'object' || Array.isArray(mem)) mem = {};
  return mem;
}

function save() {
  const all = readAll();
  const names = Object.keys(all);
  if (names.length > 8) for (const n of names.slice(0, names.length - 8)) delete all[n];
  try { window.localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode: memory only */ }
}

const who = () => store.view?.state?.name || '';

/** This boss's record (created on first use). */
function record() {
  const all = readAll();
  const name = who();
  if (!name) return { booted: 0, got: {}, read: {}, apps: {} };
  let r = all[name];
  if (!r || typeof r !== 'object') {
    r = all[name] = { booted: 0, got: {}, read: {}, apps: {} };
  } else {
    // most recently used last, so the 8-name cap drops the oldest boss
    delete all[name];
    all[name] = r;
  }
  r.got ||= {};
  r.read ||= {};
  r.apps ||= {};
  return r;
}

export const isBooted = () => !!record().booted;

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
    case 'jail': return !!(s.jail && s.jail.until > view.now);
    case 'legend': return legendTier(view) >= n;
    default: return false;
  }
}

/**
 * Hands out every text whose trigger has come true since the last look. Runs after each new view. Returns the
 * newly arrived texts (oldest first) so the phone can show a banner or buzz the tab.
 */
export function deliverTexts(view = store.view) {
  if (!view || !hasPhone(view.state)) return [];
  const rec = record();
  if (!rec.booted) return [];
  const now = Date.now();
  const fresh = [];
  let boots = 0;
  // Arrival times only move forward, so a thread reads in the order its texts came in.
  let last = Math.max(0, ...Object.values(rec.got));
  for (const t of catalogue(view)) {
    if (rec.got[t.id] || !triggered(t, view, rec)) continue;
    // The texts that greet a new number arrive a second apart, in order (they come first in PHONE_TEXTS).
    const at = t.when === 'boot' ? rec.booted + 1000 * boots++ : Math.max(now, last + 1);
    rec.got[t.id] = at;
    last = Math.max(last, at);
    fresh.push(t);
  }
  if (fresh.length) save();
  return fresh;
}

/**
 * The phone has finished booting for this boss. A grandfathered boss (already in business when the phone arrived)
 * gets the history of everything already true as read, and one unread "welcome back" text instead of the lessons.
 */
export function markBooted(view = store.view) {
  const rec = record();
  if (rec.booted || !view) return;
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
  // Apps already open at boot do not get an unlock moment; later unlocks do.
  save();
}

/** Remember the apps open right now (their unlock moment is not news). */
export function seedApps(ids) {
  const rec = record();
  let changed = false;
  for (const id of ids) if (!rec.apps[id]) { rec.apps[id] = 1; changed = true; }
  if (changed) save();
}

export const appSeen = (id) => !!record().apps[id];
export function markAppSeen(id) {
  const rec = record();
  if (rec.apps[id]) return false;
  rec.apps[id] = 1;
  save();
  return true;
}

/** The texts this boss has, oldest first: { ...text, at, unread }. Optionally only one sender's. */
export function inbox(view = store.view, from = '') {
  if (!view) return [];
  const rec = record();
  const order = new Map((PHONE_TEXTS || []).map((t, i) => [t.id, i]));
  return catalogue(view)
    .filter((t) => rec.got[t.id] && (!from || t.from === from))
    .map((t) => ({ ...t, at: rec.got[t.id], unread: !rec.read[t.id] }))
    .sort((a, b) => a.at - b.at || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export function unreadCount(view = store.view) {
  if (!view || !hasPhone(view.state)) return 0;
  const rec = record();
  if (!rec.booted) return 0;
  return Object.keys(rec.got).filter((id) => !rec.read[id]).length;
}

export function markRead(ids) {
  const rec = record();
  let changed = false;
  for (const id of ids) if (rec.got[id] && !rec.read[id]) { rec.read[id] = 1; changed = true; }
  if (changed) save();
  return changed;
}
