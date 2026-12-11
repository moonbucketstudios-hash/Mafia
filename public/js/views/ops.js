// Operations (#/ops[/<racket>]): every racket on one page, as tiles (the Street first, open from the first minute; the
// others need a burner, since that work comes in by phone, and open by rank). Job cards with live risk, the crew
// assignment sheet with a live preview, the jobs on the clock with countdowns and collect / collect all. The Street
// tab ends on Pell Avenue; Vice opens on Roxie's word (VICE_RESPECT), and until then its tab starts there.
import { GAME, OPS, ROLES, CATEGORIES, VICE_RESPECT } from '/shared/data.js';
import {
  OPS_BY_ID, CATEGORIES_BY_ID, opPreview, validateOp, opCrewSlots, crewStatus, crewQuality, crewPassive, rankTitle, heatRiskMult,
  hasPhone, STREET_CATS, upgradeCost, worksJobs, viceOpen, roxieReady, VICE_LOCKED
} from '/shared/formulas.js';
import { formatMoney, formatDuration, formatPercent, formatNumber } from '/shared/format.js';
import { esc, cls, clock, prefersReducedMotion } from '../util.js';
import { icon, medal, portrait, riskMeter, riskBand, pageHead, sectionHead, openModal, chip, toast, bar } from '../ui.js';
import { store, serverNow, liveState, subscribe, economyAt } from '../store.js';
import { act, registerActions } from '../actions.js';
import { morph } from '../morph.js';
import { runRow, nameHtml } from './common.js';
import { phoneHost } from './phone-kit.js';
import { nowRail } from '../play/rail.js';
import { blockerExtras } from '../play/kinds/index.js';

let lastCat = 'street';
let centerTab = false; // a racket was just chosen or deep-linked: bring its tile into view on a narrow strip
const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** The racket a run belongs to (old runs of a job that no longer exists count as street work, as on the server). */
export const runCat = (r) => OPS_BY_ID[r.opId]?.cat || 'street';
export const isStreetRun = (r) => STREET_CATS.includes(runCat(r));
/** Where "find work" leads: Operations (the racket you looked at last). */
export const workRoute = () => '#/ops';
/** A racket that needs a burner (everything but the Street): that work comes in by phone. */
const byPhone = (cat) => !STREET_CATS.includes(cat);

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
    // Hiring takes a phone (the Crew page's Recruit tab): before the burner the button says so.
    if (!phone) return `<a class="btn btn--ghost btn--block" href="#/phone">${icon('smartphone')}Get a burner to recruit</a><p class="job__why">${esc(`Needs ${sf.need > 1 ? `${sf.need} ` : 'a '}${name}.`)}</p>`;
    return `<a class="btn btn--ghost btn--block" href="#/crew/recruit">${icon('team-upgrade')}${esc(label)}</a>${why ? `<p class="job__why">${esc(why)}</p>` : ''}`;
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
/** What stands between a job and the Plan button. */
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

/** Roxie has not given her word: the Vice racket's jobs stay locked (formulas.validateOp says the same to the server). */
const viceShut = (op, state) => op.cat === 'vice' && !viceOpen(state);

