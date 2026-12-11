// The play stage (PLAN §4.8): one round of hands-on play in a sheet of its own (openModal kind 'stage'). Full height on
// phones (safe areas padded), a centred 440 px card on a desk: a 56 px header (the racket's medal, an Oswald kicker,
// the italic title, the X), an optional mini run bar (the kind's), the stage (the engine's SVG, 358×230 at phone width),
// the thumb zone, and a footer with a pip per input and the deadline burning down with an ember edge.
//
// The round. READY… GO (a full 3-2-1 when the server gives the long lead, i.e. the first plays of an engine), timed
// from the server's goAt: the local timeline starts at performance.now() + (goAt − now), and every input is a whole
// number of ms from that point, so an honest offset is always a little smaller than the server's own elapsed time.
// Input comes through gesture.js (pointer capture on the stage only) and the keyboard (Space or Enter to tap and hold).
// rAF runs only while the sheet is open. When every input is in (or time is up) the stage posts /api/play/finish
// { id, inputs } and lands the result as a rubber stamp (outcome.js STAMPS, with its thud at 230 ms); the sheet closes
// 0.9 s later unless the report offers a next step (Next job ›, or the kind's options). Esc or the X forfeits the
// round through /api/play/forfeit, without asking: a forfeit is neutral.
//
// Engines draw themselves: public/js/play/engines/<engine>.js default-exports mount(el, params, api) and returns
// { inputs(t), destroy(), slots?, frame?(t), press?(t), release?(t), end?(t) }. The shared engine (shared/play) grades
// the same inputs here for instant feedback, through the same finish checks the server runs (gradeRound); the
// renderers import the engine's own curves (needleAt and stopScore, fillAt), so what the stage shows is what the
// server grades.
//
// A play's kind extras come in play.meta: { round, of } puts "Round 1 of 2" in the kicker, and { countdown } forces
// (true) or skips (false) the full 3-2-1. The practice flag is params.practice; params.reduced (the reduced-motion
// pace the server dealt) also gives the reduced look.
import { engineFor as sharedEngine } from '/shared/play/index.js';
import { gradeRound } from '/shared/play/core.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion, clock, sleep } from '../util.js';
import { icon, medal, openModal, toast } from '../ui.js';
import { post } from '../api.js';
import { act, refreshAfterError } from '../actions.js';
import { setView, serverNow, store } from '../store.js';
import { sfx, sfxPrefs } from '../sfx.js';
import { capture, eventAge } from '../gesture.js';
import { stampOf, stampHtml } from '../outcome.js';
import { stageLook, reportHook } from './kinds/index.js';
import { COPY as CHASE_COPY } from './kinds/chase.js';
import { YARD_UI } from './kinds/yard.js';
import { loadRenderer, startPlay, DRILL_ONLY } from './start.js';
import { SORT_LOOKS, DIAL_LOOKS } from '/shared/play/decks.js';
import { COUNT_LOOKS } from '/shared/play/count.js';
import { LIFT_LOOKS } from '/shared/play/lift.js';
import { SCAN_LOOKS } from '/shared/play/scan.js';
import { POUR_LOOKS } from '/shared/play/pour.js';
import { spanClock } from '/shared/play/skins.js';

export { preloadEngine, preloadEngines, startBody, startPlay } from './start.js';

/** The kicker's first words per play kind (a kind's stage() hook can say more: "Narcotics · Round 1 of 2"). */
const KICKER = { work: 'Work it', tip: 'Street tip', squeeze: 'The squeeze', chase: 'The getaway', yard: 'Do your time', drill: 'Drill' };
/** A Do Your Time look for the drill: the kind's words (kinds/yard.js YARD_UI.stage), with its practice hint. */
const yardLook = (l, p) => ({ title: l.title, icon: l.icon, hint: l.hint, practice: { hint: p.hint } });
/** How each engine looks by default, per art (a skin can pick another art: the POUR's rpm reading). A look's
 *  practice part is laid over it on a practice round. */
