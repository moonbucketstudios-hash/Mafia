// Do Your Time (docs/plays/yard.md): what a boss in County can still do about the sentence, on the page. While jailed,
// the jail banner (Operations and the Hideout) gets a "Do your time" row with two buttons: the one phone call (the
// ROTARY: cuts 20% of the time left and of the bail, 35% with a Lawyer) and, from the second sentence on, the envelope
// across the visiting table (the GUARD: cuts 30%, or adds 15% when the guard catches it). Each button shows its
// attempts as pips and, when it is spent or not worth it, says why in the server's own words (shared/play/yard.js
// yardOptions). The stage shows the call as "Call Ferro" and the envelope as "Slip the Guard"; when a call connects,
// Ferro's line types out under the stamp, and the sentence card under the chips shows County's clock rolling from the
// time the boss had to the time he has now (sentenceCard; The Getaway's stage puts one under its stamp too).
//
// The same row also sits in the operation report of a bust or a raid that put the boss in County, when there is
// something it can do right now (outcomeExtra; after a chase, The Getaway's report adds it once the chase has landed,
// so a boss who got boxed in can make the call at once). A start from the report closes the report under the stage,
// so the round ends back on the page with the banner.
//
// With LIVE.yard off every hook here is empty, and the pages look exactly as before.
import { isLive } from '/shared/play/features.js';
import { yardOptions, yardOf, YARD, YARD_REFS } from '/shared/play/yard.js';
import { bailCost } from '/shared/formulas.js';
import { formatMoney } from '/shared/format.js';
import { esc, cls, clock } from '../../util.js';
import { icon, npcPortrait, closeModalsIn, onModalClosed, toast } from '../../ui.js';
import { typewriter } from '../../dialogue.js';
import { store, serverNow, subscribe } from '../../store.js';
import { startPlay } from '../start.js';

/** Every word the page shows for Do Your Time (test/yard.test.js runs them through copyCheck). */
export const YARD_UI = Object.freeze({
  kicker: 'Do your time',
  call: 'Make your call',
  callUsed: 'Call made',
  envelope: 'Slip an envelope',
  envelopeUsed: 'Envelope spent',
  // The tag after the dot never wraps alone (no-break spaces): on a narrow phone the line breaks before "bail".
  callGain: (pct, lawyer) => `−${pct}% time and bail${lawyer ? '\u00a0·\u00a0lawyer' : ''}`,
  envGain: (pct) => `−${pct}% time and bail\u00a0·\u00a0risky`,
  short: (secs) => `Under ${secs} s left`,
  capped: 'Half the sentence is gone',
  sirens: 'Sirens first',
  cut: (pct) => `This sentence is ${pct}% shorter. It stops at ${Math.round(YARD.cap * 100)}%.`,
  cappedNote: 'Half this sentence is gone. That is as short as it gets.',
  firstNote: 'The envelope comes with your next sentence.',
  stage: {
    call: { kicker: 'Do your time · One call', title: 'Call Ferro', icon: 'rotary-phone', hint: 'Pull each number round to the stop. Dial it from memory' },
    callPractice: { kicker: 'Do your time · One call', title: 'Call Ferro', icon: 'rotary-phone', hint: 'Somebody scratched the number on the wall. Pull each hole to the stop' },
    envelope: { kicker: 'Do your time · Visiting room', title: 'Slip the Guard', icon: 'envelope', hint: 'Hold to slide the envelope while he looks away. Let go when he looks' },
    envelopePractice: { kicker: 'Do your time · Visiting room', title: 'Slip the Guard', icon: 'envelope', hint: 'Hold to slide it to your visitor. When his keys jingle, let go' }
  },
  ferro: 'Matteo Ferro',
  clockKicker: 'Carmine County · Time left',
  bail: 'Bail',
  walked: 'Walked free',
  done: 'Done',
  hungUp: 'You hung up. That call is spent.', // Esc or the X before the round was over
  pulledBack: 'You kept the envelope. That try is spent.'
});

const pct = (f) => Math.round(f * 100);
const SECONDS = (ms) => Math.round(ms / 1000);

/** Pips for an option's attempts: lit while unused. */
const pips = (o) => `<i class="yard__pips" aria-hidden="true">${Array.from({ length: o.max }, (_, k) => `<i class="${cls(k < o.max - o.used && 'is-left')}"></i>`).join('')}</i>`;