function jobCard(op, v, state, now, rankIndex) {
  const short = rankIndex < op.rank;
  const roxie = viceShut(op, state);
  const cat = CATEGORIES_BY_ID[op.cat];
  if (short || roxie) {
    const needs = [roxie && "Roxie's word", short && rankTitle(op.rank)].filter(Boolean).map((t) => `<b>${esc(t)}</b>`).join(' and ');
    return `<article class="job is-locked" data-key="job-${op.id}">
      <div class="job__head">${medal(op.icon, { size: 'md', extra: 'medal--locked' })}<div class="job__title"><h3>${esc(op.name)}</h3><span class="job__cat">${esc(cat.name)}</span></div></div>
      <p class="job__desc">${esc(op.desc)}</p>
      <dl class="job__stats job__stats--locked">
        <div><dt>Payout</dt><dd>${esc(formatMoney(op.pay[0]))}–${esc(formatMoney(op.pay[1]))}</dd></div>
        <div><dt>Time</dt><dd>${esc(formatDuration(op.time))}</dd></div>
      </dl>
      <div class="job__lock"${roxie ? ` title="${esc(VICE_LOCKED)}"` : ''}>${icon('padlock')}<span>Requires ${needs}</span></div>
    </article>`;
  }
  const j = jobState(op, v, state, now);
  const { p, crew } = j;
  const buffs = p.buffIds.length ? state.buffs.filter((b) => p.buffIds.includes(b.id)) : [];
  let action;
  if (!hasPhone(state) && byPhone(op.cat)) {
    // Real work comes in by phone: before the burner the card shows the job and the way to the phone.
    action = `<a class="btn btn--ghost btn--block" href="#/phone">${icon('smartphone')}Get a burner first</a><p class="job__why">This work comes in by phone.</p>`;
  } else if (j.full) {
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

/** What stops new jobs right now (jail, laying low, heat), as banners over the rackets. */
function blockList(v, state, now) {
  const out = [];
  if (state.jail && state.jail.until > now) {
    out.push({ key: 'b-jail', ic: 'handcuffs', tone: 'bad', title: 'You are sitting in County.',
      text: `No new jobs until you walk out in <span data-cd="${state.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>. Finished jobs can still be collected.`,
      act: { label: 'Post bail', ic: 'padlock-open', act: 'bail-prompt', primary: true }, extra: blockerExtras('jail', v, now) });
  }
  if (state.layLowUntil && state.layLowUntil > now) {
    const times = GAME.layLowDecayMult === 3 ? 'three' : GAME.layLowDecayMult;
    // The extra decay only runs once every job is home (formulas.empireModifiers → mods.layLowMult).
    const cools = v.derived.mods.layLowMult > 1 ? `Heat cools ${times} times faster.` : `Heat cools ${times} times faster once every job is back in.`;
    const back = `Back on the street in <span data-cd="${state.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>.`;
    if (state.layLowLockedUntil > now) {
      // A lay-low promised in a dialogue cannot be ended early (the server answers 'laylow_locked').
      out.push({ key: 'b-low', ic: 'shadow-follower', title: 'You promised to stay dark.', text: `${cools} ${back}`, extra: blockerExtras('laylow', v, now) });
    } else {
      const giveBack = Math.round(state.layLowBonus || 0);
      const note = giveBack >= 1 ? ` Ending early puts back the ${giveBack} heat you have shed so far.` : ' Ending early gives back the extra heat you shed.';
      out.push({ key: 'b-low', ic: 'shadow-follower', title: 'Laying low.', text: `${cools} ${back}${note}`, act: { label: 'End it early', act: 'laylow-off' }, extra: blockerExtras('laylow', v, now) });
    }
  }
  const heat = state.heat || 0;
  const layingLow = state.layLowUntil && state.layLowUntil > now;
  // The heat tools live on the Black Market page.
  const tools = { label: 'Heat tools', ic: 'flame', href: '#/market' };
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
    // A play kind's row (Do Your Time in County) sits under the banner's text.
    const extra = b.extra ? `<div class="banner__extra">${b.extra}</div>` : '';
    return `<div class="${cls('banner', b.tone === 'bad' && 'banner--bad', b.pulse && 'banner--pulse')}">${md}<div><b>${esc(b.title)}</b><span>${b.text}</span>${extra}</div>${btn}</div>`;
  }).join('');
}

/** "A burner is $600 · $188 to go" before the phone (the stash is the only question); Crew and Business show it too. */
export function burnerBanner({ text = 'The real work, the crew and the black market all come through a phone.' } = {}) {
  const cost = upgradeCost('burners', 0);
  return `<div class="banner banner--burner" data-key="burner-banner">${medal('smartphone', { size: 'md' })}
    <div class="burner__text">
      <b class="burner__short">A burner is ${esc(formatMoney(cost))} · <span data-goal-left="${cost}">${esc(formatMoney(cost))}</span> to go</b>
      <b class="burner__ready">Two-Tone is holding a burner for you.</b>
      <span>${esc(text)}</span>
      <span class="bar bar--cash" data-goal="${cost}" role="progressbar" aria-label="Cash toward a burner" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i style="width:0%"></i></span>
    </div>
    <a class="btn btn--ghost btn--sm" href="#/phone" data-cost="${cost}">${icon('smartphone')}<span>The burner</span></a></div>`;
}

/** "Roxie · 180/250 respect": how far the boss is from Roxie talking business. */
const roxieCount = (state) => `${formatNumber(Math.min(Math.floor(state.respect || 0), VICE_RESPECT))}/${formatNumber(VICE_RESPECT)}`;

/**
 * Pell Avenue: the way into the Vice racket, then Roxie on demand. Before VICE_RESPECT a line and a bar toward it and no
 * button; from there "Find Roxie" brings her offer (server/game/story.js roxie_offer); once she has given her word,
 * a tip, a favour or a warning every half hour (state.roxieAt, the server's rule; the countdown re-renders the card).
 * At the end of the Street from Runner on; at the top of the Vice tab while the racket is shut.
 */
