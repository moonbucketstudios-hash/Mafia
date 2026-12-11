// The Squeeze (docs/plays/squeeze.md, PLAN §3.3): hold to collect more, inside the operation report. A single collect
// of a job that qualifies comes back with outcome.squeeze; outcomeExtra adds the squeeze row between the report's
// figures and its buttons: the counterpart's face with his tells drawn over it, what he says, the take climbing, and
// a round Hold to squeeze button. Press and hold (a finger, the mouse, or Space or Enter on the button): the blood ring
// fills over 3.2 s, the Take figure rolls up live, and a heartbeat knock quickens on a fixed curve (it knows nothing
// of where he snaps). He flares at the times the server dealt (public: a bluff looks the same as the real one); let go
// and the hold goes to POST /api/play/finish { id, inputs: { holdMs } }, which says what it was worth: SQUEEZED,
// FOLDED or WALKED. Ignoring the row (Back to work, or closing the report) keeps exactly today's result: the squeeze
// lapses on the server with no effect.
import { isLive } from '/shared/play/features.js';
import { HOLD, bonusAt } from '/shared/play/hold.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, prefersReducedMotion } from '../../util.js';
import { icon, toast } from '../../ui.js';
import { post } from '../../api.js';
import { serverNow, setView } from '../../store.js';
import { refreshAfterError } from '../../actions.js';
import { sfx, sfxPrefs } from '../../sfx.js';
import { capture, eventAge } from '../../gesture.js';
import { holdRing, tellsSvg, bubbleSvg, moodFaces, beatGap, holdUid } from '../engines/hold.js';

/** Timings (ms). */
export const SQZ_UI_MS = Object.freeze({
  arm: 1100, // the button wakes once the Take has counted up (outcome.js: 380 + 700 ms)
  armReduced: 200,
  closeBefore: 4000, // the row is not offered, and the button goes quiet, this long before the window ends
  slip: 250, // a press shorter than this is a slip: nothing is sent, the button waits for a real hold
  send: 8000 // give up on the line after this long
});

/** Every word the row shows (test/squeeze.test.js runs them through copyCheck). */
export const SQUEEZE_UI = Object.freeze({
  kicker: 'The squeeze',
  aria: 'Hold to squeeze {who} for more',
  hold: 'Hold',
  holdSub: 'to squeeze',
  heldSub: 'let go',
  slip: 'hold it down',
  sending: 'counting it out',
  coach: 'Hold to squeeze. Let go before he snaps.',
  steady: 'Steady hands ×{n}',
  flareSay: '{name} is losing his temper.',
  respect: 'Respect +{n}',
  promoted: 'Promoted: {title}',
  walkedNote: '{money} from your stash',
  late: 'Too late. He already put it away.',
  gone: 'That squeeze is gone.',
  noLine: 'The line went dead. This squeeze may not have counted.',
  sayResult: {
    SQUEEZED: 'You squeezed out {money} more.',
    FOLDED: 'He folded: {money} more.',
    WALKED: 'He walked and kept {money}.'
  },
  // The report closed before the answer came back (Back to work right after letting go): said in a toast instead.
  toast: {
    SQUEEZED: 'The squeeze: {money} more into the stash.',
    FOLDED: 'He folded: {money} more into the stash.',
    WALKED: 'He walked: {money} from your stash.'
  },
  stamp: { SQUEEZED: 'Squeezed', FOLDED: 'He folded', WALKED: 'He walked' }
});

const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? vars[k] : m));

/**
 * The report's line with the take it names moved to `total` ("$144 richer" → "$170 richer"), so the line and the Take
 * figure never disagree; a line that names no take comes back as it was. The server wrote the take with the same
 * formatMoney (OUTCOME_LINES' {payout}); a longer amount that merely starts with it ("$1,440", "$144K") is left alone.
 */
export function lineAt(line, base, total) {
  const was = formatMoney(Math.round(Number(base) || 0));
  if (typeof line !== 'string' || !line || !(Number(base) > 0)) return line;
  const at = new RegExp(`${was.replace(/[$.,]/g, '\\$&')}(?!\\w|[.,]\\d)`, 'g');
  return line.replace(at, () => formatMoney(Math.max(0, Math.round(Number(total) || 0))));
}