/**
 * One of the two buttons: its icon, what it does (or why not), its attempts. A live button also carries a silent
 * countdown to the moment too little time is left for it (`turn`): the page refreshes then (live.js data-cd-on), so the
 * button goes out when the server would start refusing it, not at the next poll. One waiting on the sirens carries one
 * to the end of their fuse (`fuse`), so it comes on when the chase is gone.
 */
function optionButton(o, { act, ic, label, used, gain, mins, turn, fuse }) {
  let sub = gain;
  if (!o.ok) {
    if (o.code === 'used') sub = used;
    else if (o.code === 'short') sub = YARD_UI.short(SECONDS(mins));
    else if (o.code === 'capped') sub = YARD_UI.capped;
    else if (o.code === 'chase') sub = YARD_UI.sirens;
  }
  const title = o.ok ? '' : ` title="${esc(o.why || '')}"`;
  return `<button class="${cls('btn', 'yard__btn', o.ok ? 'btn--ghost' : '')}" type="button" data-act="${act}"${o.ok ? '' : ' disabled'}${title} aria-label="${esc(`${label}. ${o.ok ? gain : o.why || sub}`)}">
      <i class="yard__ic" aria-hidden="true">${icon(ic)}</i>
      <i class="yard__txt"><strong>${esc(label)}</strong><small>${esc(sub)}</small></i>
      ${pips(o)}${o.ok && turn > 0 ? `<i hidden data-cd="${turn}" data-cd-on="refresh"></i>` : ''}${o.code === 'chase' && fuse > 0 ? `<i hidden data-cd="${fuse}" data-cd-on="refresh"></i>` : ''}
    </button>`;
}

/**
 * The "Do your time" row in the jail banner, or '' (free, or the feature is off). `report`: the row for an operation
 * report, only when the call or the envelope can start right now.
 */
export function yardRow(v, now, { report = false } = {}) {
  if (!isLive('yard')) return '';
  const o = yardOptions(v?.state, now);
  if (!o) return '';
  if (report && !o.call.ok && !(o.env.show !== false && o.env.ok)) return '';
  const until = Number(v.state.jail.until) || 0;
  // A chase on offer: the buttons wake when its fuse is out (a running one lands through the view).
  const chase = v.state.plays?.chase;
  const fuse = o.sirens && chase && !chase.started ? (Number(chase.until) || 0) + 250 : 0;
  const call = optionButton(o.call, {
    act: 'yard-call', ic: 'rotary-phone', label: YARD_UI.call, used: YARD_UI.callUsed,
    gain: YARD_UI.callGain(pct(o.call.frac), o.lawyer), mins: YARD.call.minLeftMs, turn: until - YARD.call.minLeftMs, fuse
  });
  const env = o.env.show === false ? '' : optionButton(o.env, {
    act: 'yard-envelope', ic: 'envelope', label: YARD_UI.envelope, used: YARD_UI.envelopeUsed,
    gain: YARD_UI.envGain(pct(o.env.frac)), mins: YARD.env.minLeftMs, turn: until - YARD.env.minLeftMs, fuse
  });
  const note = o.capped ? YARD_UI.cappedNote : o.cut > 0.005 ? YARD_UI.cut(pct(o.cut)) : '';
  return `<div class="${cls('yard', report && 'yard--report')}" data-yard>
      <i class="yard__kicker">${esc(YARD_UI.kicker)}</i>
      <div class="yard__btns">${call}${env}</div>
      ${note ? `<p class="yard__note">${esc(note)}</p>` : ''}
    </div>`;
}

/**
 * The operation report's panel lets its stamp spill over its edges (no scrolling). A report that grew taller than the
 * screen (the row on a chased bust at 360x740) scrolls instead, so its buttons stay in reach; one that fits keeps
 * today's look. Checked for every report once its rows are in and whenever it changes size (outcome.js keepInReach),
 whenever the row is drawn, and by The Getaway when a chase lands.
 */
export function fitReport(panel) {
  if (!panel?.isConnected || !panel.closest?.('.modal--outcome')) return;
  panel.classList.toggle('is-tall', panel.scrollHeight > panel.clientHeight + 1);
}

