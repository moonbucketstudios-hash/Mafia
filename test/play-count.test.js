// COUNT (shared/play/count.js; docs/plays/README.md §7): counting cash by hand. The same seed deals the same stack; the
// target is the good bills up to the last one that makes it, with the fakes among them and good bills after; the grade
// is square (on the target, no fake in the pile), clean (no good bill tossed) and pace (within the par); over, short,
// a fake counted or no slap is a MISS. Practice and reduced motion, the timing rules, malformed inputs, the dev drill on
// each art, the copy on the art and the cues, and the page's use of the shared helpers.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { engineFor, engineBuilt, ENGINES, ENGINE_IDS } from '../shared/play/index.js';
import { gradeRound, worstGrade, FUTURE_SLACK_MS } from '../shared/play/core.js';
import count, {
  COUNT, COUNT_SCALES, COUNT_TELLS, TELL_IDS, COUNT_LABELS, COUNT_ARTS, ART_IDS, COUNT_LOOKS, COUNT_WORDS, NOTE_WORDS,
  artOf, squareAt, parFor, countWalk
} from '../shared/play/count.js';
import { copyCheck } from '../server/game/copycheck.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, T0 } from './helpers.js';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const throwsGame = (fn, re, code) => assert.throws(fn, (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code));
const sum = (bills) => bills.reduce((a, b) => a + b.d, 0);

/** Calls over the stack: a verb per bill ('U' count, 'L' toss), `gap` ms apart from `t0`; the slap a gap after the last. */
function play(params, verbs, { t0 = 300, gap = 250, slap = true, slapAt } = {}) {
  const calls = verbs.map((d, j) => [t0 + j * gap, d]);
  const last = calls.length ? calls[calls.length - 1][0] : 0;
  return slap ? { calls, at: slapAt ?? last + gap } : { calls };
}
/** The honest count's verbs: toss the fakes, count the good bills, up to the bill that makes the target. */
const honest = (p) => p.bills.slice(0, squareAt(p)).map((b) => (b.f ? 'L' : 'U'));
/** A seed whose stack fits `fn` (deterministic: the first one from 1). */
function seedWhere(fn, opts = {}) {
  for (let seed = 1; seed < 5000; seed++) {
    const p = count.gen(seed, opts);
    if (fn(p)) return p;
  }
  throw new Error('no seed');
}

