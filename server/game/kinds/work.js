// Work It (docs/plays/work.md): hands-on rounds that shove a running job's clock. A job of 20 s or more gets 1-3
// rounds (run.work.n, set when it starts); each round is one play on its racket's engine (shared/play/skins.js), and
// what the player does with it takes time off the job through the one clamp (runmods.js):
//   PERFECT  20% ÷ rounds of the planned time (all PERFECT = exactly 20% off), +1 loyalty for the crew (≤ +3 a job)
//   GOOD     60% of that
//   MISS     nothing, and +1 heat (≤ +3 a job)
// No cash changes hands: the job still pays through the normal collect.
//
// The rules: round k opens at its mark (40% for the second of two, 30% and 60% for three) with at least 3 s left on
// the job, 10 s after the job's last round started and 4 s after any round started; never from County; laying low is
// fine (the job is already out). Nightlife's door opens only once Roxie has given her word (skins.js). Starting a round spends it (run.work.done gets an 'O' and lastAt), so a forfeit, a
// second start or a collect never hands the same round back for a re-roll. A finish writes the grade ('P', 'G' or
// 'M'), a forfeit 'F', an expiry 'M' with no heat; a late finish counts as an expiry.
import { GameError } from '../errors.js';
import { prepare, isPractice } from '../play.js';
import { addRunMod, applyRunMods } from '../runmods.js';
import { OPS_BY_ID } from '../../../shared/formulas.js';
import { workSkin, workRound, lastWorkAt, roundShare, spanClock, WORK } from '../../../shared/play/skins.js';

/** How long ahead a next round may still be offered as Next job › (its button burns down until then). */
const NEXT_WAIT_MS = 10_000;
const LETTER = { PERFECT: 'P', GOOD: 'G', MISS: 'M' };

const runFor = (s, ref) => (typeof ref === 'string' ? s.active.find((r) => r.runId === ref) || null : null);
const opOf = (run) => (Object.hasOwn(OPS_BY_ID, run.opId) ? OPS_BY_ID[run.opId] : { id: run.opId, cat: 'street', name: 'Old business' });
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
 * The job to offer as Next job › after a round: the one whose round opens soonest (now, or within NEXT_WAIT_MS, its
 * button burning down until `at`), another job before this one. → { runId, at? } | null
 */
function nextJob(s, now, selfId) {
  const lastAny = lastWorkAt(s.active);
  let best = null;
  for (const run of s.active) {
    if (!workSkin(opOf(run), s).on) continue;
    const w = workRound(run, now, lastAny);
    if (w.state !== 'ready' && !(w.state === 'wait' && w.at - now <= NEXT_WAIT_MS)) continue;
    const at = Math.max(now, w.at);
    // Another job before this one, then the soonest to open, then the soonest to finish.
    const rank = [run.runId === selfId ? 1 : 0, at, run.endsAt];
    if (!best || (rank[0] - best.rank[0] || rank[1] - best.rank[1] || rank[2] - best.rank[2]) < 0) best = { run, at, rank };
  }
  if (!best) return null;
  return { runId: best.run.runId, ...(best.at > now ? { at: best.at } : {}) };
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

/** An expiry, and a finish that came too late (the same thing, README §6): a MISS with no heat and no time. */
function lapse(s, play, now, { expired }) {
  const { run, k, open } = openRound(s, play);
  if (open) run.work.done[k] = 'M';
  countRound(s, 'MISS');
  return {
    grade: 'MISS', stamp: 'MISS', effects: [], ...(expired ? { expired: true } : {}),
    run: run ? { runId: run.runId, endsAt: run.endsAt } : null,
    next: run ? nextJob(s, now, run.runId) : null
  };
}

export default {
  kind: 'work',

  /** POST /api/play/start { kind: 'work', ref: runId }: deals the job's next round, after every check. */
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    const run = runFor(s, ref);
    if (!run) throw new GameError('That job is not on your books.', 'bad_ref');
    if (s.jail && s.jail.until > now) throw new GameError('You can\'t work a job from County.', 'jailed');
    const skin = workSkin(opOf(run), s);
    if (!skin.on) throw new GameError('Not open yet.', 'not_open');
    const w = workRound(run, now, lastWorkAt(s.active));
    if (w.state !== 'ready') throw new GameError(refusal(run, w, now), w.state === 'wait' ? 'wait' : 'no_round');
    // A SORT round is dealt from its racket's deck (Arms: the crates, Nightlife: the door).
    const opts = skin.deck ? { deck: skin.deck } : undefined;
    const spec = prepare(s, now, rng, skin.engine, { practice: isPractice(s, skin.engine), reduced, opts });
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
   * The round's grade, applied: the time (only through applyRunMods), the heat of a MISS and the loyalty of a
   * PERFECT, each within its per-job cap. Refuses (a GameError: the round is spent, nothing changes) when the job is
   * gone. A late finish is an expiry.
   */
  finish(s, play, graded, now) {
    const { run, k, open } = openRound(s, play);
    if (!run) throw new GameError('That job is off the books. The round did not count.', 'run_gone');
    if (!open) throw new GameError('That round is over.', 'play_gone');
    if (graded.late) return lapse(s, play, now, { expired: false });
    const grade = LETTER[graded.grade] ? graded.grade : 'MISS';
    run.work.done[k] = LETTER[grade];
    const effects = [];
    const before = run.endsAt;
    const share = roundShare(run.work.n, grade);
    if (share > 0 && addRunMod(run, 'shave', share) > 0) applyRunMods(run, now);
    const cut = run.endsAt - before;
    if (cut < 0) effects.push({ k: 'time', v: cut });
    if (grade === 'MISS') {
      const heat = addRunMod(run, 'heat', 1);
      if (heat > 0) {
        s.heat = Math.min(100, s.heat + heat);
        effects.push({ k: 'heat', v: heat });
      }
    }
    if (grade === 'PERFECT') {
      const crew = run.crew.map((id) => s.crew.find((m) => m.id === id)).filter(Boolean);
      const loyalty = crew.length ? addRunMod(run, 'loyalty', 1) : 0;
      if (loyalty > 0) {
        for (const m of crew) m.loyalty = Math.min(100, m.loyalty + loyalty);
        effects.push({ k: 'loyalty', v: loyalty });
      }
    }
    countRound(s, grade);
    return {
      grade,
      stamp: cut < 0 ? `${grade} −${spanClock(cut)}` : grade,
      effects,
      run: { runId: run.runId, endsAt: run.endsAt },
      next: nextJob(s, now, run.runId)
    };
  },

  /** Esc, the X, another start, a collect: no heat, no time, and the round stays spent. */
  forfeit(s, play) {
    const { run, k, open } = openRound(s, play);
    if (open) run.work.done[k] = 'F';
    return { grade: 'FORFEIT', stamp: null, effects: [] };
  },

  /** Left open 5 s past its deadline: a MISS with no heat. */
  expire(s, play, now) {
    return lapse(s, play, now, { expired: true });
  }
};
