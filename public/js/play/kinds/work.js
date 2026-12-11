// Work It (PLAN §3.1, docs/plays/work.md): hands-on rounds that shove a running job's clock. Through the foundation's
// hooks (./index.js) this module draws:
//   - on each job row in On the clock (Ops and the Hideout): a red Work it button with the racket's medal icon and a
//     pip per round (red when spent, ember when ready now, dim when not yet); the row redraws when the round's window
//     closes, so the button never outlives it; while the next round waits for its mark or a gap, a "Round 2 · 0:41"
//     countdown chip instead (data-cd-on="run" redraws the row when it opens); once every round is spent, a
//     "Worked −0:24" chip when a round was played (nothing when every round was given up);
//   - a one-time coach mark on the first row that gets the button;
//   - the "Right now" rail card "Work the board · N rounds ready" when more than one job is on the clock, opening the
//     round the server would offer as Next job › (skins.js nextRound: the most time off);
//   - on the stage: the kicker ("Narcotics · Round 1 of 2") and the mini run bar, with a ghost where a PERFECT cuts to;
//     a round given up (Esc, the X) says so in a toast once the sheet is gone;
//   - after a round: the bar on the stage cuts back, and once the sheet closes the row's progress bar lunges forward
//     with a white-hot ghost while its countdown rolls down.
// The rules (marks, gaps, rounds) come from shared/play/skins.js, the very functions the server deals rounds with.
import { OPS_BY_ID } from '/shared/formulas.js';
import { workSkin, workRound, nextRound, lastWorkAt, roundShare, roundMsOf, spanClock, WORK } from '/shared/play/skins.js';
import { isLive } from '/shared/play/features.js';
import { esc, cls, clock, prefersReducedMotion } from '../../util.js';
import { icon, medal } from '../../ui.js';
import { serverNow, store } from '../../store.js';
import { startPlay } from '../start.js';

const COACH_KEY = 'rl.coach.work';
const opOf = (run) => (Object.hasOwn(OPS_BY_ID, run?.opId) ? OPS_BY_ID[run.opId] : { id: run?.opId, cat: 'street', name: 'Old business', icon: 'briefcase' });
const jailed = (v, now) => !!(v?.state?.jail && v.state.jail.until > now);
const storage = () => { try { return window.localStorage; } catch { return null; } };
const coachGone = () => storage()?.getItem(COACH_KEY) === '1';
/** The boss's play counters (s.plays.seen in the view): a round that would be a practice round is sized as one. */
const seenOf = (v) => v?.state?.plays?.seen || {};

/**
 * Where a job on the clock stands with its rounds, for this boss right now: the shared workRound plus the job's skin,
 * or null when Work It has nothing to say about it (not live, a finished job, a racket not open yet, no rounds).
 */
export function workInfo(run, v, now = serverNow()) {
  if (!isLive('work') || !run || run.endsAt <= now + 500) return null;
  const skin = workSkin(opOf(run), v?.state);
  if (!skin.on) return null;
  const w = workRound(run, now, lastWorkAt(v?.state?.active), seenOf(v));
  if (w.state === 'none') return null;
  return { ...w, skin };
}

/** True when this job has a round ready to play right now (the phone's On the clock widget shows a chip for it). */
export function roundReady(run, v, now = serverNow()) {
  return workInfo(run, v, now)?.state === 'ready' && !jailed(v, now);
}

/** Time the rounds have taken off a job so far (ms, ≥ 0): its planned length minus the one it has now. */
const worked = (run) => Math.max(0, (Number(run.planned) || 0) - (run.endsAt - run.startedAt));
/** Rounds of a job played to their end (PERFECT, GOOD or MISS); a round given up ('F') does not count. */
const played = (run) => (run.work?.done || []).filter((g) => g === 'P' || g === 'G' || g === 'M').length;
/** "−0:04": time taken off, rounded down to the second (never more than was taken). */
const cutClock = (ms) => spanClock(ms, { down: true });

