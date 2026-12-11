// Work It (docs/plays/work.md, PLAN §3.1): hands-on rounds that shove a running job's clock. The kind on the server
// (rounds by planned time, marks, gaps, the shave through the one clamp, heat and loyalty caps, jail, collect,
// expiry, late finishes, practice rounds, the report), the shared table of skins, the copy, and the client's hooks
// (the row's button, pips and chips, the rail card, the stage's look, the phone's chip).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { load, src } from './client-env.js';
import { OPS } from '../shared/data.js';
import { OPS_BY_ID } from '../shared/formulas.js';
import { engineFor, engineBuilt } from '../shared/play/index.js';
import { isLive } from '../shared/play/features.js';
import { WORK, WORK_SKINS, workSkin, workRound, lastWorkAt, roundShare, spanClock } from '../shared/play/skins.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { PLAY } from '../server/game/play.js';
import { kindFor } from '../server/game/kinds/index.js';
import { planRun, normalizeRun, workRounds } from '../server/game/runmods.js';
import { copyCheck } from '../server/game/copycheck.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, member, T0 } from './helpers.js';
import { boot, client } from './http-helpers.js';

const throwsGame = (fn, re, code) => assert.throws(
  fn,
  (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code),
  `expected GameError ${re} ${code || ''}`
);

/** A boss with one job on the clock, started at `startedAt` and planned to last `planned` ms. */
function withRun(planned, { opId = 'dime_bags', crew = [], startedAt = T0, extra = {}, runId = 'r50', state } = {}) {
  const s = state || newState({ stash: 10_000, ...extra });
  const run = {
    runId, opId, startedAt, endsAt: startedAt + planned, crew: crew.map((m) => m.id), cost: 0, risk: 0.05, botch: 0.05,
    payMin: 100, payMax: 200, respect: 4, heat: 2, jailSeconds: 60, seizeFrac: 0.1, arrestChance: 0
  };
  planRun(run, planned);
  for (const m of crew) {
    if (!s.crew.some((c) => c.id === m.id)) s.crew.push(m);
    s.crew.find((c) => c.id === m.id).runId = runId;
  }
  s.active.push(run);
  return s;
}
/** Past the practice rounds of both built engines (so a round can grade MISS). */
const seasoned = (s) => Object.assign(s.plays.seen, { needle: 5, pour: 5 }) && s;

const start = (s, now, ref = 'r50', rng = seededRandom(9)) => {
  const out = E.startPlay(s, now, rng, { kind: 'work', ref });
  return { state: out.state, play: out.result.play, result: out.result };
};

/** Inputs for a grade on the play's engine: PERFECT (the ideal), GOOD (part of it) or MISS (nothing). */
function inputsFor(play, grade) {
  const eng = engineFor(play.engine);
  const best = eng.ideal(play.params);
  if (grade === 'PERFECT') return best;
  if (grade === 'MISS') return undefined;
  return play.engine === 'needle' ? { taps: best.taps.slice(0, 2) } : { holds: best.holds.slice(0, 1) };
}
/** When a finish with these inputs is honest: after the engine's floor and the last input, plus a beat. */
function honestAt(play, inputs) {
  const eng = engineFor(play.engine);
  const times = eng.times(eng.sanitize(inputs));
  return play.goAt + Math.max(eng.floorMs(play.params), times.length ? times[times.length - 1] : 0) + 100;
}
function finish(s, play, grade, now) {
  const inputs = inputsFor(play, grade);
  const out = E.finishPlay(s, now ?? honestAt(play, inputs), seededRandom(1), { id: play.id, inputs });
  return { state: out.state, report: out.result.report };
}
/** Starts and finishes one round with this grade; returns the state, the play and the report. */
function round(s, now, grade, ref = 'r50') {
  const st = start(s, now, ref);
  const fin = finish(st.state, st.play, grade);
  assert.equal(fin.report.grade, grade, 'the round graded as meant');
  return { ...fin, play: st.play };
}
const runOf = (s, id = 'r50') => s.active.find((r) => r.runId === id);
/** The heat a plain tick would leave at `now` (heat cools over time). */
const heatAt = (s, now) => E.tick(s, now, seededRandom(1)).state.heat;

