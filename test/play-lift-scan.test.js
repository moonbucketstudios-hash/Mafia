// LIFT and SCAN (shared/play/lift.js, scan.js; docs/plays/README.md, LIFT and SCAN): the same seed gives the same round;
// the graders are deterministic and walk the very meter, recorder and rules the stage shows (liftMeter, liftRecorder,
// markOf); steady, crawled, frozen, brisk, yanked, stalled and still lifts and the pace window; quick, slow, wrong-then-right, burned and lost reads; practice and reduced
// motion; malformed inputs and the generic timing rules; the dev drill plays both; and every string either shows passes
// the copy check.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { engineFor, engineBuilt, ENGINES } from '../shared/play/index.js';
import { gradeRound, worstGrade, FUTURE_SLACK_MS } from '../shared/play/core.js';
import lift, { LIFT, LIFT_UI, LIFT_LOOKS, liftMeter, liftRate, liftRecorder, liftThrottle, joltOf, stirAt, stirTellAt } from '../shared/play/lift.js';
import scan, { SCAN, SCAN_UI, SCAN_LOOKS, SCAN_SCENES, cellOf, windowDist, markOf } from '../shared/play/scan.js';
import { copyCheck } from '../server/game/copycheck.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, T0 } from './helpers.js';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const throwsGame = (fn, re, code) => assert.throws(fn, (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code));
const lastT = (inputs) => (inputs.path ?? inputs.taps).reduce((m, x) => Math.max(m, x[0]), 0);

/**
 * A lift drawn by a hand at `speed(t, params)` units/ms (0 = holding still), sampled every `dt` ms until the wallet is
 * clear or the round runs out: the vertices a stage would send.
 */
function drawn(params, speed, dt = 40) {
  const path = [];
  let t = 0;
  let p = 0;
  let still = true;
  while (p < params.track && t + dt <= params.limitMs) {
    const v = speed(t, params);
    const q = Math.min(params.track, p + v * dt);
    if (q !== p || !still) path.push([t + dt, Math.round(q * 100) / 100]);
    still = q === p;
    p = q;
    t += dt;
  }
  return { path };
}
/**
 * Steady at `k` × his pace; from `react` ms after each stir's tell shows (null: never eases off) to the stir's end, a
 * crawl at `crawl` × his pace (0: a dead stop).
 */
const steady = (k, react = 0, crawl = 0.2) => (t, P) =>
  (react !== null && P.stirs.some((s) => t >= s.a - P.tellMs + react && t < s.b) ? crawl * P.ease : k * P.ease);

describe('LIFT: the round', () => {
  test('is built and keeps the engine interface', () => {
    assert.equal(engineFor('lift'), lift);
    assert.ok(engineBuilt('lift') && !lift.stub);
    assert.equal(ENGINES.lift, lift);
    assert.deepEqual(lift.bands, { perfect: 1, good: 0.7 });
    assert.equal(lift.minGapMs, 30);
    assert.equal(lift.maxInputs, 300);
    assert.deepEqual([...lift.arts], ['coat']);
  });

  test('the same seed gives the same mark: his pace, two stirs inside the round, the art seed', () => {
    const paces = new Set();
    for (let seed = 1; seed < 400; seed++) {
      const p = lift.gen(seed);
      assert.deepEqual(p, lift.gen(seed));
      assert.equal(p.art, 'coat');
      assert.equal(p.coat, 'camel');
      assert.equal(p.label, 'Wallet');
      assert.equal(p.track, 1000);
      assert.ok(p.ease >= 0.36 && p.ease <= 0.46, `pace ${p.ease}`);
      paces.add(p.ease);
      assert.equal(p.stirs.length, 2);
      const [s1, s2] = p.stirs;
      assert.ok(s1.a >= 1300 && s1.a <= 2000, 'the first stir comes once the draw is going');
      assert.ok(s1.a - p.tellMs >= 600, 'and its tell after GO');
      for (const s of p.stirs) assert.ok(s.b - s.a >= 400 && s.b - s.a <= 700);
      assert.ok(s2.a - s1.b >= 900 && s2.a - s1.b <= 1500);
      assert.ok(s2.b <= p.limitMs - p.leaveMs, 'both stirs are over before his tram comes');
      assert.equal(p.tellMs, 700);
      assert.equal(p.limitMs, 7500);
      assert.equal(p.floorMs, 1200);
      assert.equal(p.perfect, 0.5);
      assert.ok(Number.isInteger(p.s) && p.s > 0);
    }
    assert.ok(paces.size > 40, 'the pace is seeded');
    assert.notDeepEqual(lift.gen(1).stirs, lift.gen(2).stirs);
  });

  test('a feature picks the coat and the wallet\'s word; anything else falls back', () => {
    assert.equal(lift.gen(5, { coat: 'navy' }).coat, 'navy');
    assert.equal(lift.gen(5, { coat: 'tweed' }).coat, 'tweed');
    assert.equal(lift.gen(5, { coat: 'mink' }).coat, 'camel');
    assert.equal(lift.gen(5, { label: '  Billfold  ' }).label, 'Billfold');
    assert.equal(lift.gen(5, { label: 'A very long word for a wallet' }).label.length, 16);
    assert.equal(lift.gen(5, { label: ' ' }).label, 'Wallet');
    const { coat, label, ...rest } = lift.gen(5, { coat: 'navy', label: 'Billfold' });
    const { coat: c2, label: l2, ...base } = lift.gen(5);
    assert.deepEqual(rest, base, 'the look never changes the round');
  });

  test('practice is a patient mark: less heat, one stir told sooner, the same clock; reduced motion is the same round', () => {
    const p = lift.gen(77);
    const pr = lift.gen(77, { practice: true });
    assert.equal(pr.practice, true);
    assert.equal(pr.stirs.length, 1);
    assert.equal(pr.tellMs, 900);
    assert.equal(pr.limitMs, p.limitMs, 'the first lift teaches the real pace');
    assert.equal(pr.ease, p.ease);
    assert.ok(pr.heat < p.heat && pr.stirHeat < p.stirHeat && pr.stirStill < p.stirStill && pr.jerk < p.jerk);
    const rd = lift.gen(77, { reduced: true });
    assert.equal(rd.reduced, true);
    assert.deepEqual({ ...rd, reduced: false }, p, 'reduced motion never changes the mark');
  });

  test('stirs and their tells come from the params the grade uses', () => {
    const p = lift.gen(9);
    const [s] = p.stirs;
    assert.equal(stirAt(p, s.a - 1), null);
    assert.equal(stirAt(p, s.a), s);
    assert.equal(stirAt(p, s.b), null);
    assert.equal(stirTellAt(p, s.a - p.tellMs), s);
    assert.equal(stirTellAt(p, s.a - p.tellMs - 1), null);
  });
});

