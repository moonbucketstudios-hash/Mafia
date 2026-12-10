// Title / sign-in screen: rain and smoke over a red-lit skyline, the RED LEDGER logo, Sign in / New boss tabs,
// and a portrait picker (six generated faces, reroll, gender toggle) for new bosses. On a first visit an age gate
// sits over it until the visitor says they are 18 or older (kept in localStorage 'rl.age18'); Leave goes to a blank
// page.
import { GAME } from '/shared/data.js';
import { TITLE_QUOTES } from '/shared/content.js';
import { formatMoney } from '/shared/format.js';
import { rankTitle } from '/shared/formulas.js';
import { esc, cls, randomSeed } from './util.js';
import { icon, portrait } from './ui.js';
import { api, get } from './api.js';
import { skylineSVG } from './skyline.js';
import { musicToggle } from './music.js';

let state = null;

const AGE_KEY = 'rl.age18';
let ageOkMem = false; // storage blocked (private mode): remember the answer for this visit only

function ageConfirmed() {
  if (ageOkMem) return true;
  try { return window.localStorage.getItem(AGE_KEY) === '1'; } catch { return false; }
}

function confirmAge() {
  ageOkMem = true;
  try { window.localStorage.setItem(AGE_KEY, '1'); } catch { /* private mode: this visit only */ }
}

function freshFaces() {
  return Array.from({ length: 6 }, () => randomSeed());
}

/**
 * Renders the title screen into `app`. `onSignedIn(me)` is called after a successful login/registration.
 * @param {HTMLElement} app
 * @param {{ onSignedIn: (me: object) => void, tab?: 'login'|'register' }} opts
 */
export function renderTitle(app, { onSignedIn, tab = 'register' } = {}) {
  state = { tab, seeds: freshFaces(), gender: 'm', pick: 0, busy: false, onSignedIn };
  const quote = TITLE_QUOTES.length ? TITLE_QUOTES[Math.floor(Math.random() * TITLE_QUOTES.length)] : GAME.tagline;
  app.innerHTML = `
    <div class="title">
      <div class="title__sky" aria-hidden="true">
        <div class="title__glow"></div>
        <div class="skyline">${skylineSVG()}</div>
        <div class="smoke smoke--a"></div><div class="smoke smoke--b"></div><div class="smoke smoke--c"></div>
        <div class="rain rain--far"></div><div class="rain rain--near"></div>
        <div class="title__blinds"></div>
      </div>
      ${musicToggle({ extra: 'music-btn--round title__music' })}
      <div class="title__layout">
        <section class="title__hero">
          <div class="logo">
            <span class="logo__seal">${icon('gun-rose')}</span>
            <h1 class="logo__word"><span>RED</span> <span>LEDGER</span></h1>
            <div class="logo__rule" aria-hidden="true"><i></i>${icon('dagger-rose')}<i></i></div>
            <p class="logo__tag">${esc(GAME.tagline)}</p>
          </div>
          <blockquote class="title__quote">“${esc(quote)}”</blockquote>
          <div class="title__ledger" id="title-ledger" aria-live="polite"></div>
        </section>
        <section class="title__card" aria-label="Sign in or join">
          <div class="tabs tabs--title" role="tablist">
            <button class="tabs__tab" type="button" role="tab" data-tab="register">New boss</button>
            <button class="tabs__tab" type="button" role="tab" data-tab="login">Sign in</button>
          </div>
          <div class="title__form" id="title-form"></div>
        </section>
      </div>
      <footer class="title__foot">An original noir game · Icons by game-icons.net (CC BY 3.0) · <span>${esc(GAME.city)}</span></footer>
    </div>`;
  app.querySelector('.tabs--title').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b || state.busy) return;
    state.tab = b.dataset.tab;
    renderForm(app);
  });
  renderForm(app);
  loadLedgerTeaser(app);
  if (!ageConfirmed()) showAgeGate(app);
}