const STAMP_ICON = { SQUEEZED: 'take-my-money', FOLDED: 'hand-ok', WALKED: 'broken-skull' };
const RESULTS = new Set(['SQUEEZED', 'FOLDED', 'WALKED']);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Whether this outcome carries a squeeze the player can still take: live, a clean or sideways job, time left. */
function offered(o, now = serverNow()) {
  const q = o?.squeeze;
  if (!isLive('squeeze') || !isObj(q) || typeof q.id !== 'string' || !q.id) return false;
  if (o.type !== 'success' && o.type !== 'botched') return false;
  if (!(Number(q.base) > 0) || !Number.isFinite(Number(q.until))) return false;
  return now < Number(q.until) - SQZ_UI_MS.closeBefore;
}

function rowHtml(q) {
  const id = holdUid();
  const name = q.who?.name || 'He';
  const streak = Math.max(0, Math.floor(Number(q.streak) || 0));
  return `<section class="sqz" data-sqz="${esc(q.id)}" data-state="wait" aria-label="${esc(SQUEEZE_UI.kicker)}">
      <div class="sqz__face" aria-hidden="true">${moodFaces(q.who, 80)}${tellsSvg(id)}<span class="sqz__flash"></span></div>
      <div class="sqz__head"><span class="sqz__kicker">${esc(SQUEEZE_UI.kicker)}</span><em class="sqz__chip" data-sqz-chip${streak ? '' : ' hidden'}>${esc(fill(SQUEEZE_UI.steady, { n: streak }))}</em></div>
      <div class="sqz__say">${bubbleSvg()}<p class="sqz__line" data-sqz-line>${esc(q.line || '')}</p></div>
      <div class="sqz__sum"><b class="sqz__gain" data-sqz-gain></b><span class="sqz__note" data-sqz-note></span></div>
      <div class="sqz__hold">
        <button class="sqz__btn" type="button" data-sqz-btn data-sfx="self" aria-disabled="true" aria-label="${esc(fill(SQUEEZE_UI.aria, { who: q.who?.npc ? name : name.replace(/^The /, 'the ') }))}">
          ${holdRing(id)}
          <span class="sqz__cap">${icon('fist', 'sqz__ic sqz__ic--rest')}${icon('take-my-money', 'sqz__ic sqz__ic--held')}${icon('broken-skull', 'sqz__ic sqz__ic--walk')}<b data-sqz-cap>${esc(SQUEEZE_UI.hold)}</b><em data-sqz-sub>${esc(SQUEEZE_UI.holdSub)}</em></span>
        </button>
        <svg class="sqz__fx" viewBox="0 0 100 100" aria-hidden="true" data-sqz-fx></svg>
      </div>
      ${q.coach ? `<p class="sqz__coach">${icon('fist')}${esc(SQUEEZE_UI.coach)}</p>` : ''}
      <p class="sr-only" aria-live="polite" data-sqz-say></p>
    </section>`;
}

/** Ember sparks out of the hold button (the fx layer over it, 0..100 each way), like the needle's. */
function sparks(fx, x, y, n = 9) {
  let html = '';
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 360 + Math.random() * 30;
    const d = 16 + Math.random() * 22;
    html += `<g transform="translate(${x} ${y}) rotate(${a.toFixed(1)})"><line class="spark" x1="0" y1="0" x2="${(3 + Math.random() * 3).toFixed(1)}" y2="0" style="--d:${d.toFixed(0)}px;animation-delay:${k * 14}ms"/></g>`;
  }
  fx.innerHTML = html;
}

