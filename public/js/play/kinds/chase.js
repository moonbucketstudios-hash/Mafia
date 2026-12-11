// The Getaway (PLAN §3.4, docs/plays/chase.md): a bust turned into a chase, from the operation report.
//
// SIRENS: a chaseable bust's report (outcome.chase) shows the SIRENS panel where the BUSTED stamp would be: red and
// cold-white light bars sweeping its top edge, the job, a 30 s fuse ring, Floor it and Hands up. A 'sting' when it
// opens and a 'buzz' pulse while it waits. Hands up, closing the report, or the fuse running out is today's bust (the
// BUSTED stamp lands in its place). Floor it starts the chase (POST /api/play/start { kind: 'chase', ref }), which the
// director opens as the stage (engines/junction.js) on top of the report. When the chase is over the report shows
// how it went (GOT AWAY, WINGED or BOXED IN, with what it changed), and its buttons come back.
//
// A chase still on offer after a reload has a card on the "Right now" rail with the same two buttons.
//
// Once the chase has landed and the boss is still in County (boxed in, winged, or hands up), Do Your Time's row comes
// into the report (kinds/yard.js reportRow), so the call is one tap away.
//
// The page never guesses a result. When the stage closes without the server's report (closed mid-round, or the
// finish's answer was lost on the way back), or Floor it gets no answer, it asks the server (GET /api/state) and reads
// what happened from the chase's own log line ("Got away after …", "Winged after …", "Boxed in after …"); a chase
// still pending goes back to waiting, one started whose answer was lost is put down (BOXED IN, as the server would
// expire it). When it still cannot tell, the report says so ("No word") instead of a grade.
import { OPS_BY_ID, bailCost } from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock, sleep } from '../../util.js';
import { icon, onModalClosed } from '../../ui.js';
import { get, post } from '../../api.js';
import { act, refreshAfterError } from '../../actions.js';
import { setView, serverNow, store } from '../../store.js';
import { sfx } from '../../sfx.js';
import { stampHtml } from '../../outcome.js';
import { fuseRing } from '../rail.js';
import { startPlay } from '../start.js';
import { reportRow, fitReport, sentenceCard } from './yard.js';

const PULSE_MS = 1100; // the buzz while SIRENS waits (the sound itself will not repeat inside a second)…
const PULSES = 4; // … four times, then the bars carry on in silence (30 s of buzzing wears on a phone speaker)
const CHECK_FOR = 20_000; // ms the page keeps asking the server how a chase ended before it says it has no word
const CLOCK_AT = 450; // ms after the stamp's result: County's clock starts rolling on the stage (kinds/yard.js sentenceCard)…
const BEAT_MS = 2300; // … and the stage closes on the report once it has landed and been read

/** Every word the kind shows (test/chase.test.js runs them through the copy check). */
export const COPY = Object.freeze({
  sirens: 'Sirens',
  kicker: 'Cruisers behind you',
  sub: 'Two cruisers on your tail after {op}.',
  subTutorial: 'Two cruisers on your tail after {op}. First time: the corners come slower.',
  odds: 'Three clean corners and the bust mostly goes away. Get boxed in and running costs you more.',
  run: 'Floor it',
  up: 'Hands up',
  railTitle: 'Sirens behind you',
  railSub: 'Run, or put your hands up',
  stageHint: 'Swipe away from the lights',
  was: 'Before the chase',
  gone: 'You ran out of road.',
  busted: 'Busted',
  freed: 'Back on the street: {names}',
  wounds: 'Lick your wounds', // the report's own last button on a bust (outcome.js)…
  drive: 'Back to work', // … and what it says once the chase put you back on the street (nextLabel)
  bail: 'Post bail {cost}',
  walked: 'Walked free',
  froze: 'You froze at every corner. In a real chase, that is Boxed in.', // the tutorial, run with no swipe at all
  route: 'The corners',
  // What happened at each corner, as the stage called it there (engines/junction.js COPY.marks says the same words)
  marks: Object.freeze({ clean: 'Clean', early: 'Too soon', late: 'Too slow', blocked: 'Into the lights', hesitated: 'Froze' }),
  checking: 'Asking around',
  noword: 'No word from the street. Check your sheet.',
  refresh: 'Refresh'
});
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