/** The adults-only gate: the title stays inert behind it until the visitor answers. */
function showAgeGate(app) {
  const title = app.querySelector('.title');
  const behind = [title.querySelector('.title__layout'), title.querySelector('.title__music'), title.querySelector('.title__foot')].filter(Boolean);
  for (const el of behind) el.inert = true;
  title.insertAdjacentHTML('beforeend', `
    <div class="agegate" role="dialog" aria-modal="true" aria-labelledby="agegate-title" aria-describedby="agegate-text">
      <div class="agegate__card">
        <div class="agegate__seal" aria-hidden="true"><b>18<sup>+</sup></b></div>
        <p class="agegate__kicker">${esc(GAME.city)} · after dark</p>
        <h2 class="agegate__title" id="agegate-title">Adults only.</h2>
        <p class="agegate__text" id="agegate-text">RED LEDGER contains blood, vice and adult language.</p>
        <div class="agegate__actions">
          <button class="btn btn--primary btn--lg btn--block" type="button" data-age="yes">I'm 18 or older</button>
          <button class="btn btn--ghost btn--lg btn--block" type="button" data-age="no">Leave</button>
        </div>
        <p class="agegate__fine">Your answer is kept on this device.</p>
      </div>
    </div>`);
  const gate = title.querySelector('.agegate');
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
    app.querySelector('#title-form input')?.focus({ preventScroll: true });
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
}

function renderForm(app) {
  for (const t of app.querySelectorAll('.tabs--title [data-tab]')) {
    const on = t.dataset.tab === state.tab;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', String(on));
  }
  const host = app.querySelector('#title-form');
  if (state.tab === 'login') {
    host.innerHTML = `
      <form class="form" id="login-form" novalidate>
        <p class="form__lead">Welcome back. The city kept your seat warm.</p>
        <label class="field"><span class="field__label">Name</span>
          <input class="input" name="name" autocomplete="username" maxlength="64" required placeholder="Your name in this town" spellcheck="false"></label>
        <label class="field"><span class="field__label">Password</span>
          <input class="input" name="password" type="password" autocomplete="current-password" maxlength="100" required placeholder="••••••"></label>
        <p class="form__error" role="alert" hidden></p>
        <button class="btn btn--primary btn--lg btn--block" type="submit">${icon('steel-door')}Enter Port Carmine</button>
        <p class="form__alt">New in town? <button class="link" type="button" data-tab-switch="register">Make a name for yourself</button></p>
      </form>`;
  } else {
    host.innerHTML = `
      <form class="form" id="register-form" novalidate>
        <label class="field"><span class="field__label field__label--type">What do they call you?</span>
          <input class="input input--name" name="name" autocomplete="username" maxlength="64" required placeholder="e.g. Vito Marrone" spellcheck="false"></label>
        <div class="field">
          <div class="field__row"><span class="field__label">Choose your face</span>
            <div class="seg" role="group" aria-label="Portrait style">
              <button type="button" class="seg__btn" data-gender="m">Men</button>
              <button type="button" class="seg__btn" data-gender="f">Women</button>
            </div>
            <button class="btn btn--icon btn--ghost" type="button" data-reroll aria-label="New faces" title="New faces">${icon('rolling-dices')}</button>
          </div>
          <div class="faces" id="faces" role="radiogroup" aria-label="Boss portrait"></div>
        </div>
        <label class="field"><span class="field__label">Password</span>
          <input class="input" name="password" type="password" autocomplete="new-password" minlength="6" maxlength="100" required placeholder="At least 6 characters"></label>
        <p class="form__error" role="alert" hidden></p>
        <button class="btn btn--primary btn--lg btn--block" type="submit">${icon('quill-ink')}Sign the ledger</button>
        <p class="form__alt">Already made your name? <button class="link" type="button" data-tab-switch="login">Sign in</button></p>
      </form>`;
    renderFaces(app);
    host.querySelector('[data-reroll]').addEventListener('click', () => {
      state.seeds = freshFaces();
      state.pick = 0;
      renderFaces(app);
    });
    host.querySelector('.seg').addEventListener('click', (e) => {
      const b = e.target.closest('[data-gender]');
      if (!b) return;
      state.gender = b.dataset.gender;
      renderFaces(app);
    });
  }
  host.querySelector('[data-tab-switch]')?.addEventListener('click', (e) => {
    state.tab = e.currentTarget.dataset.tabSwitch;
    renderForm(app);
  });
  const form = host.querySelector('form');
  form.addEventListener('submit', (e) => { e.preventDefault(); submit(app, form); });
  setTimeout(() => form.querySelector('input')?.focus({ preventScroll: true }), 30);
}

