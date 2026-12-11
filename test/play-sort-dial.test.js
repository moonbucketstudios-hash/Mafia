// SORT and DIAL (shared/play/sort.js, dial.js, decks.js; docs/plays/work.md): the same seed deals the same round; the
// graders are deterministic; early (< 180 ms), late, duplicate and out-of-order calls are wrong; perfect, good and miss
// rounds, practice and reduced motion, malformed inputs and the generic timing rules; the dev drill plays both; and
// every string a deck shows passes the copy check, the Door's Nightlife rules included (no worker is ever a card).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { engineFor, engineBuilt, ENGINES } from '../shared/play/index.js';
import { gradeRound, worstGrade, FUTURE_SLACK_MS } from '../shared/play/core.js';
import sort, { SORT, truthOf, deckOf, nextShow, callScore } from '../shared/play/sort.js';
import dial, { DIAL, wrapNumber, dialDist, numberAt, angleOf, setScore, cueAt, liftSets } from '../shared/play/dial.js';
import { SORT_DECKS, DECK_IDS, DIAL_LOOK, SORT_CALLS, SORT_LOOKS, DIAL_LOOKS, cardLine } from '../shared/play/decks.js';
import { copyCheck, copyErrors } from '../server/game/copycheck.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { PLAY } from '../server/game/play.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, T0 } from './helpers.js';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const throwsGame = (fn, re, code) => assert.throws(fn, (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code));
const flip = (d) => (d === 'in' ? 'out' : 'in');

/** Calls on a round, one per card, each `after[i]` ms after its card shows (null: let it burn out), right unless `wrong[i]`. */
function callsAt(params, after, wrong = []) {
  const calls = [];
  let at = 0;
  params.cards.forEach((card, i) => {
    if (after[i] == null) {
      at = nextShow(params, at);
      return;
    }
    const t = at + after[i];
    calls.push({ i, d: wrong[i] ? flip(truthOf(card)) : truthOf(card), at: t });
    at = nextShow(params, at, t);
  });
  return { calls };
}
const lastAt = (inputs) => (inputs.calls ?? inputs.stops).reduce((m, c) => Math.max(m, c.at), 0);

describe('SORT: the deal', () => {
  test('is built, keeps the engine interface, and lists its decks', () => {
    assert.equal(engineFor('sort'), sort);
    assert.ok(engineBuilt('sort') && !sort.stub);
    assert.equal(ENGINES.sort, sort);
    assert.deepEqual([...sort.decks], ['crates', 'door']);
    assert.deepEqual(sort.bands, { perfect: 6, good: 4 });
    assert.equal(sort.minGapMs, 250);
    assert.equal(sort.maxInputs, 6);
  });

  test('the same seed deals the same six cards from the deck asked for', () => {
    for (const deck of DECK_IDS) {
      for (let seed = 1; seed < 200; seed++) {
        const p = sort.gen(seed, { deck });
        assert.deepEqual(p, sort.gen(seed, { deck }));
        assert.equal(p.deck, deck);
        assert.equal(p.art, deck, 'the stage picks the deck\'s look by params.art');
        assert.equal(p.cards.length, 6);
        assert.deepEqual([p.windowMs, p.gapMs, p.earlyMs, p.limitMs], [1300, 250, 180, 6 * 1300 + 5 * 250]);
        const outs = p.cards.filter((c) => c.t).length;
        assert.ok(outs >= 2 && outs <= 4, `${deck} ${seed}: ${outs} to turn away`);
        const D = SORT_DECKS[deck];
        const seen = new Set();
        for (const card of p.cards) {
          assert.ok(card.t === '' || Object.hasOwn(D.tells, card.t), card.t);
          const lines = card.t ? D.tells[card.t].lines : D.good;
          assert.ok(Number.isInteger(card.c) && card.c >= 0 && card.c < lines.length);
          assert.ok(!seen.has(lines[card.c]), 'no line twice in a round');
          seen.add(lines[card.c]);
          assert.ok(Number.isInteger(card.s) && card.s > 0 && card.s < 2 ** 31);
          if (deck === 'crates') assert.ok(D.items.includes(card.k));
          else assert.equal(card.k, undefined);
        }
        const tells = p.cards.filter((c) => c.t).map((c) => c.t);
        if (tells.length <= Object.keys(D.tells).length) assert.equal(new Set(tells).size, tells.length, 'every tell before any repeats');
      }
    }
    assert.equal(sort.gen(5).deck, 'crates', 'crates by default');
    assert.equal(sort.gen(5, { deck: 'nope' }).deck, 'crates');
    assert.equal(sort.gen(5, { deck: 'constructor' }).deck, 'crates');
    assert.equal(deckOf({ deck: 'door' }), SORT_DECKS.door);
    assert.equal(deckOf({}), SORT_DECKS.crates);
    assert.equal(sort.gen(5, { cards: 3 }).cards.length, 3);
    assert.equal(sort.gen(5, { cards: 3 }).limitMs, 3 * 1300 + 2 * 250);
    assert.equal(sort.gen(5, { cards: 1 }).cards.filter((c) => c.t).length, 0);
  });

  test('practice keeps every card up 1.5× as long; reduced motion deals the very same round', () => {
    const p = sort.gen(77, { deck: 'door' });
    const pr = sort.gen(77, { deck: 'door', practice: true });
    assert.equal(pr.practice, true);
    assert.equal(pr.windowMs, 1950);
    assert.equal(pr.limitMs, 6 * 1950 + 5 * 250);
    assert.deepEqual(pr.cards, p.cards, 'the same cards');
    const rd = sort.gen(77, { deck: 'door', reduced: true });
    assert.equal(rd.reduced, true);
    assert.deepEqual({ ...rd, reduced: false }, p, 'only the look changes: the game sets the pace, not the art');
    assert.equal(sort.gen(77, { reduced: 'yes' }).reduced, true, 'gen takes any truthy flag; the route only ever passes true');
  });
});