/** Busts and raids put the boss in County: their reports can carry the row. */
const JAIL_OUTCOMES = new Set(['busted', 'raid']);

/**
 * Puts the row in an open operation report (before its buttons) and keeps it in step with the view while the report
 * is open: posting bail or the clock running down takes it away. The Getaway calls it when a chase lands.
 */
export function reportRow(panel, modal) {
  if (!isLive('yard') || !panel || !modal) return;
  let last = null;
  const draw = (v) => {
    if (!modal.open || !panel.isConnected) return;
    const html = yardRow(v, serverNow(), { report: true });
    if (html !== last) {
      last = html;
      let box = panel.querySelector('.outcome__yard');
      if (!html) box?.remove();
      else {
        if (!box) {
          const at = panel.querySelector('.outcome__actions');
          at?.insertAdjacentHTML('beforebegin', '<div class="outcome__yard"></div>');
          box = panel.querySelector('.outcome__yard');
        }
        if (box) box.innerHTML = html;
      }
    }
    fitReport(panel);
  };
  draw(store.view);
  const off = subscribe(draw);
  const tick = setInterval(() => draw(store.view), 1000);
  modal.closed.then(() => { off(); clearInterval(tick); });
}

/** The operation report's row: a bust or a raid that left the boss in County, once any chase from it is settled. */
function outcomeRow(o, v) {
  if (!JAIL_OUTCOMES.has(o?.type)) return null;
  // SIRENS is up for this bust (or its chase is running): the boss may still get away. The Getaway adds the row when
  // the chase lands.
  const c = v?.state?.plays?.chase;
  if (o.chase?.id && c && c.id === o.chase.id) return null;
  const html = yardRow(v, serverNow(), { report: true });
  return html ? { html: `<div class="outcome__yard">${html}</div>`, wire: (panel, modal) => reportRow(panel, modal) } : null;
}

/**
 * A start from a button: the banner's, the report's or the jail chip's dialog (a sheet it sat in then goes, under the
 * stage that opened over it, so the round ends back on the page).
 */
async function start(ref, el) {
  const sheet = el?.closest?.('.modal--outcome, .modal--confirm');
  const d = await startPlay('yard', ref, { btn: el, engine: YARD_REFS[ref].engine });
  if (sheet && d?.result?.play) closeModalsIn(null, sheet.closest('.modal--outcome') ? '.modal--outcome' : '.modal--confirm');
  if (d?.result?.play) watchHangUp(ref, [...document.querySelectorAll('.modal--stage')].pop());
}

/**
 * Esc or the X before the round was over forfeits it, and the attempt was spent when it started: say so once the stage
 * has gone (the stage itself closes without a word on a forfeit). A round that reached its result (a stamp, or the
 * stage's own "No word") needs no line.
 */
let watched = null;
let hangWired = false;
function watchHangUp(ref, root) {
  watched = root ? { ref, root } : null;
  if (hangWired) return;
  hangWired = true;
  onModalClosed(() => {
    const w = watched;
    if (!w || w.root.isConnected) return;
    watched = null;
    if (w.root.querySelector('.stage__result:not([hidden])')) return;
    toast(w.ref === 'call' ? YARD_UI.hungUp : YARD_UI.pulledBack, 'info', { ic: w.ref === 'call' ? 'rotary-phone' : 'envelope' });
  });
}

const ROLL_MS = 700; // the clock rolling from the old time to the new
const ease = (k) => 1 - (1 - k) ** 3;

/**
 * County's clock around a move: `step`, the move as its chip shows it (whole seconds rounded up, signed, in ms), and
 * `at(k, t)`, the time left at `t` `k` of the way from the clock without the move (0) to the clock with it (1). The two
 * always read exactly `step` apart (util.js clock rounds both up the same way), whenever they are read. A boss who
 * walked (`until` at or before `now`) counts from the step down to nothing.
 */
export function sentenceClock(until, ms, now) {
  const d = Number(ms) || 0;
  const step = Math.sign(d) * Math.ceil(Math.abs(d) / 1000 - 1e-9) * 1000;
  const free = !(until > now);
  return { step, free, wasUntil: until - step, at: (k, t) => (free ? -step * (1 - k) : until - t - step * (1 - k)) };
}

