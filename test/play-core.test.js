// The play framework (docs/plays/README.md): the lifecycle of a play (start, finish, forfeit, next, pass,
// expiry), the generic validation of a finish, single use, the hidden-state rule, the kind hooks the engine calls
// (housekeeping, onCollect, take), the state defaults, the 24 h ledger, the run modifiers, street minutes, the phone
// texts behind the feature switch, the copy check and the routes. The lifecycle runs on a throwaway 'drill' kind
// (registerKind covers the real one) over the two built engines, NEEDLE and POUR.
import { test, describe, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { GAME, OPS } from '../shared/data.js';
import { slotRate, streetMinute, typicalSlots, TYPICAL_SLOTS, rankPayoutMult } from '../shared/formulas.js';
import * as SHARED_CONTENT from '../shared/content.js';
import { PHONE_TEXTS, PLAY_TEXTS, phoneTexts } from '../shared/content.js';
import { LIVE, isLive } from '../shared/play/features.js';
import { engineFor, engineBuilt, ENGINE_IDS } from '../shared/play/index.js';
import * as STORY from '../server/game/story.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import * as P from '../server/game/play.js';
import { PLAY, prepare, isPractice } from '../server/game/play.js';
import { KIND_IDS, DEV_KIND_IDS, kindFor, kinds, registerKind, unregisterKind } from '../server/game/kinds/index.js';
import { buildView } from '../server/game/view.js';
import { listContentErrors } from '../server/game/events.js';
import { DAY_BUCKETS, normalizeDay, dayAdd, dayTotal, dayPrune } from '../server/game/day.js';
import { RUN_MOD_CAPS, workRounds, planRun, normalizeRun, addRunMod, applyRunMods, timeFactor } from '../server/game/runmods.js';
import { COPY_RULES, copyErrors, copyCheck } from '../server/game/copycheck.js';
import { seededRandom } from '../server/game/rng.js';
import { scripted, newState, member, T0, MIN, HOUR } from './helpers.js';
import { boot, client } from './http-helpers.js';

const throwsGame = (fn, re, code) => assert.throws(
  fn,
  (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code),
  `expected GameError ${re} ${code || ''}`
);
const SECRET = 987_654_321;

/** When a finish with these inputs is honest: after the engine's floor and after the last input, plus a beat. */
function honestAt(play, inputs) {
  const eng = engineFor(play.engine);
  const times = eng.times(eng.sanitize(inputs));
  return play.goAt + Math.max(eng.floorMs(play.params), times.length ? times[times.length - 1] : 0) + 100;
}
const ideal = (play) => engineFor(play.engine).ideal(play.params);

function begin(state, ref = 'needle', now = T0, rng = seededRandom(9)) {
  const out = E.startPlay(state, now, rng, { kind: 'drill', ref });
  return { state: out.state, play: out.result.play, result: out.result };
}
function finish(state, play, inputs, now = honestAt(play, inputs)) {
  const out = E.finishPlay(state, now, seededRandom(1), { id: play.id, inputs });
  return { state: out.state, report: out.result.report };
}

/** Every key and value under x, with its path. */
function walk(x, visit, path = '$') {
  if (Array.isArray(x)) x.forEach((v, i) => walk(v, visit, `${path}[${i}]`));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      visit(k, v, `${path}.${k}`);
      walk(v, visit, `${path}.${k}`);
    }
  }
}
/** The hidden-state rule (docs/plays/README.md §5): nothing a client receives carries a seed, a secret or the hidden bag. */
function assertNothingHidden(x, numbers) {
  walk(x, (k, v, path) => {
    assert.ok(!['hidden', 'secret', 'seedUsed'].includes(k), `${path} leaks`);
    if (typeof v === 'number') assert.ok(!numbers.includes(v), `${path} carries a hidden number (${v})`);
  });
}
/** …and a play action's result has no key named L, secret or seed (nor hidden, seedUsed) outside the public params. */
function assertCleanResult(x, path = '$') {
  if (Array.isArray(x)) return x.forEach((v, i) => assertCleanResult(v, `${path}[${i}]`));
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    if (k === 'params') continue;
    assert.ok(!['L', 'secret', 'seed', 'seedUsed', 'hidden'].includes(k), `${path}.${k} in a play result`);
    assertCleanResult(v, `${path}.${k}`);
  }
}

/** The throwaway drill: counts the attempt on start (burn on start), keeps a secret, records every call. */
function testDrill(calls) {
  return {
    kind: 'drill',
    start(s, now, rng, ctx, { ref }) {
      const [engine, mode] = String(ref).split(':');
      calls.push(['start', ref]);
      s.stats.rounds += 1;
      return { ...prepare(s, now, rng, engine, { practice: mode === 'practice' }), skin: 'test', meta: { round: s.stats.rounds }, secret: { L: SECRET } };
    },
    finish(s, play, graded, now, ctx) {
      calls.push(['finish', play.id, graded.grade, ctx.hidden]);
      if (graded.grade === 'PERFECT') s.stats.perfects += 1;
      return { stamp: graded.grade, effects: [{ k: 'none' }] };
    },
    forfeit(s, play, now, ctx) {
      calls.push(['forfeit', play.id, ctx.hidden]);
      return { grade: 'FORFEIT' };
    },
    expire(s, play, now, ctx) {
      calls.push(['expire', play.id, ctx.hidden]);
      return { grade: 'MISS', expired: true };
    }
  };
}

