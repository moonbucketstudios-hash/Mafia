// Work It (docs/plays/work.md): hands-on rounds that shove a running job's clock. A job of 20 s or more gets 1-3
// rounds (run.work.n, set when it starts); each round is one play on its racket's engine (shared/play/skins.js), and
// what the player does with it takes time off the job through the one clamp (runmods.js):
//   PERFECT  20% ÷ rounds of the planned time (all PERFECT = exactly 20% off), +1 loyalty for the crew (≤ +3 a job)
//   GOOD     60% of that
//   MISS     nothing (the round is spent)
// No cash changes hands: the job still pays through the normal collect.
//
// The rules: round k opens at its mark (40% for the second of two, 30% and 60% for three), 10 s after the job's last
// round started and 4 s after any round started, and only while a PERFECT can still take time off the job (skins.js
// minLeftMs: 9-14 s by engine); never from County; laying low is fine (the job is already out). Nightlife's door
// opens only once Roxie has given her word (skins.js). Starting a round spends it (run.work.done gets an 'O' and
// lastAt), so a forfeit, a second start or a collect never hands the same round back for a re-roll. A finish writes
// the grade ('P', 'G' or 'M'), a forfeit 'F', an expiry 'M'; a late finish counts as an expiry. LIVE.work is the
// feature's switch: off, no round is dealt and no Next job › is offered.
import { GameError } from '../errors.js';
import { prepare, isPractice } from '../play.js';
import { addRunMod, applyRunMods } from '../runmods.js';
import { OPS_BY_ID } from '../../../shared/formulas.js';
import { isLive } from '../../../shared/play/features.js';
import { engineFor } from '../../../shared/play/index.js';
import { roundScore } from '../../../shared/play/core.js';
import { workSkin, workRound, lastWorkAt, nextRound, roundShare, spanClock, WORK } from '../../../shared/play/skins.js';

/** How long ahead a next round may still be offered as Next job › (its button burns down until then). */
const NEXT_WAIT_MS = 10_000;
const LETTER = { PERFECT: 'P', GOOD: 'G', MISS: 'M' };

const runFor = (s, ref) => (typeof ref === 'string' ? s.active.find((r) => r.runId === ref) || null : null);
const opOf = (run) => (Object.hasOwn(OPS_BY_ID, run.opId) ? OPS_BY_ID[run.opId] : { id: run.opId, cat: 'street', name: 'Old business' });
const jailed = (s, now) => !!(s.jail && s.jail.until > now);
/** The round this play was dealt for (0-based), from its meta. */
const roundIndex = (play) => (Number.isInteger(play?.meta?.round) ? play.meta.round - 1 : -1);
/** The run of a play and whether its round is still the open one (start wrote 'O'). */
function openRound(s, play) {
  const run = runFor(s, play.ref);
  const k = roundIndex(play);
  return { run, k, open: !!run && k >= 0 && run.work?.done?.[k] === 'O' };
}

/** "Round 2 opens in 0:41." and the like: why this job cannot be worked right now. */
function refusal(run, w, now) {
  switch (w.state) {
    case 'none': return 'This job runs itself. Nothing to work.';
    case 'done': return 'You have worked every round of this job.';
    case 'lapsed': return run.endsAt <= now ? 'That job is done. Collect it.' : 'Too late to work this one. Let it finish.';
    case 'wait': {
      const left = spanClock(w.at - now);
      return w.at === run.startedAt + Math.round(WORK.marks[w.n][w.done] * run.planned)
        ? `Round ${w.round} opens in ${left}.`
        : `Catch your breath. Next round in ${left}.`;
    }
    default: return 'Not open yet.';
  }
}

/**
 * The job to offer as Next job › after a round (skins.js nextRound): of the rounds ready now or within NEXT_WAIT_MS
 * (its button burning down until `at`), the one that takes the most time off, with the best round after it; another
 * job before this one. Nothing from County, nothing with the switch off. → { runId, at? } | null
 */
function nextJob(s, now, selfId, live) {
  if (!live() || jailed(s, now)) return null;
  const runs = s.active.filter((run) => workSkin(opOf(run), s).on);
  const best = nextRound(runs, now, lastWorkAt(s.active), { selfId, waitMs: NEXT_WAIT_MS });
  if (!best) return null;
  return { runId: best.run.runId, ...(best.at > now ? { at: best.at } : {}) };
}

/**
 * The word on a round's stamp. A practice round never grades below GOOD (the foundation's gift, and the cut is a GOOD's);
 * when the gift is all that made it a GOOD, the stamp says WARM-UP, so it does not call a board of misses good. The
 * bands are the ones the round was graded on (an engine whose bands scale with its params says so: the POUR's one bag).
 */
function stampWord(play, graded, grade) {
  const eng = engineFor(play.engine);
  const bands = typeof eng?.bandsFor === 'function' ? eng.bandsFor(play.params) : eng?.bands;
  const gift = play.params?.practice && grade === 'GOOD' && bands && roundScore(graded.score) < bands.good;
  return gift ? 'WARM-UP' : grade;
}

/** The stats of a round played to its end (finished or expired): rounds, perfects and the PERFECT streak. */
function countRound(s, grade) {
  const st = s.stats;
  st.rounds = (st.rounds || 0) + 1;
  if (grade === 'PERFECT') {
    st.perfects = (st.perfects || 0) + 1;
    st.perfectStreak = (st.perfectStreak || 0) + 1;
    st.bestPerfectStreak = Math.max(st.bestPerfectStreak || 0, st.perfectStreak);
  } else {
    st.perfectStreak = 0;
  }
}

