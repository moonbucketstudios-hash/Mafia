// Operations, in two places: The Street (its own tab: the street racket, open from the first minute) and the phone's
// Jobs app (the other five rackets). Both share job cards with live risk, the crew assignment sheet with a live
// preview, running jobs with countdowns and collect / collect all (each collects only its own rackets).
import { GAME, OPS, ROLES, CATEGORIES } from '/shared/data.js';
import {
  OPS_BY_ID, CATEGORIES_BY_ID, opPreview, validateOp, opCrewSlots, crewStatus, crewQuality, crewPassive, rankTitle, heatRiskMult,
  hasPhone, STREET_CATS, JOB_CATS, phoneAppRank, upgradeCost, worksJobs
} from '/shared/formulas.js';
import { formatMoney, formatDuration, formatPercent } from '/shared/format.js';
import { esc, cls, clock, prefersReducedMotion } from '../util.js';
import { icon, medal, portrait, riskMeter, riskBand, pageHead, sectionHead, openModal, chip, toast } from '../ui.js';
import { store, serverNow, liveState, subscribe, economyAt } from '../store.js';
import { act, registerActions } from '../actions.js';
import { morph } from '../morph.js';
import { runRow, nameHtml } from './common.js';
import { row, group, glyph, pill, notice, segmented, phoneHost, sheet } from './phone-kit.js';

let lastCat = '';
const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** The racket a run belongs to (old runs of a job that no longer exists count as street work, as on the server). */
export const runCat = (r) => OPS_BY_ID[r.opId]?.cat || 'street';
export const isStreetRun = (r) => STREET_CATS.includes(runCat(r));
/** Where "find work" leads: the phone's Jobs app once it is open, the street before that. */
export const workRoute = (v) => (v && hasPhone(v.state) && v.derived.rank.index >= phoneAppRank('jobs') ? '#/phone/jobs' : '#/street');

// ───────────────────────────── crew suggestion ─────────────────────────────
// Lawyers on retainer and story crew (Delia works for herself) never go on jobs, so the planner never offers them.
const idleWorkers = (state, now) => state.crew.filter((m) => crewStatus(m, now) === 'idle' && worksJobs(m));

function score(state, op, ids, now) {
  const p = opPreview(state, op, ids, now);
  const avg = (p.payMin + p.payMax) / 2;
  const loss = (state.stash || 0) * p.seizeFrac * (1 - p.protect) + avg * 0.5;
  let idleLoss = 0;
  for (const id of ids) {
    const m = state.crew.find((c) => c.id === id);
    if (m) idleLoss += crewPassive(m).dirty * (p.time / 3600);
  }
  return (1 - p.risk) * (1 - p.botch * 0.6) * avg - p.risk * loss - idleLoss;
}

/** Best idle crew for a job: required roles first (best quality), then support that raises expected value. */
export function suggestCrew(state, op, now) {
  const idle = idleWorkers(state, now);
  const picked = [];
  for (const [role, n] of Object.entries(op.crew)) {
    const pool = idle.filter((m) => m.role === role && !picked.includes(m.id)).sort((a, b) => crewQuality(b) - crewQuality(a));
    picked.push(...pool.slice(0, n).map((m) => m.id));
  }
  const { max } = opCrewSlots(op);
  let base = score(state, op, picked, now);
  while (picked.length < max) {
    let best = null;
    let bestScore = base;
    for (const m of idle) {
      if (picked.includes(m.id)) continue;
      const sc = score(state, op, [...picked, m.id], now);
      if (sc > bestScore + Math.max(1, Math.abs(base) * 0.004)) { bestScore = sc; best = m.id; }
    }
    if (!best) break;
    picked.push(best);
    base = bestScore;
  }
  return picked;
}

/**
 * Why a job's required crew cannot go right now, or null. Hiring beats waiting: if any required role is short of
 * people altogether the answer is "hire"; otherwise it names what the people of that role are doing.
 */
export function crewShortfall(op, state, now) {
  const entries = Object.entries(op.crew || {});
  for (const [role, n] of entries) {
    const owned = state.crew.filter((m) => m.role === role).length;
    if (owned < n) return { role, need: n, owned, kind: 'hire', more: n - owned };
  }
  for (const [role, n] of entries) {
    const mine = state.crew.filter((m) => m.role === role);
    const idle = mine.filter((m) => crewStatus(m, now) === 'idle').length;
    if (idle >= n) continue;
    const count = (st) => mine.filter((m) => crewStatus(m, now) === st).length;
    const kind = count('busy') ? 'busy' : count('jailed') ? 'jailed' : 'hurt';
    return { role, need: n, owned: mine.length, idle, kind };
  }
  return null;
}

const SHORT_LABEL = {
  busy: { ic: 'stopwatch', pill: 'Busy', text: (name) => `${name} on a job` },
  jailed: { ic: 'handcuffs', pill: 'In jail', text: (name) => `${name} in jail` },
  hurt: { ic: 'bandage-roll', pill: 'Laid up', text: (name) => `${name} laid up` }
};

function shortfallAction(sf, phone) {
  const name = ROLES[sf.role]?.name || 'crew';
  if (sf.kind === 'hire') {
    const label = sf.owned ? `Hire ${sf.more} more ${name}` : `Hire ${sf.need > 1 ? `${sf.need}× ` : ''}${name}`;
    const why = sf.owned ? `Needs ${sf.need} ${name}; you have ${sf.owned}.` : '';
    // Recruits are found by phone: before the burner the button says so.
    if (!phone) return `<a class="btn btn--ghost btn--block" href="#/phone">${icon('smartphone')}Get a burner to recruit</a><p class="job__why">${esc(`Needs ${sf.need > 1 ? `${sf.need} ` : 'a '}${name}.`)}</p>`;
    return `<a class="btn btn--ghost btn--block" href="#/phone/crew/recruit">${icon('team-upgrade')}${esc(label)}</a>${why ? `<p class="job__why">${esc(why)}</p>` : ''}`;
  }
  const l = SHORT_LABEL[sf.kind];
  return `<button class="btn btn--ghost btn--block" type="button" disabled>${icon(l.ic)}${esc(l.text(name))}</button>
    <p class="job__why">${esc(`Needs ${sf.need} free ${name}; ${sf.idle} free right now.`)}</p>`;
}

