// Work It (docs/plays/work.md): which hands-on round each racket's jobs get, how it looks, and when a job's rounds
// open. Pure and public: the server deals and checks rounds with these rules (server/game/kinds/work.js), and the
// client draws the Work it button, the pips and the countdown chip from the very same functions.
//
// A racket gets an engine (the move), a skin (the art, the title, the medal, the hint) and the options its engine's
// rounds are dealt with (`opts`: a COUNT's label and scale); a job may have a round of its own (another engine, art,
// title or options). Street and Rackets count money on the COUNT (the boosted car sparks on the POUR's rpm reading, the
// pickpocket lifts on the LIFT), Narcotics bags on the POUR's scale, Arms and Nightlife sort on the SORT (the crates
// and the door decks), Heists crack the DIAL, with their words from shared/play/decks.js. No Work It round is a
// tap-on-cue game: the NEEDLE and the WHACK stay in the drill and the sandbox. A racket whose engine is a stub is
// listed but off (workSkin(op).on is false: no Work it button, no rounds, and the server refuses it as "Not open
// yet."). Nightlife's door also waits for Roxie's word (the story flag vice_open): until she gives it, its jobs run
// themselves, the way every racket's jobs did before Work It.
import { CATEGORIES } from '../data.js';
import { viceOpen, OPS_BY_ID } from '../formulas.js';
import { engineBuilt } from './index.js';
import { SORT_DECKS, DIAL_LOOK } from './decks.js';
import { COUNT_ARTS, countHint } from './count.js';
import { POUR_LOOKS } from './pour.js';
import { LIFT_LOOKS } from './lift.js';

/**
 * The rules of the rounds. A job of `planned` ms gets 0-3 rounds (runmods.js workRounds: 0 under 20 s, 1 under 60 s,
 * 2 under 180 s, else 3). Round k opens at marks[n][k] × planned after the start, `gapSameMs` after the job's previous
 * round started and `gapAnyMs` after any round started. All PERFECT takes `shave` off the planned time, split evenly
 * over the rounds; a GOOD takes `good` of a PERFECT's share; a MISS none.
 *
 * A round only opens while a PERFECT can still take time off the job (minLeftMs): the job needs the round's own time
 * (`roundMs`: the countdown and a typical honest round on its engine; a look that plays shorter than its engine has
 * its own entry, 'engine:art'), the clamp's last second (`floorMs`, runmods.js applyRunMods never ends a job sooner
 * than a second after the finish) and `minCutMs` for the cut itself, so a PERFECT played at a normal pace takes at
 * least 4 s off (the smallest share of any job: 20% of a 20 s job). Later than that the job's rounds lapse: no button,
 * and no round that could only stamp a PERFECT with nothing taken off.
 *
 * The rounds, from their engines' tested pars and limits (a countdown of 0.9-1.2 s before each):
 * - count 8 s: a par of 3.5-6.9 s (5.5 s on average), a limit of 8-9.7 s;
 * - lift 7 s: a steady human draw clears in 4.8-5.5 s, the limit is 7.5 s;
 * - scan 6 s: a par of 3.4-4.8 s, the limit is 6.5 s;
 * - pour:rpm 4 s: one key, held 0.6-1.5 s, and the engine settles 0.15-0.3 s after it comes off;
 * - needle 5 s, pour 6 s (two bags on the scale), sort 8 s, dial 9 s.
 */
export const WORK = Object.freeze({
  marks: Object.freeze({ 1: Object.freeze([0]), 2: Object.freeze([0, 0.4]), 3: Object.freeze([0, 0.3, 0.6]) }),
  roundMs: Object.freeze({ needle: 5000, pour: 6000, 'pour:rpm': 4000, sort: 8000, dial: 9000, count: 8000, lift: 7000, scan: 6000 }),
  floorMs: 1000,
  minCutMs: 4000,
  gapSameMs: 10_000,
  gapAnyMs: 4000,
  shave: 0.2,
  good: 0.6
});

