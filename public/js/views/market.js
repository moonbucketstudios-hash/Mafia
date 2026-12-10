// Black Market (a phone app): heat as one card (number, band, bar, lay low, grease the precinct), bail and equipment rows. The people on the
// payroll (payrollSection) live in the phone's Contacts app; the hideout upgrade lives on the Hideout screen.
import { GAME, UPGRADES, PAYROLL } from '/shared/data.js';
import { NPCS } from '/shared/content.js';
import { upgradeCost, rankTitle, bribeCost, bailCost, heatLevel } from '/shared/formulas.js';
import { formatMoney, formatPercent } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, npcPortrait, heatGauge, confirmDialog } from '../ui.js';
import { row, group, glyph, face, pill, notice, card, pips, phoneHost } from './phone-kit.js';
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

export default {
  id: 'market',
  title: 'Black Market',
  render({ view: v, now }) {
    const s = v.state;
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
    const cd = (t) => `<span data-cd="${t}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="0:00">${clock((t - now) / 1000)}</span>`;

    const jail = jailed ? notice({
      key: 'm-jail', ic: 'imprisoned', tone: 'bad', title: 'You are in jail',
      text: `County lock-up · ${esc(s.jail.reason || 'Booked')}. Released in <b data-cd="${s.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.jail.until - now) / 1000)}</b>. Bail gets cheaper the longer you sit.`,
      action: pill(`Post bail <em data-bail>${esc(formatMoney(bailCost(s.jail, now)))}</em>`, { act: 'bail-prompt', ic: 'padlock-open' })
    }) : '';

    // Heat: the number, its band, the bar, and the two ways down.
    const layLow = locked
      ? pill(`Promised · ${cd(s.layLowUntil)}`, { tone: 'ghost', ic: 'padlock', disabled: true, title: 'You promised to stay dark' })
      : low ? pill(`End early · ${cd(s.layLowUntil)}`, { act: 'laylow-off', tone: 'ghost', ic: 'stopwatch' })
      : pill('Lay low', { act: 'laylow-on', tone: 'ghost', ic: 'shadow-follower', disabled: heat < 1 });
    const grease = pill(heat < 5 ? 'Nobody is looking' : `Grease <em>${esc(formatMoney(bribe))}</em>`, { act: 'bribe', cost: bribe, block: heat < 5, ic: 'envelope', aria: heat < 5 ? 'Grease the precinct: nobody is looking' : `Grease the precinct for ${formatMoney(bribe)}` });
    const lowNote = locked
      ? `You promised to stay dark. Heat cools ${GAME.layLowDecayMult}× faster once every job is back in.`
      : low
        ? `Laying low: heat cools ${GAME.layLowDecayMult}× faster once every job is back in.${giveBack >= 1 ? ` Ending early puts back the ${giveBack} heat shed so far.` : ' Ending early gives back the extra heat.'}`
        : `Lay low: ${GAME.layLowMinutes} minutes off the street, heat cools ${GAME.layLowDecayMult}× faster, no new jobs. Grease the precinct: heat −${GAME.bribeHeatDrop} at once.`;
    const heatCard = card(`
      <div class="pheat__top">
        <span class="pheat__num"><b data-live="heat">${Math.round(heat)}</b><i>/100</i></span>
        <span class="pheat__band"><b data-heat-label>${esc(lvl.label)}</b><span>${esc(lvl.desc)}</span></span>
      </div>
      ${heatGauge(heat, { extra: 'heat--big' })}
      <div class="pheat__acts">${layLow}${grease}</div>
      <p class="pheat__note">${lowNote}</p>`, { key: 'm-heat', extra: 'pheat', label: 'Heat' });

    const gear = Object.entries(UPGRADES).map(([id, def]) => {
      const level = s.upgrades[id] || 0;
      const cost = upgradeCost(id, level);
      const isLocked = rankIndex < def.rank;
      const maxed = cost === null;
      const effect = maxed ? `Now: ${EFFECT_TEXT[id](level)}` : `${level ? 'Next' : 'Level 1'}: ${EFFECT_TEXT[id](level + 1)}`;
      let trail;
      if (isLocked) trail = `<span class="plock">${icon('padlock')}${esc(rankTitle(def.rank))}</span>`;
      else if (maxed) trail = `<span class="plock plock--done">${icon('checked-shield')}Maxed</span>`;
      else trail = pill(`Buy <em>${esc(formatMoney(cost))}</em>`, { act: 'gear', data: { id, level }, cost, aria: `Buy ${def.name} level ${level + 1} for ${formatMoney(cost)}` });
      return row({
        key: `gear-${id}`, dim: isLocked, extra: 'prow--gear',
        lead: glyph(def.icon, isLocked ? 'dim' : ''),
        title: `${esc(def.name)}${pips(level, def.max)}`,
        sub: esc(effect),
        trail
      });
    });

    return `<div class="view view--market view--phone" data-focus="market">
      ${jail}
      ${heatCard}
      ${group(gear, { head: 'Equipment', key: 'g-gear', foot: 'Five levels each. Bought once, works forever.' })}
    </div>`;
  }
};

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
  'laylow-on': (el) => act('/heat/laylow', { on: true }, { btn: el, success: `Lights off, phones off. ${GAME.layLowMinutes} minutes.`, successIcon: 'shadow-follower' }),
  bribe: (el) => act('/heat/bribe', {}, { btn: el, success: 'The right desk got the right newspaper. Heat drops.', successIcon: 'pay-money' })
});

