// Street tips: quiet (PLAN §3.2, docs/plays/tips.md). A switch kept on this device (localStorage 'rl.tips' =
// { quiet }; memory only when storage is blocked): quiet means a new tip neither buzzes nor puts its pill beside the
// pocket phone; its card still shows in the "Right now" rail on Operations and the Hideout. The Dossier's Settings
// and the phone's Settings app both draw the switch (tipsQuietToggle) and press it (data-act="tips-quiet", registered
// by the Street Tips kind). A leaf module on purpose: the views import it without touching the play kinds.
import { esc, cls } from '../util.js';
import { icon, SPRITE } from '../ui.js';

const KEY = 'rl.tips';
let quiet = read();
const listeners = new Set();

function read() {
  try {
    const p = JSON.parse(window.localStorage.getItem(KEY) || 'null');
    return !!(p && p.quiet === true);
  } catch {
    return false;
  }
}

/** Whether street tips are quiet on this device. */
export const tipsQuiet = () => quiet;

/** Calls fn(quiet) whenever the switch changes. */
export function onTipsQuiet(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Every switch on the page shows the current state (the markup is morph()-safe on its own). */
function sync() {
  if (typeof document === 'undefined') return;
  for (const b of document.querySelectorAll('[data-act="tips-quiet"]')) {
    b.setAttribute('aria-pressed', String(quiet));
    b.classList.toggle('is-on', quiet);
    b.classList.toggle('is-off', !quiet);
    const label = b.querySelector('.music-btn__text');
    if (label) label.textContent = labelOf(quiet);
    const ic = b.querySelector('use');
    if (ic) ic.setAttribute('href', `${SPRITE}#gi-${quiet ? 'sound-off' : 'sound-on'}`);
  }
}

/** Turns the quiet switch on or off (kept on this device). */
export function setTipsQuiet(on) {
  quiet = !!on;
  try { window.localStorage.setItem(KEY, JSON.stringify({ quiet })); } catch { /* private mode: this visit only */ }
  sync();
  for (const fn of [...listeners]) {
    try { fn(quiet); } catch (e) { console.warn('[tips] quiet listener failed', e); }
  }
}

const labelOf = (q) => (q ? 'Tips quiet' : 'Tips buzz');

/**
 * The switch: a data-act="tips-quiet" button, pressed while tips are quiet. `extra` styles it ('btn btn--ghost
 * music-btn--wide' in the Dossier, 'pswitch' in the phone's Settings app); `text` shows its label.
 */
export function tipsQuietToggle({ extra = '', key = '', text = false } = {}) {
  return `<button class="${cls('music-btn', extra, quiet ? 'is-on' : 'is-off')}" type="button" data-act="tips-quiet"${key ? ` data-key="${esc(key)}"` : ''} aria-pressed="${quiet}" aria-label="Street tips: quiet" title="Street tips: quiet">${icon(quiet ? 'sound-off' : 'sound-on')}${text ? `<span class="music-btn__text">${labelOf(quiet)}</span>` : ''}</button>`;
}