// ───────────────────────────── cards ─────────────────────────────
function crewChips(op, state, now) {
  const idle = idleWorkers(state, now);
  const owned = state.crew;
  const out = Object.entries(op.crew).map(([role, n]) => {
    const r = ROLES[role];
    const haveIdle = idle.filter((m) => m.role === role).length;
    const have = owned.filter((m) => m.role === role).length;
    const tone = haveIdle >= n ? 'ok' : have >= n ? 'wait' : 'miss';
    const title = tone === 'ok' ? 'Ready' : tone === 'wait' ? 'Your crew is busy' : 'You need to hire';
    return `<span class="${cls('need', `need--${tone}`)}" title="${title}">${icon(r.icon)}<span>${n > 1 ? `${n}× ` : ''}${esc(r.name)}</span></span>`;
  });
  if (op.support) out.push(`<span class="need need--opt" title="Optional extra crew">${icon('team-upgrade')}<span>+${op.support} support</span></span>`);
  return out.join('');
}

/**
 * Every slot is busy and nothing else stands in the way: not an error, just hands that are full. A calm line that
 * counts down to the first slot coming free (or says one is ready to collect); the hideout only comes up once the
 * player can afford a bigger one.
 */
function handsFull(v, state, now) {
  const next = Math.min(...state.active.map((r) => r.endsAt));
  const ready = next <= now + 500;
  const when = ready ? 'collect first'
    : `free in <span data-cd="${next}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">${clock((next - now) / 1000)}</span>`;
  const h = v.derived.hideout;
  const bigger = economyAt(now).cash >= h.nextCost
    ? `<p class="job__why job__why--calm"><a class="link" href="#/hideout/move">${icon('family-house')}A bigger hideout runs more at once</a></p>` : '';
  return `<p class="job__full">${icon('stopwatch')}<span>Your hands are full · ${when}</span></p>${bigger}`;
}
/** What stands between a job and the Plan button, worked out once for the Street's card and the phone's row. */
function jobState(op, v, state, now) {
  const crew = suggestCrew(state, op, now);
  const p = opPreview(state, op, crew, now);
  const err = validateOp(state, op, crew, now);
  const cashOnly = err === 'Not enough cash.';
  const missing = err && err.startsWith('Missing crew');
  // Rank, jail, lay low and full slots block every job; otherwise the crew comes before the money.
  const general = err && !cashOnly && !missing;
  const full = general && err.startsWith('All operation slots are busy') && state.active.length > 0;
  const sf = general ? null : crewShortfall(op, state, now);
  const runs = p.patternRuns;
  return { crew, p, err, general, full, sf, hot: runs > GAME.patternGraceRuns, warn: runs >= GAME.patternGraceRuns };
}

const payRange = (p) => `${esc(formatMoney(p.payMin))}–${esc(formatMoney(p.payMax))}`;

function jobCard(op, v, state, now, rankIndex) {
  const locked = rankIndex < op.rank;
  const cat = CATEGORIES_BY_ID[op.cat];
  if (locked) {
    return `<article class="job is-locked" data-key="job-${op.id}">
      <div class="job__head">${medal(op.icon, { size: 'md', extra: 'medal--locked' })}<div class="job__title"><h3>${esc(op.name)}</h3><span class="job__cat">${esc(cat.name)}</span></div></div>
      <p class="job__desc">${esc(op.desc)}</p>
      <dl class="job__stats job__stats--locked">
        <div><dt>Payout</dt><dd>${esc(formatMoney(op.pay[0]))}–${esc(formatMoney(op.pay[1]))}</dd></div>
        <div><dt>Time</dt><dd>${esc(formatDuration(op.time))}</dd></div>
      </dl>
      <div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(op.rank))}</b></span></div>
    </article>`;
  }
  const j = jobState(op, v, state, now);
  const { p, crew } = j;
  const buffs = p.buffIds.length ? state.buffs.filter((b) => p.buffIds.includes(b.id)) : [];
  let action;
  if (j.full) {
    action = handsFull(v, state, now);
  } else if (j.general) {
    action = `<button class="btn btn--primary btn--block" type="button" disabled>${icon('padlock')}Plan the job</button><p class="job__why">${esc(j.err)}</p>`;
  } else if (j.sf) {
    action = shortfallAction(j.sf, hasPhone(state));
  } else {
    // The decisive per-job action is the red one: available reads red, short of cash reads grey (live.js, data-cost).
    action = `<button class="btn btn--primary btn--block" type="button" data-act="plan" data-op="${op.id}" data-cost="${op.cost}">${icon('pistol-gun')}Plan the job</button>`;
  }
  return `<article class="${cls('job', j.hot && 'is-hot')}" data-key="job-${op.id}">
    <div class="job__head">${medal(op.icon, { size: 'md' })}<div class="job__title"><h3>${esc(op.name)}</h3><span class="job__cat">${esc(cat.name)}${op.rank ? ` · ${esc(rankTitle(op.rank))}` : ''}</span></div>
      ${j.warn ? `<span class="${cls('flag', j.hot && 'flag--hot')}" title="Repeating the same job makes you predictable">${icon('eye-target')}${j.hot ? 'Predictable' : 'Noticed'}</span>` : ''}</div>
    <p class="job__desc">${esc(op.desc)}</p>
    <dl class="job__stats">
      <div><dt>Cost</dt><dd class="${cls(op.cost === 0 && 'free')}" ${op.cost ? `data-cost="${op.cost}"` : ''}>${op.cost ? esc(formatMoney(op.cost)) : 'Free'}</dd></div>
      <div><dt>Time</dt><dd>${esc(formatDuration(p.time))}</dd></div>
      <div class="jstat--pay"><dt>Payout</dt><dd>${payRange(p)}</dd></div>
      <div><dt>Heat</dt><dd class="heatval">+${op.heat}</dd></div>
    </dl>
    <div class="job__risk"><span class="job__label">Bust risk${crew.length ? ' <em>with your best crew</em>' : ''}</span>${riskMeter(p.risk)}</div>
    <div class="job__crew">${crewChips(op, state, now) || '<span class="need need--opt">No crew needed</span>'}</div>
    ${buffs.length ? `<div class="job__buffs">${buffs.map((b) => chip(`${b.label}: +${Math.round(b.value * 100)}%`, { icon: 'swap-bag', tone: 'bone' })).join('')}</div>` : ''}
    <footer class="job__foot">${action}</footer>
  </article>`;
}

