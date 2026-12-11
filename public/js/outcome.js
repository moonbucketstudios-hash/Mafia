// Operation report: the outcome modal with a rubber-stamp landing (CLEAN JOB / SIDEWAYS / BUSTED / RAIDED). The stamp
// registry (STAMPS, stampOf) is shared with the play stage (play/stage.js), and the play kinds can add a row to the
// report or take the stamp's place (play/kinds/index.js outcomeExtra).
import { OPS_BY_ID, CATEGORIES_BY_ID, bailCost } from '/shared/formulas.js';
import { formatMoney, formatDuration, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion, hashStr } from './util.js';
import { icon, medal, openModal } from './ui.js';
import { bloodSVG } from './blood.js';
import { store, serverNow, economyAt } from './store.js';
import { act } from './actions.js';
import { sfxOutcome } from './sfx.js';
import { outcomeExtra, stamps as kindStamps } from './play/kinds/index.js';
import { fitReport } from './play/kinds/yard.js';

/**
 * The rubber stamps every page knows, by type: { icon, cls, label, sound }. The four operation results and the three
 * play grades every engine reports (PERFECT / GOOD / MISS: the stage's sound for each is `sound`). The play kinds add
 * their own (kinds/index.js stamps), which stampOf() looks up when a stamp is drawn.
 */
export const STAMPS = {
  success: { icon: 'checked-shield', cls: 'stamp--success' },
  botched: { icon: 'broken-skull', cls: 'stamp--botched' },
  busted: { icon: 'handcuffs', cls: 'stamp--busted' },
  raid: { icon: 'siren', cls: 'stamp--raid' },
  PERFECT: { icon: 'checked-shield', cls: 'stamp--perfect', label: 'Perfect', sound: 'cash' },
  GOOD: { icon: 'hand-ok', cls: 'stamp--good', label: 'Good', sound: 'coins' },
  MISS: { icon: 'broken-skull', cls: 'stamp--miss', label: 'Miss', sound: 'deny' },
  // The stage's word when a finish never came back: no grade, because the server never gave one.
  NOWORD: { icon: 'candlestick-phone', cls: 'stamp--noword', label: 'No word', sound: 'tap' }
};

/**
 * The stamp of `type`: a play kind's own first, then STAMPS; null when neither has it. The kinds' stamps are read here,
 * at draw time, and never while the modules load: a kind's file may import the stage, which imports this module, and
 * reading them at load time would find them not yet defined (an import cycle through kinds/index.js).
 */
export function stampOf(type) {
  if (Object.hasOwn(kindStamps, type)) return kindStamps[type];
  return Object.hasOwn(STAMPS, type) ? STAMPS[type] : null;
}

/** A rubber stamp of `type` reading `text` (the type's label when empty). */
export function stampHtml(type, text = '', { extra = '' } = {}) {
  const s = stampOf(type);
  return `<div class="${cls('stamp', s?.cls || `stamp--${type}`, extra)}">${icon(s?.icon || 'wax-seal')}<span>${esc(text || s?.label || type)}</span></div>`;
}

function countUp(el, to, ms = 700) {
  if (prefersReducedMotion() || !to) { el.textContent = formatMoney(to, { sign: to > 0 }); return; }
  const start = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - start) / ms);
    const e = 1 - (1 - p) ** 3;
    el.textContent = formatMoney(Math.round(to * e), { sign: true });
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Shows one outcome. Resolves when the player closes it.
 * @param {object} o outcome (docs/CONTRACT.md §4)
 * @param {{ index?: number, total?: number }} [pos]
 */