/** A COUNT round's look: its art's medal, the hint for its label and the options (label, scale) it is dealt with. */
const counted = (art, title, label, scale) =>
  Object.freeze({ engine: 'count', art, title, icon: COUNT_ARTS[art].icon, hint: countHint(label), opts: Object.freeze({ label, scale }) });

/**
 * Every racket's round. `engine` is the move, `art` the renderer's look for it (a SORT round's art is its deck),
 * `title`, `icon` and `hint` what the stage shows, `opts` what its engine's rounds are dealt with besides the art (a
 * COUNT's label and scale: the money has to look like the job's), `jobs` a job's own round: a title, or a look of its
 * own ({ engine?, art?, title?, icon?, hint?, opts? }, over the racket's; a job on another engine than its racket's
 * keeps nothing of the racket's look), `gate` a door the racket's rounds wait behind (Nightlife: Roxie's word).
 *
 * COUNT scales (count.js COUNT_SCALES): 1 a street deal ($35-$100), 2 a register or a street debt ($60-$200), 3 what a
 * shop or a borrower owes ($190-$530), 4 a card game's pot ($500-$2,350).
 */
export const WORK_SKINS = Object.freeze({
  street: Object.freeze({
    ...counted('roll', 'Count the Take', 'take', 1),
    jobs: Object.freeze({
      // An 8 s job never gets a round (workRounds: none under 20 s); its look is here for a job that runs longer.
      pickpocket: Object.freeze({ engine: 'lift', art: 'coat', title: 'Lift a Wallet', icon: LIFT_LOOKS.coat.icon, hint: LIFT_LOOKS.coat.hint, opts: Object.freeze({ coat: 'camel' }) }),
      dime_bags: counted('roll', 'Count His Money', 'price', 1),
      boost_car: Object.freeze({ engine: 'pour', art: 'rpm', title: 'Spark the Wires', icon: POUR_LOOKS.rpm.icon, hint: POUR_LOOKS.rpm.hint, opts: Object.freeze({ bags: 1 }) }),
      liquor_store: counted('register', 'Empty the Drawer', 'tape', 2),
      kneecap: counted('roll', 'Count What He Owes', 'owes', 2)
    })
  }),
  rackets: Object.freeze({
    ...counted('envelope', 'Count the Envelope', 'owes', 3),
    jobs: Object.freeze({
      card_game: counted('roll', 'Count the Pot', 'take', 4),
      loan_shark: counted('envelope', 'Count the Vig', 'owes', 3)
    })
  }),
  drugs: Object.freeze({
    engine: 'pour', art: 'scale', title: POUR_LOOKS.scale.title, icon: POUR_LOOKS.scale.icon, hint: POUR_LOOKS.scale.hint, opts: Object.freeze({}),
    jobs: Object.freeze({ package: 'Weigh the Package', cook_batch: 'Cut the Batch' })
  }),
  arms: Object.freeze({ engine: 'sort', art: 'crates', title: SORT_DECKS.crates.title, icon: SORT_DECKS.crates.icon, hint: SORT_DECKS.crates.hint, opts: Object.freeze({}), jobs: Object.freeze({}) }),
  vice: Object.freeze({ engine: 'sort', art: 'door', title: SORT_DECKS.door.title, icon: SORT_DECKS.door.icon, hint: SORT_DECKS.door.hint, opts: Object.freeze({}), jobs: Object.freeze({}), gate: 'roxie' }),
  heists: Object.freeze({ engine: 'dial', art: 'dial', title: DIAL_LOOK.title, icon: DIAL_LOOK.icon, hint: DIAL_LOOK.hint, opts: Object.freeze({}), jobs: Object.freeze({}) })
});

const RACKET_NAMES = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.name]));

/** The doors a racket's rounds wait behind: Roxie's word for the Nightlife door (the server's state or the view). */
const GATES = Object.freeze({ roxie: (state) => viceOpen(state) });

