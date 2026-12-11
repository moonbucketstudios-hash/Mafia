// Work It (docs/plays/work.md): which hands-on round each racket's jobs get, how it looks, and when a job's rounds
// open. Pure and public: the server deals and checks rounds with these rules (server/game/kinds/work.js), and the
// client draws the Work it button, the pips and the countdown chip from the very same functions.
//
// A racket gets an engine (the move) and a skin (the art, the title, the medal); a job may have a title of its own.
// Street, Rackets and Narcotics run on the NEEDLE and the POUR; Arms and Nightlife on the SORT (the crates and the
// door decks), Heists on the DIAL, with their words from shared/play/decks.js. A racket whose engine is a stub is
// listed but off (workSkin(op).on is false: no Work it button, no rounds, and the server refuses it as "Not open
// yet."). Nightlife's door also waits for Roxie's word (the story flag vice_open): until she gives it, its jobs run
// themselves, the way every racket's jobs did before Work It.
import { CATEGORIES } from '../data.js';
import { viceOpen } from '../formulas.js';
import { engineBuilt } from './index.js';
import { SORT_DECKS, DIAL_LOOK } from './decks.js';

/**
 * The rules of the rounds. A job of `planned` ms gets 0-3 rounds (runmods.js workRounds: 0 under 20 s, 1 under 60 s,
 * 2 under 180 s, else 3). Round k opens at marks[n][k] × planned after the start, needs `minLeftMs` left on the job,
 * `gapSameMs` after the job's previous round started and `gapAnyMs` after any round started. All PERFECT takes
 * `shave` off the planned time, split evenly over the rounds; a GOOD takes `good` of a PERFECT's share; a MISS none.
 */
export const WORK = Object.freeze({
  marks: Object.freeze({ 1: Object.freeze([0]), 2: Object.freeze([0, 0.4]), 3: Object.freeze([0, 0.3, 0.6]) }),
  minLeftMs: 3000,
  gapSameMs: 10_000,
  gapAnyMs: 4000,
  shave: 0.2,
  good: 0.6
});

/**
 * Every racket's round. `engine` is the move, `art` the renderer's look for it (a SORT round's art is its deck),
 * `title`, `icon` and `hint` what the stage shows, `jobs` per-job titles, `gate` a door the racket's rounds wait
 * behind (Nightlife: Roxie's word).
 */
export const WORK_SKINS = Object.freeze({
  street: Object.freeze({
    engine: 'needle', art: 'sweep', title: 'Lift a Wallet', icon: 'robber-hand', hint: 'Tap when the hand crosses the red',
    jobs: Object.freeze({ dime_bags: 'Make the Handoff', boost_car: 'Spark the Wires', liquor_store: 'Case the Register', kneecap: 'Lift His Wallet' })
  }),
  rackets: Object.freeze({ engine: 'needle', art: 'gauge', title: 'Lean on Him', icon: 'brass-knuckles', hint: 'Tap when the needle is in the red', jobs: Object.freeze({}) }),
  drugs: Object.freeze({
    engine: 'pour', art: 'scale', title: 'Bag It', icon: 'powder-bag', hint: 'Hold to pour. It keeps settling after you let go',
    jobs: Object.freeze({ package: 'Weigh the Package', cook_batch: 'Cut the Batch' })
  }),
  arms: Object.freeze({ engine: 'sort', art: 'crates', title: SORT_DECKS.crates.title, icon: SORT_DECKS.crates.icon, hint: SORT_DECKS.crates.hint, jobs: Object.freeze({}) }),
  vice: Object.freeze({ engine: 'sort', art: 'door', title: SORT_DECKS.door.title, icon: SORT_DECKS.door.icon, hint: SORT_DECKS.door.hint, jobs: Object.freeze({}), gate: 'roxie' }),
  heists: Object.freeze({ engine: 'dial', art: 'dial', title: DIAL_LOOK.title, icon: DIAL_LOOK.icon, hint: DIAL_LOOK.hint, jobs: Object.freeze({}) })
});

