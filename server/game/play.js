// The play framework (docs/plays/README.md §2-§6): hands-on rounds the server deals, times and grades. A play is
// started by a kind (server/game/kinds), drawn by a shared engine (shared/play) from a seed the server keeps hidden,
// played on the client against GO, and finished with timestamped inputs that pass the generic checks below before the
// engine grades them and the kind applies the effects. Pure functions over the cloned state, run inside the engine's
// mutate() (engine.js wraps them as the /api/play/* actions).
//
// State: s.plays = { open, seen, squeeze, chase, choice } is public (the view shows it); s.hidden.plays[id] = { at,
// seed, secret? } is server-only (buildView strips s.hidden wholesale). The seed only replays the round: anyone can
// recover it from the public params, so a kind's secret never comes from it (README §5).
//
// Hooks that run on their own (a forfeit or an expiry, a choice's default, housekeeping, onCollect) never take a tick,
// a poll or a collect down with them: an error there is logged with the kind and skipped (guarded()).
import { GameError } from './errors.js';
import { engineFor, practiceKey, practiceDue } from '../../shared/play/index.js';
import { gradeRound, worstGrade, FUTURE_SLACK_MS } from '../../shared/play/core.js';
import { seed32 } from '../../shared/play/rand.js';
import { kindFor, kinds } from './kinds/index.js';
import { dayPrune } from './day.js';

export const PLAY = Object.freeze({
  countdownMs: 1200, // READY… GO before an engine's first three plays
  shortCountdownMs: 900, // and after that
  demoMs: 2000, // a practice round's ghost-finger demo, before GO
  finishGraceMs: 2000, // a finish later than deadline + this is graded as "no input"
  expireAfterMs: 5000, // housekeeping closes a play this long past its deadline (the kind's expire)
  futureSlackMs: FUTURE_SLACK_MS, // the last input may be this much later than the server's own elapsed time since GO
  choiceWaitMs: 30_000, // an unanswered choice (walk or double) takes the kind's default after this
  hiddenKeepMs: 10 * 60_000 // a hidden record no play points at any more is dropped after this
});
export const PLAY_ID_MAX = 40;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= PLAY_ID_MAX;
const validRef = (ref) => ref === undefined || (typeof ref === 'string' && ref.length <= PLAY_ID_MAX);

function validPlay(p) {
  return isObj(p) && validId(p.id) && typeof p.kind === 'string' && typeof p.engine === 'string' && isObj(p.params)
    && Number.isFinite(p.goAt) && Number.isFinite(p.deadline) && Number.isFinite(p.issuedAt);
}

// ───────────────────────────── state ─────────────────────────────

/** Defaults for s.plays and s.hidden (normalizeState). A malformed open play or choice is dropped. Mutates s. */
export function normalizePlays(s) {
  const h = isObj(s.hidden) ? s.hidden : {};
  s.hidden = { ...h, plays: isObj(h.plays) ? h.plays : {} };
  const p = isObj(s.plays) ? s.plays : {};
  const seen = {};
  if (isObj(p.seen)) for (const [k, n] of Object.entries(p.seen)) if (Number.isSafeInteger(n) && n > 0) seen[k] = n;
  s.plays = {
    ...p,
    open: validPlay(p.open) ? p.open : null,
    seen,
    squeeze: Array.isArray(p.squeeze) ? p.squeeze.filter(isObj) : [],
    chase: isObj(p.chase) ? p.chase : null,
    choice: isObj(p.choice) && validId(p.choice.id) && typeof p.choice.kind === 'string' && Array.isArray(p.choice.options)
      && Number.isFinite(p.choice.until) ? p.choice : null
  };
  return s;
}

/** The client's copy of a play: everything it needs to draw and time the round, and the server's clock. */
export function publicPlay(play, now) {
  const { id, kind, ref, engine, skin, params, goAt, deadline, issuedAt, meta } = play;
  return { id, kind, ref, engine, skin, params, goAt, deadline, issuedAt, meta, now };
}

function playId(s) {
  const id = `p${s.seq}`;
  s.seq += 1;
  return id;
}

function takeHidden(s, id) {
  const h = Object.hasOwn(s.hidden.plays, id) ? s.hidden.plays[id] : null;
  delete s.hidden.plays[id];
  return h;
}