describe('LIFT: the meter and the grade', () => {
  const seeds = Array.from({ length: 60 }, (_, k) => 101 + k * 7);

  test('the ideal lift is PERFECT, clears inside the round and never wakes him', () => {
    for (const seed of seeds) {
      const p = lift.gen(seed);
      const best = lift.ideal(p);
      const g = lift.grade(p, best);
      assert.deepEqual([g.grade, g.score, g.marks[0]], ['PERFECT', 1, 'perfect'], `seed ${seed}`);
      assert.ok(g.peak < 0.05, `seed ${seed} peak ${g.peak}`);
      assert.ok(g.clearAt > p.floorMs && g.clearAt < p.limitMs);
      assert.equal(gradeRound(lift, p, best, lastT(best) + 100).grade, 'PERFECT');
      // samples at least the gap apart, in order, inside the track
      best.path.forEach(([t, q], i) => {
        assert.ok(q >= 0 && q <= p.track);
        if (i) assert.ok(t - best.path[i - 1][0] >= LIFT.minGapMs);
      });
    }
  });

  test('steady and crawling through each stir is PERFECT; well over his pace is GOOD; a rush or a yank turns him', () => {
    for (const seed of seeds) {
      const p = lift.gen(seed);
      const calm = lift.grade(p, drawn(p, steady(0.95, 300)));
      assert.equal(calm.grade, 'PERFECT', `seed ${seed} calm ${calm.peak}`);
      const late = lift.grade(p, drawn(p, steady(0.95, p.tellMs)));
      assert.equal(late.grade, 'PERFECT', `seed ${seed}: a crawl from the moment he stirs is still in time`);
      const rush = lift.grade(p, drawn(p, steady(1.9, null)));
      assert.deepEqual([rush.grade, rush.marks[0]], ['MISS', 'fumbled'], `seed ${seed} rush`);
      assert.ok(rush.turnedAt > 0 && rush.clearAt === null);
      const yank = lift.grade(p, { path: [[40, 0], [80, 160]] });
      assert.deepEqual([yank.grade, yank.marks[0], yank.turnedAt], ['MISS', 'fumbled', 40], 'a yank from rest turns him at once');
    }
    // two fifths over his pace, still crawling through the stirs: he feels it (GOOD), but it comes out
    const brisk = seeds.map((seed) => lift.grade(lift.gen(seed), drawn(lift.gen(seed), steady(1.4, 300))));
    assert.ok(brisk.every((g) => g.grade === 'GOOD'), brisk.map((g) => g.grade).join(','));
  });

  test('the pace window the dial marks: anywhere from 0.65× to his pace, crawling through the stirs, is clean', () => {
    for (const seed of seeds) {
      const p = lift.gen(seed);
      for (const k of [0.65, 0.8, 1]) {
        const g = lift.grade(p, drawn(p, steady(k, 300)));
        assert.equal(g.grade, 'PERFECT', `seed ${seed} at ${k}×: ${g.peak}`);
        assert.ok(g.clearAt < p.limitMs - 300, `seed ${seed} at ${k}× clears with time to spare (${g.clearAt})`);
      }
    }
  });

  test('a crawl moves with him; a dead stop in a stir tugs; pushing on at his pace wakes him most', () => {
    let frozeGood = 0;
    for (const seed of seeds) {
      const p = lift.gen(seed);
      const crawl = lift.grade(p, drawn(p, steady(0.95, 300)));
      const froze = lift.grade(p, drawn(p, steady(0.95, 300, 0)));
      const pushed = lift.grade(p, drawn(p, steady(0.95, null)));
      assert.ok(crawl.peak < froze.peak, `seed ${seed}: a dead stop is felt (${crawl.peak} < ${froze.peak})`);
      assert.ok(crawl.peak < pushed.peak, `seed ${seed}: pushing on is felt`);
      assert.ok(froze.grade !== 'MISS', `seed ${seed}: freezing is never a fumble on its own`);
      if (froze.grade === 'GOOD') frozeGood += 1;
    }
    assert.ok(frozeGood >= 5, `freezing through the stirs costs the clean lift sometimes (${frozeGood})`);
  });

  test('liftRate: over his pace heats; at or under it cools; in a stir a crawl cools, faster heats, a dead stop tugs', () => {
    const p = lift.gen(5);
    assert.ok(Math.abs(liftRate(p, 1.5, false) - (p.heat * 0.5 - p.cool * (1 - p.coolMove))) < 1e-12);
    assert.ok(liftRate(p, 1, false) < 0 && liftRate(p, 0, false) === -p.cool);
    assert.ok(liftRate(p, 0.2, true) < 0, 'a crawl moves with him');
    assert.equal(liftRate(p, p.stirLow, true), -p.cool * p.stirCool);
    assert.equal(liftRate(p, p.stirFree, true), -p.cool * p.stirCool);
    assert.ok(Math.abs(liftRate(p, 0.8, true) - p.stirHeat * (0.8 - p.stirFree)) < 1e-12);
    assert.ok(liftRate(p, 1.5, true) > liftRate(p, 1.5, false), 'a rush in a stir is worse');
    assert.equal(liftRate(p, 0, true), p.stirStill, 'a dead stop with the wallet out tugs');
    assert.ok(liftRate(p, 0.05, true) > 0 && liftRate(p, 0.05, true) < p.stirStill, 'tapering to nothing at stirLow');
    assert.equal(liftRate(p, 0, true, false), 0, 'still in the pocket: nothing to tug');
  });

  test('moving while he stirs is what wakes him: the same slow hand that cools outside a stir heats inside one', () => {
    const p = lift.gen(321);
    const [s] = p.stirs;
    const outside = liftMeter(p).to(s.a - 100, 0.5 * p.ease * (s.a - 100));
    assert.equal(outside.state.a, 0, 'half his pace outside a stir: nothing');
    const m = liftMeter(p);
    m.to(s.a, 0.5 * p.ease * s.a);
    m.to(s.b, m.state.p + 0.5 * p.ease * (s.b - s.a));
    assert.ok(m.state.a > 0.1, `half his pace through a stir: ${m.state.a}`);
    const crawl = liftMeter(p);
    crawl.to(s.a, 0.5 * p.ease * s.a);
    crawl.to(s.b, crawl.state.p + 0.2 * p.ease * (s.b - s.a));
    assert.equal(crawl.state.a, 0, 'a crawl through it: nothing');
    const still = liftMeter(p);
    still.to(s.a, 0.5 * p.ease * s.a);
    still.to(s.b, still.state.p);
    assert.ok(Math.abs(still.state.a - p.stirStill * (s.b - s.a)) < 1e-9, 'dead still with the wallet out: it tugs');
    assert.equal(liftMeter(p).to(s.b, 0).state.a, 0, 'never started: nothing to tug');
    // ignoring the stirs at his own pace wakes him far more than crawling through them
    let worse = 0;
    for (const seed of seeds) {
      const q = lift.gen(seed);
      const eased = lift.grade(q, drawn(q, steady(1, 300)));
      const pushed = lift.grade(q, drawn(q, steady(1, null)));
      assert.ok(pushed.peak > eased.peak + 0.2, `seed ${seed}`);
      if (pushed.grade !== 'PERFECT') worse += 1;
    }
    assert.ok(worse >= seeds.length * 0.8, `pushing through his stirs costs the clean lift (${worse}/${seeds.length})`);
  });

  test('a jolt costs: a sudden speed-up, a reversal (in full) and a hard stop (in part), double inside a stir', () => {
    const p = { ...lift.gen(12), ease: 0.4 };
    assert.equal(joltOf(p, 0, 0.3), 0, 'a gentle start is free');
    assert.ok(joltOf(p, 0, 0.6) > 0, 'a hard start is not');
    assert.ok(Math.abs(joltOf(p, 0, 0.6) - p.jerk * (0.6 / 0.4 - p.jerkFree)) < 1e-12);
    assert.ok(joltOf(p, 0.4, -0.4) > joltOf(p, 0.4, 1.2) - 1e-12, 'pulling back counts its whole change');
    assert.equal(joltOf(p, 0.4, 0), 0, 'easing to a stop from his pace is free');
    assert.ok(joltOf(p, 1.2, 0) > 0 && joltOf(p, 1.2, 0) < joltOf(p, 0, 1.2), 'a hard stop costs, less than a yank');
    const [s] = p.stirs;
    const calm = liftMeter(p).to(s.a - 200, 0).to(s.a - 160, 0.3 * 40);
    const stirred = liftMeter(p).to(s.a, 0).to(s.a + 40, 0.3 * 40);
    assert.equal(calm.state.a, 0);
    assert.ok(stirred.state.a > 0, 'any start inside a stir is felt');
    const j1 = liftMeter(p).to(s.a - 400, 0).to(s.a - 360, 30);
    const j2 = liftMeter(p).to(s.a, 0).to(s.a + 40, 30);
    assert.ok(j2.state.peak > j1.state.peak * 2 - 1e-9, 'double in a stir, and the stir heats on top');
  });

  test('too slow and he walks; never moving is still; a practice round never grades below GOOD', () => {
    for (const seed of seeds.slice(0, 20)) {
      const p = lift.gen(seed);
      const slow = lift.grade(p, drawn(p, steady(0.25, 100)));
      assert.deepEqual([slow.grade, slow.marks[0]], ['MISS', 'walked'], `seed ${seed}`);
      assert.ok(slow.drawn > 0 && slow.drawn < 1000);
      assert.deepEqual([lift.grade(p, { path: [] }).marks[0], lift.grade(p, undefined).grade], ['still', 'MISS']);
    }
    const pr = lift.gen(8, { practice: true });
    assert.equal(lift.grade(pr, { path: [] }).grade, 'GOOD');
    assert.equal(lift.grade(pr, { path: [[40, 0], [80, 200]] }).marks[0], 'fumbled');
    assert.equal(lift.grade(pr, { path: [[40, 0], [80, 200]] }).grade, 'GOOD');
    assert.equal(lift.grade(pr, lift.ideal(pr)).grade, 'PERFECT');
  });

  test('samples past the limit do not count; the walk ends at the turn or the clear', () => {
    const p = lift.gen(44);
    const best = lift.ideal(p);
    const g = lift.grade(p, best);
    const after = { path: [...best.path, [best.path.at(-1)[0] + 40, 1000]] };
    assert.deepEqual(lift.grade(p, after), g, 'nothing after the clear changes it');
    const late = { path: [[40, 0], [p.limitMs + 40, 1000]] };
    assert.equal(lift.grade(p, late).marks[0], 'still', 'a sample after the limit is not taken');
    const m = liftMeter(p).to(40, 10);
    m.to(p.limitMs + 1, 1000);
    assert.deepEqual([m.state.t, m.state.p, m.state.clearAt], [40, 10, null], 'nor by the meter the stage walks');
  });

  test('the grader is deterministic and agrees with the meter the stage walks', () => {
    for (const seed of seeds.slice(0, 20)) {
      const p = lift.gen(seed);
      for (const k of [0.8, 1.1, 1.4]) {
        const inputs = drawn(p, steady(k, 300), 37);
        const a = lift.grade(p, inputs);
        assert.deepEqual(a, lift.grade(JSON.parse(JSON.stringify(p)), JSON.parse(JSON.stringify(inputs))));
        const m = liftMeter(p);
        for (const [t, q] of inputs.path) { m.to(t, q); if (m.done) break; }
        if (!m.done) m.to(p.limitMs, m.state.p);
        assert.equal(a.peak, Math.round(m.state.peak * 1000) / 1000);
        assert.equal(a.clearAt === null, m.state.clearAt === null);
      }
    }
  });

  test('malformed inputs, impossible timing and samples from the future get the worst grade', () => {
    const p = lift.gen(2024);
    for (const bad of [null, [], 'x', 5, { path: 'x' }, { path: [[40, 'a']] }, { path: [[40]] }, { path: [[40, 1, 2]] }, { path: [{ t: 40, p: 1 }] },
      { path: [[40, -1]] }, { path: [[40, 1001]] }, { path: [[0, 5]] }, { path: [[40, NaN]] }, { path: Array.from({ length: 301 }, (_, k) => [40 + k * 30, 0]) }]) {
      assert.deepEqual(lift.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad)?.slice(0, 60));
      assert.deepEqual(gradeRound(lift, p, bad, 7000), worstGrade('malformed'));
    }
    // times that run backwards are malformed to the grader, and the round's timing rules catch them first
    for (const [bad, fault] of [[{ path: [[-40, 0]] }, 'time'], [{ path: [[40, 10], [40, 20]] }, 'gap'], [{ path: [[80, 10], [40, 20]] }, 'gap']]) {
      assert.deepEqual(lift.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad));
      assert.equal(gradeRound(lift, p, bad, 7000).fault, fault, JSON.stringify(bad));
    }
    assert.deepEqual(lift.sanitize(undefined), { path: [] });
    const best = lift.ideal(p);
    assert.equal(lift.floorMs(p), 1200);
    assert.equal(lift.limitMs(p), 7500);
    assert.deepEqual(gradeRound(lift, p, best, lift.floorMs(p) - 1), worstGrade('early'));
    assert.deepEqual(gradeRound(lift, p, { path: [[40, 10], [60, 20]] }, 3000), worstGrade('gap'));
    assert.deepEqual(gradeRound(lift, p, best, lastT(best) - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.equal(gradeRound(lift, p, best, lastT(best) - FUTURE_SLACK_MS).grade, 'PERFECT');
    assert.deepEqual(lift.times(lift.sanitize(best)), best.path.map((s) => s[0]));
    assert.equal(lift.count(lift.sanitize(best)), best.path.length);
  });
});