/** The pending chase in the view (not started, fuse still burning), or null. */
function pending(v, now = serverNow()) {
  const c = v?.state?.plays?.chase;
  return c && typeof c.id === 'string' && !c.started && Number(c.until) > now ? c : null;
}

/** Open SIRENS panels, by chase id: { panel, modal, box, state: 'waiting' | 'running' | 'done' }. */
const panels = new Map();
let watching = false;

/** A chip of what the chase changed. `free`: the boss walked (GOT AWAY with no time left): the jail chip says so. */
function chip(k, v, { free = false } = {}) {
  const n = Number(v) || 0;
  if (!n) return '';
  // Whole seconds rounded up, as the stage's chip, the jail clock and the log count them (a 15.25 s penalty is +0:16
  // everywhere, never +0:15 here and 16s in the log).
  const span = (ms) => clock(Math.abs(ms) / 1000);
  const map = {
    cash: ['money-stack', formatMoney(n, { sign: true }), n > 0],
    jail: free && n < 0 ? ['padlock-open', COPY.walked, true] : ['handcuffs', `${n < 0 ? '−' : '+'}${span(n)} in County`, n < 0],
    heat: ['flame', `${n > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(n)))} heat`, n < 0],
    respect: ['star-medal', `${n > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(n)))} respect`, n > 0]
  };
  const e = map[k];
  return e ? `<span class="${cls('chase-fx', e[2] ? 'is-good' : 'is-bad', k === 'cash' && n > 0 && 'is-cash')}">${icon(e[0])}<span>${esc(e[1])}</span></span>` : '';
}

function sirensHtml(o, c) {
  const op = OPS_BY_ID[o.opId]?.name || 'the job';
  const start = Number(c.at) || serverNow();
  return `<div class="sirens is-waiting" data-sirens="${esc(c.id)}" role="group" aria-label="${esc(COPY.sirens)}">
    <div class="sirens__bars" aria-hidden="true"><i class="sirens__bar sirens__bar--r"></i><i class="sirens__bar sirens__bar--w"></i></div>
    <div class="sirens__top">
      ${fuseRing(start, c.until, icon('police-car'), { size: 62, extra: 'sirens__fuse' })}
      <div class="sirens__words">
        <span class="sirens__kicker">${esc(COPY.kicker)}</span>
        <b class="sirens__word">${esc(COPY.sirens)}</b>
        <span class="sirens__sub">${esc(fill(c.tutorial ? COPY.subTutorial : COPY.sub, { op }))}</span>
      </div>
    </div>
    <p class="sirens__odds">${esc(COPY.odds)}</p>
    <div class="sirens__acts">
      <button class="btn btn--primary btn--glow" type="button" data-chase-run>${icon('race-car')}${esc(COPY.run)}</button>
      <button class="btn btn--ghost" type="button" data-chase-up>${icon('handcuffs')}${esc(COPY.up)}</button>
    </div>
    <p class="sirens__check" role="status">${esc(COPY.checking)}<i>…</i></p>
  </div>`;
}

/**
 * The report's own last button once the chase is in: "Back to work" only when the run put the boss back on the street.
 * A boss still in County (boxed in, or winged short of the door) keeps the bust's "Lick your wounds" next to Post bail.
 */
export function nextLabel(grade, free) {
  return free && (grade === 'GOT_AWAY' || grade === 'WINGED') ? COPY.drive : COPY.wounds;
}

/**
 * The report after the chase (or after Hands up): its stamp, what it changed, who walked. `free`: the boss is out of
 * County now (a GOT AWAY that left no time to serve), so the jail chip says Walked free rather than a cut.
 */