describe('the play lifecycle (a throwaway drill on NEEDLE and POUR)', () => {
  let calls;
  beforeEach(() => {
    calls = [];
    registerKind(testDrill(calls));
  });
  afterEach(() => unregisterKind('drill'));

  test('start deals the public play, keeps the seed and the secret hidden, and burns the attempt', () => {
    const s = newState();
    const { state, play, result } = begin(s, 'needle');
    assert.deepEqual(Object.keys(result), ['play']);
    assert.deepEqual(Object.keys(play).sort(), ['deadline', 'engine', 'goAt', 'id', 'issuedAt', 'kind', 'meta', 'now', 'params', 'ref', 'skin'].sort());
    assert.equal(play.kind, 'drill');
    assert.equal(play.ref, 'needle');
    assert.equal(play.engine, 'needle');
    assert.equal(play.skin, 'test');
    assert.deepEqual(play.meta, { round: 1 });
    assert.equal(play.issuedAt, T0);
    assert.equal(play.now, T0);
    assert.equal(play.goAt, T0 + PLAY.countdownMs);
    assert.equal(play.deadline, play.goAt + play.params.limitMs);
    assert.equal(state.plays.open.id, play.id);
    assert.equal(state.stats.rounds, 1, 'the attempt is spent on start');
    assert.equal(state.plays.seen.needle, 1);
    const hidden = state.hidden.plays[play.id];
    assert.equal(hidden.at, T0);
    assert.ok(Number.isInteger(hidden.seed) && hidden.seed >= 0 && hidden.seed < 2 ** 32);
    assert.deepEqual(hidden.secret, { L: SECRET });
    assert.deepEqual(play.params, engineFor('needle').gen(hidden.seed, { practice: false }), 'the params come from the hidden seed');
    const view = buildView(state, T0);
    assert.equal(view.state.hidden, undefined);
    assert.equal(view.state.plays.open.id, play.id);
    assertNothingHidden({ result, view }, [hidden.seed, SECRET]);
    assertCleanResult(result);
    // A fresh seed every time.
    const again = begin(state, 'needle', T0 + 1000, seededRandom(10));
    assert.notEqual(again.state.hidden.plays[again.play.id].seed, hidden.seed);
  });

  test('the countdown: 1,200 ms for an engine\'s first three plays, then 900; a practice round adds the demo', () => {
    let s = newState();
    const leads = [];
    for (let i = 0; i < 5; i++) {
      const out = begin(s, 'needle', T0 + i * MIN, seededRandom(i + 1));
      leads.push(out.play.goAt - (T0 + i * MIN));
      s = out.state;
    }
    assert.deepEqual(leads, [1200, 1200, 1200, 900, 900]);
    assert.equal(s.plays.seen.needle, 5);
    assert.equal(isPractice(s, 'pour'), true);
    const p = begin(s, 'pour:practice');
    assert.equal(p.play.goAt - T0, PLAY.countdownMs + PLAY.demoMs);
    assert.equal(p.play.params.practice, true);
    assert.equal(isPractice(p.state, 'pour'), false);
  });

  test('finish on NEEDLE: perfect, good and miss; the kind sees the hidden record, the client never does', () => {
    const { state, play } = begin(newState(), 'needle');
    const seed = state.hidden.plays[play.id].seed;
    const best = ideal(play);
    const perfect = finish(state, play, best);
    assert.equal(perfect.report.grade, 'PERFECT');
    assert.equal(perfect.report.stamp, 'PERFECT');
    assert.deepEqual(perfect.report.parts, [1, 1, 1]);
    assert.equal(perfect.report.score, 3);
    assert.deepEqual(perfect.report.effects, [{ k: 'none' }]);
    assert.equal(perfect.report.id, play.id);
    assert.equal(perfect.report.kind, 'drill');
    assert.equal(perfect.report.fault, undefined);
    assert.equal(perfect.state.plays.open, null);
    assert.equal(perfect.state.hidden.plays[play.id], undefined, 'the hidden record goes with the play');
    assert.equal(perfect.state.stats.perfects, 1);
    const fin = calls.find((c) => c[0] === 'finish');
    assert.deepEqual(fin[3], { at: T0, seed, secret: { L: SECRET } });
    assertNothingHidden({ report: perfect.report, view: buildView(perfect.state, T0) }, [seed, SECRET]);
    assertCleanResult(perfect.report);

    const good = finish(state, play, { taps: best.taps.slice(0, 2) });
    assert.equal(good.report.grade, 'GOOD');
    assert.deepEqual(good.report.parts, [1, 1, 0]);
    const miss = finish(state, play, { taps: [] });
    assert.equal(miss.report.grade, 'MISS');
    assert.equal(miss.report.score, 0);
    assert.equal(miss.report.fault, undefined, 'no taps is a miss, not a fault');
    const none = finish(state, play, undefined);
    assert.equal(none.report.grade, 'MISS');
  });

  test('finish on POUR: perfect, good and miss', () => {
    const { state, play } = begin(newState(), 'pour');
    const best = ideal(play);
    const perfect = finish(state, play, best);
    assert.equal(perfect.report.grade, 'PERFECT');
    assert.equal(perfect.report.score, 2);
    const good = finish(state, play, { holds: best.holds.slice(0, 1) });
    assert.equal(good.report.grade, 'GOOD');
    const miss = finish(state, play, { holds: [] });
    assert.equal(miss.report.grade, 'MISS');
  });

  test('a practice round never grades below GOOD', () => {
    const { state, play } = begin(newState(), 'needle:practice');
    assert.equal(play.params.practice, true);
    assert.equal(finish(state, play, { taps: [] }).report.grade, 'GOOD');
  });

  test('malformed, early, impossible and future inputs get the worst grade, and use the play up', () => {
    const { state, play } = begin(newState(), 'needle');
    const floor = engineFor('needle').floorMs(play.params);
    const worst = (inputs, now, fault) => {
      const { state: s, report } = finish(state, play, inputs, now);
      assert.equal(report.grade, 'MISS', fault);
      assert.equal(report.fault, fault, JSON.stringify(inputs));
      assert.deepEqual(report.parts, []);
      assert.equal(report.score, 0);
      assert.equal(s.plays.open, null);
      assert.equal(s.hidden.plays[play.id], undefined);
    };
    const late = play.goAt + 5000;
    worst({ taps: 'x' }, late, 'malformed');
    worst({ taps: [1, 'a'] }, late, 'malformed');
    worst(null, late, 'malformed');
    worst([100, 800], late, 'malformed');
    worst(ideal(play), play.goAt + floor - 1, 'early');
    worst(ideal(play), play.goAt - 500, 'early');
    worst({ taps: [100, 800, 1700] }, play.goAt + 1200, 'future');
    worst({ taps: [100, 300, 1000] }, late, 'gap');
    worst({ taps: [100, 100, 1000] }, late, 'gap');
    worst({ taps: [-5, 700, 1400] }, late, 'time');
    worst({ taps: [0, 700, 1400, 2100] }, late, 'count');
    // Pour: a release before its press, and presses closer than the engine's gap.
    const p = begin(newState(), 'pour');
    assert.equal(finish(p.state, p.play, { holds: [[300, 200]] }, p.play.goAt + 5000).report.fault, 'gap');
    assert.equal(finish(p.state, p.play, { holds: [[100, 900], [905, 1500]] }, p.play.goAt + 5000).report.fault, 'gap');
    assert.equal(finish(p.state, p.play, { holds: [[100, 900], [1400, 4000]] }, p.play.goAt + 1500).report.fault, 'future');
  });

  test('single use: a double finish, a replay, a forfeit after the finish and unknown ids are refused', () => {
    const { state, play } = begin(newState(), 'needle');
    const done = finish(state, play, ideal(play));
    throwsGame(() => finish(done.state, play, ideal(play)), /That round is over/, 'play_gone');
    throwsGame(() => E.forfeitPlay(done.state, T0 + 9000, seededRandom(1), { id: play.id }), /That round is over/, 'play_gone');
    for (const id of ['p999', '', undefined, 7, 'x'.repeat(41)]) {
      throwsGame(() => E.finishPlay(state, T0 + 3000, seededRandom(1), { id, inputs: ideal(play) }), /That round is over/, 'play_gone');
    }
    // The next start deals a new id; the old one stays dead.
    const next = begin(done.state, 'needle', T0 + MIN);
    assert.notEqual(next.play.id, play.id);
    throwsGame(() => finish(next.state, play, ideal(play)), /That round is over/, 'play_gone');
  });

  test('a finish later than deadline + 2 s is graded as no input', () => {
    const { state, play } = begin(newState(), 'needle');
    const inTime = finish(state, play, ideal(play), play.deadline + PLAY.finishGraceMs);
    assert.equal(inTime.report.grade, 'PERFECT');
    const late = finish(state, play, ideal(play), play.deadline + PLAY.finishGraceMs + 1);
    assert.equal(late.report.grade, 'MISS');
    assert.equal(late.report.late, true);
    assert.equal(late.report.score, 0);
    assert.equal(late.report.fault, undefined);
  });

  test('forfeit is neutral, goes through the kind, and is single use', () => {
    const { state, play } = begin(newState(), 'pour');
    const seed = state.hidden.plays[play.id].seed;
    const out = E.forfeitPlay(state, T0 + 2000, seededRandom(1), { id: play.id });
    const { report } = out.result;
    assert.deepEqual(report, { grade: 'FORFEIT', stamp: null, parts: [], score: 0, effects: [], id: play.id, kind: 'drill' });
    assert.equal(out.state.plays.open, null);
    assert.equal(out.state.hidden.plays[play.id], undefined);
    assert.equal(out.state.stats.rounds, 1, 'the attempt stays spent');
    assert.deepEqual(calls.at(-1), ['forfeit', play.id, { at: T0, seed, secret: { L: SECRET } }]);
    throwsGame(() => E.forfeitPlay(out.state, T0 + 3000, seededRandom(1), { id: play.id }), /That round is over/, 'play_gone');
    throwsGame(() => finish(out.state, play, ideal(play)), /That round is over/, 'play_gone');
  });

  test('one stage play at a time: a second start forfeits the first', () => {
    const a = begin(newState(), 'needle');
    const b = begin(a.state, 'pour', T0 + 1000, seededRandom(4));
    assert.equal(b.result.forfeited.id, a.play.id);
    assert.equal(b.result.forfeited.grade, 'FORFEIT');
    assert.equal(b.state.plays.open.id, b.play.id);
    assert.deepEqual(Object.keys(b.state.hidden.plays), [b.play.id]);
    assert.deepEqual(calls.map((c) => c[0]), ['start', 'forfeit', 'start']);
    assert.equal(b.state.stats.rounds, 2);
    throwsGame(() => finish(b.state, a.play, ideal(a.play)), /That round is over/, 'play_gone');
    assert.equal(finish(b.state, b.play, ideal(b.play)).report.grade, 'PERFECT');
  });

  test('housekeeping expires an open play 5 s past its deadline, through the kind', () => {
    const { state, play } = begin(newState(), 'needle');
    const kept = E.tick(state, play.deadline + PLAY.expireAfterMs - 1, seededRandom(1)).state;
    assert.equal(kept.plays.open.id, play.id);
    assert.ok(kept.hidden.plays[play.id]);
    const gone = E.tick(state, play.deadline + PLAY.expireAfterMs + 1, seededRandom(1)).state;
    assert.equal(gone.plays.open, null);
    assert.equal(gone.hidden.plays[play.id], undefined);
    assert.equal(calls.at(-1)[0], 'expire');
    throwsGame(() => finish(gone, play, ideal(play), play.deadline + 6000), /That round is over/, 'play_gone');
    // Any action ticks first, so it expires there too.
    const viaAction = E.startPlay(state, play.deadline + 6000, seededRandom(2), { kind: 'drill', ref: 'pour' });
    assert.equal(viaAction.result.forfeited, undefined, 'expired before the start, not forfeited by it');
  });

  test('an open play whose kind is gone is closed at the next tick', () => {
    const { state, play } = begin(newState(), 'needle');
    const orphan = structuredClone(state);
    orphan.plays.open.kind = 'retired';
    const s = E.tick(orphan, T0 + 1000, seededRandom(1)).state;
    assert.equal(s.plays.open, null);
    assert.equal(s.hidden.plays[play.id], undefined);
  });

  test('hidden records nothing points at are dropped after ten minutes', () => {
    const { state } = begin(newState(), 'needle');
    const s = structuredClone(state);
    s.hidden.plays.stray = { at: T0 };
    assert.ok(E.tick(s, T0 + PLAY.hiddenKeepMs - 1000, seededRandom(1)).state.hidden.plays.stray);
    const later = E.tick(s, T0 + PLAY.hiddenKeepMs + 1, seededRandom(1)).state;
    assert.equal(later.hidden.plays.stray, undefined);
  });

  test('the hidden-state rule holds over a seeded session of plays, with perfect and random inputs', () => {
    const rng = seededRandom(4242);
    let s = newState();
    const numbers = [SECRET];
    const results = [];
    const views = [];
    let now = T0;
    const randomInputs = () => {
      const n = Math.floor(rng() * 4);
      return rng() < 0.5
        ? { taps: Array.from({ length: n }, () => Math.floor(rng() * 7000)).sort((a, b) => a - b) }
        : { holds: Array.from({ length: n }, () => [Math.floor(rng() * 3000), Math.floor(rng() * 9000)]) };
    };
    for (let i = 0; i < 60; i++) {
      const ref = ['needle', 'pour', 'needle:practice', 'pour:practice'][Math.floor(rng() * 4)];
      const started = begin(s, ref, now, rng);
      s = started.state;
      numbers.push(s.hidden.plays[started.play.id].seed);
      results.push(started.result);
      views.push(buildView(s, now));
      const way = rng();
      const inputs = way < 0.4 ? ideal(started.play) : randomInputs();
      now = honestAt(started.play, ideal(started.play)) + Math.floor(rng() * 4000);
      if (way < 0.75) {
        const f = E.finishPlay(s, now, rng, { id: started.play.id, inputs });
        s = f.state;
        results.push(f.result);
      } else if (way < 0.9) {
        const f = E.forfeitPlay(s, now, rng, { id: started.play.id });
        s = f.state;
        results.push(f.result);
      } else {
        now = started.play.deadline + PLAY.expireAfterMs + 1;
        s = E.tick(s, now, rng).state;
      }
      views.push(buildView(s, now));
      now += Math.floor(rng() * 20_000);
    }
    assert.equal(results.length > 60, true);
    for (const v of views) assert.equal(v.state.hidden, undefined);
    assertCleanResult(results);
    assertNothingHidden([results, views], numbers);
  });
});

