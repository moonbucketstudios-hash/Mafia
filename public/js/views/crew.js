// Crew (a phone app): roster cards (portrait, role, level, XP, skill, loyalty, wage, status) with Train / Bonus / Fire, and the
// Recruit tab (candidates, refresh timer, ask around, capacity, locked roles). A story member (Delia: ROLES[role].story)
// shows on the roster with her own card (no level, XP or Train; her cut instead of a wage) and never on the Recruit tab.
import { ROLES, ROLE_ORDER, HIRE_ROLES, GAME } from '/shared/data.js';
import {
  crewStatus, crewWage, hireCost, trainCost, bonusCost, xpForNext, crewDisplayName, rankTitle, crewPassive, theHideout,
  isStoryMember, bedsUsed
} from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, medal, portrait, bar, pageHead, empty, confirmDialog, toast } from '../ui.js';
import { serverNow, economyAt, store } from '../store.js';
import { act, registerActions } from '../actions.js';
import { statusChip, moodFor, nameHtml } from './common.js';

/** XP counts in the narrow meter column: digits up to 9,999, then 12.3K / 781M style (no "$"). */
const xpNum = (n) => (Math.abs(n) < 10_000 ? formatNumber(n) : formatMoney(n, { compactFrom: 10_000 }).replace('$', ''));

function effectLine(role) {
  const r = ROLES[role];
  return esc(r.desc);
}

function meter(label, value, { tone = '', max = 100, text = '' } = {}) {
  const val = text || String(Math.round(value));
  return `<div class="meter"><span class="meter__label">${esc(label)}</span>${bar(value / max, { tone, label })}<b class="meter__val" title="${esc(val)}">${esc(val)}</b></div>`;
}

function memberCard(m, v, now) {
  const r = ROLES[m.role];
  const st = crewStatus(m, now);
  const busy = st === 'busy';
  const tc = trainCost(m);
  const bc = bonusCost(m);
  const need = xpForNext(m.level);
  const loyTone = m.loyalty < 30 ? 'ember' : m.loyalty < 55 ? 'crimson' : 'bone';
  const p = crewPassive(m);
  const story = isStoryMember(m);
  const perks = [];
  if (p.dirty) perks.push(`${icon('money-stack')}${esc(formatMoney(p.dirty))}/h ${story ? 'from her book' : 'while idle'}`);
  if (p.launder) perks.push(`${icon('washing-machine')}Launders ${esc(formatMoney(p.launder))}/h`);
  if (p.heatDecay) perks.push(`${icon('thermometer-hot')}−${p.heatDecay.toFixed(2)} heat/min`);
  return `<article class="${cls('member', `is-${st}`, m.loyalty < 30 && 'is-disloyal')}" data-key="mem-${esc(m.id)}">
    <div class="member__face">${portrait(m, { size: 152, slot: 'roster', mood: moodFor(m, now), label: crewDisplayName(m) })}
      ${story ? '' : `<span class="member__lv" title="Level">${m.level}</span>`}</div>
    <div class="member__body">
      <span class="role-tag">${icon(r.icon)}${esc(r.name)}</span>
      <h3 class="member__name">${nameHtml(m)}</h3>
      ${statusChip(m, v, now)}
      <div class="member__meters">
        ${meter('Skill', m.skill, { tone: 'bone' })}
        ${meter('Loyalty', m.loyalty, { tone: loyTone })}
        ${story ? '' : meter('XP', Math.min(m.xp, need), { max: need, text: `${xpNum(Math.floor(m.xp))}/${xpNum(need)}`, tone: 'xp' })}
      </div>
      <p class="member__perk">${perks.length ? perks.join('<span class="dot">·</span>') : esc(r.desc)}</p>
      <div class="member__wage">${icon('expense')}<span>${story ? 'Her cut' : 'Wage'}</span><b>${esc(formatMoney(crewWage(m)))}/h</b></div>
    </div>
    <footer class="member__actions">
      ${story ? '' : `<button class="btn btn--ghost btn--sm" type="button" data-act="train" data-id="${esc(m.id)}" data-cost="${tc}" ${busy ? 'data-block="1" disabled' : ''} title="Train to level ${m.level + 1}">${icon('team-upgrade')}<span>Train</span><em>${esc(formatMoney(tc))}</em></button>`}
      <button class="btn btn--ghost btn--sm" type="button" data-act="bonus" data-id="${esc(m.id)}" data-cost="${bc}" ${m.loyalty >= 100 ? 'data-block="1" disabled' : ''} title="+${GAME.bonusLoyalty} loyalty">${icon('pay-money')}<span>Bonus</span><em>${esc(formatMoney(bc))}</em></button>
      <button class="btn btn--quiet btn--sm member__fire" type="button" data-act="fire" data-id="${esc(m.id)}" ${busy ? 'disabled' : ''} aria-label="${story ? 'Part ways with' : 'Fire'} ${esc(crewDisplayName(m))}" title="${story ? 'Part ways with' : 'Fire'} ${esc(crewDisplayName(m))}">${icon('exit-door')}<span class="member__fire-label">${story ? 'Part ways' : 'Fire'}</span></button>
    </footer>
  </article>`;
}

