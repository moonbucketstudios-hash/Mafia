// Crew (#/crew, two tabs in the sub-page bar: Roster | Recruit). The Roster: big cards (portrait, role, status, skill /
// loyalty / XP bars, what they bring, wage) with Train / Bonus / Fire, the beds meter and the payday summary. Recruit
// (#/crew/recruit): calling around for new faces, the same as the phone's Recruits app (recruitsApp below) and drawn
// by the same renderer (recruitBody): candidate cards with a red Hire, the refresh timer, ask around, the beds, the
// roles that will not work for you yet. Before the burner the tab is the way to one: nobody hires a stranger they
// cannot call. A story member (Delia: ROLES[role].story) has her own card (no level, XP or Train; her own hours and
// her cut; Bonus is the main action; "Part ways" instead of Fire) and is never a recruit.
import { ROLES, ROLE_ORDER, HIRE_ROLES, GAME } from '/shared/data.js';
import {
  crewStatus, crewWage, hireCost, trainCost, bonusCost, xpForNext, crewDisplayName, rankTitle, crewPassive, theHideout,
  isStoryMember, bedsUsed, hasPhone
} from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, medal, portrait, bar, pageHead, empty, confirmDialog, toast } from '../ui.js';
import { serverNow, economyAt, store } from '../store.js';
import { act, registerActions } from '../actions.js';
import { statusChip, moodFor, nameHtml } from './common.js';
import { burnerBanner } from './ops.js';
import { phoneHost } from './phone-kit.js';

/** XP counts in the narrow meter column: digits up to 9,999, then 12.3K / 781M style (no "$"). */
const xpNum = (n) => (Math.abs(n) < 10_000 ? formatNumber(n) : formatMoney(n, { compactFrom: 10_000 }).replace('$', ''));

function meter(label, value, { tone = '', max = 100, text = '' } = {}) {
  const val = text || String(Math.round(value));
  return `<div class="meter"><span class="meter__label">${esc(label)}</span>${bar(value / max, { tone, label })}<b class="meter__val" title="${esc(val)}">${esc(val)}</b></div>`;
}

/** Beds: one pip per bed while that stays readable; bigger hideouts get a gauge (the numbers say the rest). */
export function bedsMeter(v, { link = true } = {}) {
  const h = v.derived.hideout;
  const beds = bedsUsed(v.state); // story members keep their own rooms
  const full = beds >= h.crewCap;
  const pips = h.crewCap <= 12
    ? `<span class="capacity__pips">${Array.from({ length: h.crewCap }, (_, i) => `<i class="${i < beds ? 'on' : ''}"></i>`).join('')}</span>`
    : `<span class="capacity__meter" aria-hidden="true"><i style="width:${Math.min(100, (beds / Math.max(1, h.crewCap)) * 100).toFixed(1)}%"></i></span>`;
  return `<div class="${cls('capacity', full && 'is-full')}" title="Crew capacity comes from your hideout">
    ${icon(h.icon)}<span><b>${beds}</b> / ${h.crewCap} beds</span>${pips}
    ${full && link ? '<a class="link" href="#/hideout/move">Upgrade hideout</a>' : ''}</div>`;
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
  const leave = story ? 'Part ways' : 'Fire';
  // A story member is not trained: the envelope is how you keep her, so Bonus is her red button.
  const bonus = `<button class="${cls('btn btn--sm', story ? 'btn--primary' : 'btn--ghost')}" type="button" data-act="bonus" data-id="${esc(m.id)}" data-cost="${bc}" ${m.loyalty >= 100 ? 'data-block="1" disabled' : ''} title="+${GAME.bonusLoyalty} loyalty">${icon('pay-money')}<span>Bonus</span><em>${esc(formatMoney(bc))}</em></button>`;
  return `<article class="${cls('member', `is-${st}`, story && 'member--story', m.loyalty < 30 && 'is-disloyal')}" data-key="mem-${esc(m.id)}">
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
    <footer class="${cls('member__actions', story && 'member__actions--story')}">
      ${story ? '' : `<button class="btn btn--ghost btn--sm" type="button" data-act="train" data-id="${esc(m.id)}" data-cost="${tc}" ${busy ? 'data-block="1" disabled' : ''} title="Train to level ${m.level + 1}">${icon('team-upgrade')}<span>Train</span><em>${esc(formatMoney(tc))}</em></button>`}
      ${bonus}
      <button class="btn btn--quiet btn--sm member__fire" type="button" data-act="fire" data-id="${esc(m.id)}" ${busy ? 'disabled' : ''} aria-label="${story ? 'Part ways with' : 'Fire'} ${esc(crewDisplayName(m))}" title="${story ? 'Part ways with' : 'Fire'} ${esc(crewDisplayName(m))}">${icon('exit-door')}<span class="member__fire-label">${leave}</span></button>
    </footer>
  </article>`;
}

