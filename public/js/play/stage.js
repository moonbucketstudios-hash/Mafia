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
import { icon, medal, openModal } from '../ui.js';
import { post } from '../api.js';
import { act, refreshAfterError } from '../actions.js';
import { setView, serverNow, store } from '../store.js';
import { sfx, sfxPrefs } from '../sfx.js';
import { capture } from '../gesture.js';
import { STAMPS, stampHtml } from '../outcome.js';
import { stageLook, reportHook } from './kinds/index.js';

/** The kicker's first words per play kind (a kind's stage() hook can say more: "Narcotics · Round 1 of 2"). */
const KICKER = { work: 'Work it', tip: 'Street tip', squeeze: 'The squeeze', chase: 'The getaway', yard: 'Do your time', drill: 'Drill' };
/** How each engine looks by default, per art (a skin can pick another art: the NEEDLE's gauge). */
const LOOKS = {
  needle: {
    sweep: { title: 'Lift a Wallet', icon: 'robber-hand', hint: 'Tap when the hand crosses the red' },
    gauge: { title: 'Lean on Him', icon: 'brass-knuckles', hint: 'Tap when the needle is in the red' }
  },
  pour: { scale: { title: 'Bag It', icon: 'powder-bag', hint: 'Hold to pour. It keeps settling after you let go' } }
};
const FIRST_ART = { needle: 'sweep', pour: 'scale' };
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

const renderers = new Map();
/** The renderer module for an engine (loaded once, on first use: a new engine needs no change here). */
function loadRenderer(id) {
  if (!/^[a-z]{2,16}$/.test(String(id))) return Promise.reject(new Error('Unknown engine.'));
  if (!renderers.has(id)) {
    renderers.set(id, import(`./engines/${id}.js`).then((m) => m.default || m.mount).catch((e) => {
      renderers.delete(id);
      throw e;
    }));
  }
  return renderers.get(id);
}
/** Fetches an engine's renderer ahead of time (a card that is about to start a play). */
export const preloadEngine = (id) => loadRenderer(id).catch(() => null);

