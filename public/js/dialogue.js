// Cinematic dialogue panel: letterboxed band, large portrait, name plate, typewriter text (click to complete),
// stacked choices with cost / hint / requirement chips. Used for the first-login tutorial and dialogue events.
import { NPCS, TUTORIAL } from '/shared/content.js';
import { ROLES } from '/shared/data.js';
import { crewDisplayName } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls, prefersReducedMotion } from './util.js';
import { icon, medal, npcPortrait, portrait, openModal, toast } from './ui.js';
import { post } from './api.js';
import { setView, subscribe, economyAt } from './store.js';
import { refreshAfterError } from './actions.js';
import { typingSound, sfxEvent, sfxEffects } from './sfx.js';

// ───────────────────────────── typewriter ─────────────────────────────
/** Types `text` into `el` (with quiet key sounds). Returns { skip(), done: Promise }. Honours prefers-reduced-motion. */
export function typewriter(el, text, { cps = 75 } = {}) {
  let finished = false;
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  el.setAttribute('aria-label', text);
  el.classList.remove('is-typed'); // a new line is not typed yet (the tutorial's Continue completes it first)
  const textNode = document.createElement('span');
  const caret = document.createElement('span');
  caret.className = 'tw-caret';
  caret.setAttribute('aria-hidden', 'true');
  el.replaceChildren(textNode, caret);
  const keys = typingSound(el);
  const finish = (complete = false) => {
    if (finished) return;
    finished = true;
    keys.end(complete);
    textNode.textContent = text;
    caret.remove();
    el.classList.add('is-typed');
    resolve();
  };
  if (prefersReducedMotion() || !text) { finish(); return { skip: () => finish(), done }; }
  const start = performance.now();
  const step = (t) => {
    if (finished) return;
    const n = Math.min(text.length, Math.floor(((t - start) / 1000) * cps));
    textNode.textContent = text.slice(0, n);
    keys.at(n, text);
    if (n >= text.length) finish(true);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return { skip: () => finish(), done };
}

// ───────────────────────────── panel ─────────────────────────────
function speakerFor({ npc, crew }) {
  if (npc === 'crew' && crew) {
    const role = ROLES[crew.role];
    return {
      face: portrait(crew, { size: 320, slot: 'dlg', extra: 'dlg__face' }),
      kicker: role ? `Your ${role.name}` : 'Your crew',
      name: crewDisplayName(crew)
    };
  }
  const info = NPCS[npc] || { name: 'A stranger', title: '' };
  return { face: npcPortrait(npc, { size: 320, extra: 'dlg__face' }), kicker: info.title, name: info.name };
}

function openPanel({ speaker, header = '', label, extra = '', focus }) {
  const m = openModal({
    kind: 'dialogue',
    dismissible: false,
    label,
    focus,
    extra: cls('dlg', extra),
    html: `
      <div class="dlg__band">
        <div class="dlg__inner">
          <div class="dlg__portrait">${speaker.face}<span class="dlg__blinds" aria-hidden="true"></span></div>
          <div class="dlg__body">
            <div class="dlg__plate">
              ${speaker.kicker ? `<span class="dlg__kicker">${esc(speaker.kicker)}</span>` : ''}
              <h2 class="dlg__name">${esc(speaker.name)}</h2>
            </div>
            ${header ? `<div class="dlg__header">${header}</div>` : ''}
            <p class="dlg__text" data-dlg-text></p>
            <div class="dlg__options" data-dlg-options></div>
          </div>
        </div>
      </div>`
  });
  const spot = document.createElement('div');
  spot.className = 'dlg__spot';
  spot.setAttribute('aria-hidden', 'true');
  m.root.insertBefore(spot, m.panel);
  // The panel scrolls on short screens: always start at the top (speaker, then text, then choices).
  m.panel.scrollTop = 0;
  return m;
}

/** Focuses a control inside the (scrollable) dialogue panel and brings it into view without jumping. */
function focusIn(m, el) {
  if (!el || !m.open) return;
  el.focus({ preventScroll: true });
  if (m.panel.scrollHeight > m.panel.clientHeight + 1) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/**
 * How an option is blocked right now. Money is re-checked every second by the live layer (data-cost); anything
 * else the server reported (e.g. "Needs an idle Bookkeeper.") keeps the button disabled (data-block).
 */
function optionState(o, cash) {
  const cost = Number(o.cost) || 0;
  const cashShort = cost > 0 && cost > cash + 1e-6;
  const other = !!o.disabled && (!cashShort || !/cash/i.test(o.reason || ''));
  return { cost, cashShort, other, reason: other ? (o.reason || 'Not available right now.') : '' };
}

function optionButton(o, i, cash) {
  const st = optionState(o, cash);
  const cost = st.cost ? `<span class="dlg-opt__cost">${icon('pay-money')}${esc(formatMoney(st.cost))}</span>` : '';
  const hint = o.hint ? `<span class="dlg-opt__hint">${esc(o.hint)}</span>` : '';
  const reason = `<span class="dlg-opt__reason" data-reason${st.other ? '' : ' hidden'}>${icon('padlock')}<span>${esc(st.reason)}</span></span>`
    + (st.cost ? `<span class="dlg-opt__reason dlg-opt__reason--cash">${icon('padlock')}<span>Not enough cash.</span></span>` : '');
  const off = st.other || st.cashShort;
  return `<button class="${cls('dlg-opt', st.cashShort && 'is-short')}" type="button" data-opt="${esc(o.id)}"${st.cost ? ` data-cost="${st.cost}"` : ''}${st.other ? ' data-block="1"' : ''}${off ? ' disabled' : ''}>
    <span class="dlg-opt__num" aria-hidden="true">${i + 1}</span>
    <span class="dlg-opt__main"><span class="dlg-opt__label">${esc(o.label)}</span>${cost || hint ? `<span class="dlg-opt__meta">${cost}${hint}</span>` : ''}${reason}</span>
    ${icon('quill-ink', 'dlg-opt__go')}
  </button>`;
}

/** Brings rendered option buttons in line with a fresher copy of the same event (another poll or tab). */
function syncOptions(opts, ev, cash) {
  for (const b of opts.querySelectorAll('.dlg-opt[data-opt]')) {
    const o = ev.options.find((x) => x.id === b.dataset.opt);
    if (!o) continue;
    const st = optionState(o, cash);
    if (st.other) b.setAttribute('data-block', '1');
    else b.removeAttribute('data-block');
    b.classList.toggle('is-short', st.cashShort);
    b.disabled = st.other || st.cashShort;
    const r = b.querySelector('[data-reason]');
    if (r) {
      r.hidden = !st.other;
      const t = r.querySelector('span');
      if (t && t.textContent !== st.reason) t.textContent = st.reason;
    }
  }
}

function effectChip(text) {
  const t = String(text);
  let tone = '';
  if (/^-\$|^Heat \+|^Jail|is gone|laid up|loyalty -|Respect -/.test(t)) tone = 'bad';
  else if (/^\+\$|^Heat -|^Respect \+|loyalty \+|payout|Promoted|racket open$/.test(t)) tone = 'good';
  return `<span class="${cls('fx', tone && `fx--${tone}`)}">${esc(t)}</span>`;
}

/** Places the panel away from a highlighted element and draws the spotlight around it. */
function spotlight(m, focus) {
  const spot = m.root.querySelector('.dlg__spot');
  const band = m.panel;
  m.root.classList.remove('has-spot');
  band.classList.remove('is-top');
  if (!focus) return;
  const targets = [...document.querySelectorAll(`[data-focus~="${focus}"]`)].filter((el) => el.getClientRects().length && el.offsetParent !== null);
  const el = targets[0];
  if (!el) return;
  el.scrollIntoView({ block: 'nearest' });
  const r = el.getBoundingClientRect();
  const pad = 6;
  Object.assign(spot.style, {
    left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px`
  });
  m.root.classList.add('has-spot');
  const bandH = band.getBoundingClientRect().height || 320;
  if (r.bottom + 12 > window.innerHeight - bandH) band.classList.add('is-top');
}

// ───────────────────────────── tutorial ─────────────────────────────
/**
 * Plays the consigliere's walkthrough. Resolves when finished or skipped (after POST /api/tutorial/done), or with
 * 'closed' if something else closes the panel (sign-out, lost session).
 */
export function playTutorial() {
  const steps = TUTORIAL.length ? TUTORIAL : [{ npc: 'consigliere', text: 'Welcome to Port Carmine.' }];
  const speaker = speakerFor({ npc: steps[0].npc || 'consigliere' });
  const m = openPanel({ speaker, label: 'Your consigliere', extra: 'dlg--tutorial', focus: '[data-tut="next"]' });
  const textEl = m.panel.querySelector('[data-dlg-text]');
  const opts = m.panel.querySelector('[data-dlg-options]');
  let i = 0;
  let tw = null;
  const onResize = () => { if (m.open) spotlight(m, steps[i]?.focus); };
  window.addEventListener('resize', onResize);
  return new Promise((resolve) => {
    m.closed.then((value) => {
      window.removeEventListener('resize', onResize);
      resolve(value ?? 'closed');
    });
    // "Let's get to work" goes where the lesson said to start: the Street racket on Operations. Skip leaves the player
    // where they are.
    const finish = async (toWork = false) => {
      opts.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const data = await post('/tutorial/done', {});
        if (data.view) setView(data.view);
      } catch { /* the tutorial will simply play again next time */ }
      m.close('done');
      if (toWork && !location.hash.startsWith('#/ops/street')) location.hash = '#/ops/street';
    };
    const show = () => {
      const step = steps[i];
      const last = i === steps.length - 1;
      const dots = steps.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'past' : ''}"></i>`).join('');
      opts.innerHTML = `
        <div class="dlg__nav dlg__foot">
          <span class="dlg__dots" role="img" aria-label="Step ${i + 1} of ${steps.length}">${dots}</span>
          ${last ? '' : '<button class="btn btn--ghost btn--sm" type="button" data-tut="skip">Skip</button>'}
          <button class="btn btn--primary" type="button" data-tut="next">${last ? 'Let\'s get to work' : 'Continue'}</button>
        </div>`;
      tw = typewriter(textEl, step.text);
      spotlight(m, step.focus);
      m.panel.scrollTop = 0;
      focusIn(m, opts.querySelector('[data-tut="next"]'));
    };
    m.panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tut]');
      if (!b) {
        if (e.target.closest('.dlg__text, .dlg__portrait')) tw?.skip();
        return;
      }
      if (b.disabled) return;
      if (b.dataset.tut === 'skip') { finish(); return; }
      if (tw && !textEl.classList.contains('is-typed')) { tw.skip(); return; }
      i += 1;
      if (i >= steps.length) finish(true);
      else show();
    });
    show();
  });
}