describe('COUNT: the deal', () => {
  test('is built, registered after the Release 1 ids, and keeps the engine interface', () => {
    assert.equal(engineFor('count'), count);
    assert.ok(engineBuilt('count') && !count.stub);
    assert.equal(ENGINES.count, count);
    assert.equal(ENGINE_IDS.at(-1), 'count');
    assert.equal(count.id, 'count');
    assert.deepEqual([...count.decks], ['roll', 'envelope', 'register']);
    assert.deepEqual([...ART_IDS], [...count.decks]);
    assert.deepEqual(count.bands, { perfect: 3, good: 2.5 });
    assert.equal(count.minGapMs, 120);
    assert.equal(count.maxInputs, 15, 'fourteen bills at most, and the slap');
    for (const fn of ['gen', 'grade', 'sanitize', 'floorMs', 'limitMs', 'times', 'count', 'ideal']) assert.equal(typeof count[fn], 'function', fn);
  });

  test('the same seed deals the same stack; the target is the good bills up to the last one that makes it', () => {
    for (const art of [undefined, ...ART_IDS]) {
      for (let seed = 1; seed < 300; seed++) {
        const p = count.gen(seed, art ? { art } : {});
        assert.deepEqual(p, count.gen(seed, art ? { art } : {}));
        assert.equal(p.v, 1);
        assert.equal(p.art, art || 'roll');
        assert.equal(artOf(p), p.art);
        const S = COUNT_SCALES[p.scale];
        assert.equal(p.scale, COUNT_ARTS[p.art].scale);
        assert.equal(p.label, COUNT_ARTS[p.art].label);
        const need = squareAt(p);
        const inCount = p.bills.slice(0, need);
        const good = inCount.filter((b) => !b.f);
        const fakes = inCount.filter((b) => b.f);
        assert.equal(sum(good), p.target, 'the target is the good bills of the count');
        assert.ok(good.length >= COUNT.good[0] && good.length <= COUNT.good[1], `${good.length} good bills`);
        assert.ok(fakes.length <= 2);
        assert.ok(!inCount[need - 1].f, 'the bill that makes the target is a good one');
        assert.equal(new Set(fakes.map((b) => b.f)).size, fakes.length, 'two fakes never share a tell');
        assert.ok(fakes.every((b) => TELL_IDS.includes(b.f) && S.notes.slice(-2).includes(b.d)), 'a fake is one of the two biggest notes');
        const extras = p.bills.slice(need);
        assert.ok(extras.length >= COUNT.extra[0] && extras.length <= COUNT.extra[1]);
        assert.ok(extras.every((b) => !b.f && good.some((g) => g.d === b.d)), 'past the target: good bills of notes already in the count');
        assert.ok(p.bills.every((b) => S.notes.includes(b.d) && Number.isInteger(b.s) && b.s > 0));
        assert.ok(p.bills.length <= count.maxInputs - 1);
        assert.ok(p.beat >= COUNT.beatMs[0] && p.beat <= COUNT.beatMs[1]);
        assert.equal(p.par, COUNT.leadMs + need * p.beat + fakes.length * COUNT.fakeMs);
        assert.deepEqual([p.gapMs, p.limitMs, p.practice, p.reduced], [120, 8000, false, false]);
        assert.ok(p.par < p.limitMs - 600, 'the par leaves room under the limit');
      }
    }
  });

  test('the fakes come in every tell, and one or two in most rounds', () => {
    const tells = new Set();
    let none = 0;
    for (let seed = 1; seed < 400; seed++) {
      const p = count.gen(seed);
      const f = p.bills.filter((b) => b.f);
      f.forEach((b) => tells.add(b.f));
      if (!f.length) none += 1;
    }
    assert.deepEqual([...tells].sort(), [...TELL_IDS].sort());
    assert.ok(none > 20 && none < 160, `${none} of 400 rounds have no fake`);
  });

  test('a feature picks the art, the scale of the notes and the words over the target; the drill names the art like a deck', () => {
    for (const [scale, S] of Object.entries(COUNT_SCALES)) {
      const p = count.gen(77, { art: 'roll', scale: Number(scale) });
      assert.equal(p.scale, Number(scale));
      assert.ok(p.bills.every((b) => S.notes.includes(b.d)), S.name);
    }
    assert.equal(count.gen(77, { deck: 'register' }).art, 'register');
    assert.equal(count.gen(77, { art: 'envelope', deck: 'register' }).art, 'envelope', 'opts.art wins');
    assert.equal(count.gen(77, { art: 'nope' }).art, 'roll');
    assert.equal(count.gen(77, { art: 'envelope', label: 'cut' }).label, 'cut');
    assert.equal(count.gen(77, { art: 'envelope', label: 'nope' }).label, 'owes');
    for (const bad of [0, 5, 1.5, '2', null]) assert.equal(count.gen(77, { art: 'register', scale: bad }).scale, 2, String(bad));
    // the take: big notes, a big target
    const take = count.gen(9, { scale: 4, label: 'take' });
    assert.ok(take.target >= 250 && take.bills.every((b) => [50, 100, 500].includes(b.d)));
  });

  test('practice: a short stack with one fake, 1.5× the par and the limit; reduced motion deals the very same round', () => {
    for (let seed = 1; seed < 200; seed++) {
      const p = count.gen(seed, { practice: true });
      const good = p.bills.slice(0, squareAt(p)).filter((b) => !b.f);
      assert.ok(good.length >= 5 && good.length <= 6);
      assert.equal(p.bills.filter((b) => b.f).length, 1);
      assert.equal(p.limitMs, 12000);
      assert.equal(p.practice, true);
      const need = squareAt(p);
      // the par is the normal one's formula at 1.5× (its beat is stored rounded, so to within a ms a bill)
      assert.ok(Math.abs(p.par - (COUNT.leadMs + need * (p.beat / 1.5) + COUNT.fakeMs) * 1.5) <= need, `${p.par}`);
      const r = count.gen(seed, { reduced: true });
      const n = count.gen(seed);
      assert.deepEqual({ ...r, reduced: false }, n, 'the same stack, the same par and limit');
      assert.equal(r.reduced, true);
    }
  });
});