/**
 * The round a job gets: { cat, racket (the name players read: "Narcotics"), engine, art, deck, title, icon, hint,
 * opts, on }. `op` is the job ({ id, cat }); a job of an unknown racket counts as Street, like the rest of the game
 * does. `state` is the boss (the server's state or the view's): `on` is false while the round's engine is a stub, or
 * while its racket's gate is shut for this boss (no state: shut). `deck` is the SORT deck the round is dealt from (else
 * undefined). `opts` are the options its engine's gen gets: the art (a SORT round's deck), then the look's own.
 */
export function workSkin(op, state) {
  const cat = op && Object.hasOwn(WORK_SKINS, op.cat) ? op.cat : 'street';
  const k = WORK_SKINS[cat];
  const own = op && Object.hasOwn(k.jobs, op.id) ? k.jobs[op.id] : null;
  const job = typeof own === 'string' ? { title: own } : own || {};
  // A job on an engine of its own keeps nothing of the racket's look; on the racket's engine it keeps what it leaves out.
  const base = !job.engine || job.engine === k.engine ? k : { engine: job.engine, opts: {} };
  const engine = base.engine;
  const art = job.art ?? base.art;
  const look = { ...base, ...job };
  const open = !k.gate || GATES[k.gate](state);
  return {
    cat, racket: RACKET_NAMES[cat] || 'Street', engine, art, deck: engine === 'sort' ? art : undefined,
    title: look.title, icon: look.icon, hint: look.hint,
    opts: { ...(engine === 'sort' ? { deck: art } : { art }), ...base.opts, ...job.opts },
    on: engineBuilt(engine) && open
  };
}

/** The latest round start over the jobs on the clock (the 4 s gap between any two rounds runs from it). */
export function lastWorkAt(active) {
  let at = 0;
  for (const r of active || []) if (Number(r?.work?.lastAt) > at) at = Number(r.work.lastAt);
  return at;
}

/** The round a running job gets (workSkin; a job of an unknown racket counts as Street). */
const runSkin = (run) => workSkin(Object.hasOwn(OPS_BY_ID, run?.opId) ? OPS_BY_ID[run.opId] : null);

/** The engine a job's rounds are played on (a job of an unknown racket counts as Street). */
export function runEngine(run) {
  return runSkin(run).engine;
}

/**
 * A typical round on this engine in this look, from its start to its finish (WORK.roundMs: the look's own entry
 * 'engine:art', else the engine's; the longest for an unknown engine).
 */
export const roundMsOf = (engine, art) =>
  WORK.roundMs[`${engine}:${art}`] ?? WORK.roundMs[engine] ?? Math.max(...Object.values(WORK.roundMs));

/** A typical round of this running job (roundMsOf its round's engine and art). */
const runRoundMs = (run) => {
  const k = runSkin(run);
  return roundMsOf(k.engine, k.art);
};

/**
 * What a job must have left on its clock for a round on this engine (in this look) to open: the round itself, the
 * clamp's last second and the smallest cut worth a round (needle 10 s, the running engine 9 s, pour 11 s, scan 11 s,
 * lift 12 s, sort and count 13 s, dial 14 s).
 */
export const minLeftMs = (engine, art) => roundMsOf(engine, art) + WORK.floorMs + WORK.minCutMs;

/**
 * Where a running job stands with its rounds at `now` (server ms). `lastAny`: lastWorkAt(s.active).
 * → { n, done, round, state, at, until }
 *   n      rounds the job has (0: it runs itself)
 *   done   rounds spent (played, missed or given up)
 *   round  the next round (1-based), or null when there is none to come
 *   state  'none' (no rounds) | 'done' (every round spent) | 'lapsed' (too little time left for the rest) |
 *          'wait' (the next round opens at `at`: its mark or a gap) | 'ready' (start it now)
 *   at     when the next round opens (server ms; ≤ now when ready), or 0
 *   until  the last moment it can open (its end less minLeftMs), or 0
 */