const LOOKS = {
  needle: { // the drill's only (start.js DRILL_ONLY)
    sweep: { title: 'Needle Drill', icon: 'stopwatch', hint: 'Tap when the hand crosses the red' },
    gauge: { title: 'Gauge Drill', icon: 'stopwatch', hint: 'Tap when the needle is in the red' }
  },
  pour: POUR_LOOKS, // scale (Bag It) and rpm (the running engine's tachometer)
  sort: SORT_LOOKS, // crates (Check the Crates) and door (Work the Door): a round's params.art is its deck
  dial: DIAL_LOOKS, // dial (Crack the Dial)
  whack: { windows: { title: 'Window Drill', icon: 'stopwatch', hint: 'Tap the window he shows in. Empty windows cost you' } }, // the drill's only
  monte: { crate: { title: 'Three-Card Monte', icon: 'card-ace-spades', hint: 'Watch the red queen through the shuffle, then tap her' } },
  hold: { face: { title: 'The Squeeze', icon: 'fist', hint: 'Hold to squeeze. Let go before he snaps' } },
  count: COUNT_LOOKS, // roll, envelope, register (Count the Roll, Count the Envelope, Empty the Drawer)
  lift: LIFT_LOOKS, // coat (The Lift): draw the wallet out of his coat
  scan: SCAN_LOOKS, // tenement (Find the Rat): binoculars on a tenement
  // The Getaway's and Do Your Time's engines: a real round wears its kind's look (kinds/chase.js and kinds/yard.js
  // stage()); a drill wears the same words.
  junction: { map: { title: 'The Getaway', icon: 'police-car', hint: CHASE_COPY.stageHint } },
  rotary: { phone: yardLook(YARD_UI.stage.call, YARD_UI.stage.callPractice) },
  guard: { visit: yardLook(YARD_UI.stage.envelope, YARD_UI.stage.envelopePractice) }
};
const FIRST_ART = { needle: 'sweep', pour: 'scale', sort: 'crates', dial: 'dial', whack: 'windows', monte: 'crate', hold: 'face', count: 'roll', lift: 'coat', scan: 'tenement', junction: 'map', rotary: 'phone', guard: 'visit' };
/** A result's sound when its stamp type has none. */
const RESULT_SOUND = { PERFECT: 'cash', GOOD: 'coins', MISS: 'deny' };
const STAMP_AT = 230; // ms: the stamp lands (outcome.js thud, sfx-rules STAMP_AT)
const CLOSE_AFTER = 900; // ms after the stamp lands
const GO_FOR = 450; // ms the GO stays up (short: the first stop can come early)

/** The shared engine for an id, or null when there is none or it is not built yet (a stub). */
function engineFor(id) {
  const e = sharedEngine(id);
  return e && !e.stub && typeof e.grade === 'function' ? e : null;
}

/**
 * One effect of a play as a chip: "−0:12 on the clock", "+$1,050", "+2 heat". Time taken off a job rounds down to the
 * second, the same as the stamp over it ("PERFECT −0:16" and "−0:16 on the clock"); time added rounds up.
 */
function effectChip({ k, v }) {
  const n = Number(v) || 0;
  if (!n) return '';
  const span = (ms) => clock(Math.abs(ms) / 1000);
  const map = {
    time: ['stopwatch', `${n < 0 ? '−' : '+'}${spanClock(n, { down: n < 0 })} on the clock`, n < 0],
    cash: ['money-stack', formatMoney(n, { sign: true }), n > 0],
    heat: ['flame', `${n > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(n)))} heat`, n < 0],
    respect: ['star-medal', `${n > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(n)))} respect`, n > 0],
    loyalty: ['shaking-hands', `${n > 0 ? '+' : '−'}${Math.abs(Math.round(n))} loyalty`, n > 0],
    jail: ['handcuffs', `${n < 0 ? '−' : '+'}${span(n)} in County`, n < 0],
    bail: ['padlock-open', `${formatMoney(n, { sign: true })} bail`, n < 0]
  };
  const e = map[k];
  if (!e) return '';
  return `<span class="${cls('stage__fx', e[2] ? 'is-good' : 'is-bad', k === 'cash' && n > 0 && 'is-cash')}">${icon(e[0])}<span>${esc(e[1])}</span></span>`;
}