/** An expiry, and a finish that came too late (the same thing, README §6): a MISS with no time. */
function lapse(s, play, now, live, { expired }) {
  const { run, k, open } = openRound(s, play);
  if (open) run.work.done[k] = 'M';
  countRound(s, 'MISS');
  return {
    grade: 'MISS', stamp: 'MISS', effects: [], ...(expired ? { expired: true } : {}),
    run: run ? { runId: run.runId, endsAt: run.endsAt } : null,
    next: run ? nextJob(s, now, run.runId, live) : null
  };
}

/**
 * +1 loyalty for the crew on the job of a PERFECT, within the job's cap of 3. The cap is only spent when someone on
 * the crew can still gain (loyalty tops out at 100). → what the most loyal gain was (0 or 1)
 */
function crewLoyalty(s, run) {
  const crew = run.crew.map((id) => s.crew.find((m) => m.id === id)).filter(Boolean);
  if (!crew.some((m) => m.loyalty < 100)) return 0;
  const add = addRunMod(run, 'loyalty', 1);
  let gain = 0;
  for (const m of crew) {
    const before = m.loyalty;
    m.loyalty = Math.min(100, m.loyalty + add);
    gain = Math.max(gain, m.loyalty - before);
  }
  return gain;
}

/**
 * The kind. `live` is the feature's switch (LIVE.work): off, no round is dealt ("Not open yet.") and no report offers
 * Next job ›; a round already open still finishes.
 */
export const makeWorkKind = ({ live = () => isLive('work') } = {}) => ({
  kind: 'work',

  /** POST /api/play/start { kind: 'work', ref: runId }: deals the job's next round, after every check. */
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    if (!live()) throw new GameError('Not open yet.', 'not_open');
    const run = runFor(s, ref);
    if (!run) throw new GameError('That job is not on your books.', 'bad_ref');
    if (jailed(s, now)) throw new GameError('You can\'t work a job from County.', 'jailed');
    const skin = workSkin(opOf(run), s);
    if (!skin.on) throw new GameError('Not open yet.', 'not_open');
    const w = workRound(run, now, lastWorkAt(s.active));
    if (w.state !== 'ready') throw new GameError(refusal(run, w, now), w.state === 'wait' ? 'wait' : 'no_round');
    // The round is dealt in the job's look (skins.js opts: a COUNT's art, label and scale, the running engine's rpm
    // reading, a SORT's deck), so its params carry them to the stage. A SORT deck has its own tells, so each gets its
    // own practice round (counted in s.plays.seen under 'sort:<deck>'); every other look shares its engine's.
    const opts = skin.opts;
    const deckKey = skin.deck ? `${skin.engine}:${skin.deck}` : null;
    const practice = isPractice(s, skin.engine) || (!!deckKey && !(s.plays.seen[deckKey] > 0));
    const spec = prepare(s, now, rng, skin.engine, { practice, reduced, opts });
    if (deckKey) s.plays.seen[deckKey] = (s.plays.seen[deckKey] || 0) + 1;
    // Starting spends the round: the params (and in effect the seed) are public from here on.
    run.work.done.push('O');
    run.work.lastAt = now;
    return {
      ...spec,
      skin: { title: skin.title, icon: skin.icon, art: skin.art, kicker: skin.racket, hint: skin.hint },
      meta: { round: w.round, of: w.n }
    };
  },

  /**
   * The round's grade, applied: the time (only through applyRunMods) and the loyalty of a PERFECT, within its per-job
   * cap. Refuses (a GameError: the round is spent, nothing changes) when the job is gone or the boss has gone to County
   * since the round was dealt. A late finish is an expiry.
   */
  finish(s, play, graded, now) {
    const { run, k, open } = openRound(s, play);
    if (!run) throw new GameError('That job is off the books. The round did not count.', 'run_gone');
    if (!open) throw new GameError('That round is over.', 'play_gone');
    if (jailed(s, now)) {
      run.work.done[k] = 'F';
      throw new GameError('You are in County now. The round did not count.', 'jailed');
    }
    if (graded.late) return lapse(s, play, now, live, { expired: false });
    const grade = LETTER[graded.grade] ? graded.grade : 'MISS';
    run.work.done[k] = LETTER[grade];
    const effects = [];
    const before = run.endsAt;
    const share = roundShare(run.work.n, grade);
    if (share > 0 && addRunMod(run, 'shave', share) > 0) applyRunMods(run, now);
    const cut = run.endsAt - before;
    if (cut < 0) effects.push({ k: 'time', v: cut });
    if (grade === 'PERFECT') {
      const loyalty = crewLoyalty(s, run);
      if (loyalty > 0) effects.push({ k: 'loyalty', v: loyalty });
    }
    countRound(s, grade);
    // The stamp rounds the cut to the nearest second: it never claims more than was taken off.
    const said = spanClock(cut, { nearest: true });
    const word = stampWord(play, graded, grade);
    return {
      grade,
      stamp: cut < 0 && said !== '0:00' ? `${word} −${said}` : word,
      effects,
      run: { runId: run.runId, endsAt: run.endsAt },
      next: nextJob(s, now, run.runId, live)
    };
  },

  /**
   * Esc, the X, another start, a collect: no time, and the round stays spent. A forfeit after GO breaks the PERFECT
   * streak (a bad round cannot be walked away from to keep it), though it is not a round played.
   */
  forfeit(s, play, now) {
    const { run, k, open } = openRound(s, play);
    if (open) run.work.done[k] = 'F';
    if (now >= play.goAt) s.stats.perfectStreak = 0;
    return { grade: 'FORFEIT', stamp: null, effects: [] };
  },

  /** Left open 5 s past its deadline: a MISS. */
  expire(s, play, now) {
    return lapse(s, play, now, live, { expired: true });
  }
});

export default makeWorkKind();
