// The play engines (shared/play, docs/plays/README.md): NEEDLE and POUR generate the same round from the same seed,
// grade perfect, edge, malformed and practice inputs as the plan says, and keep the generic timing rules; the ids not
// built yet are stubs that grade everything as not open (each built engine has tests of its own: ROTARY and GUARD in
// test/yard.test.js, SORT and DIAL in test/play-sort-dial.test.js, WHACK and MONTE in test/tips.test.js, HOLD in
// test/squeeze.test.js, COUNT in test/play-count.test.js, LIFT and SCAN in test/play-lift-scan.test.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ENGINES, ENGINE_IDS, engineFor, engineBuilt } from '../shared/play/index.js';
import { bandGrade, timingFault, worstGrade, roundScore, scaleBands, gradeRound, stubEngine, FUTURE_SLACK_MS } from '../shared/play/core.js';
import { seededRandom, seed32, mulberry32 } from '../shared/play/rand.js';
import * as RNG from '../server/game/rng.js';
import needle, { NEEDLE, needleAt, closeOf } from '../shared/play/needle.js';
import pour, { POUR, fillAt } from '../shared/play/pour.js';

/** The tap time (ms from GO) that puts stop k's needle at `x` on its way up, for a needle that started at `from`. */
function tapAt(stop, from, x) {
  const f = x / (2 * NEEDLE.track);
  return from + ((((f - stop.ph) % 1) + 1) % 1) * stop.p;
}
/** Taps that put each stop's needle `d[k]` units right of (or, near the top of the track, left of) its band centre. */
function tapsAt(params, d) {
  const taps = [];
  let from = 0;
  params.stops.forEach((stop, k) => {
    const x = stop.c + d[k] <= NEEDLE.track ? stop.c + d[k] : stop.c - d[k];
    const t = tapAt(stop, from, x);
    taps.push(t);
    from = t + params.restartMs;
  });
  return { taps };
}
/** A hold for bag i (pressed at `down`) that ends with the fill off its target by `err` (0.02 = 2% over). */
function holdFor(bag, down, err, exp = POUR.exp) {
  return [down, down + bag.hit * (1 + err) ** (1 / exp) - bag.drift];
}
function holdsAt(params, errs) {
  const holds = [];
  let from = 0;
  params.bags.forEach((bag, i) => {
    const h = holdFor(bag, from, errs[i], params.exp);
    holds.push(h);
    from = h[1] + params.gapMs;
  });
  return { holds };
}