describe('LIFT: the stage\'s record (liftRecorder)', () => {
  const seeds = Array.from({ length: 30 }, (_, k) => 5 + k * 13);
  const valid = (params, path) => path.every(([t, q], i) => t > 0 && t <= params.limitMs && q >= 0 && q <= params.track
    && (!i || t - path[i - 1][0] >= LIFT.minGapMs));
  /** A finger at `k` × his pace (a crawl through each stir), a move every 16 ms, handed over `late` ms after it happened in batches. */
  function record(params, { k = 0.9, late = 0, batch = 1, stop = null } = {}) {
    const rec = liftRecorder(params);
    const speed = steady(k, 300);
    const queue = [];
    let q = 0;
    for (let t = 16; t <= params.limitMs + 200 && !rec.meter.done; t += 16) {
      if (!(stop && t >= stop[0] && t < stop[1])) {
        q = Math.min(params.track, q + speed(t, params) * 16);
        queue.push([t, q]);
      }
      if (queue.length >= batch) {
        for (const [mt, mq] of queue.splice(0)) rec.moveTo(mt, mq, t + late);
      }
      rec.settle(t, t + late);
    }
    rec.close(params.limitMs);
    return rec;
  }

  test('what the stage records, the server grades the same: steady, late and batched moves alike', () => {
    for (const seed of seeds) {
      const params = lift.gen(seed);
      for (const opts of [{}, { late: 60, batch: 5 }, { k: 1.3, late: 30, batch: 3 }]) {
        const rec = record(params, opts);
        assert.ok(valid(params, rec.path), `seed ${seed} ${JSON.stringify(opts)}`);
        const g = lift.grade(params, { path: rec.path });
        assert.equal(g.peak, Math.round(rec.meter.state.peak * 1000) / 1000, `seed ${seed} ${JSON.stringify(opts)}`);
        assert.equal(g.clearAt, rec.meter.state.clearAt);
        assert.equal(gradeRound(lift, params, { path: rec.path }, lastT({ path: rec.path }) + 50).grade, g.grade);
      }
    }
  });

  test('a pause is recorded as a pause: the stop goes in when it happens, the rest ends just before the next move', () => {
    const params = lift.gen(77);
    const stop = [params.stirs[0].b + 100, params.stirs[0].b + 600];
    const rec = record(params, { stop });
    const path = rec.path;
    const still = path.findIndex(([t, q], i) => i && q === path[i - 1][1] && path[i - 1][0] <= stop[0] + 60 && t >= stop[1] - 60);
    assert.ok(still > 0, `a still stretch spans the pause: ${JSON.stringify(path.filter(([t]) => t > stop[0] - 100 && t < stop[1] + 100))}`);
    assert.ok(path[still + 1][0] - path[still][0] <= 60, 'and the move after it starts from rest');
    assert.ok(path[still + 1][1] > path[still][1]);
  });

  test('nothing goes in past the limit, so a clear the stage shows is a clear the server grades', () => {
    const params = lift.gen(3);
    const rec = liftRecorder(params);
    rec.moveTo(params.limitMs - 100, 20);
    rec.moveTo(params.limitMs - 20, 40);
    assert.equal(rec.last.t, params.limitMs - 20);
    assert.equal(rec.moveTo(params.limitMs - 10, 50), true, 'the hand moved');
    assert.equal(rec.moveTo(params.limitMs + 5, 60), false, 'not after the limit');
    rec.close(params.limitMs + 20);
    assert.ok(rec.path.every(([t]) => t <= params.limitMs), 'a vertex that would land past the limit is not taken');
    // a steady draw at his pace that ends anywhere around the limit: the page's meter and the grade agree on the clear
    const dur = params.track / params.ease;
    let clears = 0;
    for (let end = params.limitMs - 80; end <= params.limitMs + 20; end += 1) {
      const r = liftRecorder(params);
      for (let t = Math.ceil(end - dur); t <= end + 16; t += 16) {
        r.moveTo(t, Math.min(params.track, (t - (end - dur)) * params.ease), t);
        r.settle(t, t);
      }
      r.close(params.limitMs);
      assert.ok(r.path.every(([t]) => t <= params.limitMs), `end ${end}`);
      const g = lift.grade(params, { path: r.path });
      assert.equal(g.clearAt, r.meter.state.clearAt, `end ${end}`);
      if (g.clearAt !== null) clears += 1;
    }
    assert.ok(clears > 40 && clears < 101, `some clear, some run out (${clears})`);
  });

  test('liftThrottle: held it climbs from a gentle kick to its top, let go it falls to rest; each step at its own time', () => {
    const { kick, rise, top, fall, stepMs } = LIFT.key;
    const th = liftThrottle(0.4);
    const steps = [];
    th.run(0, 0, true, () => assert.fail('no time, no move'));
    assert.equal(th.pace, kick, 'a press starts gently');
    th.run(0, 400, true, (t, d) => steps.push([t, d]));
    assert.ok(Math.abs(th.pace - (kick + rise * 0.4)) < 1e-9);
    assert.ok(steps.length >= 400 / stepMs && steps.every(([t], i) => t > (i ? steps[i - 1][0] : 0) && t - (i ? steps[i - 1][0] : 0) <= stepMs));
    assert.equal(steps.at(-1)[0], 400);
    const drawn = steps.reduce((a, [, d]) => a + d, 0);
    const climb = 0.4 * (kick * 400 + (rise * 0.4 * 400) / 2); // ease × the pace's integral over 400 ms
    assert.ok(Math.abs(drawn - climb) < 0.05 * climb, `${drawn} vs ${climb}: the climb's distance`);
    th.run(400, 3000, true, () => {});
    assert.equal(th.pace, top, 'held long, it tops out (a rush)');
    th.run(3000, 3000 + fall, false, () => {});
    assert.ok(Math.abs(th.pace - top / Math.E) < 0.01, 'let go, it falls to 1/e in fall ms');
    th.run(3000 + fall, 6000, false, () => assert.ok(true));
    assert.equal(th.pace, 0, 'and comes to rest');
  });

  test('a desk player\'s lift is the same at any frame rate: a slow frame or a stall never reads as a rest and a lurch', () => {
    // feathers the throttle from what each frame shows: holds while under 0.85× his pace, lets go (or crawls) on the tell
    function desk(params, frames, stir) {
      const rec = liftRecorder(params);
      const th = liftThrottle(params.ease);
      let held = false;
      let last = null;
      for (const t of frames) {
        if (t >= params.limitMs || rec.meter.done) break;
        th.run(last ?? t, t, held, (at, d) => rec.moveTo(at, rec.p + d, t));
        rec.settle(t, t);
        last = t;
        const want = params.stirs.some((x) => t >= x.a - params.tellMs + 260 && t < x.b + 260) ? stir : 0.85;
        held = want > 0 && (th.pace < want - 0.05 || th.pace < 0.05);
      }
      rec.close(Math.min(last, params.limitMs));
      return lift.grade(params, { path: rec.path });
    }
    const frames = (ms, stall = ms) => Array.from({ length: 400 }, (_, i) => i * ms + Math.floor(i / 5) * (stall - ms));
    for (const seed of seeds) {
      const params = lift.gen(seed);
      for (const stir of [0, 0.2]) {
        const smooth = desk(params, frames(1000 / 60), stir);
        assert.equal(smooth.grade, 'PERFECT', `seed ${seed}`);
        for (const [ms, stall] of [[1000 / 15], [1000 / 15, 140], [1000 / 30, 180]]) {
          const g = desk(params, frames(ms, stall), stir);
          assert.equal(g.grade, smooth.grade, `seed ${seed} stir ${stir} at ${Math.round(ms)} ms frames (stalls ${stall})`);
          assert.ok(Math.abs(g.clearAt - smooth.clearAt) < 400, `seed ${seed}: ${g.clearAt} vs ${smooth.clearAt}`);
        }
      }
    }
  });
});

