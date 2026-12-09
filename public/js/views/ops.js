// Operations: category tabs, job cards with live risk, the crew assignment sheet with a live preview,
// running jobs with countdowns, collect / collect all.
import { GAME, OPS, ROLES, CATEGORIES } from '/shared/data.js';
import {
  OPS_BY_ID, CATEGORIES_BY_ID, opPreview, validateOp, opCrewSlots, crewStatus, crewQuality, crewPassive, rankTitle
} from '/shared/formulas.js';
import { formatMoney, formatDuration, formatPercent } from '/shared/format.js';
import { esc, cls } from '../util.js';
import { icon, medal, portrait, riskMeter, riskBand, pageHead, sectionHead, openModal, chip, toast } from '../ui.js';
import { store, serverNow, liveState, subscribe } from '../store.js';
import { act, registerActions } from '../actions.js';
import { morph } from '../morph.js';
import { runRow, nameHtml } from './common.js';

let lastCat = 'street';

// ───────────────────────────── crew suggestion ─────────────────────────────
const idleWorkers = (state, now) => state.crew.filter((m) => crewStatus(m, now) === 'idle' && !ROLES[m.role]?.onRetainer);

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

function jobCard(op, v, state, now, rankIndex) {
  const locked = rankIndex < op.rank;
  const cat = CATEGORIES_BY_ID[op.cat];
  if (locked) {
    return `<article class="job is-locked" data-key="job-${op.id}">
      <div class="job__head">${medal(op.icon, { size: 'lg', extra: 'medal--locked' })}<div class="job__title"><h3>${esc(op.name)}</h3><span class="job__cat">${esc(cat.name)}</span></div></div>
      <p class="job__desc">${esc(op.desc)}</p>
      <div class="job__stats job__stats--locked">
        <div class="jstat"><span>Payout</span><b>${esc(formatMoney(op.pay[0]))}–${esc(formatMoney(op.pay[1]))}</b></div>
        <div class="jstat"><span>Time</span><b>${esc(formatDuration(op.time))}</b></div>
      </div>
      <div class="job__lock">${icon('padlock')}<span>Requires <b>${esc(rankTitle(op.rank))}</b></span></div>
    </article>`;
  }
  const crew = suggestCrew(state, op, now);
  const p = opPreview(state, op, crew, now);
  const err = validateOp(state, op, crew, now);
  const cashOnly = err === 'Not enough cash.';
  const missing = err && err.startsWith('Missing crew');
  const runs = p.patternRuns;
  const hot = runs > GAME.patternGraceRuns;
  const warn = runs >= GAME.patternGraceRuns;
  const buffs = p.buffIds.length ? state.buffs.filter((b) => p.buffIds.includes(b.id)) : [];
  let action;
  if (!err || cashOnly) {
    action = `<button class="btn btn--primary btn--block" type="button" data-act="plan" data-op="${op.id}" data-cost="${op.cost}">${icon('pistol-gun')}Plan the job</button>`;
  } else if (missing) {
    const role = Object.keys(op.crew).find((r) => idleWorkers(state, now).filter((m) => m.role === r).length < op.crew[r]);
    const hasAny = state.crew.some((m) => m.role === role);
    action = hasAny
      ? `<button class="btn btn--ghost btn--block" type="button" disabled>${icon('stopwatch')}Crew busy</button>`
      : `<a class="btn btn--ghost btn--block" href="#/crew/recruit">${icon('team-upgrade')}Hire ${esc(ROLES[role]?.name || 'crew')}</a>`;
  } else {
    action = `<button class="btn btn--primary btn--block" type="button" disabled>${icon('padlock')}Plan the job</button>`;
  }
  return `<article class="${cls('job', hot && 'is-hot')}" data-key="job-${op.id}">
    <div class="job__head">${medal(op.icon, { size: 'lg' })}<div class="job__title"><h3>${esc(op.name)}</h3><span class="job__cat">${esc(cat.name)}${op.rank ? ` · ${esc(rankTitle(op.rank))}` : ''}</span></div>
      ${warn ? `<span class="${cls('flag', hot && 'flag--hot')}" title="Repeating the same job makes you predictable">${icon('eye-target')}${hot ? 'Predictable' : 'Noticed'}</span>` : ''}</div>
    <p class="job__desc">${esc(op.desc)}</p>
    <div class="job__stats">
      <div class="jstat"><span>Cost</span><b class="${cls(op.cost === 0 && 'free')}" ${op.cost ? `data-cost="${op.cost}"` : ''}>${op.cost ? esc(formatMoney(op.cost)) : 'Free'}</b></div>
      <div class="jstat"><span>Time</span><b>${esc(formatDuration(p.time))}</b></div>
      <div class="jstat jstat--pay"><span>Payout</span><b>${esc(formatMoney(p.payMin))}–${esc(formatMoney(p.payMax))}</b></div>
      <div class="jstat"><span>Heat</span><b class="heatval">+${op.heat}</b></div>
    </div>
    <div class="job__risk"><span class="job__label">Bust risk${crew.length ? ' <em>with your best crew</em>' : ''}</span>${riskMeter(p.risk)}</div>
    <div class="job__crew">${crewChips(op, state, now) || '<span class="need need--opt">No crew needed</span>'}</div>
    ${buffs.length ? `<div class="job__buffs">${buffs.map((b) => chip(`${b.label}: +${Math.round(b.value * 100)}%`, { icon: 'swap-bag', tone: 'bone' })).join('')}</div>` : ''}
    <footer class="job__foot">${action}${err && !cashOnly && !missing ? `<p class="job__why">${esc(err)}</p>` : ''}</footer>
  </article>`;
}