/** A pip per round: spent (with how it went), ready now, or not yet. */
function pips(run, w) {
  const done = run.work?.done || [];
  let html = '';
  for (let i = 0; i < w.n; i++) {
    const tone = i < w.done ? `is-${{ P: 'perfect', G: 'good', M: 'miss', F: 'miss' }[done[i]] || 'spent'}` : i === w.done && w.state === 'ready' ? 'is-ready' : '';
    html += `<i class="${cls('wpip', tone)}"></i>`;
  }
  return `<span class="wpips" aria-label="${esc(`Round ${Math.min(w.done + 1, w.n)} of ${w.n}`)}">${html}</span>`;
}

/**
 * The jobs with a round ready now, the one to open first leading: the round the server would offer as Next job ›
 * (skins.js nextRound: the most time off, with the best round after it).
 */
function readyRuns(v, now) {
  if (jailed(v, now)) return [];
  const ready = (v?.state?.active || []).map((run) => ({ run, w: workInfo(run, v, now) })).filter((x) => x.w?.state === 'ready');
  const first = nextRound(ready.map((x) => x.run), now, lastWorkAt(v?.state?.active), { seen: seenOf(v) })?.run;
  return ready.sort((a, b) => (b.run === first) - (a.run === first));
}

/**
 * The row the one-time coach mark goes on: the first with a round ready in the pages' own order (On the clock on
 * Operations and the Hideout: soonest done first), so it sits on the top Work it button and never under the tab bar.
 */
function coachRun(v, now) {
  if (jailed(v, now)) return null;
  const rows = (v?.state?.active || []).slice().sort((a, b) => a.endsAt - b.endsAt);
  return rows.find((run) => workInfo(run, v, now)?.state === 'ready') || null;
}

function runExtras(run, v, now) {
  const w = workInfo(run, v, now);
  if (!w) return '';
  const spent = worked(run);
  if (w.state === 'done' || w.state === 'lapsed') {
    // Only a round played says Worked: a round given up (Esc, the X) took nothing off, and the row says nothing.
    if (!played(run)) return '';
    return `<span class="chip wchip wchip--done">${icon('checked-shield')}<span>${spent >= 500 ? `Worked −${esc(cutClock(spent))}` : 'Worked'}</span></span>`;
  }
  if (jailed(v, now)) return '';
  if (w.state === 'wait') {
    return `<span class="chip wchip">${icon('stopwatch')}<span>Round ${w.round} · <b data-cd="${w.at}" data-cd-fmt="clock" data-cd-on="run" data-cd-done="0:00">${esc(clock((w.at - now) / 1000))}</b></span></span>${pips(run, w)}`;
  }
  // Ready: the button, and on the first row on the page that gets one (until the first round), the coach mark. The
  // hidden countdown redraws the row the moment the round's window closes (data-cd-on="run"), so the button goes with it.
  const first = coachRun(v, now)?.runId === run.runId;
  const coach = first && !(v.state.stats?.rounds > 0) && !coachGone();
  return `<button class="${cls('btn btn--primary btn--sm wbtn', coach && 'is-coached', starting && 'is-held')}" type="button" data-act="work-it" data-run="${esc(run.runId)}" data-engine="${esc(w.skin.engine)}" aria-label="${esc(`Work it: ${w.skin.title}, round ${w.round} of ${w.n}`)}">${icon(w.skin.icon)}<span>Work it</span><i class="wbtn__cd" data-cd="${w.until + 1}" data-cd-on="run" hidden></i></button>${pips(run, w)}${coach
    ? `<button class="wcoach" type="button" data-act="work-coach" aria-label="Got it"><b>Work it:</b> do the job yourself and it finishes sooner.<i aria-hidden="true">✕</i></button>` : ''}`;
}