describe('SORT: the grade', () => {
  const p = sort.gen(4242, { deck: 'crates' });

  test('six right is PERFECT, four or five GOOD, fewer a MISS; the ideal calls are PERFECT', () => {
    const best = sort.ideal(p);
    const g = sort.grade(p, best);
    assert.deepEqual([g.grade, g.score, g.parts, g.marks], ['PERFECT', 6, [1, 1, 1, 1, 1, 1], Array(6).fill('right')]);
    assert.deepEqual(gradeRound(sort, p, best, lastAt(best) + 30), g);
    const after = [300, 400, 500, 600, 700, 800];
    assert.equal(sort.grade(p, callsAt(p, after)).grade, 'PERFECT');
    assert.equal(sort.grade(p, callsAt(p, after, [true])).grade, 'GOOD');
    assert.equal(sort.grade(p, callsAt(p, after, [true, false, true])).grade, 'GOOD');
    const three = sort.grade(p, callsAt(p, after, [true, true, true]));
    assert.deepEqual([three.grade, three.score], ['MISS', 3]);
    assert.deepEqual(three.marks, ['wrong', 'wrong', 'wrong', 'right', 'right', 'right']);
    assert.deepEqual(sort.grade(p, { calls: [] }).marks, Array(6).fill('slow'));
    assert.equal(sort.grade(p, undefined).grade, 'MISS');
  });

  test('a call sooner than 180 ms after its card shows is wrong, even the right way', () => {
    const early = sort.grade(p, callsAt(p, [179, 300, 300, 300, 300, 300]));
    assert.deepEqual([early.marks[0], early.parts[0], early.grade], ['early', 0, 'GOOD']);
    assert.equal(sort.grade(p, callsAt(p, [180, 300, 300, 300, 300, 300])).marks[0], 'right', 'the floor is inclusive');
    assert.equal(sort.grade(p, callsAt(p, [0, 0, 0, 0, 0, 0])).score, 0, 'all at the very moment each card shows: all early');
  });

  test('a late call is wrong: a card burns out after its window, and the late call wins nothing', () => {
    // A call right at the end of the window still counts; a millisecond later the card is gone.
    assert.equal(sort.grade(p, callsAt(p, [1300])).marks[0], 'right');
    const slow = sort.grade(p, callsAt(p, [null, 300, 300, 300, 300, 300]));
    assert.deepEqual([slow.marks[0], slow.parts[0], slow.shown[1]], ['slow', 0, 1300 + 250]);
    // Card 0's call 1 ms after its window lands in the beat before card 1: no honest stage sends it.
    assert.deepEqual(sort.grade(p, { calls: [{ i: 0, d: truthOf(p.cards[0]), at: 1301 }] }), worstGrade('gap'));
    // Late enough to land on card 1: it names card 0, so card 1 is wrong too.
    const onNext = sort.grade(p, { calls: [{ i: 0, d: truthOf(p.cards[0]), at: 1550 + 400 }] });
    assert.deepEqual(onNext.marks.slice(0, 2), ['slow', 'order']);
    // After the last card is gone, a call changes nothing.
    const done = callsAt(p, [null, null, null, null, null, null]);
    done.calls.push({ i: 5, d: truthOf(p.cards[5]), at: p.limitMs + 1 });
    assert.deepEqual(sort.grade(p, done).marks, Array(6).fill('slow'));
  });

  test('a duplicate or out-of-order call is wrong, whichever way it goes', () => {
    const d0 = truthOf(p.cards[0]);
    // Card 0 twice: the second call comes while card 1 is up, and names card 0.
    const dup = sort.grade(p, { calls: [{ i: 0, d: d0, at: 300 }, { i: 0, d: flip(d0), at: 300 + 250 + 300 }] });
    assert.deepEqual(dup.marks.slice(0, 2), ['right', 'order']);
    // Card 1 called while card 0 is up: card 0 is wrong, and card 1 (when it shows) has no call.
    const ahead = sort.grade(p, { calls: [{ i: 1, d: truthOf(p.cards[1]), at: 300 }] });
    assert.deepEqual(ahead.marks.slice(0, 2), ['order', 'slow']);
    // Hedging both ways on one card never scores it.
    const hedge = sort.grade(p, { calls: [{ i: 0, d: 'in', at: 300 }, { i: 0, d: 'out', at: 600 }] });
    assert.equal(hedge.parts[1], 0);
    assert.ok(hedge.score <= 1);
    // Out of order in time is a timing fault for the whole round.
    assert.deepEqual(gradeRound(sort, p, { calls: [{ i: 0, d: d0, at: 900 }, { i: 1, d: 'in', at: 400 }] }, 5000), worstGrade('gap'));
  });

  test('the grader is deterministic: the same params and calls always grade the same', () => {
    const rng = seededRandom(5);
    for (let r = 0; r < 300; r++) {
      const seed = Math.floor(rng() * 2 ** 31);
      const opts = { deck: DECK_IDS[r % 2], practice: r % 7 === 0 };
      const params = sort.gen(seed, opts);
      const calls = [];
      let at = 0;
      for (let i = 0; i < 6; i++) {
        at += Math.floor(rng() * 1600);
        if (rng() < 0.85) calls.push({ i: rng() < 0.9 ? i : Math.floor(rng() * 6), d: rng() < 0.5 ? 'in' : 'out', at });
      }
      const a = sort.grade(params, { calls });
      assert.deepEqual(sort.grade(params, { calls: calls.map((c) => ({ ...c })) }), a);
      assert.deepEqual(sort.grade(sort.gen(seed, opts), { calls }), a, 'the same seed, the same grade');
      if (a.ok) {
        assert.equal(a.parts.length, 6);
        assert.equal(a.score, a.parts.reduce((x, y) => x + y, 0));
        assert.ok(['PERFECT', 'GOOD', 'MISS'].includes(a.grade));
        if (params.practice) assert.notEqual(a.grade, 'MISS', 'a practice round never grades below GOOD');
      } else assert.equal(a.fault, 'gap');
    }
  });

  test('the stage\'s helpers are the grade\'s own rules', () => {
    const c = { i: 2, d: truthOf(p.cards[2]), at: 1000 };
    assert.deepEqual(callScore(p, 2, 850, c), [0, 'early']);
    assert.deepEqual(callScore(p, 2, 700, c), [1, 'right']);
    assert.deepEqual(callScore(p, 2, 700, { ...c, d: flip(c.d) }), [0, 'wrong']);
    assert.deepEqual(callScore(p, 3, 700, c), [0, 'order']);
    assert.equal(nextShow(p, 450, 900), 1150);
    assert.equal(nextShow(p, 450), 450 + 1300 + 250);
    assert.equal(truthOf({ t: '' }), 'in');
    assert.equal(truthOf({ t: 'rust' }), 'out');
  });

  test('malformed inputs, too many calls, impossible timing and inputs from the future get the worst grade', () => {
    for (const bad of [null, [], 'x', 5, { calls: 'x' }, { calls: [{ i: 0, d: 'left', at: 300 }] }, { calls: [{ i: 0.5, d: 'in', at: 300 }] },
      { calls: [{ i: -1, d: 'in', at: 300 }] }, { calls: [{ i: 0, d: 'in', at: NaN }] }, { calls: [{ i: 0, d: 'in' }] }, { calls: [[0, 'in', 300]] },
      { calls: [{ i: '0', d: 'in', at: 300 }] }, { calls: Array(301).fill({ i: 0, d: 'in', at: 1 }) }]) {
      assert.deepEqual(sort.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad)?.slice(0, 60));
      assert.deepEqual(gradeRound(sort, p, bad, 9000), worstGrade('malformed'));
    }
    assert.deepEqual(sort.sanitize(undefined), { calls: [] });
    assert.deepEqual(sort.sanitize({ calls: [{ i: 1, d: 'out', at: 5, w: 3 }] }), { calls: [{ i: 1, d: 'out', at: 5 }] }, 'shape only, extra keys dropped');
    const seven = { calls: Array.from({ length: 7 }, (_, k) => ({ i: k, d: 'in', at: 300 + k * 450 })) };
    assert.deepEqual(sort.grade(p, seven), worstGrade('count'));
    assert.deepEqual(gradeRound(sort, p, seven, 9000), worstGrade('count'));
    // the generic rules: calls at least one beat apart, nothing sooner than the floor, nothing from the future
    assert.deepEqual(gradeRound(sort, p, { calls: [{ i: 0, d: 'in', at: 300 }, { i: 1, d: 'in', at: 549 }] }, 9000), worstGrade('gap'));
    assert.deepEqual(gradeRound(sort, p, { calls: [{ i: 0, d: 'in', at: -1 }] }, 9000), worstGrade('time'));
    assert.equal(sort.floorMs(p), 5 * 250);
    const best = sort.ideal(p);
    assert.deepEqual(gradeRound(sort, p, best, sort.floorMs(p) - 1), worstGrade('early'));
    assert.deepEqual(gradeRound(sort, p, best, lastAt(best) - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.equal(gradeRound(sort, p, best, lastAt(best) - FUTURE_SLACK_MS).grade, 'PERFECT');
    assert.equal(sort.limitMs(p), p.limitMs);
    assert.deepEqual(sort.times(sort.sanitize(best)), best.calls.map((c) => c.at));
    assert.equal(sort.count(sort.sanitize(best)), 6);
  });

  test('practice: never below GOOD, and its longer windows count', () => {
    const pr = sort.gen(4242, { practice: true });
    assert.equal(sort.grade(pr, { calls: [] }).grade, 'GOOD');
    assert.equal(sort.grade(pr, callsAt(pr, [1900, 1900, 1900, 1900, 1900, 1900])).grade, 'PERFECT', 'a 1.9 s call is in time');
    assert.equal(sort.grade(p, callsAt(p, [1290, 1290, 1290, 1290, 1290, 1290])).grade, 'PERFECT');
    assert.equal(gradeRound(sort, pr, sort.ideal(pr), 9000).grade, 'PERFECT');
  });
});

describe('DIAL', () => {
  test('is built and keeps the engine interface', () => {
    assert.equal(engineFor('dial'), dial);
    assert.ok(engineBuilt('dial') && !dial.stub);
    assert.deepEqual(dial.bands, { perfect: 2.7, good: 1.5 });
    assert.equal(dial.minGapMs, 600);
    assert.equal(dial.maxInputs, 3);
  });

  test('the same seed gives the same three numbers, each a real turn from the one before', () => {
    for (let seed = 1; seed < 400; seed++) {
      const p = dial.gen(seed);
      assert.deepEqual(p, dial.gen(seed));
      assert.deepEqual([p.numbers, p.step, p.limitMs, p.setGapMs, p.near], [40, 9, 10000, 600, 1]);
      assert.deepEqual(p.tol, [0, 1, 2]);
      assert.ok(Number.isInteger(p.start) && p.start >= 0 && p.start < 40);
      assert.equal(p.targets.length, 3);
      let prev = p.start;
      for (const n of p.targets) {
        assert.ok(Number.isInteger(n) && n >= 0 && n < 40);
        const d = dialDist(prev, n);
        assert.ok(d >= 8 && d <= 20, `${seed}: ${prev} → ${n} is ${d}`);
        prev = n;
      }
    }
    assert.equal(dial.gen(3, { sets: 1 }).targets.length, 1);
  });

  test('practice: every band a number wider and 1.3× the time; reduced motion deals the very same round', () => {
    const p = dial.gen(99);
    const pr = dial.gen(99, { practice: true });
    assert.deepEqual(pr.targets, p.targets);
    assert.deepEqual(pr.tol, [1, 2, 3]);
    assert.equal(pr.limitMs, 13000);
    assert.equal(pr.practice, true);
    assert.deepEqual({ ...dial.gen(99, { reduced: true }), reduced: false }, p, 'the player turns the dial: nothing to slow down');
    assert.equal(dial.grade(pr, { stops: [] }).grade, 'GOOD', 'a practice round never grades below GOOD');
    const [t0, t1, t2] = pr.targets;
    assert.deepEqual(dial.grade(pr, { stops: [{ n: t0 + 1 > 39 ? t0 - 1 : t0 + 1, at: 700 }, { n: t1, at: 1400 }, { n: t2, at: 2100 }] }).parts, [1, 1, 1]);
  });

  test('dead on is 1.0, one off 0.7, two off 0.3, further 0; the short way round the dial', () => {
    const p = { ...dial.gen(1), targets: [0, 20, 39] };
    const g = (ns) => dial.grade(p, { stops: ns.map((n, k) => ({ n, at: (k + 1) * 700 })) });
    assert.deepEqual(g([0, 20, 39]).parts, [1, 1, 1]);
    assert.deepEqual(g([39, 21, 1]).parts, [0.7, 0.7, 0.3], 'one off either side, two off across zero');
    assert.deepEqual(g([39, 21, 1]).off, [-1, 1, 2]);
    assert.deepEqual(g([38, 23, 35]).parts, [0.3, 0, 0]);
    assert.deepEqual(g([38, 23, 35]).marks, ['close', 'miss', 'miss']);
    assert.equal(g([0, 20, 38]).grade, 'PERFECT', '1 + 1 + 0.7 = 2.7');
    assert.equal(g([0, 21, 38]).grade, 'GOOD', '2.0');
    assert.equal(g([0, 23, 1]).grade, 'MISS', '1.3');
    assert.equal(g([1, 21, 1]).grade, 'GOOD', '0.7 + 0.7 + 0.3 = 1.7');
    assert.equal(g([1, 21, 2]).grade, 'MISS', '0.7 + 0.7 + 0 = 1.4');
    assert.deepEqual(dial.grade(p, { stops: [{ n: 0, at: 700 }] }).marks, ['perfect', 'miss', 'miss'], 'numbers never set score 0');
    assert.deepEqual(dial.grade(p, { stops: [{ n: 0, at: 700 }, { n: 20, at: 10001 }] }).parts, [1, 0, 0], 'a set after the limit scores 0');
    assert.deepEqual(dial.grade(p, { stops: [{ n: 0, at: 700 }, { n: 20, at: 10000 }] }).parts, [1, 1, 0], 'the limit itself counts');
  });

  test('the cues and the dial\'s reading come from the same numbers the grade uses', () => {
    const p = { ...dial.gen(1), targets: [12, 30, 5] };
    assert.equal(cueAt(p, 0, 12), 'on');
    assert.equal(cueAt(p, 0, 11), 'near');
    assert.equal(cueAt(p, 0, 13), 'near');
    assert.equal(cueAt(p, 0, 14), null);
    assert.equal(cueAt(p, 3, 5), null, 'no fourth number');
    assert.deepEqual(setScore(p, 1, 31), [0.7, 'good']);
    for (let n = 0; n < 40; n++) {
      assert.equal(numberAt(angleOf(n)), n);
      assert.equal(numberAt(angleOf(n) + 4.4), n, 'within half a number the reading holds');
      assert.equal(numberAt(angleOf(n) - 360), n, 'a full turn is the same number');
    }
    assert.equal(numberAt(-90), 10, 'turned a quarter anticlockwise, 10 is up');
    assert.equal(numberAt(90), 30);
    assert.equal(wrapNumber(-1), 39);
    assert.equal(wrapNumber(41), 1);
    assert.equal(dialDist(39, 1), 2);
    assert.equal(dialDist(0, 20), 20);
  });

  test('a lift sets a number only within its last band: further off it is the thumb taking a new grip', () => {
    const p = { ...dial.gen(1), targets: [12, 30, 5] };
    assert.deepEqual([10, 11, 12, 13, 14].map((n) => liftSets(p, 0, n)), [true, true, true, true, true]);
    assert.equal(liftSets(p, 0, 15), false, 'three off: a re-grip, nothing is set');
    assert.equal(liftSets(p, 0, 30), false);
    assert.equal(liftSets(p, 2, 3), true);
    assert.equal(liftSets(p, 2, 39), false, 'the short way round: six off');
    assert.equal(liftSets(p, 3, 5), false, 'no fourth number');
    const practice = dial.gen(1, { practice: true });
    const t = practice.targets[0];
    assert.equal(liftSets(practice, 0, wrapNumber(t + 3)), true, 'practice: every band a number wider, the lift too');
    assert.equal(liftSets(practice, 0, wrapNumber(t + 4)), false);
    // the stage asks the same rule before it sets on a lift
    assert.match(src('public/js/play/engines/dial.js'), /p\.turned && liftSets\(params, k\(\), reading\)/);
  });

  test('the ideal sets are PERFECT; set gaps, counts, bad numbers and the future break the round', () => {
    const p = dial.gen(31337);
    const best = dial.ideal(p);
    assert.equal(dial.grade(p, best).grade, 'PERFECT');
    assert.deepEqual(gradeRound(dial, p, best, lastAt(best) + 20), dial.grade(p, best));
    assert.equal(dial.floorMs(p), 1200);
    assert.deepEqual(gradeRound(dial, p, best, 1199), worstGrade('early'));
    assert.deepEqual(gradeRound(dial, p, { stops: [{ n: 1, at: 700 }, { n: 2, at: 1299 }] }, 5000), worstGrade('gap'), 'sets 600 ms apart at least');
    assert.deepEqual(gradeRound(dial, p, { stops: [{ n: 1, at: 700 }, { n: 2, at: 1300 }] }, 5000).ok, true);
    const four = { stops: [1, 2, 3, 4].map((n, k) => ({ n, at: 700 * (k + 1) })) };
    assert.deepEqual(dial.grade(p, four), worstGrade('count'));
    assert.deepEqual(gradeRound(dial, p, four, 5000), worstGrade('count'));
    for (const bad of [null, [], { stops: 'x' }, { stops: [{ n: 40, at: 700 }] }, { stops: [{ n: -1, at: 700 }] }, { stops: [{ n: 1.5, at: 700 }] },
      { stops: [{ n: '3', at: 700 }] }, { stops: [{ n: 3, at: Infinity }] }, { stops: [{ n: 3 }] }, { stops: [[3, 700]] }]) {
      assert.deepEqual(dial.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad));
      assert.deepEqual(gradeRound(dial, p, bad, 5000), worstGrade('malformed'));
    }
    assert.deepEqual(dial.sanitize(undefined), { stops: [] });
    assert.deepEqual(dial.grade(p, undefined).parts, [0, 0, 0]);
    assert.deepEqual(gradeRound(dial, p, best, lastAt(best) - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.deepEqual(dial.times(dial.sanitize(best)), best.stops.map((s) => s.at));
    assert.equal(dial.count(dial.sanitize(best)), 3);
    assert.equal(dial.limitMs(p), 10000);
  });

  test('the grader is deterministic', () => {
    const rng = seededRandom(17);
    for (let r = 0; r < 300; r++) {
      const p = dial.gen(Math.floor(rng() * 2 ** 31), { practice: r % 5 === 0 });
      const stops = [];
      let at = 0;
      for (let k = 0; k < 3; k++) {
        at += 600 + Math.floor(rng() * 3000);
        if (rng() < 0.9) stops.push({ n: Math.floor(rng() * 40), at });
      }
      const a = dial.grade(p, { stops });
      assert.deepEqual(dial.grade(p, { stops: stops.map((s) => ({ ...s })) }), a);
      assert.equal(a.score, Math.round(a.parts.reduce((x, y) => x + y, 0) * 1000) / 1000);
    }
  });
});

describe('the dev drill plays SORT and DIAL', () => {
  const start = (ref, extra = {}) => E.startPlay(newState(), T0, seededRandom(3), { kind: 'drill', ref, dev: true, ...extra });
  const finish = (out, inputs, at) => E.finishPlay(out.state, at, seededRandom(1), { id: out.result.play.id, inputs }).result.report;

  test('a start on either deck and a practice round; the ideal finish is PERFECT and changes nothing else', () => {
    for (const [ref, deck, practice] of [['sort', 'crates', false], ['sort:door', 'door', false], ['sort:crates', 'crates', false],
      ['sort:door:practice', 'door', true], ['sort:practice:door', 'door', true], ['sort:practice', 'crates', true]]) {
      const out = start(ref);
      const { play } = out.result;
      assert.equal(play.engine, 'sort', ref);
      assert.equal(play.params.deck, deck, ref);
      assert.equal(play.params.practice, practice, ref);
      assert.equal(play.deadline - play.goAt, play.params.limitMs);
      assert.equal(out.state.plays.seen.sort, undefined);
      const best = sort.ideal(play.params);
      const report = finish(out, best, play.goAt + lastAt(best) + 200);
      assert.deepEqual([report.grade, report.score, report.marks.length], ['PERFECT', 6, 6], ref);
    }
    for (const ref of ['dial', 'dial:practice']) {
      const out = start(ref);
      const { play } = out.result;
      assert.equal(play.engine, 'dial');
      assert.equal(play.params.practice, ref.endsWith('practice'));
      const best = dial.ideal(play.params);
      assert.equal(finish(out, best, play.goAt + lastAt(best) + 200).grade, 'PERFECT');
    }
    const slow = start('sort:door', { reduced: true }).result.play;
    assert.equal(slow.params.reduced, true);
    assert.equal(slow.params.windowMs, 1300, 'reduced motion never stretches the windows');
    assert.equal(start('dial', { reduced: true }).result.play.params.reduced, true);
  });

  test('a bad ref is refused with the list of built engines', () => {
    for (const ref of ['sort:door:door', 'sort:door:crates', 'sort:dial', 'dial:door', 'dial:practice:practice', 'sort:', 'sort:Door']) {
      throwsGame(() => start(ref), /Drill on a built engine: needle, pour, sort .* or dial/, 'bad_ref');
    }
    assert.equal(PLAY.countdownMs, start('dial').result.play.goAt - T0);
  });
});

describe('SORT and DIAL copy', () => {
  test('every string a deck or the dial shows passes the copy check; the Door runs the Nightlife rules', () => {
    const { door, ...rest } = SORT_DECKS;
    const copy = (D) => ({ title: D.title, kicker: D.kicker, hint: D.hint, unit: D.unit, yes: D.yes, no: D.no, stampIn: D.stampIn, stampOut: D.stampOut,
      words: D.words, good: D.good, tells: Object.fromEntries(Object.entries(D.tells).map(([k, t]) => [k, { label: t.label, lines: t.lines }])) });
    for (const D of Object.values(SORT_DECKS)) assert.ok(Object.keys(D.words).length >= 3, `${D.id}: the words on its art are copy too`);
    for (const [id, D] of Object.entries(rest)) assert.ok(copyCheck(`sort.${id}`, copy(D), { max: 60 }));
    assert.ok(copyCheck('sort.door', copy(door), { max: 60, nightlife: true }));
    assert.ok(copyCheck('dial', { ...DIAL_LOOK }, { max: 60 }));
    assert.ok(copyCheck('sort.calls', SORT_CALLS, { max: 20 }));
    assert.ok(copyCheck('looks', { SORT_LOOKS, DIAL_LOOKS }, { max: 80 }));
    // The rules bite: a worker card, an age word or the racket's id would fail.
    assert.ok(copyErrors('x', 'The new dancer at the bar. In.', { nightlife: true }).length);
    assert.ok(copyErrors('x', 'Young and fresh. In.', { nightlife: true }).length);
    assert.ok(copyErrors('x', 'Vice squad. Out.').length);
  });

  test('the Door: only men at the door, guests in and the four kinds of trouble out; no woman who works there is a card', () => {
    const door = SORT_DECKS.door;
    assert.equal(door.nightlife, true);
    assert.equal(door.kicker, 'Nightlife');
    assert.deepEqual(Object.keys(door.tells), ['badge', 'camera', 'rose', 'list'], 'the cop, the Herald, the Vescari spotter, Roxie\'s list');
    const lines = [...door.good, ...Object.values(door.tells).flatMap((t) => t.lines)];
    for (const line of lines) {
      assert.doesNotMatch(line, /\b(she|her|hers|herself|woman|women|lady|ladies|girl|girls|dancer|hostess|escort)\b/i, line);
    }
    assert.ok(door.good.every((l) => /\bIn\.$/.test(l)), 'a guest card says In');
    assert.ok(Object.values(door.tells).every((t) => t.lines.every((l) => !/\bIn\.$/.test(l))), 'trouble never says In');
    const crates = SORT_DECKS.crates;
    assert.ok(crates.good.every((l) => /\bLoad\.$/.test(l)));
    assert.ok(Object.values(crates.tells).every((t) => t.lines.every((l) => /\bback\.$/i.test(l))));
    // A card's line ends on its verdict only on a practice round: after that the read is the art and the words.
    for (const D of [door, crates]) {
      const cards = [...D.good.map((_, c) => ({ t: '', c })), ...Object.entries(D.tells).flatMap(([t, tell]) => tell.lines.map((_, c) => ({ t, c })))];
      for (const card of cards) {
        const full = D.tells[card.t]?.lines[card.c] ?? D.good[card.c];
        assert.equal(cardLine(D, card, { practice: true }), full);
        const line = cardLine(D, card);
        assert.ok(line.length >= 12 && /[.!?]$/.test(line) && full.startsWith(line), `${D.id}: "${line}"`);
        assert.doesNotMatch(line, /\b(Load|Back|In|Out)\.$/, `${D.id}: "${line}" still gives the call away`);
      }
    }
    assert.match(src('public/js/play/engines/sort.js'), /cardLine\(deck, card, \{ practice \}\)/);
    // The renderer draws the Door's portraits as men only, and never the word vice or the trade's slurs.
    const js = src('public/js/play/engines/sort.js');
    assert.match(js, /gender: 'm'/);
    for (const file of ['public/js/play/engines/sort.js', 'public/js/play/engines/dial.js', 'shared/play/decks.js']) {
      const text = src(file).replace(/racket: 'vice'/g, '');
      assert.doesNotMatch(text, /\bvice\b/i, `${file} shows no racket id`);
      assert.doesNotMatch(text, /\bpimp/i, file);
    }
  });
});

describe('SORT and DIAL on the page', () => {
  test('the renderers draw from the shared engines, and the stage knows their looks', () => {
    const s = src('public/js/play/engines/sort.js');
    assert.match(s, /from '\/shared\/play\/sort\.js'/);
    assert.match(s, /callScore\(/, 'each call is judged by the grade\'s own rule');
    assert.match(s, /nextShow\(/);
    const d = src('public/js/play/engines/dial.js');
    assert.match(d, /from '\/shared\/play\/dial\.js'/);
    assert.match(d, /setScore\(/);
    assert.match(d, /cueAt\(/);
    const stage = src('public/js/play/stage.js');
    assert.match(stage, /sort: SORT_LOOKS/);
    assert.match(stage, /dial: DIAL_LOOKS/);
    for (const sheet of ['play-sort', 'play-dial']) {
      assert.match(src('public/index.html'), new RegExp(`<link rel="stylesheet" href="/css/${sheet}\\.css">`));
      assert.match(src('public/dev/play.html'), new RegExp(`href="/css/${sheet}\\.css"`));
    }
    for (const opt of ['sort:crates', 'sort:door', 'dial:dial']) assert.match(src('public/dev/play.html'), new RegExp(`value="${opt}"`));
  });

  test('a DIAL callout ("Dead on") never prints over the panel\'s header: the header steps back while one shows', () => {
    const d = src('public/js/play/engines/dial.js');
    assert.match(d, /t\.setAttribute\('y', '86'\);[\s\S]{0,200}calls \+= 1;\s*door\.classList\.add\('is-calling'\);/);
    assert.match(d, /calls -= 1;\s*if \(!calls\) door\.classList\.remove\('is-calling'\);/, 'back once the last one has gone');
    assert.match(src('public/css/play-dial.css'), /\.dial-stage\.is-calling \.dialv__hud \{ opacity: 0; \}/);
    assert.match(d, /<text class="dialv__hud" x="176" y="54" data-hud><\/text>/, 'the header sits where a rising callout ends');
  });

  test('on an upright phone the SORT console is a swipe mat between the hint and the buttons, leaning with the call', () => {
    assert.match(src('public/js/play/engines/sort.js'), /<span class="sort-pad__ghost"><b>\$\{esc\(SORT_CALLS\.swipe\)\}<\/b><\/span>/);
    const css = src('public/css/play-sort.css');
    assert.match(css, /\.sort-pad__ghost \{ display: contents; \}/, 'desks and phones on their side keep the one-line cue');
    const upright = css.match(/@media \(max-width: 759px\) and \(min-height: 521px\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(upright, /\.sort-pad__track \{ flex: 1 1 auto;/, 'the mat takes the height between the hint and the buttons: no empty bottom third');
    assert.match(upright, /\.sort-pad__ghost \{[^}]*aspect-ratio: 3 \/ 2;/, 'a card\'s outline');
    assert.match(upright, /\.sort-pad:has\(\.sort-pad__btn--yes\.is-lit\) \.sort-pad__ghost \{ transform: translateX\(14px\) rotate\(5deg\);/);
    assert.match(upright, /\.sort-pad:has\(\.sort-pad__btn--no\.is-lit\) \.sort-pad__ghost \{ transform: translateX\(-14px\) rotate\(-5deg\);/);
    assert.match(upright, /\.sort-pad__btn \{ height: clamp\(56px, calc\(var\(--deck\) \* \.2\), 84px\);/);
    assert.match(css, /@container deck \(max-height: 250px\) \{\s*\.sort-pad__ghost \{ height: auto; aspect-ratio: auto;/, 'a short console keeps the cue on one line');
  });
});
