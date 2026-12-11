// Work It (docs/plays/work.md, PLAN §3.1): hands-on rounds that shove a running job's clock. The kind on the server
// (rounds by planned time, marks, gaps, the time a cut needs, the shave through the one clamp, the loyalty cap, jail,
// collect, expiry, late finishes, practice rounds, the report and its next job, the switch), the shared table of
// skins, the copy, and the client's hooks
// (the row's button, pips and chips, the rail card, the stage's look, the phone's chip).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { load, src } from './client-env.js';
import { OPS } from '../shared/data.js';
import { OPS_BY_ID } from '../shared/formulas.js';
import { engineFor, engineBuilt } from '../shared/play/index.js';
import { isLive } from '../shared/play/features.js';
import { WORK, WORK_SKINS, workSkin, workRound, lastWorkAt, roundShare, spanClock, minLeftMs, roundMsOf, perfectCut, nextRound, runEngine } from '../shared/play/skins.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { PLAY } from '../server/game/play.js';
import { kindFor, registerKind, unregisterKind } from '../server/game/kinds/index.js';
import { makeWorkKind } from '../server/game/kinds/work.js';
import { planRun, normalizeRun, workRounds } from '../server/game/runmods.js';
import { copyCheck } from '../server/game/copycheck.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, member, T0 } from './helpers.js';
import { boot, client } from './http-helpers.js';
import { inputsFor as gradeInputs } from './play-inputs.js';
import { COUNT_LABELS, countHint } from '../shared/play/count.js';
import { LIFT_LOOKS } from '../shared/play/lift.js';
import { POUR_LOOKS } from '../shared/play/pour.js';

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
/** Past the practice rounds of every engine and look Work It deals (so a round can grade MISS). */
const seasoned = (s) => Object.assign(s.plays.seen, { count: 5, lift: 5, pour: 5, sort: 5, dial: 5, 'sort:crates': 5, 'sort:door': 5, 'pour:scale': 5, 'pour:rpm': 5 }) && s;
/** Roxie has given her word: the Nightlife racket (and its door) is open. */
const ROXIE = { storyFlags: ['vice_open'] };

const start = (s, now, ref = 'r50', rng = seededRandom(9)) => {
  const out = E.startPlay(s, now, rng, { kind: 'work', ref });
  return { state: out.state, play: out.result.play, result: out.result };
};