/** Runs a kind hook with the play's hidden record on ctx.hidden (and only for that call). */
function withHidden(ctx, hidden, fn) {
  const had = Object.hasOwn(ctx, 'hidden');
  const prev = ctx.hidden;
  ctx.hidden = hidden;
  try {
    return fn();
  } finally {
    if (had) ctx.hidden = prev;
    else delete ctx.hidden;
  }
}

/**
 * Runs a kind hook that must not take the whole action down with it: the forfeit or expiry of a play already taken
 * away, a choice's default, housekeeping, onCollect. Any error is logged with the kind and the hook (a GameError only
 * when `loud`: a kind that is not open any more has nothing to undo) and `fallback` is returned, so one broken kind
 * never bricks a player's polls, actions and collects.
 */
export function guarded(K, hook, fn, { fallback = null, loud = true } = {}) {
  try {
    return fn();
  } catch (e) {
    if (loud || !(e instanceof GameError)) console.error(`[play] ${K?.kind ?? '?'}.${hook} failed:`, e);
    return fallback;
  }
}

/** The kind for a request. Unknown kinds, and dev-only kinds outside dev mode, do not exist as far as anyone can tell. */
function playKind(kind, dev) {
  const K = kindFor(kind);
  if (!K || (K.devOnly && dev !== true)) throw new GameError('No such play.', 'bad_kind');
  return K;
}

// ───────────────────────────── for kinds ─────────────────────────────

/**
 * True while an engine's practice round is still to come (nobody has started a counted play on it yet), or, for a look
 * that keeps a practice round of its own (a SORT deck, the POUR's scale and its rpm reading: shared/play/index.js
 * practiceDue), while that look's is.
 */
export function isPractice(s, engineId, look) {
  return practiceDue(s.plays.seen, engineId, look);
}

/**
 * The engine part of a kind's start(): draws a 32-bit seed from the injected rng, generates the public params, sets
 * GO after the countdown (1,200 ms for an engine's first three plays, then 900; + the 2 s demo on a practice round) and
 * the deadline (GO + the engine's limit), and counts the play in s.plays.seen (unless opts.count is false): under its
 * engine and, for a look with a practice round of its own, under 'engine:look' too (the look is opts.deck or opts.art,
 * the engine's default when neither is given). `reduced` is the player's reduced-motion wish from the start body
 * (start()'s { reduced }), passed on to the engine's gen, which may slow the round down for it (the NEEDLE does).
 * → { engine, params, seedUsed, goAt, deadline }. Throws "Not open yet." for an engine that is not built.
 */
export function prepare(s, now, rng, engineId, { practice = false, reduced = false, opts = {}, count = true, leadMs } = {}) {
  const E = engineFor(engineId);
  if (!E || E.stub) throw new GameError('Not open yet.', 'not_open');
  const seedUsed = seed32(rng);
  const params = E.gen(seedUsed, { ...opts, practice: !!practice, reduced: reduced === true });
  const seen = s.plays.seen[engineId] || 0;
  const lead = Number.isFinite(leadMs) ? leadMs : (seen < 3 ? PLAY.countdownMs : PLAY.shortCountdownMs) + (practice ? PLAY.demoMs : 0);
  if (count) {
    s.plays.seen[engineId] = seen + 1;
    const key = practiceKey(engineId, opts.deck ?? opts.art);
    if (key) s.plays.seen[key] = (s.plays.seen[key] || 0) + 1;
  }
  const goAt = now + Math.max(0, Math.round(lead));
  return { engine: engineId, params, seedUsed, goAt, deadline: goAt + E.limitMs(params) };
}

/**
 * The generic validation of a finish (docs/plays/README.md §3, steps 2-5), in this order, once the play has been
 * taken (step 1):
 *  2. later than deadline + 2 s: graded as "no input" (late: true);
 *  3. sooner after GO than the engine's floorMs: the worst grade (fault 'early');
 *  4. inputs that fail the engine's shape check, or whose timestamps are not finite, ≥ 0, strictly increasing and
 *     minGapMs apart, that outnumber maxInputs, or that end later than the server's elapsed time + 400 ms: the worst
 *     grade (fault 'malformed' | 'time' | 'gap' | 'count' | 'future');
 *  5. the engine's grade(params, inputs).
 * Steps 3-5 are gradeRound (shared/play/core.js), which the stage runs too for its instant feedback.
 * `inputs` null means the route's sanitizer already found them malformed.
 */