const RACKET_NAMES = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

/** The doors a racket's rounds wait behind: Roxie's word for the Nightlife door (the server's state or the view). */
const GATES = Object.freeze({ roxie: (state) => viceOpen(state) });

/**
 * The round a job gets: { cat, racket (the name players read: "Narcotics"), engine, art, deck, title, icon, hint,
 * on }. `op` is the job ({ id, cat }); a job of an unknown racket counts as Street, like the rest of the game does.
 * `state` is the boss (the server's state or the view's): `on` is false while the racket's engine is a stub, or while
 * its gate is shut for this boss (no state: shut). `deck` is the SORT deck the round is dealt from (else undefined).
 */
export function workSkin(op, state) {
  const cat = op && Object.hasOwn(WORK_SKINS, op.cat) ? op.cat : 'street';
  const k = WORK_SKINS[cat];
  const title = op && Object.hasOwn(k.jobs, op.id) ? k.jobs[op.id] : k.title;
  const open = !k.gate || GATES[k.gate](state);
  return {
    cat, racket: RACKET_NAMES[cat] || 'Street', engine: k.engine, art: k.art, deck: k.engine === 'sort' ? k.art : undefined,
    title, icon: k.icon, hint: k.hint, on: engineBuilt(k.engine) && open
  };
}

/** The latest round start over the jobs on the clock (the 4 s gap between any two rounds runs from it). */
export function lastWorkAt(active) {
  let at = 0;
  for (const r of active || []) if (Number(r?.work?.lastAt) > at) at = Number(r.work.lastAt);
  return at;
}

/**
 * Where a running job stands with its rounds at `now` (server ms). `lastAny`: lastWorkAt(s.active).
 * → { n, done, round, state, at }
 *   n      rounds the job has (0: it runs itself)
 *   done   rounds spent (played, missed or given up)
 *   round  the next round (1-based), or null when there is none to come
 *   state  'none' (no rounds) | 'done' (every round spent) | 'lapsed' (too little time left for the rest) |
 *          'wait' (the next round opens at `at`: its mark or a gap) | 'ready' (start it now)
 *   at     when the next round opens (server ms; ≤ now when ready), or 0
 */
export function workRound(run, now, lastAny = 0) {
  const w = run?.work || {};
  const n = Number.isInteger(w.n) ? Math.max(0, Math.min(3, w.n)) : 0;
  const done = Array.isArray(w.done) ? Math.min(w.done.length, n) : 0;
  const out = { n, done, round: null, state: 'none', at: 0 };
  if (!n) return out;
  if (done >= n) return { ...out, state: 'done' };
  const planned = Number(run.planned) || 0;
  const mark = run.startedAt + Math.round(WORK.marks[n][done] * planned);
  const gapSame = done > 0 && w.lastAt ? w.lastAt + WORK.gapSameMs : 0;
  const gapAny = lastAny ? lastAny + WORK.gapAnyMs : 0;
  const at = Math.max(mark, gapSame, gapAny);
  // A round needs minLeftMs on the clock when it starts: once that can no longer be, the rest of the rounds lapse.
  if (run.endsAt - Math.max(now, at) < WORK.minLeftMs) return { ...out, state: 'lapsed' };
  return { ...out, round: done + 1, state: at > now ? 'wait' : 'ready', at };
}

/** What a PERFECT round takes off a job of n rounds, as a share of its planned time (GOOD: WORK.good of it). */
export const roundShare = (n, grade) => (n > 0 ? (WORK.shave / n) * (grade === 'PERFECT' ? 1 : grade === 'GOOD' ? WORK.good : 0) : 0);

/** A span of ms as the stamp writes it: "0:12", "1:05", "1:02:03" (whole seconds, rounded up). */
export function spanClock(ms) {
  const sec = Math.max(0, Math.ceil(Math.abs(Number(ms) || 0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
