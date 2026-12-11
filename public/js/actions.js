// Action plumbing: a registry for click delegation (no inline handlers: CSP script-src 'self') and a runner that
// posts to the API, swaps in the returned view, and routes results (outcomes, events) to the director.
import { post } from './api.js';
import { setView } from './store.js';
import { toast } from './ui.js';

const registry = new Map();

/** Register click actions: { name: (el, event) => void }. Elements opt in with data-act="name". */
export function registerActions(map) {
  for (const [k, fn] of Object.entries(map)) registry.set(k, fn);
}

export function installDelegation(root = document) {
  root.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.classList.contains('is-busy') || el.getAttribute('aria-disabled') === 'true') return;
    const fn = registry.get(el.getAttribute('data-act'));
    if (!fn) return;
    if (el.tagName === 'A' || el.tagName === 'BUTTON') e.preventDefault();
    fn(el, e);
  });
}

let resultHandler = () => {};
let refresher = null;
/** main.js registers how to re-fetch the state (GET /api/state). */
export const setRefresher = (fn) => { refresher = fn; };

/**
 * After a refused action, re-sync with the server. A 4xx usually means this tab is behind (the job was collected,
 * the candidate hired or the event answered in another tab), so stale buttons and cards should go away at once
 * instead of waiting for the next poll. Rate limits and lost sessions are handled elsewhere.
 */
export function refreshAfterError(err) {
  if (!err || err.code === 'auth') return;
  const status = Number(err.status) || 0;
  // A dead line or a server error: the refresh also tells main.js to show (or clear) the offline strip.
  if (err.code === 'network' || err.code === 'timeout' || status >= 500 || (status >= 400 && status !== 429 && status !== 401)) refresher?.();
}
/** The director registers how outcomes/events are presented. */
export const onResult = (fn) => { resultHandler = fn; };

/**
 * POST an action. Marks `btn` busy while in flight, applies the returned view, shows an optional success toast
 * and hands `result` to the director. Resolves to the response data, or null on failure (already toasted).
 * `success` / `successIcon` may be functions of the response data, for toasts that name what the server did.
 */
export async function act(path, body, { btn = null, success = '', successKind = 'success', successIcon } = {}) {
  if (btn) { btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true'); }
  try {
    const data = await post(path, body);
    if (data.view) setView(data.view);
    const msg = typeof success === 'function' ? success(data) : success;
    if (msg) toast(msg, successKind, { ic: typeof successIcon === 'function' ? successIcon(data) : successIcon });
    resultHandler(data.result || null, path);
    return data;
  } catch (err) {
    refreshAfterError(err);
    return null;
  } finally {
    if (btn) { btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); }
  }
}