export function gradePlay(play, inputs, now) {
  const E = engineFor(play.engine);
  if (!E || E.stub) return worstGrade('engine');
  if (now > play.deadline + PLAY.finishGraceMs) return { ...E.grade(play.params, undefined), late: true };
  return gradeRound(E, play.params, inputs, now - play.goAt, { slackMs: PLAY.futureSlackMs });
}

/** A kind's report in the shape every client reads: { id, kind, grade, stamp, parts, score, effects, …kind fields }. */
function finishReport(report, play, graded = null) {
  if (!isObj(report)) return null;
  return {
    grade: graded ? graded.grade : null,
    stamp: null,
    parts: graded ? graded.parts : [],
    score: graded ? graded.score : 0,
    effects: [],
    ...(graded?.fault ? { fault: graded.fault } : {}),
    ...(graded?.late ? { late: true } : {}),
    ...report,
    id: play.id,
    kind: play.kind
  };
}

// ───────────────────────────── the lifecycle ─────────────────────────────

/** Opens the stage play a kind's start (or next) returned. Throws a plain Error for a kind bug (that is a 500). */
function openPlay(s, now, K, ref, spec) {
  if (!isObj(spec) || !engineFor(spec.engine) || !isObj(spec.params) || !Number.isFinite(spec.goAt)
    || !Number.isFinite(spec.deadline) || spec.deadline < spec.goAt) {
    throw new Error(`play kind ${K.kind}: start returned a bad play`);
  }
  const play = {
    id: playId(s), kind: K.kind, ref: ref ?? null, engine: spec.engine, skin: spec.skin ?? null, params: spec.params,
    goAt: spec.goAt, deadline: spec.deadline, issuedAt: now, meta: isObj(spec.meta) ? spec.meta : null
  };
  s.plays.open = play;
  const hidden = { at: now };
  if (spec.seedUsed !== undefined) hidden.seed = spec.seedUsed;
  if (spec.secret !== undefined) hidden.secret = spec.secret;
  s.hidden.plays[play.id] = hidden;
  return play;
}

/** Closes the open play through its kind ('forfeit' or 'expire'). Returns the kind's report or null. */
function closeOpen(s, now, ctx, how) {
  const play = s.plays.open;
  s.plays.open = null;
  const hidden = takeHidden(s, play.id);
  const K = kindFor(play.kind);
  if (!K) return null;
  const report = guarded(K, how, () => withHidden(ctx, hidden, () => (how === 'expire' ? K.expire(s, play, now, ctx) : K.forfeit(s, play, now, ctx))), { loud: false });
  return finishReport(report, play);
}

/**
 * Step 1 of a finish or forfeit: the play with this id, removed so it can only be used once. The open stage play, or
 * a side play a kind keeps in its own state (an open squeeze, the chase), through the kind's optional take(s, id, now,
 * action) hook, which returns it in the play shape { id, engine, params, goAt, deadline, issuedAt, meta, … } or null.
 */
function takePlay(s, id, now, action) {
  if (s.plays.open && s.plays.open.id === id) {
    const play = s.plays.open;
    s.plays.open = null;
    return play;
  }
  for (const K of kinds()) {
    if (typeof K.take !== 'function') continue;
    const play = K.take(s, id, now, action);
    if (play) return { ...play, id, kind: K.kind };
  }
  return null;
}

/** An unanswered (or forfeited) choice: the kind's default, next(…, choice null, …, rng null). */
function resolveChoice(s, now, ctx) {
  const c = s.plays.choice;
  s.plays.choice = null;
  const K = kindFor(c.kind);
  if (!K || typeof K.next !== 'function') return null;
  const out = guarded(K, 'next', () => K.next(s, c, null, now, null, ctx) ?? {}, { loud: false });
  return out ? finishReport(out.report ?? {}, c) : null;
}