function vibrate(ms) {
  if (!sfxPrefs().on || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try { navigator.vibrate(ms); } catch { /* not allowed here */ }
}

/** Restarts a one-shot CSS animation class on `el`. */
function kick(el, name) {
  el.classList.remove(name);
  void el.getBoundingClientRect();
  el.classList.add(name);
}

function wire(panel, modal, q) {
  const row = panel.querySelector('.sqz[data-sqz]');
  if (!row) return;
  const $ = (sel) => row.querySelector(sel);
  const btn = $('[data-sqz-btn]');
  const ring = [...row.querySelectorAll('.hring__fill, .hring__glow')];
  const capEl = $('[data-sqz-cap]');
  const subEl = $('[data-sqz-sub]');
  const gainEl = $('[data-sqz-gain]');
  const noteEl = $('[data-sqz-note]');
  const lineEl = $('[data-sqz-line]');
  const chipEl = $('[data-sqz-chip]');
  const sayEl = $('[data-sqz-say]');
  const fx = $('[data-sqz-fx]');
  const take = panel.querySelector('.ostat--pay b');
  // The report's own line names the take too ("$144 richer"): it follows the Take figure.
  const story = panel.querySelector('.outcome__line');
  const told = story?.textContent || '';
  const reduced = prefersReducedMotion();
  const params = { full: Number(q.full) || HOLD.fullMs, cap: HOLD.cap, exp: HOLD.exp };
  const full = params.full;
  const base = Math.round(Number(q.base) || 0);
  const flares = (Array.isArray(q.flares) ? q.flares : []).filter((t) => Number.isFinite(t) && t >= 0 && t < full).sort((a, b) => a - b);
  const name = q.who?.name || 'He';
  /** The Take figure, and the line's take with it, at `total`. */
  const showTake = (total) => {
    if (take) take.textContent = formatMoney(total, { sign: true });
    if (story && told) story.textContent = lineAt(told, base, total);
  };
  let state = 'wait'; // wait → ready → held → sending → done, or gone
  let down = 0;
  let raf = 0;
  let nextBeat = 0;
  let flareAt = 0;
  let keyHeld = null;
  let slipTimer = 0;
  let landed = null; // { at, rep }: the result on the row, and when it landed there
  const SEEN_MS = 1500; // a report closed sooner than this after the result landed: the result is said again, in a toast
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const say = (text) => { sayEl.textContent = text; };

  function setState(s) {
    state = s;
    row.dataset.state = s;
    btn.setAttribute('aria-disabled', s === 'ready' || s === 'held' ? 'false' : 'true');
  }

  function draw(h) {
    const p = Math.min(1, Math.max(0, h / full));
    const off = (100 - p * 100).toFixed(2);
    for (const c of ring) c.style.strokeDashoffset = off;
    row.style.setProperty('--tension', p.toFixed(3));
    const frac = bonusAt(params, h);
    const gain = Math.round(base * frac);
    gainEl.textContent = formatMoney(gain, { sign: true });
    capEl.textContent = `+${Math.round(frac * 100)}%`;
    showTake(base + gain);
  }

  function flare() {
    row.classList.add('is-hot');
    lineEl.textContent = q.flare || lineEl.textContent;
    kick(row, 'is-flare');
    later(() => row.classList.remove('is-flare'), 520);
    sfx('knock', { gain: 1, free: true });
    vibrate(30);
    say(fill(SQUEEZE_UI.flareSay, { name }));
  }

  function tick() {
    raf = 0;
    if (state !== 'held') return;
    // The report is closing (Esc, the X) with the button still down: the squeeze lapses, nothing is sent.
    if (!modal.open) { lapse(); return; }
    const h = performance.now() - down;
    draw(h);
    if (h >= nextBeat && nextBeat < full) {
      // The heartbeat: a fixed curve from the press (beatGap), never the snap. A late frame skips beats, never stacks them.
      sfx('knock', { gain: 0.3, cut: 0.26, free: true });
      kick(row, 'is-beat');
      while (nextBeat <= h) nextBeat += beatGap(nextBeat);
    }
    while (flareAt < flares.length && h >= flares[flareAt]) {
      flareAt += 1;
      flare();
    }
    if (h >= full) { release(down + full); return; }
    raf = requestAnimationFrame(tick);
  }

  function press(t) {
    if (state !== 'ready') return;
    clearTimeout(slipTimer);
    setState('held');
    down = Math.min(t, performance.now());
    nextBeat = 0;
    flareAt = 0;
    row.classList.add('is-held');
    row.classList.remove('is-hot', 'is-slip');
    lineEl.textContent = q.line || '';
    subEl.textContent = SQUEEZE_UI.heldSub;
    $('.sqz__coach')?.classList.add('is-done');
    vibrate(10);
    tick();
  }

  function rest() {
    for (const c of ring) c.style.strokeDashoffset = '';
    row.style.setProperty('--tension', '0');
    row.classList.remove('is-held', 'is-hot');
    capEl.textContent = SQUEEZE_UI.hold;
    gainEl.textContent = '';
    lineEl.textContent = q.line || '';
    showTake(base);
  }

  /** The report went with the button held: no grade, no sound; the squeeze lapses on the server like an ignored one. */
  function lapse() {
    cancelAnimationFrame(raf);
    raf = 0;
    setState('gone');
  }

  function release(t) {
    if (state !== 'held') return;
    if (!modal.open) { lapse(); return; } // let go after the report was closed: that never counts
    cancelAnimationFrame(raf);
    raf = 0;
    const holdMs = Math.max(0, Math.min(full, Math.round(t - down)));
    if (holdMs < SQZ_UI_MS.slip) {
      // A tap, not a hold: nothing is sent, and the button waits for a real one.
      setState('ready');
      rest();
      subEl.textContent = SQUEEZE_UI.slip;
      kick(row, 'is-slip');
      sfx('deny', { gain: 0.35 });
      slipTimer = setTimeout(() => { if (state === 'ready') subEl.textContent = SQUEEZE_UI.holdSub; }, 1600);
      return;
    }
    draw(holdMs);
    send(holdMs);
  }

  async function send(holdMs) {
    setState('sending');
    row.classList.remove('is-held');
    subEl.textContent = SQUEEZE_UI.sending;
    let rep = null;
    let err = null;
    try {
      const data = await post('/play/finish', { id: q.id, inputs: { holdMs } }, { quiet: true, timeoutMs: SQZ_UI_MS.send });
      if (data.view) setView(data.view);
      rep = data.result?.report || null;
    } catch (e) {
      err = e;
      refreshAfterError(e);
    }
    if (!modal.open) {
      // Closed while the answer was on its way: the stash has already moved, so say by how much.
      if (rep && RESULTS.has(rep.grade)) tell(rep);
      return;
    }
    if (rep && RESULTS.has(rep.grade)) result(rep);
    else if (err) quiet(err.code === 'network' || err.code === 'timeout' ? SQUEEZE_UI.noLine : SQUEEZE_UI.gone);
    else quiet(rep?.refused || (rep?.grade === 'EXPIRED' ? SQUEEZE_UI.late : SQUEEZE_UI.gone));
  }

  /** The squeeze ended with nothing paid either way: the take is back where it was. */
  function quiet(text) {
    setState('gone');
    rest();
    row.classList.add('is-gone');
    noteEl.textContent = text;
    capEl.textContent = '';
    subEl.textContent = '';
    gainEl.textContent = '';
    say(text);
  }

  /** The result in a toast: the report is gone, or went before anyone could read the row. */
  function tell(rep) {
    const cash = Math.round(Number(rep.cash) || 0);
    toast(fill(SQUEEZE_UI.toast[rep.grade], { money: formatMoney(Math.abs(cash)) }), rep.grade === 'WALKED' ? 'error' : 'money', { ic: STAMP_ICON[rep.grade] });
    sfx(rep.grade === 'WALKED' ? 'deny' : 'coins');
  }

  function result(rep) {
    setState('done');
    landed = { at: performance.now(), rep };
    const g = rep.grade;
    const cash = Math.round(Number(rep.cash) || 0);
    const respect = Math.max(0, Math.round(Number(rep.respect) || 0));
    const money = formatMoney(Math.abs(cash));
    row.classList.remove('is-held', 'is-hot');
    row.classList.add(`is-${g.toLowerCase()}`);
    if (rep.line) lineEl.textContent = rep.line;
    capEl.textContent = g === 'WALKED' ? '' : `+${Math.max(0, Number(rep.pct) || 0)}%`;
    subEl.textContent = '';
    gainEl.textContent = formatMoney(cash, { sign: true });
    const notes = [];
    if (g === 'WALKED') notes.push(fill(SQUEEZE_UI.walkedNote, { money }));
    if (respect) notes.push(fill(SQUEEZE_UI.respect, { n: formatNumber(respect) }));
    if (rep.rankUp?.to?.title) notes.push(fill(SQUEEZE_UI.promoted, { title: rep.rankUp.to.title }));
    noteEl.textContent = notes.join(' · ');
    if (g === 'WALKED') {
      for (const c of ring) c.style.strokeDashoffset = '0';
    }
    showTake(base + cash);
    take?.classList.add(g === 'WALKED' ? 'sqz-take--down' : 'sqz-take--up');
    const streak = Math.max(0, Math.floor(Number(rep.streak) || 0));
    if (chipEl) {
      chipEl.hidden = !streak;
      chipEl.textContent = fill(SQUEEZE_UI.steady, { n: streak });
      if (streak) kick(chipEl, 'is-bump');
    }
    // The stamp lands; the sounds follow it.
    // On the ring, where the button was: his face and his last words stay in view.
    const words = g === 'SQUEEZED' ? `${esc(SQUEEZE_UI.stamp.SQUEEZED)}<small>+${Math.max(0, Number(rep.pct) || 0)}%</small>` : esc(SQUEEZE_UI.stamp[g]);
    $('.sqz__coach')?.remove();
    $('.sqz__hold').insertAdjacentHTML('beforeend', `<div class="${cls('stamp', 'sqz__stamp', `sqz__stamp--${g.toLowerCase()}`)}" aria-hidden="true">${icon(STAMP_ICON[g])}<span>${words}</span></div>`);
    say(fill(SQUEEZE_UI.sayResult[g], { money }));
    if (g === 'WALKED') {
      sfx('deny');
      sfx('sting', { delay: 0.3 });
      vibrate(60);
      if (!reduced) kick(row, 'is-shake');
    } else {
      if (g === 'FOLDED') sfx('rankup', { delay: 0.12 });
      else sfx((Number(rep.pct) || 0) < 10 ? 'coins' : 'cash', { delay: 0.12 });
      vibrate(20);
      if (!reduced) sparks(fx, 50, 50, g === 'FOLDED' ? 14 : 9);
    }
  }

  function gone(text) {
    if (state !== 'wait' && state !== 'ready') return;
    quiet(text);
  }

  const gest = capture(btn, {
    press: (i) => press(i.t),
    release: (i) => release(i.t)
  }, { clock: () => performance.now() });
  btn.addEventListener('click', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || keyHeld) return;
    keyHeld = e.key;
    press(performance.now() - eventAge(e));
  });
  btn.addEventListener('keyup', (e) => {
    if (e.key !== keyHeld) return;
    e.preventDefault();
    keyHeld = null;
    release(performance.now() - eventAge(e));
  });
  btn.addEventListener('blur', () => {
    if (!keyHeld) return;
    keyHeld = null;
    release(performance.now());
  });

  later(() => { if (state === 'wait') setState('ready'); }, reduced ? SQZ_UI_MS.armReduced : SQZ_UI_MS.arm);
  later(() => gone(SQUEEZE_UI.late), Math.max(0, Number(q.until) - SQZ_UI_MS.closeBefore - serverNow()));
  modal.closed.then(() => {
    // Back to work a moment after letting go: the row's answer was only on screen for a blink, so it is said again.
    if (landed && performance.now() - landed.at < SEEN_MS + 220) tell(landed.rep);
    for (const t of timers) clearTimeout(t);
    clearTimeout(slipTimer);
    cancelAnimationFrame(raf);
    gest.destroy();
    state = 'closed';
  });
}

export default {
  kind: 'squeeze',
  runExtras: () => '',
  railCards: () => [],
  blockerExtras: () => '',
  pocketPill: () => '',
  /** The squeeze row in the operation report of a single collect that dealt one (outcome.squeeze). */
  outcomeExtra(o) {
    if (!offered(o)) return null;
    const q = o.squeeze;
    return { html: rowHtml(q), wire: (panel, modal) => wire(panel, modal, q) };
  },
  stage: () => null,
  onReport: null,
  stamps: {},
  actions: {}
};