export function resultHtml(rep, { free = false } = {}) {
  const grade = rep?.grade || 'BOXED_IN';
  if (grade === 'HANDS_UP') return `<div class="sirens__done">${stampHtml('busted', COPY.busted)}</div>`;
  if (grade === 'NOWORD') {
    return `<div class="sirens__done">${stampHtml('NOWORD')}<p class="sirens__noword">${esc(COPY.noword)}</p>
      <button class="btn btn--ghost btn--sm" type="button" data-act="net-retry">${icon('radio-tower')}${esc(COPY.refresh)}</button></div>`;
  }
  const fx = (rep?.effects || []).map((e) => chip(e.k, e.v, { free: free && grade === 'GOT_AWAY' })).join('');
  const freed = Array.isArray(rep?.freed) && rep.freed.length ? `<p class="sirens__freed">${icon('shaking-hands')}<span>${esc(fill(COPY.freed, { names: rep.freed.map((f) => f.name).join(', ') }))}</span></p>` : '';
  return `<div class="sirens__done">${stampHtml(grade)}${fx ? `<div class="chase-fxs">${fx}</div>` : ''}${freed}</div>`;
}

/**
 * The corners as this chase ran them, for the stage's beat after the last one: each street sign and what happened
 * there ("Clean", "Into the lights"), so a run that ended boxed in shows where it went wrong. '' without marks.
 */
export function routeHtml(play, marks) {
  if (!Array.isArray(marks) || !marks.length) return '';
  const corners = Array.isArray(play?.params?.junctions) ? play.params.junctions : [];
  return `<ol class="chase-route" aria-label="${esc(COPY.route)}">${marks.map((m, i) => `<li class="${cls('chase-route__c', m === 'clean' ? 'is-clean' : 'is-crash')}">
      <i>${i + 1}</i><span>${esc(corners[i]?.sign || '')}</span><b>${esc(COPY.marks[m] || m)}</b></li>`).join('')}</ol>`;
}

/** The chase is over: its result stands where SIRENS was, the report's own lines are marked as the bust's, buttons back. */
function land(id, rep, { sound = '' } = {}) {
  const p = panels.get(id);
  if (!p || p.state === 'done') return;
  p.state = 'done';
  clearInterval(p.pulse);
  clearTimeout(p.fuse);
  panels.delete(id);
  underStage(p, false);
  if (!p.modal.open) return;
  p.box.classList.remove('is-waiting', 'is-running', 'is-checking');
  p.box.classList.add('is-done', `is-${String(rep?.grade || 'BOXED_IN').toLowerCase().replace('_', '-')}`);
  const free = !(store.view?.state?.jail?.until > serverNow());
  p.box.innerHTML = resultHtml(rep, { free });
  p.panel.classList.remove('has-sirens');
  if (rep?.grade && rep.grade !== 'HANDS_UP' && rep.grade !== 'NOWORD') {
    p.panel.classList.add('was-chased');
    const stats = p.panel.querySelector('.outcome__stats');
    if (stats && !stats.previousElementSibling?.classList.contains('chase-was')) stats.insertAdjacentHTML('beforebegin', `<p class="chase-was">${esc(COPY.was)}</p>`);
    const line = p.panel.querySelector('.outcome__line');
    if (line && rep.line) line.textContent = rep.line;
    const next = p.panel.querySelector('[data-outcome-next]');
    if (next && next.textContent.trim() === COPY.wounds) next.textContent = nextLabel(rep.grade, free);
  }
  // The bail button only while there is still a term to bail out of, at the price of the term the chase left.
  const bail = p.panel.querySelector('[data-outcome-bail]');
  if (free) bail?.remove();
  else if (bail) bail.innerHTML = `${icon('handcuffed')}${esc(fill(COPY.bail, { cost: formatMoney(bailCost(store.view.state.jail, serverNow())) }))}`;
  if (sound) sfx(sound);
  // Still in County: what the boss can do about it, right here (it only shows when the call or the envelope can start).
  reportRow(p.panel, p.modal);
  fitReport(p.panel); // the chase's chips and lines can make the report taller than a small screen
  const next = p.panel.querySelector('[data-outcome-next]');
  next?.focus({ preventScroll: true });
  // On a short phone the report's buttons can sit under the fold once the result is in: bring them up.
  if (p.panel.classList.contains('is-tall')) (next || p.box).scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
}

