// Cache for public, non-view data (The Ledger, The Wire, dossiers) with a short TTL and change notification.
import { get } from './api.js';

const cache = new Map(); // key → { data, at, promise }
const listeners = new Set();

export const onRemote = (fn) => listeners.add(fn);

const PATHS = {
  ledger: () => '/leaderboard?limit=100',
  ledgerTop: () => '/leaderboard?limit=5',
  wire: () => '/wire?limit=40',
  player: (id) => `/players/${encodeURIComponent(id)}`
};

/** Cached value (or undefined). Triggers a background fetch when missing or older than ttl ms. */
export function remote(kind, arg = '', ttl = 20_000) {
  const key = `${kind}:${arg}`;
  const hit = cache.get(key);
  if (!hit || (Date.now() - hit.at > ttl && !hit.promise)) fetchRemote(kind, arg);
  return hit?.data;
}

export function remoteError(kind, arg = '') {
  return cache.get(`${kind}:${arg}`)?.error;
}

export function fetchRemote(kind, arg = '') {
  const key = `${kind}:${arg}`;
  const entry = cache.get(key) || { data: undefined, at: 0, promise: null, error: null };
  if (entry.promise) return entry.promise;
  entry.promise = get(PATHS[kind](arg), { quiet: true })
    .then((d) => { entry.data = d; entry.error = null; })
    .catch((e) => { entry.error = e; })
    .finally(() => {
      entry.at = Date.now();
      entry.promise = null;
      for (const fn of listeners) fn(kind, arg);
    });
  cache.set(key, entry);
  return entry.promise;
}

export function invalidateRemote(kind) {
  for (const [k, v] of cache) if (!kind || k.startsWith(`${kind}:`)) v.at = 0;
}

export function clearRemote() {
  cache.clear();
}