describe('COUNT: the grade', () => {
  const p = seedWhere((x) => x.bills.slice(0, squareAt(x)).some((b) => b.f) && x.bills.length > squareAt(x) + 1);

  test('the honest count slapped in time is PERFECT; the ideal calls are too', () => {
    const g = count.grade(p, play(p, honest(p)));
    assert.deepEqual([g.grade, g.score, g.parts, g.marks], ['PERFECT', 3, [1, 1, 1], ['square', 'clean', 'fast']]);
    assert.equal(g.pile, p.target);
    const best = count.ideal(p);
    assert.equal(gradeRound(count, p, best, best.at + 10).grade, 'PERFECT');
    assert.deepEqual(best.calls.map((c) => c[1]), honest(p));
  });

  test('slow is GOOD; a slip made up is GOOD; a slip and slow, or two slips, is a MISS', () => {
    const verbs = honest(p);
    const late = count.grade(p, play(p, verbs, { slapAt: p.par + 1 }));
    assert.deepEqual([late.grade, late.parts, late.marks], ['GOOD', [1, 1, 0.5], ['square', 'clean', 'slow']]);
    assert.equal(count.grade(p, play(p, verbs, { slapAt: p.par })).grade, 'PERFECT', 'on the par is in time');
    // a slip: a good bill tossed, made up by the bills after the count
    const s = seedWhere((x) => {
      const need = squareAt(x);
      const g = x.bills.slice(0, need).findIndex((b) => !b.f && b.d === x.bills[need].d);
      return g >= 0;
    });
    const need = squareAt(s);
    const g = s.bills.slice(0, need).findIndex((b) => !b.f && b.d === s.bills[need].d);
    const slipped = [...honest(s).map((v, j) => (j === g ? 'L' : v)), 'U'];
    const one = count.grade(s, play(s, slipped));
    assert.deepEqual([one.grade, one.parts, one.marks, one.slips], ['GOOD', [1, 0.5, 1], ['square', 'slip', 'fast'], 1]);
    assert.equal(one.par, parFor(s, need + 1), 'a bill past the honest count adds a beat to the par');
    assert.equal(one.par, s.par + s.beat);
    const both = count.grade(s, play(s, slipped, { slapAt: one.par + 1 }));
    assert.deepEqual([both.grade, both.parts], ['MISS', [1, 0.5, 0.5]]);
    // two slips: square, but MISS
    const s2 = seedWhere((x) => {
      const n = squareAt(x);
      const e = x.bills.slice(n);
      return e.length >= 2 && x.bills.slice(0, n).filter((b) => !b.f && (b.d === e[0].d)).length >= 1 &&
        x.bills.slice(0, n).some((b, j) => !b.f && b.d === e[1].d && j !== x.bills.slice(0, n).findIndex((c) => !c.f && c.d === e[0].d));
    });
    const n2 = squareAt(s2);
    const e2 = s2.bills.slice(n2);
    const a = s2.bills.slice(0, n2).findIndex((b) => !b.f && b.d === e2[0].d);
    const b2 = s2.bills.slice(0, n2).findIndex((b, j) => !b.f && b.d === e2[1].d && j !== a);
    const two = count.grade(s2, play(s2, [...honest(s2).map((v, j) => (j === a || j === b2 ? 'L' : v)), 'U', 'U']));
    assert.deepEqual([two.grade, two.parts, two.marks[1], two.slips], ['MISS', [1, 0, 1], 'slips', 2]);
  });

  test('over, short, a fake counted or no slap is a MISS; the count stops at an over or a fake', () => {
    const verbs = honest(p);
    const over = count.grade(p, play(p, [...verbs, 'U'], { slap: false }));
    assert.deepEqual([over.grade, over.parts, over.marks], ['MISS', [0, 0, 0], ['over', 'none', 'none']]);
    assert.ok(over.pile > p.target);
    assert.equal(count.grade(p, play(p, [...verbs, 'U'])).marks[0], 'over', 'a slap on an over pile changes nothing');
    const k = p.bills.findIndex((b) => b.f);
    const fake = count.grade(p, play(p, [...verbs.slice(0, k), 'U'], { slap: false }));
    assert.deepEqual([fake.grade, fake.marks[0]], ['MISS', 'fake']);
    assert.equal(fake.bills.at(-1), 'fake');
    // calls after the fake are not made: the count stopped there
    assert.equal(count.grade(p, play(p, [...verbs.slice(0, k), 'U', ...verbs.slice(k + 1)])).marks[0], 'fake');
    const short = count.grade(p, play(p, verbs.slice(0, -1)));
    assert.deepEqual([short.grade, short.marks[0]], ['MISS', 'short']);
    const never = count.grade(p, play(p, verbs, { slap: false }));
    assert.deepEqual([never.grade, never.marks[0], never.at], ['MISS', 'time', null], 'on the target, never slapped');
    assert.deepEqual(count.grade(p, undefined).marks, ['short', 'none', 'none'], 'a round that never came back');
    assert.equal(count.grade(p, { calls: [] }).marks[0], 'short');
    assert.equal(count.grade(p, { calls: [], at: 400 }).marks[0], 'short', 'a slap on nothing');
  });

  test('the limit: a call or a slap after it is not made', () => {
    const verbs = honest(p);
    const late = count.grade(p, play(p, verbs, { slapAt: p.limitMs + 1 }));
    assert.deepEqual([late.marks[0], late.at], ['time', null]);
    assert.equal(count.grade(p, play(p, verbs, { slapAt: p.limitMs })).marks[0], 'square');
    const tooLate = { calls: [...play(p, verbs.slice(0, -1)).calls, [p.limitMs + 5, 'U']], at: p.limitMs + 200 };
    assert.equal(count.grade(p, tooLate).pile, p.target - p.bills[squareAt(p) - 1].d);
  });

  test('the walk, the par and the honest count the stage uses are the grade\'s own', () => {
    for (let seed = 1; seed < 120; seed++) {
      const x = count.gen(seed, { art: ART_IDS[seed % 3] });
      const verbs = honest(x);
      const w = countWalk(x, play(x, verbs).calls);
      assert.deepEqual([w.pile, w.slips, w.end, w.used], [x.target, 0, null, squareAt(x)]);
      assert.deepEqual(w.bills, verbs.map((v) => (v === 'L' ? 'toss' : 'count')));
      assert.equal(parFor(x, squareAt(x)), x.par);
      assert.equal(parFor(x, 1), x.par, 'never less than the par');
      const g = count.grade(x, play(x, verbs));
      assert.deepEqual(g.bills, w.bills);
    }
  });

  test('the grader is deterministic: the same params and inputs always grade the same', () => {
    const rng = seededRandom(5);
    for (let k = 0; k < 200; k++) {
      const x = count.gen(1 + Math.floor(rng() * 1e6), { practice: rng() < 0.3 });
      const verbs = x.bills.map(() => (rng() < 0.8 ? 'U' : 'L')).slice(0, 1 + Math.floor(rng() * x.bills.length));
      const inputs = play(x, verbs, { gap: 120 + Math.floor(rng() * 400), slap: rng() < 0.7 });
      const a = count.grade(x, inputs);
      const b = count.grade(structuredClone(x), structuredClone(inputs));
      assert.deepEqual(a, b);
      assert.ok(['PERFECT', 'GOOD', 'MISS'].includes(a.grade));
      if (!x.practice) assert.equal(a.grade === 'PERFECT', a.score === 3);
    }
  });

  test('malformed inputs, too many calls, impossible timing and inputs from the future get the worst grade', () => {
    for (const bad of [null, [], 'x', 5, { calls: 'x' }, { calls: [[300, 'R']] }, { calls: [[300, 'up']] }, { calls: [[NaN, 'U']] },
      { calls: [[300]] }, { calls: [{ t: 300, d: 'U' }] }, { calls: [[300, 'U', 1]] }, { calls: [['300', 'U']] }, { calls: [], at: 'x' },
      { calls: [], at: Infinity }, { calls: Array(301).fill([1, 'U']) }]) {
      assert.deepEqual(count.grade(p, bad), worstGrade('malformed'), JSON.stringify(bad)?.slice(0, 60));
      assert.deepEqual(gradeRound(count, p, bad, 9000), worstGrade('malformed'));
    }
    assert.deepEqual(count.sanitize(undefined), { calls: [], at: null });
    assert.deepEqual(count.sanitize({ calls: [[5, 'U']], at: 9, w: 3 }), { calls: [[5, 'U']], at: 9 }, 'shape only, extra keys dropped');
    assert.deepEqual(count.sanitize({ calls: [[5, 'L']], at: null }), { calls: [[5, 'L']], at: null });
    const many = { calls: p.bills.concat([p.bills[0]]).map((_, j) => [300 + j * 150, 'U']) };
    assert.deepEqual(count.grade(p, many), worstGrade('count'));
    // the timing rules: in order, at least a beat apart (the slap too), nothing before GO, sooner than the floor or
    // from the future
    assert.deepEqual(count.grade(p, { calls: [[300, 'U'], [300, 'U']] }), worstGrade('gap'));
    assert.deepEqual(count.grade(p, { calls: [[300, 'U'], [200, 'U']] }), worstGrade('gap'));
    assert.deepEqual(count.grade(p, { calls: [[300, 'U']], at: 300 }), worstGrade('gap'));
    assert.deepEqual(count.grade(p, { calls: [[-1, 'U']] }), worstGrade('time'));
    assert.deepEqual(count.grade(p, { calls: [], at: -5 }), worstGrade('time'));
    assert.deepEqual(gradeRound(count, p, { calls: [[300, 'U'], [419, 'U']] }, 9000), worstGrade('gap'));
    assert.deepEqual(gradeRound(count, p, { calls: [[300, 'U']], at: 419 }, 9000), worstGrade('gap'));
    assert.equal(gradeRound(count, p, { calls: [[300, 'U'], [420, 'U']] }, 9000).fault, undefined);
    assert.equal(count.floorMs(p), squareAt(p) * 120);
    const best = count.ideal(p);
    assert.deepEqual(gradeRound(count, p, best, count.floorMs(p) - 1), worstGrade('early'));
    const human = play(p, honest(p));
    assert.deepEqual(gradeRound(count, p, human, human.at - FUTURE_SLACK_MS - 1), worstGrade('future'));
    assert.equal(gradeRound(count, p, human, human.at - FUTURE_SLACK_MS).grade, 'PERFECT');
    assert.equal(count.limitMs(p), p.limitMs);
    assert.deepEqual(count.times(count.sanitize(best)), [...best.calls.map((c) => c[0]), best.at]);
    assert.equal(count.count(count.sanitize(best)), best.calls.length + 1);
    assert.equal(count.count(count.sanitize({ calls: [[300, 'U']] })), 1);
  });

  test('practice: never below GOOD, and its longer par and limit count', () => {
    const pr = seedWhere((x) => x.bills.length > squareAt(x), { practice: true });
    assert.equal(count.grade(pr, { calls: [] }).grade, 'GOOD');
    assert.equal(count.grade(pr, play(pr, [...honest(pr), 'U'])).grade, 'GOOD', 'even an over');
    assert.equal(count.grade(pr, play(pr, honest(pr), { slapAt: 11000 })).marks[0], 'square', 'an 11 s slap is in the limit');
    assert.equal(count.grade(pr, play(pr, honest(pr), { slapAt: pr.par })).grade, 'PERFECT');
    assert.equal(gradeRound(count, pr, count.ideal(pr), 12000).grade, 'PERFECT');
  });
});