function railCards(v, now) {
  if (!isLive('work') || (v?.state?.active || []).length < 2) return [];
  const ready = readyRuns(v, now);
  if (!ready.length) return [];
  const { run, w } = ready[0];
  const n = ready.length;
  return [{
    key: 'work',
    ready: true,
    order: 1,
    html: `<div class="wcard">
      ${medal(w.skin.icon, { size: 'sm', tone: 'ember', extra: 'wcard__medal' })}
      <span class="wcard__text"><b class="wcard__title">Work the board</b><span class="wcard__sub">${n} round${n > 1 ? 's' : ''} ready</span><span class="wcard__job">${esc(opOf(run).name)} first</span></span>
      <button class="${cls('btn btn--primary btn--sm wcard__go', starting && 'is-held')}" type="button" data-act="work-it" data-run="${esc(run.runId)}" data-engine="${esc(w.skin.engine)}">${icon(w.skin.icon)}<span>Work it</span><span aria-hidden="true">›</span></button>
    </div>`
  }];
}

// ───────────────────────────── the stage ─────────────────────────────
const opened = new Map(); // play id → the job's endsAt when its stage opened (for the cut on the bar and the row)

/**
 * The mini run bar: the job from its start to where it ends now, the fill where it is, and a white-hot ghost over the
 * stretch a PERFECT round would cut ("PERFECT −0:04").
 */
function runBar(run, op, play, now) {
  const span = Math.max(1, run.endsAt - run.startedAt);
  const p = Math.max(0, Math.min(1, (now - run.startedAt) / span));
  const n = run.work?.n || 1;
  const shave = Math.min(WORK.shave, (Number(run.mods?.shave) || 0) + roundShare(n, 'PERFECT'));
  // Where a PERFECT played at a normal pace ends the job: never sooner than the round itself (on its engine, in its
  // look: Spark the Wires is one key, not two bags; a practice round with its demo and softer pace) and the clamp's
  // second.
  const soonest = now + roundMsOf(play.engine, play.skin?.art ?? play.params?.art, !!play.params?.practice) + WORK.floorMs;
  const perfectEnd = Math.min(run.endsAt, Math.max(soonest, Math.round(run.startedAt + run.planned * (1 - shave))));
  const g = Math.max(p, Math.min(1, (perfectEnd - run.startedAt) / span));
  const cut = run.endsAt - perfectEnd;
  return `<div class="wbar" data-wbar data-start="${run.startedAt}" data-end="${run.endsAt}" style="--g:${(g * 100).toFixed(2)}%">
    <div class="wbar__top">
      <span class="wbar__name">${medal(opOf(run).icon || 'stopwatch', { size: 'xs', extra: 'wbar__medal' })}<span>${esc(op.name)}</span></span>
      <span class="wbar__left">${icon('stopwatch')}<span data-cd="${run.endsAt}" data-cd-fmt="clock" data-cd-done="0:00" data-wbar-cd>${esc(clock((run.endsAt - now) / 1000))}</span></span>
    </div>
    <span class="wbar__track" data-prog="${run.startedAt}:${run.endsAt}"><i class="wbar__fill" style="width:${(p * 100).toFixed(2)}%"></i>${cut >= 500 ? `<i class="wbar__ghost"></i>` : ''}<i class="wbar__cut"></i></span>
    ${cut >= 500 ? `<span class="wbar__mark"><b>Perfect</b> −${esc(cutClock(cut))}</span>` : ''}
  </div>`;
}

function stage(play, v, now) {
  const run = (v?.state?.active || []).find((r) => r.runId === play.ref);
  const skin = play.skin && typeof play.skin === 'object' ? play.skin : {};
  const of = Number(play.meta?.of) || 0;
  const kicker = [skin.kicker, of > 1 ? `Round ${play.meta.round} of ${of}` : skin.kicker && 'Work it'].filter(Boolean).join(' · ') || 'Work it';
  const given = 'Round given up. The job runs on.';
  if (!run) return { kicker, given };
  opened.set(play.id, { runId: run.runId, startedAt: run.startedAt, endsAt: run.endsAt });
  return { kicker, given, bar: runBar(run, opOf(run), play, now) };
}