describe('a broken or careless kind never takes a player down', () => {
  /** Runs fn with console.error collected instead of printed. */
  function quietly(fn) {
    const logged = [];
    const keep = console.error;
    console.error = (...a) => logged.push(a.join(' '));
    try {
      fn(logged);
    } finally {
      console.error = keep;
    }
    return logged;
  }
  const deal = (s, now, rng) => prepare(s, now, rng, 'needle', { count: false });

  test('an expire, a forfeit, a choice default or a housekeeping that throws is logged and skipped', () => {
    registerKind({
      kind: 'drill', devOnly: true, start: deal, finish: () => ({ next: { options: ['walk', 'again'] } }),
      // The run the play was for is gone: a TypeError, the way a kind bug would throw it.
      forfeit: (s, play) => ({ left: s.active.find((r) => r.runId === play.ref).endsAt }),
      expire: (s, play) => ({ left: s.active.find((r) => r.runId === play.ref).endsAt }),
      next: (s, c, pick, now, rng) => ({ report: { draw: rng() } }), // the default gets rng null
      housekeeping: (s, now, rng, ctx) => { if (ctx.present) throw new TypeError('housekeeping bug'); }
    });
    try {
      const logged = quietly(() => {
        const { state, result } = E.startPlay(newState(), T0, seededRandom(1), { kind: 'drill', ref: 'r404', dev: true });
        const later = result.play.deadline + PLAY.expireAfterMs + 1;
        // The poll (present), the sweep and an action all go through, and the play is gone for good.
        const polled = E.tick(state, later, seededRandom(1), { present: true }).state;
        assert.equal(polled.plays.open, null);
        assert.equal(polled.hidden.plays[result.play.id], undefined);
        assert.doesNotThrow(() => E.tick(polled, later + 10_000, seededRandom(1), { present: true }));
        const started = E.startOp(polled, later + 20_000, seededRandom(2), { opId: 'pickpocket' });
        assert.equal(started.state.active.length, 1);
        // A second start forfeits the first through the broken forfeit: the new play is dealt anyway.
        const a = E.startPlay(newState(), T0, seededRandom(1), { kind: 'drill', ref: 'r404', dev: true });
        const b = E.startPlay(a.state, T0 + 100, seededRandom(2), { kind: 'drill', ref: 'r404', dev: true });
        assert.equal(b.result.forfeited, undefined);
        assert.notEqual(b.state.plays.open.id, a.result.play.id);
        // An unanswered choice takes its default through a next that draws from the missing rng.
        const done = E.finishPlay(b.state, T0 + 5000, seededRandom(3), { id: b.result.play.id, inputs: { taps: [] } }).state;
        assert.ok(done.plays.choice);
        const cleared = E.tick(done, done.plays.choice.until + 1, seededRandom(4), { present: true }).state;
        assert.equal(cleared.plays.choice, null);
      });
      assert.ok(logged.some((l) => /\[play\] drill\.expire failed/.test(l)), 'the expiry is logged with its kind');
      assert.ok(logged.some((l) => /\[play\] drill\.housekeeping failed/.test(l)));
      assert.ok(logged.some((l) => /\[play\] drill\.forfeit failed/.test(l)));
      assert.ok(logged.some((l) => /\[play\] drill\.next failed/.test(l)));
    } finally {
      unregisterKind('drill');
    }
  });

  test('an onCollect that throws is logged, and the collect goes through', () => {
    registerKind({ kind: 'tcrash', start() {}, finish() {}, forfeit() {}, expire() {}, onCollect: () => { throw new TypeError('onCollect bug'); } });
    try {
      let s = E.startOp(newState(), T0, seededRandom(1), { opId: 'pickpocket' }).state;
      const run = s.active[0];
      const logged = quietly(() => {
        s = E.collectOp(s, run.endsAt, seededRandom(2), { runId: run.runId }).state;
      });
      assert.equal(s.active.length, 0, 'collected');
      assert.ok(logged.some((l) => /\[play\] tcrash\.onCollect failed/.test(l)));
    } finally {
      unregisterKind('tcrash');
    }
  });

  test('a side play keeps its hidden record while something points at it, even one written without `at`', () => {
    const seen = [];
    registerKind({
      kind: 'tside', start() {}, forfeit: () => ({}), expire: () => null,
      finish: (s, play, graded, now, ctx) => { seen.push(ctx.hidden?.secret ?? 'LOST'); return {}; },
      take(s, id) {
        if (s.plays.chase?.id !== id) return null;
        const play = s.plays.chase;
        s.plays.chase = null;
        return play;
      },
      holds: (s, id) => s.tside?.id === id,
      onCollect(s, run, outcome, now) {
        const id = `p${s.seq++}`;
        s.plays.chase = { id, engine: 'needle', params: engineFor('needle').gen(1, {}), goAt: now + 1200, deadline: now + 7200, issuedAt: now, meta: null };
        s.hidden.plays[id] = { seed: 1, secret: 'L=2.4' }; // by hand, without `at`
      }
    });
    try {
      let s = E.startOp(newState(), T0, seededRandom(1), { opId: 'pickpocket' }).state;
      const run = s.active[0];
      s = E.collectOp(s, run.endsAt, seededRandom(2), { runId: run.runId }).state;
      const id = s.plays.chase.id;
      // Stamped at the next tick, not dropped; and kept past ten minutes while the chase still points at it.
      const ticked = E.tick(s, run.endsAt + 1000, seededRandom(3)).state;
      assert.equal(ticked.hidden.plays[id].at, run.endsAt + 1000);
      const late = E.tick(ticked, run.endsAt + PLAY.hiddenKeepMs + 5000, seededRandom(3)).state;
      assert.equal(late.hidden.plays[id].secret, 'L=2.4');
      E.finishPlay(s, run.endsAt + 3000, seededRandom(3), { id, inputs: { taps: [] } });
      assert.deepEqual(seen, ['L=2.4'], 'the kind found its secret on ctx.hidden');
      // keepHidden writes the record with its time; a kind's holds() keeps it while the kind points at it.
      const k = structuredClone(late);
      P.keepHidden(k, 'p900', T0, { seed: 5, secret: 'x' });
      assert.deepEqual(k.hidden.plays.p900, { at: T0, seed: 5, secret: 'x' });
      k.tside = { id: 'p900' };
      assert.ok(E.tick(k, T0 + PLAY.hiddenKeepMs + 1, seededRandom(1)).state.hidden.plays.p900, 'held by the kind');
      k.tside = null;
      assert.equal(E.tick(k, T0 + PLAY.hiddenKeepMs + 1, seededRandom(1)).state.hidden.plays.p900, undefined, 'let go: dropped');
      assert.throws(() => P.keepHidden(k, '', T0), /bad play id/);
    } finally {
      unregisterKind('tside');
    }
  });

  test('a finish the kind refuses still spends the round: no 400, no second try', () => {
    registerKind({
      kind: 'drill', devOnly: true, start: deal, forfeit: () => ({}), expire: () => null,
      finish: (s, play, graded) => {
        if (graded.grade !== 'PERFECT') throw new GameError('That job is over.');
        return { ok: 1 };
      }
    });
    try {
      const { state, result } = E.startPlay(newState(), T0, seededRandom(1), { kind: 'drill', ref: 'x', dev: true });
      const play = result.play;
      const out = E.finishPlay(state, play.goAt + 1500, seededRandom(1), { id: play.id, inputs: { taps: [1, 700, 1400] } });
      const r = out.result.report;
      assert.equal(r.grade, null);
      assert.equal(r.stamp, null);
      assert.equal(r.refused, 'That job is over.');
      assert.deepEqual(r.effects, []);
      assert.equal(out.state.plays.open, null);
      assert.equal(out.state.hidden.plays[play.id], undefined);
      throwsGame(() => E.finishPlay(out.state, play.goAt + 5000, seededRandom(1), { id: play.id, inputs: engineFor('needle').ideal(play.params) }), /That round is over/, 'play_gone');
    } finally {
      unregisterKind('drill');
    }
  });
});