let current = null; // the stage on screen
const closeListeners = new Set();

/** Whether a stage is open. */
export const stageOpen = () => !!current;
/** Calls fn whenever the last stage on screen has closed (main.js draws the page it held back then). */
export function onStageClosed(fn) {
  closeListeners.add(fn);
  return () => closeListeners.delete(fn);
}

/**
 * Opens the stage for `play` ({ id, kind, ref, engine, skin, params, goAt, deadline, issuedAt, meta, now }, as
 * /api/play/start returns it; meta may carry round, of and countdown). Opening another stage closes this one (the
 * server forfeits the old play on its own). opts: onReport(report, ctl, play) (true keeps the sheet open; defaults to
 * the kind's hook), local (the dev sandbox: grade here and post nothing), reduced (force the reduced-motion look).
 * Returns { play, close(), closed, report, graded, inputs } where closed resolves to the report (null when forfeited
 * or failed), graded is this page's grade of the inputs it sent and inputs are those inputs.
 */
export function openStage(play, { onReport = null, local = false, reduced = prefersReducedMotion() } = {}) {
  const prev = current;
  const ctl = mountStage(play, { onReport: onReport || reportHook(play?.kind), local, reduced });
  current = ctl;
  ctl.closed.then(() => {
    if (current !== ctl) return;
    current = null;
    for (const fn of closeListeners) {
      try { fn(); } catch (e) { console.warn('[stage] a close listener failed', e); }
    }
  });
  if (prev) prev.close('replaced');
  return ctl;
}

const SENDING_AFTER = 250; // ms of waiting on /play/finish before the stage says it is counting
const FINISH_TIMEOUT = 8000; // ms a finish may take before it counts as a dead line
const LATE_MOUNT = 300; // ms past GO a renderer may still come up; later, the round is given back
const EARLY_FOR = 650; // ms the "Too early" cue stays up
const EARLY_GRACE = 300; // ms after the stage opens when a stray tap (the second tap of the one that opened it) is ignored

