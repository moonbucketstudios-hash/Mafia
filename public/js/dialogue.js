// Cinematic dialogue panel: letterboxed band, large portrait, name plate, typewriter text (click to complete),
// stacked choices with cost / hint / requirement chips. Used for the first-login tutorial and dialogue events.
import { NPCS, TUTORIAL } from '/shared/content.js';
import { ROLES } from '/shared/data.js';
import { crewDisplayName } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls, prefersReducedMotion } from './util.js';
import { icon, npcPortrait, portrait, openModal } from './ui.js';
import { post } from './api.js';
import { setView } from './store.js';

// ───────────────────────────── typewriter ─────────────────────────────
/** Types `text` into `el`. Returns { skip(), done: Promise }. Honours prefers-reduced-motion. */
export function typewriter(el, text, { cps = 75 } = {}) {
  let finished = false;
  let resolve;
  const done = new Promise((r) => { resolve = r; });
  el.setAttribute('aria-label', text);
  const textNode = document.createElement('span');
  const caret = document.createElement('span');
  caret.className = 'tw-caret';
  caret.setAttribute('aria-hidden', 'true');
  el.replaceChildren(textNode, caret);
  const finish = () => {
    if (finished) return;
    finished = true;
    textNode.textContent = text;
    caret.remove();
    el.classList.add('is-typed');
    resolve();
  };
  if (prefersReducedMotion() || !text) { finish(); return { skip: finish, done }; }
  const start = performance.now();
  const step = (t) => {
    if (finished) return;
    const n = Math.min(text.length, Math.floor(((t - start) / 1000) * cps));
    textNode.textContent = text.slice(0, n);
    if (n >= text.length) finish();
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return { skip: finish, done };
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

function openPanel({ speaker, header = '', label, extra = '' }) {
  const m = openModal({
    kind: 'dialogue',
    dismissible: false,
    label,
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
  return m;
}

function optionButton(o, i) {
  const cost = o.cost ? `<span class="dlg-opt__cost">${icon('pay-money')}${esc(formatMoney(o.cost))}</span>` : '';
  const hint = o.hint ? `<span class="dlg-opt__hint">${esc(o.hint)}</span>` : '';
  const reason = o.disabled && o.reason ? `<span class="dlg-opt__reason">${icon('padlock')}${esc(o.reason)}</span>` : '';
  return `<button class="${cls('dlg-opt', o.disabled && 'is-disabled')}" type="button" data-opt="${esc(o.id)}"${o.disabled ? ' disabled' : ''}>
    <span class="dlg-opt__num" aria-hidden="true">${i + 1}</span>
    <span class="dlg-opt__main"><span class="dlg-opt__label">${esc(o.label)}</span>${cost || hint ? `<span class="dlg-opt__meta">${cost}${hint}</span>` : ''}${reason}</span>
    ${icon('quill-ink', 'dlg-opt__go')}
  </button>`;
}

function effectChip(text) {
  const t = String(text);
  let tone = '';
  if (/^-\$|^Heat \+|^Jail|is gone|laid up|loyalty -|Respect -/.test(t)) tone = 'bad';
  else if (/^\+\$|^Heat -|^Respect \+|loyalty \+|payout|Promoted/.test(t)) tone = 'good';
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
/** Plays the consigliere's walkthrough. Resolves when finished or skipped (after POST /api/tutorial/done). */
export function playTutorial() {
  const steps = TUTORIAL.length ? TUTORIAL : [{ npc: 'consigliere', text: 'Welcome to Port Carmine.' }];
  const speaker = speakerFor({ npc: steps[0].npc || 'consigliere' });
  const m = openPanel({ speaker, label: 'Your consigliere', extra: 'dlg--tutorial' });
  const textEl = m.panel.querySelector('[data-dlg-text]');
  const opts = m.panel.querySelector('[data-dlg-options]');
  let i = 0;
  let tw = null;
  return new Promise((resolve) => {
    const finish = async () => {
      opts.querySelectorAll('button').forEach((b) => { b.disabled = true; });
      try {
        const data = await post('/tutorial/done', {});
        if (data.view) setView(data.view);
      } catch { /* the tutorial will simply play again next time */ }
      m.close();
      resolve();
    };
    const show = () => {
      const step = steps[i];
      const last = i === steps.length - 1;
      const dots = steps.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'past' : ''}"></i>`).join('');
      opts.innerHTML = `
        <div class="dlg__nav">
          <span class="dlg__dots" aria-label="Step ${i + 1} of ${steps.length}">${dots}</span>
          ${last ? '' : '<button class="btn btn--ghost btn--sm" type="button" data-tut="skip">Skip</button>'}
          <button class="btn btn--primary" type="button" data-tut="next">${last ? 'Let\'s get to work' : 'Continue'}</button>
        </div>`;
      tw = typewriter(textEl, step.text);
      spotlight(m, step.focus);
      opts.querySelector('[data-tut="next"]').focus({ preventScroll: true });
    };
    m.panel.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tut]');
      if (!b) {
        if (e.target.closest('.dlg__text, .dlg__portrait')) tw?.skip();
        return;
      }
      if (b.dataset.tut === 'skip') return finish();
      if (tw && !textEl.classList.contains('is-typed')) { tw.skip(); return; }
      i += 1;
      if (i >= steps.length) finish();
      else show();
    });
    window.addEventListener('resize', () => { if (m.open) spotlight(m, steps[i]?.focus); });
    show();
  });
}

// ───────────────────────────── events ─────────────────────────────
/**
 * Shows a pending dialogue event and lets the player choose. Resolves 'done' after the result is read, or
 * 'later' when the player postpones it.
 */
export function playEvent(ev) {
  const speaker = speakerFor(ev);
  const m = openPanel({
    speaker,
    label: ev.title,
    extra: 'dlg--event',
    header: `<span class="dlg__case">${icon('open-folder')}${esc(ev.title)}</span>`
  });
  const textEl = m.panel.querySelector('[data-dlg-text]');
  const opts = m.panel.querySelector('[data-dlg-options]');
  const tw = typewriter(textEl, ev.text);
  opts.innerHTML = `<div class="dlg__choices">${ev.options.map(optionButton).join('')}</div>
    <button class="dlg__later" type="button" data-later>${icon('hourglass')}Deal with it later</button>`;
  opts.classList.add('is-waiting');
  tw.done.then(() => {
    opts.classList.remove('is-waiting');
    const first = opts.querySelector('.dlg-opt:not([disabled])');
    first?.focus({ preventScroll: true });
  });

  return new Promise((resolve) => {
    let choosing = false;
    const onKey = (e) => {
      if (!m.open || choosing) return;
      const n = Number(e.key);
      if (n >= 1 && n <= ev.options.length) {
        const b = opts.querySelectorAll('.dlg-opt')[n - 1];
        if (b && !b.disabled) b.click();
      }
    };
    document.addEventListener('keydown', onKey);
    const close = (val) => {
      document.removeEventListener('keydown', onKey);
      m.close();
      resolve(val);
    };
    m.panel.addEventListener('click', async (e) => {
      if (e.target.closest('.dlg__text, .dlg__portrait')) { tw.skip(); return; }
      if (e.target.closest('[data-later]')) { close('later'); return; }
      if (e.target.closest('[data-continue]')) { close('done'); return; }
      const b = e.target.closest('[data-opt]');
      if (!b || b.disabled || choosing) return;
      if (!textEl.classList.contains('is-typed')) tw.skip();
      choosing = true;
      opts.classList.add('is-choosing');
      b.classList.add('is-chosen');
      opts.querySelectorAll('.dlg-opt').forEach((x) => { x.disabled = true; });
      let data;
      try {
        data = await post('/events/choose', { optionId: b.dataset.opt });
      } catch {
        choosing = false;
        opts.classList.remove('is-choosing');
        b.classList.remove('is-chosen');
        opts.querySelectorAll('.dlg-opt').forEach((x) => {
          const o = ev.options.find((oo) => oo.id === x.dataset.opt);
          x.disabled = !!o?.disabled;
        });
        return;
      }
      const res = data.result || { title: '', text: '', effects: [] };
      opts.classList.remove('is-choosing');
      const header = m.panel.querySelector('.dlg__header');
      if (header) header.innerHTML = `<span class="dlg__case dlg__case--result">${icon('wax-seal')}${esc(res.title || 'What happened')}</span>`;
      opts.innerHTML = `
        <div class="dlg__chosen">${icon('quill-ink')}<span>${esc(b.querySelector('.dlg-opt__label')?.textContent || '')}</span></div>
        <div class="dlg__fx" hidden>${(res.effects || []).map(effectChip).join('')}</div>
        <div class="dlg__nav"><button class="btn btn--primary" type="button" data-continue>Continue</button></div>`;
      const t2 = typewriter(textEl, res.text || '…');
      t2.done.then(() => {
        const fx = opts.querySelector('.dlg__fx');
        if (fx && fx.children.length) { fx.hidden = false; fx.classList.add('is-in'); }
        opts.querySelector('[data-continue]')?.focus({ preventScroll: true });
      });
      m.panel.addEventListener('click', (ev2) => {
        if (ev2.target.closest('.dlg__text, .dlg__portrait')) t2.skip();
      });
      if (data.view) setView(data.view);
    });
  });
}