describe('Work It: the kind is live', () => {
  test('the switch is on and the kind replaced its stub', () => {
    assert.equal(isLive('work'), true);
    const K = kindFor('work');
    assert.notEqual(K.stub, true);
    for (const hook of ['start', 'finish', 'forfeit', 'expire']) assert.equal(typeof K[hook], 'function', hook);
    // Work It needs no tick, collect or side-play hooks: nothing of it runs unless the player starts a round.
    for (const hook of ['housekeeping', 'onCollect', 'take', 'holds', 'next', 'pass']) assert.equal(K[hook], undefined, hook);
  });
});

describe('Work It: rounds by planned time', () => {
  test('0 under 20 s, 1 for 20-59 s, 2 for 60-179 s, 3 for 180 s and more', () => {
    for (const [sec, n] of [[8, 0], [19.999, 0], [20, 1], [45, 1], [59.9, 1], [60, 2], [120, 2], [179, 2], [180, 3], [1800, 3]]) {
      assert.equal(workRounds(sec * 1000), n, `${sec} s`);
    }
    // The real jobs: Lift Some Wallets stays one tap, Dime Bags gets one round.
    const s = newState({ stash: 1000 });
    const wallets = E.startOp(s, T0, seededRandom(1), { opId: 'pickpocket', crewIds: [] }).result.run;
    const dime = E.startOp(s, T0, seededRandom(1), { opId: 'dime_bags', crewIds: [] }).result.run;
    assert.equal(wallets.work.n, 0);
    assert.equal(dime.work.n, 1);
    assert.equal(dime.planned, 20_000);
  });

  test('a job with no rounds, and an old run, cannot be worked', () => {
    const s = withRun(8000, { opId: 'pickpocket' });
    throwsGame(() => start(s, T0 + 1000), /runs itself/, 'no_round');
    const old = newState();
    old.active = [normalizeRun({ runId: 'r9', opId: 'dime_bags', startedAt: T0, endsAt: T0 + 60_000, crew: [], cost: 0, risk: 0.05, botch: 0.05, payMin: 1, payMax: 2, respect: 1, heat: 1, jailSeconds: 60, seizeFrac: 0.1, arrestChance: 0 })];
    assert.equal(old.active[0].work.n, 0, 'runs from before the plays get no rounds');
    throwsGame(() => start(old, T0 + 30_000, 'r9'), /runs itself/);
    throwsGame(() => start(newState(), T0, 'r404'), /not on your books/, 'bad_ref');
    throwsGame(() => start(newState(), T0, undefined), /not on your books/, 'bad_ref');
  });
});