describe('SCAN: the facade', () => {
  test('is built and keeps the engine interface', () => {
    assert.equal(engineFor('scan'), scan);
    assert.ok(engineBuilt('scan') && !scan.stub);
    assert.equal(ENGINES.scan, scan);
    assert.deepEqual(scan.bands, { perfect: 1, good: 0.7 });
    assert.equal(scan.minGapMs, 100);
    assert.equal(scan.maxInputs, 2);
    assert.deepEqual([...scan.arts], ['tenement']);
  });

  test('the same seed lays out the same twelve windows: one rat, two lookalikes, ordinary lives, at most one dark', () => {
    const seen = new Set();
    for (let seed = 1; seed < 500; seed++) {
      const p = scan.gen(seed);
      assert.deepEqual(p, scan.gen(seed));
      assert.equal(p.art, 'tenement');
      assert.equal(p.windows.length, 12);
      const kinds = p.windows.map((w) => w.k);
      assert.ok(kinds.every((k) => SCAN_SCENES.includes(k)));
      assert.equal(kinds.filter((k) => k === 'rat').length, 1);
      assert.equal(kinds.indexOf('rat'), p.rat);
      assert.equal(kinds.filter((k) => k === 'phone').length, 1, 'one man on the phone to his bookie');
      assert.equal(kinds.filter((k) => k === 'notes').length, 1, 'one man at his crossword');
      assert.ok(kinds.filter((k) => k === 'dark').length <= 1);
      for (const w of p.windows) {
        assert.equal(w.l === 'd', w.k === 'dark', 'only an empty window is dark');
        assert.ok(['w', 'c', 'd'].includes(w.l) && Number.isInteger(w.c) && w.c >= 0 && w.c <= 3);
      }
      const dist = windowDist(p, p.start, p.rat);
      assert.ok(dist >= 2, 'the glasses never open on or next to him');
      assert.equal(p.par, 2500 + 450 * dist);
      assert.equal(p.minMs, 500);
      assert.equal(p.holdMs, 450);
      assert.ok(p.par - p.holdMs >= 2000 + 450 * dist, 'par allows for the steadied hold on top of the read');
      assert.equal(p.limitMs, 6500);
      assert.equal(p.label, 'The rat');
      assert.equal(p.street, 'Delancey St.');
      seen.add(p.rat);
    }
    assert.equal(seen.size, 12, 'he can be at any window');
    assert.deepEqual(cellOf(scan.gen(1), 7), { r: 2, c: 1 });
    assert.equal(windowDist({ cols: 3 }, 0, 11), 5);
  });

  test('practice has no lookalikes, a longer par and limit; reduced motion is the same layout; a feature words him', () => {
    const p = scan.gen(31);
    const pr = scan.gen(31, { practice: true });
    assert.ok(!pr.windows.some((w) => w.k === 'phone' || w.k === 'notes'));
    assert.equal(pr.par, Math.round((2500 + 450 * windowDist(pr, pr.start, pr.rat)) * 1.4));
    assert.equal(pr.limitMs, 8775);
    assert.equal(pr.holdMs, p.holdMs);
    assert.deepEqual({ ...scan.gen(31, { reduced: true }), reduced: false }, p);
    assert.equal(scan.gen(31, { label: '  The snitch ' }).label, 'The snitch');
    assert.equal(scan.gen(31, { street: 'Mulberry St.' }).street, 'Mulberry St.');
    const { label, street, ...rest } = scan.gen(31, { label: 'The snitch', street: 'Mulberry St.' });
    const { label: l2, street: s2, ...base } = p;
    assert.deepEqual(rest, base, 'the words never change the read');
  });
});