// ───────────────────────────── the phone's Jobs app: rows ─────────────────────────────
/** One line of what a job asks: the crew it needs (a missing role in ember), what it costs up front. */
function jobNeeds(op, state, now, cost) {
  const idle = idleWorkers(state, now);
  const parts = Object.entries(op.crew).map(([role, n]) => {
    const r = ROLES[role];
    const ok = idle.filter((m) => m.role === role).length >= n;
    return `<span class="${cls('jneed', !ok && 'is-miss')}">${icon(r.icon)}${n > 1 ? `${n}× ` : ''}${esc(r.name)}</span>`;
  });
  if (cost) parts.push(`<span class="jneed" data-cost="${cost}">${esc(formatMoney(cost))} up front</span>`);
  return parts.join('<i class="dot">·</i>');
}

function jobRow(op, v, state, now, rankIndex) {
  if (rankIndex < op.rank) {
    return row({
      key: `job-${op.id}`, dim: true, lead: glyph(op.icon, 'dim'), title: esc(op.name),
      sub: `${esc(formatDuration(op.time))} · ${esc(formatMoney(op.pay[0]))}–${esc(formatMoney(op.pay[1]))}`,
      trail: `<span class="plock">${icon('padlock')}${esc(rankTitle(op.rank))}</span>`
    });
  }
  const j = jobState(op, v, state, now);
  const { p } = j;
  const flag = j.warn ? `<span class="${cls('jflag', j.hot && 'is-hot')}" title="Repeating the same job makes you predictable">${icon('eye-target')}${j.hot ? 'Predictable' : 'Noticed'}</span>` : '';
  const sub = `${esc(formatDuration(p.time))} · <b class="jpay">${payRange(p)}</b> · ${formatPercent(p.risk, p.risk < 0.1 ? 1 : 0)} risk`;
  const needs = jobNeeds(op, state, now, op.cost);
  let trail;
  if (j.full || j.general) trail = pill('Plan', { disabled: true, aria: `Plan ${op.name}: ${j.full ? 'your hands are full' : j.err}` });
  else if (j.sf && j.sf.kind === 'hire') trail = pill('Hire', { href: '#/phone/crew/recruit', tone: 'ghost', aria: `Hire a ${ROLES[j.sf.role]?.name || 'crew member'} for ${op.name}` });
  else if (j.sf) trail = pill(SHORT_LABEL[j.sf.kind].pill, { disabled: true, aria: `${op.name}: ${SHORT_LABEL[j.sf.kind].text(ROLES[j.sf.role]?.name || 'Crew')}` });
  else trail = pill('Plan', { act: 'plan', data: { op: op.id }, cost: op.cost, stretch: true, aria: `Plan ${op.name}` });
  return row({
    key: `job-${op.id}`, extra: cls('prow--job', j.hot && 'is-hot'),
    lead: glyph(op.icon),
    title: `${esc(op.name)}${flag}`,
    sub, sub2: needs,
    trail
  });
}

/** A run on the clock, as a row: a thin progress bar and its countdown, or Collect. */
function runLine(run, v, now) {
  const op = OPS_BY_ID[run.opId] || { name: 'Old business', icon: 'briefcase', cat: 'street' };
  const done = run.endsAt <= now + 500;
  const pct = done ? 100 : Math.max(0, Math.min(100, ((now - run.startedAt) / Math.max(1, run.endsAt - run.startedAt)) * 100));
  const crew = run.crew.map((id) => v.state.crew.find((m) => m.id === id)).filter(Boolean);
  const who = crew.length ? ` · ${crew.length === 1 ? esc(crew[0].nick || crew[0].name.split(' ')[0]) : `${crew.length} crew`}` : '';
  return row({
    key: `run-${run.runId}`, extra: cls('prow--run', done && 'is-done'),
    lead: glyph(op.icon, done ? 'hot' : ''),
    title: esc(op.name),
    sub: done ? `<span class="prow__ready">Ready to collect</span>${who}`
      : `<span class="pbar pbar--run" data-prog="${run.startedAt}:${run.endsAt}" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct.toFixed(2)}%"></i></span>`,
    value: done ? '' : `<span class="prow__time" data-cd="${run.endsAt}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">${clock((run.endsAt - now) / 1000)}</span>`,
    trail: done ? pill('Collect', { act: 'collect', data: { run: run.runId }, aria: `Collect ${op.name}` }) : ''
  });
}