describe('kinds that are not open, unknown kinds and refs', () => {
  test('the five Release 1 kinds refuse with "Not open yet." and change nothing until they ship', () => {
    assert.deepEqual(KIND_IDS, ['work', 'tip', 'squeeze', 'chase', 'yard']);
    const s = newState();
    // A kind ships with its LIVE line (shared/play/features.js): from then on it is the real kind, not the stub.
    for (const kind of KIND_IDS.filter((k) => isLive(k))) assert.notEqual(kindFor(kind).stub, true, kind);
    for (const kind of KIND_IDS.filter((k) => !isLive(k))) {
      assert.equal(kindFor(kind).stub, true, kind);
      for (const hook of ['housekeeping', 'onCollect', 'take']) assert.equal(kindFor(kind)[hook], undefined, `${kind}.${hook}`);
      throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind, ref: 'r1' }), /^Not open yet\.$/, 'not_open');
      throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind }), /^Not open yet\.$/, 'not_open');
    }
  });

  test('unknown kinds, and the drill outside dev mode, do not exist', () => {
    const s = newState();
    for (const kind of ['bogus', undefined, '', 'drill', 'toString', '__proto__']) {
      throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind, ref: 'needle' }), /^No such play\.$/, 'bad_kind');
      throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind }), /^No such play\.$/, 'bad_kind');
    }
    throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'needle', dev: 'yes' }), /No such play/, 'bad_kind');
    throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'x'.repeat(41), dev: true }), /No such play/, 'bad_ref');
    throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 5, dev: true }), /No such play/, 'bad_ref');
  });
});

describe('the dev drill (RL_DEV=1 only)', () => {
  test('plays a real round on a built engine with no game effect', () => {
    assert.deepEqual(DEV_KIND_IDS, ['drill']);
    assert.equal(kindFor('drill').devOnly, true);
    const s = newState();
    const out = E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'needle', dev: true });
    const { play } = out.result;
    assert.equal(play.skin, 'drill');
    assert.deepEqual(play.meta, { drill: true });
    assert.equal(play.goAt, T0 + PLAY.countdownMs);
    assert.equal(out.state.plays.seen.needle, undefined, 'a drill never counts towards the practice round');
    assert.equal(out.state.stats.rounds, 0);
    const done = finish(out.state, play, ideal(play));
    assert.equal(done.report.grade, 'PERFECT');
    assert.equal(done.report.stamp, 'PERFECT');
    assert.deepEqual(done.report.marks, ['perfect', 'perfect', 'perfect']);
    assert.deepEqual(done.report.effects, []);
    const strip = (st) => ({ ...st, plays: null, hidden: null, seq: null, lastTick: null, lastActive: null });
    assert.deepEqual(strip(done.state), strip(E.tick(s, honestAt(play, ideal(play)), seededRandom(1)).state), 'nothing else changed');

    const practice = E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'pour:practice', dev: true }).result.play;
    assert.equal(practice.params.practice, true);
    assert.equal(practice.goAt, T0 + PLAY.countdownMs + PLAY.demoMs);
    const f = E.forfeitPlay(out.state, T0 + 500, seededRandom(1), { id: play.id }).result.report;
    assert.equal(f.grade, 'FORFEIT');
    assert.equal(E.tick(out.state, play.deadline + PLAY.expireAfterMs + 1, seededRandom(1)).state.plays.open, null);
    const unbuilt = ENGINE_IDS.filter((id) => !engineBuilt(id));
    for (const ref of [...unbuilt, 'bogus', 'needle:x', 'needle:practice:1', 'needle:door', 'sort:door:door', 'sort:practice:practice', 'dial:crates', undefined, '']) {
      throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref, dev: true }), /Drill on a built engine/, 'bad_ref');
    }
    throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind: 'drill', dev: true }), /Nothing to let go/, 'no_pass');
  });

  test('a start that asks for reduced motion is dealt the slower pace, and only when it says so', () => {
    const s = newState();
    const plain = E.startPlay(s, T0, seededRandom(7), { kind: 'drill', ref: 'needle', dev: true }).result.play;
    const slow = E.startPlay(s, T0, seededRandom(7), { kind: 'drill', ref: 'needle', dev: true, reduced: true });
    const play = slow.result.play;
    assert.equal(plain.params.reduced, false);
    assert.equal(play.params.reduced, true);
    assert.deepEqual(play.params.stops.map((x) => x.p), plain.params.stops.map((x) => Math.round(x.p * 1.4)));
    assert.deepEqual(play.params.stops.map((x) => x.c), plain.params.stops.map((x) => x.c), 'the same seed, the same bands');
    assert.equal(play.deadline - play.goAt, 8400);
    assert.equal(finish(slow.state, play, ideal(play)).report.grade, 'PERFECT');
    for (const reduced of ['true', 1, {}, false]) {
      assert.equal(E.startPlay(s, T0, seededRandom(7), { kind: 'drill', ref: 'needle', dev: true, reduced }).result.play.params.reduced, false, String(reduced));
    }
    const seenBy = [];
    registerKind({ kind: 'drill', start: (st, now, rng, ctx, opts) => { seenBy.push(opts); throw new GameError('Not open yet.', 'not_open'); }, finish() {}, forfeit() {}, expire() {} });
    try {
      throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'r9', dev: true, reduced: true }), /Not open yet/, 'not_open');
      throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'drill', ref: 'r9', dev: true }), /Not open yet/, 'not_open');
    } finally {
      unregisterKind('drill');
    }
    assert.deepEqual(seenBy, [{ ref: 'r9', reduced: true }, { ref: 'r9', reduced: false }], 'a kind\'s start gets { ref, reduced }');
  });
});