/**
 * The report stays open under the stage while the chase runs: hidden (visibility), so the browser does not keep
 * painting its sweeping light bars and pulsing fuse under every frame of a reflex round.
 */
function underStage(p, on) {
  p.modal?.root?.classList.toggle('is-under-stage', on);
}

/** SIRENS waiting for Floor it or Hands up: the buzz (a few pulses), the fuse, and the report's own buttons away. */
function arm(id, p, c) {
  p.state = 'waiting';
  p.box.classList.remove('is-running', 'is-checking');
  p.box.classList.add('is-waiting');
  p.panel.classList.add('has-sirens');
  let n = 0;
  clearInterval(p.pulse);
  p.pulse = setInterval(() => {
    if (p.state !== 'waiting' || !p.modal.open || document.hidden) return;
    sfx('buzz', { gain: 0.5 });
    if (++n >= PULSES) clearInterval(p.pulse);
  }, PULSE_MS);
  clearTimeout(p.fuse);
  p.fuse = setTimeout(() => handsUp(id, { tell: false }), Math.max(0, c.until - serverNow()));
  fitReport(p.panel);
}

/** The server's view now (and the page's), or null when the line is down. */
async function freshView() {
  try {
    const d = await get('/state', { quiet: true });
    if (d?.view) setView(d.view);
    return d?.view || null;
  } catch {
    return null;
  }
}

const RESULT_LOG = [[/^Got away after /, 'GOT_AWAY'], [/^Winged after /, 'WINGED'], [/^Boxed in after /, 'BOXED_IN']];
/** What the server's log says this chase came to: its result line since `since` (server ms), or null. */
export function loggedResult(v, since, op = '') {
  for (const e of (v?.state?.log || []).slice(0, 30)) {
    if (!(Number(e?.t) >= since) || typeof e.text !== 'string') continue;
    if (op && !e.text.includes(`after ${op}`)) continue;
    for (const [re, grade] of RESULT_LOG) if (re.test(e.text)) return { grade, text: e.text };
  }
  return null;
}

/**
 * The chase is out of the page's hands without its report (the stage closed mid-round, or the finish's answer was
 * lost): ask the server until it has settled the chase, and land what it says. A mid-round close is BOXED IN (the
 * stage forfeits it); a finish that was graded comes back as its log line.
 */
async function settleRun(id, p) {
  p.state = 'checking';
  p.box.classList.remove('is-running');
  p.box.classList.add('is-checking');
  underStage(p, false);
  const until = Date.now() + CHECK_FOR;
  let v = null;
  await sleep(300); // the stage's own forfeit goes first
  for (;;) {
    if (!p.modal.open || p.state !== 'checking') return;
    v = await freshView();
    const c = v?.state?.plays?.chase;
    if (v && !(c && c.id === id)) break;
    if (Date.now() > until) { v = null; break; }
    await sleep(1000);
  }
  const got = v && loggedResult(v, p.since, p.op);
  if (!got) { land(id, { grade: 'NOWORD' }, { sound: 'tap' }); return; }
  const boxed = got.grade === 'BOXED_IN';
  land(id, { grade: got.grade, effects: boxed ? p.pen || [] : [], line: boxed ? COPY.gone : got.text }, { sound: boxed ? 'busted' : got.grade === 'GOT_AWAY' ? 'cash' : 'coins' });
}

/** The page lets go of a SIRENS panel without landing anything (its report was closed). */
function drop(id, p) {
  if (p.state === 'done') return;
  p.state = 'done';
  clearInterval(p.pulse);
  clearTimeout(p.fuse);
  underStage(p, false);
  if (panels.get(id) === p) panels.delete(id);
}

/**
 * Hands up (the button, closing the report, the fuse): today's bust. The button and the close tell the server now; the
 * fuse does not need to, as the server drops a chase past its fuse on its own (and would refuse a late Hands up).
 */
function handsUp(id, { quietly = false, tell = true } = {}) {
  const p = panels.get(id);
  if (!p || p.state !== 'waiting') return;
  if (tell) post('/play/forfeit', { id }, { quiet: true }).then((d) => d?.view && setView(d.view)).catch(refreshAfterError);
  if (!quietly) land(id, { grade: 'HANDS_UP' }, { sound: 'busted' });
  else drop(id, p);
}