describe('the dev drill plays COUNT', () => {
  const start = (ref, extra = {}) => E.startPlay(newState(), T0, seededRandom(3), { kind: 'drill', ref, dev: true, ...extra });
  const finish = (out, inputs, at) => E.finishPlay(out.state, at, seededRandom(1), { id: out.result.play.id, inputs }).result.report;

  test('a start on each art and a practice round; the ideal finish is PERFECT, a late one a MISS, and nothing else changes', () => {
    for (const [ref, art, practice] of [['count', 'roll', false], ['count:roll', 'roll', false], ['count:envelope', 'envelope', false],
      ['count:register', 'register', false], ['count:envelope:practice', 'envelope', true], ['count:practice:register', 'register', true],
      ['count:practice', 'roll', true]]) {
      const out = start(ref);
      const { play: pl } = out.result;
      assert.equal(pl.engine, 'count', ref);
      assert.equal(pl.params.art, art, ref);
      assert.equal(pl.params.scale, COUNT_ARTS[art].scale, ref);
      assert.equal(pl.params.practice, practice, ref);
      assert.equal(pl.deadline - pl.goAt, pl.params.limitMs);
      assert.equal(out.state.plays.seen.count, undefined, 'a drill never counts towards the practice round');
      const best = count.ideal(pl.params);
      const report = finish(out, best, pl.goAt + best.at + 200);
      assert.deepEqual([report.grade, report.score, report.marks], ['PERFECT', 3, ['square', 'clean', 'fast']], ref);
      assert.deepEqual(report.effects, []);
    }
    const out = start('count:envelope');
    const best = count.ideal(out.result.play.params);
    const { calls } = best;
    assert.equal(finish(out, { calls }, out.result.play.goAt + best.at + 200).marks[0], 'time', 'never slapped');
    const slow = start('count:register', { reduced: true }).result.play;
    assert.equal(slow.params.reduced, true);
    assert.equal(slow.params.limitMs, 8000, 'reduced motion never changes the time');
  });

  test('a bad ref is refused with the list of built engines, the COUNT\'s arts named', () => {
    for (const ref of ['count:door', 'count:envelope:register', 'count:Envelope', 'count:', 'count:practice:practice', 'count:roll:roll']) {
      throwsGame(() => start(ref), /Drill on a built engine: needle, pour, sort .*count \(add :envelope or :register\).* or dial/, 'bad_ref');
    }
  });
});