/** A candidate (the Recruit tab, the phone's Recruits app): the roster's card, with the signing fee and a red Hire. */
export function candidateCard(c, v, full) {
  const r = ROLES[c.role];
  const price = hireCost(c, bedsUsed(v.state));
  const wage = crewWage({ ...c, wageMult: 1 });
  return `<article class="member member--cand" data-key="cand-${esc(c.id)}">
    <div class="member__face">${portrait({ seed: c.seed, gender: c.gender, role: c.role }, { size: 152, slot: 'cand', label: crewDisplayName(c) })}
      <span class="member__lv" title="Level">${c.level}</span></div>
    <div class="member__body">
      <span class="role-tag">${icon(r.icon)}${esc(r.name)}</span>
      <h3 class="member__name">${nameHtml(c)}</h3>
      <p class="member__desc">${esc(r.desc)}</p>
      <div class="member__meters">
        ${meter('Skill', c.skill, { tone: 'bone' })}
        ${meter('Loyalty', c.loyalty, { tone: c.loyalty < 55 ? 'crimson' : 'bone' })}
      </div>
      <div class="member__wage">${icon('expense')}<span>Wage</span><b>${esc(formatMoney(wage))}/h</b></div>
    </div>
    <footer class="member__actions member__actions--hire">
      <div class="price"><span>Signing fee</span><b data-cost="${price}">${esc(formatMoney(price))}</b></div>
      <button class="btn btn--primary" type="button" data-act="hire" data-id="${esc(c.id)}" ${full ? 'data-block="1" disabled title="No free beds"' : `data-cost="${price}"`} aria-label="Hire ${esc(crewDisplayName(c))} for ${esc(formatMoney(price))}">${icon('shaking-hands')}Hire</button>
    </footer>
  </article>`;
}

/**
 * Calling around, for both doors to it: the Crew page's Recruit tab (frame 'page') and the phone's Recruits app
 * (frame 'phone'). When new faces turn up, a round of drinks to ask around now, the beds (the page has them in its
 * head), a full hideout, the candidates as big cards with a red Hire, and the roles that will not work for you yet.
 * Same data, actions (hire, reroll) and live counters (data-cd, data-cost) in both.
 */
export function recruitBody(v, now, { frame = 'page' } = {}) {
  const s = v.state;
  const h = v.derived.hideout;
  const phone = frame === 'phone';
  const full = bedsUsed(s) >= h.crewCap;
  const rankIndex = v.derived.rank.index;
  const locked = HIRE_ROLES.filter((r) => ROLES[r].rank > rankIndex);
  const cost = v.derived.rerollCost;
  const timer = `<b data-cd="${s.recruits.refreshAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.recruits.refreshAt - now) / 1000)}</b>`;
  return `<section class="${cls('rcall', !phone && 'rcall--page')}" data-key="rcall">
      <div class="rcall__top">
        <span class="rcall__timer">${icon('hourglass')}<span>New faces in ${timer}</span></span>
        ${phone ? bedsMeter(v, { link: false }) : ''}
      </div>
      <button class="${cls('btn btn--ghost btn--sm', phone && 'btn--block')}" type="button" data-act="reroll" data-cost="${cost}">${icon('rolling-dices')}Ask around <em>${esc(formatMoney(cost))}</em></button>
    </section>
    ${full ? `<div class="banner banner--compact" data-key="r-full">${medal(h.icon, { size: 'md' })}<div><b>No more beds in ${esc(theHideout(h.name))}.</b><span>Your hideout sleeps ${h.crewCap}. Move somewhere bigger to hire more.</span></div><a class="btn btn--primary btn--sm" href="#/hideout/move">Upgrade</a></div>` : ''}
    ${s.recruits.list.length
      ? `<div class="${cls('members', phone && 'members--phone')}" data-key="r-cands">${s.recruits.list.map((c) => candidateCard(c, v, full)).join('')}</div>`
      : empty('two-shadows', 'Nobody is looking for work', 'Everyone worth hiring already signed. Ask around, or wait for new faces.')}
    ${locked.length ? `<div class="locked-roles" data-key="r-locked"><span class="kicker">${icon('padlock')}Not yet willing to work for you</span>
      <ul>${locked.map((r) => `<li data-key="lr-${r}">${medal(ROLES[r].icon, { size: 'sm', extra: 'medal--locked' })}<span><b>${esc(ROLES[r].name)}</b><em>${esc(rankTitle(ROLES[r].rank))}</em></span></li>`).join('')}</ul></div>` : ''}`;
}