describe('play engines: the registry and the shared parts', () => {
  test('the ten Release 1 ids and the engines since are listed and built; a stub (an id not built yet) grades as not open', () => {
    assert.deepEqual([...ENGINE_IDS], ['needle', 'pour', 'sort', 'dial', 'whack', 'monte', 'hold', 'junction', 'rotary', 'guard', 'count', 'lift', 'scan']);
    assert.deepEqual(Object.keys(ENGINES), [...ENGINE_IDS]);
    for (const id of ENGINE_IDS) {
      const E = engineFor(id);
      assert.equal(E.id, id);
      for (const k of ['gen', 'grade', 'floorMs', 'limitMs', 'sanitize', 'times', 'count']) assert.equal(typeof E[k], 'function', `${id}.${k}`);
      for (const k of ['minGapMs', 'maxInputs']) assert.equal(typeof E[k], 'number', `${id}.${k}`);
      assert.ok(E.bands && typeof E.bands.perfect === 'number' && typeof E.bands.good === 'number', `${id}.bands`);
      assert.ok(engineBuilt(id) && !E.stub, id);
    }
    // The stub a new id starts as (core.js stubEngine) grades everything as not open.
    const stub = stubEngine('later');
    assert.equal(stub.stub, true);
    const g = stub.grade(stub.gen(1), {});
    assert.deepEqual({ ok: g.ok, score: g.score, grade: g.grade, fault: g.fault }, { ok: false, score: 0, grade: 'MISS', fault: 'not open' });
    assert.equal(stub.sanitize({}), null);
    assert.equal(engineFor('constructor'), null);
    assert.equal(engineFor(undefined), null);
  });

  test('the PRNG moved to shared/play/rand.js and the server re-exports the very same functions', () => {
    assert.equal(RNG.seededRandom, seededRandom);
    assert.equal(mulberry32, seededRandom);
    assert.equal(RNG.mulberry32, seededRandom);
    const a = seededRandom(99);
    const b = RNG.seededRandom(99);
    for (let i = 0; i < 5; i++) assert.equal(a(), b());
    const r = seededRandom(3);
    for (let i = 0; i < 200; i++) {
      const s = seed32(r);
      assert.ok(Number.isInteger(s) && s >= 0 && s < 2 ** 32);
    }
    assert.equal(RNG.randInt(seededRandom(1), 5, 5), 5);
  });

  test('bands, practice floor, rounding and the timing rules', () => {
    const bands = { perfect: 2.7, good: 1.5 };
    assert.equal(bandGrade(1 + 1 + 0.7, bands), 'PERFECT', '2.7 is 2.7, not 2.6999…');
    assert.equal(bandGrade(2.69, bands), 'GOOD');
    assert.equal(bandGrade(1.5, bands), 'GOOD');
    assert.equal(bandGrade(1.49, bands), 'MISS');
    assert.equal(bandGrade(0, bands, { practice: true }), 'GOOD', 'a practice round never scores below GOOD');
    assert.equal(bandGrade(3, bands, { practice: true }), 'PERFECT');
    assert.equal(roundScore(0.1 + 0.2), 0.3);
    assert.deepEqual(scaleBands(bands, 1, 3), { perfect: 0.9, good: 0.5 });
    assert.equal(timingFault([0, 600, 1200], 3, { minGapMs: 600, maxInputs: 3, maxAt: 1200 }), null);
    assert.equal(timingFault([0, 600, 1200], 4, { maxInputs: 3 }), 'count');
    assert.equal(timingFault([-1, 600], 2, {}), 'time');
    assert.equal(timingFault([0, NaN], 2, {}), 'time');
    assert.equal(timingFault([0, Infinity], 2, {}), 'time');
    assert.equal(timingFault([0, '5'], 2, {}), 'time');
    assert.equal(timingFault([100, 100], 2, {}), 'gap', 'strictly increasing');
    assert.equal(timingFault([100, 50], 2, {}), 'gap');
    assert.equal(timingFault([0, 599], 2, { minGapMs: 600 }), 'gap');
    assert.equal(timingFault([0, 2000], 2, { maxAt: 1999 }), 'future');
    assert.equal(timingFault([], 0, { maxAt: -5 }), null, 'no inputs, nothing from the future');
    assert.deepEqual(worstGrade('early'), { ok: false, parts: [], marks: [], score: 0, grade: 'MISS', fault: 'early' });
  });
});