/**
 * POST /api/play/start { kind, ref, reduced? }. One stage play at a time: an open one is forfeited first (neutral).
 * Starting burns the attempt: the kind counts it in start(), and a fresh seed is drawn every time. `reduced` (true when
 * the player's device asks for reduced motion) goes to the kind's start(), which hands it to prepare().
 * → { play: { id, kind, ref, engine, skin, params, goAt, deadline, issuedAt, meta, now }, forfeited?: report }
 */
export function startPlay(s, now, rng, ctx, { kind, ref, dev, reduced } = {}) {
  const K = playKind(kind, dev);
  if (typeof K.start !== 'function') throw new GameError('That cannot be started.', 'no_start');
  if (!validRef(ref)) throw new GameError('No such play.', 'bad_ref');
  const forfeited = s.plays.open ? closeOpen(s, now, ctx, 'forfeit') : null;
  const spec = K.start(s, now, rng, ctx, { ref, reduced: reduced === true });
  const play = openPlay(s, now, K, ref, spec);
  return { play: publicPlay(play, now), ...(forfeited ? { forfeited } : {}) };
}

/** What a finish the kind refused (a GameError from its finish) reports: no grade, no effects, and why. */
const refusedReport = (e) => ({ grade: null, stamp: null, effects: [], refused: e.message });

/**
 * POST /api/play/finish { id, inputs } → { report }. Generic validation first (gradePlay), then the kind's finish,
 * which applies the effects through the clamps and returns the report. A report with next: { options } leaves a
 * choice open (s.plays.choice) for POST /api/play/next. The round is spent either way: a GameError from the kind's
 * finish (the job it was for is gone) is not a 400 that leaves the play open for another try with other inputs, but
 * a report with no grade and the kind's message in `refused`.
 */
export function finishPlay(s, now, rng, ctx, { id, inputs } = {}) {
  const play = validId(id) ? takePlay(s, id, now, 'finish') : null;
  if (!play) throw new GameError('That round is over.', 'play_gone');
  const hidden = takeHidden(s, play.id);
  const K = kindFor(play.kind);
  if (!K) throw new GameError('That round is over.', 'play_gone');
  const graded = gradePlay(play, inputs, now);
  let out;
  try {
    out = withHidden(ctx, hidden, () => K.finish(s, play, graded, now, ctx)) ?? {};
  } catch (e) {
    if (!(e instanceof GameError)) throw e;
    out = refusedReport(e);
  }
  const report = finishReport(out, play, graded);
  const options = isObj(report.next) && Array.isArray(report.next.options) ? report.next.options.filter((o) => typeof o === 'string') : [];
  if (options.length) {
    // One open choice at a time: an older one left unanswered gets its default first, so nothing it held is lost.
    if (s.plays.choice) resolveChoice(s, now, ctx);
    s.plays.choice = {
      id: play.id, kind: play.kind, ref: play.ref, engine: play.engine, skin: play.skin, meta: play.meta,
      options, until: now + PLAY.choiceWaitMs
    };
  }
  return { report };
}

/** POST /api/play/forfeit { id } → { report }: the kind's neutral result (for an open choice, its default). */
export function forfeitPlay(s, now, rng, ctx, { id } = {}) {
  if (validId(id) && s.plays.choice?.id === id) return { report: resolveChoice(s, now, ctx) ?? { id, kind: null, effects: [] } };
  const play = validId(id) ? takePlay(s, id, now, 'forfeit') : null;
  if (!play) throw new GameError('That round is over.', 'play_gone');
  const hidden = takeHidden(s, play.id);
  const K = kindFor(play.kind);
  if (!K) throw new GameError('That round is over.', 'play_gone');
  const report = withHidden(ctx, hidden, () => K.forfeit(s, play, now, ctx));
  return { report: finishReport(report ?? {}, play) };
}

/**
 * POST /api/play/next { id, choice } → { report } or { play }: answers the choice a finished play left open (Monte:
 * 'walk' or 'again'). The kind's next(s, choice record, choice, now, rng, ctx) returns { report } or { start: spec }
 * (the same shape start() returns), which opens a new stage play.
 */
