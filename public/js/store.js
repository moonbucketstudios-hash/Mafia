// The client store: the last view the server sent, the signed-in player, and the server clock offset.
// The server is authoritative; between polls the browser only interpolates money and heat for a live feel.
import { GAME } from '/shared/data.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const subs = new Set();

export const store = {
  me: null, // { playerId, name }
  view: null, // see docs/CONTRACT.md §4
  offset: 0, // serverNow - Date.now()
  receivedAt: 0
};

/** Server time in ms, estimated from the last response. */
export const serverNow = () => Date.now() + store.offset;

export function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function notify() {
  for (const fn of [...subs]) {
    try { fn(store.view); } catch (e) { console.warn('[store] subscriber failed', e); }
  }
}

/** Replaces the view (ignores stale responses that arrive out of order). Returns true if applied. */
export function setView(view) {
  if (!view || typeof view.now !== 'number') return false;
  if (store.view && view.now < store.view.now) return false;
  const offset = view.now - Date.now();
  // Keep the offset steady unless the clock really moved: avoids countdown jitter from network latency.
  if (!store.view || Math.abs(offset - store.offset) > 400) store.offset = offset;
  store.view = view;
  store.receivedAt = Date.now();
  notify();
  return true;
}

export function clearSession() {
  store.me = null;
  store.view = null;
}

/**
 * Interpolates the passive economy (same order of operations as the server tick) from the last view to `t`.
 * @returns {{ stash:number, clean:number, heat:number, cash:number }}
 */
export function economyAt(t = serverNow()) {
  const v = store.view;
  if (!v) return { stash: 0, clean: 0, heat: 0, cash: 0 };
  const s = v.state;
  const m = v.derived.mods;
  const capEnd = (s.lastActive || v.now) + GAME.offlineCapHours * HOUR;
  const from = Math.min(v.now, capEnd);
  const to = Math.min(Math.max(t, v.now), capEnd);
  const h = Math.max(0, to - from) / HOUR;
  let stash = s.stash + m.dirtyPerHour * h;
  let clean = s.clean + m.cleanPerHour * h;
  const pay = (m.wagesPerHour + m.upkeepPerHour) * h;
  const fromStash = Math.min(stash, pay);
  stash -= fromStash;
  clean = Math.max(0, clean - (pay - fromStash));
  const wash = Math.min(stash, m.launderPerHour * h);
  stash -= wash;
  clean += wash;

  // Heat decays over the full elapsed time; laying low multiplies the rate until it ends.
  let heat = s.heat || 0;
  const dtMin = Math.max(0, t - v.now) / MIN;
  if (heat > 0 && dtMin > 0) {
    // mods.heatDecayPerMin already includes the lay-low factor (mods.layLowMult: >1 only once every job is home).
    const rate = m.heatDecayPerMin;
    if (s.layLowUntil && s.layLowUntil > v.now) {
      const lowMin = Math.min(dtMin, (s.layLowUntil - v.now) / MIN);
      heat -= rate * lowMin + (rate / (m.layLowMult || 1)) * (dtMin - lowMin);
    } else heat -= rate * dtMin;
    heat = Math.max(0, heat);
  }
  return { stash: Math.max(0, stash), clean: Math.max(0, clean), heat, cash: Math.max(0, stash) + Math.max(0, clean) };
}

/** A copy of the state with stash/clean/heat brought up to `t` (for previews that depend on them). */
export function liveState(t = serverNow()) {
  const v = store.view;
  if (!v) return null;
  const e = economyAt(t);
  return { ...v.state, stash: e.stash, clean: e.clean, heat: e.heat };
}
