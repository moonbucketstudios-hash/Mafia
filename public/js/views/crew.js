// Crew (a phone app): the roster as rows (face, role, level, where they are, loyalty) that open a sheet with the meters and
// Train / Bonus / Fire, and the Recruit tab (candidates with a red Hire pill, the refresh timer, ask around, locked roles).
// A story member (Delia: ROLES[role].story) is on the roster with her own row and sheet (no level, XP or Train; her cut
// instead of a wage; "Part ways" instead of Fire) and never on the Recruit tab.
import { ROLES, ROLE_ORDER, HIRE_ROLES, GAME } from '/shared/data.js';
import {
  crewStatus, crewWage, hireCost, trainCost, bonusCost, xpForNext, crewDisplayName, rankTitle, crewPassive, theHideout,
  isStoryMember, bedsUsed
} from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock } from '../util.js';
import { icon, portrait, confirmDialog, toast } from '../ui.js';
import { serverNow, economyAt, store } from '../store.js';
import { act, registerActions } from '../actions.js';
import { moodFor, nameHtml } from './common.js';
import { row, group, glyph, face, pill, notice, segmented, minibar, stats, liveSheet, phoneHost } from './phone-kit.js';

/** XP counts in the narrow meter column: digits up to 9,999, then 12.3K / 781M style (no "$"). */
const xpNum = (n) => (Math.abs(n) < 10_000 ? formatNumber(n) : formatMoney(n, { compactFrom: 10_000 }).replace('$', ''));

function effectLine(role) {
  const r = ROLES[role];
  return esc(r.desc);
}

/** Where a member is right now, in a few words (a countdown where there is one). */
function statusText(m, v, now) {
  const st = crewStatus(m, now);
  const cd = (t, on = 'refresh') => `<span data-cd="${t}" data-cd-fmt="clock" data-cd-on="${on}" data-cd-done="…">${clock((t - now) / 1000)}</span>`;
  if (st === 'jailed') return `<span class="is-bad">Jailed</span> ${cd(m.jailUntil)}`;
  if (st === 'hurt') return `<span class="is-bad">Laid up</span> ${cd(m.hurtUntil)}`;
  if (st === 'busy') {
    const run = v.state.active.find((r) => r.runId === m.runId);
    return run && run.endsAt > now ? `On a job ${cd(run.endsAt, 'run')}` : 'Job done';
  }
  if (ROLES[m.role]?.onRetainer) return 'On retainer';
  // Story crew keep their own hours: never "Idle", never on a job.
  if (ROLES[m.role]?.story) return esc(ROLES[m.role].status || 'Her own hours');
  return 'Idle';
}

const loyaltyTone = (n) => (n < 30 ? 'ember' : n < 55 ? 'warn' : '');

/** A bar with its figure, for a sheet's meters. */
const meterRow = (key, ic, label, p, text, tone = '') => row({
  key, lead: glyph(ic, 'dim'), title: esc(label),
  value: `<span class="pmeter">${minibar(p, { tone, label })}<b>${esc(text)}</b></span>`
});

/** The roster's row: face, name, role · level · where they are, loyalty as a small bar. */
function memberRow(m, v, now) {
  const r = ROLES[m.role];
  return row({
    key: `mem-${m.id}`, act: 'crew-open', data: { id: m.id }, extra: cls('prow--person', crewStatus(m, now) !== 'idle' && 'is-away'),
    lead: face(portrait(m, { size: 76, slot: 'roster', mood: moodFor(m, now) })),
    title: nameHtml(m),
    sub: `${esc(r.name)}${isStoryMember(m) ? '' : ` · Lv ${m.level}`} · ${statusText(m, v, now)}`,
    value: `<span class="ploy" title="Loyalty ${Math.round(m.loyalty)}">${minibar(m.loyalty / 100, { tone: loyaltyTone(m.loyalty), label: 'Loyalty' })}</span>`
  });
}

