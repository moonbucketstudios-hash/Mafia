// Black Market: heat tools (lay low, grease the precinct), bail and equipment as cards with level pips. Two doors, one
// renderer (marketBody): the Business page (#/market) and the phone's Black Market app (#/phone/market, marketApp).
// Deals are made by phone: before the burner the Burner Phones card sells the phone itself and the rest waits for it
// (lay low and bail never do). The people on the payroll (payrollSection, phone rows) live in the phone's Contacts
// app; the hideout upgrade lives on the Hideout screen.
import { GAME, UPGRADES, PAYROLL } from '/shared/data.js';
import { NPCS } from '/shared/content.js';
import { upgradeCost, rankTitle, bribeCost, bailCost, heatLevel, hasPhone } from '/shared/formulas.js';
import { formatMoney, formatPercent } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, medal, npcPortrait, pageHead, sectionHead, heatGauge, confirmDialog } from '../ui.js';
import { row, group, face, pill, phoneHost } from './phone-kit.js';
import { burnerBanner } from './ops.js';
import { economyAt } from '../store.js';
import { act, registerActions } from '../actions.js';

const EFFECT_TEXT = {
  burners: (l) => `Patterns ${formatPercent(Math.min(1, 0.15 * l))} slower to notice`,
  scanner: (l) => `Bust risk −${Math.round(5 * l)}%`,
  fake_ids: (l) => `Jail time −${Math.round(10 * l)}%`,
  vault: (l) => `${Math.round(10 * l)}% of the stash protected from seizures`,
  armored: (l) => `Arrests −${Math.round(12 * l)}%, jobs −${Math.round(4 * l)}% faster`
};

function payrollEffects(def) {
  const e = def.effect;
  const out = [];
  if (e.risk) out.push(`Risk ${Math.round(e.risk * 100)}%`);
  if (e.heatDecay) out.push(`Heat −${e.heatDecay}/min`);
  if (e.seize) out.push(`Seizures ${Math.round(e.seize * 100)}%`);
  if (e.jail) out.push(`Jail ${Math.round(e.jail * 100)}%`);
  if (e.arrest) out.push(`Arrests ${Math.round(e.arrest * 100)}%`);
  return out.map((t) => esc(t)).join('<i class="dot">·</i>');
}

const burnerFirst = `<a class="btn btn--ghost btn--sm" href="#/phone">${icon('smartphone')}Burner first</a>`;