function renderFaces(app) {
  const host = app.querySelector('#faces');
  if (!host) return;
  for (const b of app.querySelectorAll('[data-gender]')) {
    const on = b.dataset.gender === state.gender;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  host.innerHTML = state.seeds.map((seed, i) => `
    <button type="button" class="${cls('face', i === state.pick && 'is-picked')}" role="radio" aria-checked="${i === state.pick}" aria-label="Portrait ${i + 1}" data-face="${i}">
      ${portrait({ seed, gender: state.gender, role: 'boss' }, { size: 132, slot: 'title' })}
      <span class="face__check" aria-hidden="true">${icon('wax-seal')}</span>
    </button>`).join('');
  host.onclick = null;
  host.addEventListener('click', onFaceClick);
}

function onFaceClick(e) {
  const b = e.target.closest('[data-face]');
  if (!b) return;
  state.pick = Number(b.dataset.face);
  for (const f of b.parentElement.children) {
    const on = f === b;
    f.classList.toggle('is-picked', on);
    f.setAttribute('aria-checked', String(on));
  }
}

async function submit(app, form) {
  if (state.busy) return;
  const err = form.querySelector('.form__error');
  const name = form.elements.name.value.normalize('NFC').replace(/\s+/g, ' ').trim();
  const password = form.elements.password.value;
  const fail = (msg) => { err.textContent = msg; err.hidden = false; };
  err.hidden = true;
  const len = [...name].length;
  if (len < 3 || len > 20) return fail('Names run 3 to 20 characters.');
  if (!/^[\p{L}\p{N} .'_-]+$/u.test(name) || !/\p{L}/u.test(name)) return fail('Letters, digits, spaces and . \' _ - only, with at least one letter.');
  if (password.length < 6) return fail('Your password needs at least 6 characters.');
  state.busy = true;
  const btn = form.querySelector('[type="submit"]');
  btn.classList.add('is-busy');
  try {
    const body = state.tab === 'login'
      ? { name, password }
      : { name, password, avatar: { seed: state.seeds[state.pick], gender: state.gender } };
    const data = await api(state.tab === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body, quiet: true });
    state.onSignedIn(data.me);
  } catch (e) {
    fail(e.message || 'Something went wrong.');
    state.busy = false;
    btn.classList.remove('is-busy');
  }
}

async function loadLedgerTeaser(app) {
  try {
    const data = await get('/leaderboard?limit=3', { quiet: true });
    const host = app.querySelector('#title-ledger');
    if (!host || !data.rows?.length) return;
    host.innerHTML = `
      <div class="teaser">
        <div class="teaser__head">${icon('black-book')}<span>Tonight on The Ledger</span><em>${data.total.toLocaleString('en-US')} ${data.total === 1 ? 'boss' : 'bosses'} in ${esc(GAME.city)}</em></div>
        <ol class="teaser__list">${data.rows.map((r) => `
          <li>${portrait({ ...r.avatar, role: 'boss' }, { size: 40, slot: 'teaser' })}
            <span class="teaser__name">${esc(r.name)}<small>${esc(r.rankTitle || rankTitle(r.rankIndex || 0))}</small></span>
            <b>${esc(formatMoney(r.score))}</b></li>`).join('')}
        </ol>
      </div>`;
  } catch { /* the teaser is decoration */ }
}