function pellAvenue(v, state, now, { onVice = false } = {}) {
  const open = viceOpen(state);
  if (!open && !roxieReady(state)) {
    const line = onVice ? VICE_LOCKED : 'The women here pick who keeps their corners safe, and Roxie does the talking. She does not talk business with a nobody.';
    const left = Math.max(0, VICE_RESPECT - Math.floor(state.respect || 0));
    return `<div class="${cls('banner banner--avenue is-shut', onVice && 'banner--avenue-top')}" data-key="pell-avenue">${medal('high-heel', { size: 'md' })}
    <div><b>Pell Avenue</b><span>${esc(line)}</span>
      <span class="avenue__need"><span>${icon('padlock')}Roxie · ${roxieCount(state)} respect</span><em>${esc(formatNumber(left))} to go</em></span>
      ${bar((state.respect || 0) / VICE_RESPECT, { tone: 'ember', extra: 'avenue__bar', label: `Respect toward Roxie's word: ${roxieCount(state)}` })}</div></div>`;
  }
  const away = (state.roxieAt || 0) > now;
  const busy = !!v.event || !!(state.jail && state.jail.until > now);
  const line = away
    ? `Roxie is off the avenue. Back in <span data-cd="${state.roxieAt}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>.`
    : busy ? 'Roxie is on her corner under the Hotel Marlowe sign. Settle what is waiting on you first.'
      : open ? 'Roxie is on her corner under the Hotel Marlowe sign. She hears everything on the avenue, and some of it is for you.'
        : 'Roxie has been asking about you. The avenue needs someone to keep its corners safe, and your name came up.';
  const ready = !open && !away && !busy;
  return `<div class="${cls('banner banner--avenue', onVice && 'banner--avenue-top', ready && 'is-ready')}" data-key="pell-avenue">${medal('high-heel', { size: 'md', tone: 'ember' })}
    <div><b>${open ? 'Pell Avenue' : "Pell Avenue · Roxie's word"}</b><span>${line}</span></div>
    <button class="${cls('btn btn--sm', ready ? 'btn--primary' : 'btn--ghost')}" type="button" data-act="roxie-visit"${away || busy ? ' disabled' : ''}>${icon('high-heel')}<span>Find Roxie</span></button></div>`;
}

const COUNT = (n) => COUNT_WORDS[n] || String(n);