// ───────────────────────────── the result: the job's clock in the console ─────────────────────────────
/** Every word the job's clock shows after a round (test/work.test.js runs them through copyCheck). */
export const RESULT_UI = Object.freeze({
  left: 'Time left',
  cut: (pct) => `This job is ${pct}% shorter. It stops at ${Math.round(WORK.shave * 100)}%.`,
  capped: (pct) => `This job is ${pct}% shorter. That is as short as it gets.`,
  none: 'Nothing came off the clock this round.'
});

/** A pip per round of the job, as the row shows them: PERFECT, GOOD, MISS (or given up), or not yet. */
function roundPips(run) {
  const done = run.work?.done || [];
  const n = Math.max(done.length, Number(run.work?.n) || 0);
  const tone = (g) => ({ P: 'is-perfect', G: 'is-good', M: 'is-miss', F: 'is-miss' })[g] || '';
  return `<span class="wpips" aria-hidden="true">${Array.from({ length: n }, (_, i) => `<i class="${cls('wpip', tone(done[i]))}"></i>`).join('')}</span>`;
}

/**
 * The job's clock after a round, for the stage's result console (under what the round did, over the next step): the
 * job and "Time left", the time it had struck through beside the time it has now (the big figure rolls from the one to
 * the other once the stamp has landed, then ticks), how much of its planned time working it has taken off so far as a
 * bar toward the 20% stop, and a pip per round. `run`: the job as the view has it now; `from`/`to`: its end before and
 * after the round. → HTML, or '' for a job that is off the books.
 */
export function resultCardHtml(run, { from, to, now }) {
  if (!run || !Number.isFinite(from) || !Number.isFinite(to)) return '';
  const op = opOf(run);
  const cut = to < from - 499;
  const share = Math.max(0, Math.min(WORK.shave, worked(run) / Math.max(1, Number(run.planned) || 0)));
  const pct = Math.round(share * 100);
  const capped = share >= WORK.shave - 0.005;
  const note = capped ? RESULT_UI.capped(pct) : pct > 0 ? RESULT_UI.cut(pct) : RESULT_UI.none;
  const was = clock((from - now) / 1000);
  return `<div class="${cls('wclock', cut && 'is-down')}" role="group" aria-label="${esc(`${op.name}: ${RESULT_UI.left} ${clock((to - now) / 1000)}`)}">
    <span class="wclock__k">${icon(op.icon || 'stopwatch')}<span class="wclock__job">${esc(op.name)}</span><span aria-hidden="true">·</span><span>${esc(RESULT_UI.left)}</span></span>
    <span class="wclock__row">
      ${cut ? `<s class="wclock__was" data-cd="${from}" data-cd-fmt="clock" data-cd-done="0:00">${was}</s><svg class="wclock__to" viewBox="0 0 22 12" aria-hidden="true"><path d="M1 6h18M14 1l5 5-5 5"/></svg>` : ''}
      <b class="wclock__now" data-wclock-now${cut ? '' : ` data-cd="${to}" data-cd-fmt="clock" data-cd-done="0:00"`}>${cut ? was : clock((to - now) / 1000)}</b>
    </span>
    ${pct > 0 ? `<span class="wclock__meter" style="--cut:${(share / WORK.shave).toFixed(3)}" aria-hidden="true"><i></i></span>` : ''}
    <span class="wclock__foot">${roundPips(run)}<small class="wclock__note">${esc(note)}</small></span>
  </div>`;
}

/**
 * Sizes the job's clock to the console it went into: whole when everything in the console fits the height it had
 * before the card (`room`), else tight (no bar, no note), then tighter (the clock alone, on one line), else not at all.
 * The card never grows the sheet (a desk's console is as tall as its pad) nor pushes the buttons out of an upright
 * phone's. → whether the card stayed.
 */