describe('Work It: marks, gaps and the clock', () => {
  test('round 2 of 2 opens at 40%, rounds 2 and 3 of 3 at 30% and 60%', () => {
    const s2 = withRun(100_000, { opId: 'club_pills' });
    const r1 = round(s2, T0 + 1000, 'GOOD');
    throwsGame(() => start(r1.state, T0 + 39_999), /^Round 2 opens in 0:01\.$/, 'wait');
    const r2 = start(r1.state, T0 + 40_000);
    assert.deepEqual(r2.play.meta, { round: 2, of: 2 });
    throwsGame(() => start(finish(r2.state, r2.play, 'GOOD').state, T0 + 70_000), /every round/, 'no_round');

    const s3 = withRun(200_000, { opId: 'club_pills' });
    const a = round(s3, T0, 'PERFECT');
    throwsGame(() => start(a.state, T0 + 59_000), /^Round 2 opens in 0:01\.$/);
    const b = round(a.state, T0 + 60_000, 'PERFECT');
    throwsGame(() => start(b.state, T0 + 119_500), /^Round 3 opens in 0:01\.$/);
    const c = start(b.state, T0 + 120_000);
    assert.deepEqual(c.play.meta, { round: 3, of: 3 });
  });

  test('10 s between rounds of a job, 4 s between any two rounds', () => {
    // A job whose marks are long past: only the gaps hold it back.
    const s = withRun(200_000, { opId: 'club_pills', startedAt: T0 - 150_000 });
    withRun(100_000, { opId: 'protection', runId: 'r51', state: s });
    const a = round(s, T0, 'GOOD');
    throwsGame(() => start(a.state, T0 + 3999, 'r51'), /^Catch your breath\. Next round in 0:01\.$/, 'wait');
    const b = round(a.state, T0 + 4000, 'GOOD', 'r51');
    throwsGame(() => start(b.state, T0 + 9999), /Catch your breath/, 'wait');
    assert.equal(start(b.state, T0 + 10_000).play.meta.round, 2, 'its own gap runs from its own last round');
  });

  test('a round needs 3 s left on the job; a finished job and County refuse it, laying low does not', () => {
    const s = withRun(20_000);
    throwsGame(() => start(s, T0 + 17_001), /Too late to work this one/, 'no_round');
    throwsGame(() => start(s, T0 + 20_000), /That job is done\. Collect it\./);
    assert.ok(start(s, T0 + 17_000).play, 'exactly 3 s left is enough');
    const jailed = withRun(20_000, { extra: { jail: { since: T0, until: T0 + 600_000, bail: 500, reason: 'x' } } });
    throwsGame(() => start(jailed, T0 + 1000), /^You can't work a job from County\.$/, 'jailed');
    const low = withRun(20_000, { extra: { layLowUntil: T0 + 600_000, layLowLockedUntil: T0 + 300_000 } });
    assert.ok(start(low, T0 + 1000).play, 'the job is already out: laying low is fine');
  });

  test('rackets whose engine is not built yet get no rounds and are refused as not open', () => {
    for (const opId of ['fence_pistols', 'avenue', 'jewelry']) {
      const op = OPS_BY_ID[opId];
      assert.equal(workSkin(op).on, engineBuilt(workSkin(op).engine), opId);
      if (workSkin(op).on) continue; // their engine package has landed
      throwsGame(() => start(withRun(100_000, { opId }), T0 + 1000), /^Not open yet\.$/, 'not_open');
    }
  });
});

describe('Work It: the shave, the heat and the loyalty', () => {
  test('PERFECT = 20% ÷ rounds of the planned time, GOOD = 60% of that, MISS = nothing', () => {
    const one = round(withRun(20_000), T0 + 1000, 'PERFECT');
    assert.equal(runOf(one.state).endsAt, T0 + 16_000);
    assert.equal(one.report.stamp, 'PERFECT −0:04');
    assert.deepEqual(one.report.effects, [{ k: 'time', v: -4000 }]);
    assert.deepEqual(runOf(one.state).work.done, ['P']);

    const good = round(withRun(100_000, { opId: 'club_pills' }), T0 + 1000, 'GOOD');
    assert.equal(runOf(good.state).endsAt, T0 + 94_000);
    assert.equal(good.report.stamp, 'GOOD −0:06');

    const miss = round(seasoned(withRun(100_000, { opId: 'club_pills' })), T0 + 1000, 'MISS');
    assert.equal(runOf(miss.state).endsAt, T0 + 100_000);
    assert.equal(miss.report.stamp, 'MISS');
    assert.deepEqual(runOf(miss.state).work.done, ['M']);
    assert.equal(roundShare(3, 'PERFECT'), WORK.shave / 3);
    assert.equal(roundShare(2, 'GOOD'), (WORK.shave / 2) * WORK.good);
    assert.equal(roundShare(0, 'PERFECT'), 0);
  });

  test('all PERFECT is exactly 20% off, recomputed from the planned time, never subtracted twice', () => {
    const planned = 300_000;
    let s = withRun(planned, { opId: 'cook_batch' });
    s = round(s, T0, 'PERFECT').state;
    s = round(s, T0 + 0.3 * planned, 'PERFECT').state;
    const last = round(s, T0 + 0.6 * planned, 'PERFECT');
    const run = runOf(last.state);
    assert.equal(run.endsAt, T0 + 0.8 * planned);
    assert.equal(run.mods.shave, 0.2);
    assert.equal(last.report.stamp, 'PERFECT −0:20');
    assert.ok(run.endsAt >= run.startedAt + 0.8 * run.planned, 'never below 80% of planned');
  });

  test('a shave never ends the job sooner than a second from now', () => {
    // A 50 s job worked 12 s before its end: PERFECT would end it at 40 s, which is already past by the finish.
    const s = seasoned(withRun(50_000));
    const st = start(s, T0 + 38_000);
    const now = honestAt(st.play, inputsFor(st.play, 'PERFECT'));
    assert.ok(now + 1000 < T0 + 50_000 && now + 1000 > T0 + 40_000, 'the clamp is what holds it');
    const fin = finish(st.state, st.play, 'PERFECT', now);
    assert.equal(runOf(fin.state).endsAt, now + 1000);
    assert.deepEqual(fin.report.effects, [{ k: 'time', v: now + 1000 - (T0 + 50_000) }]);
  });

  test('a MISS adds 1 heat, at most 3 per job; an expiry or a late finish adds none', () => {
    let s = seasoned(withRun(300_000, { opId: 'cook_batch', extra: { heat: 10 } }));
    s.active[0].mods.heat = 2; // two misses already on this job
    const a = round(s, T0, 'MISS');
    assert.equal(a.state.heat, heatAt(s, honestAt(a.play, undefined)) + 1);
    assert.deepEqual(a.report.effects, [{ k: 'heat', v: 1 }]);
    const b = round(a.state, T0 + 90_000, 'MISS');
    assert.equal(b.state.heat, heatAt(a.state, honestAt(b.play, undefined)), 'the cap: no more heat from this job');
    assert.deepEqual(b.report.effects, []);
    assert.equal(runOf(b.state).mods.heat, 3);
  });

  test('a PERFECT with crew gives the crew +1 loyalty, at most 3 per job; without crew, none', () => {
    const crew = [member('dealer', { loyalty: 50 }), member('muscle', { loyalty: 99 })];
    let s = withRun(300_000, { opId: 'cook_batch', crew });
    const a = round(s, T0, 'PERFECT');
    assert.deepEqual(a.state.crew.map((m) => m.loyalty), [51, 100]);
    assert.deepEqual(a.report.effects, [{ k: 'time', v: -20_000 }, { k: 'loyalty', v: 1 }]);
    s = a.state;
    s.active[0].mods.loyalty = 3;
    const b = round(s, T0 + 90_000, 'PERFECT');
    assert.deepEqual(b.state.crew.map((m) => m.loyalty), [51, 100], 'capped at +3 a job');
    assert.ok(!b.report.effects.some((e) => e.k === 'loyalty'));
    const solo = round(withRun(20_000), T0 + 1000, 'PERFECT');
    assert.ok(!solo.report.effects.some((e) => e.k === 'loyalty'));
  });

  test('an unworked job pays exactly what it pays today; a worked one pays the same, only sooner', () => {
    const s = newState({ stash: 5000, nextEventAt: Number.MAX_SAFE_INTEGER });
    const { state, result } = E.startOp(s, T0, seededRandom(3), { opId: 'dime_bags', crewIds: [] });
    const run = result.run;
    const plain = E.collectOp(state, run.endsAt, seededRandom(11), { runId: run.runId });
    const worked = round(state, T0 + 1000, 'PERFECT', run.runId);
    const early = E.collectOp(worked.state, runOf(worked.state, run.runId).endsAt, seededRandom(11), { runId: run.runId });
    assert.equal(runOf(worked.state, run.runId).endsAt, run.endsAt - 4000);
    const strip = (o) => ({ ...o, line: null });
    assert.deepEqual(strip(early.result.outcome), strip(plain.result.outcome), 'the same payout, respect and heat');
    assert.equal(worked.state.stash, state.stash, 'no cash changes hands in a round');
  });
});

describe('Work It: the lifecycle', () => {
  test('starting spends the round: forfeit, then start again is refused or deals the next one, never the same', () => {
    const one = withRun(20_000);
    const a = start(one, T0 + 1000);
    assert.deepEqual(runOf(a.state).work.done, ['O']);
    assert.equal(runOf(a.state).work.lastAt, T0 + 1000);
    const f = E.forfeitPlay(a.state, T0 + 2000, seededRandom(1), { id: a.play.id });
    assert.equal(f.result.report.grade, 'FORFEIT');
    assert.deepEqual(f.result.report.effects, []);
    assert.deepEqual(runOf(f.state).work.done, ['F']);
    throwsGame(() => start(f.state, T0 + 15_000), /every round/);

    const two = withRun(100_000, { opId: 'club_pills', startedAt: T0 - 60_000 });
    const b = start(two, T0);
    // A second start on the same job forfeits the first and waits out the job's gap: never the same round again.
    throwsGame(() => start(b.state, T0 + 500), /Catch your breath/);
    const c = start(b.state, T0 + 10_000);
    assert.equal(c.result.forfeited.grade, 'FORFEIT');
    assert.deepEqual(c.play.meta, { round: 2, of: 2 });
    assert.deepEqual(runOf(c.state).work.done, ['F', 'O']);
    assert.notEqual(c.play.id, b.play.id);
  });

  test('collecting the job forfeits its open round; Collect all too', () => {
    const s = withRun(20_000);
    const a = start(s, T0 + 15_000);
    const done = E.collectOp(a.state, T0 + 20_000, seededRandom(2), { runId: 'r50' }).state;
    assert.equal(done.plays.open, null);
    assert.equal(done.active.length, 0);
    assert.equal(done.stats.rounds, 0, 'a forfeit is not a round played');
    const all = E.collectAll(a.state, T0 + 20_000, seededRandom(2)).state;
    assert.equal(all.plays.open, null);
    throwsGame(() => E.finishPlay(done, T0 + 20_500, seededRandom(1), { id: a.play.id, inputs: inputsFor(a.play, 'PERFECT') }), /That round is over/, 'play_gone');
  });

  test('an expired round is a MISS with no heat; a late finish is the same', () => {
    const s = seasoned(withRun(100_000, { opId: 'club_pills', extra: { heat: 20 } }));
    const a = start(s, T0 + 1000);
    const at = a.play.deadline + PLAY.expireAfterMs + 1;
    const expired = E.tick(a.state, at, seededRandom(1)).state;
    assert.equal(expired.plays.open, null);
    assert.deepEqual(runOf(expired).work.done, ['M']);
    assert.equal(runOf(expired).endsAt, T0 + 100_000);
    assert.equal(runOf(expired).mods.heat, 0);
    assert.equal(expired.heat, heatAt(s, at));
    assert.equal(expired.stats.rounds, 1);

    const late = E.finishPlay(a.state, a.play.deadline + PLAY.finishGraceMs + 1, seededRandom(1), { id: a.play.id, inputs: inputsFor(a.play, 'PERFECT') });
    const rep = late.result.report;
    assert.equal(rep.late, true);
    assert.equal(rep.grade, 'MISS');
    assert.deepEqual(rep.effects, []);
    assert.equal(runOf(late.state).endsAt, T0 + 100_000, 'a late PERFECT shaves nothing');
    assert.equal(runOf(late.state).mods.heat, 0);
  });

  test('a finish whose job is gone is refused, and the round is spent', () => {
    const s = withRun(20_000);
    const a = start(s, T0 + 1000);
    const gone = structuredClone(a.state);
    gone.active = [];
    const out = E.finishPlay(gone, honestAt(a.play, inputsFor(a.play, 'PERFECT')), seededRandom(1), { id: a.play.id, inputs: inputsFor(a.play, 'PERFECT') });
    assert.equal(out.result.report.grade, null);
    assert.match(out.result.report.refused, /off the books/);
    assert.equal(out.state.plays.open, null);
    assert.equal(out.state.stats.rounds, 0);
  });

  test('the first round of each engine is its practice round, with the long count; later ones are not', () => {
    let s = withRun(20_000);
    withRun(100_000, { opId: 'club_pills', runId: 'r51', state: s });
    withRun(100_000, { opId: 'corner', runId: 'r52', state: s });
    const a = start(s, T0 + 1000);
    assert.equal(a.play.engine, 'needle');
    assert.equal(a.play.params.practice, true);
    assert.equal(a.play.goAt, T0 + 1000 + PLAY.countdownMs + PLAY.demoMs);
    s = finish(a.state, a.play, 'PERFECT').state;
    const b = start(s, T0 + 20_000, 'r51');
    assert.equal(b.play.engine, 'pour');
    assert.equal(b.play.params.practice, true, 'each engine has its own');
    s = finish(b.state, b.play, 'PERFECT').state;
    const c = start(s, T0 + 30_000, 'r52');
    assert.equal(c.play.params.practice, false);
    assert.equal(c.play.goAt, T0 + 30_000 + PLAY.countdownMs, 'the full count for the first three plays of an engine');
  });

  test('the play and the report: skin, meta, stamp, effects, run and the next job', () => {
    const s = seasoned(withRun(100_000, { opId: 'club_pills', startedAt: T0 - 50_000 }));
    // Another job: its round 1 is done, its round 2 opens at 40%, 8 s from now.
    withRun(100_000, { opId: 'corner', runId: 'r51', startedAt: T0 - 32_000, state: s });
    Object.assign(runOf(s, 'r51').work, { done: ['P'], lastAt: T0 - 30_000 });
    const a = start(s, T0, 'r50');
    assert.equal(a.play.kind, 'work');
    assert.equal(a.play.ref, 'r50');
    assert.deepEqual(a.play.skin, { title: 'Bag It', icon: 'powder-bag', art: 'scale', kicker: 'Narcotics', hint: WORK_SKINS.drugs.hint });
    assert.deepEqual(a.play.meta, { round: 1, of: 2 });
    for (const k of Object.keys(a.result)) assert.ok(['play'].includes(k), k);
    assert.ok(!('seed' in a.play) && !('secret' in a.play));
    const fin = finish(a.state, a.play, 'PERFECT');
    const r = fin.report;
    assert.equal(r.kind, 'work');
    assert.equal(r.grade, 'PERFECT');
    assert.equal(r.stamp, 'PERFECT −0:10');
    assert.deepEqual(r.run, { runId: 'r50', endsAt: T0 + 40_000 });
    assert.equal(r.parts.length, 2);
    // Next job ›: the other job's round, held until its mark (this job's own round 2 waits 10 s, and comes second).
    assert.ok(honestAt(a.play, inputsFor(a.play, 'PERFECT')) < T0 + 8000);
    assert.deepEqual(r.next, { runId: 'r51', at: T0 + 8000 });
    runOf(fin.state, 'r51').work.done.push('G');
    assert.deepEqual(finish(start(fin.state, T0 + 10_000, 'r50').state, start(fin.state, T0 + 10_000, 'r50').play, 'GOOD').report.next, null);
    assert.ok(fin.state.active.every((run) => !('seed' in run)));
    const view = buildView(fin.state, T0 + 5000);
    assert.equal(view.state.hidden, undefined);
    // With nothing else to work, no next job.
    const lone = round(withRun(20_000), T0 + 1000, 'PERFECT');
    assert.equal(lone.report.next, null);
  });

  test('the stats count rounds, PERFECTs and the PERFECT streak', () => {
    let s = seasoned(withRun(300_000, { opId: 'cook_batch' }));
    withRun(300_000, { opId: 'cook_batch', runId: 'r51', state: s });
    s = round(s, T0, 'PERFECT').state;
    s = round(s, T0 + 5000, 'PERFECT', 'r51').state;
    assert.deepEqual([s.stats.rounds, s.stats.perfects, s.stats.perfectStreak, s.stats.bestPerfectStreak], [2, 2, 2, 2]);
    s = round(s, T0 + 90_000, 'GOOD').state;
    assert.deepEqual([s.stats.rounds, s.stats.perfects, s.stats.perfectStreak, s.stats.bestPerfectStreak], [3, 2, 0, 2]);
    s = round(s, T0 + 100_000, 'PERFECT', 'r51').state;
    assert.deepEqual([s.stats.perfectStreak, s.stats.bestPerfectStreak], [1, 2]);
  });

  test('a perfect bot never takes more than 20% off a job, on any job, from any start', () => {
    for (const op of OPS.filter((o) => o.time >= 20 && workSkin(o).on)) {
      const planned = op.time * 1000;
      let s = seasoned(withRun(planned, { opId: op.id }));
      let now = T0;
      for (let guard = 0; guard < 20; guard++) {
        const w = workRound(runOf(s), now, lastWorkAt(s.active));
        if (w.state !== 'ready' && w.state !== 'wait') break;
        now = Math.max(now, w.at);
        const st = start(s, now);
        const fin = finish(st.state, st.play, 'PERFECT');
        s = fin.state;
        now = honestAt(st.play, inputsFor(st.play, 'PERFECT'));
        const run = runOf(s);
        assert.ok(run.endsAt >= run.startedAt + 0.8 * planned, op.id);
      }
      const run = runOf(s);
      assert.equal(run.work.done.length, workRounds(planned), `${op.id}: every round played`);
      assert.equal(run.endsAt, run.startedAt + Math.round(0.8 * planned), `${op.id}: exactly 20% off`);
    }
  });
});

describe('Work It: the shared table and the copy', () => {
  test('every racket has a round; Street, Rackets and Narcotics run on the built engines', () => {
    const cats = new Set(OPS.map((o) => o.cat));
    for (const cat of cats) assert.ok(WORK_SKINS[cat], cat);
    assert.deepEqual(Object.fromEntries(Object.entries(WORK_SKINS).map(([c, k]) => [c, [k.engine, k.art]])), {
      street: ['needle', 'sweep'], rackets: ['needle', 'gauge'], drugs: ['pour', 'scale'],
      arms: ['sort', 'crates'], vice: ['sort', 'door'], heists: ['dial', 'dial']
    });
    for (const cat of ['street', 'rackets', 'drugs']) assert.equal(workSkin({ cat }).on, true, cat);
    // The per-job titles name real jobs of their racket.
    for (const [cat, k] of Object.entries(WORK_SKINS)) {
      for (const id of Object.keys(k.jobs)) assert.equal(OPS_BY_ID[id]?.cat, cat, id);
    }
    assert.equal(workSkin(OPS_BY_ID.dime_bags).title, 'Make the Handoff');
    assert.equal(workSkin(OPS_BY_ID.boost_car).title, 'Spark the Wires');
    assert.equal(workSkin(OPS_BY_ID.liquor_store).title, 'Case the Register');
    assert.equal(workSkin(OPS_BY_ID.package).title, 'Weigh the Package');
    assert.equal(workSkin(OPS_BY_ID.cook_batch).title, 'Cut the Batch');
    assert.equal(workSkin(OPS_BY_ID.corner).title, 'Bag It');
    assert.equal(workSkin(OPS_BY_ID.protection).title, 'Lean on Him');
    assert.equal(workSkin(OPS_BY_ID.burlesque_door).racket, 'Nightlife');
    assert.equal(workSkin({ id: 'gone', cat: 'nope' }).cat, 'street', 'an unknown racket counts as Street');
  });

  test('workRound reads a run the way the server deals it', () => {
    const run = planRun({ startedAt: T0, endsAt: T0 + 100_000 }, 100_000);
    assert.deepEqual(workRound(run, T0), { n: 2, done: 0, round: 1, state: 'ready', at: T0 });
    run.work.done.push('P');
    run.work.lastAt = T0;
    assert.deepEqual(workRound(run, T0 + 1000), { n: 2, done: 1, round: 2, state: 'wait', at: T0 + 40_000 });
    assert.equal(workRound(run, T0 + 40_000, T0 + 38_000).at, T0 + 42_000, 'the 4 s gap after any round');
    assert.equal(workRound(run, T0 + 97_001).state, 'lapsed');
    run.work.done.push('G');
    assert.equal(workRound(run, T0 + 50_000).state, 'done');
    assert.equal(workRound({ work: { n: 0, done: [] } }, T0).state, 'none');
    assert.equal(lastWorkAt([{ work: { lastAt: 5 } }, { work: { lastAt: 9 } }, {}]), 9);
    assert.equal(spanClock(-4000), '0:04');
    assert.equal(spanClock(65_001), '1:06');
    assert.equal(spanClock(3_723_000), '1:02:03');
  });

  test('every string Work It shows passes the copy check, the Door under the Nightlife rules', () => {
    const { vice, ...rest } = WORK_SKINS;
    copyCheck('work skins', Object.values(rest).map((k) => [k.title, k.hint, Object.values(k.jobs)]), { max: 60 });
    copyCheck('work door', [vice.title, vice.hint, Object.values(vice.jobs)], { max: 60, nightlife: true });
    const server = src('server/game/kinds/work.js');
    const messages = [...server.matchAll(/'([A-Z](?:[^'\\]|\\.)* (?:[^'\\]|\\.)*\.)'/g), ...server.matchAll(/`((?:Round|Catch)[^`]+)`/g)].map((m) => m[1].replace(/\\'/g, '\''));
    assert.ok(messages.length >= 8, `${messages.length} refusals`);
    copyCheck('work refusals', messages, { max: 80 });
    const client = src('public/js/play/kinds/work.js');
    // Every line the client puts in front of the player, each checked to be really there.
    const lines = ['Work it', 'Work it:', 'do the job yourself and it finishes sooner.', 'Worked', 'Work the board', ' ready · ', 'Got it', 'Perfect', 'Round ', ' of ', 'Old business'];
    for (const line of lines) assert.ok(client.includes(line), line);
    copyCheck('work client', lines, { max: 80 });
  });
});

describe('Work It over HTTP', () => {
  test('start, finish, and the job\'s clock in the view', async () => {
    const ctx = await boot();
    try {
      const c = client(ctx.base);
      const reg = await c.post('/api/auth/register', { name: 'Hands On', password: 'correct horse 9', avatar: { seed: 3, gender: 'f' }, ageOk: true });
      assert.equal(reg.status, 200, JSON.stringify(reg.body));
      await c.post('/api/dev/grant', { cash: 1000 });
      const op = await c.post('/api/ops/start', { opId: 'dime_bags', crewIds: [] });
      assert.equal(op.status, 200, JSON.stringify(op.body));
      const runId = op.body.result.run.runId;
      ctx.clock.now += 1000;
      const st = await c.post('/api/play/start', { kind: 'work', ref: runId });
      assert.equal(st.status, 200, JSON.stringify(st.body));
      const { play } = st.body.result;
      assert.equal(play.skin.title, 'Make the Handoff');
      const inputs = engineFor(play.engine).ideal(play.params);
      ctx.clock.now = honestAt(play, inputs);
      const fin = await c.post('/api/play/finish', { id: play.id, inputs });
      assert.equal(fin.status, 200);
      const { report } = fin.body.result;
      assert.equal(report.stamp, 'PERFECT −0:04');
      const run = fin.body.view.state.active.find((r) => r.runId === runId);
      assert.equal(run.endsAt, report.run.endsAt);
      assert.equal(run.endsAt, op.body.result.run.endsAt - 4000);
      const again = await c.post('/api/play/start', { kind: 'work', ref: runId });
      assert.equal(again.status, 400);
      assert.match(again.body.error, /every round/);
    } finally {
      await ctx.close();
    }
  });
});