describe('choices, passes and side plays', () => {
  test('a finish can leave a choice: again opens a new play, walk reports, silence takes the default', () => {
    const calls = [];
    registerKind({
      kind: 'tchoice',
      start: (s, now, rng) => prepare(s, now, rng, 'needle', { count: false }),
      finish: (s, play, graded) => ({ stamp: graded.grade, next: { options: ['walk', 'again'] } }),
      forfeit: () => ({ grade: 'FORFEIT' }),
      expire: () => ({ grade: 'MISS' }),
      next(s, c, choice, now, rng) {
        calls.push([choice, rng === null]);
        if (choice === 'again') return { start: { ...prepare(s, now, rng, 'pour', { count: false }), meta: { round: 2 } } };
        return { report: { grade: choice === 'walk' ? 'WALKED' : 'DEFAULT' } };
      }
    });
    try {
      const st = E.startPlay(newState(), T0, seededRandom(1), { kind: 'tchoice', ref: 'table' });
      const play = st.result.play;
      const done = finish(st.state, play, ideal(play));
      const at = honestAt(play, ideal(play));
      assert.deepEqual(done.report.next, { options: ['walk', 'again'] });
      assert.deepEqual(done.state.plays.choice, {
        id: play.id, kind: 'tchoice', ref: 'table', engine: 'needle', skin: null, meta: null, options: ['walk', 'again'], until: at + PLAY.choiceWaitMs
      });
      assert.equal(buildView(done.state, at).state.plays.choice.id, play.id, 'the choice is public');

      const again = E.nextPlay(done.state, at + 1000, seededRandom(2), { id: play.id, choice: 'again' });
      const p2 = again.result.play;
      assertCleanResult(again.result);
      assert.equal(p2.engine, 'pour');
      assert.equal(p2.ref, 'table');
      assert.deepEqual(p2.meta, { round: 2 });
      assert.notEqual(p2.id, play.id);
      assert.equal(again.state.plays.choice, null);
      assert.equal(again.state.plays.open.id, p2.id);
      assert.ok(again.state.hidden.plays[p2.id].seed >= 0);
      throwsGame(() => E.nextPlay(again.state, at + 2000, seededRandom(2), { id: play.id, choice: 'walk' }), /That offer is gone/, 'play_gone');

      const walk = E.nextPlay(done.state, at + 1000, seededRandom(2), { id: play.id, choice: 'walk' }).result.report;
      assert.equal(walk.grade, 'WALKED');
      assert.equal(walk.id, play.id);
      assert.equal(walk.kind, 'tchoice');
      throwsGame(() => E.nextPlay(done.state, at + 1000, seededRandom(2), { id: play.id, choice: 'double' }), /Pick one of the options/, 'bad_choice');
      throwsGame(() => E.nextPlay(done.state, at + 1000, seededRandom(2), { id: 'p999', choice: 'walk' }), /That offer is gone/, 'play_gone');

      const kept = E.tick(done.state, at + PLAY.choiceWaitMs, seededRandom(3)).state;
      assert.ok(kept.plays.choice);
      const timedOut = E.tick(done.state, at + PLAY.choiceWaitMs + 1, seededRandom(3)).state;
      assert.equal(timedOut.plays.choice, null);
      assert.deepEqual(calls.at(-1), [null, true], 'the default: no choice, and no rng to draw from');
      const forfeited = E.forfeitPlay(done.state, at + 1000, seededRandom(3), { id: play.id }).result.report;
      assert.equal(forfeited.grade, 'DEFAULT');

      // A new choice while one is still open: the old one gets its default first.
      calls.length = 0;
      const second = E.startPlay(done.state, at + 1000, seededRandom(5), { kind: 'tchoice', ref: 'table' });
      assert.equal(second.state.plays.choice.id, play.id, 'starting a play leaves the open choice alone');
      const p3 = second.result.play;
      const done2 = finish(second.state, p3, ideal(p3));
      assert.deepEqual(calls, [[null, true]]);
      assert.equal(done2.state.plays.choice.id, p3.id);
    } finally {
      unregisterKind('tchoice');
    }
  });

  test('pass lets an offer go through the kind', () => {
    registerKind({
      kind: 'tpass', start() {}, finish() {}, forfeit() {}, expire() {},
      pass(s, ref) {
        s.tips.lastKind = ref;
        s.tips.offer = null;
      }
    });
    registerKind({ kind: 'tnopass', start() {}, finish() {}, forfeit() {}, expire() {} });
    try {
      const s = newState({ tips: { offer: { id: 'x' }, nextAt: 0, lastKind: null, n: 0 } });
      const out = E.passPlay(s, T0, seededRandom(1), { kind: 'tpass', ref: 'corner' });
      assert.deepEqual(out.result, {});
      assert.equal(out.state.tips.offer, null);
      assert.equal(out.state.tips.lastKind, 'corner');
      throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind: 'tnopass' }), /Nothing to let go/, 'no_pass');
    } finally {
      unregisterKind('tpass');
      unregisterKind('tnopass');
    }
  });

  test('a side play a kind keeps in its own state is finished through its take hook', () => {
    const taken = [];
    registerKind({
      kind: 'tside', start() {}, forfeit: () => ({ grade: 'FORFEIT' }), expire() {},
      take(s, id, now, action) {
        const i = s.plays.squeeze.findIndex((q) => q.id === id);
        if (i < 0) return null;
        taken.push([id, action]);
        return s.plays.squeeze.splice(i, 1)[0];
      },
      finish: (s, play, graded) => ({ stamp: graded.grade })
    });
    try {
      const params = engineFor('needle').gen(42, {});
      const side = { id: 'q1', engine: 'needle', params, goAt: T0, deadline: T0 + params.limitMs, issuedAt: T0 };
      const s = newState();
      s.plays.squeeze = [side, { ...side, id: 'q2' }];
      const out = E.finishPlay(s, honestAt(side, ideal(side)), seededRandom(1), { id: 'q1', inputs: ideal(side) });
      assert.equal(out.result.report.grade, 'PERFECT');
      assert.equal(out.result.report.kind, 'tside');
      assert.deepEqual(out.state.plays.squeeze.map((q) => q.id), ['q2']);
      throwsGame(() => E.finishPlay(out.state, T0 + 5000, seededRandom(1), { id: 'q1', inputs: ideal(side) }), /That round is over/, 'play_gone');
      const f = E.forfeitPlay(out.state, T0 + 5000, seededRandom(1), { id: 'q2' });
      assert.equal(f.result.report.grade, 'FORFEIT');
      assert.deepEqual(taken, [['q1', 'finish'], ['q2', 'forfeit']]);
    } finally {
      unregisterKind('tside');
    }
  });

  test('registerKind covers a kind until unregisterKind brings it back', () => {
    const stub = kindFor('work');
    const order = kinds().map((k) => k.kind);
    const a = registerKind({ kind: 'work', start() {}, finish() {}, forfeit() {}, expire() {} });
    const b = registerKind({ kind: 'work', start() {}, finish() {}, forfeit() {}, expire() {} });
    assert.equal(kindFor('work'), b);
    assert.deepEqual(kinds().map((k) => k.kind), order, 'a covered id keeps its place in hook order');
    unregisterKind('work');
    assert.equal(kindFor('work'), a);
    unregisterKind('work');
    assert.equal(kindFor('work'), stub);
    assert.equal(unregisterKind('work'), false);
    assert.throws(() => registerKind({}), /needs an id/);
  });
});