describe('gradeRound: the finish checks the server and the stage share', () => {
  const E = needle;
  const p = needle.gen(31337);
  const best = needle.ideal(p);
  const last = best.taps.at(-1);

  test('clean inputs get the engine\'s own grade', () => {
    assert.deepEqual(gradeRound(E, p, best, last + 50), E.grade(p, best));
    assert.deepEqual(gradeRound(pour, pour.gen(8), pour.ideal(pour.gen(8)), 9000), pour.grade(pour.gen(8), pour.ideal(pour.gen(8))));
    assert.deepEqual(gradeRound(E, p, undefined, 6000), E.grade(p, { taps: [] }), 'no inputs is no taps');
  });

  test('too soon, malformed, impossible timing or inputs from the future get the worst grade with the reason', () => {
    assert.deepEqual(gradeRound(E, p, best, E.floorMs(p) - 1), worstGrade('early'));
    assert.deepEqual(gradeRound(E, p, best, NaN), worstGrade('early'));
    assert.deepEqual(gradeRound(E, p, null, 6000), worstGrade('malformed'));
    assert.deepEqual(gradeRound(E, p, { taps: 'x' }, 6000), worstGrade('malformed'));
    assert.deepEqual(gradeRound(E, p, { taps: [0, 600, 1200, 1800] }, 6000), worstGrade('count'));
    assert.deepEqual(gradeRound(E, p, { taps: [0, 599] }, 6000), worstGrade('gap'));
    assert.deepEqual(gradeRound(E, p, { taps: [-3] }, 6000), worstGrade('time'));
    assert.equal(FUTURE_SLACK_MS, 400);
    assert.deepEqual(gradeRound(E, p, best, last - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.deepEqual(gradeRound(E, p, best, last - FUTURE_SLACK_MS), E.grade(p, best), 'the slack is inclusive');
    assert.deepEqual(gradeRound(E, p, best, last - 100, { slackMs: 0 }), worstGrade('future'));
    assert.deepEqual(gradeRound(stubEngine('sort'), {}, {}, 1000), worstGrade('engine'), 'an unbuilt engine grades nothing');
    assert.deepEqual(gradeRound(null, {}, {}, 1000), worstGrade('engine'));
  });
});

describe('NEEDLE', () => {
  test('the same seed draws the same round; params stay inside the plan', () => {
    assert.deepEqual(needle.gen(42), needle.gen(42));
    assert.notDeepEqual(needle.gen(42), needle.gen(43));
    const seen = new Set();
    for (let seed = 0; seed < 300; seed++) {
      const p = needle.gen(seed * 7919);
      assert.equal(p.stops.length, 3);
      assert.deepEqual(p.stops.map((s) => s.w), [90, 70, 50]);
      assert.deepEqual(p.stops.map((s) => s.p), [1100, 900, 750]);
      for (const s of p.stops) {
        assert.ok(s.c >= 250 && s.c <= 750, `centre ${s.c}`);
        assert.ok(s.ph >= 0 && s.ph < 1);
        seen.add(s.c);
      }
      assert.equal(p.limitMs, 6000);
      assert.equal(p.restartMs, 600);
      assert.equal(p.practice, false);
    }
    assert.ok(seen.size > 200, 'centres are spread out');
    const practice = needle.gen(42, { practice: true });
    assert.deepEqual(practice.stops.map((s) => s.w), [135, 105, 75], '1.5× bands');
    assert.deepEqual(practice.stops.map((s) => s.p), [1430, 1170, 975], '1.3× slower sweep');
    assert.deepEqual(practice.stops.map((s) => s.c), needle.gen(42).stops.map((s) => s.c), 'same centres');
    assert.equal(needle.gen(5, { stops: 1 }).stops.length, 1);
    assert.equal(needle.floorMs(needle.gen(1)), 1200);
    assert.equal(needle.limitMs(needle.gen(1)), 6000);
    assert.equal(needle.minGapMs, 600);
    assert.equal(needle.maxInputs, 3);
  });

  test('the needle sweeps 0..1000 and back once per sweep', () => {
    const stop = { c: 500, w: 90, p: 1000, ph: 0 };
    assert.equal(needleAt(stop, 0), 0);
    assert.equal(needleAt(stop, 250), 500);
    assert.equal(needleAt(stop, 500), 1000);
    assert.equal(needleAt(stop, 750), 500);
    assert.equal(needleAt(stop, 1000), 0);
    assert.equal(needleAt({ ...stop, ph: 0.25 }, 0), 500);
  });

  test('perfect: the ideal taps hit every centre', () => {
    for (let seed = 1; seed < 60; seed++) {
      const p = needle.gen(seed * 104729);
      const g = needle.grade(p, needle.ideal(p));
      assert.deepEqual(g.parts, [1, 1, 1], `seed ${seed}`);
      assert.equal(g.grade, 'PERFECT');
      assert.equal(g.score, 3);
      assert.deepEqual(g.marks, ['perfect', 'perfect', 'perfect']);
    }
  });

  test('edges: inside 35% of the band = 1, inside the band = 0.7, within 60 = 0.3, beyond = 0', () => {
    const p = needle.gen(777);
    const w = p.stops.map((s) => s.w);
    const at = (d) => needle.grade(p, tapsAt(p, d));
    assert.deepEqual(at(w.map((x) => 0.35 * x - 0.01)).parts, [1, 1, 1]);
    assert.deepEqual(at(w.map((x) => 0.35 * x + 0.5)).parts, [0.7, 0.7, 0.7]);
    assert.deepEqual(at(w.map((x) => x - 0.01)).parts, [0.7, 0.7, 0.7]);
    assert.deepEqual(at(w.map((x) => x + 0.5)).parts, [0.3, 0.3, 0.3]);
    assert.deepEqual(at(w.map((x) => x + 59.9)).parts, [0.3, 0.3, 0.3]);
    assert.deepEqual(at(w.map((x) => x + 60.5)).parts, [0, 0, 0]);
    assert.deepEqual(at(w.map((x) => x + 60.5)).marks, ['miss', 'miss', 'miss']);
    // grade bands: PERFECT ≥ 2.7, GOOD ≥ 1.5
    const mix = (a, b, c) => at([a, b, c].map((d, k) => d * w[k] + (d > 1 ? 30 : 0)));
    assert.equal(mix(0, 0, 0.9).score, 2.7);
    assert.equal(mix(0, 0, 0.9).grade, 'PERFECT');
    assert.equal(mix(0, 0.9, 0.9).grade, 'GOOD');
    assert.equal(mix(0.9, 0.9, 1.1).score, 1.7);
    assert.equal(mix(0.9, 0.9, 1.1).grade, 'GOOD');
    assert.equal(mix(0.9, 1.1, 1.1).score, 1.3);
    assert.equal(mix(0.9, 1.1, 1.1).grade, 'MISS');
  });

  test('missing and late taps score 0; a tap before GO or during the restart pause is malformed', () => {
    const p = needle.gen(31337);
    const ideal = needle.ideal(p).taps;
    assert.deepEqual(needle.grade(p, { taps: ideal.slice(0, 2) }).parts, [1, 1, 0]);
    assert.equal(needle.grade(p, { taps: [] }).grade, 'MISS');
    assert.equal(needle.grade(p, undefined).score, 0);
    assert.deepEqual(needle.grade(p, { taps: [ideal[0], ideal[1], 6001] }).parts, [1, 1, 0], 'after the 6 s limit');
    assert.equal(needle.grade(p, { taps: [-5] }).fault, 'gap');
    assert.equal(needle.grade(p, { taps: [ideal[0], ideal[0] + 599] }).fault, 'gap');
    assert.equal(needle.grade(p, { taps: [100, 800, 1500, 2200] }).fault, 'count');
    for (const bad of [null, 'taps', [1, 2], { taps: 'x' }, { taps: [1, 'x'] }, { taps: [1, NaN] }, { taps: [1, null] }, { taps: { 0: 1 } }]) {
      const g = needle.grade(p, bad);
      assert.equal(g.grade, 'MISS', JSON.stringify(bad));
      assert.equal(g.fault, 'malformed', JSON.stringify(bad));
    }
    assert.deepEqual(needle.sanitize({ taps: [1, 2], other: 5 }), { taps: [1, 2] });
    assert.deepEqual(needle.sanitize({}), { taps: [] });
    assert.deepEqual(needle.sanitize(undefined), { taps: [] });
    assert.deepEqual(needle.times({ taps: [3, 4] }), [3, 4]);
    assert.equal(needle.count({ taps: [3, 4] }), 2);
  });

  test('practice: wider bands catch what the normal round misses, and nothing scores below GOOD', () => {
    const normal = needle.gen(2024);
    const practice = needle.gen(2024, { practice: true });
    const d = normal.stops.map((s) => s.w + 20); // outside the normal band, inside the practice one
    assert.deepEqual(needle.grade(practice, tapsAt(practice, d)).parts, [0.7, 0.7, 0.7]);
    assert.deepEqual(needle.grade(normal, tapsAt(normal, d)).parts, [0.3, 0.3, 0.3]);
    assert.equal(needle.grade(practice, { taps: [] }).grade, 'GOOD');
    assert.equal(needle.grade(practice, needle.ideal(practice)).grade, 'PERFECT');
  });

  test('reduced motion: the same round sweeping 1.4× slower with a 1.4× longer limit, and PERFECT still in reach', () => {
    for (const practice of [false, true]) {
      const normal = needle.gen(2024, { practice });
      const slow = needle.gen(2024, { practice, reduced: true });
      assert.equal(normal.reduced, false);
      assert.equal(slow.reduced, true);
      assert.deepEqual(slow.stops.map((s) => s.p), NEEDLE.sweepMs.map((ms) => Math.round(ms * (practice ? 1.3 : 1) * 1.4)));
      assert.deepEqual(slow.stops.map(({ c, ph }) => [c, ph]), normal.stops.map(({ c, ph }) => [c, ph]), 'same centres and phases');
      slow.stops.forEach((s, k) => assert.ok(Math.abs(s.w - normal.stops[k].w / 1.4) < 0.01, 'bands 1.4× narrower'));
      assert.equal(slow.limitMs, 8400);
      assert.equal(needle.limitMs(slow), 8400);
    }
    assert.deepEqual(needle.gen(9, { reduced: true }).stops.map((s) => s.p), [1540, 1260, 1050]);
    for (let seed = 1; seed < 200; seed++) {
      const p = needle.gen(seed * 104729, { practice: seed % 2 === 0, reduced: true });
      const best = needle.ideal(p);
      assert.equal(needle.grade(p, best).grade, 'PERFECT', `seed ${seed}`);
      assert.ok(best.taps.at(-1) <= p.limitMs, `seed ${seed}: the ideal taps fit the limit`);
    }
  });
});

describe('NEEDLE: reduced motion is not a difficulty switch', () => {
  /** How long (ms) the needle of a stop stays within `half` units of the band centre on one pass. */
  const windowMs = (stop, half, track = 1000) => (2 * half * stop.p) / (2 * track);
  test('the perfect, good and close windows last as many ms with and without reduced motion', () => {
    for (const practice of [false, true]) {
      for (const seed of [1, 2024, 0xdeadbeef]) {
        const normal = needle.gen(seed, { practice });
        const slow = needle.gen(seed, { practice, reduced: true });
        assert.equal(needle.limitMs(slow), Math.round(needle.limitMs(normal) * 1.4), 'the limit stays 1.4× longer');
        normal.stops.forEach((n, k) => {
          const r = slow.stops[k];
          const pairs = {
            perfect: [n.w * NEEDLE.core, r.w * NEEDLE.core],
            good: [n.w, r.w],
            close: [n.w + closeOf(normal), r.w + closeOf(slow)]
          };
          for (const [name, [a, b]] of Object.entries(pairs)) {
            const ms = [windowMs(n, a), windowMs(r, b)];
            assert.ok(Math.abs(ms[0] - ms[1]) < 0.05, `stop ${k} ${name}: ${ms[0].toFixed(2)} vs ${ms[1].toFixed(2)} ms (practice ${practice})`);
          }
        });
      }
    }
  });

  test('the same timing error grades the same with and without reduced motion', () => {
    // A tap `err` ms after the needle crossed the centre on its way up, stop by stop.
    const tapsOff = (p, err) => {
      const taps = [];
      let from = 0;
      for (const stop of p.stops) {
        const one = needle.ideal({ ...p, stops: [stop] }).taps[0];
        const t = Math.max(from, Math.round(from + one + err));
        taps.push(t);
        from = t + p.restartMs;
      }
      return { taps };
    };
    let same = 0;
    let total = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const normal = needle.gen(seed * 7919);
      const slow = needle.gen(seed * 7919, { reduced: true });
      for (const err of [-40, -25, -12, -5, 0, 6, 14, 30, 45]) {
        const a = needle.grade(normal, tapsOff(normal, err));
        const b = needle.grade(slow, tapsOff(slow, err));
        total += 1;
        if (JSON.stringify(a.marks) === JSON.stringify(b.marks)) same += 1;
      }
    }
    // Whole-ms taps fall a hair either side of a window edge now and then; the marks agree all but a sliver of the time.
    assert.ok(same / total > 0.97, `${same} of ${total} agree`);
  });

  test('params without a close margin (dealt before it was there) score with the default', () => {
    const p = needle.gen(5);
    const old = { ...p };
    delete old.close;
    assert.equal(closeOf(old), NEEDLE.close);
    assert.deepEqual(needle.grade(old, needle.ideal(old)), needle.grade(p, needle.ideal(p)));
  });
});

describe('POUR', () => {
  test('the same seed pours the same bags; params stay inside the plan', () => {
    assert.deepEqual(pour.gen(42), pour.gen(42));
    assert.notDeepEqual(pour.gen(42), pour.gen(43));
    const grams = new Set();
    for (let seed = 0; seed < 300; seed++) {
      const p = pour.gen(seed * 7919);
      assert.equal(p.bags.length, 2);
      for (const b of p.bags) {
        assert.ok([3.5, 7, 14, 28].includes(b.g));
        assert.ok(b.hit >= 900 && b.hit <= 1600, `hit ${b.hit}`);
        assert.ok(b.drift >= 200 && b.drift <= 450, `drift ${b.drift}`);
        grams.add(b.g);
      }
      assert.deepEqual(p.tol, [0.015, 0.04, 0.08]);
      assert.equal(p.limitMs, 9000);
      assert.equal(p.gapMs, 500);
    }
    assert.equal(grams.size, 4);
    const practice = pour.gen(42, { practice: true });
    assert.deepEqual(practice.tol, [0.0225, 0.06, 0.12], '1.5× tolerances');
    assert.deepEqual(practice.bags.map((b) => b.hit), pour.gen(42).bags.map((b) => Math.round(b.hit * 1.3)), '1.3× slower fill');
    assert.equal(pour.floorMs(pour.gen(1)), 500);
    assert.equal(pour.limitMs(pour.gen(1)), 9000);
    assert.equal(pour.maxInputs, 2);
  });

  test('the fill is a·t^1.6 and reaches the target at the seeded time', () => {
    const bag = { g: 14, hit: 1200, drift: 300 };
    assert.equal(fillAt(bag, 1200), 14);
    assert.equal(fillAt(bag, 0), 0);
    assert.ok(Math.abs(fillAt(bag, 600) - 14 * 0.5 ** 1.6) < 1e-9);
  });

  test('perfect: the ideal holds land every bag on its target, drift included', () => {
    for (let seed = 1; seed < 60; seed++) {
      const p = pour.gen(seed * 104729);
      const g = pour.grade(p, pour.ideal(p));
      assert.deepEqual(g.parts, [1, 1], `seed ${seed}`);
      assert.equal(g.grade, 'PERFECT');
      assert.deepEqual(g.fills, p.bags.map((b) => b.g));
    }
  });

  test('edges: ≤1.5% = 1, ≤4% = 0.7, ≤8% = 0.3, beyond = 0, over the line = spilt', () => {
    const p = pour.gen(9001);
    const at = (e1, e2 = e1) => pour.grade(p, holdsAt(p, [e1, e2]));
    assert.deepEqual(at(0.014).parts, [1, 1]);
    assert.deepEqual(at(-0.014).parts, [1, 1]);
    assert.deepEqual(at(0.016).parts, [0.7, 0.7]);
    assert.deepEqual(at(-0.039).parts, [0.7, 0.7]);
    assert.deepEqual(at(0.041).parts, [0.3, 0.3]);
    assert.deepEqual(at(-0.079).parts, [0.3, 0.3]);
    assert.deepEqual(at(0.081).parts, [0, 0]);
    assert.deepEqual(at(0.081).marks, ['miss', 'miss']);
    assert.deepEqual(at(0.16).marks, ['spilt', 'spilt'], 'over the line');
    assert.deepEqual(at(-0.5).marks, ['miss', 'miss']);
    // grade bands: PERFECT ≥ 1.8, GOOD ≥ 1.0
    assert.equal(at(0, 0.02).grade, 'GOOD', '1.7');
    assert.equal(at(0, 0).grade, 'PERFECT');
    assert.equal(at(0.02, 0.05).score, 1);
    assert.equal(at(0.02, 0.05).grade, 'GOOD');
    assert.equal(at(0.05, 0.05).grade, 'MISS', '0.6');
    assert.equal(at(0, 0.5).grade, 'GOOD', 'one clean bag and one spilt one is 1.0');
  });

  test('missing bags score 0, a hold over the limit is released there, and impossible holds are malformed', () => {
    const p = pour.gen(4242);
    const ideal = pour.ideal(p).holds;
    assert.deepEqual(pour.grade(p, { holds: [ideal[0]] }).parts, [1, 0]);
    assert.equal(pour.grade(p, {}).score, 0);
    assert.deepEqual(pour.grade(p, { holds: [ideal[0], [9001, 9500]] }).parts, [1, 0], 'pressed after the limit');
    const held = pour.grade(p, { holds: [[8000, 20000]] });
    assert.equal(held.ok, true);
    assert.equal(held.fills[0], Math.round(fillAt(p.bags[0], 1000 + p.bags[0].drift) * 100) / 100, 'released at 9 s');
    assert.equal(pour.grade(p, { holds: [[500, 500]] }).fault, 'gap', 'released before (or as) it was pressed');
    assert.equal(pour.grade(p, { holds: [[-1, 500]] }).fault, 'gap');
    assert.equal(pour.grade(p, { holds: [[0, 800], [1299, 2000]] }).fault, 'gap', 'pressed before the next bag slid in');
    assert.equal(pour.grade(p, { holds: [[0, 800], [1300, 2000]] }).ok, true);
    assert.equal(pour.grade(p, { holds: [[0, 1], [600, 700], [1300, 1400]] }).fault, 'count');
    for (const bad of [null, [1], { holds: 'x' }, { holds: [[1]] }, { holds: [[1, 2, 3]] }, { holds: [[1, 'x']] }, { holds: [1, 2] }, { holds: [[1, Infinity]] }]) {
      assert.equal(pour.grade(p, bad).fault, 'malformed', JSON.stringify(bad));
    }
    assert.deepEqual(pour.times({ holds: [[1, 2], [3, 4]] }), [1, 2, 3, 4]);
    assert.equal(pour.count({ holds: [[1, 2], [3, 4]] }), 2);
  });

  test('practice: 1.5× tolerances, and nothing scores below GOOD', () => {
    const normal = pour.gen(77);
    const practice = pour.gen(77, { practice: true });
    assert.deepEqual(pour.grade(practice, holdsAt(practice, [0.05, -0.05])).parts, [0.7, 0.7]);
    assert.deepEqual(pour.grade(normal, holdsAt(normal, [0.05, -0.05])).parts, [0.3, 0.3]);
    assert.equal(pour.grade(practice, { holds: [] }).grade, 'GOOD');
    assert.equal(pour.grade(practice, pour.ideal(practice)).grade, 'PERFECT');
  });
});