/** Inputs for a grade on the play's engine: PERFECT (the ideal), GOOD (a little off it) or MISS (nothing). */
const inputsFor = (play, grade) => gradeInputs(play.engine, play.params, grade);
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

  test('a round needs time for its cut to land; a finished job and County refuse it, laying low does not', () => {
    // The round's own time on its engine, the clamp's last second, and 4 s for the cut itself.
    const engines = ['needle', 'pour', 'sort', 'dial', 'count', 'lift', 'scan'];
    assert.deepEqual(engines.map((e) => minLeftMs(e)), [10_000, 11_000, 13_000, 14_000, 13_000, 12_000, 11_000]);
    assert.equal(minLeftMs('pour', 'rpm'), 9000, 'the running engine is one key: it plays shorter than two bags');
    assert.equal(minLeftMs('pour', 'scale'), 11_000, 'a look with no figure of its own gets its engine\'s');
    assert.equal(minLeftMs('nope'), 14_000, 'an engine with no figure gets the longest');
    // Dime Bags counts his money on the COUNT: 13 s.
    const s = seasoned(withRun(20_000));
    throwsGame(() => start(s, T0 + 7001), /Too late to work this one/, 'no_round');
    throwsGame(() => start(s, T0 + 20_000), /That job is done\. Collect it\./);
    assert.ok(start(s, T0 + 7000).play, 'exactly 13 s left on a COUNT job is enough');
    for (const [opId, engine, art] of [['package', 'pour'], ['boost_car', 'pour', 'rpm'], ['liquor_store', 'count'], ['protection', 'count'], ['fence_pistols', 'sort'], ['jewelry', 'dial']]) {
      const planned = OPS_BY_ID[opId].time * 1000;
      const late = seasoned(withRun(planned, { opId, startedAt: T0 - planned + minLeftMs(engine, art) - 1 }));
      throwsGame(() => start(late, T0), /Too late to work this one/, 'no_round');
      assert.ok(start(seasoned(withRun(planned, { opId, startedAt: T0 - planned + minLeftMs(engine, art) })), T0).play, opId);
      // The engine's (or the look's) first round is its practice round: the demo and the softer pace, and a second of
      // cut is enough for it to open (WORK.practiceMs, WORK.practiceCutMs).
      const at = minLeftMs(engine, art, true);
      assert.equal(roundMsOf(engine, art, true), roundMsOf(engine, art) + (WORK.practiceMs[`${engine}:${art}`] ?? WORK.practiceMs[engine]), opId);
      assert.equal(at, roundMsOf(engine, art, true) + WORK.floorMs + WORK.practiceCutMs, opId);
      throwsGame(() => start(withRun(planned, { opId, startedAt: T0 - planned + at - 1 }), T0), /Too late to work this one/, 'no_round');
      const first = start(withRun(planned, { opId, startedAt: T0 - planned + at }), T0).play;
      assert.equal(first.params.practice, true, opId);
    }
    // A new boss's first Dime Bags: a practice COUNT, open for the job's first 6 s.
    assert.equal(minLeftMs('count', 'roll', true), 14_000);
    throwsGame(() => start(withRun(20_000), T0 + 6001), /Too late to work this one/, 'no_round');
    assert.equal(start(withRun(20_000), T0 + 6000).play.params.practice, true);
    const jailed = withRun(20_000, { extra: { jail: { since: T0, until: T0 + 600_000, bail: 500, reason: 'x' } } });
    throwsGame(() => start(jailed, T0 + 1000), /^You can't work a job from County\.$/, 'jailed');
    const low = withRun(20_000, { extra: { layLowUntil: T0 + 600_000, layLowLockedUntil: T0 + 300_000 } });
    assert.ok(start(low, T0 + 1000).play, 'the job is already out: laying low is fine');
  });

  test('Arms deals the crates and Heists the dial; the Nightlife door waits for Roxie\'s word', () => {
    const crates = start(withRun(90_000, { opId: 'fence_pistols' }), T0 + 1000).play;
    assert.equal(crates.engine, 'sort');
    assert.equal(crates.params.deck, 'crates');
    assert.deepEqual([crates.skin.title, crates.skin.art, crates.skin.icon, crates.skin.kicker], ['Check the Crates', 'crates', 'wooden-crate', 'Arms']);
    const dial = start(withRun(180_000, { opId: 'jewelry' }), T0 + 1000).play;
    assert.equal(dial.engine, 'dial');
    assert.deepEqual([dial.skin.title, dial.skin.art, dial.skin.icon, dial.skin.kicker], ['Crack the Dial', 'dial', 'combination-lock', 'Heists']);
    assert.deepEqual(dial.meta, { round: 1, of: 3 });
    // A Nightlife job on the books without Roxie's word (an old save) runs itself, as it always did.
    assert.equal(workSkin(OPS_BY_ID.avenue, newState()).on, false);
    throwsGame(() => start(withRun(75_000, { opId: 'avenue' }), T0 + 1000), /^Not open yet\.$/, 'not_open');
    const door = start(withRun(75_000, { opId: 'avenue', extra: ROXIE }), T0 + 1000).play;
    assert.equal(door.engine, 'sort');
    assert.equal(door.params.deck, 'door', 'the door deck, not the crates');
    assert.deepEqual([door.skin.title, door.skin.art, door.skin.icon, door.skin.kicker], ['Work the Door', 'door', 'door-watcher', 'Nightlife']);
    // The view says the same thing to the browser (flags.viceOpen, never the story flags).
    const v = buildView(withRun(75_000, { opId: 'avenue', extra: ROXIE }), T0);
    assert.equal(workSkin(OPS_BY_ID.avenue, v.state).on, true);
    assert.equal(workSkin(OPS_BY_ID.avenue, buildView(newState(), T0).state).on, false);
  });

  test('SORT and DIAL rounds grade and cut like the others: PERFECT, GOOD and MISS', () => {
    for (const [opId, extra] of [['fence_pistols', {}], ['avenue', ROXIE], ['jewelry', {}]]) {
      const planned = OPS_BY_ID[opId].time * 1000;
      const n = workRounds(planned);
      for (const grade of ['PERFECT', 'GOOD', 'MISS']) {
        const r = round(seasoned(withRun(planned, { opId, extra })), T0 + 1000, grade);
        const cut = Math.round(planned * roundShare(n, grade));
        assert.equal(runOf(r.state).endsAt, T0 + planned - cut, `${opId} ${grade}`);
        assert.equal(r.report.stamp, cut ? `${grade} −${spanClock(cut, { down: true })}` : grade, `${opId} ${grade}`);
      }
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
    // A 50 s job worked 13 s before its end (the last moment a COUNT round opens): PERFECT would end it at 40 s, which
    // is already past by the finish.
    const s = seasoned(withRun(50_000));
    const st = start(s, T0 + 37_000);
    const now = honestAt(st.play, inputsFor(st.play, 'PERFECT'));
    assert.ok(now + 1000 < T0 + 50_000 && now + 1000 > T0 + 40_000, 'the clamp is what holds it');
    const fin = finish(st.state, st.play, 'PERFECT', now);
    assert.equal(runOf(fin.state).endsAt, now + 1000);
    assert.deepEqual(fin.report.effects, [{ k: 'time', v: now + 1000 - (T0 + 50_000) }]);
  });

  test('a MISS costs no heat: walking away and closing the tab cost nothing either, so neither does an honest MISS', () => {
    const s = seasoned(withRun(300_000, { opId: 'cook_batch', extra: { heat: 10 } }));
    const a = round(s, T0, 'MISS');
    assert.equal(a.state.heat, heatAt(s, honestAt(a.play, undefined)));
    assert.deepEqual(a.report.effects, []);
    assert.equal(runOf(a.state).mods.heat, 0);
    assert.equal(runOf(a.state).endsAt, T0 + 300_000);
  });

  test('a GOOD on a 20 s job stamps the cut rounded down to the second, never more than was taken off', () => {
    const r = round(withRun(20_000), T0 + 1000, 'GOOD');
    assert.deepEqual(r.report.effects, [{ k: 'time', v: -2400 }]);
    assert.equal(r.report.stamp, 'GOOD −0:02');
    assert.equal(spanClock(2400, { down: true }), '0:02');
    assert.equal(spanClock(2600, { down: true }), '0:02');
    assert.equal(spanClock(2400), '0:03', 'a wait still rounds up');
    // Break a Deadbeat's Legs (75 s, 2 rounds): a PERFECT takes 7.5 s off and says 7, not 8.
    const k = round(withRun(75_000, { opId: 'kneecap' }), T0 + 1000, 'PERFECT');
    assert.deepEqual(k.report.effects.filter((e) => e.k === 'time'), [{ k: 'time', v: -7500 }]);
    assert.equal(k.report.stamp, 'PERFECT −0:07');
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
    // A crew already at 100 gains nothing: no chip, and the job keeps its three loyalty points.
    const maxed = round(withRun(20_000, { crew: [member('muscle', { loyalty: 100 })] }), T0 + 1000, 'PERFECT');
    assert.deepEqual(maxed.report.effects, [{ k: 'time', v: -4000 }]);
    assert.equal(runOf(maxed.state).mods.loyalty, 0);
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
    const s = seasoned(withRun(20_000));
    const a = start(s, T0 + 7000);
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
    assert.equal(a.play.engine, 'count');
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

  test('a practice round lifted to GOOD says WARM-UP on its stamp; one earned says GOOD', () => {
    // nothing right on a practice round: the foundation's floor makes it a GOOD (and its cut), the stamp says WARM-UP
    let s = withRun(100_000);
    const a = start(s, T0 + 1000);
    assert.equal(a.play.params.practice, true);
    const warm = finish(a.state, a.play, 'MISS');
    assert.equal(warm.report.grade, 'GOOD', 'practice never grades below GOOD');
    assert.match(warm.report.stamp, /^WARM-UP −\d:\d\d$/);
    assert.ok(warm.report.effects.some((e) => e.k === 'time' && e.v < 0), 'the GOOD cut still lands');
    // an earned GOOD on a practice round is a GOOD
    s = withRun(100_000);
    const b = start(s, T0 + 1000);
    const good = finish(b.state, b.play, 'GOOD');
    assert.equal(good.report.grade, 'GOOD');
    assert.match(good.report.stamp, /^GOOD −\d:\d\d$/);
    // past practice, a MISS is a MISS
    s = seasoned(withRun(100_000));
    const c = start(s, T0 + 1000);
    assert.equal(finish(c.state, c.play, 'MISS').report.stamp, 'MISS');
  });

  test('the running engine\'s one key: an earned GOOD on its practice round says GOOD, an empty one WARM-UP', () => {
    // One bag grades on half the two bags' bands (pour.js bandsFor): the stamp reads the same bands.
    const a = start(withRun(45_000, { opId: 'boost_car' }), T0 + 1000);
    assert.deepEqual([a.play.engine, a.play.params.art, a.play.params.bags.length, a.play.params.practice], ['pour', 'rpm', 1, true]);
    const good = finish(a.state, a.play, 'GOOD');
    assert.equal(good.report.grade, 'GOOD');
    assert.match(good.report.stamp, /^GOOD −\d:\d\d$/);
    const b = start(withRun(45_000, { opId: 'boost_car' }), T0 + 1000);
    const warm = finish(b.state, b.play, 'MISS');
    assert.equal(warm.report.grade, 'GOOD', 'practice never grades below GOOD');
    assert.match(warm.report.stamp, /^WARM-UP −\d:\d\d$/);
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
    const ops = OPS.filter((o) => o.time >= 20 && workSkin(o, newState(ROXIE)).on);
    assert.equal(ops.length, OPS.filter((o) => o.time >= 20).length, 'every racket\'s jobs of 20 s or more have rounds');
    for (const op of ops) {
      const planned = op.time * 1000;
      let s = seasoned(withRun(planned, { opId: op.id, extra: ROXIE }));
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

describe('Work It: every round can cut, Next job ›, County and the switch', () => {
  test('a round is only dealt while a PERFECT at a normal pace still takes at least 4 s off', () => {
    for (const op of OPS.filter((o) => o.time >= 20)) {
      const planned = op.time * 1000;
      const s = withRun(planned, { opId: op.id, extra: ROXIE });
      const { engine, art } = workSkin(op, s);
      assert.equal(engine, runEngine(runOf(s)), op.id);
      // The last moment round 1 opens, then a typical round on its engine (in its look): the cut still lands, whole or
      // at least 4 s.
      const at = T0 + planned - minLeftMs(engine, art);
      assert.equal(workRound(runOf(s), at).state, 'ready', op.id);
      assert.equal(workRound(runOf(s), at + 1).state, 'lapsed', op.id);
      const cut = perfectCut(runOf(s), at);
      assert.ok(cut >= WORK.minCutMs, `${op.id}: ${cut}`);
      assert.equal(cut, Math.min(Math.round(planned * roundShare(runOf(s).work.n, 'PERFECT')), minLeftMs(engine, art) - roundMsOf(engine, art) - WORK.floorMs));
    }
  });

  test('the late round from the review: no longer dealt, and Next job › goes where the cut lands', () => {
    // C just started, A (Dime Bags) has 9 s left, B (Carry a Package) 38 s.
    const s = seasoned(withRun(20_000, { runId: 'rC', startedAt: T0 - 1000 }));
    withRun(20_000, { runId: 'rA', startedAt: T0 - 11_000, state: s });
    withRun(40_000, { opId: 'package', runId: 'rB', startedAt: T0 - 2000, state: s });
    throwsGame(() => start(s, T0, 'rA'), /Too late to work this one/, 'no_round');
    const c = round(s, T0, 'PERFECT', 'rC');
    // B opens 4 s after C's round started (the gap between any two rounds): the button burns down until then.
    assert.deepEqual(c.report.next, { runId: 'rB', at: T0 + WORK.gapAnyMs });
    const b = start(c.state, T0 + WORK.gapAnyMs, 'rB');
    const fin = finish(b.state, b.play, 'PERFECT');
    assert.deepEqual(fin.report.effects, [{ k: 'time', v: -8000 }], 'its whole share');
    assert.equal(fin.report.stamp, 'PERFECT −0:08');
  });

  test('Next job ›: the job about to lapse first when the other can wait, the bigger cut when only one can be had', () => {
    // A: a Dime Bags round (COUNT) that closes in 1 s (4 s to cut). B: a long job with a 20 s cut and a wide window.
    const s = seasoned(withRun(20_000, { runId: 'rA', startedAt: T0 - 6000 }));
    withRun(300_000, { opId: 'cook_batch', runId: 'rB', startedAt: T0 - 1000, state: s });
    assert.equal(nextRound(s.active, T0).run.runId, 'rA', 'A first: B still has its whole cut after it');
    // Now B's window closes in 1 s too: only one of them can be had, and B takes more off.
    runOf(s, 'rB').endsAt = T0 + minLeftMs('pour') + 1000;
    assert.equal(nextRound(s.active, T0).run.runId, 'rB');
    // Equal stakes: not the job just worked, then the soonest to open.
    const t = seasoned(withRun(100_000, { opId: 'club_pills', runId: 'r1' }));
    withRun(100_000, { opId: 'club_pills', runId: 'r2', state: t });
    assert.equal(nextRound(t.active, T0, 0, { selfId: 'r1' }).run.runId, 'r2');
    assert.equal(nextRound(t.active, T0, 0, { selfId: 'r2' }).run.runId, 'r1');
    assert.equal(nextRound([], T0), null);
  });

  test('every Next job › the server offers opens in time to take at least 4 s off', () => {
    const rng = seededRandom(77);
    const pool = OPS.filter((o) => o.time >= 20 && o.time <= 600);
    for (let k = 0; k < 120; k++) {
      let s = seasoned(newState({ stash: 10_000, ...ROXIE }));
      const jobs = 2 + Math.floor(rng() * 3);
      for (let j = 0; j < jobs; j++) {
        const op = pool[Math.floor(rng() * pool.length)];
        withRun(op.time * 1000, { opId: op.id, runId: `r${j}`, startedAt: T0 - Math.floor(rng() * op.time * 1000), state: s });
      }
      const first = nextRound(s.active, T0, 0);
      if (!first) continue;
      const a = start(s, first.at, first.run.runId);
      const fin = finish(a.state, a.play, 'PERFECT');
      s = fin.state;
      const at = honestAt(a.play, inputsFor(a.play, 'PERFECT'));
      const next = fin.report.next;
      if (!next) continue;
      const run = runOf(s, next.runId);
      const t = next.at ?? at;
      assert.ok(perfectCut(run, t, lastWorkAt(s.active)) >= WORK.minCutMs, `case ${k}`);
      assert.ok(start(s, t, next.runId).play, `case ${k}: the round it points at is dealt`);
    }
  });

  test('a round finished from County does not count; an expiry there offers no next job', () => {
    const s = seasoned(withRun(60_000, { runId: 'rA' }));
    withRun(60_000, { runId: 'rB', state: s });
    const a = start(s, T0 + 1000, 'rA');
    // Busted on another job meanwhile (another tab): the boss is in County when the round comes back.
    const jailed = structuredClone(a.state);
    jailed.jail = { since: T0 + 2000, until: T0 + 600_000, bail: 500, reason: 'x' };
    const out = E.finishPlay(jailed, honestAt(a.play, inputsFor(a.play, 'PERFECT')), seededRandom(1), { id: a.play.id, inputs: inputsFor(a.play, 'PERFECT') });
    assert.equal(out.result.report.grade, null);
    assert.equal(out.result.report.refused, 'You are in County now. The round did not count.');
    assert.equal(runOf(out.state, 'rA').endsAt, T0 + 60_000, 'no time off');
    assert.deepEqual(runOf(out.state, 'rA').work.done, ['F']);
    assert.equal(out.state.stats.rounds, 0);
    const expired = E.tick(jailed, a.play.deadline + PLAY.expireAfterMs + 1, seededRandom(1));
    assert.equal(expired.state.plays.open, null);
    const late = E.finishPlay(structuredClone(a.state), a.play.deadline + PLAY.finishGraceMs + 1, seededRandom(1), { id: a.play.id });
    assert.deepEqual(late.result.report.next, { runId: 'rB' }, 'out of County, a lapse still points on');
  });

  test('walking away after GO breaks the PERFECT streak; before GO it does not', () => {
    let s = seasoned(withRun(300_000, { opId: 'cook_batch' }));
    withRun(300_000, { opId: 'cook_batch', runId: 'r51', state: s });
    s = round(s, T0, 'PERFECT').state;
    assert.equal(s.stats.perfectStreak, 1);
    const a = start(s, T0 + 10_000, 'r51');
    const early = E.forfeitPlay(a.state, a.play.goAt - 1, seededRandom(1), { id: a.play.id }).state;
    assert.equal(early.stats.perfectStreak, 1, 'backing out in the countdown is neutral');
    const b = start(s, T0 + 10_000, 'r51');
    const bail = E.forfeitPlay(b.state, b.play.goAt + 500, seededRandom(1), { id: b.play.id });
    assert.equal(bail.state.stats.perfectStreak, 0);
    assert.equal(bail.state.stats.bestPerfectStreak, 1);
    assert.equal(bail.state.stats.rounds, 1, 'not a round played');
    assert.deepEqual(bail.result.report.effects, []);
  });

  test('each SORT deck has its own practice round', () => {
    let s = withRun(90_000, { opId: 'fence_pistols', extra: ROXIE });
    withRun(75_000, { opId: 'avenue', runId: 'r51', state: s });
    Object.assign(s.plays.seen, { needle: 5, pour: 5, dial: 5 });
    const crates = start(s, T0 + 1000);
    assert.equal(crates.play.params.practice, true);
    s = finish(crates.state, crates.play, 'PERFECT').state;
    assert.deepEqual([s.plays.seen.sort, s.plays.seen['sort:crates']], [1, 1]);
    const door = start(s, T0 + 20_000, 'r51');
    assert.equal(door.play.params.deck, 'door');
    assert.equal(door.play.params.practice, true, 'the door\'s tells are new: a practice round with the demo');
    assert.equal(door.play.goAt, T0 + 20_000 + PLAY.countdownMs + PLAY.demoMs);
    s = finish(door.state, door.play, 'PERFECT').state;
    assert.equal(s.plays.seen['sort:door'], 1);
    const view = buildView(s, T0 + 30_000);
    assert.equal(view.state.plays.seen['sort:door'], 1, 'a counter like any other');
  });

  test('the switch: with LIVE.work off no round is dealt and no report offers a next job', () => {
    registerKind(makeWorkKind({ live: () => false }));
    try {
      throwsGame(() => start(withRun(20_000), T0 + 1000), /^Not open yet\.$/, 'not_open');
      throwsGame(() => start(newState(), T0, 'r404'), /^Not open yet\.$/, 'not_open');
    } finally {
      unregisterKind('work');
    }
    // A round dealt while it was on still finishes, with no next job once it is off.
    const s = withRun(60_000, { runId: 'rA' });
    withRun(60_000, { runId: 'rB', state: s });
    const a = start(s, T0 + 1000, 'rA');
    registerKind(makeWorkKind({ live: () => false }));
    try {
      const fin = finish(a.state, a.play, 'PERFECT');
      assert.equal(fin.report.grade, 'PERFECT');
      assert.equal(fin.report.next, null);
    } finally {
      unregisterKind('work');
    }
  });

  test('a saved run whose planned time its clock cannot account for is cut back to it', () => {
    const r = normalizeRun({ runId: 'r1', opId: 'dime_bags', startedAt: T0, endsAt: T0 + 20_000, planned: 60_000, work: { n: 1, done: [] } });
    assert.equal(r.planned, 20_000);
    const shaved = normalizeRun({ runId: 'r2', startedAt: T0, endsAt: T0 + 16_000, planned: 20_000, mods: { shave: 0.2 } });
    assert.equal(shaved.planned, 20_000, 'a shaved run keeps its planned time');
    const held = normalizeRun({ runId: 'r3', startedAt: T0, endsAt: T0 + 18_000, planned: 20_000, mods: { shave: 0.2 } });
    assert.equal(held.planned, 20_000, 'a shave the clamp held back keeps it too');
    assert.deepEqual(normalizeRun(structuredClone(r)), r, 'idempotent');
  });
});

describe('Work It: the shared table and the copy', () => {
  test('every racket has a round, each on a built engine; the door behind Roxie\'s word', () => {
    const cats = new Set(OPS.map((o) => o.cat));
    for (const cat of cats) assert.ok(WORK_SKINS[cat], cat);
    assert.deepEqual(Object.fromEntries(Object.entries(WORK_SKINS).map(([c, k]) => [c, [k.engine, k.art]])), {
      street: ['count', 'roll'], rackets: ['count', 'envelope'], drugs: ['pour', 'scale'],
      arms: ['sort', 'crates'], vice: ['sort', 'door'], heists: ['dial', 'dial']
    });
    for (const cat of ['street', 'rackets', 'drugs', 'arms', 'heists']) assert.equal(workSkin({ cat }).on, true, cat);
    assert.equal(workSkin({ cat: 'vice' }).on, false, 'no boss, no word from Roxie');
    assert.equal(workSkin({ cat: 'vice' }, newState(ROXIE)).on, true);
    for (const k of Object.values(WORK_SKINS)) {
      assert.equal(engineBuilt(k.engine), true, k.engine);
      for (const j of Object.values(k.jobs)) if (j.engine) assert.equal(engineBuilt(j.engine), true, j.engine);
    }
    assert.deepEqual([workSkin({ cat: 'arms' }).deck, workSkin({ cat: 'vice' }).deck, workSkin({ cat: 'heists' }).deck], ['crates', 'door', undefined]);
    // The per-job titles name real jobs of their racket.
    for (const [cat, k] of Object.entries(WORK_SKINS)) {
      for (const id of Object.keys(k.jobs)) assert.equal(OPS_BY_ID[id]?.cat, cat, id);
    }
    assert.equal(workSkin(OPS_BY_ID.dime_bags).title, 'Count His Money');
    assert.equal(workSkin(OPS_BY_ID.boost_car).title, 'Spark the Wires');
    assert.equal(workSkin(OPS_BY_ID.liquor_store).title, 'Empty the Drawer');
    assert.equal(workSkin(OPS_BY_ID.kneecap).title, 'Count What He Owes');
    assert.equal(workSkin(OPS_BY_ID.package).title, 'Weigh the Package');
    assert.equal(workSkin(OPS_BY_ID.cook_batch).title, 'Cut the Batch');
    assert.equal(workSkin(OPS_BY_ID.corner).title, 'Bag It');
    assert.equal(workSkin(OPS_BY_ID.protection).title, 'Count the Envelope');
    assert.equal(workSkin(OPS_BY_ID.card_game).title, 'Count the Pot');
    assert.equal(workSkin(OPS_BY_ID.loan_shark).title, 'Count the Vig');
    assert.equal(workSkin(OPS_BY_ID.burlesque_door).racket, 'Nightlife');
    assert.equal(workSkin({ id: 'gone', cat: 'nope' }).cat, 'street', 'an unknown racket counts as Street');
  });

  test('workRound reads a run the way the server deals it', () => {
    const run = planRun({ opId: 'club_pills', startedAt: T0, endsAt: T0 + 100_000 }, 100_000);
    assert.equal(runEngine(run), 'pour');
    assert.equal(runEngine({ opId: 'gone' }), 'count', 'an unknown job counts as Street');
    assert.deepEqual(workRound(run, T0), { n: 2, done: 0, round: 1, state: 'ready', at: T0, until: T0 + 89_000 });
    run.work.done.push('P');
    run.work.lastAt = T0;
    assert.deepEqual(workRound(run, T0 + 1000), { n: 2, done: 1, round: 2, state: 'wait', at: T0 + 40_000, until: T0 + 89_000 });
    assert.equal(workRound(run, T0 + 40_000, T0 + 38_000).at, T0 + 42_000, 'the 4 s gap after any round');
    assert.equal(workRound(run, T0 + 89_000).state, 'ready');
    assert.equal(workRound(run, T0 + 89_001).state, 'lapsed');
    run.work.done.push('G');
    assert.equal(workRound(run, T0 + 50_000).state, 'done');
    assert.deepEqual(workRound({ work: { n: 0, done: [] } }, T0), { n: 0, done: 0, round: null, state: 'none', at: 0, until: 0 });
    assert.equal(lastWorkAt([{ work: { lastAt: 5 } }, { work: { lastAt: 9 } }, {}]), 9);
    assert.equal(spanClock(-4000), '0:04');
    assert.equal(spanClock(65_001), '1:06');
    assert.equal(spanClock(3_723_000), '1:02:03');
  });

  test('every string Work It shows passes the copy check, the Door under the Nightlife rules', () => {
    const { vice, ...rest } = WORK_SKINS;
    // A job's own round is a title, or a look of its own with a title and a hint.
    const titles = Object.values(rest).flatMap((k) => [k.title, ...Object.values(k.jobs).map((j) => (typeof j === 'string' ? j : j.title))]);
    const hints = Object.values(rest).flatMap((k) => [k.hint, ...Object.values(k.jobs).map((j) => j.hint).filter(Boolean)]);
    // The COUNT's, the LIFT's and the running engine's hints are their engines' own, held to the length those allow.
    const theirs = new Set([...Object.keys(COUNT_LABELS).map(countHint), LIFT_LOOKS.coat.hint, POUR_LOOKS.rpm.hint]);
    copyCheck('work skins', [titles, hints.filter((h) => !theirs.has(h))], { max: 60 });
    copyCheck('work engine hints', hints.filter((h) => theirs.has(h)), { max: 80 });
    copyCheck('work door', [vice.title, vice.hint, Object.values(vice.jobs)], { max: 60, nightlife: true });
    const server = src('server/game/kinds/work.js');
    const messages = [...server.matchAll(/'([A-Z](?:[^'\\]|\\.)* (?:[^'\\]|\\.)*\.)'/g), ...server.matchAll(/`((?:Round|Catch)[^`]+)`/g)].map((m) => m[1].replace(/\\'/g, '\''));
    assert.ok(messages.length >= 8, `${messages.length} refusals`);
    copyCheck('work refusals', messages, { max: 80 });
    const client = src('public/js/play/kinds/work.js');
    // Every line the client puts in front of the player, each checked to be really there.
    const lines = ['Work it', 'Work it:', 'do the job yourself and it finishes sooner.', 'Worked', 'Work the board', ' ready', ' first', 'Got it', 'Perfect', 'Round ', ' of ', 'Old business', 'Round given up. The job runs on.'];
    for (const line of lines) assert.ok(client.includes(line), line);
    copyCheck('work client', lines, { max: 80 });
  });
});

describe('Work It: the client\'s hooks', () => {
  /** A view with these jobs on the clock (each 100 s long, started 1 s ago, two rounds, none spent). */
  function viewOf(opIds, { viceOpen = false, rounds = 1, jail = null } = {}) {
    const active = opIds.map((opId, i) => planRun({ runId: `r${i + 1}`, opId, startedAt: T0 - 1000, endsAt: T0 + 99_000, crew: [] }, 100_000));
    return { state: { active, stats: { rounds }, flags: { viceOpen }, jail, plays: { open: null, seen: {} } } };
  }

  test('every racket\'s row gets its Work it button and racket medal; the door only after Roxie\'s word', async () => {
    const { default: K, roundReady } = await load('public/js/play/kinds/work.js');
    const v = viewOf(['dime_bags', 'protection', 'corner', 'fence_pistols', 'avenue', 'jewelry', 'boost_car', 'liquor_store']);
    const want = {
      dime_bags: ['count', 'money-stack'], protection: ['count', 'envelope'], corner: ['pour', 'powder-bag'], fence_pistols: ['sort', 'wooden-crate'],
      jewelry: ['dial', 'combination-lock'], boost_car: ['pour', 'car-key', 'rpm'], liquor_store: ['count', 'banknote']
    };
    for (const run of v.state.active) {
      const html = K.runExtras(run, v, T0);
      if (run.opId === 'avenue') {
        assert.equal(html, '', 'no word from Roxie: the door job runs itself');
        assert.equal(roundReady(run, v, T0), false);
        continue;
      }
      const [engine, medalIcon, art] = want[run.opId];
      assert.match(html, new RegExp(`data-act="work-it" data-run="${run.runId}" data-engine="${engine}"`), run.opId);
      // a hidden countdown redraws the row the moment the round's window closes, so the button never outlives it; a
      // boss who has never played the engine (or the look) gets its practice round, and the practice round's window
      assert.ok(html.includes(`<i class="wbtn__cd" data-cd="${run.endsAt - minLeftMs(engine, art, true) + 1}" data-cd-on="run" hidden></i>`), `${run.opId} practice window`);
      const vet = { state: { ...v.state, plays: { open: null, seen: { [engine]: 3, [`${engine}:${art ?? (engine === 'pour' ? 'scale' : 'crates')}`]: 3 } } } };
      assert.ok(K.runExtras(run, vet, T0).includes(`<i class="wbtn__cd" data-cd="${run.endsAt - minLeftMs(engine, art) + 1}" data-cd-on="run" hidden></i>`), `${run.opId} window`);
      assert.ok(html.includes(`#gi-${medalIcon}`), `${run.opId} medal`);
      assert.equal((html.match(/class="wpip[ "]/g) || []).length, 2, `${run.opId}: a pip a round`);
      assert.equal(roundReady(run, v, T0), true, run.opId);
    }
    v.state.flags.viceOpen = true;
    const door = K.runExtras(v.state.active[4], v, T0);
    assert.match(door, /data-engine="sort"/);
    assert.ok(door.includes('#gi-door-watcher') && door.includes('Work the Door'));
  });

  test('the wait chip, the Worked chip, County, and the coach mark', async () => {
    const { default: K, roundReady } = await load('public/js/play/kinds/work.js');
    const v = viewOf(['fence_pistols', 'jewelry'], { rounds: 0 });
    const [a, b] = v.state.active;
    const first = K.runExtras(a, v, T0) + K.runExtras(b, v, T0);
    assert.equal((first.match(/data-act="work-coach"/g) || []).length, 1, 'one coach mark, on the first ready row');
    // On the first ready row in the pages' order (soonest done first), whatever Next job › would open first.
    const three = viewOf(['dime_bags', 'liquor_store', 'jewelry'], { rounds: 0 });
    const onPage = three.state.active.slice().sort((x, y) => x.endsAt - y.endsAt);
    const coached = onPage.map((r) => /data-act="work-coach"/.test(K.runExtras(r, three, T0)));
    assert.deepEqual(coached, [true, false, false], onPage.map((r) => r.opId).join(','));
    const late = viewOf(['dime_bags', 'liquor_store', 'jewelry'], { rounds: 0 });
    late.state.active.slice().sort((x, y) => x.endsAt - y.endsAt)[0].work.done.push('F'); // the top row's round is spent
    late.state.active.forEach((r) => { if (r.work.done.length) r.work.lastAt = T0 - 60_000; });
    const lateOnPage = late.state.active.slice().sort((x, y) => x.endsAt - y.endsAt);
    const readyNow = lateOnPage.filter((r) => /data-act="work-it"/.test(K.runExtras(r, late, T0)));
    assert.equal(readyNow.filter((r) => /data-act="work-coach"/.test(K.runExtras(r, late, T0))).map((r) => r.runId).join(), readyNow[0]?.runId,
      'the next ready row down takes it');
    a.work.done.push('P');
    a.work.lastAt = T0;
    a.endsAt -= 10_000;
    const wait = K.runExtras(a, v, T0 + 5000);
    assert.match(wait, /Round 2 · <b data-cd="\d+" data-cd-fmt="clock" data-cd-on="run"/);
    a.work.done.push('G');
    assert.match(K.runExtras(a, v, T0 + 50_000), /wchip--done.*Worked −0:10/s);
    // every round given up (Esc, the X): nothing came off the clock, and the row says nothing
    const given = viewOf(['dime_bags']).state.active[0];
    given.work.done.push('F', 'F');
    given.work.lastAt = T0;
    assert.equal(K.runExtras(given, v, T0 + 50_000), '');
    given.work.done[1] = 'M';
    assert.match(K.runExtras(given, v, T0 + 50_000), /wchip--done.*>Worked</s, 'a round played to its end, even a MISS, says Worked');
    const jailed = { ...v, state: { ...v.state, jail: { since: T0, until: T0 + 60_000 } } };
    assert.equal(K.runExtras(b, jailed, T0 + 5000), '');
    assert.equal(roundReady(b, jailed, T0 + 5000), false);
    assert.deepEqual(K.railCards(jailed, T0 + 5000), []);
  });

  test('beside other cards (160 px) the rail cards keep the words that make them clear: no "3 ROUNDS REA…"', () => {
    const css = src('public/css/play-work.css');
    assert.match(css, /\.nowrail:not\(\.nowrail--one\) \.wcard \{[^}]*grid-template-areas: 'medal title' 'sub sub' 'job job' 'go go';/, 'the count and the job get the card\'s width');
    assert.match(css, /\.nowrail:not\(\.nowrail--one\) \.wcard__text \{ display: contents; \}/);
    assert.match(css, /\.nowrail:not\(\.nowrail--one\) \.wcard__job \{[^}]*white-space: normal;[^}]*-webkit-line-clamp: 2;/, 'a long job name takes two lines');
    const tips = src('public/css/play-tips.css');
    const narrow = tips.match(/@container tipcard \(max-width: 300px\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(narrow, /\.tipcard__title \{ font-size: 13px; \}/, 'the tip\'s name keeps the two lines the card gives it');
    assert.doesNotMatch(narrow, /tipcard__title[^}]*line-clamp: 1/);
  });

  test('the rail card works the board; the stage reads the racket and the round', async () => {
    const { default: K } = await load('public/js/play/kinds/work.js');
    assert.deepEqual(K.railCards(viewOf(['jewelry']), T0), [], 'one job: its own row has the button');
    const v = viewOf(['fence_pistols', 'jewelry']);
    const [card] = K.railCards(v, T0);
    assert.equal(card.key, 'work');
    assert.match(card.html, /Work the board/);
    assert.match(card.html, /2 rounds ready<\/span><span class="wcard__job">(Fence Stolen Pistols|Smash a Jewelry Store) first</);
    assert.match(card.html, /data-act="work-it" data-run="r\d" data-engine="(sort|dial)"/);
    // it opens the round the server would offer as Next job ›, whatever order the jobs are in
    for (const active of [v.state.active, v.state.active.slice().reverse()]) {
      const pick = nextRound(active, T0, lastWorkAt(active)).run.runId;
      const [c] = K.railCards({ ...v, state: { ...v.state, active } }, T0);
      assert.match(c.html, new RegExp(`data-act="work-it" data-run="${pick}"`));
    }
    const play = { id: 'p1', kind: 'work', ref: 'r2', engine: 'dial', skin: { title: 'Crack the Dial', icon: 'combination-lock', art: 'dial', kicker: 'Heists' }, meta: { round: 1, of: 2 } };
    const look = K.stage(play, v, T0);
    assert.equal(look.kicker, 'Heists · Round 1 of 2');
    assert.equal(look.given, 'Round given up. The job runs on.', 'walking away says the round is spent');
    const stageJs = src('public/js/play/stage.js');
    assert.match(stageJs, /if \(!local && hook\.given\) toast\(hook\.given, 'info'/, 'the stage toasts it once the sheet goes');
    // a dead line never says "try again": the round is spent either way
    assert.match(stageJs, /return 'The line went dead\. This round may not have counted\.';/);
    assert.match(look.bar, /data-wbar/);
    assert.match(look.bar, /Perfect<\/b> −0:10/);
    // Where a PERFECT ends the job is timed by the round's own engine and look (Spark the Wires is one key, 4 s), and
    // a practice round by its own longer time (the demo, the softer pace).
    assert.match(src('public/js/play/kinds/work.js'), /const soonest = now \+ roundMsOf\(play\.engine, play\.skin\?\.art \?\? play\.params\?\.art, !!play\.params\?\.practice\) \+ WORK\.floorMs;/);
    // Sell Dime Bags (20 s) 5 s in: a seasoned count can take its whole 4 s off; its practice round, 4 s longer, 2 s.
    const short = { state: { ...v.state, active: [planRun({ runId: 'r1', opId: 'dime_bags', startedAt: T0 - 5000, endsAt: T0 + 15_000, crew: [] }, 20_000)] } };
    const dime = { id: 'p2', kind: 'work', ref: 'r1', engine: 'count', skin: { art: 'roll', kicker: 'Street' }, params: { art: 'roll' }, meta: { round: 1, of: 1 } };
    assert.match(K.stage(dime, short, T0).bar, /Perfect<\/b> −0:04/);
    assert.match(K.stage({ ...dime, id: 'p3', params: { art: 'roll', practice: true } }, short, T0).bar, /Perfect<\/b> −0:02/);
  });
});

describe('Work It: the job\'s clock in the result\'s console', () => {
  /** A job 100 s long, started 10 s ago, with two rounds; `done` its rounds' letters, `cut` the time worked off. */
  function jobOf({ done = [], cut = 0, opId = 'protection' } = {}) {
    const run = planRun({ runId: 'r1', opId, startedAt: T0 - 10_000, endsAt: T0 + 90_000, crew: [] }, 100_000);
    run.work.done.push(...done);
    run.endsAt -= cut;
    return run;
  }

  test('after a PERFECT: the job, the time it had struck through, the time it has, the bar toward the stop, a pip a round', async () => {
    const { resultCardHtml } = await load('public/js/play/kinds/work.js');
    const run = jobOf({ done: ['P'], cut: 10_000 });
    const html = resultCardHtml(run, { from: run.endsAt + 10_000, to: run.endsAt, now: T0 });
    assert.match(html, /class="wclock is-down"/);
    assert.match(html, /<span class="wclock__job">Shake Down a Shop<\/span><span aria-hidden="true">·<\/span><span>Time left<\/span>/);
    // the old end ticks on, struck through; the big figure starts there and rolls down once the stamp has landed
    assert.ok(html.includes(`<s class="wclock__was" data-cd="${run.endsAt + 10_000}" data-cd-fmt="clock" data-cd-done="0:00">1:30</s>`));
    assert.match(html, /<b class="wclock__now" data-wclock-now>1:30<\/b>/);
    assert.match(html, /aria-label="Shake Down a Shop: Time left 1:20"/);
    assert.match(html, /class="wclock__meter" style="--cut:0\.500"/, '10% of the job off: half way to the 20% stop');
    assert.match(html, /<small class="wclock__note">This job is 10% shorter\. It stops at 20%\.<\/small>/);
    assert.equal((html.match(/class="wpip[ "]/g) || []).length, 2, 'a pip a round');
    assert.match(html, /<i class="wpip is-perfect"><\/i><i class="wpip"><\/i>/);
  });

  test('a MISS takes nothing off: no strike, the clock ticks from the start; at the stop it says so; a job gone, no card', async () => {
    const { resultCardHtml } = await load('public/js/play/kinds/work.js');
    const miss = jobOf({ done: ['M'] });
    const html = resultCardHtml(miss, { from: miss.endsAt, to: miss.endsAt, now: T0 });
    assert.doesNotMatch(html, /wclock__was|is-down|wclock__meter/);
    assert.ok(html.includes(`<b class="wclock__now" data-wclock-now data-cd="${miss.endsAt}" data-cd-fmt="clock" data-cd-done="0:00">1:30</b>`));
    assert.match(html, /Nothing came off the clock this round\./);
    assert.match(html, /<i class="wpip is-miss"><\/i>/);
    const capped = jobOf({ done: ['P', 'P'], cut: 20_000 });
    assert.match(resultCardHtml(capped, { from: capped.endsAt + 10_000, to: capped.endsAt, now: T0 }), /This job is 20% shorter\. That is as short as it gets\./);
    assert.equal(resultCardHtml(undefined, { from: T0, to: T0, now: T0 }), '');
  });

  test('the card takes only the room the console has: whole, tight, tighter, or left out', async () => {
    const { fitClock } = await load('public/js/play/kinds/work.js');
    const had = globalThis.getComputedStyle;
    globalThis.getComputedStyle = () => ({ rowGap: '16px', paddingTop: '14px', paddingBottom: '14px' });
    try {
      // the chips (33), the card (133 whole, 99 tight, 44 on one line), the buttons (50)
      const fit = (room) => {
        const classes = new Set();
        let removed = false;
        const card = {
          classList: { add: (c) => classes.add(c) },
          get offsetHeight() { return removed ? 0 : classes.has('is-tighter') ? 44 : classes.has('is-tight') ? 99 : 133; },
          remove() { removed = true; }
        };
        const after = { children: [{ offsetHeight: 33 }, card, { offsetHeight: 50 }] };
        const kept = fitClock(after, card, room);
        return kept ? ([...classes].pop() || 'whole') : 'gone';
      };
      assert.equal(fit(374), 'whole', 'a 390×844 phone');
      assert.equal(fit(291), 'whole', 'a 360×740 phone');
      assert.equal(fit(254), 'is-tight', 'a desk: the console is as tall as its pad');
      assert.equal(fit(207), 'is-tighter', 'a 375×667 phone');
      assert.equal(fit(150), 'gone');
    } finally {
      globalThis.getComputedStyle = had;
    }
    const client = src('public/js/play/kinds/work.js');
    assert.match(client, /if \(was && Number\.isFinite\(to\)\) showClock\(report, was\);/, 'every report of a round puts it up');
    assert.match(client, /const actions = after\?\.querySelector\('\.stage__actions'\);\s+if \(!actions \|\| report\.refused\) return;/,
      'only with a next step: a round with none closes the sheet a moment after the stamp');
    const css = src('public/css/play-work.css');
    assert.match(css, /\.wclock\.is-tight \.wclock__meter, \.wclock\.is-tight \.wclock__note \{ display: none; \}/);
    assert.match(css, /\.wclock\.is-tighter \.wclock__k > span, \.wclock\.is-tighter \.wclock__foot \{ display: none; \}/);
  });

  test('every word of it passes the copy check', async () => {
    const { RESULT_UI } = await load('public/js/play/kinds/work.js');
    copyCheck('work clock', [RESULT_UI.left, RESULT_UI.cut(10), RESULT_UI.capped(20), RESULT_UI.none], { max: 80 });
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
      assert.equal(play.skin.title, 'Count His Money');
      assert.equal(play.engine, 'count');
      assert.deepEqual([play.skin.art, play.params.art, play.params.label, play.params.scale], ['roll', 'roll', 'price', 1], 'a street deal, in street money');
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
      // Everything a COUNT, running engine, SORT or DIAL round needs in the browser is served, and the page links the
      // sheets.
      const html = await (await fetch(ctx.base + '/')).text();
      const sheets = ['play-work', 'play-sort', 'play-dial', 'play-count'];
      for (const sheet of sheets) assert.ok(html.includes(`<link rel="stylesheet" href="/css/${sheet}.css">`), sheet);
      const files = [...sheets.map((n) => [`/css/${n}.css`, /text\/css/]),
        ...['play/engines/sort', 'play/engines/dial', 'play/engines/count', 'play/engines/pour-rpm', 'play/kinds/work'].map((m) => [`/js/${m}.js`, /javascript/]),
        ...['sort', 'dial', 'count', 'pour', 'decks', 'skins'].map((m) => [`/shared/play/${m}.js`, /javascript/])];
      for (const [path, type] of files) {
        const res = await fetch(ctx.base + path);
        assert.equal(res.status, 200, path);
        assert.match(res.headers.get('content-type'), type, path);
        await res.arrayBuffer();
      }
    } finally {
      await ctx.close();
    }
  });
});