describe('COUNT copy', () => {
  test('every string the engine shows passes the copy check', () => {
    assert.ok(copyCheck('count.arts', Object.fromEntries(ART_IDS.map((id) => [id, { title: COUNT_ARTS[id].title, hint: COUNT_ARTS[id].hint }])), { max: 80 }));
    assert.ok(copyCheck('count.looks', COUNT_LOOKS, { max: 80 }));
    assert.ok(copyCheck('count.labels', COUNT_LABELS, { max: 20 }));
    assert.ok(copyCheck('count.tells', COUNT_TELLS, { max: 20 }));
    assert.ok(copyCheck('count.words', COUNT_WORDS, { max: 40 }));
    assert.ok(copyCheck('count.notes', NOTE_WORDS, { max: 14 }));
    assert.ok(copyCheck('count.scales', Object.fromEntries(Object.entries(COUNT_SCALES).map(([k, S]) => [k, S.name])), { max: 10 }));
    for (const file of ['shared/play/count.js', 'public/js/play/engines/count.js', 'public/css/play-count.css']) {
      const text = src(file);
      assert.doesNotMatch(text, /\bvice\b/i, `${file} shows no racket id`);
      assert.doesNotMatch(text, /\bpimp/i, file);
    }
  });

  test('the notes are the city\'s own: Port Carmine Reserve Notes, and the fakes are told by shapes', () => {
    assert.equal(COUNT_WORDS.bank, 'Port Carmine');
    assert.equal(COUNT_WORDS.note, 'Reserve Note');
    assert.deepEqual(Object.keys(COUNT_TELLS), ['seal', 'numeral', 'border', 'thread']);
    const js = src('public/js/play/engines/count.js');
    for (const tell of TELL_IDS) assert.match(js, new RegExp(`fake === '${tell}'`), `the renderer draws the ${tell} tell`);
    assert.doesNotMatch(js, /federal reserve|united states|in god we trust/i, 'never a real banknote');
  });
});