/** What stops new jobs right now (jail, laying low, heat), as banners on the Street or notices in the phone. */
function blockList(v, state, now) {
  const out = [];
  if (state.jail && state.jail.until > now) {
    out.push({ key: 'b-jail', ic: 'handcuffs', tone: 'bad', title: 'You are sitting in County.',
      text: `No new jobs until you walk out in <span data-cd="${state.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>. Finished jobs can still be collected.`,
      act: { label: 'Post bail', ic: 'padlock-open', act: 'bail-prompt', primary: true } });
  }
  if (state.layLowUntil && state.layLowUntil > now) {
    const times = GAME.layLowDecayMult === 3 ? 'three' : GAME.layLowDecayMult;
    // The extra decay only runs once every job is home (formulas.empireModifiers → mods.layLowMult).
    const cools = v.derived.mods.layLowMult > 1 ? `Heat cools ${times} times faster.` : `Heat cools ${times} times faster once every job is back in.`;
    const back = `Back on the street in <span data-cd="${state.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>.`;
    if (state.layLowLockedUntil > now) {
      // A lay-low promised in a dialogue cannot be ended early (the server answers 'laylow_locked').
      out.push({ key: 'b-low', ic: 'shadow-follower', title: 'You promised to stay dark.', text: `${cools} ${back}` });
    } else {
      const giveBack = Math.round(state.layLowBonus || 0);
      const note = giveBack >= 1 ? ` Ending early puts back the ${giveBack} heat you have shed so far.` : ' Ending early gives back the extra heat you shed.';
      out.push({ key: 'b-low', ic: 'shadow-follower', title: 'Laying low.', text: `${cools} ${back}${note}`, act: { label: 'End it early', act: 'laylow-off' } });
    }
  }
  const heat = state.heat || 0;
  const layingLow = state.layLowUntil && state.layLowUntil > now;
  // The heat tools live in the phone's Black Market; before the burner there is nowhere to send you.
  const tools = hasPhone(state) ? { label: 'Heat tools', ic: 'flame', href: '#/phone/market' } : null;
  if (heat >= 50 && heat < GAME.raidHeat && !layingLow) {
    out.push({ key: 'b-hot', ic: 'flame', tone: 'hot', title: 'The street is hot.', text: `Your heat multiplies every job's bust risk (×${heatRiskMult(heat).toFixed(1)} right now). Cool off before the big scores.`, act: tools });
  }
  if (heat >= GAME.raidHeat) {
    out.push({ key: 'b-fed', ic: 'siren', tone: 'bad', pulse: true, title: 'Federal heat.', text: `Starting any job now has a ${Math.round(GAME.raidChance * 100)}% chance of a federal raid. Lay low or grease the precinct first.`, act: tools });
  }
  return out;
}

function blockers(v, state, now) {
  return blockList(v, state, now).map((b) => {
    const a = b.act;
    const btn = !a ? '' : a.href ? `<a class="btn btn--ghost btn--sm" href="${a.href}">${icon(a.ic)}${esc(a.label)}</a>`
      : `<button class="${cls('btn btn--sm', a.primary ? 'btn--primary' : 'btn--ghost')}" type="button" data-act="${a.act}">${a.ic ? icon(a.ic) : ''}${esc(a.label)}</button>`;
    const md = medal(b.ic, { size: 'md', tone: b.tone ? 'ember' : '' });
    return `<div class="${cls('banner', b.tone === 'bad' && 'banner--bad', b.pulse && 'banner--pulse')}">${md}<div><b>${esc(b.title)}</b><span>${b.text}</span></div>${btn}</div>`;
  }).join('');
}

function phoneBlockers(v, state, now) {
  return blockList(v, state, now).map((b) => {
    const a = b.act;
    const action = !a ? '' : a.href ? pill(esc(a.label), { href: a.href, tone: 'ghost' }) : pill(esc(a.label), { act: a.act, tone: a.primary ? 'primary' : 'ghost' });
    return notice({ key: b.key, ic: b.ic, tone: b.tone === 'hot' ? 'bad' : b.tone, title: esc(b.title), text: b.text, action });
  }).join('');
}

/** "A burner is $600 · $188 to go" over the Street before the phone (the stash is the only question). */
function burnerBanner() {
  const cost = upgradeCost('burners', 0);
  return `<div class="banner banner--burner" data-key="burner-banner">${medal('smartphone', { size: 'md' })}
    <div class="burner__text">
      <b class="burner__short">A burner is ${esc(formatMoney(cost))} · <span data-goal-left="${cost}">${esc(formatMoney(cost))}</span> to go</b>
      <b class="burner__ready">Two-Tone is holding a burner for you.</b>
      <span>The real work, the crew and the black market all come through a phone.</span>
      <span class="bar bar--cash" data-goal="${cost}" role="progressbar" aria-label="Cash toward a burner" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0%"></i></span>
    </div>
    <a class="btn btn--ghost btn--sm" href="#/phone" data-cost="${cost}">${icon('smartphone')}<span>The burner</span></a></div>`;
}

/**
 * Pell Avenue, at the end of the Street from Runner on: go and find Roxie instead of waiting for her to turn up. She is
 * back on the avenue half an hour after each visit (state.roxieAt, the server's rule); the countdown re-renders the card.
 */