/**
 * The Recruit tab before the burner: the way to one (the savings banner to Two-Tone's counter), and who is waiting
 * for your call once you have it. The phone itself shows the "No phone" screen instead (phone.js).
 */
function recruitGate(v) {
  const n = v.state.recruits.list.length;
  return `${burnerBanner({ text: 'Nobody hires a stranger they cannot call. With a burner, new faces are one call away.' })}
    <div class="recruit-gate" data-key="r-gate">${medal('two-shadows', { size: 'lg', extra: 'medal--locked' })}
      <div><b>${n ? `${n} ${n === 1 ? 'face' : 'faces'} looking for work` : 'Faces looking for work'}</b>
      <span>Lookouts, dealers, drivers: they ask around about you first, and they call back on a number. No number, no meeting.</span></div>
    </div>`;
}

function rosterBody(v, now) {
  const s = v.state;
  const sorted = s.crew.slice().sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || b.level - a.level);
  const count = (st) => s.crew.filter((m) => crewStatus(m, now) === st).length;
  if (!s.crew.length) {
    return hasPhone(s)
      ? empty('fedora-crew', 'No crew yet', 'Every boss needs people. A lookout keeps you out of jail; a dealer earns while you sleep. Call around and meet the candidates.',
        `<a class="btn btn--primary" href="#/crew/recruit">${icon('team-upgrade')}Meet the candidates</a>`)
      : empty('fedora-crew', 'No crew yet', 'Every boss needs people, and people need a number to call. Get a burner first.',
        `<a class="btn btn--ghost" href="#/phone">${icon('smartphone')}Two-Tone's counter</a>`);
  }
  return `<div class="crew-sum">
      <span>${icon('expense')}Payday <b>${esc(formatMoney(v.derived.mods.wagesPerHour))}</b>/h</span>
      <span>${icon('hand-ok')}<b>${s.crew.filter((m) => !isStoryMember(m) && crewStatus(m, now) === 'idle').length}</b> idle</span>
      <span>${icon('stopwatch')}<b>${count('busy')}</b> on jobs</span>
      <span>${icon('handcuffs')}<b>${count('jailed')}</b> jailed</span>
    </div>
    <div class="members">${sorted.map((m) => memberCard(m, v, now)).join('')}</div>`;
}

const tabOf = (params = []) => (params[0] === 'recruit' ? 'recruit' : 'roster');

export default {
  id: 'crew',
  title: 'Crew',
  titleFor: (params) => (tabOf(params) === 'recruit' ? 'Recruit' : 'Crew'),
  /** Roster and Recruit each start at the top. */
  resetScroll: (prev, next) => tabOf(prev) !== tabOf(next),
  render({ view: v, now, params }) {
    const recruit = tabOf(params) === 'recruit';
    const body = !recruit ? rosterBody(v, now) : hasPhone(v.state) ? recruitBody(v, now, { frame: 'page' }) : recruitGate(v);
    return `<div class="${cls('view view--crew', recruit && 'view--crew-recruit')}">
      ${recruit
        ? pageHead('Recruit', { kicker: 'Fresh faces looking for work', ic: 'team-upgrade', right: bedsMeter(v) })
        : pageHead('The Crew', { kicker: 'Loyalty is bought one envelope at a time', ic: 'fedora-crew', right: bedsMeter(v) })}
      ${body}
    </div>`;
  }
};

/** The phone's Recruits app: the same calling around as the Crew page's Recruit tab, sized for the handset. */
export const recruitsApp = {
  id: 'recruits',
  title: 'Recruits',
  render({ view: v, now }) {
    return `<div class="view view--recruits">
      ${recruitBody(v, now, { frame: 'phone' })}
      <p class="rcall__foot">${icon('fedora-crew')}Your people are on the <a class="link" href="#/crew">Crew</a> page.</p>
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
    const ok = await confirmDialog({
      ...(story
        ? {
          title: `End the arrangement with ${m.name}?`,
          text: `${first} pays her last cut and goes back to working for herself, without your name on her door. She will not come back, and the rest of the crew will remember it (−2 loyalty each).`,
          confirm: 'Part ways'
        }
        : {
          title: `Cut ${crewDisplayName(m)} loose?`,
          text: `You will not get the ${formatMoney(m.invested || 0)} you put into them back, and the rest of the crew will remember it (−2 loyalty each).`,
          confirm: 'Fire'
        }),
      danger: true,
      ic: 'exit-door',
      host: phoneHost(el)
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
