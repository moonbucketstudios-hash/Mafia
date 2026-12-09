// Black Market: hideout upgrades, equipment, people on the payroll, heat tools (lay low, grease the precinct), bail.
import { GAME, UPGRADES, PAYROLL } from '/shared/data.js';
import { NPCS } from '/shared/content.js';
import { hideoutInfo, upgradeCost, rankTitle, bribeCost, bailCost, heatLevel } from '/shared/formulas.js';
import { formatMoney, formatPercent } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, medal, npcPortrait, pageHead, sectionHead, heatGauge, confirmDialog } from '../ui.js';
import { store, economyAt } from '../store.js';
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
  return out.map((t) => `<span class="fxs good">${esc(t)}</span>`).join('');
}

function pips(level, max) {
  return `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < level ? 'on' : ''}"></i>`).join('')}</span>`;
}

export default {
  id: 'market',
  title: 'Black Market',
  render({ view: v, now }) {
    const s = v.state;
    const rankIndex = v.derived.rank.index;
    const h = v.derived.hideout;
    const nx = hideoutInfo(h.level + 1);
    const eco = economyAt(now);
    const jailed = s.jail && s.jail.until > now;
    const low = s.layLowUntil && s.layLowUntil > now;
    const heat = eco.heat;
    const lvl = heatLevel(Math.round(heat)); // same rounding as the number shown (see live.js)
    const bribe = bribeCost(heat, rankIndex);
    // A lay-low promised in a dialogue cannot be ended early; ending a chosen one early gives back the heat it shed.
    const locked = low && s.layLowLockedUntil > now;
    const giveBack = Math.round(s.layLowBonus || 0);
    const lowText = locked
      ? `You promised to stay dark. Heat cools ${GAME.layLowDecayMult}× faster once every job is back in.`
      : low
        ? `Heat cools ${GAME.layLowDecayMult}× faster once every job is back in.${giveBack >= 1 ? ` Ending early puts back the ${giveBack} heat shed so far.` : ' Ending early gives back the extra heat.'}`
        : `${GAME.layLowMinutes} minutes off the street. Heat cools ${GAME.layLowDecayMult}× faster once every job is back in; no new jobs meanwhile.`;

    const jail = jailed ? `
      <section class="panel jailcard">
        ${medal('imprisoned', { size: 'xl', tone: 'ember' })}
        <div class="jailcard__body">
          <span class="kicker">County lock-up · ${esc(s.jail.reason || 'Booked')}</span>
          <h2>You are in jail</h2>
          <p>Released in <b data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.jail.until - now) / 1000)}</b>. Bail gets cheaper the longer you sit.</p>
        </div>
        <div class="jailcard__act"><div class="price"><span>Bail</span><b data-bail>${esc(formatMoney(bailCost(s.jail, now)))}</b></div>
          <button class="btn btn--primary btn--lg" type="button" data-act="bail-prompt">${icon('padlock-open')}Post bail</button></div>
      </section>` : '';

    const heatTools = `
      <section class="panel heatcard" data-focus="market">
        ${sectionHead('Heat', { ic: 'flame', sub: esc(lvl.desc) })}
        <div class="heatcard__gauge"><b data-live="heat">${Math.round(heat)}</b><span>/ 100 · <em data-heat-label>${esc(lvl.label)}</em></span>${heatGauge(heat, { extra: 'heat--big' })}</div>
        <div class="heatcard__tools">
          <div class="tool">
            ${medal('shadow-follower', { size: 'md' })}
            <div class="tool__body"><b>Lay low</b><span>${lowText}</span></div>
            ${low && locked
              ? `<button class="btn btn--ghost" type="button" disabled title="You promised to stay dark">${icon('padlock')}<span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="0:00">${clock((s.layLowUntil - now) / 1000)}</span> · Promised</button>`
              : low
              ? `<button class="btn btn--ghost" type="button" data-act="laylow-off">${icon('stopwatch')}<span data-cd="${s.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="0:00">${clock((s.layLowUntil - now) / 1000)}</span> · End</button>`
              : `<button class="btn btn--ghost" type="button" data-act="laylow-on" ${heat < 1 ? 'disabled' : ''}>${icon('shadow-follower')}Lay low</button>`}
          </div>
          <div class="tool">
            ${medal('pay-money', { size: 'md' })}
            <div class="tool__body"><b>Grease the precinct</b><span>A folded newspaper on the right desk. Heat −${GAME.bribeHeatDrop} at once.</span></div>
            <button class="btn btn--primary" type="button" data-act="bribe" ${heat < 5 ? 'data-block="1" disabled' : ''} data-cost="${bribe}">${icon('envelope')}<span>${heat < 5 ? 'Nobody is looking' : esc(formatMoney(bribe))}</span></button>
          </div>
        </div>
      </section>`;

    const hideout = `
      <section class="panel hideoutcard">
        <div class="hideoutcard__now">
          ${medal(h.icon, { size: 'xl' })}
          <div><span class="kicker">Your hideout · Level ${h.level}</span><h2>${esc(h.name)}</h2>
            <p class="hideoutcard__stats"><span>${icon('meeple-group')}<b>${h.crewCap}</b> crew</span><span>${icon('stopwatch')}<b>${h.opSlots}</b> job slot${h.opSlots > 1 ? 's' : ''}</span></p></div>
        </div>
        <div class="hideoutcard__arrow" aria-hidden="true">${icon('direction-signs')}</div>
        <div class="hideoutcard__next">
          ${medal(nx.icon, { size: 'lg', extra: 'medal--next' })}
          <div><span class="kicker">Move up · Level ${nx.level}</span><h3>${esc(nx.name)}</h3>
            <p class="hideoutcard__stats"><span>${icon('meeple-group')}<b>${nx.crewCap}</b> crew <em>+${nx.crewCap - h.crewCap}</em></span><span>${icon('stopwatch')}<b>${nx.opSlots}</b> slot${nx.opSlots > 1 ? 's' : ''}${nx.opSlots > h.opSlots ? ' <em>+1</em>' : ''}</span></p></div>
          <div class="hideoutcard__buy"><div class="price"><span>Move-in cost</span><b>${esc(formatMoney(h.nextCost))}</b></div>
            <button class="btn btn--primary" type="button" data-act="hideout-up" data-cost="${h.nextCost}">${icon('family-house')}Move in</button></div>
        </div>
      </section>`;

    const equip = Object.entries(UPGRADES).map(([id, def]) => {
      const level = s.upgrades[id] || 0;
      const cost = upgradeCost(id, level);
      const locked = rankIndex < def.rank;
      const maxed = cost === null;
      return `<article class="${cls('gear', locked && 'is-locked', maxed && 'is-max')}" data-key="gear-${id}">
        <div class="gear__head">${medal(def.icon, { size: 'lg', extra: locked ? 'medal--locked' : '' })}<div><h3>${esc(def.name)}</h3>${pips(level, def.max)}</div></div>
        <p class="gear__desc">${esc(def.desc)}</p>
        <p class="gear__fx">${level ? `<span class="now">Now: ${esc(EFFECT_TEXT[id](level))}</span>` : ''}${!maxed ? `<span class="next">${level ? 'Next' : 'Level 1'}: ${esc(EFFECT_TEXT[id](level + 1))}</span>` : ''}</p>
        <footer class="gear__foot">${locked
          ? `<div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(def.rank))}</b></span></div>`
          : maxed ? `<span class="maxed">${icon('checked-shield')}Fully kitted out</span>`
          : `<div class="price"><span>Level ${level + 1}</span><b>${esc(formatMoney(cost))}</b></div><button class="btn btn--primary btn--sm" type="button" data-act="gear" data-id="${id}" data-cost="${cost}">${icon('swap-bag')}Buy</button>`}</footer>
      </article>`;
    }).join('');

    const payroll = Object.entries(PAYROLL).map(([id, def]) => {
      const on = !!s.payroll[id];
      const locked = rankIndex < def.rank;
      const npc = NPCS[def.npc];
      return `<article class="${cls('pay', on && 'is-on', locked && 'is-locked')}" data-key="pay-${id}">
        <div class="pay__face">${npcPortrait(def.npc, { size: 96 })}${on ? `<span class="pay__seal">${icon('wax-seal')}</span>` : ''}</div>
        <div class="pay__body">
          <span class="kicker">${esc(def.name)}${on ? ' · <b>On the payroll</b>' : ''}</span>
          <h3>${esc(npc?.name || def.name)}</h3>
          <p class="pay__desc">${esc(def.desc)}</p>
          <p class="pay__fx">${payrollEffects(def)}</p>
        </div>
        <footer class="pay__foot">
          ${locked ? `<div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(def.rank))}</b></span></div>`
            : on ? `<div class="price"><span>Upkeep</span><b>${esc(formatMoney(def.upkeep))}/h</b></div><button class="btn btn--quiet btn--sm" type="button" data-act="payroll-drop" data-id="${id}">${icon('exit-door')}Drop</button>`
            : `<div class="price"><span>${esc(formatMoney(def.upkeep))}/h after</span><b>${esc(formatMoney(def.upfront))}</b></div><button class="btn btn--primary btn--sm" type="button" data-act="payroll-hire" data-id="${id}" data-cost="${def.upfront}">${icon('envelope')}Pay off</button>`}
        </footer>
      </article>`;
    }).join('');

    return `<div class="view view--market">
      ${pageHead('Black Market', { kicker: 'Everything has a price', ic: 'swap-bag', sub: 'A bigger hideout, better gear and friends in high places. Money spent here keeps you out of the newspapers.' })}
      ${jail}
      <div class="grid-2 grid-2--even">${heatTools}${hideout}</div>
      <section>${sectionHead('Equipment', { ic: 'gears', sub: 'Five levels each. Bought once, works forever.' })}<div class="gears">${equip}</div></section>
      <section>${sectionHead('The payroll', { ic: 'police-badge', sub: 'An envelope up front and a little every hour. Drop them any time; the first envelope is not refunded.' })}<div class="pays">${payroll}</div></section>
    </div>`;
  }
};

registerActions({
  'hideout-up': (el) => {
    const nx = hideoutInfo((store.view?.state.hideout || 1) + 1);
    act('/hideout/upgrade', {}, { btn: el, success: `You moved into the ${nx.name}.`, successIcon: nx.icon });
  },
  gear: (el) => act('/upgrades/buy', { upgradeId: el.dataset.id }, { btn: el, success: `${UPGRADES[el.dataset.id]?.name || 'Equipment'} upgraded.`, successIcon: UPGRADES[el.dataset.id]?.icon }),
  'payroll-hire': (el) => act('/payroll/hire', { payrollId: el.dataset.id }, { btn: el, success: `The ${PAYROLL[el.dataset.id]?.name || 'contact'} is on your payroll.`, successIcon: 'envelope' }),
  'payroll-drop': async (el) => {
    const def = PAYROLL[el.dataset.id];
    const ok = await confirmDialog({ title: `Stop paying the ${def.name}?`, text: `The ${formatMoney(def.upfront)} you paid up front is gone for good. Hiring them back costs it again.`, confirm: 'Stop paying', danger: true, ic: 'exit-door' });
    if (ok) act('/payroll/drop', { payrollId: el.dataset.id }, { success: `The ${def.name} is off the payroll.`, successKind: 'info' });
  },
  'laylow-on': (el) => act('/heat/laylow', { on: true }, { btn: el, success: `Lights off, phones off. ${GAME.layLowMinutes} minutes.`, successIcon: 'shadow-follower' }),
  bribe: (el) => act('/heat/bribe', {}, { btn: el, success: 'The right desk got the right newspaper. Heat drops.', successIcon: 'pay-money' })
});