function pellAvenue(v, state, now, rankIndex) {
  if (rankIndex < 1) return '';
  const away = (state.roxieAt || 0) > now;
  const busy = !!v.event || !!(state.jail && state.jail.until > now);
  const line = away
    ? `Roxie is off the avenue. Back in <span data-cd="${state.roxieAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>.`
    : busy ? 'Roxie is working the corner under the Hotel Marlowe sign. Settle what is waiting on you first.'
      : 'Roxie is working the corner under the Hotel Marlowe sign. Cash only, three seconds, no refunds.';
  return `<div class="banner banner--avenue" data-key="pell-avenue">${medal('high-heel', { size: 'md', tone: 'ember' })}
    <div><b>Pell Avenue</b><span>${line}</span></div>
    <button class="btn btn--ghost btn--sm" type="button" data-act="roxie-visit"${away || busy ? ' disabled' : ''}>${icon('high-heel')}<span>Find Roxie</span></button></div>`;
}

/**
 * The operations page for one scope: 'street' (The Street tab) or 'jobs' (the phone's Jobs app: drugs, arms,
 * rackets, heists and vice). Slots are shared, so both show the same meter; runs and Collect all are per scope.
 */
function makeOps(scope) {
  const street = scope === 'street';
  const cats = street ? STREET_CATS : JOB_CATS;
  const inScope = (r) => cats.includes(runCat(r));
  return {
    id: street ? 'street' : 'jobs',
    title: street ? 'The Street' : 'Jobs',
    render({ view: v, now, params = [], frame = '' }) {
      const state = liveState(now);
      const rankIndex = v.derived.rank.index;
      const phone = hasPhone(state);
      let cat = 'street';
      if (!street) {
        const open = (id) => OPS.some((o) => o.cat === id && o.rank <= rankIndex);
        const asked = JOB_CATS.includes(params[0]) ? params[0] : '';
        cat = asked || (JOB_CATS.includes(lastCat) ? lastCat : '') || JOB_CATS.find(open) || JOB_CATS[0];
        lastCat = cat;
      }
      const slots = v.derived.hideout.opSlots;
      const mine = state.active.filter(inScope);
      const others = state.active.length - mine.length;
      const ready = mine.filter((r) => r.endsAt <= now + 500).length;

      // One tab per racket, all on screen at once: open ones count their jobs, locked ones name the rank that opens them.
      const tabs = street ? '' : JOB_CATS.map((id) => {
        const c = CATEGORIES_BY_ID[id];
        const ops = OPS.filter((o) => o.cat === id);
        const open = ops.filter((o) => o.rank <= rankIndex).length;
        const sub = open
          ? `<span class="cat__count">${open}/${ops.length}<span class="sr-only"> jobs open</span></span>`
          : `<span class="cat__need">${icon('padlock')}<span class="sr-only">Opens at </span>${esc(rankTitle(Math.min(...ops.map((o) => o.rank))))}</span>`;
        return `<a class="${cls('cat', id === cat && 'is-active', !open && 'is-locked')}" href="#/phone/jobs/${id}" data-key="cat-${id}"${id === cat ? ' aria-current="page"' : ''}>
          ${medal(c.icon, { size: 'sm', extra: open ? '' : 'medal--locked' })}<span class="cat__name">${esc(c.name)}</span>${sub}</a>`;
      }).join('');

      const c = CATEGORIES_BY_ID[cat];
      const inPhone = frame === 'phone';
      if (!street && inPhone) return phoneJobs({ v, state, now, cat, cats, mine, others, ready, slots, rankIndex });
      const jobs = OPS.filter((o) => o.cat === cat).map((op) => jobCard(op, v, state, now, rankIndex)).join('');
      const elsewhere = others
        ? `<p class="runs-elsewhere">${icon('stopwatch')}<a class="link" href="${street ? '#/phone/jobs' : '#/street'}">${others} more job${others > 1 ? 's' : ''} running ${street ? 'in Jobs' : 'on the Street'} →</a></p>`
        : '';

      const running = mine.length ? `
        <section class="panel panel--runs">
          ${sectionHead('On the clock', {
            ic: 'stopwatch',
            sub: `${state.active.length} of ${slots} slot${slots > 1 ? 's' : ''} in use`,
            // every slot busy: point at the way to more of them (a bigger hideout)
            right: ready > 1 ? `<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect-all" data-cats="${cats.join(',')}">${icon('coins-pile')}Collect all (${ready})</button>`
              : state.active.length >= slots ? `<a class="btn btn--ghost btn--sm" href="#/hideout/move">${icon('family-house')}More slots</a>` : ''
          })}
          <div class="runs runs--grid">${mine.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runRow(r, v, now)).join('')}</div>
          ${elsewhere}
        </section>` : elsewhere;

      const slotsMeter = slotsPill(state, slots);
      const jobsKicker = `${COUNT_WORDS[JOB_CATS.length] || JOB_CATS.length} rackets. One phone.`;
      const head = street
        ? pageHead('The Street', { kicker: 'Your own two hands', ic: 'street-light', sub: esc(c.desc), right: slotsMeter })
        : pageHead('Jobs', { kicker: jobsKicker, ic: 'pistol-gun', sub: 'Every job pays, every job leaves a trail. Bring the right crew and vary your work.', right: slotsMeter });
      return `<div class="${cls('view', street ? 'view--ops view--street' : 'view--ops view--jobs')}">
        ${head}
        ${street && !phone ? burnerBanner() : ''}
        ${blockers(v, state, now)}
        ${running}
        ${street ? '' : `<nav class="cats" aria-label="Rackets" data-focus="operations">${tabs}</nav>
        <p class="cat-desc">${medal(c.icon, { size: 'xs' })}<span>${esc(c.desc)}</span></p>`}
        <div class="jobs">${jobs}</div>
        ${street ? pellAvenue(v, state, now, rankIndex) : ''}
      </div>`;
    }
  };
}

/** The shared slots: a row of pips for a handful, a compact gauge for big hideouts. */
function slotsPill(state, slots) {
  const pips = slots <= 12
    ? `<span class="slots__pips">${Array.from({ length: slots }, (_, i) => `<i class="${i < state.active.length ? 'on' : ''}"></i>`).join('')}</span>`
    : `<span class="slots__meter" aria-hidden="true"><i style="width:${Math.min(100, (state.active.length / slots) * 100).toFixed(1)}%"></i></span>`;
  return `<div class="slots" title="Job slots (shared by the Street and Jobs)">${icon('stopwatch')}<span class="slots__word">Slots</span>${pips}<b>${state.active.length}/${slots}</b></div>`;
}

/**
 * The phone's Jobs app: the rackets as a segmented control, what is on the clock, then one row per job (a one-line
 * summary and a red Plan pill). Slots are shared with the Street, so the count rides in the headings.
 */
function phoneJobs({ v, state, now, cat, cats, mine, others, ready, slots, rankIndex }) {
  const c = CATEGORIES_BY_ID[cat];
  const ops = OPS.filter((o) => o.cat === cat);
  const segs = segmented(JOB_CATS.map((id) => {
    const list = OPS.filter((o) => o.cat === id);
    const open = list.filter((o) => o.rank <= rankIndex).length;
    const name = CATEGORIES_BY_ID[id].name;
    const opensAt = rankTitle(Math.min(...list.map((o) => o.rank)));
    return { href: `#/phone/jobs/${id}`, key: `cat-${id}`, label: esc(name), active: id === cat, locked: !open,
      aria: open ? `${name}, ${open} of ${list.length} jobs open` : `${name}, opens at ${opensAt}` };
  }), { label: 'Rackets', key: 'cats', focus: 'operations' });

  const busy = state.active.length;
  const slotWord = `${busy} of ${slots} slot${slots > 1 ? 's' : ''}`;
  // Every slot busy is not an error: one calm line under the runs, with the countdown to the first free slot.
  let fullLine = '';
  if (busy >= slots && busy > 0) {
    const next = Math.min(...state.active.map((r) => r.endsAt));
    fullLine = `<span>${icon('stopwatch')}Your hands are full · ${next <= now + 500 ? 'collect first' : `free in <span data-cd="${next}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">${clock((next - now) / 1000)}</span>`}</span><a class="plink" href="#/hideout/move">More slots</a>`;
  }
  const elsewhere = others ? `<a class="plink" href="#/street">${icon('stopwatch')}${others} more running on the Street</a>` : '';
  const runs = mine.length ? group(mine.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runLine(r, v, now)), {
    head: 'On the clock', key: 'g-runs', extra: 'pgroup--runs',
    right: ready > 1 ? pill(`Collect all (${ready})`, { act: 'collect-all', data: { cats: cats.join(',') } }) : `<span class="pslots">${slotWord}</span>`,
    foot: [fullLine, elsewhere].filter(Boolean).join('<i class="pgroup__sep" aria-hidden="true"></i>')
  }) : [fullLine, elsewhere].filter(Boolean).map((x) => `<p class="pgroup__foot pgroup__foot--solo">${x}</p>`).join('');

  const open = ops.filter((o) => o.rank <= rankIndex).length;
  const foot = open ? '' : `${icon('padlock')}${esc(c.name)} opens at ${esc(rankTitle(Math.min(...ops.map((o) => o.rank))))}. Climb the ranks on the Street.`;
  const jobs = group(ops.map((op) => jobRow(op, v, state, now, rankIndex)), {
    head: `${esc(c.name)}${open ? ` <span class="pgroup__count">${open} of ${ops.length} open</span>` : ''}`,
    right: !mine.length ? `<span class="pslots">${slotWord}</span>` : '',
    key: `g-jobs-${cat}`, extra: 'pgroup--jobs', foot
  });
  return `<div class="view view--ops view--jobs view--phone">
    ${phoneBlockers(v, state, now)}
    ${segs}
    <p class="pcaption">${esc(c.desc)}</p>
    ${runs}
    ${jobs}
  </div>`;
}