function mountStage(play, { onReport, local, reduced: wantReduced }) {
  // The tap-on-cue engines (start.js DRILL_ONLY) are the drill's alone: every round a player can reach is a grown-up,
  // physical one. A play of any other kind on one is not drawn: the stage says the round is not open and gives it back.
  const barred = DRILL_ONLY.includes(play.engine) && play.kind !== 'drill';
  const engine = barred ? null : engineFor(play.engine);
  const params = play.params || {};
  const meta = play.meta && typeof play.meta === 'object' ? play.meta : {};
  const reduced = !!(wantReduced || params.reduced);
  const v = store.view;
  const hook = stageLook(play, v, serverNow()) || {};
  const looks = (!barred && LOOKS[play.engine]) || {};
  const skin = play.skin && typeof play.skin === 'object' ? play.skin : {};
  const skinArt = typeof play.skin === 'string' ? play.skin : skin.art;
  const art = [hook.art, skinArt, params.art].find((a) => a && looks[a]) || FIRST_ART[play.engine] || 'default';
  const practice = !!params.practice;
  const { practice: practiceLook, ...base } = looks[art] || { title: 'On the job', icon: 'stopwatch', hint: 'Tap' };
  const look = { ...base, ...(practice && practiceLook), ...skin, ...hook };
  const round = meta.round && meta.of > 1 ? ` · Round ${meta.round} of ${meta.of}` : '';
  const kicker = hook.kicker || `${skin.kicker || KICKER[play.kind] || 'On the job'}${round}`;

  // The time base: GO is goAt on the server's clock; locally it is now + (goAt − the server's now).
  const lead = Math.max(0, (Number(play.goAt) || 0) - (Number.isFinite(play.now) ? play.now : serverNow()));
  const t0 = performance.now() + lead;
  const now = () => performance.now() - t0;
  const opened = performance.now(); // a tap in the first moments is the tap that opened the stage (a double tap), not early
  const limit = Number.isFinite(play.deadline) && Number.isFinite(play.goAt) ? play.deadline - play.goAt : (engine?.limitMs?.(params) || 6000);
  // The full 3-2-1 for the long lead (an engine's first plays: 1,200 ms, plus the 2 s demo on a practice round).
  const full = typeof meta.countdown === 'boolean' ? meta.countdown : lead - (practice ? 2000 : 0) >= 1100;

  let state = 'loading'; // loading → ready → playing → finishing → result → closed
  let r = null; // the mounted renderer
  let gest = null;
  let raf = 0;
  let keyHeld = null; // the key (Space or Enter) holding the thumb down
  let shown = '';
  let report = null;
  let graded = null; // the grade on this page, for the inputs sent (the instant feedback; the sandbox compares it)
  let sent = null; // the inputs sent
  let closeTimer = 0;
  let earlyTimer = 0;
  let lastTs = 0;
  let frameGap = 1000 / 60; // the screen's frame interval, smoothed: a frame is drawn for the moment it is on screen
  let resolve;
  const closed = new Promise((res) => { resolve = res; });

  const m = openModal({
    kind: 'stage',
    label: look.title,
    extra: cls('modal--stage', reduced && 'is-reduced'),
    dismissible: true,
    focus: '.stage__thumb',
    onClosing: (why) => shut(why),
    onClose: () => ended(),
    html: `<section class="${cls('stage', `stage--${esc(play.engine)}`, `stage--${esc(art)}`, practice && 'is-practice')}">
      <header class="stage__head">
        ${medal(look.icon || 'stopwatch', { size: 'sm', tone: 'ember', extra: 'stage__medal' })}
        <div class="stage__titles"><span class="stage__kicker">${esc(kicker)}</span><h2 class="stage__title">${esc(look.title)}</h2></div>
      </header>
      ${hook.bar ? `<div class="stage__bar">${hook.bar}</div>` : ''}
      <div class="stage__play">
        <div class="stage__area" aria-hidden="true"></div>
        <div class="stage__thumb" role="button" tabindex="0" data-sfx="self" aria-label="${esc(look.hint || 'Tap')}"></div>
        <div class="stage__count" aria-hidden="true"></div>
        <div class="stage__early" aria-hidden="true"><span>Too early</span></div>
        <div class="stage__result" hidden></div>
      </div>
      <footer class="stage__foot">
        <span class="stage__pips" aria-hidden="true"></span>
        <span class="stage__fuse" aria-hidden="true"><i></i></span>
      </footer>
      <p class="sr-only" aria-live="assertive" data-stage-say></p>
    </section>`
  });
  const panel = m.panel;
  const $ = (sel) => panel.querySelector(sel);
  const stageEl = $('.stage');
  const area = $('.stage__area');
  const thumb = $('.stage__thumb');
  const playEl = $('.stage__play');
  const countEl = $('.stage__count');
  const resultEl = $('.stage__result');
  const fuseEl = $('.stage__fuse > i');
  const pipsEl = $('.stage__pips');
  $('.modal__x')?.setAttribute('data-sfx', 'self');
  // No long-press menu anywhere on the sheet (the play surface's own guard is gesture.js's): a thumb that strays onto
  // the title mid-round must not pop one.
  stageEl.addEventListener('contextmenu', (e) => e.preventDefault());
  sfx('open');

  const say = (text) => {
    const el = $('[data-stage-say]');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 30);
  };

  const api = {
    area, thumb, art, params, engine, practice, reduced, lead, limit, kind: play.kind, hint: look.hint,
    now,
    sfx: (name, opts) => sfx(name, opts),
    vibrate(ms = 12) {
      if (!sfxPrefs().on || typeof navigator.vibrate !== 'function') return;
      try { navigator.vibrate(ms); } catch { /* not allowed here */ }
    },
    pip(i, tone) { pipsEl.children[i]?.setAttribute('data-tone', tone); },
    shake() {
      if (reduced) return;
      stageEl.classList.remove('is-shake');
      void stageEl.offsetWidth;
      stageEl.classList.add('is-shake');
    },
    say,
    done() { if (state === 'playing') setTimeout(() => finish('done'), 0); }
  };

  /** Whether the thumb is held right now (a finger on the stage, or Space or Enter down). */
  const held = () => !!(gest?.pressed || keyHeld);

  /**
   * GO: from the first frame at or past it once the renderer is up, or from an input that lands before that frame
   * does. A finger already down at GO pours from GO on an engine that holds (holdAcrossGo: the POUR); a tapping engine
   * (the NEEDLE) is not handed a tap the player never made.
   */
  function go(byPress = false) {
    state = 'playing';
    stageEl.classList.add('is-live');
    sfx('carriage');
    say('Go');
    if (!byPress && held() && r?.holdAcrossGo) r.press?.(0);
  }

  /** A tap before GO on an engine that does not hold across it: say so, rather than drop it without a word. */
  function tooEarly() {
    if (!r || r.holdAcrossGo || performance.now() - opened < EARLY_GRACE) return;
    clearTimeout(earlyTimer);
    stageEl.classList.add('is-early');
    sfx('deny', { gain: 0.4 });
    say('Too early');
    earlyTimer = setTimeout(() => stageEl.classList.remove('is-early'), EARLY_FOR);
  }

  // ── input (pointer: every finger is a press; the thumb lets go when the last one lifts) ──
  function press(t) {
    thumb.classList.add('is-down');
    if (document.activeElement !== thumb) thumb.focus({ preventScroll: true });
    if (state === 'ready' && t >= 0) go(true);
    if (state === 'playing' && t >= 0) r?.press?.(Math.round(t));
    else if ((state === 'ready' || state === 'loading') && t < 0) tooEarly();
  }
  function release(t) {
    if (held()) return;
    thumb.classList.remove('is-down');
    if (state === 'playing') r?.release?.(Math.round(Math.max(0, Math.min(t, limit))));
  }
  const keyTime = (e) => now() - eventAge(e);
  const onKey = (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (!m.open || state === 'result' || state === 'closed') return;
    // The X keeps its own Enter and Space; everything else on the stage is the thumb.
    if (e.target?.closest?.('button, a, input') && !e.target.closest('.stage__thumb')) return;
    e.preventDefault();
    if (e.type === 'keydown') {
      if (e.repeat || keyHeld) return;
      keyHeld = e.key;
      press(keyTime(e));
    } else if (keyHeld === e.key) {
      // Only the key that pressed lets go: an Enter coming up never ends a hold Space started.
      keyHeld = null;
      release(keyTime(e));
    }
  };
  /** The window lost focus (or the tab was hidden) with a key down: its keyup will never come, so let go now. */
  const letGo = () => {
    if (!keyHeld) return;
    keyHeld = null;
    release(now());
  };
  const onVisibility = () => { if (document.hidden) letGo(); };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKey, true);
  window.addEventListener('blur', letGo);
  document.addEventListener('visibilitychange', onVisibility);
  gest = capture(playEl, { press: (i) => press(i.t), release: (i) => release(i.t) }, { clock: now, multi: true });

  // ── the loop (only while open) ──
  function countdown(t) {
    let text = '';
    let kind = '';
    if (state !== 'loading' && state !== 'ready' && state !== 'playing') {
      // over: no count over a result (a stage that could not load says so on its own)
    } else if (t < 0 || state === 'loading') {
      const left = -t;
      if (state === 'loading' && t >= 0) { text = 'Ready'; kind = 'ready'; } // never GO over a stage that is not up yet
      else if (full && left <= 1200) { text = String(Math.min(3, Math.max(1, Math.ceil(left / 400)))); kind = 'num'; }
      else if (!full && left <= 900) { text = 'Ready'; kind = 'ready'; }
      else if (practice) { text = 'Watch'; kind = 'watch'; }
    } else if (t < GO_FOR) {
      text = 'Go';
      kind = 'go';
    }
    if (text === shown) return;
    shown = text;
    if (kind === 'num') sfx('key', { gain: 0.6 });
    countEl.innerHTML = text ? `<span class="stage__cd stage__cd--${kind}">${esc(text)}${kind === 'ready' ? '<i>…</i>' : ''}</span>` : '';
  }
  function frame(ts) {
    raf = 0;
    if (!m.open || state === 'closed') return;
    if (lastTs) frameGap = frameGap * 0.9 + Math.min(50, Math.max(8, ts - lastTs)) * 0.1;
    lastTs = ts;
    const t = now();
    countdown(t);
    if (state === 'ready' && t >= 0) go();
    if (r && (state === 'ready' || state === 'playing')) {
      // Drawn for when this frame reaches the screen, about one frame from its start: the needle the player sees is
      // where it is when they see it.
      const shownAt = ts - t0 + Math.min(34, frameGap);
      try { r.frame?.(shownAt); } catch (e) { console.warn('[stage] frame failed', e); }
    }
    if (state === 'playing') {
      fuseEl.style.transform = `translateX(${(-100 * Math.min(1, Math.max(0, t / limit))).toFixed(2)}%)`;
      stageEl.classList.toggle('is-late', limit - t < 1500);
      if (t >= limit) finish('time');
    }
    if (state === 'loading' || state === 'ready' || state === 'playing' || shown) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  // ── the renderer ──
  const unavailable = (msg) => {
    state = 'result';
    gest?.destroy();
    gest = null;
    showResult(null, null, msg);
    if (!local && play.id) post('/play/forfeit', { id: play.id }, { quiet: true }).then((d) => d?.view && setView(d.view)).catch(refreshAfterError);
  };
  if (!engine) unavailable('This round is not open yet.');
  else {
    loadRenderer(play.engine).then((mount) => {
      if (!m.open || state !== 'loading') return;
      // Too late to start fair: the needle would already be mid-sweep and the fuse burning. Give the round back.
      if (now() > LATE_MOUNT) {
        unavailable('Lost the line. Try again.');
        return;
      }
      r = mount(area, params, api);
      const n = r.slots ?? engine.maxInputs ?? 0;
      pipsEl.innerHTML = Array.from({ length: n }, () => '<i></i>').join('');
      state = 'ready'; // the loop (running since the sheet opened) starts the round at GO
    }).catch((e) => {
      console.warn('[stage] could not load the engine', e);
      if (m.open && state === 'loading') unavailable('The stage could not load. Try again in a moment.');
    });
  }

  // ── finishing ──
  /**
   * POST /play/finish, with a time limit (a stalled line is a dead line), and once more on a dead line while the
   * server still grades it (up to deadline + 2 s on its clock).
   */
  async function send(inputs) {
    const until = play.deadline + 2000;
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await post('/play/finish', { id: play.id, inputs }, { quiet: true, timeoutMs: FINISH_TIMEOUT });
      } catch (e) {
        const dead = e?.code === 'network' || e?.code === 'timeout';
        if (attempt > 0 || !dead || serverNow() > until - 250 || !m.open) throw e;
      }
    }
  }

  async function finish(why) {
    if (state !== 'playing') return;
    state = 'finishing';
    const elapsed = Math.round(Math.max(0, now()));
    const t = Math.min(elapsed, limit);
    gest?.destroy();
    gest = null;
    keyHeld = null;
    thumb.classList.remove('is-down');
    let inputs = {};
    try { inputs = r.inputs(t) || {}; r.end?.(t); } catch (e) { console.warn('[stage] inputs failed', e); }
    sent = inputs;
    // The same checks and grade the server runs on these inputs: its elapsed time is this one plus the latency.
    graded = gradeRound(engine, params, inputs, elapsed);
    stageEl.classList.add('is-over');
    if (why === 'time') say('Time');
    // The last hit's sparks get their beat while the result is on its way.
    const beat = sleep(why === 'time' ? 200 : 420);
    let error = '';
    if (local) {
      report = {
        id: play.id, kind: play.kind, grade: graded.grade, stamp: graded.grade, parts: graded.parts, score: graded.score,
        marks: graded.marks || [], effects: [], ...(graded.fault ? { fault: graded.fault } : {}), inputs
      };
    } else {
      // Waiting on the line: after a beat the pad dims and the stage says it is counting.
      const waiting = setTimeout(() => {
        if (state !== 'finishing' || !m.open) return;
        stageEl.classList.add('is-sending');
        thumb.insertAdjacentHTML('beforeend', '<p class="stage__sending" role="status">Counting the take<i>…</i></p>');
      }, SENDING_AFTER);
      try {
        const data = await send(inputs);
        if (data.view) setView(data.view);
        report = data.result?.report || null;
      } catch (e) {
        error = finishError(e);
        refreshAfterError(e);
      } finally {
        clearTimeout(waiting);
        stageEl.classList.remove('is-sending');
        thumb.querySelector('.stage__sending')?.remove();
      }
    }
    await beat;
    if (!m.open) return;
    showResult(report, graded, error);
  }

  /** What a failed finish says: what went wrong, and whether the round counted (it cannot be played again). */
  function finishError(e) {
    const msg = e?.message || 'The line went dead.';
    if (e?.code === 'network' || e?.code === 'timeout') return 'The line went dead. This round may not have counted.';
    if (Number(e?.status) >= 500) return `${msg} This round did not count.`;
    return msg;
  }

  function showResult(rep, gradedHere, error) {
    state = 'result';
    // The stamp is the server's word on the round. A failed finish shows no grade of this page's own: the server never
    // counted it, so a PERFECT here would be a lie. It gets the neutral NO WORD stamp instead; a refused one, none.
    const refused = typeof rep?.refused === 'string' && rep.refused ? rep.refused : '';
    const why = error || refused;
    const type = error ? 'NOWORD' : rep?.grade || 'MISS';
    const s = stampOf(type);
    const text = error ? s?.label || 'No word' : rep?.stamp || s?.label || type;
    const showStamp = error ? !!gradedHere : !!(rep && !refused && rep.grade);
    const fx = (rep?.effects || []).map(effectChip).join('');
    const next = refused ? null : rep?.next || null;
    const labels = { walk: 'Walk away', again: 'Again', ...(hook.nextLabels || {}) };
    // One answer per round: the first tap on any button holds the others until the request is back (a double tap on
    // Next job would start two rounds, the second forfeiting the first).
    let locked = false;
    let actions = '';
    if (why || !engine) {
      actions = `<button class="btn btn--ghost" type="button" data-stage-done>${icon('exit-door')}Close</button>`;
    } else if (next?.runId) {
      const wait = Number(next.at) > serverNow() ? next.at : 0;
      actions = `<button class="btn btn--primary" type="button" data-stage-next${wait ? ' disabled' : ''}>${wait ? `<span class="fuse fuse--btn" data-fuse="${serverNow()}:${wait}" style="--fuse:1"></span>` : ''}Next job<span aria-hidden="true">›</span></button>
        <button class="btn btn--ghost" type="button" data-stage-done>Done</button>`;
      if (wait) setTimeout(() => { const b = $('[data-stage-next]'); if (b && !locked) b.disabled = false; }, wait - serverNow());
    } else if (Array.isArray(next?.options) && next.options.length) {
      actions = next.options.map((o, i) => `<button class="${cls('btn', i === 0 ? 'btn--primary' : 'btn--ghost')}" type="button" data-stage-choice="${esc(o)}">${esc(labels[o] || o)}</button>`).join('');
    }
    const msg = why ? `<p class="stage__err">${icon('hazard-sign')}<span>${esc(why)}</span></p>` : '';
    // The stamp lands over the art; what it did and what comes next sit in the thumb zone (play.css lays them out). A
    // stamp with more on it than the grade ("PERFECT −0:12") is set smaller, so it fits across a phone.
    const long = String(text).length > 9;
    resultEl.innerHTML = `${showStamp ? `<div class="stage__stamp">${stampHtml(type, text, { extra: long ? 'stamp--long' : '' })}</div>` : ''}
      <div class="stage__after">${fx ? `<div class="stage__fxs">${fx}</div>` : ''}${msg}
      ${actions ? `<div class="stage__actions">${actions}</div>` : ''}</div>`;
    resultEl.hidden = false;
    stageEl.classList.add('has-result');
    stageEl.classList.toggle('is-noword', !!why);
    say(why ? (showStamp ? `${text}. ${why}` : why) : text);
    if (showStamp) {
      sfx(s?.sound || RESULT_SOUND[type] || 'tap', { delay: reduced ? 0 : STAMP_AT / 1000 });
      if (!reduced) setTimeout(() => { if (m.open) panel.classList.add('is-thud'); }, STAMP_AT);
    }
    const buttons = () => resultEl.querySelectorAll('[data-stage-next], [data-stage-choice], [data-stage-done]');
    const lock = () => { locked = true; for (const b of buttons()) b.disabled = true; };
    const unlock = () => {
      locked = false;
      for (const b of buttons()) b.disabled = b.hasAttribute('data-stage-next') && Number(next?.at) > serverNow();
    };
    resultEl.querySelector('[data-stage-done]')?.addEventListener('click', () => { lock(); m.close('done'); });
    resultEl.querySelector('[data-stage-next]')?.addEventListener('click', (e) => {
      if (locked) return;
      lock();
      // The director opens the next stage from the result; this one closes when it does.
      startPlay(rep.kind || play.kind, next.runId, { btn: e.currentTarget }).then((d) => { if (!d && m.open) unlock(); });
    });
    for (const b of resultEl.querySelectorAll('[data-stage-choice]')) {
      b.addEventListener('click', async () => {
        if (locked) return;
        lock();
        const data = await act('/play/next', { id: rep.id || play.id, choice: b.getAttribute('data-stage-choice') }, { btn: b });
        if (!data && m.open) unlock();
        if (data?.result?.report && m.open && current === ctl) showResult(data.result.report, null, '');
      });
    }
    (resultEl.querySelector('.btn:not(:disabled)') || panel).focus({ preventScroll: true });
    let keep = !!actions;
    if (rep && onReport) {
      try { keep = !!onReport(rep, ctl, play) || keep; } catch (e) { console.warn('[stage] onReport failed', e); }
    }
    if (!keep) closeTimer = setTimeout(() => m.close('done'), (reduced ? 0 : STAMP_AT + 180) + CLOSE_AFTER);
  }

  // ── closing ──
  /**
   * The moment a close is asked for (Esc, the X, Done, another stage): no input counts from here on, even while the
   * sheet fades out. Before the round was over it is a neutral forfeit (another stage taking over is the server's to
   * forfeit, on its own start).
   */
  function shut(why) {
    const was = state;
    state = 'closed';
    cancelAnimationFrame(raf);
    clearTimeout(closeTimer);
    clearTimeout(earlyTimer);
    gest?.destroy();
    gest = null;
    keyHeld = null;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKey, true);
    window.removeEventListener('blur', letGo);
    document.removeEventListener('visibilitychange', onVisibility);
    if ((was === 'loading' || was === 'ready' || was === 'playing') && why !== 'replaced') {
      sfx('close');
      if (!local && play.id) post('/play/forfeit', { id: play.id }, { quiet: true }).then((d) => d?.view && setView(d.view)).catch(refreshAfterError);
      // The kind's word for a round given up (Work It: the round is spent), once the sheet is on its way out.
      if (!local && hook.given) toast(hook.given, 'info', { ic: 'exit-door' });
    }
  }
  /** The sheet is gone (after its fade): the renderer goes, and closed resolves to the report. */
  function ended() {
    if (state !== 'closed') shut('done');
    try { r?.destroy(); } catch (e) { console.warn('[stage] destroy failed', e); }
    resolve(report);
  }

  const ctl = {
    play,
    closed,
    get report() { return report; },
    /** The grade this page gave the inputs it sent (null until the round is over). */
    get graded() { return graded; },
    /** The inputs the stage sent (null until the round is over). */
    get inputs() { return sent; },
    close: (why = 'done') => m.close(why)
  };
  return ctl;
}