export function showOutcome(o, { index = 0, total = 1 } = {}) {
  const op = OPS_BY_ID[o.opId] || { name: 'The job', icon: 'briefcase', cat: 'street' };
  const cat = CATEGORIES_BY_ID[op.cat];
  const type = o.type || 'success';
  const bad = type === 'busted' || type === 'raid';
  // A clean violent job leaves blood on the paperwork (stylised spatter over the stamp's corner).
  const bloody = type === 'success' && !!op.violent;
  const rows = [];
  if (type === 'success' || type === 'botched') rows.push(`<div class="ostat ostat--pay"><span>Take</span><b data-count="${o.payout}">${esc(formatMoney(o.payout, { sign: true }))}</b></div>`);
  // A raid also freezes part of the clean money in your accounts (engine: GAME.raidCleanSeize); seized covers both.
  if (o.seized) rows.push(`<div class="ostat ostat--bad"><span>${type === 'raid' ? 'Seized &amp; frozen' : 'Seized'}</span><b>${esc(formatMoney(-o.seized))}</b></div>`);
  // A bust costs respect (negative), floored at the start of your current rank.
  if (o.respect) rows.push(`<div class="${cls('ostat', o.respect < 0 && 'ostat--bad')}"><span>Respect</span><b>${o.respect > 0 ? '+' : '−'}${esc(formatNumber(Math.abs(o.respect)))}</b></div>`);
  if (o.heatDelta) rows.push(`<div class="${cls('ostat', o.heatDelta > 0 && 'ostat--warn')}"><span>Heat</span><b>${o.heatDelta > 0 ? '+' : ''}${Math.round(o.heatDelta)}</b></div>`);
  if (o.jailSeconds) rows.push(`<div class="ostat ostat--bad"><span>Jail</span><b>${esc(formatDuration(o.jailSeconds))}</b></div>`);

  const lists = [];
  if (o.crewArrested?.length) {
    lists.push(`<div class="olist olist--bad">${icon('handcuffed')}<div><b>Picked up by the police</b><span>${o.crewArrested.map((c) => esc(c.name)).join(' · ')}</span></div></div>`);
  }
  if (o.crewLevelUps?.length) {
    lists.push(`<div class="olist">${icon('star-medal')}<div><b>Moving up</b><span>${o.crewLevelUps.map((c) => `${esc(c.name)} <em>Lv ${c.level}</em>`).join(' · ')}</span></div></div>`);
  }
  const rankUp = o.rankUp ? `<div class="rankup">${medal('laurel-crown', { size: 'lg', tone: 'gold' })}<div><span class="kicker">Promotion</span><b>${esc(o.rankUp.to.title)}</b><span>The street says your name a little quieter now.</span></div></div>` : '';

  // The play kinds' rows (the Squeeze) go before the buttons; one with replacesStamp (SIRENS) stands where the stamp was.
  const extras = outcomeExtra(o, store.view);
  const instead = extras.filter((x) => x.replacesStamp);
  const after = extras.filter((x) => !x.replacesStamp).map((x) => x.html).join('');
  const stamp = instead.length ? instead.map((x) => x.html).join('') : `<div class="${cls('stamp-wrap', bloody && 'stamp-wrap--blood')}" aria-hidden="true">
          ${stampHtml(type, o.title)}
          ${bloody ? `<span class="blood">${bloodSVG(hashStr(String(o.runId || o.opId)))}</span>` : ''}
        </div>
        <p class="sr-only">${esc(o.title)}</p>`;

  const jailed = store.view?.state.jail && store.view.state.jail.until > serverNow();
  const bail = jailed ? bailCost(store.view.state.jail, serverNow()) : 0;
  const canBail = jailed && bail <= economyAt().cash;
  const last = index >= total - 1;

  const m = openModal({
    kind: 'modal',
    label: `${o.title}: ${op.name}`,
    extra: cls('modal--outcome', `outcome--${type}`),
    dismissible: true,
    focus: '[data-outcome-next]',
    html: `
      <article class="outcome">
        <header class="outcome__head">
          ${medal(op.icon, { size: 'lg', tone: bad ? 'ember' : '' })}
          <div>
            <span class="kicker">Operation report${cat ? ` · ${esc(cat.name)}` : ''}${total > 1 ? ` · ${index + 1} of ${total}` : ''}</span>
            <h2>${esc(op.name)}</h2>
          </div>
        </header>
        ${stamp}
        ${o.line ? `<p class="outcome__line">${esc(o.line)}</p>` : ''}
        ${rows.length ? `<div class="outcome__stats">${rows.join('')}</div>` : ''}
        ${lists.join('')}
        ${rankUp}${after}
        <footer class="outcome__actions">
          ${jailed ? `<button class="btn btn--ghost" type="button" data-outcome-bail${canBail ? '' : ' disabled'}>${icon('handcuffed')}Post bail ${esc(formatMoney(bail))}</button>` : ''}
          <button class="btn btn--primary" type="button" data-outcome-next>${last ? (bad ? 'Lick your wounds' : 'Back to work') : `Next report (${index + 2}/${total})`}</button>
        </footer>
      </article>`
  });
  // A kind that stands in for the stamp (SIRENS) plays its own sound and has no thud.
  if (!instead.length) sfxOutcome(o, { violent: !!op.violent });
  m.panel.querySelector('[data-outcome-next]').addEventListener('click', () => m.close());
  m.panel.querySelector('[data-outcome-bail]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const ok = await act('/jail/bail', {}, { btn: b, success: 'Bail posted. Back on the street.', successIcon: 'padlock-open' });
    if (ok) b.remove();
  });
  const pay = m.panel.querySelector('[data-count]');
  if (pay) setTimeout(() => countUp(pay, Number(pay.dataset.count)), prefersReducedMotion() ? 0 : 380);
  if (!prefersReducedMotion() && !instead.length) setTimeout(() => m.panel.classList.add('is-thud'), 230);
  for (const x of extras) {
    try { x.wire?.(m.panel, m); } catch (e) { console.warn('[outcome] a play kind could not wire its row', e); }
  }
  keepInReach(m);
  return m.closed;
}

/**
 * A report taller than the screen (a squeeze row under a crew line, or any report on a 375x553 phone) scrolls, so Back
 * to work stays in reach: checked once every row is in, and again whenever the screen or a row changes size, until the
 * report closes. One that fits keeps the stamp spilling over its edges (fitReport).
 */
export function keepInReach(m) {
  let frame = 0;
  const fit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => fitReport(m.panel));
  };
  fitReport(m.panel);
  window.addEventListener('resize', fit);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
  ro?.observe(m.panel);
  const body = m.panel.querySelector('.outcome');
  if (body) ro?.observe(body);
  m.closed.then(() => {
    window.removeEventListener('resize', fit);
    ro?.disconnect();
    cancelAnimationFrame(frame);
  });
}