/** A crew member's sheet: meters, what they bring, Train (red), Bonus, Fire (a story member: no XP or Train, Part ways). */
function memberSheet(id) {
  const v = store.view;
  const m = v?.state.crew.find((x) => x.id === id);
  if (!m) return null;
  const now = serverNow();
  const r = ROLES[m.role];
  const st = crewStatus(m, now);
  const busy = st === 'busy';
  const tc = trainCost(m);
  const bc = bonusCost(m);
  const need = xpForNext(m.level);
  const p = crewPassive(m);
  const story = isStoryMember(m);
  const perks = [];
  if (p.dirty) perks.push(row({ key: 'mp-dirty', lead: glyph('money-stack', 'cash'), title: `${esc(formatMoney(p.dirty))}/h ${story ? 'from her book' : 'while idle'}`, sub: 'Dirty money, straight into the stash' }));
  if (p.launder) perks.push(row({ key: 'mp-wash', lead: glyph('washing-machine', 'cash'), title: `Launders ${esc(formatMoney(p.launder))}/h`, sub: 'Through your fronts' }));
  if (p.heatDecay) perks.push(row({ key: 'mp-heat', lead: glyph('thermometer-hot'), title: `−${p.heatDecay.toFixed(2)} heat/min`, sub: 'Keeps the street cool' }));
  perks.push(row({ key: 'mp-wage', lead: glyph('expense'), title: story ? 'Her cut' : 'Wage', value: `${esc(formatMoney(crewWage(m)))}/h` }));
  const leave = story ? 'Part ways' : 'Fire';
  return `<header class="psheet__head">
      ${face(portrait(m, { size: 152, slot: 'sheet', mood: moodFor(m, now), label: crewDisplayName(m) }), 'pface--xl')}
      <h2 class="psheet__title">${nameHtml(m)}</h2>
      <p class="psheet__sub">${icon(r.icon)}${esc(r.name)}${story ? '' : ` · Level ${m.level}`}</p>
      <p class="psheet__status">${statusText(m, v, now)}</p>
    </header>
    ${group([
      meterRow('mm-skill', 'muscle-up', 'Skill', m.skill / 100, String(Math.round(m.skill))),
      meterRow('mm-loy', 'hand-ok', 'Loyalty', m.loyalty / 100, String(Math.round(m.loyalty)), loyaltyTone(m.loyalty)),
      story ? '' : meterRow('mm-xp', 'star-medal', 'Experience', Math.min(1, m.xp / need), `${xpNum(Math.floor(m.xp))}/${xpNum(need)}`)
    ], { key: 'm-meters' })}
    ${group(perks, { key: 'm-perks', foot: esc(r.desc) })}
    <div class="psheet__actions">
      ${story ? '' : pill(`Train <em>${esc(formatMoney(tc))}</em>`, { act: 'train', data: { id: m.id }, cost: tc, block: busy, ic: 'team-upgrade', title: busy ? 'Back from the job first' : `Train to level ${m.level + 1}`, extra: 'pbtn--lg' })}
      ${pill(`Bonus <em>${esc(formatMoney(bc))}</em>`, { act: 'bonus', data: { id: m.id }, cost: bc, block: m.loyalty >= 100, tone: story ? 'primary' : 'ghost', ic: 'pay-money', title: `+${GAME.bonusLoyalty} loyalty`, extra: 'pbtn--lg' })}
    </div>
    ${pill(leave, { act: 'fire', data: { id: m.id }, tone: 'danger', disabled: busy, aria: `${leave === 'Fire' ? 'Fire' : 'Part ways with'} ${crewDisplayName(m)}`, extra: 'pbtn--lg pbtn--block', ic: 'exit-door' })}`;
}

/** A candidate's row: face, name, role · level · wage, and a red Hire pill with the signing fee. */
function candidateRow(c, v, full) {
  const r = ROLES[c.role];
  const price = hireCost(c, bedsUsed(v.state));
  const wage = crewWage({ ...c, wageMult: 1 });
  return row({
    key: `cand-${c.id}`, act: 'cand-open', data: { id: c.id }, chev: false, extra: 'prow--person',
    lead: face(portrait({ seed: c.seed, gender: c.gender, role: c.role }, { size: 76, slot: 'cand' })),
    title: nameHtml(c),
    sub: `${esc(r.name)} · Lv ${c.level} · ${esc(formatMoney(wage))}/h`,
    trail: pill(`Hire <em>${esc(formatMoney(price))}</em>`, { act: 'hire', data: { id: c.id }, cost: price, block: full, aria: `Hire ${crewDisplayName(c)} for ${formatMoney(price)}`, title: full ? 'No free beds' : '' })
  });
}

/** A candidate's sheet: who they are, what they bring, Hire. */
function candidateSheet(id) {
  const v = store.view;
  const c = v?.state.recruits.list.find((x) => x.id === id);
  if (!c) return null;
  const r = ROLES[c.role];
  const full = bedsUsed(v.state) >= v.derived.hideout.crewCap;
  const price = hireCost(c, bedsUsed(v.state));
  const wage = crewWage({ ...c, wageMult: 1 });
  return `<header class="psheet__head">
      ${face(portrait({ seed: c.seed, gender: c.gender, role: c.role }, { size: 152, slot: 'cand-sheet', label: crewDisplayName(c) }), 'pface--xl')}
      <h2 class="psheet__title">${nameHtml(c)}</h2>
      <p class="psheet__sub">${icon(r.icon)}${esc(r.name)} · Level ${c.level}</p>
    </header>
    <p class="psheet__text">${effectLine(c.role)}</p>
    ${group([
      meterRow('cm-skill', 'muscle-up', 'Skill', c.skill / 100, String(Math.round(c.skill))),
      meterRow('cm-loy', 'hand-ok', 'Loyalty', c.loyalty / 100, String(Math.round(c.loyalty)), loyaltyTone(c.loyalty)),
      row({ key: 'cm-wage', lead: glyph('expense', 'dim'), title: 'Wage', value: `${esc(formatMoney(wage))}/h` })
    ], { key: 'c-meters' })}
    <div class="psheet__actions">${pill(`Hire <em>${esc(formatMoney(price))}</em>`, { act: 'hire', data: { id: c.id }, cost: price, block: full, ic: 'shaking-hands', extra: 'pbtn--lg pbtn--block' })}</div>
    ${full ? `<p class="psheet__note">${icon('padlock')}No free beds. A bigger hideout sleeps more.</p>` : ''}`;
}