export function fitClock(after, card, room) {
  if (!after || !card) return false;
  const cs = getComputedStyle(after);
  const gap = parseFloat(cs.rowGap) || 0;
  const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
  const need = () => {
    const kids = [...after.children].filter((el) => el.offsetHeight > 0);
    return kids.reduce((h, el) => h + el.offsetHeight, 0) + gap * Math.max(0, kids.length - 1) + pad;
  };
  for (const step of ['', 'is-tight', 'is-tighter']) {
    if (step) card.classList.add(step);
    if (need() <= room + 1) return true;
  }
  card.remove();
  return false;
}

/**
 * Puts the job's clock into the result's console, when the stage stays open with a next step (Next job ›, Done): a
 * round with none closes the sheet a moment after the stamp, and its console goes dark under the chips. The big
 * figure rolls down once the stamp has landed, then ticks with the job.
 */
function showClock(report, was) {
  const after = document.querySelector('.modal--stage .stage__result:not([hidden]) .stage__after');
  const actions = after?.querySelector('.stage__actions');
  if (!actions || report.refused) return;
  const to = Number(report.run?.endsAt);
  const run = (store.view?.state?.active || []).find((r) => r.runId === was.runId);
  const now = serverNow();
  const html = resultCardHtml(run, { from: was.endsAt, to, now });
  if (!html) return;
  const room = after.clientHeight; // the console as it stands: the card takes no more than that
  actions.insertAdjacentHTML('beforebegin', html);
  if (!fitClock(after, after.querySelector('.wclock'), room)) return;
  const big = after.querySelector('[data-wclock-now]');
  if (!big || big.hasAttribute('data-cd')) return;
  const land = () => {
    if (!big.isConnected) return;
    big.setAttribute('data-cd', String(to));
    big.setAttribute('data-cd-fmt', 'clock');
    big.setAttribute('data-cd-done', '0:00');
    big.textContent = clock((to - serverNow()) / 1000);
    big.closest('.wclock')?.classList.add('is-landed');
  };
  if (prefersReducedMotion() || document.querySelector('.modal--stage.is-reduced')) land();
  else {
    setTimeout(() => {
      if (!big.isConnected) return;
      roll(big, was.endsAt, to);
      setTimeout(land, 440);
    }, 650);
  }
}

// ───────────────────────────── the cut: on the stage, then on the row ─────────────────────────────
const lunges = new Map(); // runId → { startedAt, from, to }: rows to lunge once the stage is gone

/** After the stamp: the stage's bar cuts back to the job's new end, the console shows the job's clock, and the row is told to lunge later. */
let listening = false;
function onReport(report) {
  // The rows lunge once the last stage is gone and the page behind it has been drawn again (main.js draws on the same
  // signal). stage.js is loaded by now (it is the one calling); it is imported here rather than at the top so this
  // file closes no import cycle, whichever module loads it first (the phone's widget does too).
  if (!listening) {
    listening = true;
    import('../stage.js').then(({ onStageClosed }) => onStageClosed(() => setTimeout(lungeRows, 40))).catch(() => { listening = false; });
  }
  const was = opened.get(report.id);
  opened.delete(report.id);
  const to = Number(report.run?.endsAt);
  if (was && Number.isFinite(to)) showClock(report, was);
  if (!was || !Number.isFinite(to) || to >= was.endsAt) return false;
  const prev = lunges.get(was.runId);
  lunges.set(was.runId, { startedAt: was.startedAt, from: prev ? prev.from : was.endsAt, to });
  const bar = document.querySelector('.modal--stage [data-wbar]');
  if (bar) {
    const span = Math.max(1, was.endsAt - was.startedAt);
    bar.style.setProperty('--cut', `${(Math.max(0, Math.min(1, (to - was.startedAt) / span)) * 100).toFixed(2)}%`);
    bar.classList.add('is-cut');
    const cd = bar.querySelector('[data-wbar-cd]');
    if (cd) {
      cd.setAttribute('data-cd', String(to));
      roll(cd, was.endsAt, to);
    }
  }
  return false;
}

