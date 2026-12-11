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
import { OPS_BY_ID, bailCost } from '/shared/formulas.js';
import { formatMoney, formatNumber } from '/shared/format.js';
import { esc, cls, clock } from '../../util.js';
import { icon, onModalClosed } from '../../ui.js';
import { post } from '../../api.js';
import { act, refreshAfterError } from '../../actions.js';
import { setView, serverNow, store } from '../../store.js';
import { sfx } from '../../sfx.js';
import { stampHtml } from '../../outcome.js';
import { fuseRing } from '../rail.js';
import { startPlay } from '../start.js';
import { reportRow, fitReport } from './yard.js';

const PULSE_MS = 1100; // the buzz while SIRENS waits (the sound itself will not repeat inside a second)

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
  drive: 'Back to work', // … and what it says once the chase got you clear
  bail: 'Post bail {cost}'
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

function chip(k, v) {
  const n = Number(v) || 0;
  if (!n) return '';
  const span = (ms) => clock(Math.abs(ms) / 1000);
  const map = {
    cash: ['money-stack', formatMoney(n, { sign: true }), n > 0],
    jail: ['handcuffs', `${n < 0 ? '−' : '+'}${span(n)} in County`, n < 0],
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
      <button class="btn btn--danger btn--glow" type="button" data-chase-run>${icon('race-car')}${esc(COPY.run)}</button>
      <button class="btn btn--ghost" type="button" data-chase-up>${icon('handcuffs')}${esc(COPY.up)}</button>
    </div>
  </div>`;
}

/** The report after the chase (or after Hands up): its stamp, what it changed, who walked. */
export function resultHtml(rep) {
  const grade = rep?.grade || 'BOXED_IN';
  if (grade === 'HANDS_UP') return `<div class="sirens__done">${stampHtml('busted', COPY.busted)}</div>`;
  const fx = (rep?.effects || []).map((e) => chip(e.k, e.v)).join('');
  const freed = Array.isArray(rep?.freed) && rep.freed.length ? `<p class="sirens__freed">${icon('shaking-hands')}<span>${esc(fill(COPY.freed, { names: rep.freed.map((f) => f.name).join(', ') }))}</span></p>` : '';
  return `<div class="sirens__done">${stampHtml(grade)}${fx ? `<div class="chase-fxs">${fx}</div>` : ''}${freed}</div>`;
}

/** The chase is over: its result stands where SIRENS was, the report's own lines are marked as the bust's, buttons back. */
function land(id, rep, { sound = '' } = {}) {
  const p = panels.get(id);
  if (!p || p.state === 'done') return;
  p.state = 'done';
  clearInterval(p.pulse);
  clearTimeout(p.fuse);
  panels.delete(id);
  if (!p.modal.open) return;
  p.box.classList.remove('is-waiting', 'is-running');
  p.box.classList.add('is-done', `is-${String(rep?.grade || 'BOXED_IN').toLowerCase().replace('_', '-')}`);
  p.box.innerHTML = resultHtml(rep);
  p.panel.classList.remove('has-sirens');
  if (rep?.grade && rep.grade !== 'HANDS_UP') {
    p.panel.classList.add('was-chased');
    const stats = p.panel.querySelector('.outcome__stats');
    if (stats && !stats.previousElementSibling?.classList.contains('chase-was')) stats.insertAdjacentHTML('beforebegin', `<p class="chase-was">${esc(COPY.was)}</p>`);
    const line = p.panel.querySelector('.outcome__line');
    if (line && rep.line) line.textContent = rep.line;
    const next = p.panel.querySelector('[data-outcome-next]');
    if (next && rep.grade !== 'BOXED_IN' && next.textContent.trim() === COPY.wounds) next.textContent = COPY.drive;
  }
  // The bail button only while there is still a term to bail out of, at the price of the term the chase left.
  const v = store.view;
  const bail = p.panel.querySelector('[data-outcome-bail]');
  if (!(v?.state?.jail && v.state.jail.until > serverNow())) bail?.remove();
  else if (bail) bail.innerHTML = `${icon('handcuffed')}${esc(fill(COPY.bail, { cost: formatMoney(bailCost(v.state.jail, serverNow())) }))}`;
  if (sound) sfx(sound);
  // Still in County: what the boss can do about it, right here (it only shows when the call or the envelope can start).
  reportRow(p.panel, p.modal);
  fitReport(p.panel); // the chase's chips and lines can make the report taller than a small screen
  p.panel.querySelector('[data-outcome-next]')?.focus({ preventScroll: true });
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
  else {
    p.state = 'done';
    clearInterval(p.pulse);
    clearTimeout(p.fuse);
    panels.delete(id);
  }
}

/** A stage that closed without a report (X, Esc, a dead line): a started chase that is not finished is boxed in. */
function watchStage() {
  if (watching) return;
  watching = true;
  onModalClosed(() => setTimeout(() => {
    if (document.querySelector('.modal--stage')) return;
    // The forfeit's own report comes back after the sheet has gone; what running cost is already known (p.pen).
    for (const [id, p] of panels) if (p.state === 'running' && p.started) land(id, { grade: 'BOXED_IN', effects: p.pen || [], line: COPY.gone });
  }, 0));
}

async function floorIt(id, btn) {
  const p = panels.get(id);
  if (p && p.state !== 'waiting') return;
  if (p) {
    p.state = 'running';
    clearInterval(p.pulse);
    clearTimeout(p.fuse);
    p.box.classList.replace('is-waiting', 'is-running');
  }
  const before = store.view?.state;
  const d = await startPlay('chase', id, { btn, engine: 'junction' });
  if (!p) return;
  if (d?.result?.play) {
    p.started = true;
    // The committed penalty, as the two views show it: what a BOXED IN costs if the sheet is closed mid-chase.
    const after = d.view?.state;
    const jail = before?.jail && after?.jail ? Math.max(0, after.jail.until - before.jail.until) : 0;
    const heat = before && after ? Math.max(0, Math.round(after.heat - before.heat)) : 0;
    p.pen = [{ k: 'jail', v: jail }, { k: 'heat', v: heat }].filter((e) => e.v > 0);
    return;
  }
  // Refused (the fuse ran out on the server's clock, or the line dropped): today's bust stands.
  land(id, { grade: 'HANDS_UP' }, { sound: 'busted' });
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
          <button class="btn btn--danger btn--sm" type="button" data-act="chase-run" data-id="${esc(c.id)}">${esc(COPY.run)}</button>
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
        const p = { panel, modal, box, state: 'waiting', started: false, pulse: 0, fuse: 0 };
        panels.set(c.id, p);
        panel.classList.add('has-sirens');
        sfx('sting');
        p.pulse = setInterval(() => {
          if (p.state === 'waiting' && modal.open && !document.hidden) sfx('buzz', { gain: 0.5 });
        }, PULSE_MS);
        p.fuse = setTimeout(() => handsUp(c.id, { tell: false }), Math.max(0, c.until - serverNow()));
        box.querySelector('[data-chase-run]').addEventListener('click', (e) => floorIt(c.id, e.currentTarget));
        box.querySelector('[data-chase-up]').addEventListener('click', () => handsUp(c.id));
        // Closing the report while the sirens wait is putting your hands up.
        modal.closed.then(() => handsUp(c.id, { quietly: true }));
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
    if (play?.ref) land(play.ref, report);
    return false;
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