export const streetView = makeOps('street');
export const jobsView = makeOps('jobs');

// ───────────────────────────── assignment sheet ─────────────────────────────
function crewRow(m, picked, required, state, op, now) {
  const on = picked.includes(m.id);
  const r = ROLES[m.role];
  const need = (op.crew[m.role] || 0) > 0;
  const withIds = on ? picked : [...picked, m.id];
  const withoutIds = picked.filter((id) => id !== m.id);
  const a = opPreview(state, op, withIds, now);
  const b = opPreview(state, op, withoutIds, now);
  const dRisk = (a.risk - b.risk) * 100;
  // payMult = rank multiplier × (1 + bonuses): compare as a ratio so a +12% Dealer reads +12% at every rank.
  const dPay = (a.payMult / b.payMult - 1) * 100;
  const dTime = a.time - b.time;
  const fx = [];
  if (Math.abs(dRisk) >= 0.05) fx.push(`<span class="${cls('fxs', dRisk < 0 ? 'good' : 'bad')}">${dRisk < 0 ? '−' : '+'}${Math.abs(dRisk).toFixed(1)}% risk</span>`);
  if (Math.abs(dPay) >= 0.5) fx.push(`<span class="fxs good">+${dPay.toFixed(0)}% pay</span>`);
  if (dTime <= -1) fx.push(`<span class="fxs good">−${formatDuration(-dTime)}</span>`);
  if (r.effects?.botch && op) fx.push('<span class="fxs">steadier</span>');
  return `<li data-key="cr-${esc(m.id)}">
    <button class="${cls('pick', on && 'is-on', need && 'is-need')}" type="button" data-pick="${esc(m.id)}" aria-pressed="${on}">
      ${portrait(m, { size: 56, slot: 'pick' })}
      <span class="pick__body">
        <span class="pick__name">${nameHtml(m)}</span>
        <span class="pick__meta">${icon(r.icon)}${esc(r.name)} · Lv ${m.level} · Skill ${Math.round(m.skill)}${need ? ' · <b>Required</b>' : ''}</span>
        <span class="pick__fx">${fx.join('')}</span>
      </span>
      <span class="switch" aria-hidden="true"><i></i></span>
    </button>
  </li>`;
}