export default {
  id: 'ops',
  title: 'Operations',
  /** #/ops/<unknown> shows the rackets from the top. */
  redirect(params) {
    return params[0] && !CATEGORIES_BY_ID[params[0]] ? '#/ops' : null;
  },
  enter() { centerTab = true; },
  /** On phones the racket tiles scroll sideways: keep the active one on screen after a deep link or a switch. */
  afterRender(root) {
    if (!centerTab) return;
    const strip = root.querySelector('.cats');
    const tab = strip?.querySelector('.cat.is-active');
    if (!strip || !tab) return;
    centerTab = false;
    if (strip.scrollWidth <= strip.clientWidth + 1) return;
    const sr = strip.getBoundingClientRect();
    const tr = tab.getBoundingClientRect();
    if (tr.left >= sr.left && tr.right <= sr.right) return;
    const left = strip.scrollLeft + (tr.left - sr.left) - (sr.width - tr.width) / 2;
    strip.scrollTo({ left: Math.max(0, left), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  },
  render({ view: v, now, params = [] }) {
    const state = liveState(now);
    const rankIndex = v.derived.rank.index;
    const phone = hasPhone(state);
    const cat = CATEGORIES_BY_ID[params[0]] ? params[0] : CATEGORIES_BY_ID[lastCat] ? lastCat : 'street';
    lastCat = cat;
    const slots = v.derived.hideout.opSlots;
    const ready = state.active.filter((r) => r.endsAt <= now + 500).length;

    // One tile per racket: open ones count their jobs, the rest name what opens them (a rank, a burner, or for Vice
    // Roxie's word, with the respect she wants).
    const tabs = CATEGORIES.map((c) => {
      const ops = OPS.filter((o) => o.cat === c.id);
      const open = ops.filter((o) => o.rank <= rankIndex).length;
      const needsPhone = !phone && byPhone(c.id);
      const shut = c.id === 'vice' && !viceOpen(state);
      const locked = !open || needsPhone || shut;
      const sub = shut
        ? `<span class="cat__need">${icon('padlock')}Roxie's word</span><span class="${cls('cat__roxie', roxieReady(state) && 'is-ready')}">${roxieReady(state) ? 'Find Roxie' : `Roxie · ${roxieCount(state)}<span class="cat__unit"> respect</span>`}</span>`
        : !open
        ? `<span class="cat__need">${icon('padlock')}<span class="sr-only">Opens at </span>${esc(rankTitle(Math.min(...ops.map((o) => o.rank))))}</span>`
        : needsPhone ? `<span class="cat__need">${icon('smartphone')}<span class="sr-only">Needs a </span>Burner</span>`
        : `<span class="cat__count">${open}/${ops.length} jobs<span class="sr-only"> open</span></span>`;
      return `<a class="${cls('cat', c.id === cat && 'is-active', locked && 'is-locked')}" href="#/ops/${c.id}" data-key="cat-${c.id}"${c.id === cat ? ' aria-current="page"' : ''}${shut ? ` title="${esc(VICE_LOCKED)}"` : ''}>
        ${medal(locked ? 'padlock' : c.icon, { size: 'sm' })}<span class="cat__text"><span class="cat__name">${esc(c.name)}</span>${sub}</span></a>`;
    }).join('');

    const c = CATEGORIES_BY_ID[cat];
    const jobs = OPS.filter((o) => o.cat === cat).map((op) => jobCard(op, v, state, now, rankIndex)).join('');

    // On the clock comes first: it is what moves all the time. Nothing running keeps a slim line in its place.
    const clockCard = state.active.length ? `
      <section class="panel panel--runs" id="on-the-clock" data-key="on-the-clock">
        ${sectionHead('On the clock', {
          ic: 'stopwatch',
          sub: `${state.active.length} of ${slots} slot${slots > 1 ? 's' : ''} in use`,
          // two or more ready: collect them in one go; every slot busy: point at the way to more of them (a bigger hideout)
          right: ready > 1 ? `<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect-all">${icon('coins-pile')}Collect all (${ready})</button>`
            : state.active.length >= slots ? `<a class="btn btn--ghost btn--sm" href="#/hideout/move">${icon('family-house')}More slots</a>` : ''
        })}
        <div class="runs runs--grid">${state.active.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runRow(r, v, now)).join('')}</div>
      </section>`
      : `<p class="clock-idle" id="on-the-clock" data-key="on-the-clock">${medal('stopwatch', { size: 'xs' })}<span><b>Nothing on the clock</b> — pick a job below</span></p>`;

    // The racket needs a burner: one line under the tiles says so (each card offers the way to the phone).
    const phoneNote = !phone && byPhone(cat) ? `<p class="cat-desc cat-desc--phone">${medal('smartphone', { size: 'xs' })}<span>Two-Tone and his friends only call a number they know. Get a burner and this work comes to you.</span></p>` : '';
    return `<div class="view view--ops">
      ${pageHead('Operations', {
        kicker: `${COUNT(CATEGORIES.length)} rackets. One city.`,
        ic: 'pistol-gun',
        sub: 'Every job pays, every job leaves a trail. Bring the right crew and vary your work.',
        right: slotsPill(state, slots)
      })}
      ${clockCard}
      ${nowRail(v, now)}
      ${blockers(v, state, now)}
      ${!phone ? burnerBanner() : ''}
      <nav class="cats" aria-label="Rackets" data-focus="operations">${tabs}</nav>
      <p class="cat-desc">${medal(c.icon, { size: 'xs' })}<span>${esc(c.desc)}</span></p>
      ${phoneNote}
      ${cat === 'vice' && !viceOpen(state) ? pellAvenue(v, state, now, { onVice: true }) : ''}
      <div class="jobs">${jobs}</div>
      ${cat === 'street' && rankIndex >= 1 ? pellAvenue(v, state, now) : ''}
    </div>`;
  }
};

/** The slots: a row of pips for a handful, a compact gauge for big hideouts. */
function slotsPill(state, slots) {
  const pips = slots <= 12
    ? `<span class="slots__pips">${Array.from({ length: slots }, (_, i) => `<i class="${i < state.active.length ? 'on' : ''}"></i>`).join('')}</span>`
    : `<span class="slots__meter" aria-hidden="true"><i style="width:${Math.min(100, (state.active.length / slots) * 100).toFixed(1)}%"></i></span>`;
  return `<div class="slots" title="Job slots: a bigger hideout runs more at once">${icon('stopwatch')}<span class="slots__word">Slots</span>${pips}<b>${state.active.length}/${slots}</b></div>`;
}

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
          ? '<a class="link" href="#/crew/recruit" data-modal-close>Find recruits</a>'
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
  // data-cats limits it to some rackets; without it every ready job is collected.
  'collect-all': (el) => act('/ops/collect-all', el.dataset.cats ? { cats: el.dataset.cats.split(',') } : {}, { btn: el }),
  'laylow-off': (el) => act('/heat/laylow', { on: false }, { btn: el, success: 'Back on the street.' }),
  'roxie-visit': (el) => act('/roxie/visit', {}, { btn: el })
});