describe('engine hooks', () => {
  function started(extra = {}, crewRoles = [], opId = 'pickpocket') {
    const crew = crewRoles.map((r) => member(r));
    const s = newState({ stash: 1000, crew, ...extra });
    const { state, result } = E.startOp(s, T0, seededRandom(3), { opId, crewIds: crew.map((m) => m.id) });
    return { state, run: result.run };
  }

  test('onCollect runs on single collects only, after every existing draw, and changes no outcome', () => {
    const calls = [];
    const hook = {
      kind: 'tcollect', start() {}, finish() {}, forfeit() {}, expire() {},
      onCollect(s, run, outcome, now, ctx) {
        calls.push({ runId: run.runId, type: outcome.type, bust: ctx.bust, draw: ctx.rng() });
      }
    };
    for (let seed = 1; seed <= 25; seed++) {
      const { state, run } = started({ nextEventAt: 0 }, ['lookout']);
      const plain = E.collectOp(state, run.endsAt, seededRandom(seed), { runId: run.runId });
      registerKind(hook);
      try {
        const hooked = E.collectOp(state, run.endsAt, seededRandom(seed), { runId: run.runId });
        assert.deepEqual(hooked.result, plain.result, `seed ${seed}`);
        assert.deepEqual(hooked.state, plain.state, `seed ${seed}`);
        assert.equal(calls.at(-1).runId, run.runId);
        assert.equal(calls.at(-1).type, plain.result.outcome.type);
        assert.equal(calls.at(-1).bust === null, plain.result.outcome.type !== 'busted');
      } finally {
        unregisterKind('tcollect');
      }
    }
    assert.equal(calls.length, 25);
    registerKind(hook);
    try {
      const { state, run } = started();
      E.collectAll(state, run.endsAt, seededRandom(1));
      assert.equal(calls.length, 25, 'Collect all gets no hook');
    } finally {
      unregisterKind('tcollect');
    }
  });

  test('a bust records everything The Getaway needs to give it back (ctx.bust)', () => {
    let bust = null;
    registerKind({ kind: 'tbust', start() {}, finish() {}, forfeit() {}, expire() {}, onCollect: (s, run, o, now, ctx) => { bust = ctx.bust; } });
    try {
      const { state, run } = started({ stash: 20_000 }, ['lookout']);
      const base = E.tick(state, run.endsAt, seededRandom(1)).state;
      const { result } = E.collectOp(state, run.endsAt, scripted([0.0, 0.0]), { runId: run.runId });
      const o = result.outcome;
      assert.equal(o.type, 'busted');
      assert.deepEqual(bust, {
        runId: run.runId,
        seized: o.seized,
        jailBefore: null,
        jailUntil: run.endsAt + run.jailSeconds * 1000,
        jailAdded: run.jailSeconds,
        arrested: [{ id: state.crew[0].id, jailUntilBefore: 0, loyaltyBefore: base.crew[0].loyalty }],
        respectDelta: o.respect,
        heatDelta: GAME.bustHeat,
        avgPay: (run.payMin + run.payMax) / 2
      });
      // Already inside: the stay before this bust is kept.
      const jailed = structuredClone(state);
      jailed.jail = { since: T0, until: run.endsAt + 600_000, bail: 500, reason: 'old' };
      E.collectOp(jailed, run.endsAt, scripted([0.0, 0.99]), { runId: run.runId });
      assert.deepEqual(bust.jailBefore, jailed.jail);
      assert.deepEqual(bust.arrested, []);
      assert.equal(bust.jailAdded, Math.max(0, run.jailSeconds - 600));
    } finally {
      unregisterKind('tbust');
    }
  });

  test('collecting a job forfeits its open Work It round, and only that one', () => {
    const forfeits = [];
    registerKind({
      kind: 'work',
      start: (s, now, rng) => prepare(s, now, rng, 'needle', { count: false }),
      finish() {},
      forfeit(s, play) {
        forfeits.push(play.ref);
        return { grade: 'FORFEIT' };
      },
      expire() {}
    });
    try {
      const { state, run } = started({}, [], 'dime_bags');
      const open = E.startPlay(state, run.endsAt - 2000, seededRandom(1), { kind: 'work', ref: run.runId }).state;
      const collected = E.collectOp(open, run.endsAt, seededRandom(2), { runId: run.runId }).state;
      assert.equal(collected.plays.open, null);
      assert.deepEqual(forfeits, [run.runId]);
      const other = E.startPlay(state, run.endsAt - 2000, seededRandom(1), { kind: 'work', ref: 'r999' }).state;
      assert.equal(E.collectOp(other, run.endsAt, seededRandom(2), { runId: run.runId }).state.plays.open.ref, 'r999');
      const all = E.collectAll(open, run.endsAt, seededRandom(2)).state;
      assert.equal(all.plays.open, null);
      assert.deepEqual(forfeits, [run.runId, run.runId]);
    } finally {
      unregisterKind('work');
    }
  });

  test('ctx.present is true only on the presence tick, and no other tick draws for the plays', () => {
    const seen = [];
    registerKind({
      kind: 'tpresent', start() {}, finish() {}, forfeit() {}, expire() {},
      housekeeping(s, now, rng, ctx) {
        seen.push(ctx.present);
        if (ctx.present) s.tips.n += Math.floor(rng() * 10) + 1;
      }
    });
    const boom = () => { throw new Error('drew from rng'); };
    try {
      const s = newState();
      assert.equal(E.tick(s, T0 + 1000, boom).state.tips.n, 0, 'the sweep draws nothing');
      assert.ok(E.tick(s, T0 + 1000, seededRandom(1), { present: true }).state.tips.n > 0);
      E.startOp(s, T0 + 1000, seededRandom(1), { opId: 'pickpocket' });
      assert.deepEqual(seen, [false, true, false]);
    } finally {
      unregisterKind('tpresent');
    }
    // With the real (stub) kinds, a presence tick draws nothing either.
    assert.doesNotThrow(() => E.tick(newState(), T0 + 1000, boom, { present: true }));
  });

  test('state defaults: an old save gets plays, hidden, the ledger, tips, run plans and the new stats', () => {
    const old = newState();
    for (const k of ['plays', 'hidden', 'day', 'tips']) delete old[k];
    for (const k of ['rounds', 'perfects', 'getaways']) delete old.stats[k];
    old.active = [{
      runId: 'r77', opId: 'pickpocket', startedAt: T0 - 5000, endsAt: T0 + 3000, crew: [], cost: 0, risk: 0.1, botch: 0.1,
      payMin: 10, payMax: 20, respect: 1, heat: 1, jailSeconds: 60, seizeFrac: 0.1, arrestChance: 0
    }];
    const s = E.tick(old, T0, seededRandom(1)).state;
    assert.deepEqual(s.plays, { open: null, seen: {}, squeeze: [], chase: null, choice: null });
    assert.deepEqual(s.hidden, { plays: {} });
    assert.deepEqual(s.day, { b: [] });
    assert.deepEqual(s.tips, { offer: null, nextAt: 0, lastKind: null, n: 0 });
    assert.equal(s.active[0].planned, 8000);
    assert.deepEqual(s.active[0].mods, { shave: 0, heat: 0, loyalty: 0 });
    assert.deepEqual(s.active[0].work, { n: 0, done: [], lastAt: 0 });
    assert.equal(s.active[0].endsAt, T0 + 3000, 'the clock of an old run is untouched');
    for (const k of ['rounds', 'perfects', 'perfectStreak', 'bestPerfectStreak', 'squeezed', 'squeezeStreak', 'bestSqueezeStreak', 'getaways', 'closeCalls']) {
      assert.equal(s.stats[k], 0, k);
    }
    // Junk is dropped.
    const junk = newState();
    junk.plays = { open: { id: 5 }, seen: { needle: -1, pour: 2, sort: 'a', dial: 1.5 }, squeeze: 'x', chase: 3, choice: { id: 'c' } };
    junk.hidden = [];
    junk.day = { b: [[1, 'x'], 'bad', [Math.floor(T0 / HOUR), { tips: 2, 'bad key': 1, cash: 'x' }]] };
    junk.tips = { offer: 'x', nextAt: 'soon', lastKind: 4, n: -1 };
    const j = E.tick(junk, T0, seededRandom(1)).state;
    assert.deepEqual(j.plays, { open: null, seen: { pour: 2 }, squeeze: [], chase: null, choice: null });
    assert.deepEqual(j.hidden, { plays: {} });
    assert.deepEqual(j.day, { b: [[Math.floor(T0 / HOUR), { tips: 2 }]] });
    assert.deepEqual(j.tips, { offer: null, nextAt: 0, lastKind: null, n: 0 });
  });

  test('a new run is planned: its length, empty mods and its Work It rounds', () => {
    const short = started().run;
    assert.equal(short.planned, 8000);
    assert.deepEqual(short.mods, { shave: 0, heat: 0, loyalty: 0 });
    assert.deepEqual(short.work, { n: 0, done: [], lastAt: 0 });
    const dime = started({}, [], 'dime_bags').run;
    assert.equal(dime.planned, dime.endsAt - dime.startedAt);
    assert.equal(dime.work.n, 1);
  });
});