export default {
  id: 'crew',
  title: 'Crew',
  render({ view: v, now, params = [] }) {
    const tab = params[0] === 'recruit' ? 'recruit' : 'roster';
    const s = v.state;
    const h = v.derived.hideout;
    const beds = bedsUsed(s); // story members keep their own rooms
    const full = beds >= h.crewCap;
    const rankIndex = v.derived.rank.index;
    const segs = segmented([
      { href: '#/phone/crew', key: 'seg-roster', label: `Roster <span class="seg__n">${s.crew.length}</span>`, active: tab === 'roster' },
      { href: '#/phone/crew/recruit', key: 'seg-recruit', label: `Recruit <span class="seg__n">${s.recruits.list.length}</span>`, active: tab === 'recruit' }
    ], { label: 'Crew', key: 'crew-seg', focus: 'crew' });
    const moreBeds = full ? `<a class="plink" href="#/hideout/move">${icon(h.icon)}Move somewhere bigger for more beds</a>` : '';

    let body;
    if (tab === 'roster') {
      const sorted = s.crew.slice().sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || b.level - a.level);
      const count = (st) => s.crew.filter((m) => crewStatus(m, now) === st).length;
      const away = s.crew.length - count('idle');
      const idle = s.crew.filter((m) => !isStoryMember(m) && crewStatus(m, now) === 'idle').length;
      body = s.crew.length
        ? `${stats([
            { value: `${beds}<i>/${h.crewCap}</i>`, label: 'Beds', tone: full ? 'full' : '' },
            { value: esc(formatMoney(v.derived.mods.wagesPerHour)), label: 'Payday /h' },
            { value: String(idle), label: 'Idle' },
            { value: String(away), label: count('jailed') ? `Away · ${count('jailed')} jailed` : 'Away' }
          ], { key: 'crew-stats' })}
          ${group(sorted.map((m) => memberRow(m, v, now)), { head: 'Your crew', key: 'g-roster', foot: moreBeds })}`
        : notice({ key: 'crew-none', ic: 'fedora-crew', title: 'No crew yet', text: 'Every boss needs people. A lookout keeps you out of jail; a dealer earns while you sleep.', action: pill('Meet the candidates', { href: '#/phone/crew/recruit' }) });
    } else {
      const locked = HIRE_ROLES.filter((r) => ROLES[r].rank > rankIndex);
      const cost = v.derived.rerollCost;
      const fresh = `New faces in <b data-cd="${s.recruits.refreshAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">${clock((s.recruits.refreshAt - now) / 1000)}</b>`;
      body = `
        ${full ? notice({ key: 'crew-full', ic: h.icon, title: `No more beds in ${esc(theHideout(h.name))}.`, text: `Your hideout sleeps ${h.crewCap}. Move somewhere bigger to hire more.`, action: pill('Find a bigger place', { href: '#/hideout/move', tone: 'ghost' }) }) : ''}
        ${s.recruits.list.length
          ? group(s.recruits.list.map((c) => candidateRow(c, v, full)), { head: 'Looking for work', right: `<span class="pslots">${fresh}</span>`, key: 'g-cands' })
          : notice({ key: 'cands-none', ic: 'two-shadows', title: 'Nobody is looking for work', text: `Everyone worth hiring already signed. Ask around, or wait: ${fresh}.` })}
        ${group(row({
          key: 'reroll', lead: glyph('rolling-dices'), title: 'Ask around', sub: 'A round of drinks brings new faces now',
          trail: pill(`<em>${esc(formatMoney(cost))}</em>`, { act: 'reroll', cost, tone: 'ghost', aria: `Ask around for ${formatMoney(cost)}` })
        }), { key: 'g-reroll' })}
        ${locked.length ? group(locked.map((r) => row({
          key: `lr-${r}`, dim: true, lead: glyph(ROLES[r].icon, 'dim'), title: esc(ROLES[r].name),
          trail: `<span class="plock">${icon('padlock')}${esc(rankTitle(ROLES[r].rank))}</span>`
        })), { head: 'Not yet willing to work for you', key: 'g-locked' }) : ''}`;
    }
    return `<div class="view view--crew view--phone">
      ${segs}
      ${body}
    </div>`;
  }
};

function member(id) {
  return store.view?.state.crew.find((m) => m.id === id);
}

registerActions({
  'crew-open': (el) => {
    const m = member(el.dataset.id);
    if (m) liveSheet({ from: el, label: crewDisplayName(m), extra: 'modal--person', draw: () => memberSheet(m.id) });
  },
  'cand-open': (el) => {
    const c = store.view?.state.recruits.list.find((x) => x.id === el.dataset.id);
    if (c) liveSheet({ from: el, label: crewDisplayName(c), extra: 'modal--person', draw: () => candidateSheet(c.id) });
  },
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