// ───────────────────────────── events ─────────────────────────────
const sameEvent = (a, b) => !!a && !!b && a.id === b.id && a.text === b.text;

/**
 * Shows a pending dialogue event and lets the player choose. Resolves 'done' after the result is read, 'later'
 * when the player postpones it, 'gone' when the event was settled elsewhere (another tab), or 'closed' when
 * something else closed the panel (sign-out, lost session).
 */
export function playEvent(ev) {
  const speaker = speakerFor(ev);
  const m = openPanel({
    speaker,
    label: ev.title,
    extra: 'dlg--event',
    focus: '.dlg-opt:not([disabled]), [data-later]',
    header: `<span class="dlg__case">${icon('open-folder')}${esc(ev.title)}</span>`
  });
  const textEl = m.panel.querySelector('[data-dlg-text]');
  const opts = m.panel.querySelector('[data-dlg-options]');
  sfxEvent(ev);
  const tw = typewriter(textEl, ev.text);
  const cash0 = economyAt().cash;
  opts.innerHTML = `<div class="dlg__choices">${ev.options.map((o, i) => optionButton(o, i, cash0)).join('')}</div>
    <div class="dlg__foot"><button class="dlg__later" type="button" data-later>${icon('hourglass')}Deal with it later</button></div>`;
  opts.classList.add('is-waiting');
  tw.done.then(() => opts.classList.remove('is-waiting'));
  // Focus the first choice that can be taken (or "later" when none can) without scrolling the text away.
  focusIn(m, opts.querySelector('.dlg-opt:not([disabled])') || opts.querySelector('[data-later]'));
  m.panel.scrollTop = 0;

  let phase = 'choose'; // choose → sending → result
  let latest = ev;
  const onKey = (e) => {
    if (!m.open || phase !== 'choose' || e.altKey || e.ctrlKey || e.metaKey) return;
    const n = Number(e.key);
    if (n >= 1 && n <= ev.options.length) {
      const b = opts.querySelectorAll('.dlg-opt')[n - 1];
      if (b && !b.disabled) b.click();
    }
  };
  document.addEventListener('keydown', onKey);
  // Keep the choices honest while the panel is open: money changes, another tab may answer the event.
  const unsub = subscribe((view) => {
    if (!m.open || phase !== 'choose') return;
    const cur = view?.event;
    if (!sameEvent(cur, ev)) { m.close('gone'); return; }
    latest = cur;
    syncOptions(opts, cur, economyAt().cash);
  });

  let unlocked = null; // a choice that opened a racket (Roxie's word: result.unlock 'vice') gets a toast on the way out
  return new Promise((resolve) => {
    m.closed.then((value) => {
      document.removeEventListener('keydown', onKey);
      unsub();
      if (unlocked === 'vice') toast('The Nightlife racket is open. Pell Avenue says your name now.', 'success', { ic: 'high-heel', ms: 5200 });
      resolve(value ?? 'closed');
    });
    m.panel.addEventListener('click', async (e) => {
      if (e.target.closest('.dlg__text, .dlg__portrait')) { tw.skip(); return; }
      if (e.target.closest('[data-later]')) { if (phase === 'choose') m.close('later'); return; }
      if (e.target.closest('[data-continue]')) { m.close('done'); return; }
      const b = e.target.closest('[data-opt]');
      if (!b || b.disabled || phase !== 'choose') return;
      if (!textEl.classList.contains('is-typed')) tw.skip();
      phase = 'sending';
      opts.classList.add('is-choosing');
      b.classList.add('is-chosen');
      opts.querySelectorAll('.dlg-opt').forEach((x) => { x.disabled = true; x.setAttribute('data-block', '1'); });
      let data;
      try {
        data = await post('/events/choose', { optionId: b.dataset.opt });
      } catch (err) {
        if (!m.open) return;
        phase = 'choose';
        opts.classList.remove('is-choosing');
        b.classList.remove('is-chosen');
        syncOptions(opts, latest, economyAt().cash);
        // "Nothing needs your answer" and friends: the server moved on (another tab). Fetch the truth; the
        // subscription above closes the panel if the event is gone.
        refreshAfterError(err);
        return;
      }
      if (!m.open) return;
      phase = 'result';
      const res = data.result || { title: '', text: '', effects: [] };
      opts.classList.remove('is-choosing');
      const header = m.panel.querySelector('.dlg__header');
      if (header) header.innerHTML = `<span class="dlg__case dlg__case--result">${icon('wax-seal')}${esc(res.title || 'What happened')}</span>`;
      unlocked = res.unlock || null;
      // Roxie's word reads as a promotion: the outcome card's gold medal and the rank-up sound (sfx-rules effectsSound).
      const promo = res.unlock === 'vice'
        ? `<div class="rankup dlg__promo" hidden>${medal('high-heel', { size: 'lg', tone: 'gold' })}<div><span class="kicker">Promotion</span><b>The new name on Pell Avenue</b><span>Roxie gave you her word. The Nightlife racket is open.</span></div></div>`
        : '';
      opts.innerHTML = `
        <div class="dlg__chosen">${icon('quill-ink')}<span>${esc(b.querySelector('.dlg-opt__label')?.textContent || '')}</span></div>
        ${promo}
        <div class="dlg__fx" hidden>${(res.effects || []).map(effectChip).join('')}</div>
        <div class="dlg__nav dlg__foot"><button class="btn btn--primary" type="button" data-continue>Continue</button></div>`;
      m.panel.scrollTop = 0;
      // The chosen button is gone: park focus on the panel while the result types, then on Continue.
      m.panel.focus({ preventScroll: true });
      const t2 = typewriter(textEl, res.text || '…');
      t2.done.then(() => {
        const fx = opts.querySelector('.dlg__fx');
        if (fx && fx.children.length) { fx.hidden = false; fx.classList.add('is-in'); }
        const card = opts.querySelector('.dlg__promo');
        if (card) card.hidden = false;
        sfxEffects(res.effects);
        if (!opts.contains(document.activeElement)) focusIn(m, opts.querySelector('[data-continue]'));
      });
      m.panel.addEventListener('click', (ev2) => {
        if (ev2.target.closest('.dlg__text, .dlg__portrait')) t2.skip();
      });
      if (data.view) setView(data.view);
    });
  });
}