describe('the 24 h ledger (state.day)', () => {
  const fresh = () => ({ day: { b: [] } });
  test('counts per hour and sums a rolling window', () => {
    const s = fresh();
    assert.equal(dayAdd(s, T0, 'tips'), 1);
    assert.equal(dayAdd(s, T0 + 10 * MIN, 'tips', 2), 3);
    assert.equal(dayAdd(s, T0 + HOUR, 'tips'), 4);
    assert.equal(dayAdd(s, T0 + HOUR, 'cash', 500), 500);
    assert.equal(dayTotal(s, T0 + HOUR, 'tips', 1), 1, 'this hour only');
    assert.equal(dayTotal(s, T0 + HOUR, 'tips'), 4);
    assert.equal(dayTotal(s, T0 + 24 * HOUR, 'tips'), 1, 'the first hour has rolled off');
    assert.equal(dayTotal(s, T0 + 25 * HOUR, 'tips'), 0);
    assert.equal(dayTotal(s, T0 - HOUR, 'tips'), 4, 'a clock that went back still counts what is on the books');
    assert.equal(dayTotal({}, T0, 'tips'), 0);
    for (const bad of ['', '1x', 'a b', 'x'.repeat(25), '__proto__x!']) assert.throws(() => dayAdd(s, T0, bad), /bad counter/);
    assert.throws(() => dayAdd(s, T0, 'tips', Infinity), /bad counter/);
  });

  test('counter names an object inherits are plain counters', () => {
    const s = newState();
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      assert.equal(dayTotal(s, T0, key), 0, key);
      assert.equal(dayAdd(s, T0, key), 1, key);
      assert.equal(dayAdd(s, T0, key, 2), 3, key);
    }
  });

  test('keeps at most 24 buckets, pruned by age', () => {
    const s = fresh();
    for (let h = 0; h < 30; h++) dayAdd(s, T0 + h * HOUR, 'tips');
    assert.equal(s.day.b.length, DAY_BUCKETS);
    assert.equal(dayTotal(s, T0 + 29 * HOUR, 'tips'), 24);
    dayPrune(s, T0 + 40 * HOUR);
    assert.equal(s.day.b.length, 13);
    // The engine prunes it in housekeeping.
    const st = newState();
    st.day = { b: [[Math.floor(T0 / HOUR) - 30, { tips: 1 }], [Math.floor(T0 / HOUR), { tips: 1 }]] };
    assert.deepEqual(E.tick(st, T0, seededRandom(1)).state.day.b, [[Math.floor(T0 / HOUR), { tips: 1 }]]);
  });

  test('normalizeDay sorts, cleans and caps a saved ledger', () => {
    const b = [];
    for (let i = 40; i > 0; i--) b.push([i, { n: i }]);
    const d = normalizeDay({ b: [...b, [1.5, {}], null, [3]] });
    assert.equal(d.b.length, DAY_BUCKETS);
    assert.deepEqual(d.b[0], [17, { n: 17 }]);
    assert.deepEqual(d.b.at(-1), [40, { n: 40 }]);
    assert.deepEqual(normalizeDay(undefined), { b: [] });
    assert.deepEqual(normalizeDay({ b: 'x' }), { b: [] });
  });
});

describe('run modifiers (one clamp)', () => {
  const run = () => planRun({ startedAt: T0, endsAt: T0 + 100_000 }, 100_000);
  test('Work It rounds by planned length', () => {
    const cases = [[0, 0], [8000, 0], [19_999, 0], [20_000, 1], [59_999, 1], [60_000, 2], [179_999, 2], [180_000, 3], [3_600_000, 3], [NaN, 0]];
    for (const [ms, n] of cases) assert.equal(workRounds(ms), n, String(ms));
  });

  test('mods are clamped to their caps and say what they actually added', () => {
    const r = run();
    assert.equal(addRunMod(r, 'shave', 0.15), 0.15);
    assert.ok(Math.abs(addRunMod(r, 'shave', 0.15) - 0.05) < 1e-9);
    assert.equal(addRunMod(r, 'shave', 0.1), 0);
    assert.equal(r.mods.shave, RUN_MOD_CAPS.shave);
    assert.equal(addRunMod(r, 'heat', 5), 3);
    assert.equal(addRunMod(r, 'heat', -10), -3);
    assert.equal(addRunMod(r, 'loyalty', 'x'), 0);
    assert.throws(() => addRunMod(r, 'pay', 1), /unknown mod/);
  });

  test('applyRunMods rewrites endsAt from the planned time, never shaving twice', () => {
    const r = run();
    addRunMod(r, 'shave', 0.1);
    assert.equal(applyRunMods(r, T0 + 10_000), T0 + 90_000);
    assert.equal(applyRunMods(r, T0 + 10_000), T0 + 90_000, 'idempotent');
    addRunMod(r, 'shave', 0.1);
    assert.equal(applyRunMods(r, T0 + 79_500), T0 + 80_500, 'never sooner than a second from now');
    assert.equal(timeFactor(r), 0.8);
    const done = run();
    done.endsAt = T0 + 5000;
    addRunMod(done, 'shave', 0.2);
    assert.equal(applyRunMods(done, T0 + 6000), T0 + 5000, 'a finished run is left alone');
  });

  test('a shave written past its cap still stops at 20%, and a shave never winds a clock back', () => {
    const r = run();
    r.mods.shave = 0.5; // written directly, not through addRunMod
    assert.equal(timeFactor(r), 0.8);
    assert.equal(applyRunMods(r, T0 + 1000), T0 + 80_000, 'never below 0.8 × planned');
    // Under a second left: a shave leaves the clock where it was instead of moving it out to now + 1000.
    const late = run();
    addRunMod(late, 'shave', 0.1);
    applyRunMods(late, T0);
    assert.equal(late.endsAt, T0 + 90_000);
    addRunMod(late, 'shave', 0.1);
    assert.equal(applyRunMods(late, T0 + 89_500), T0 + 90_000);
    // A mod that lengthens the clock still moves it out.
    const longer = run();
    longer.endsAt = T0 + 70_000;
    assert.equal(applyRunMods(longer, T0 + 10_000), T0 + 100_000);
  });

  test('normalizeRun repairs a saved run', () => {
    const r = normalizeRun({ startedAt: T0, endsAt: T0 + 45_000, mods: { shave: 5, heat: -1, loyalty: 'x' }, work: { n: 9, done: ['GOOD', 3, 'MISS'], lastAt: 'x' } });
    assert.equal(r.planned, 45_000);
    assert.deepEqual(r.mods, { shave: 0.2, heat: 0, loyalty: 0 });
    assert.deepEqual(r.work, { n: 3, done: ['GOOD', 'MISS'], lastAt: 0 });
  });
});

describe('money units: street minutes', () => {
  const r1 = (x) => Math.round(x * 10) / 10;
  test('slotRate and streetMinute at the ranks the plan names', () => {
    assert.equal(r1(slotRate(0)), 420);
    assert.equal(r1(streetMinute(0)), 420);
    assert.equal(r1(slotRate(1)), 696.7);
    assert.equal(r1(streetMinute(1)), 783.8);
    assert.equal(r1(slotRate(2)), 1275.5);
    assert.equal(r1(streetMinute(2)), 1594.4);
    assert.equal(r1(slotRate(6)), 14601.4);
    assert.equal(r1(streetMinute(6)), 27377.6);
  });
  test('they never fall as the rank rises, and depend on rank alone', () => {
    let prev = 0;
    for (let r = 0; r < 14; r++) {
      assert.ok(slotRate(r) >= prev, `rank ${r}`);
      assert.ok(streetMinute(r) >= slotRate(r));
      assert.ok(rankPayoutMult(r) > 0);
      prev = slotRate(r);
    }
    assert.equal(typicalSlots(-3), TYPICAL_SLOTS[0]);
    assert.equal(typicalSlots(99), TYPICAL_SLOTS.at(-1));
    assert.ok(Object.isFrozen(TYPICAL_SLOTS));
  });
});