function blockers(v, state, now) {
  const out = [];
  if (state.jail && state.jail.until > now) {
    out.push(`<div class="banner banner--bad">${medal('handcuffs', { size: 'md', tone: 'ember' })}<div><b>You are sitting in County.</b><span>No new jobs until you walk out in <span data-cd="${state.jail.until}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>. Finished jobs can still be collected.</span></div>
      <button class="btn btn--primary btn--sm" type="button" data-act="bail-prompt">${icon('padlock-open')}Post bail</button></div>`);
  }
  if (state.layLowUntil && state.layLowUntil > now) {
    out.push(`<div class="banner">${medal('shadow-follower', { size: 'md' })}<div><b>Laying low.</b><span>Heat cools ${GAME.layLowDecayMult === 3 ? 'three' : GAME.layLowDecayMult} times faster. Back on the street in <span data-cd="${state.layLowUntil}" data-cd-fmt="clock" data-cd-on="refresh" data-cd-done="a moment">…</span>.</span></div>
      <button class="btn btn--ghost btn--sm" type="button" data-act="laylow-off">End it early</button></div>`);
  }
  const heat = state.heat || 0;
  const layingLow = state.layLowUntil && state.layLowUntil > now;
  if (heat >= 50 && heat < GAME.raidHeat && !layingLow) {
    const mult = (0.5 + heat / 40).toFixed(1);
    out.push(`<div class="banner">${medal('flame', { size: 'md', tone: 'ember' })}<div><b>The street is hot.</b><span>Your heat multiplies every job's bust risk (×${mult} right now). Cool off before the big scores.</span></div>
      <a class="btn btn--ghost btn--sm" href="#/market">${icon('flame')}Heat tools</a></div>`);
  }
  if (heat >= GAME.raidHeat) {
    out.push(`<div class="banner banner--bad banner--pulse">${medal('siren', { size: 'md', tone: 'ember' })}<div><b>Federal heat.</b><span>Starting any job now has a ${Math.round(GAME.raidChance * 100)}% chance of a federal raid. Lay low or grease the precinct first.</span></div>
      <a class="btn btn--ghost btn--sm" href="#/market">${icon('flame')}Heat tools</a></div>`);
  }
  return out.join('');
}