function previewHtml(state, op, picked, now) {
  const p = opPreview(state, op, picked, now);
  const err = validateOp(state, op, picked, now);
  const band = riskBand(p.risk);
  const runs = p.patternRuns;
  const seizeAmt = (state.stash || 0) * p.seizeFrac * (1 - p.protect);
  const notes = [];
  if (runs > GAME.patternGraceRuns) {
    const extra = GAME.patternStep * (runs - GAME.patternGraceRuns) * (v().derived.mods.patternMult);
    notes.push(`<div class="note note--bad">${icon('eye-target')}<span><b>Predictable.</b> You have run this ${runs} times lately: +${Math.round(extra * 100)}% risk. Mix up your work; the cops forget one repeat every ${GAME.patternDecayMinutes} minutes.</span></div>`);
  } else if (runs === GAME.patternGraceRuns) {
    notes.push(`<div class="note">${icon('eye-target')}<span><b>They are starting to notice.</b> Run this again soon and it gets riskier.</span></div>`);
  }
  if ((state.heat || 0) >= GAME.raidHeat) notes.push(`<div class="note note--bad">${icon('siren')}<span><b>Federal heat:</b> ${Math.round(GAME.raidChance * 100)}% chance the Feds raid you the moment you start.</span></div>`);
  else if ((state.heat || 0) + op.heat >= GAME.raidHeat) notes.push(`<div class="note note--bad">${icon('flame')}<span>This job pushes you into <b>Federal</b> heat.</span></div>`);
  if (p.buffIds.length) {
    const used = state.buffs.filter((x) => p.buffIds.includes(x.id));
    for (const b of used) {
      const left = b.expiresAt ? ` Good for another ${formatDuration(Math.max(0, (b.expiresAt - now) / 1000))}.` : '';
      notes.push(`<div class="note note--good">${icon('swap-bag')}<span><b>${esc(b.label)}</b>: +${Math.round(b.value * 100)}% payout on this job.${esc(left)}</span></div>`);
    }
    const sum = used.reduce((a, b) => a + b.value, 0);
    if (sum > p.buffBonus + 1e-9) notes.push(`<div class="note">${icon('swap-bag')}<span>Favors top out at <b>+${Math.round(p.buffBonus * 100)}%</b> on one job.</span></div>`);
  }
  const slots = opCrewSlots(op);
  return `
    <div class="pv">
      <div class="${cls('pv__risk', `pv__risk--${band.tone}`)}">
        <span class="pv__label">Bust risk</span>
        <b class="pv__big">${formatPercent(p.risk, p.risk < 0.1 ? 1 : 0)}</b>
        ${riskMeter(p.risk, { compact: true })}
        <span class="pv__band">${band.label}</span>
      </div>
      <dl class="pv__grid">
        <div><dt>Payout</dt><dd class="pv__pay">${esc(formatMoney(p.payMin))}–${esc(formatMoney(p.payMax))}</dd></div>
        <div><dt>Time</dt><dd>${esc(formatDuration(p.time))}</dd></div>
        <div><dt>Heat</dt><dd class="heatval">+${p.heat}</dd></div>
        <div><dt>Respect</dt><dd>+${p.respect}</dd></div>
        <div><dt>Goes sideways</dt><dd>${formatPercent(p.botch, 1)}</dd></div>
        <div><dt>Crew</dt><dd>${picked.length} / ${slots.max}</dd></div>
      </dl>
      <div class="pv__bust">
        <span class="pv__label">${icon('handcuffs')}If it goes wrong</span>
        <ul>
          <li>Jail <b>${esc(formatDuration(p.jailSeconds))}</b></li>
          <li>Seized <b>${formatPercent(p.seizeFrac * (1 - p.protect))}</b> of the stash <em>(≈${esc(formatMoney(seizeAmt))})</em></li>
          <li>Each crew member <b>${formatPercent(p.arrestChance)}</b> arrest chance</li>
        </ul>
      </div>
      ${notes.join('')}
      ${err ? `<p class="pv__err">${icon('hazard-sign')}${esc(err)}</p>` : ''}
    </div>`;
}

const v = () => store.view;