describe('the play texts wait for their features', () => {
  const ids = ['nico.squeeze', 'nico.wheel', 'jail.call'];
  test('not in the phone, and not accepted, until the feature ships', () => {
    assert.deepEqual(Object.keys(LIVE), ['work', 'tip', 'squeeze', 'chase', 'yard']);
    assert.ok(Object.values(LIVE).every((v) => typeof v === 'boolean'));
    for (const [feature, on] of Object.entries(LIVE)) assert.equal(isLive(feature), on === true, feature);
    assert.equal(isLive('bogus'), false);
    // Each text is in the phone, and accepted, exactly when its feature is live.
    for (const t of PLAY_TEXTS) {
      assert.ok(ids.includes(t.id), t.id);
      assert.equal(PHONE_TEXTS.some((p) => p.id === t.id), isLive(t.feature), t.id);
      assert.equal(E.isPhoneTextId(t.id), isLive(t.feature), t.id);
    }
    assert.deepEqual(PLAY_TEXTS.map((t) => [t.id, t.feature, t.when]), [
      ['nico.squeeze', 'squeeze', 'rank:1'], ['nico.wheel', 'chase', 'rank:2'], ['jail.call', 'yard', 'jail']
    ]);
    assert.deepEqual(phoneTexts({ squeeze: true }).map((t) => t.id).filter((id) => ids.includes(id)), ['nico.squeeze']);
  });
  test('once live they are valid texts and clean copy', () => {
    const all = phoneTexts({ squeeze: true, chase: true, yard: true });
    for (const id of ids) assert.ok(all.some((t) => t.id === id), id);
    assert.deepEqual(listContentErrors({ ...SHARED_CONTENT, ...STORY, PHONE_TEXTS: all }), []);
    assert.equal(copyCheck('play texts', PLAY_TEXTS.map((t) => t.text)), true);
    assert.equal(copyCheck('play texts', PLAY_TEXTS.map((t) => t.label).filter(Boolean)), true);
  });
});

describe('copy check', () => {
  test('passes clean copy and lists every problem in bad copy', () => {
    assert.equal(copyCheck('ok', { title: 'Lean on the fence', lines: ['He folds.', 'Blood on the cuff.'] }), true);
    const errors = copyErrors('bad', { a: 'The hooker on the corner', b: ['Vice squad', 'two girls'], c: 'x'.repeat(161), d: ' ' });
    assert.equal(errors.length, 5);
    assert.ok(errors.some((e) => e.startsWith('bad.a:') && /hooker/.test(e)));
    assert.ok(errors.some((e) => e.startsWith('bad.b[0]:') && /Vice/.test(e)));
    assert.ok(errors.some((e) => e.startsWith('bad.b[1]:') && /girls/.test(e)));
    assert.ok(errors.some((e) => /161 chars/.test(e)));
    assert.ok(errors.some((e) => /empty/.test(e)));
    assert.equal(copyErrors('n', 'She owns the room.').length, 0);
    assert.equal(copyErrors('n', 'She owns the room.', { nightlife: true }).length, 1);
    assert.equal(copyErrors('n', 'A fresh face.', { nightlife: true }).length, 1);
    assert.equal(copyErrors('m', 'x'.repeat(200), { max: 200 }).length, 0);
    assert.throws(() => copyCheck('bad', 'a welsher'), (e) => /Copy check failed for bad/.test(e.message) && e.errors.length === 1);
    assert.ok(COPY_RULES.length >= 10);
  });

  test('every job name and description, and the Wire\'s crime headlines, keep the copy rules', () => {
    const jobs = Object.fromEntries(OPS.map((o) => [o.id, { name: o.name, desc: o.desc }]));
    assert.deepEqual(copyErrors('OPS', jobs, { max: 400 }), []);
    assert.deepEqual(copyErrors('CRIME_HEADLINES', E.CRIME_HEADLINES), []);
  });
});

describe('the play routes', () => {
  const avatar = { seed: 7, gender: 'f' };
  let dev;
  let prod;
  after(async () => {
    await dev?.close();
    await prod?.close();
  });

  test('a dev app plays the drill over HTTP: start, finish, and the view never shows the hidden bag', async () => {
    dev = await boot();
    const c = client(dev.base);
    assert.equal((await c.post('/api/auth/register', { name: 'Stage Hand', password: 'secret123', avatar })).status, 200);
    const st = await c.post('/api/play/start', { kind: 'drill', ref: 'needle' });
    assert.equal(st.status, 200);
    const { play } = st.body.result;
    assert.equal(play.kind, 'drill');
    assert.equal(play.now, dev.clock.now);
    assert.equal(st.body.view.state.hidden, undefined);
    assert.equal(st.body.view.state.plays.open.id, play.id);
    assert.doesNotMatch(st.text, /"secret"|"seedUsed"|"hidden"/);
    dev.clock.now = honestAt(play, ideal(play));
    const fin = await c.post('/api/play/finish', { id: play.id, inputs: ideal(play) });
    assert.equal(fin.status, 200);
    assert.equal(fin.body.result.report.grade, 'PERFECT');
    assert.equal(fin.body.view.state.plays.open, null);
    const again = await c.post('/api/play/finish', { id: play.id, inputs: ideal(play) });
    assert.equal(again.status, 400);
    assert.equal(again.body.code, 'play_gone');
    // A start with a ref nothing on the books answers to: each kind refuses it in its own words (a kind whose switch
    // is off: "Not open yet.").
    const refusals = {
      work: ['bad_ref', 'That job is not on your books.'],
      tip: ['play_gone', 'That tip is gone.'],
      squeeze: ['no_start', 'That cannot be started.'],
      chase: ['play_gone', 'The sirens have moved on.'],
      yard: ['bad_ref', 'Pick the call or the envelope.']
    };
    assert.deepEqual(Object.keys(refusals), [...KIND_IDS]);
    for (const kind of KIND_IDS) {
      const r = await c.post('/api/play/start', { kind, ref: 'r1' });
      assert.equal(r.status, 400, kind);
      const [code, error] = isLive(kind) ? refusals[kind] : ['not_open', 'Not open yet.'];
      assert.deepEqual([r.body.code, r.body.error], [code, error], kind);
    }
    const bogus = await c.post('/api/play/start', { kind: 'bogus' });
    assert.equal(bogus.status, 400);
    assert.equal(bogus.body.error, 'No such play.');
    const pass = await c.post('/api/play/pass', { kind: 'tip', ref: 'x' });
    assert.equal(pass.status, 400);
    const nextGone = await c.post('/api/play/next', { id: play.id, choice: 'walk' });
    assert.equal(nextGone.body.code, 'play_gone');
    const forfeitGone = await c.post('/api/play/forfeit', { id: play.id });
    assert.equal(forfeitGone.body.code, 'play_gone');
    const slow = await c.post('/api/play/start', { kind: 'drill', ref: 'needle', reduced: true });
    assert.equal(slow.body.result.play.params.reduced, true, 'reduced: true asks for the slower pace');
    assert.equal(slow.body.result.play.deadline - slow.body.result.play.goAt, 8400);
    const notSlow = await c.post('/api/play/start', { kind: 'drill', ref: 'needle', reduced: 'yes' });
    assert.equal(notSlow.body.result.play.params.reduced, false, 'anything but true is dropped');
    assert.equal(notSlow.body.result.forfeited.grade, 'FORFEIT', 'the second start forfeited the first');
  });

  test('only GET /api/state tells the kinds the player is present', async () => {
    const seen = [];
    registerKind({ kind: 'tpresent', start() {}, finish() {}, forfeit() {}, expire() {}, housekeeping: (s, now, rng, ctx) => { seen.push(ctx.present); } });
    try {
      const c = client(dev.base);
      await c.post('/api/auth/register', { name: 'Late Arrival', password: 'secret123', avatar });
      seen.length = 0;
      await c.get('/api/state');
      assert.ok(seen.includes(true));
      seen.length = 0;
      await c.post('/api/play/start', { kind: 'drill', ref: 'pour' });
      assert.ok(seen.length > 0 && seen.every((p) => p === false));
    } finally {
      unregisterKind('tpresent');
    }
  });

  test('a production app has no drill', async () => {
    prod = await boot({ dev: false });
    const c = client(prod.base);
    await c.post('/api/auth/register', { name: 'Plain Player', password: 'secret123', avatar });
    for (const ref of ['needle', 'pour:practice']) {
      const r = await c.post('/api/play/start', { kind: 'drill', ref });
      assert.equal(r.status, 400);
      assert.equal(r.body.error, 'No such play.');
    }
    assert.equal((await c.post('/api/play/pass', { kind: 'drill' })).body.error, 'No such play.');
  });
});