export default {
  id: 'ops',
  title: 'Operations',
  render({ view: v, now, params }) {
    const state = liveState(now);
    const rankIndex = v.derived.rank.index;
    const cat = CATEGORIES_BY_ID[params[0]] ? params[0] : lastCat;
    lastCat = cat;
    const slots = v.derived.hideout.opSlots;
    const ready = state.active.filter((r) => r.endsAt <= now + 500).length;

    const tabs = CATEGORIES.map((c) => {
      const ops = OPS.filter((o) => o.cat === c.id);
      const open = ops.filter((o) => o.rank <= rankIndex).length;
      return `<a class="${cls('cat', c.id === cat && 'is-active', !open && 'is-locked')}" href="#/ops/${c.id}" data-key="cat-${c.id}"${c.id === cat ? ' aria-current="page"' : ''}>
        ${medal(open ? c.icon : 'padlock', { size: 'sm' })}<span class="cat__name">${esc(c.name)}</span><span class="cat__count">${open}/${ops.length}</span></a>`;
    }).join('');

    const c = CATEGORIES_BY_ID[cat];
    const jobs = OPS.filter((o) => o.cat === cat).map((op) => jobCard(op, v, state, now, rankIndex)).join('');

    const running = state.active.length ? `
      <section class="panel panel--runs">
        ${sectionHead('On the clock', {
          ic: 'stopwatch',
          sub: `${state.active.length} of ${slots} slot${slots > 1 ? 's' : ''} in use`,
          right: ready > 1 ? `<button class="btn btn--primary btn--sm btn--glow" type="button" data-act="collect-all">${icon('coins-pile')}Collect all (${ready})</button>` : ''
        })}
        <div class="runs runs--grid">${state.active.slice().sort((a, b) => a.endsAt - b.endsAt).map((r) => runRow(r, v, now)).join('')}</div>
      </section>` : '';

    const slotPips = Array.from({ length: slots }, (_, i) => `<i class="${i < state.active.length ? 'on' : ''}"></i>`).join('');
    return `<div class="view view--ops">
      ${pageHead('Operations', {
        kicker: 'Five rackets. One city.',
        ic: 'pistol-gun',
        sub: 'Every job pays, every job leaves a trail. Bring the right crew and vary your work.',
        right: `<div class="slots" title="Operation slots">${icon('stopwatch')}<span>Slots</span><span class="slots__pips">${slotPips}</span><b>${state.active.length}/${slots}</b></div>`
      })}
      ${blockers(v, state, now)}
      ${running}
      <nav class="cats" aria-label="Rackets" data-focus="operations">${tabs}</nav>
      <p class="cat-desc">${medal(c.icon, { size: 'xs' })}<span>${esc(c.desc)}</span></p>
      <div class="jobs">${jobs}</div>
    </div>`;
  }
};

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
  const dPay = (a.payMult - b.payMult) * 100;
  const dTime = a.time - b.time;
  const fx = [];
  if (Math.abs(dRisk) >= 0.05) fx.push(`<span class="${cls('fxs', dRisk < 0 ? 'good' : 'bad')}">${dRisk < 0 ? '−' : '+'}${Math.abs(dRisk).toFixed(1)}% risk</span>`);
  if (Math.abs(dPay) >= 0.5) fx.push(`<span class="fxs good">+${dPay.toFixed(0)}% pay</span>`);
  if (dTime <= -1) fx.push(`<span class="fxs good">−${formatDuration(-dTime)}</span>`);
  if (r.effects?.botch && op) fx.push('<span class="fxs">steadier</span>');
  return `<li data-key="cr-${esc(m.id)}">
    <button class="${cls('pick', on && 'is-on', need && 'is-need')}" type="button" data-pick="${esc(m.id)}" aria-pressed="${on}">
      ${portrait({ seed: m.seed, gender: m.gender, role: m.role }, { size: 56, slot: 'pick' })}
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
    for (const b of state.buffs.filter((x) => p.buffIds.includes(x.id))) notes.push(`<div class="note note--good">${icon('swap-bag')}<span><b>${esc(b.label)}</b>: +${Math.round(b.value * 100)}% payout on this job.</span></div>`);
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
        <div><dt>Payout</dt><dd>${esc(formatMoney(p.payMin))}–${esc(formatMoney(p.payMax))}</dd></div>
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

function openPlanner(opId) {
  const op = OPS_BY_ID[opId];
  if (!op) return;
  const now0 = serverNow();
  let state = liveState(now0);
  let picked = suggestCrew(state, op, now0);
  const cat = CATEGORIES_BY_ID[op.cat];

  const m = openModal({
    kind: 'sheet',
    label: `Plan: ${op.name}`,
    extra: 'modal--plan',
    focus: '[data-start]',
    html: `
      <header class="plan__head">
        ${medal(op.icon, { size: 'lg' })}
        <div><span class="kicker">${esc(cat.name)} · Plan the job</span><h2>${esc(op.name)}</h2><p class="plan__desc">${esc(op.desc)}</p></div>
      </header>
      <div class="plan__body">
        <section class="plan__crew">
          <div class="plan__crewhead"><span class="pv__label">${icon('meeple-group')}Who goes</span><button class="link" type="button" data-auto>${icon('rolling-dices')}Best crew</button></div>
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
    const away = state.crew.filter((x) => !idle.includes(x) && !ROLES[x.role]?.onRetainer);
    const required = Object.entries(op.crew);
    const reqLine = required.length
      ? `<p class="plan__req">Needs: ${required.map(([r, n]) => `<span class="${cls('need', idle.filter((x) => x.role === r && picked.includes(x.id)).length >= n ? 'need--ok' : 'need--miss')}">${icon(ROLES[r].icon)}<span>${n > 1 ? `${n}× ` : ''}${esc(ROLES[r].name)}</span></span>`).join('')}</p>`
      : '';
    morph(crewHost, `${reqLine}
      ${idle.length ? `<ul class="picks">${idle.map((x) => crewRow(x, picked, required, state, op, now)).join('')}</ul>`
        : `<p class="muted pad">${state.crew.length ? 'Nobody is free right now.' : 'You work alone for now. Hire a crew to lower the risk and raise the take.'} <a class="link" href="#/crew/recruit" data-modal-close>Recruit</a></p>`}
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
        }
      }
    }
  });
  const unsub = subscribe(() => { if (m.open) draw(); });
  m.closed.then(unsub);
  draw();
}

// ───────────────────────────── actions ─────────────────────────────
registerActions({
  plan: (el) => openPlanner(el.dataset.op),
  collect: (el) => act('/ops/collect', { runId: el.dataset.run }, { btn: el }),
  'collect-all': (el) => act('/ops/collect-all', {}, { btn: el }),
  'laylow-off': (el) => act('/heat/laylow', { on: false }, { btn: el, success: 'Back on the street.' })
});