function pips(level, max) {
  return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</span>`;
}

/**
 * The Black Market, for both doors to it: the Business page (#/market, frame 'page') and the phone's Black Market app
 * (#/phone/market, frame 'phone'). Bail when jailed, the heat card (Lay low, Grease the precinct), the equipment cards
 * and the payroll card. Same rules, actions (bail-prompt, laylow-on/off, bribe, gear, phone-buy) and live counters
 * (data-live, data-cd, data-cost) in both; the phone sets the two heat tools side by side with shorter lines, and
 * folds the heat card to one row while there is nothing to cool.
 */
export function marketBody(v, now, { frame = 'page' } = {}) {
  const s = v.state;
  const inPhone = frame === 'phone';
  const phone = hasPhone(s);
  const rankIndex = v.derived.rank.index;
  const eco = economyAt(now);
  const jailed = s.jail && s.jail.until > now;
  const low = s.layLowUntil && s.layLowUntil > now;
  const heat = eco.heat;
  const lvl = heatLevel(Math.round(heat)); // same rounding as the number shown (see live.js)
  const bribe = bribeCost(heat, rankIndex);
  // A lay-low promised in a dialogue cannot be ended early; ending a chosen one early gives back the heat it shed.
  const locked = low && s.layLowLockedUntil > now;
  const giveBack = Math.round(s.layLowBonus || 0);
  const mult = GAME.layLowDecayMult;
  const lowText = inPhone
    ? (locked ? 'You promised to stay dark.'
      : low ? `Heat cools ${mult}× faster.${giveBack >= 1 ? ` Ending early puts back ${giveBack} heat.` : ''}`
        : `${GAME.layLowMinutes} min off the street, no new jobs. Heat cools ${mult}× faster.`)
    : locked
      ? `You promised to stay dark. Heat cools ${mult}× faster once every job is back in.`
      : low
        ? `Heat cools ${mult}× faster once every job is back in.${giveBack >= 1 ? ` Ending early puts back the ${giveBack} heat shed so far.` : ' Ending early gives back the extra heat.'}`
        : `${GAME.layLowMinutes} minutes off the street. Heat cools ${mult}× faster once every job is back in; no new jobs meanwhile.`;
  const lowLeft = `<span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="0:00">${clock((s.layLowUntil - now) / 1000)}</span>`;
  const quiet = heat < 5;
  // In the phone, nothing to cool (and not laying low): the card folds to one row, so the gear and its red Buy
  // buttons are on the first screen instead of two greyed-out tools. Heat brings the big number and the tools back.
  const calm = inPhone && quiet && !low;

  const jail = jailed ? `
      <section class="panel jailcard" data-key="m-jail">
        ${medal('imprisoned', { size: inPhone ? 'lg' : 'xl', tone: 'ember' })}
        <div class="jailcard__body">
          <span class="kicker">County lock-up · ${esc(s.jail.reason || 'Booked')}</span>
          <h2>You are in jail</h2>
          <p>Released in <b data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.jail.until - now) / 1000)}</b>. Bail gets cheaper the longer you sit.</p>
        </div>
        <div class="jailcard__act"><div class="price"><span>Bail</span><b data-bail>${esc(formatMoney(bailCost(s.jail, now)))}</b></div>
          <button class="btn btn--primary btn--lg" type="button" data-act="bail-prompt">${icon('padlock-open')}Post bail</button></div>
      </section>` : '';

  const heatTools = calm ? `
      <section class="panel heatcard heatcard--phone heatcard--calm heatcard--${lvl.id}" data-key="m-heat">
        ${medal('flame', { size: 'sm' })}
        <div class="heatcalm__text"><h2>Heat <b data-live="heat">${Math.round(heat)}</b><em data-heat-label>${esc(lvl.label)}</em></h2><p>${esc(lvl.desc)}</p></div>
        <span class="heatcalm__chip">${icon('checked-shield')}All quiet</span>
      </section>` : `
      <section class="${cls('panel heatcard', inPhone && 'heatcard--phone', `heatcard--${lvl.id}`)}"${inPhone ? '' : ' data-focus="market"'} data-key="m-heat">
        ${sectionHead('Heat', { ic: 'flame', sub: esc(lvl.desc) })}
        <div class="heatcard__gauge"><b data-live="heat">${Math.round(heat)}</b><span>/ 100 · <em data-heat-label>${esc(lvl.label)}</em></span>${heatGauge(heat, { extra: 'heat--big' })}</div>
        <div class="heatcard__tools">
          <div class="${cls('tool tool--low', low && 'is-on')}" data-key="m-low">
            ${medal('shadow-follower', { size: 'md' })}
            <div class="tool__body"><b>Lay low</b><span>${lowText}</span></div>
            ${low && locked
              ? `<button class="btn btn--ghost" type="button" disabled title="You promised to stay dark">${icon('padlock')}${lowLeft} · Promised</button>`
              : low
              ? `<button class="btn btn--ghost" type="button" data-act="laylow-off">${icon('stopwatch')}${lowLeft} · End</button>`
              : `<button class="btn btn--ghost" type="button" data-act="laylow-on" ${heat < 1 ? 'disabled' : ''}>${icon('shadow-follower')}Lay low</button>`}
          </div>
          <div class="tool tool--grease" data-key="m-grease">
            ${medal('pay-money', { size: 'md' })}
            <div class="tool__body"><b>Grease the precinct</b><span>A folded newspaper on the right desk. Heat −${GAME.bribeHeatDrop} at once.</span></div>
            ${!phone ? burnerFirst : `<button class="btn btn--primary" type="button" data-act="bribe" ${quiet ? 'data-block="1" disabled' : ''} data-cost="${bribe}"${inPhone ? ` aria-label="${esc(quiet ? 'Grease the precinct: nobody is looking' : `Grease the precinct for ${formatMoney(bribe)}`)}"` : ''}>${icon('envelope')}<span>${quiet ? (inPhone ? 'All quiet' : 'Nobody is looking') : esc(formatMoney(bribe))}</span></button>`}
          </div>
        </div>
      </section>`;

  const equip = Object.entries(UPGRADES).map(([id, def]) => {
    const level = s.upgrades[id] || 0;
    const cost = upgradeCost(id, level);
    const locked = rankIndex < def.rank;
    const maxed = cost === null;
    // Before the burner the Burner Phones card sells the phone (the boot plays in the handset); the rest waits.
    const buy = !phone && id === 'burners'
      ? `<button class="btn btn--primary btn--sm" type="button" data-act="phone-buy" data-cost="${cost}">${icon('smartphone')}Buy a burner</button>`
      : !phone ? burnerFirst
      : `<button class="btn btn--primary btn--sm" type="button" data-act="gear" data-id="${id}" data-level="${level}" data-cost="${cost}" aria-label="${esc(`Buy ${def.name} level ${level + 1} for ${formatMoney(cost)}`)}">${icon('swap-bag')}Buy</button>`;
    return `<article class="${cls('gear', locked && 'is-locked', maxed && 'is-max', level > 0 && 'is-owned')}" data-key="gear-${id}">
        <div class="gear__head">${medal(def.icon, { size: 'lg', extra: locked ? 'medal--locked' : '' })}<div><h3>${esc(def.name)}</h3>${pips(level, def.max)}</div></div>
        <p class="gear__desc">${esc(def.desc)}</p>
        <p class="gear__fx">${level ? `<span class="now">Now: ${esc(EFFECT_TEXT[id](level))}</span>` : ''}${!maxed ? `<span class="next">${level ? 'Next' : 'Level 1'}: ${esc(EFFECT_TEXT[id](level + 1))}</span>` : ''}</p>
        <footer class="gear__foot">${locked
          ? `<div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(def.rank))}</b></span></div>`
          : maxed ? `<span class="maxed">${icon('checked-shield')}Fully kitted out</span>`
          : `<div class="price"><span>Level ${level + 1}</span><b data-cost="${cost}">${esc(formatMoney(cost))}</b></div>${buy}`}</footer>
      </article>`;
  }).join('');

  return `${jail}
      ${!phone && !inPhone ? burnerBanner({ text: 'The man behind the counter sells to numbers he knows. The burner is the first thing he sells you.' }) : ''}
      ${heatTools}
      <section class="market__gear" data-key="m-gear">${sectionHead('Equipment', { ic: 'gears', sub: 'Five levels each. Bought once, works forever.' })}<div class="gears">${equip}</div></section>
      ${phone ? payrollLink(v) : ''}`;
}

export default {
  id: 'market',
  title: 'Black Market',
  render({ view: v, now }) {
    return `<div class="view view--market">
      ${pageHead('Black Market', { kicker: 'Everything has a price', ic: 'swap-bag', sub: 'Better gear and a quiet word at the precinct. Money spent here keeps you out of the newspapers.' })}
      ${marketBody(v, now, { frame: 'page' })}
    </div>`;
  }
};

/** The phone's Black Market app (#/phone/market): the same counter as the Business page, sized for the handset. */
export const marketApp = {
  id: 'market',
  title: 'Black Market',
  render({ view: v, now }) {
    return `<div class="view view--market view--market-app">${marketBody(v, now, { frame: 'phone' })}</div>`;
  }
};

/** The payroll is kept in the burner's Contacts: a card here says who is paid and opens it. */
function payrollLink(v) {
  const s = v.state;
  const paid = Object.keys(PAYROLL).filter((id) => s.payroll[id]);
  const upkeep = paid.reduce((t, id) => t + PAYROLL[id].upkeep, 0);
  const faces = Object.entries(PAYROLL).slice(0, 4).map(([id, def]) => `<span class="${cls('paylink__face', s.payroll[id] && 'is-on')}">${npcPortrait(def.npc, { size: 44 })}</span>`).join('');
  return `<a class="panel paylink" href="#/phone/contacts" data-key="paylink">
    ${medal('police-badge', { size: 'md' })}
    <span class="paylink__body"><span class="kicker">The payroll</span>
      <b>${paid.length ? `${paid.length} on the payroll · ${esc(formatMoney(upkeep))}/h` : 'Nobody on the payroll yet'}</b>
      <span>A cop, a judge, a fixer: envelopes are handed out from your burner's Contacts.</span></span>
    <span class="paylink__faces" aria-hidden="true">${faces}</span>
    <span class="paylink__go">${icon('smartphone')}Contacts</span>
  </a>`;
}

/** The people on the payroll (the phone's Contacts app): an envelope up front, upkeep every hour. */
export function payrollSection(v) {
  const s = v.state;
  const rankIndex = v.derived.rank.index;
  const rows = Object.entries(PAYROLL).map(([id, def]) => {
    const on = !!s.payroll[id];
    const isLocked = rankIndex < def.rank;
    const npc = NPCS[def.npc];
    const name = npc?.name || def.name;
    let trail;
    if (isLocked) trail = `<span class="plock">${icon('padlock')}${esc(rankTitle(def.rank))}</span>`;
    else if (on) trail = pill('Drop', { act: 'payroll-drop', data: { id }, tone: 'quiet', aria: `Stop paying ${name}` });
    else trail = pill(`Pay off <em>${esc(formatMoney(def.upfront))}</em>`, { act: 'payroll-hire', data: { id }, cost: def.upfront, aria: `Pay off ${name}: ${formatMoney(def.upfront)}, then ${formatMoney(def.upkeep)} an hour` });
    return row({
      key: `pay-${id}`, dim: isLocked, extra: cls('prow--pay', on && 'is-on'),
      lead: face(npcPortrait(def.npc, { size: 76 })),
      title: `${esc(name)}${on ? ` <span class="jflag jflag--ok">${icon('wax-seal')}Paid</span>` : ''}`,
      sub: `${esc(def.name)} · ${on ? `${esc(formatMoney(def.upkeep))}/h upkeep` : `then ${esc(formatMoney(def.upkeep))}/h`}`,
      sub2: payrollEffects(def),
      trail
    });
  });
  return group(rows, { head: 'The payroll', key: 'g-payroll', foot: 'An envelope up front and a little every hour. Drop them any time; the first envelope is not refunded.' });
}

registerActions({
  gear: (el) => act('/upgrades/buy', { upgradeId: el.dataset.id, level: Number(el.dataset.level) }, { btn: el, success: `${UPGRADES[el.dataset.id]?.name || 'Equipment'} upgraded.`, successIcon: UPGRADES[el.dataset.id]?.icon }),
  'payroll-hire': (el) => act('/payroll/hire', { payrollId: el.dataset.id }, { btn: el, success: `The ${PAYROLL[el.dataset.id]?.name || 'contact'} is on your payroll.`, successIcon: 'envelope' }),
  'payroll-drop': async (el) => {
    const def = PAYROLL[el.dataset.id];
    const ok = await confirmDialog({ title: `Stop paying the ${def.name}?`, text: `The ${formatMoney(def.upfront)} you paid up front is gone for good. Hiring them back costs it again.`, confirm: 'Stop paying', danger: true, ic: 'exit-door', host: phoneHost(el) });
    if (ok) act('/payroll/drop', { payrollId: el.dataset.id }, { success: `The ${def.name} is off the payroll.`, successKind: 'info' });
  },
  'laylow-on': (el) => act('/heat/laylow', { on: true }, { btn: el, success: `Lights off, phones off. No new jobs for ${GAME.layLowMinutes} minutes.`, successIcon: 'shadow-follower' }),
  bribe: (el) => act('/heat/bribe', {}, { btn: el, success: 'The right desk got the right newspaper. Heat drops.', successIcon: 'pay-money' })
});