describe('SCAN: the grade', () => {
  const p = scan.gen(4242);
  const other = (k = 0) => [...Array(12).keys()].filter((w) => w !== p.rat)[k];

  test('him within par with no wrong window is PERFECT; after par, or after one wrong window, GOOD', () => {
    assert.deepEqual(scan.grade(p, scan.ideal(p)).marks, ['perfect']);
    const at = (t) => scan.grade(p, { taps: [[t, p.rat]] });
    assert.deepEqual([at(p.par).grade, at(p.par).foundAt, at(p.par).wrong], ['PERFECT', p.par, 0]);
    assert.deepEqual([at(p.par + 1).grade, at(p.par + 1).marks[0]], ['GOOD', 'good']);
    const once = scan.grade(p, { taps: [[700, other()], [1200, p.rat]] });
    assert.deepEqual([once.grade, once.score, once.wrong, once.wild], ['GOOD', 0.7, 1, [other()]]);
    assert.equal(gradeRound(scan, p, scan.ideal(p), p.minMs + 50).grade, 'PERFECT');
  });

  test('two wrong windows burn the read; no mark on him is lost; marks after the end do not count', () => {
    const burned = scan.grade(p, { taps: [[700, other(0)], [900, other(1)], [1000, p.rat]] });
    assert.deepEqual([burned.grade, burned.marks[0], burned.wrong, burned.taps], ['MISS', 'burned', 2, 2]);
    assert.deepEqual(scan.grade(p, { taps: [] }).marks, ['missed']);
    assert.deepEqual(scan.grade(p, undefined).marks, ['missed']);
    assert.deepEqual(scan.grade(p, { taps: [[700, other()]] }).marks, ['missed']);
    assert.equal(scan.grade(p, { taps: [[p.limitMs + 1, p.rat]] }).marks[0], 'missed', 'after the limit');
    const after = scan.grade(p, { taps: [[700, p.rat], [900, other()]] });
    assert.deepEqual([after.grade, after.wrong, after.taps], ['PERFECT', 0, 1], 'nothing after him counts');
  });

  test('a mark before the glasses focus is a guess: it counts as a wrong window, even on him', () => {
    assert.equal(markOf(p, p.minMs - 1, p.rat), 'early');
    assert.equal(markOf(p, p.minMs, p.rat), 'found');
    assert.equal(markOf(p, p.minMs, other()), 'wrong');
    const guess = scan.grade(p, { taps: [[200, p.rat], [700, p.rat]] });
    assert.deepEqual([guess.grade, guess.wrong, guess.foundAt], ['GOOD', 1, 700]);
    assert.deepEqual(scan.grade(p, { taps: [[200, p.rat]] }).marks, ['missed']);
  });

  test('practice never grades below GOOD and gives the longer par', () => {
    const pr = scan.gen(4242, { practice: true });
    assert.equal(scan.grade(pr, { taps: [] }).grade, 'GOOD');
    assert.equal(scan.grade(pr, { taps: [[pr.par, pr.rat]] }).grade, 'PERFECT');
    assert.ok(pr.par > p.par);
  });

  test('the grader is deterministic', () => {
    for (let seed = 1; seed < 80; seed++) {
      const q = scan.gen(seed);
      const taps = { taps: [[600 + seed * 13, (q.rat + 1) % 12], [1500 + seed * 17, q.rat]] };
      assert.deepEqual(scan.grade(q, taps), scan.grade(JSON.parse(JSON.stringify(q)), JSON.parse(JSON.stringify(taps))));
    }
  });

  test('malformed inputs, too many marks, impossible timing and marks from the future get the worst grade', () => {
    for (const bad of [null, [], 'x', 5, { taps: 'x' }, { taps: [[700, 12]] }, { taps: [[700, -1]] }, { taps: [[700, 1.5]] }, { taps: [[700, '3']] },
      { taps: [[700]] }, { taps: [{ t: 700, w: 3 }] }, { taps: [[NaN, 3]] }, { taps: Array(301).fill([700, 1]) }]) {
      assert.deepEqual(scan.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad)?.slice(0, 60));
      assert.deepEqual(gradeRound(scan, p, bad, 6000), worstGrade('malformed'));
    }
    assert.deepEqual(scan.sanitize(undefined), { taps: [] });
    assert.equal(scan.floorMs(p), 500);
    assert.equal(scan.limitMs(p), 6500);
    assert.deepEqual(gradeRound(scan, p, { taps: [[600, other(0)], [700, other(1)], [800, p.rat]] }, 3000), worstGrade('count'));
    assert.deepEqual(gradeRound(scan, p, { taps: [[600, other(0)], [650, p.rat]] }, 3000), worstGrade('gap'));
    assert.deepEqual(gradeRound(scan, p, scan.ideal(p), 499), worstGrade('early'));
    assert.deepEqual(gradeRound(scan, p, { taps: [[2000, p.rat]] }, 2000 - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.deepEqual(scan.times(scan.sanitize({ taps: [[600, 1], [900, 2]] })), [600, 900]);
    assert.equal(scan.count(scan.sanitize({ taps: [[600, 1]] })), 1);
  });
});

describe('the dev drill plays LIFT and SCAN', () => {
  const start = (ref, extra = {}) => E.startPlay(newState(), T0, seededRandom(3), { kind: 'drill', ref, dev: true, ...extra });
  const finish = (out, inputs, at) => E.finishPlay(out.state, at, seededRandom(1), { id: out.result.play.id, inputs }).result.report;

  test('a round and a practice round of each; the ideal finish is PERFECT and changes nothing else', () => {
    for (const [ref, engine, practice] of [['lift', lift, false], ['lift:practice', lift, true], ['scan', scan, false], ['scan:practice', scan, true]]) {
      const out = start(ref);
      const { play } = out.result;
      assert.equal(play.engine, engine.id, ref);
      assert.equal(play.params.practice, practice, ref);
      assert.equal(play.deadline - play.goAt, play.params.limitMs, ref);
      assert.equal(out.state.plays.seen[engine.id], undefined);
      const best = engine.ideal(play.params);
      const report = finish(out, best, play.goAt + Math.max(lastT(best), engine.floorMs(play.params)) + 200);
      assert.deepEqual([report.grade, report.score], ['PERFECT', 1], ref);
      assert.equal(start(ref, { reduced: true }).result.play.params.reduced, true);
    }
    // a lift graded on the server exactly as the stage pre-grades it
    const out = start('lift');
    const { params } = out.result.play;
    const pushed = drawn(params, steady(1.05, null));
    const report = finish(out, pushed, out.result.play.goAt + lastT(pushed) + 200);
    const local = lift.grade(params, pushed);
    assert.deepEqual([report.grade, report.score, report.marks], [local.grade, local.score, local.marks]);
  });

  test('a LIFT drill names its coat, with or without practice, and the round is the coat\'s own deal', () => {
    for (const [ref, coat, practice] of [['lift', 'camel', false], ['lift:navy', 'navy', false], ['lift:tweed:practice', 'tweed', true],
      ['lift:practice:camel', 'camel', true]]) {
      const { play } = start(ref).result;
      assert.deepEqual([play.engine, play.params.coat, play.params.practice], ['lift', coat, practice], ref);
      const plain = start(practice ? 'lift:practice' : 'lift').result.play.params;
      assert.deepEqual({ ...play.params, coat: '' }, { ...plain, coat: '' }, `${ref}: the coat changes nothing but the look`);
    }
    assert.deepEqual(Object.keys(lift.drillLooks), LIFT.coats, 'every coat the engine draws, and nothing else');
  });

  test('a bad ref is refused with the list of built engines, LIFT and SCAN among them', () => {
    for (const ref of ['lift:coat', 'lift:practice:practice', 'scan:door', 'scan:tenement', 'lift:', 'lift:navy:navy', 'lift:navy:tweed',
      'scan:navy', 'lift:constructor', 'lift:toString']) {
      throwsGame(() => start(ref), /Drill on a built engine: needle, pour, sort .*lift \(add :navy or :tweed for the coat\), scan or dial/, 'bad_ref');
    }
  });
});

describe('LIFT and SCAN copy', () => {
  test('every string either shows passes the copy check, and the decoys are all grown-ups', () => {
    assert.ok(copyCheck('lift', { ...LIFT_UI }, { max: 80 }));
    const { captions, ...rest } = SCAN_UI;
    assert.ok(copyCheck('scan', rest, { max: 80 }));
    assert.ok(copyCheck('scan.captions', { ...captions }, { max: 40 }));
    assert.ok(copyCheck('looks', { LIFT_LOOKS, SCAN_LOOKS }, { max: 80 }));
    assert.deepEqual(Object.keys(captions).sort(), SCAN_SCENES.filter((k) => k !== 'rat').sort(), 'every wrong window is named');
    for (const line of [...Object.values(LIFT_UI), ...Object.values(rest), ...Object.values(captions)]) {
      assert.doesNotMatch(line, /\b(kid|kids|child|children|boy|boys|girl|girls|baby|teen)\b/i, line);
    }
    assert.equal(LIFT_LOOKS.coat.title, 'The Lift');
    assert.equal(SCAN_LOOKS.tenement.title, 'Find the Rat');
    for (const file of ['shared/play/lift.js', 'shared/play/scan.js', 'public/js/play/engines/lift.js', 'public/js/play/engines/scan.js',
      'public/css/play-lift.css', 'public/css/play-scan.css']) {
      const text = src(file);
      assert.doesNotMatch(text, /\bvice\b/i, file);
      assert.doesNotMatch(text, /\bpimp/i, file);
    }
  });
});

describe('LIFT and SCAN on the page', () => {
  test('the LIFT grip is drawn a finger wide everywhere: 44 px or more on a phone held sideways too', () => {
    const css = src('public/css/play-lift.css');
    const land = css.match(/@media \(max-height: 520px\) and \(min-width: 560px\) \{([^\n]*)\}/)?.[1] || '';
    const grip = land.match(/\.lift-strip__grip \{ width: (\d+)px; height: (\d+)px; \}/);
    const strip = land.match(/\.lift-strip \{ height: (\d+)px; \}/);
    assert.ok(grip && strip, land);
    assert.ok(Number(grip[1]) >= 44 && Number(grip[2]) >= 44, `the grip at ${grip[1]} px`);
    assert.equal(Number(strip[1]), Number(grip[2]) + 8, 'the groove holds it with its 4 px margin');
    assert.match(css, /\.lift-strip__grip \{\s*position: absolute; top: 4px; left: 4px; width: 48px; height: 48px;/, 'the desk\'s grip');
  });

  test('the renderers draw from the shared engines, and the stage knows their looks', () => {
    const l = src('public/js/play/engines/lift.js');
    assert.match(l, /from '\/shared\/play\/lift\.js'/);
    assert.match(l, /liftRecorder\(params, /, 'the stage records and walks the grade\'s own meter');
    assert.match(l, /getCoalescedEvents/, 'every move at its own time');
    assert.match(l, /Math\.min\(CLOCK_MS, t - lastFrame\)/, 'a slow frame still counts all its time on the throttle');
    assert.match(l, /liftThrottle\(ease\)/, 'the desk\'s throttle is the shared one the tests run at any frame rate');
    const s = src('public/js/play/engines/scan.js');
    assert.match(s, /from '\/shared\/play\/scan\.js'/);
    assert.match(s, /markOf\(params, /, 'each mark is judged by the grade\'s own rule');
    assert.match(s, /params\.holdMs \?\? SCAN\.holdMs/, 'a mark is the steadied hold the params name');
    assert.match(s, /const windowInSights = \(\) => windowAt\(eye\.x, eye\.y, 4\);/, 'the sights mark only the window they are on');
    assert.match(s, /drag\.on === 'map'/, 'the map has its own mapping: the frame follows the thumb');
    assert.match(s, /import \{ eventAge, SLOP_PX \} from '\.\.\/\.\.\/gesture\.js'/, 'a tap is the stage\'s own slop');
    assert.doesNotMatch(s, /'knock'/, 'a mark is taken with the carriage, not a knock');
    assert.match(s, /holdStep\(t, gap\)/, 'a slow frame still counts all its time towards a hold');
    const stage = src('public/js/play/stage.js');
    assert.match(stage, /lift: LIFT_LOOKS/);
    assert.match(stage, /scan: SCAN_LOOKS/);
    assert.match(stage, /lift: 'coat', scan: 'tenement'/);
    for (const sheet of ['play-lift', 'play-scan']) {
      assert.match(src('public/index.html'), new RegExp(`<link rel="stylesheet" href="/css/${sheet}\\.css">`));
      assert.match(src('public/dev/play.html'), new RegExp(`href="/css/${sheet}\\.css"`));
    }
    for (const opt of ['lift:coat', 'lift:coat:navy', 'lift:coat:tweed', 'scan:tenement']) assert.match(src('public/dev/play.html'), new RegExp(`value="${opt}"`));
  });
});