/**
 * The sentence card's markup (sentenceCard): the kicker, the clock without the move struck through (ticking, live.js
 * data-cd) beside the big figure, the bail at that price (data-bail), and on the call and the envelope (`meter`) how
 * much of the 50% this sentence has given. '' when the boss is out of County and nothing moved.
 */
export function sentenceHtml({ jail, now, ms = 0, meter = false }) {
  const until = Number(jail?.until) || 0;
  const c = sentenceClock(until, ms, now);
  if (c.free && !c.step) return '';
  const cut = meter && jail ? yardOf(jail).cut : 0;
  const note = cut >= YARD.cap - 1e-9 ? YARD_UI.cappedNote : cut > 0.005 ? YARD_UI.cut(pct(cut)) : '';
  const was = clock(Math.max(0, c.at(0, now)) / 1000);
  return `<span class="yard-clock__k">${icon('handcuffs')}<span>${esc(YARD_UI.clockKicker)}</span></span>
    <span class="yard-clock__row">
      ${c.step ? `<s class="yard-clock__was"${c.free ? '' : ` data-cd="${c.wasUntil}" data-cd-fmt="clock" data-cd-done="0:00"`}>${was}</s><svg class="yard-clock__to" viewBox="0 0 22 12" aria-hidden="true"><path d="M1 6h18M14 1l5 5-5 5"/></svg>` : ''}
      <b class="yard-clock__now" data-yard-now>${c.step ? was : clock(Math.max(0, c.at(1, now)) / 1000)}</b>
    </span>
    ${c.free ? '' : `<span class="yard-clock__bail">${icon('padlock-open')}<span>${esc(YARD_UI.bail)}</span><b data-bail>${esc(formatMoney(bailCost(jail, now)))}</b></span>`}
    ${note ? `<span class="yard-clock__meter" style="--cut:${(cut / YARD.cap).toFixed(3)}" aria-hidden="true"><i></i></span><small class="yard-clock__note">${esc(note)}</small>` : ''}`;
}

/**
 * The sentence after a move on the stage (the call, the envelope, a chase), for the stage's result under the chips:
 * Carmine County's clock as it stands now, with the clock as it would read without the move struck through beside it
 * (sentenceHtml). The big figure rolls from the one to the other, lands with a flash, and from then on both tick down
 * like the jail clock, always apart by exactly the chip's figure. `ms`: what the move did to the time left (the
 * report's jail effect: < 0 a cut, > 0 time added, 0 nothing). `meter`: the yard's cut so far as a bar toward its 50%
 * stop (the call and the envelope; not a chase). `delay`: when the roll starts (ms). → the element, or null when the
 * boss is out of County and nothing moved.
 */
export function sentenceCard({ ms = 0, meter = false, delay = 650 } = {}) {
  const jail = store.view?.state?.jail;
  const now = serverNow();
  const html = sentenceHtml({ jail, now, ms, meter });
  if (!html) return null;
  const c = sentenceClock(Number(jail?.until) || 0, ms, now);
  const box = document.createElement('div');
  box.className = cls('yard-clock', c.step < 0 && 'is-down', c.step > 0 && 'is-up', c.free && 'is-free');
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', `${YARD_UI.clockKicker}: ${c.free ? YARD_UI.walked : clock(Math.max(0, c.at(1, now)) / 1000)}`);
  box.innerHTML = html;
  const big = box.querySelector('[data-yard-now]');
  const was = box.querySelector('.yard-clock__was');
  /** Both figures at one instant: the struck one as it reads now, the big one `k` of the way over. */
  const show = (k) => {
    const t = serverNow();
    if (was && !c.free) was.textContent = clock(Math.max(0, c.at(0, t)) / 1000);
    big.textContent = clock(Math.max(0, c.at(k, t)) / 1000);
  };
  // The roll: from the old time to the new, then the live countdown takes the figure over (or "Walked free").
  const land = () => {
    box.classList.add('is-landed');
    if (c.free) { big.textContent = YARD_UI.walked; return; }
    big.setAttribute('data-cd', String(Number(jail.until)));
    big.setAttribute('data-cd-fmt', 'clock');
    big.setAttribute('data-cd-done', '0:00');
    show(1);
  };
  const reduced = !!document.querySelector('.modal--stage.is-reduced');
  if (!c.step || reduced) land();
  else {
    setTimeout(() => {
      const t0 = performance.now();
      const roll = (t) => {
        if (!big.isConnected) return;
        const k = Math.min(1, (t - t0) / ROLL_MS);
        show(ease(k));
        if (k < 1) requestAnimationFrame(roll);
        else land();
      };
      box.classList.add('is-rolling');
      requestAnimationFrame(roll);
    }, delay);
  }
  return box;
}

