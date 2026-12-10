// Fronts (#/fronts, Business): legitimate businesses that earn clean income and launder dirty cash. Owned, for sale
// and locked, as big cards with their income and laundering. Deals are made by phone: before the burner a front for
// sale shows the way to one instead of Buy.
import { FRONTS, FRONT_SCALING } from '/shared/data.js';
import { frontIncome, frontLaunder, frontUpgradeCost, rankTitle, hasPhone } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls } from '../util.js';
import { icon, medal, pageHead, sectionHead } from '../ui.js';
import { act, registerActions } from '../actions.js';
import { burnerBanner } from './ops.js';

function levelPips(level) {
  const n = Math.min(level, 10);
  const pips = Array.from({ length: n }, () => '<i></i>').join('');
  return `<span class="lvl" title="Level ${level}"><span class="lvl__pips">${pips}</span><b>Lv ${level}</b></span>`;
}

function ownedCard(def, f) {
  const inc = frontIncome(def, f.level);
  const wash = frontLaunder(def, f.level);
  const next = frontUpgradeCost(def, f.level);
  return `<article class="front is-owned" data-key="front-${def.id}">
    <div class="front__sign">${medal(def.icon, { size: 'xl' })}<span class="front__open">Open</span></div>
    <div class="front__body">
      <div class="front__title"><h3>${esc(def.name)}</h3>${levelPips(f.level)}</div>
      <p class="front__desc">${esc(def.desc)}</p>
      <dl class="front__nums">
        <div><dt>${icon('receive-money')}Clean income</dt><dd>${esc(formatMoney(inc))}<small>/h</small></dd></div>
        <div><dt>${icon('washing-machine')}Launders</dt><dd>${esc(formatMoney(wash))}<small>/h</small></dd></div>
      </dl>
      <p class="front__next">${icon('team-upgrade')}<span>Next level: <b>${esc(formatMoney(frontIncome(def, f.level + 1)))}</b>/h income, <b>${esc(formatMoney(frontLaunder(def, f.level + 1)))}</b>/h laundering</span></p>
    </div>
    <footer class="front__foot">
      <div class="price"><span>Renovate</span><b data-cost="${next}">${esc(formatMoney(next))}</b></div>
      <button class="btn btn--primary" type="button" data-act="front-upgrade" data-id="${def.id}" data-cost="${next}">${icon('crane')}Upgrade</button>
    </footer>
  </article>`;
}

function shopCard(def, rankIndex, phone) {
  const locked = rankIndex < def.rank;
  return `<article class="${cls('front', locked ? 'is-locked' : 'is-forsale')}" data-key="front-${def.id}">
    <div class="front__sign">${medal(def.icon, { size: 'xl', extra: locked ? 'medal--locked' : '' })}<span class="front__open">${locked ? 'Closed' : 'For sale'}</span></div>
    <div class="front__body">
      <div class="front__title"><h3>${esc(def.name)}</h3></div>
      <p class="front__desc">${esc(def.desc)}</p>
      <dl class="front__nums">
        <div><dt>${icon('receive-money')}Clean income</dt><dd>${esc(formatMoney(def.income))}<small>/h</small></dd></div>
        <div><dt>${icon('washing-machine')}Launders</dt><dd>${esc(formatMoney(def.launder))}<small>/h</small></dd></div>
      </dl>
      ${def.heatDecay ? `<p class="front__next">${icon('newspaper')}<span>Also cools your heat by ${def.heatDecay}/min</span></p>` : ''}
    </div>
    <footer class="front__foot">
      ${locked
        ? `<div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(def.rank))}</b></span></div>`
        : !phone ? `<div class="price"><span>Asking</span><b>${esc(formatMoney(def.cost))}</b></div>
           <a class="btn btn--ghost btn--sm" href="#/phone">${icon('smartphone')}Burner first</a>`
        : `<div class="price"><span>Asking</span><b data-cost="${def.cost}">${esc(formatMoney(def.cost))}</b></div>
           <button class="btn btn--primary" type="button" data-act="front-buy" data-id="${def.id}" data-cost="${def.cost}">${icon('shaking-hands')}Buy</button>`}
    </footer>
  </article>`;
}

export default {
  id: 'fronts',
  title: 'Fronts',
  render({ view: v }) {
    const s = v.state;
    const phone = hasPhone(s);
    const m = v.derived.mods;
    const rankIndex = v.derived.rank.index;
    const owned = FRONTS.filter((d) => s.fronts[d.id]?.level > 0);
    const forSale = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank <= rankIndex);
    const locked = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank > rankIndex).slice(0, 3);
    const hiddenLocked = FRONTS.filter((d) => !s.fronts[d.id]?.level && d.rank > rankIndex).length - locked.length;
    // Only nag about dirty money once something can wash it: with no front owned the alarm would read "2767+ hours".
    const stashHeavy = owned.length > 0 && s.stash > m.launderPerHour * 2 && s.stash > 2000;
    const firstFrontRank = owned.length || forSale.length ? -1 : Math.min(...FRONTS.map((d) => d.rank));
    return `<div class="view view--fronts">
      ${pageHead('Fronts', {
        kicker: 'Clean books, dirty back rooms',
        ic: 'shop',
        sub: 'Fronts earn clean money and wash your stash every hour. The police cannot seize what is already clean.',
        right: `<div class="wash" data-focus="fronts">
          <div>${icon('receive-money')}<span>Clean income</span><b>${esc(formatMoney(m.cleanPerHour))}<small>/h</small></b></div>
          <div>${icon('washing-machine')}<span>Laundering</span><b>${esc(formatMoney(m.launderPerHour))}<small>/h</small></b></div>
        </div>`
      })}
      ${!phone && forSale.length ? burnerBanner({ text: 'A seller wants a number to call back. Buy a burner, then buy a business.' }) : ''}
      ${stashHeavy ? `<div class="banner">${medal('washing-machine', { size: 'md' })}<div><b>Too much dirty money on hand.</b><span>Your stash would take ${Math.max(1, Math.round(s.stash / Math.max(1, m.launderPerHour)))}+ hours to wash. More fronts, or a bookkeeper, would keep it safe.</span></div></div>` : ''}
      ${firstFrontRank >= 0 ? `<div class="banner">${medal('padlock', { size: 'md' })}<div><b>No front will take your money yet.</b><span>Every dollar you hold stays dirty for now. Fronts open up at ${esc(rankTitle(firstFrontRank))}.</span></div><a class="btn btn--ghost btn--sm" href="#/ops">Earn respect</a></div>` : ''}
      ${owned.length ? `<section>${sectionHead('Your businesses', { ic: 'hanging-sign', sub: `${owned.length} open for business` })}<div class="fronts">${owned.map((d) => ownedCard(d, s.fronts[d.id])).join('')}</div></section>` : ''}
      <section>${sectionHead(owned.length ? 'On the market' : forSale.length ? 'Buy your first front' : 'Coming up', { ic: 'shop', sub: forSale.length ? `Level 1 on purchase, upgradable forever (+${Math.round((FRONT_SCALING.incomeGrowth - 1) * 100)}% per level).` : 'Nothing else for sale at your rank.' })}
        <div class="fronts">${forSale.map((d) => shopCard(d, rankIndex, phone)).join('')}${locked.map((d) => shopCard(d, rankIndex, phone)).join('')}</div>
        ${hiddenLocked > 0 ? `<p class="muted more-locked">${icon('padlock')}${hiddenLocked} bigger business${hiddenLocked > 1 ? 'es' : ''} will talk to you once you have climbed higher.</p>` : ''}
      </section>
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
