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
/** The director registers how outcomes/events are presented. */
export const onResult = (fn) => { resultHandler = fn; };

/**
 * POST an action. Marks `btn` busy while in flight, applies the returned view, shows an optional success toast
 * and hands `result` to the director. Resolves to the response data, or null on failure (already toasted).
 */
export async function act(path, body, { btn = null, success = '', successKind = 'success', successIcon } = {}) {
  if (btn) { btn.classList.add('is-busy'); btn.setAttribute('aria-busy', 'true'); }
  try {
    const data = await post(path, body);
    if (data.view) setView(data.view);
    if (success) toast(success, successKind, { ic: successIcon });
    resultHandler(data.result || null, path);
    return data;
  } catch {
    return null;
  } finally {
    if (btn) { btn.classList.remove('is-busy'); btn.removeAttribute('aria-busy'); }
  }
}
