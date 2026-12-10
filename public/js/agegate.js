// The adults-only gate (18+). Asked once per device (localStorage 'rl.age18'; memory only when storage is blocked)
// before anything of the game is shown: over the title screen for a visitor, and before the game mounts for a browser
// that is still signed in (main.js enterGame), so a kept session cookie never skips it. Leave goes to a blank page.
import { GAME } from '/shared/data.js';
import { esc } from './util.js';

const AGE_KEY = 'rl.age18';
let ageOkMem = false; // storage blocked (private mode): remember the answer for this visit only
let pending = null; // the gate on screen: one at a time

export function ageConfirmed() {
  if (ageOkMem) return true;
  try { return window.localStorage.getItem(AGE_KEY) === '1'; } catch { return false; }
}

function confirmAge() {
  ageOkMem = true;
  try { window.localStorage.setItem(AGE_KEY, '1'); } catch { /* private mode: this visit only */ }
}

/**
 * Shows the gate inside `host`; everything in `behind` is inert until the visitor answers. Resolves once they say
 * they are 18 or older (Leave never resolves: the page goes blank).
 * @param {HTMLElement} host
 * @param {Element[]} [behind]
 * @returns {Promise<void>}
 */
export function showAgeGate(host, behind = []) {
  if (pending) return pending;
  for (const el of behind) el.inert = true;
  host.insertAdjacentHTML('beforeend', `
    <div class="agegate" role="dialog" aria-modal="true" aria-labelledby="agegate-title" aria-describedby="agegate-text">
      <div class="agegate__card">
        <div class="agegate__seal" aria-hidden="true"><b>18<sup>+</sup></b></div>
        <p class="agegate__kicker">${esc(GAME.city)} · after dark</p>
        <h2 class="agegate__title" id="agegate-title">Adults only.</h2>
        <p class="agegate__text" id="agegate-text">RED LEDGER contains blood, prostitution and adult language.</p>
        <div class="agegate__actions">
          <button class="btn btn--primary btn--lg btn--block" type="button" data-age="yes">I'm 18 or older</button>
          <button class="btn btn--ghost btn--lg btn--block" type="button" data-age="no">Leave</button>
        </div>
        <p class="agegate__fine">Your answer is kept on this device.</p>
      </div>
    </div>`);
  const gate = host.lastElementChild;
  pending = new Promise((resolve) => {
    gate.addEventListener('click', (e) => {
      const b = e.target.closest('[data-age]');
      if (!b) return;
      if (b.dataset.age !== 'yes') {
        window.location.replace('about:blank');
        return;
      }
      confirmAge();
      for (const el of behind) el.inert = false;
      gate.classList.add('is-leaving');
      setTimeout(() => gate.remove(), 260);
      pending = null;
      resolve();
    });
  });
  // Tab cycles between the two answers (everything behind is inert)
  gate.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const [first, last] = [gate.querySelector('[data-age="yes"]'), gate.querySelector('[data-age="no"]')];
    if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  });
  setTimeout(() => gate.querySelector('[data-age="yes"]')?.focus({ preventScroll: true }), 40);
  return pending;
}

/** Resolves at once on a device that already answered; otherwise asks over the whole page first. */
export function requireAge(app) {
  if (ageConfirmed()) return Promise.resolve();
  return showAgeGate(document.body, [app, document.getElementById('toasts')].filter(Boolean));
}