/** How a yard play looks on the stage. */
function stageLook(play) {
  if (play?.kind !== 'yard') return null;
  const practice = !!play.params?.practice;
  const s = YARD_UI.stage;
  return play.engine === 'guard' ? (practice ? s.envelopePractice : s.envelope) : (practice ? s.callPractice : s.call);
}

/**
 * After the stamp: the report's line under it. A call that connects is Ferro on the line: his face, and his words
 * typed out (the message chime is the stamp's). The sheet stays open while it reads, then closes on its own (or on
 * Done, Esc or the X).
 */
function onReport(rep, ctl) {
  if (!rep || typeof rep.line !== 'string' || !rep.line) return false;
  const after = document.querySelector('.modal--stage .stage__result:not([hidden]) .stage__after');
  if (!after) return false;
  const ferro = rep.grade === 'CONNECTED';
  const box = document.createElement('div');
  box.className = cls('yard-line', ferro && 'yard-line--ferro', `yard-line--${String(rep.grade).toLowerCase()}`);
  box.innerHTML = `${ferro ? npcPortrait('consigliere', { size: 56, extra: 'yard-line__face', label: YARD_UI.ferro }) : ''}
    <p class="yard-line__text" data-yard-line></p>
    <button class="btn btn--ghost btn--sm yard-line__done" type="button">${esc(YARD_UI.done)}</button>`;
  // Ferro's line first, then what it changed (the stage's chips), the sentence as it stands now, then Done in thumb
  // reach.
  after.prepend(box);
  const fxs = after.querySelector('.stage__fxs');
  const done = box.querySelector('.yard-line__done');
  if (fxs) fxs.after(done);
  else box.after(done);
  const card = sentenceCard({ ms: (rep.effects || []).find((e) => e.k === 'jail')?.v || 0, meter: true });
  if (card) done.before(card);
  const text = box.querySelector('[data-yard-line]');
  let closeTimer = 0;
  const close = () => { clearTimeout(closeTimer); ctl.close('done'); };
  done.addEventListener('click', close);
  const readMs = 1800 + rep.line.length * 38;
  if (ferro) {
    // Typed after the stamp lands, the way a message comes in.
    text.textContent = '';
    setTimeout(() => {
      if (!text.isConnected) return;
      const tw = typewriter(text, rep.line, { cps: 52 });
      tw.done.then(() => { if (text.isConnected) closeTimer = setTimeout(close, 2200); });
    }, 420);
  } else {
    text.textContent = rep.line;
    closeTimer = setTimeout(close, readMs);
  }
  ctl.closed.then(() => clearTimeout(closeTimer));
  return true;
}

export default {
  kind: 'yard',
  runExtras: () => '',
  railCards: () => [],
  blockerExtras: (which, v, now) => (which === 'jail' ? yardRow(v, now) : ''),
  pocketPill: () => '',
  outcomeExtra: (o, v) => (isLive('yard') ? outcomeRow(o, v) : null),
  stage: (play) => (isLive('yard') ? stageLook(play) : null),
  onReport: (rep, ctl, play) => (isLive('yard') && play?.kind === 'yard' ? onReport(rep, ctl) : false),
  stamps: isLive('yard') ? {
    CONNECTED: { icon: 'rotary-phone', cls: 'stamp--perfect stamp--yard', label: 'Connected', sound: 'text' },
    WRONG_NUMBER: { icon: 'candlestick-phone', cls: 'stamp--miss stamp--yard', label: 'Wrong number', sound: 'deny' },
    SLIPPED: { icon: 'envelope', cls: 'stamp--perfect stamp--yard', label: 'Slipped', sound: 'coins' },
    CAUGHT: { icon: 'handcuffs', cls: 'stamp--busted stamp--yard', label: 'Caught', sound: 'busted' }
  } : {},
  actions: isLive('yard') ? {
    'yard-call': (el) => start('call', el),
    'yard-envelope': (el) => start('envelope', el)
  } : {}
};