describe('COUNT on the page', () => {
  test('the renderer draws from the shared engine, and the stage knows its looks', () => {
    const r = src('public/js/play/engines/count.js');
    assert.match(r, /from '\/shared\/play\/count\.js'/);
    assert.match(r, /countWalk\(params, calls\)/, 'each flick is judged by the grade\'s own walk');
    assert.match(r, /parFor\(params, w\.used\)/, 'the slap by the grade\'s own par');
    assert.match(r, /squareAt\(params\)/);
    // the stage's sounds: only the names sfx.js has, and a soft key per bill
    const sounds = [...r.matchAll(/api\.sfx\('([a-z]+)'/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(sounds)].sort(), ['coins', 'deny', 'key', 'tap']);
    assert.match(r, /api\.sfx\('key', \{ gain: 0\.\d+ \}\)/);
    assert.match(r, /api\.vibrate\(12\)/);
    assert.doesNotMatch(r, /navigator\.vibrate/, 'the stage vibrates, and only while the sound is on');
    const stage = src('public/js/play/stage.js');
    assert.match(stage, /count: COUNT_LOOKS/);
    assert.match(stage, /count: 'roll'/);
    assert.match(src('public/index.html'), /<link rel="stylesheet" href="\/css\/play-count\.css">/);
    assert.match(src('public/dev/play.html'), /href="\/css\/play-count\.css"/);
    for (const opt of ['count:roll', 'count:envelope', 'count:register']) assert.match(src('public/dev/play.html'), new RegExp(`value="${opt}"`));
    for (const [id, look] of Object.entries(COUNT_LOOKS)) assert.deepEqual(look, { title: COUNT_ARTS[id].title, icon: COUNT_ARTS[id].icon, hint: COUNT_ARTS[id].hint });
  });
});