/**
 * A stage that closed without a report (X, Esc, a dead line): the page asks the server how the chase ended rather
 * than guess (settleRun). The server's report, when it came, has already landed through onReport.
 */
function watchStage() {
  if (watching) return;
  watching = true;
  onModalClosed(() => setTimeout(() => {
    if (document.querySelector('.modal--stage')) return;
    for (const [id, p] of panels) if (p.state === 'running' && p.started) settleRun(id, p);
  }, 0));
}

/** The penalty running committed, from the views before and after Floor it (what a BOXED IN costs). */
function penaltyOf(before, after) {
  const jail = before?.jail && after?.jail ? Math.max(0, after.jail.until - before.jail.until) : 0;
  const heat = before && after ? Math.max(0, Math.round(after.heat - before.heat)) : 0;
  return [{ k: 'jail', v: jail }, { k: 'heat', v: heat }].filter((e) => e.v > 0);
}

async function floorIt(id, btn) {
  const p = panels.get(id);
  if (p && p.state !== 'waiting') return;
  if (p) {
    p.state = 'running';
    clearInterval(p.pulse);
    clearTimeout(p.fuse);
    p.box.classList.replace('is-waiting', 'is-running');
    underStage(p, true);
  }
  const before = store.view?.state;
  const d = await startPlay('chase', id, { btn, engine: 'junction' });
  if (!p) return;
  if (d?.result?.play) {
    p.started = true;
    p.since = Number(d.result.play.issuedAt) || serverNow();
    // The committed penalty, as the two views show it: what a BOXED IN costs if the sheet is closed mid-chase.
    p.pen = penaltyOf(before, d.view?.state);
    return;
  }
  // No play: refused, or the answer never came back. Ask the server before saying anything.
  underStage(p, false);
  p.state = 'checking';
  p.box.classList.replace('is-running', 'is-checking');
  const v = await freshView();
  if (!p.modal.open || p.state !== 'checking') return;
  const c = v?.state?.plays?.chase;
  if (c && c.id === id && !c.started && Number(c.until) > serverNow()) {
    // The start never reached the server: the sirens are still waiting.
    arm(id, p, c);
    return;
  }
  if (c && c.id === id && c.started) {
    // It went through and the answer was lost: the round has run on without the page, so put it down now (what the
    // server would make of it anyway) and show what running cost.
    p.started = true;
    p.pen = penaltyOf(before, v.state);
    const open = v.state.plays?.open;
    if (open?.kind === 'chase' && open.ref === id) {
      try {
        const f = await post('/play/forfeit', { id: open.id }, { quiet: true });
        if (f?.view) setView(f.view);
        if (f?.result?.report?.grade) { land(id, f.result.report, { sound: 'busted' }); return; }
      } catch { /* the line is still down: ask until the server has settled it */ }
    }
    settleRun(id, p);
    return;
  }
  if (!v) { land(id, { grade: 'NOWORD' }, { sound: 'tap' }); return; }
  // Gone: the fuse ran out on the server's clock (today's bust), unless it was settled some other way.
  const got = loggedResult(v, p.since, p.op);
  land(id, got && got.grade !== 'BOXED_IN' ? { grade: got.grade, effects: [], line: got.text } : { grade: 'HANDS_UP' }, { sound: 'busted' });
}