function openPlanner(opId, from = null) {
  const op = OPS_BY_ID[opId];
  if (!op) return;
  const now0 = serverNow();
  let state = liveState(now0);
  let picked = suggestCrew(state, op, now0);
  const cat = CATEGORIES_BY_ID[op.cat];

  const host = phoneHost(from);
  const m = openModal({
    kind: 'sheet',
    label: `Plan: ${op.name}`,
    extra: cls('modal--plan', from?.closest?.('.phone') && 'modal--phone'),
    host,
    focus: '[data-start]',
    html: `
      <header class="plan__head">
        ${medal(op.icon, { size: 'lg' })}
        <div><span class="kicker">${esc(cat.name)} · Plan the job</span><h2>${esc(op.name)}</h2><p class="plan__desc">${esc(op.desc)}</p></div>
      </header>
      <div class="plan__body">
        <section class="plan__crew">
          <div class="plan__crewhead"><span class="pv__label">${icon('fedora-crew')}Who goes</span><button class="link" type="button" data-auto>${icon('rolling-dices')}Best crew</button></div>
          <div data-crew></div>
        </section>
        <aside class="plan__preview" data-preview></aside>
      </div>
      <footer class="plan__foot" data-foot></footer>`
  });

  const crewHost = m.panel.querySelector('[data-crew]');
  const pvHost = m.panel.querySelector('[data-preview]');
  const foot = m.panel.querySelector('[data-foot]');

  const draw = () => {
    const now = serverNow();
    state = liveState(now);
    if (!state) return;
    picked = picked.filter((id) => idleWorkers(state, now).some((x) => x.id === id));
    const idle = idleWorkers(state, now).sort((a, b) => {
      const na = (op.crew[a.role] || 0) > 0 ? 1 : 0;
      const nb = (op.crew[b.role] || 0) > 0 ? 1 : 0;
      return nb - na || crewQuality(b) - crewQuality(a);
    });
    const away = state.crew.filter((x) => !idle.includes(x) && worksJobs(x));
    const required = Object.entries(op.crew);
    const reqLine = required.length
      ? `<p class="plan__req">Needs: ${required.map(([r, n]) => `<span class="${cls('need', idle.filter((x) => x.role === r && picked.includes(x.id)).length >= n ? 'need--ok' : 'need--miss')}">${icon(ROLES[r].icon)}<span>${n > 1 ? `${n}× ` : ''}${esc(ROLES[r].name)}</span></span>`).join('')}</p>`
      : '';
    morph(crewHost, `${reqLine}
      ${idle.length ? `<ul class="picks">${idle.map((x) => crewRow(x, picked, required, state, op, now)).join('')}</ul>`
        : `<p class="muted pad">${state.crew.some(worksJobs) ? 'Nobody is free right now.' : 'You work alone for now. Hire a crew to lower the risk and raise the take.'} ${hasPhone(state)
          ? '<a class="link" href="#/phone/crew/recruit" data-modal-close>Recruit</a>'
          : '<a class="link" href="#/phone" data-modal-close>Get a burner to recruit</a>'}</p>`}
      ${away.length ? `<p class="plan__away">${icon('stopwatch')}${away.length} busy, jailed or laid up</p>` : ''}`);
    morph(pvHost, previewHtml(state, op, picked, now));
    const err = validateOp(state, op, picked, now);
    morph(foot, `
      <div class="plan__cost"><span>Up front</span><b>${op.cost ? esc(formatMoney(op.cost)) : 'Free'}</b></div>
      <button class="btn btn--primary btn--lg" type="button" data-start ${err ? 'disabled' : ''}>${icon('pistol-gun')}Start the job</button>`);
  };

  m.panel.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const id = pick.dataset.pick;
      if (picked.includes(id)) picked = picked.filter((x) => x !== id);
      else {
        const { max } = opCrewSlots(op);
        if (picked.length >= max) {
          // replace the last support pick so the toggle always does something
          const req = new Set(Object.keys(op.crew));
          const drop = [...picked].reverse().find((pid) => !req.has(state.crew.find((c) => c.id === pid)?.role)) || picked[picked.length - 1];
          picked = picked.filter((x) => x !== drop);
        }
        picked = [...picked, id];
      }
      draw();
      return;
    }
    if (e.target.closest('[data-auto]')) {
      picked = suggestCrew(liveState(serverNow()), op, serverNow());
      draw();
      return;
    }
    const start = e.target.closest('[data-start]');
    if (start && !start.disabled) {
      const res = await act('/ops/start', { opId: op.id, crewIds: picked }, { btn: start });
      if (res) {
        m.close();
        if (res.result?.run) {
          toast(`${op.name}: underway. Back in ${formatDuration((res.result.run.endsAt - res.result.run.startedAt) / 1000)}.`, 'success', { ic: op.icon });
          showNewRun(res.result.run.runId, res.view);
        }
      }
    }
  });
  const unsub = subscribe(() => { if (m.open) draw(); });
  m.closed.then(unsub);
  draw();
}

/**
 * A job just started: its row in "On the clock" lights up once. When that took the last free slot (every card now
 * says "hands full"), the panel is brought into view, since it is where the next thing happens.
 */
function showNewRun(runId, view) {
  requestAnimationFrame(() => {
    const row = document.querySelector(`[data-key="run-${CSS.escape(runId)}"]`);
    if (!row) return;
    const panel = row.closest('.panel--runs, .pgroup--runs');
    const full = view && view.state.active.length >= view.derived.hideout.opSlots;
    if (full && panel) {
      // The phone scrolls inside the handset on desktop and with the page on a phone.
      const box = row.closest('.device__screen')?.getBoundingClientRect() || { top: 0, bottom: window.innerHeight };
      const r = row.getBoundingClientRect();
      if (r.top < box.top + 100 || r.bottom > box.bottom) panel.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
    row.classList.remove('is-fresh');
    void row.offsetWidth;
    row.classList.add('is-fresh');
    setTimeout(() => row.classList.remove('is-fresh'), 1800);
  });
}

// ───────────────────────────── actions ─────────────────────────────
registerActions({
  plan: (el) => openPlanner(el.dataset.op, el),
  collect: (el) => act('/ops/collect', { runId: el.dataset.run }, { btn: el }),
  // data-cats limits it to some rackets (the Street, Jobs); without it every ready job is collected.
  'collect-all': (el) => act('/ops/collect-all', el.dataset.cats ? { cats: el.dataset.cats.split(',') } : {}, { btn: el }),
  'laylow-off': (el) => act('/heat/laylow', { on: false }, { btn: el, success: 'Back on the street.' }),
  'roxie-visit': (el) => act('/roxie/visit', {}, { btn: el })
});

