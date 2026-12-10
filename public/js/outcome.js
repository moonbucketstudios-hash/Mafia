// Operation report: the outcome modal with a rubber-stamp landing (CLEAN JOB / SIDEWAYS / BUSTED / RAIDED).
import { OPS_BY_ID, CATEGORIES_BY_ID, bailCost } from '/shared/formulas.js';
import { formatMoney, formatDuration, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion, hashStr } from './util.js';
import { icon, medal, openModal } from './ui.js';
import { bloodSVG } from './blood.js';
import { store, serverNow, economyAt } from './store.js';
import { act } from './actions.js';
import { sfxOutcome } from './sfx.js';

const STAMP_ICON = { success: 'checked-shield', botched: 'broken-skull', busted: 'handcuffs', raid: 'siren' };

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
        <div class="${cls('stamp-wrap', bloody && 'stamp-wrap--blood')}" aria-hidden="true">
          <div class="${cls('stamp', `stamp--${type}`)}">${icon(STAMP_ICON[type] || 'wax-seal')}<span>${esc(o.title)}</span></div>
          ${bloody ? `<span class="blood">${bloodSVG(hashStr(String(o.runId || o.opId)))}</span>` : ''}
        </div>
        <p class="sr-only">${esc(o.title)}</p>
        ${o.line ? `<p class="outcome__line">${esc(o.line)}</p>` : ''}
        ${rows.length ? `<div class="outcome__stats">${rows.join('')}</div>` : ''}
        ${lists.join('')}
        ${rankUp}
        <footer class="outcome__actions">
          ${jailed ? `<button class="btn btn--ghost" type="button" data-outcome-bail${canBail ? '' : ' disabled'}>${icon('handcuffed')}Post bail ${esc(formatMoney(bail))}</button>` : ''}
          <button class="btn btn--primary" type="button" data-outcome-next>${last ? (bad ? 'Lick your wounds' : 'Back to work') : `Next report (${index + 2}/${total})`}</button>
        </footer>
      </article>`
  });
  sfxOutcome(o, { violent: !!op.violent });
  m.panel.querySelector('[data-outcome-next]').addEventListener('click', () => m.close());
  m.panel.querySelector('[data-outcome-bail]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    const ok = await act('/jail/bail', {}, { btn: b, success: 'Bail posted. Back on the street.', successIcon: 'padlock-open' });
    if (ok) b.remove();
  });
  const pay = m.panel.querySelector('[data-count]');
  if (pay) setTimeout(() => countUp(pay, Number(pay.dataset.count)), prefersReducedMotion() ? 0 : 380);
  if (!prefersReducedMotion()) setTimeout(() => m.panel.classList.add('is-thud'), 230);
  return m.closed;
}
