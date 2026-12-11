// The Getaway (docs/plays/chase.md, PLAN §3.4): the JUNCTION engine, the chase kind on the server (apply, then refund),
// and the copy and sounds of its client files.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import J, { JUNCTION, EXITS, CROSS_STREETS, openDirs, cornerAt, turnScore } from '../shared/play/junction.js';
import { engineFor, engineBuilt } from '../shared/play/index.js';
import { gradeRound } from '../shared/play/core.js';
import { seededRandom } from '../server/game/rng.js';
import { copyCheck } from '../server/game/copycheck.js';

const turn = (j, d, at) => ({ j, d, at });
/** A clean turn for every corner, `dt` after the earliest moment one counts. */
const cleanAt = (p, dt = 0) => ({ turns: p.junctions.map((c, j) => turn(j, openDirs(c)[0], c.reveal + p.earlyMs + dt)) });

describe('JUNCTION: the engine', () => {
  test('is built and registered, with the engine contract', () => {
    assert.equal(engineFor('junction'), J);
    assert.ok(engineBuilt('junction'));
    assert.equal(J.maxInputs, 3);
    assert.deepEqual(J.bands, { perfect: 3, good: 2 });
    assert.ok(Object.isFrozen(J) && Object.isFrozen(JUNCTION) && Object.isFrozen(EXITS));
  });

  test('the same seed deals the same chase; every corner stays inside the plan', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const p = J.gen(seed, {});
      assert.deepEqual(J.gen(seed, {}), p, `seed ${seed}`);
      assert.equal(p.junctions.length, 3);
      assert.equal(p.legMs, 2600);
      assert.equal(p.limitMs, 7800);
      assert.equal(p.lightMs, 350);
      assert.equal(p.wheel, null);
      let prevKinds = [];
      p.junctions.forEach((c, j) => {
        assert.equal(c.at, j * 2600);
        assert.ok(c.reveal >= c.at + 500 && c.reveal <= c.at + 1200, `reveal ${seed}/${j}`);
        assert.equal(c.window, [1000, 850, 700][j]);
        assert.equal(c.blocked.length, [1, 1, 2][j]);
        assert.ok(c.blocked.every((d) => ['L', 'U', 'R'].includes(d)));
        assert.deepEqual(c.exits.map((e) => e.d), ['L', 'U', 'R']);
        const kinds = c.exits.map((e) => e.kind);
        assert.equal(new Set(kinds).size, 3, 'three different exits');
        assert.ok(kinds.filter((k) => prevKinds.includes(k)).length <= 1, 'never the same three twice running');
        prevKinds = kinds;
        for (const e of c.exits) assert.ok(EXITS[e.kind].streets.includes(e.street));
        assert.match(c.sign, /^[A-Z][a-z]+ & [A-Z][a-z]+$/);
        assert.equal(c.hint, null);
        assert.ok(openDirs(c).length >= 1);
        // The window always closes before the next corner starts.
        assert.ok(c.reveal + c.window < (j + 1) * p.legMs);
      });
      const signs = p.junctions.map((c) => c.sign);
      assert.equal(new Set(signs.flatMap((x) => x.split(' & '))).size, 6, 'six different cross streets');
    }
  });

  test('perfect: a clean turn at every corner is a getaway', () => {
    const p = J.gen(11, {});
    const g = J.grade(p, J.ideal(p));
    assert.deepEqual({ ok: g.ok, parts: g.parts, marks: g.marks, clean: g.clean, grade: g.grade }, { ok: true, parts: [1, 1, 1], marks: ['clean', 'clean', 'clean'], clean: 3, grade: 'PERFECT' });
    assert.equal(gradeRound(J, p, J.ideal(p), p.limitMs).grade, 'PERFECT', 'the finish checks pass the ideal turns');
  });

  test('window edges: before the light + 150 ms crashes, inside the window is clean, after it crashes', () => {
    const p = J.gen(5, {});
    const c = p.junctions[0];
    const d = openDirs(c)[0];
    assert.deepEqual(turnScore(c, { d, at: c.reveal + 149 }), [0, 'early']);
    assert.deepEqual(turnScore(c, { d, at: c.reveal - 300 }), [0, 'early'], 'a guess before the light');
    assert.deepEqual(turnScore(c, { d, at: c.reveal + 150 }), [1, 'clean']);
    assert.deepEqual(turnScore(c, { d, at: c.reveal + c.window }), [1, 'clean']);
    assert.deepEqual(turnScore(c, { d, at: c.reveal + c.window + 1 }), [0, 'late']);
    assert.deepEqual(turnScore(c, { d: c.blocked[0], at: c.reveal + 300 }), [0, 'blocked'], 'into the lights');
    assert.deepEqual(turnScore(c, undefined), [0, 'hesitated']);
    // Two clean corners are a close call; one is boxed in.
    const ideal = J.ideal(p).turns;
    assert.equal(J.grade(p, { turns: [ideal[0], ideal[1]] }).grade, 'GOOD');
    assert.equal(J.grade(p, { turns: [ideal[0], { ...ideal[1], at: ideal[1].at - 1 }, ideal[2]] }).grade, 'GOOD');
    assert.equal(J.grade(p, { turns: [ideal[0]] }).grade, 'MISS');
    assert.deepEqual(J.grade(p, { turns: [] }).marks, ['hesitated', 'hesitated', 'hesitated']);
    assert.equal(J.grade(p, undefined).grade, 'MISS', 'no input at all');
  });

  test('malformed turns get the worst grade; the finish checks hold the floor and the count', () => {
    const p = J.gen(9, {});
    const c0 = p.junctions[0];
    const ok = { d: openDirs(c0)[0], at: c0.reveal + 200 };
    for (const bad of [
      { turns: [{ j: 0, d: 'D', at: 900 }] }, { turns: [{ j: 0, d: 'L', at: Number.NaN }] }, { turns: [{ ...ok, j: 1 }, { ...ok, j: 0 }] },
      { turns: [{ ...ok, j: 0 }, { ...ok, j: 0 }] }, { turns: [{ ...ok, j: 3 }] }, { turns: [{ ...ok, j: 0.5 }] }, { turns: 'LUR' }, [], 'L'
    ]) {
      const g = J.grade(p, bad);
      assert.equal(g.grade, 'MISS', JSON.stringify(bad));
      assert.equal(g.ok, false, JSON.stringify(bad));
    }
    assert.equal(J.grade(p, { turns: [0, 1, 2, 3].map((j) => ({ j, d: 'L', at: 100 * j })) }).fault, 'count');
    assert.deepEqual(J.sanitize({ turns: [{ j: 0, d: 'L', at: 5, extra: 1 }] }), { turns: [{ j: 0, d: 'L', at: 5 }] });
    // Finishing before the last corner has even started is too soon; a turn from the future is refused.
    const ideal = J.ideal(p);
    assert.equal(gradeRound(J, p, ideal, J.floorMs(p) - 1).fault, 'early');
    assert.equal(J.floorMs(p), p.junctions[2].at);
    assert.equal(gradeRound(J, p, ideal, ideal.turns[2].at - 1000).fault, 'future');
  });

  test('the tutorial: windows and the light 1.8× longer, longer corners, and never below a close call', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const p = J.gen(seed, { practice: true });
      assert.equal(p.practice, true);
      assert.equal(p.legMs, 3600);
      assert.equal(p.limitMs, 10800);
      assert.equal(p.lightMs, Math.round(350 * 1.8));
      p.junctions.forEach((c, j) => {
        assert.equal(c.at, j * 3600);
        assert.equal(c.window, Math.round([1000, 850, 700][j] * 1.8));
        assert.ok(c.reveal + c.window < (j + 1) * p.legMs);
      });
      assert.equal(J.grade(p, { turns: [] }).grade, 'GOOD');
      assert.equal(J.grade(p, J.ideal(p)).grade, 'PERFECT');
    }
  });

  test('a Wheelman widens every window by 200 ms and calls a turn 300 ms in, right 50% + skill/2 of the time', () => {
    const tally = (skill) => {
      let right = 0;
      let n = 0;
      for (let seed = 1; seed <= 500; seed++) {
        const p = J.gen(seed, { wheel: { name: 'Sal', skill, face: 4, gender: 'm' } });
        assert.deepEqual(p.wheel, { name: 'Sal', face: 4, gender: 'm' }, 'his skill is not shown');
        p.junctions.forEach((c, j) => {
          assert.equal(c.window, [1000, 850, 700][j] + 200);
          assert.equal(c.hint.at, c.at + 300);
          assert.ok(c.hint.at < c.reveal, 'he calls it before the light');
          n += 1;
          if (openDirs(c).includes(c.hint.d)) right += 1;
          else assert.ok(c.blocked.includes(c.hint.d));
        });
      }
      return right / n;
    };
    assert.equal(tally(100), 1);
    const half = tally(0);
    assert.ok(half > 0.45 && half < 0.55, `skill 0: ${half}`);
    const mid = tally(60);
    assert.ok(mid > 0.75 && mid < 0.85, `skill 60: ${mid}`);
    // A name that is too long is cut; junk is not a Wheelman.
    assert.equal(J.gen(1, { wheel: { name: 'x'.repeat(90), skill: 50 } }).wheel.name.length, 40);
    assert.equal(J.gen(1, { wheel: 'Sal' }).wheel, null);
  });

  test('the Police Scanner keeps the light up 100 ms longer per level (5 at most); reduced motion keeps the pace', () => {
    assert.equal(J.gen(3, { scanner: 2 }).lightMs, 550);
    assert.equal(J.gen(3, { scanner: 5 }).lightMs, 850);
    assert.equal(J.gen(3, { scanner: 40 }).lightMs, 850);
    assert.equal(J.gen(3, { scanner: -2 }).lightMs, 350);
    const a = J.gen(3, {});
    const b = J.gen(3, { reduced: true });
    assert.equal(b.reduced, true);
    assert.deepEqual({ ...b, reduced: false }, a, 'the same corners and the same timing');
  });

  test('cornerAt follows the clock through the corners', () => {
    const p = J.gen(2, {});
    assert.equal(cornerAt(p, -50), 0);
    assert.equal(cornerAt(p, 2599), 0);
    assert.equal(cornerAt(p, 2600), 1);
    assert.equal(cornerAt(p, 99_999), 2);
  });

  test('its street names and signs are clean copy', () => {
    copyCheck('junction exits', Object.values(EXITS).flatMap((e) => [e.name, ...e.streets]));
    copyCheck('junction cross streets', CROSS_STREETS);
    copyCheck('junction signs', Array.from({ length: 50 }, (_, i) => J.gen(i + 1, {}).junctions.map((c) => c.sign)).flat());
    // Port Carmine's own streets: no real police department, nobody on foot.
    for (const s of [...CROSS_STREETS, ...Object.values(EXITS).flatMap((e) => e.streets)]) {
      assert.doesNotMatch(s, /\b(NYPD|LAPD|police|precinct|pedestrian)\b/i, s);
    }
  });
});