export function nextPlay(s, now, rng, ctx, { id, choice } = {}) {
  const c = s.plays.choice;
  if (!c || !validId(id) || c.id !== id) throw new GameError('That offer is gone.', 'play_gone');
  if (!c.options.includes(choice)) throw new GameError('Pick one of the options.', 'bad_choice');
  s.plays.choice = null;
  const K = kindFor(c.kind);
  if (!K || typeof K.next !== 'function') throw new GameError('That offer is gone.', 'play_gone');
  const out = K.next(s, c, choice, now, rng, ctx) || {};
  if (out.start) {
    const forfeited = s.plays.open ? closeOpen(s, now, ctx, 'forfeit') : null;
    const play = openPlay(s, now, K, c.ref ?? undefined, out.start);
    return { play: publicPlay(play, now), ...(forfeited ? { forfeited } : {}) };
  }
  return { report: finishReport(out.report ?? {}, c) };
}

/** POST /api/play/pass { kind, ref } → {}: let an offer go (a street tip). */
export function passPlay(s, now, rng, ctx, { kind, ref, dev } = {}) {
  const K = playKind(kind, dev);
  if (typeof K.pass !== 'function') throw new GameError('Nothing to let go.', 'no_pass');
  if (!validRef(ref)) throw new GameError('No such play.', 'bad_ref');
  K.pass(s, ref, now, ctx);
  return {};
}

/** Forfeits the open play if `test(play)` holds (collecting a job forfeits its Work It round). Returns the report. */
export function forfeitOpenIf(s, now, ctx, test) {
  return s.plays.open && test(s.plays.open) ? closeOpen(s, now, ctx, 'forfeit') : null;
}

/**
 * Keeps a side play's hidden record (a squeeze or a chase a kind deals itself, not through start): `{ at: now, seed?,
 * secret? }` in s.hidden.plays[id], where the finish, forfeit and expire of that play find it on ctx.hidden. Kinds use
 * this rather than writing the record by hand, so it always carries the `at` housekeeping reads. Mutates s.
 */
export function keepHidden(s, id, now, { seed, secret } = {}) {
  if (!validId(id)) throw new Error(`keepHidden: bad play id ${id}`);
  const h = { at: now };
  if (seed !== undefined) h.seed = seed;
  if (secret !== undefined) h.secret = secret;
  s.hidden.plays[id] = h;
  return h;
}

/**
 * Whether something still points at the play `id`: the open stage play, the open choice, an open squeeze, the chase,
 * or a kind's own side play (its optional holds(s, id) hook). Its hidden record stays as long as that is true.
 */
function held(s, id) {
  const p = s.plays;
  if (p.open?.id === id || p.choice?.id === id || p.chase?.id === id || p.squeeze.some((q) => q?.id === id)) return true;
  return kinds().some((K) => typeof K.holds === 'function' && guarded(K, 'holds', () => K.holds(s, id) === true, { fallback: true }));
}

/**
 * Runs at the end of every tick's housekeeping: closes the open play 5 s past its deadline (the kind's expire), gives
 * an unanswered choice its default after 30 s, drops hidden records nothing points at any more after 10 min (a
 * record written without its `at` is stamped now, never dropped on sight), prunes the 24 h ledger, then each kind's
 * housekeeping(s, now, rng, ctx) in registry order. None of this draws from rng; a kind's housekeeping may only draw
 * when ctx.present (GET /api/state), so scripted-rng tests keep their sequences. A kind hook that throws is logged
 * and skipped (guarded): the poll, the sweep and every action of that player go on.
 */
export function playHousekeeping(s, now, rng, ctx) {
  const open = s.plays.open;
  if (open && (!kindFor(open.kind) || now > open.deadline + PLAY.expireAfterMs)) closeOpen(s, now, ctx, 'expire');
  const c = s.plays.choice;
  if (c && (!kindFor(c.kind) || now > c.until)) resolveChoice(s, now, ctx);
  for (const [id, h] of Object.entries(s.hidden.plays)) {
    if (!isObj(h)) {
      delete s.hidden.plays[id];
      continue;
    }
    if (!Number.isFinite(h.at)) h.at = now;
    if (!(h.at > now - PLAY.hiddenKeepMs) && !held(s, id)) delete s.hidden.plays[id];
  }
  dayPrune(s, now);
  for (const K of kinds()) {
    if (typeof K.housekeeping === 'function') guarded(K, 'housekeeping', () => K.housekeeping(s, now, rng, ctx));
  }
}