function candidateCard(c, v, now, full) {
  const r = ROLES[c.role];
  const price = hireCost(c, bedsUsed(v.state));
  const wage = crewWage({ ...c, wageMult: 1 });
  return `<article class="member member--cand" data-key="cand-${esc(c.id)}">
    <div class="member__face">${portrait({ seed: c.seed, gender: c.gender, role: c.role }, { size: 152, slot: 'cand', label: crewDisplayName(c) })}
      <span class="member__lv" title="Level">${c.level}</span></div>
    <div class="member__body">
      <span class="role-tag">${icon(r.icon)}${esc(r.name)}</span>
      <h3 class="member__name">${nameHtml(c)}</h3>
      <p class="member__desc">${effectLine(c.role)}</p>
      <div class="member__meters">
        ${meter('Skill', c.skill, { tone: 'bone' })}
        ${meter('Loyalty', c.loyalty, { tone: c.loyalty < 55 ? 'crimson' : 'bone' })}
      </div>
      <div class="member__wage">${icon('expense')}<span>Wage</span><b>${esc(formatMoney(wage))}/h</b></div>
    </div>
    <footer class="member__actions member__actions--hire">
      <div class="price"><span>Signing fee</span><b>${esc(formatMoney(price))}</b></div>
      <button class="btn btn--primary" type="button" data-act="hire" data-id="${esc(c.id)}" ${full ? 'data-block="1" disabled' : `data-cost="${price}"`}>${icon('shaking-hands')}Hire</button>
    </footer>
  </article>`;
}

export default {
  id: 'crew',
  title: 'Crew',
  render({ view: v, now, params = [], frame = '' }) {
    const tab = params[0] === 'recruit' ? 'recruit' : 'roster';
    const s = v.state;
    const h = v.derived.hideout;
    const beds = bedsUsed(s); // story members keep their own rooms
    const full = beds >= h.crewCap;
    const rankIndex = v.derived.rank.index;
    // One pip per bed while that stays readable; bigger hideouts get a gauge (the numbers say the rest).
    const capPips = h.crewCap <= 12
      ? `<span class="capacity__pips">${Array.from({ length: h.crewCap }, (_, i) => `<i class="${i < beds ? 'on' : ''}"></i>`).join('')}</span>`
      : `<span class="capacity__meter" aria-hidden="true"><i style="width:${Math.min(100, (beds / Math.max(1, h.crewCap)) * 100).toFixed(1)}%"></i></span>`;
    const tabs = `<nav class="tabs" aria-label="Crew" data-focus="crew">
      <a class="${cls('tabs__tab', tab === 'roster' && 'is-active')}" href="#/phone/crew"${tab === 'roster' ? ' aria-current="page"' : ''}>${icon('meeple-group')}Roster <span class="tabs__n">${s.crew.length}</span></a>
      <a class="${cls('tabs__tab', tab === 'recruit' && 'is-active')}" href="#/phone/crew/recruit"${tab === 'recruit' ? ' aria-current="page"' : ''}>${icon('team-upgrade')}Recruit <span class="tabs__n">${s.recruits.list.length}</span></a>
    </nav>`;
    const cap = `<div class="capacity" title="Crew capacity comes from your hideout">
      ${icon(h.icon)}<span><b>${beds}</b> / ${h.crewCap} beds</span>${capPips}
      ${full ? `<a class="link" href="#/hideout/move">Upgrade hideout</a>` : ''}</div>`;

    let body;
    if (tab === 'roster') {
      const sorted = s.crew.slice().sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || b.level - a.level);
      const wages = v.derived.mods.wagesPerHour;
      body = s.crew.length
        ? `<div class="crew-sum">
            <span>${icon('expense')}Payday <b>${esc(formatMoney(wages))}</b>/h</span>
            <span>${icon('hand-ok')}<b>${s.crew.filter((m) => !isStoryMember(m) && crewStatus(m, now) === 'idle').length}</b> idle</span>
            <span>${icon('stopwatch')}<b>${s.crew.filter((m) => crewStatus(m, now) === 'busy').length}</b> on jobs</span>
            <span>${icon('handcuffs')}<b>${s.crew.filter((m) => crewStatus(m, now) === 'jailed').length}</b> jailed</span>
          </div>
          <div class="members">${sorted.map((m) => memberCard(m, v, now)).join('')}</div>`
        : empty('meeple-group', 'No crew yet', 'Every boss needs people. A lookout keeps you out of jail; a dealer earns while you sleep.', '<a class="btn btn--primary" href="#/phone/crew/recruit">Meet the candidates</a>');
    } else {
      const locked = HIRE_ROLES.filter((r) => ROLES[r].rank > rankIndex);
      const cost = v.derived.rerollCost;
      body = `
        <div class="recruit-bar">
          <div class="recruit-bar__timer">${icon('hourglass')}<span>New faces in <b data-cd="${s.recruits.refreshAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.recruits.refreshAt - now) / 1000)}</b></span></div>
          <button class="btn btn--ghost btn--sm" type="button" data-act="reroll" data-cost="${cost}">${icon('rolling-dices')}Ask around <em>${esc(formatMoney(cost))}</em></button>
        </div>
        ${full ? `<div class="banner">${medal(h.icon, { size: 'md' })}<div><b>No more beds in ${esc(theHideout(h.name))}.</b><span>Your hideout sleeps ${h.crewCap}. Move somewhere bigger to hire more.</span></div><a class="btn btn--primary btn--sm" href="#/hideout/move">Upgrade</a></div>` : ''}
        ${s.recruits.list.length
          ? `<div class="members">${s.recruits.list.map((c) => candidateCard(c, v, now, full)).join('')}</div>`
          : empty('two-shadows', 'Nobody is looking for work', 'Everyone worth hiring already signed. Ask around, or wait for new faces.')}
        ${locked.length ? `<div class="locked-roles"><span class="kicker">${icon('padlock')}Not yet willing to work for you</span>
          <ul>${locked.map((r) => `<li>${medal(ROLES[r].icon, { size: 'sm', extra: 'medal--locked' })}<span><b>${esc(ROLES[r].name)}</b><em>${esc(rankTitle(ROLES[r].rank))}</em></span></li>`).join('')}</ul></div>` : ''}`;
    }
    return `<div class="view view--crew">
      ${pageHead(tab === 'roster' ? 'The Crew' : 'Recruit', {
        kicker: tab === 'roster' ? 'Loyalty is bought one envelope at a time' : 'Fresh faces looking for work',
        ic: tab === 'roster' ? 'meeple-group' : 'team-upgrade',
        right: cap,
        bare: frame === 'phone'
      })}
      ${tabs}
      ${body}
    </div>`;
  }
};

