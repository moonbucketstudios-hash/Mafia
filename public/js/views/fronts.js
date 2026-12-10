// Fronts (a phone app): legitimate businesses that earn clean income and launder dirty cash. What they bring in, then
// owned rows (a red Upgrade pill), for sale (a red Buy pill) and the next few that will not deal with you yet.
import { FRONTS, FRONT_SCALING } from '/shared/data.js';
import { frontIncome, frontLaunder, frontUpgradeCost, rankTitle } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc } from '../util.js';
import { icon } from '../ui.js';
import { row, group, glyph, pill, notice, stats } from './phone-kit.js';
import { act, registerActions } from '../actions.js';

/** A front you own: what it earns and washes, and a red Upgrade pill with the renovation's price. */
function ownedRow(def, f) {
  const inc = frontIncome(def, f.level);
  const wash = frontLaunder(def, f.level);
  const next = frontUpgradeCost(def, f.level);
  return row({
    key: `front-${def.id}`, extra: 'prow--front',
    lead: glyph(def.icon, 'cash'),
    title: `${esc(def.name)} <span class="plevel">Lv ${f.level}</span>`,
    sub: `<b class="jpay">${esc(formatMoney(inc))}/h</b> clean · washes ${esc(formatMoney(wash))}/h`,
    sub2: `Next: ${esc(formatMoney(frontIncome(def, f.level + 1)))}/h · ${esc(formatMoney(frontLaunder(def, f.level + 1)))}/h washed`,
    trail: pill(`Upgrade <em>${esc(formatMoney(next))}</em>`, { act: 'front-upgrade', data: { id: def.id }, cost: next, aria: `Upgrade ${def.name} for ${formatMoney(next)}` })
  });
}

/** A front for sale (a red Buy pill) or one that will not deal with you yet (dimmed, the rank it opens at). */
function shopRow(def, rankIndex) {
  const locked = rankIndex < def.rank;
  return row({
    key: `front-${def.id}`, dim: locked, extra: 'prow--front',
    lead: glyph(def.icon, locked ? 'dim' : ''),
    title: esc(def.name),
    sub: `${esc(formatMoney(def.income))}/h clean · washes ${esc(formatMoney(def.launder))}/h${def.heatDecay ? ` · −${def.heatDecay} heat/min` : ''}`,
    sub2: locked ? '' : esc(def.desc),
    trail: locked
      ? `<span class="plock">${icon('padlock')}${esc(rankTitle(def.rank))}</span>`
      : pill(`Buy <em>${esc(formatMoney(def.cost))}</em>`, { act: 'front-buy', data: { id: def.id }, cost: def.cost, aria: `Buy ${def.name} for ${formatMoney(def.cost)}` })
  });
}

export default {
  id: 'fronts',
  title: 'Fronts',
  render({ view: v }) {
    const s = v.state;
    const m = v.derived.mods;
    const rankIndex = v.derived.rank.index;
    const owned = FRONTS.filter((d) => s.fronts[d.id]?.level > 0);
    const forSale = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank <= rankIndex);
    const locked = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank > rankIndex).slice(0, 3);
    const hiddenLocked = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank > rankIndex).length - locked.length;
    // Only nag about dirty money once something can wash it: with no front owned the alarm would read "2767+ hours".
    const stashHeavy = owned.length > 0 && s.stash > m.launderPerHour * 2 && s.stash > 2000;
    const firstFrontRank = owned.length || forSale.length ? -1 : Math.min(...FRONTS.map((d) => d.rank));
    const growth = Math.round((FRONT_SCALING.incomeGrowth - 1) * 100);
    return `<div class="view view--fronts view--phone" data-focus="fronts">
      ${stats([
        { value: `${esc(formatMoney(m.cleanPerHour))}<i>/h</i>`, label: 'Clean income', tone: m.cleanPerHour >= 0.5 ? 'cash' : '' },
        { value: `${esc(formatMoney(m.launderPerHour))}<i>/h</i>`, label: 'Laundering', tone: m.launderPerHour >= 0.5 ? 'cash' : '' },
        { value: String(owned.length), label: owned.length === 1 ? 'Front' : 'Fronts' }
      ], { key: 'fr-stats' })}
      <p class="pcaption">Fronts earn clean money and wash your stash every hour. The police cannot seize what is already clean.</p>
      ${stashHeavy ? notice({ key: 'fr-heavy', ic: 'washing-machine', title: 'Too much dirty money on hand.', text: `Your stash would take ${Math.max(1, Math.round(s.stash / Math.max(1, m.launderPerHour)))}+ hours to wash. More fronts, or a bookkeeper, would keep it safe.` }) : ''}
      ${firstFrontRank >= 0 ? notice({ key: 'fr-none', ic: 'padlock', title: 'No front will take your money yet.', text: `Every dollar you hold stays dirty for now. Fronts open up at ${esc(rankTitle(firstFrontRank))}.`, action: pill('Earn respect', { href: '#/street', tone: 'ghost' }) }) : ''}
      ${group(owned.map((d) => ownedRow(d, s.fronts[d.id])), { head: 'Your businesses', key: 'g-owned', right: `<span class="pslots">${owned.length} open</span>` })}
      ${group([...forSale.map((d) => shopRow(d, rankIndex)), ...locked.map((d) => shopRow(d, rankIndex))], {
        head: owned.length ? 'On the market' : forSale.length ? 'Buy your first front' : 'Coming up', key: 'g-market',
        foot: [forSale.length ? `Level 1 on purchase, upgradable forever (+${growth}% per level).` : 'Nothing else for sale at your rank.',
          hiddenLocked > 0 ? `${hiddenLocked} bigger business${hiddenLocked > 1 ? 'es' : ''} will talk to you once you have climbed higher.` : ''].filter(Boolean).join(' ')
      })}
    </div>`;
  }
};

registerActions({
  'front-buy': (el) => {
    const def = FRONTS.find((f) => f.id === el.dataset.id);
    act('/fronts/buy', { frontId: el.dataset.id }, { btn: el, success: `The ${def?.name || 'business'} is yours. Clean books from today.`, successIcon: def?.icon });
  },
  'front-upgrade': (el) => {
    const def = FRONTS.find((f) => f.id === el.dataset.id);
    act('/fronts/upgrade', { frontId: el.dataset.id }, { btn: el, success: `The ${def?.name || 'business'} reopens bigger and busier.`, successIcon: 'crane' });
  }
});