/** One effect of a play as a chip: "−0:12 on the clock", "+$1,050", "+2 heat". */
function effectChip({ k, v }) {
  const n = Number(v) || 0;
  if (!n) return '';
  const span = (ms) => clock(Math.abs(ms) / 1000);
  const map = {
    time: ['stopwatch', `${n < 0 ? '−' : '+'}${span(n)} on the clock`, n < 0],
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

/** Whether a stage is open. */
export const stageOpen = () => !!current;

/**
 * The body of POST /api/play/start: { kind, ref }, plus reduced: true when this device asks for reduced motion (the
 * server then deals the slower pace: the NEEDLE sweeps 1.4× slower).
 */
export function startBody(kind, ref) {
  return { kind, ...(ref == null ? {} : { ref: String(ref) }), ...(prefersReducedMotion() ? { reduced: true } : {}) };
}

/**
 * Starts a play from a button (a kind's data-act action, the stage's Next job ›): POST /api/play/start through act(),
 * so the view lands and the director opens the stage from the result. opts go to act ({ btn }).
 */
export const startPlay = (kind, ref, opts = {}) => act('/play/start', startBody(kind, ref), opts);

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
  ctl.closed.then(() => { if (current === ctl) current = null; });
  if (prev) prev.close('replaced');
  return ctl;
}

function mountStage(play, { onReport, local, reduced: wantReduced }) {
  const engine = engineFor(play.engine);
  const params = play.params || {};
  const meta = play.meta && typeof play.meta === 'object' ? play.meta : {};
  const reduced = !!(wantReduced || params.reduced);
  const v = store.view;
  const hook = stageLook(play, v, serverNow()) || {};
  const looks = LOOKS[play.engine] || {};
  const skinArt = typeof play.skin === 'object' ? play.skin?.art : play.skin;
  const art = [hook.art, skinArt, params.art].find((a) => a && looks[a]) || FIRST_ART[play.engine] || 'default';
  const look = { ...(looks[art] || { title: 'On the job', icon: 'stopwatch', hint: 'Tap' }), ...(typeof play.skin === 'object' ? play.skin : {}), ...hook };
  const round = meta.round && meta.of > 1 ? ` · Round ${meta.round} of ${meta.of}` : '';
  const kicker = hook.kicker || `${KICKER[play.kind] || 'On the job'}${round}`;
  const practice = !!params.practice;

  // The time base: GO is goAt on the server's clock; locally it is now + (goAt − the server's now).
  const lead = Math.max(0, (Number(play.goAt) || 0) - (Number.isFinite(play.now) ? play.now : serverNow()));
  const t0 = performance.now() + lead;
  const now = () => performance.now() - t0;
  const limit = Number.isFinite(play.deadline) && Number.isFinite(play.goAt) ? play.deadline - play.goAt : (engine?.limitMs?.(params) || 6000);
  // The full 3-2-1 for the long lead (an engine's first plays: 1,200 ms, plus the 2 s demo on a practice round).
  const full = typeof meta.countdown === 'boolean' ? meta.countdown : lead - (practice ? 2000 : 0) >= 1100;

  let state = 'loading'; // loading → ready → playing → finishing → result → closed
  let r = null; // the mounted renderer
  let gest = null;
  let raf = 0;
  let keyDown = false;
  let shown = '';
  let report = null;
  let graded = null; // the grade on this page, for the inputs sent (the instant feedback; the sandbox compares it)
  let sent = null; // the inputs sent
  let closeTimer = 0;
  let resolve;
  const closed = new Promise((res) => { resolve = res; });

  const m = openModal({
    kind: 'stage',
    label: look.title,
    extra: cls('modal--stage', reduced && 'is-reduced'),
    dismissible: true,
    focus: '.stage__thumb',
    onClose: (why) => ended(why),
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

  /** GO: from the first frame at or past it, or from an input that lands before that frame does. */
  function go() {
    state = 'playing';
    stageEl.classList.add('is-live');
    sfx('carriage');
    say('Go');
  }

  // ── input ──
  function press(t) {
    thumb.classList.add('is-down');
    if (state === 'ready' && t >= 0) go();
    if (state === 'playing' && t >= 0) r?.press?.(Math.round(t));
  }
  function release(t) {
    thumb.classList.remove('is-down');
    if (state === 'playing') r?.release?.(Math.round(Math.max(0, Math.min(t, limit))));
  }
  const onKey = (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    if (!m.open || state === 'result' || state === 'closed') return;
    // The X keeps its own Enter and Space; everything else on the stage is the thumb.
    if (e.target?.closest?.('button, a, input') && !e.target.closest('.stage__thumb')) return;
    e.preventDefault();
    if (e.type === 'keydown') {
      if (e.repeat || keyDown) return;
      keyDown = true;
      press(now());
    } else if (keyDown) {
      keyDown = false;
      release(now());
    }
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('keyup', onKey, true);
  gest = capture(playEl, { press: (i) => press(i.t), release: (i) => release(i.t) }, { clock: now });

  // ── the loop (only while open) ──
  function countdown(t) {
    let text = '';
    let kind = '';
    if (t < 0) {
      const left = -t;
      if (full && left <= 1200) { text = String(Math.min(3, Math.max(1, Math.ceil(left / 400)))); kind = 'num'; }
      else if (!full && left <= 900) { text = 'Ready'; kind = 'ready'; }
      else if (practice) { text = 'Watch'; kind = 'watch'; }
    } else if (t < GO_FOR) {
      text = 'Go';
      kind = 'go';
    }
    if (text === shown) return;
    shown = text;
    countEl.innerHTML = text ? `<span class="stage__cd stage__cd--${kind}">${esc(text)}${kind === 'ready' ? '<i>…</i>' : ''}</span>` : '';
  }
  function frame() {
    raf = 0;
    if (!m.open || state === 'closed') return;
    const t = now();
    countdown(t);
    if (state === 'ready' && t >= 0) go();
    if (r && (state === 'ready' || state === 'playing')) {
      try { r.frame?.(t); } catch (e) { console.warn('[stage] frame failed', e); }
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
  async function finish(why) {
    if (state !== 'playing') return;
    state = 'finishing';
    const elapsed = Math.round(Math.max(0, now()));
    const t = Math.min(elapsed, limit);
    gest?.destroy();
    gest = null;
    keyDown = false;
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
      try {
        const data = await post('/play/finish', { id: play.id, inputs }, { quiet: true });
        if (data.view) setView(data.view);
        report = data.result?.report || null;
      } catch (e) {
        error = e.message || 'The line went dead.';
        refreshAfterError(e);
      }
    }
    await beat;
    if (!m.open) return;
    showResult(report, graded, error);
  }

  function showResult(rep, graded, error) {
    state = 'result';
    const type = rep?.grade || graded?.grade || 'MISS';
    const s = Object.hasOwn(STAMPS, type) ? STAMPS[type] : null;
    const text = rep?.stamp || s?.label || type;
    const fx = (rep?.effects || []).map(effectChip).join('');
    const next = rep?.next || null;
    const labels = { walk: 'Walk away', again: 'Again', ...(hook.nextLabels || {}) };
    let actions = '';
    if (error || !engine) {
      actions = `<button class="btn btn--ghost" type="button" data-stage-done>${icon('exit-door')}Close</button>`;
    } else if (next?.runId) {
      const wait = Number(next.at) > serverNow() ? next.at : 0;
      actions = `<button class="btn btn--primary" type="button" data-stage-next${wait ? ' disabled' : ''}>${wait ? `<span class="fuse fuse--btn" data-fuse="${serverNow()}:${wait}" style="--fuse:1"></span>` : ''}Next job<span aria-hidden="true">›</span></button>
        <button class="btn btn--ghost" type="button" data-stage-done>Done</button>`;
      if (wait) setTimeout(() => { const b = $('[data-stage-next]'); if (b) b.disabled = false; }, wait - serverNow());
    } else if (Array.isArray(next?.options) && next.options.length) {
      actions = next.options.map((o, i) => `<button class="${cls('btn', i === 0 ? 'btn--primary' : 'btn--ghost')}" type="button" data-stage-choice="${esc(o)}">${esc(labels[o] || o)}</button>`).join('');
    }
    const msg = error ? `<p class="stage__err">${icon('hazard-sign')}<span>${esc(error)}</span></p>` : '';
    resultEl.innerHTML = `${rep || graded ? `<div class="stage__stamp">${stampHtml(type, text)}</div>` : ''}
      ${fx ? `<div class="stage__fxs">${fx}</div>` : ''}${msg}
      ${actions ? `<div class="stage__actions">${actions}</div>` : ''}`;
    resultEl.hidden = false;
    stageEl.classList.add('has-result');
    say(error ? `${text}. ${error}` : text);
    if (rep || graded) {
      sfx(s?.sound || RESULT_SOUND[type] || 'tap', { delay: reduced ? 0 : STAMP_AT / 1000 });
      if (!reduced) setTimeout(() => { if (m.open) panel.classList.add('is-thud'); }, STAMP_AT);
    }
    resultEl.querySelector('[data-stage-done]')?.addEventListener('click', () => m.close('done'));
    resultEl.querySelector('[data-stage-next]')?.addEventListener('click', (e) => {
      // The director opens the next stage from the result; this one closes when it does.
      startPlay(rep.kind || play.kind, next.runId, { btn: e.currentTarget });
    });
    for (const b of resultEl.querySelectorAll('[data-stage-choice]')) {
      b.addEventListener('click', async () => {
        const data = await act('/play/next', { id: rep.id || play.id, choice: b.getAttribute('data-stage-choice') }, { btn: b });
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
  function ended(why) {
    const was = state;
    state = 'closed';
    cancelAnimationFrame(raf);
    clearTimeout(closeTimer);
    gest?.destroy();
    gest = null;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', onKey, true);
    try { r?.destroy(); } catch (e) { console.warn('[stage] destroy failed', e); }
    // Esc or the X before the round was over: a neutral forfeit (another stage taking over is the server's to forfeit).
    if ((was === 'loading' || was === 'ready' || was === 'playing') && why !== 'replaced') {
      sfx('close');
      if (!local && play.id) post('/play/forfeit', { id: play.id }, { quiet: true }).then((d) => d?.view && setView(d.view)).catch(refreshAfterError);
    }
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