function member(id) {
  return store.view?.state.crew.find((m) => m.id === id);
}

registerActions({
  train: async (el) => {
    const m = member(el.dataset.id);
    if (!m) return;
    const res = await act('/crew/train', { crewId: m.id }, { btn: el });
    if (res?.result?.member) {
      toast(`${crewDisplayName(res.result.member)} is level ${res.result.member.level} now.`, 'success', { ic: 'star-medal' });
    }
  },
  bonus: (el) => {
    const m = member(el.dataset.id);
    if (!m) return;
    act('/crew/bonus', { crewId: m.id }, { btn: el, success: `${m.nick || m.name.split(' ')[0]} appreciates the envelope.`, successIcon: 'pay-money' });
  },
  fire: async (el) => {
    const m = member(el.dataset.id);
    if (!m) return;
    const story = isStoryMember(m);
    const first = m.name.split(' ')[0];
    const ok = await confirmDialog(story
      ? {
        title: `End the arrangement with ${m.name}?`,
        text: `${first} pays her last cut and goes back to working for herself, without your name on her door. She will not come back, and the rest of the crew will remember it (−2 loyalty each).`,
        confirm: 'Part ways',
        danger: true,
        ic: 'exit-door'
      }
      : {
        title: `Cut ${crewDisplayName(m)} loose?`,
        text: `You will not get the ${formatMoney(m.invested || 0)} you put into them back, and the rest of the crew will remember it (−2 loyalty each).`,
        confirm: 'Fire',
        danger: true,
        ic: 'exit-door'
      });
    if (ok) act('/crew/fire', { crewId: m.id }, { success: story ? `${first} works for herself again.` : `${m.name} is out.`, successKind: 'info', successIcon: 'exit-door' });
  },
  hire: async (el) => {
    const c = store.view?.state.recruits.list.find((x) => x.id === el.dataset.id);
    if (!c) return;
    const price = hireCost(c, bedsUsed(store.view.state));
    if (price > economyAt(serverNow()).cash) return;
    act('/crew/hire', { candidateId: c.id }, { btn: el, success: `${crewDisplayName(c)} is on the crew.`, successIcon: ROLES[c.role].icon });
  },
  reroll: (el) => act('/crew/reroll', {}, { btn: el, success: 'You bought a round and asked around.', successIcon: 'rolling-dices' })
});