export function workRound(run, now, lastAny = 0) {
  const w = run?.work || {};
  const n = Number.isInteger(w.n) ? Math.max(0, Math.min(3, w.n)) : 0;
  const done = Array.isArray(w.done) ? Math.min(w.done.length, n) : 0;
  const out = { n, done, round: null, state: 'none', at: 0, until: 0 };
  if (!n) return out;
  if (done >= n) return { ...out, state: 'done' };
  const planned = Number(run.planned) || 0;
  const mark = run.startedAt + Math.round(WORK.marks[n][done] * planned);
  const gapSame = done > 0 && w.lastAt ? w.lastAt + WORK.gapSameMs : 0;
  const gapAny = lastAny ? lastAny + WORK.gapAnyMs : 0;
  const at = Math.max(mark, gapSame, gapAny);
  // Too late for a cut to land once the round would open: the rest of the rounds lapse.
  const look = runSkin(run);
  const until = run.endsAt - minLeftMs(look.engine, look.art);
  if (Math.max(now, at) > until) return { ...out, state: 'lapsed' };
  return { ...out, round: done + 1, state: at > now ? 'wait' : 'ready', at, until };
}

/**
 * What a PERFECT takes off this job (ms) when its next round starts at `t`, or at the first moment after `t` it opens:
 * its share of the planned time, less whatever a typical round would run into the clamp's last second. 0 when no
 * round opens.
 */
export function perfectCut(run, t, lastAny = 0) {
  let w = workRound(run, t, lastAny);
  if (w.state === 'wait') {
    t = w.at;
    w = workRound(run, t, lastAny);
  }
  if (w.state !== 'ready') return 0;
  const share = Math.round(roundShare(w.n, 'PERFECT') * (Number(run.planned) || 0));
  return Math.max(0, Math.min(share, run.endsAt - t - runRoundMs(run) - WORK.floorMs));
}

/**
 * The round to work next among `runs` (jobs whose rounds this boss may play), as of `now`: Next job › on the stage
 * and the rail card's Work it ›. Rounds ready now count, and with `waitMs` those that open within it (from when they
 * open). The pick takes the most time off over two rounds, this one and the best one after it, so a job about to lapse
 * goes first when the other can wait, and a big cut goes first when only one of them can be had. Ties: not `selfId`
 * (the job just worked), then the soonest to open, then the soonest to lapse. → { run, at, cut } | null
 */
export function nextRound(runs, now, lastAny = 0, { selfId = null, waitMs = 0 } = {}) {
  const cands = [];
  for (const run of runs || []) {
    const w = workRound(run, now, lastAny);
    if (w.state !== 'ready' && !(w.state === 'wait' && w.at - now <= waitMs)) continue;
    const at = Math.max(now, w.at);
    const cut = perfectCut(run, at, lastAny);
    if (cut > 0) cands.push({ run, at, cut, until: w.until });
  }
  let best = null;
  for (const c of cands) {
    const after = c.at + runRoundMs(c.run);
    let then = 0;
    for (const o of cands) if (o !== c) then = Math.max(then, perfectCut(o.run, after, c.at));
    const rank = [-(c.cut + then), c.run.runId === selfId ? 1 : 0, c.at, c.until];
    if (!best || rank.reduce((d, x, i) => d || x - best.rank[i], 0) < 0) best = { c, rank };
  }
  return best ? { run: best.c.run, at: best.c.at, cut: best.c.cut } : null;
}

/** What a PERFECT round takes off a job of n rounds, as a share of its planned time (GOOD: WORK.good of it). */
export const roundShare = (n, grade) => (n > 0 ? (WORK.shave / n) * (grade === 'PERFECT' ? 1 : grade === 'GOOD' ? WORK.good : 0) : 0);

/**
 * A span of ms the way the game writes it: "0:12", "1:05", "1:02:03". Whole seconds, rounded up for a wait ("opens in
 * 0:01" until it has opened); `down` rounds down instead, for time taken off, so it never says more than was taken (a
 * 2.4 s cut is "−0:02", a 7.5 s one "−0:07").
 */
export function spanClock(ms, { down = false } = {}) {
  const v = Math.abs(Number(ms) || 0) / 1000;
  const sec = Math.max(0, down ? Math.floor(v) : Math.ceil(v));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