/** Rolls a countdown's digits from one end time down to another (400 ms), unless motion is reduced. */
function roll(el, from, to) {
  const now = serverNow();
  const a = Math.max(0, from - now);
  const b = Math.max(0, to - now);
  el.classList.remove('is-rolling');
  void el.offsetWidth;
  el.classList.add('is-rolling');
  setTimeout(() => el.classList.remove('is-rolling'), 700);
  if (prefersReducedMotion()) {
    el.textContent = clock(b / 1000);
    return;
  }
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 420);
    const e = 1 - (1 - k) ** 3;
    el.textContent = clock((a + (b - a) * e - (serverNow() - now)) / 1000);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** The rows of the jobs a round just cut: the bar lunges to where the job is now, with a white-hot ghost (400 ms). */
function lungeRows() {
  if (!lunges.size) return;
  const now = serverNow();
  for (const [runId, l] of lunges) {
    for (const row of document.querySelectorAll(`[data-key="run-${CSS.escape(runId)}"]`)) {
      const bar = row.querySelector('.bar--run');
      const fill = bar?.firstElementChild;
      if (bar && fill) {
        const pFrom = Math.max(0, Math.min(1, (now - l.startedAt) / Math.max(1, l.from - l.startedAt)));
        const pTo = Math.max(0, Math.min(1, (now - l.startedAt) / Math.max(1, l.to - l.startedAt)));
        const ghost = document.createElement('b');
        ghost.className = 'wlunge';
        ghost.style.left = `${(pFrom * 100).toFixed(2)}%`;
        ghost.style.width = `${(Math.max(0, pTo - pFrom) * 100).toFixed(2)}%`;
        bar.appendChild(ghost);
        setTimeout(() => ghost.remove(), 900);
        if (!prefersReducedMotion()) {
          fill.style.transition = 'none';
          fill.style.width = `${(pFrom * 100).toFixed(2)}%`;
          void fill.offsetWidth;
          fill.style.transition = 'width .4s cubic-bezier(.16, 1, .3, 1)';
          fill.style.width = `${(pTo * 100).toFixed(2)}%`;
          setTimeout(() => { fill.style.transition = ''; }, 450);
        }
        row.classList.remove('is-worked');
        void row.offsetWidth;
        row.classList.add('is-worked');
        setTimeout(() => row.classList.remove('is-worked'), 1200);
      }
      const cd = row.querySelector('.run__time [data-cd]');
      if (cd) roll(cd, l.from, l.to);
    }
  }
  lunges.clear();
}

// One start at a time: while a round is being dealt, every other Work it button holds still (a second start would only be
// refused inside the gap, or forfeit the first).
let starting = null;
function holdButtons(on) {
  for (const b of document.querySelectorAll('.wbtn, .wcard__go')) b.classList.toggle('is-held', on);
}

export default {
  kind: 'work',
  runExtras,
  railCards,
  blockerExtras: () => '',
  pocketPill: () => '',
  outcomeExtra: () => null,
  stage,
  onReport,
  stamps: {},
  actions: {
    'work-it': (el) => {
      if (starting) return starting;
      storage()?.setItem(COACH_KEY, '1');
      holdButtons(true);
      el.classList.remove('is-held');
      starting = startPlay('work', el.dataset.run, { btn: el, engine: el.dataset.engine }).finally(() => {
        starting = null;
        holdButtons(false);
      });
      return starting;
    },
    'work-coach': (el) => {
      storage()?.setItem(COACH_KEY, '1');
      el.closest('.run')?.querySelector('.wbtn')?.classList.remove('is-coached');
      el.remove();
    }
  }
};
