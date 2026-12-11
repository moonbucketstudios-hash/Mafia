// The play kinds' client hooks (PLAN §4.8). Each kind (Work It, Street Tips, the Squeeze, the Getaway, Do Your Time)
// lives in its own module in this folder and exports, as its default, the hooks it needs; this module collects them
// for the views, so a feature package edits only its own file. A hook that throws is logged and skipped: one broken
// kind never blanks a page.
//
//   kind                          the server's play kind ('work' | 'tip' | 'squeeze' | 'chase' | 'yard')
//   runExtras(run, v, now)        → HTML for a job's row in On the clock (views/common.js runRow). While the job runs it
//                                   takes the place of the "2 min job" text; on a finished job it sits before Collect.
//   railCards(v, now)             → [{ key, html, ready?, order? }] cards for the "Right now" rail (play/rail.js)
//   blockerExtras(which, v, now)  → HTML inside the 'jail' or 'laylow' banner on Operations and the Hideout
//   pocketPill(v, now, { route }) → HTML for a pill beside the pocket handset (shell.js)
//   outcomeExtra(o, v)            → { html, wire(panel, modal), replacesStamp? } | null, inside the operation report
//                                   (outcome.js): before its buttons, or in place of the stamp with replacesStamp
//   stage(play, v, now)           → { kicker, title, icon, art, bar, nextLabels, given } | null: how this kind's plays
//                                   look on the stage (play/stage.js); bar is the HTML of the mini run bar slot, given
//                                   a toast for a round the player walks away from (Esc, the X)
//   onReport(report, ctl, play)   → true keeps the stage open after the stamp (the kind drives it from there)
//   stamps                        { TYPE: { icon, cls, label, sound } } extra result stamps (outcome.js STAMPS)
//   actions                       { name: (el, event) => void } for data-act (registered by main.js)
import work from './work.js';
import tips from './tips.js';
import squeeze from './squeeze.js';
import chase from './chase.js';
import yard from './yard.js';

export const KINDS = [work, tips, squeeze, chase, yard];
const BY_KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k]));

function safe(k, hook, fn, fallback) {
  try {
    return fn() ?? fallback;
  } catch (e) {
    console.warn(`[play] ${k.kind}.${hook} failed`, e);
    return fallback;
  }
}
const html = (hook, args) => KINDS.map((k) => (typeof k[hook] === 'function' ? safe(k, hook, () => k[hook](...args), '') : '')).join('');

/** The kind module for a play kind ('tip' → Street Tips), or null. */
export const kindOf = (kind) => (Object.hasOwn(BY_KIND, kind) ? BY_KIND[kind] : null);

export const runExtras = (run, v, now) => html('runExtras', [run, v, now]);
export const blockerExtras = (which, v, now) => html('blockerExtras', [which, v, now]);
export const pocketPill = (v, now, ctx = {}) => html('pocketPill', [v, now, ctx]);

/** Every kind's rail cards, the ready ones first, then by `order`. */
export function railCards(v, now) {
  const cards = KINDS.flatMap((k) => (typeof k.railCards === 'function' ? safe(k, 'railCards', () => k.railCards(v, now), []) : []))
    .filter((c) => c && c.key && c.html);
  return cards.sort((a, b) => (b.ready ? 1 : 0) - (a.ready ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0));
}

/** What the kinds add to an operation report: a list of { html, wire, replacesStamp }. */
export function outcomeExtra(o, v) {
  return KINDS.map((k) => (typeof k.outcomeExtra === 'function' ? safe(k, 'outcomeExtra', () => k.outcomeExtra(o, v), null) : null))
    .filter((x) => x && typeof x.html === 'string' && x.html);
}

/** How a play of this kind looks on the stage, or null for the defaults. */
export function stageLook(play, v, now) {
  const k = kindOf(play?.kind);
  return k && typeof k.stage === 'function' ? safe(k, 'stage', () => k.stage(play, v, now), null) : null;
}

/** The kind's onReport hook for a play kind, or null. */
export const reportHook = (kind) => (typeof kindOf(kind)?.onReport === 'function' ? kindOf(kind).onReport : null);

export const stamps = Object.assign({}, ...KINDS.map((k) => k.stamps || {}));
export const actions = Object.assign({}, ...KINDS.map((k) => k.actions || {}));