export default {
  kind: 'chase',
  runExtras: () => '',
  blockerExtras: () => '',
  pocketPill: () => '',

  railCards(v, now) {
    const c = pending(v, now);
    if (!c || panels.has(c.id)) return [];
    return [{
      key: 'chase', ready: true, order: -10,
      html: `<div class="chasecard">
        ${fuseRing(Number(c.at) || now, c.until, icon('police-car'), { size: 48 })}
        <div class="chasecard__words"><b>${esc(COPY.railTitle)}</b><span>${esc(COPY.railSub)}</span></div>
        <div class="chasecard__acts">
          <button class="btn btn--primary btn--sm" type="button" data-act="chase-run" data-id="${esc(c.id)}">${esc(COPY.run)}</button>
          <button class="btn btn--ghost btn--sm" type="button" data-act="chase-up" data-id="${esc(c.id)}">${esc(COPY.up)}</button>
        </div>
      </div>`
    }];
  },

  outcomeExtra(o, v) {
    if (o?.type !== 'busted' || !o.chase?.id) return null;
    const c = pending(v);
    if (!c || c.id !== o.chase.id) return null;
    return {
      replacesStamp: true,
      html: sirensHtml(o, c),
      wire(panel, modal) {
        const box = panel.querySelector('[data-sirens]');
        if (!box) return;
        watchStage();
        const p = { panel, modal, box, state: 'waiting', started: false, pulse: 0, fuse: 0, since: Number(c.at) || serverNow(), op: OPS_BY_ID[c.opId]?.name || '' };
        panels.set(c.id, p);
        sfx('sting');
        arm(c.id, p, c);
        box.querySelector('[data-chase-run]').addEventListener('click', (e) => floorIt(c.id, e.currentTarget));
        box.querySelector('[data-chase-up]').addEventListener('click', () => handsUp(c.id));
        // Closing the report while the sirens wait is putting your hands up; closing it while the page is still asking
        // how the chase went just stops asking (a chase still on offer keeps its card on the rail).
        modal.closed.then(() => (p.state === 'waiting' ? handsUp(c.id, { quietly: true }) : drop(c.id, p)));
      }
    };
  },

  stage(play) {
    if (play?.kind !== 'chase') return null;
    const first = play.params?.junctions?.[0];
    const n = play.params?.junctions?.length || 3;
    return { kicker: `Getaway · Corner 1 of ${n}`, title: first?.sign || 'The getaway', icon: 'police-car', hint: COPY.stageHint };
  },

  onReport(report, ctl, play) {
    if (!play?.ref) return false;
    const p = panels.get(play.ref);
    // A graded report lands as it is; a refused one (the chase had already been settled) is read back from the server.
    // The tutorial is never worse than WINGED: when it was run without a single swipe, the report says what that
    // would have cost for real.
    const froze = !!play.meta?.tutorial && Array.isArray(ctl?.inputs?.turns) && !ctl.inputs.turns.length;
    let keep = false;
    if (report?.grade) {
      // The beat on the stage before it closes: under the stamp's chips, County's clock rolls to where the chase left
      // it (up after a BOXED IN, down or out the door after a getaway), then the corners as they went; the stage
      // holds until the clock has landed and been read.
      const after = document.querySelector('.modal--stage .stage__result:not([hidden]) .stage__after');
      const card = after && sentenceCard({ ms: (report.effects || []).find((e) => e.k === 'jail')?.v || 0, delay: CLOCK_AT });
      const route = after ? routeHtml(play, report.marks) : '';
      if (card) after.append(card);
      if (route) after.insertAdjacentHTML('beforeend', route);
      if (card || route) {
        const reduced = !!after.closest('.modal--stage.is-reduced');
        const t = setTimeout(() => ctl.close('done'), reduced ? BEAT_MS - CLOCK_AT : BEAT_MS);
        ctl.closed.then(() => clearTimeout(t));
        keep = true;
      }
      land(play.ref, froze ? { ...report, line: COPY.froze } : report);
    } else if (p && p.state === 'running') settleRun(play.ref, p);
    return keep;
  },

  stamps: {
    GOT_AWAY: { icon: 'race-car', cls: 'stamp--gotaway', label: 'Got away', sound: 'cash' },
    WINGED: { icon: 'bleeding-wound', cls: 'stamp--winged', label: 'Winged', sound: 'coins' },
    BOXED_IN: { icon: 'handcuffs', cls: 'stamp--busted', label: 'Boxed in', sound: 'busted' }
  },

  actions: {
    'chase-run': (el) => floorIt(el.dataset.id, el),
    'chase-up': (el) => act('/play/forfeit', { id: el.dataset.id }, { btn: el })
  }
};
