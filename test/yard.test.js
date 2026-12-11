// Do Your Time (docs/plays/yard.md): the jail moves (shortenJail, lengthenJail), the ROTARY and GUARD engines, the
// yard kind's start and finish (single use per sentence, CAUGHT once, the 50% cap, counters that survive a merged
// term and a term from before the feature), the HTTP route, the client hooks (the banner row on Operations and the
// Hideout, the stage looks, the stamps) and a copyCheck over every string the feature shows.
import { load, src } from './client-env.js';
import { test, describe, after } from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

import { isLive } from '../shared/play/features.js';
import { engineFor } from '../shared/play/index.js';
import { gradeRound } from '../shared/play/core.js';
import ROT, { ROTARY, steps, travelDeg, returnMs, earliestAt, dialled } from '../shared/play/rotary.js';
import GRD, { GUARD, watchAt, nextWatch, pathFault, xAt, reachedAt, caughtAt } from '../shared/play/guard.js';
import { YARD, YARD_REFS, freshYard, yardOf, yardOptions, cappedFrac, addCut, envMax, hasLawyer } from '../shared/play/yard.js';
import { bailCost } from '../shared/formulas.js';
import { formatMoney } from '../shared/format.js';
import { PLAY_TEXTS } from '../shared/content.js';
import * as E from '../server/game/engine.js';
import { imposeJail, shortenJail, lengthenJail, shortenJailBy, lengthenJailBy, jailLeft } from '../server/game/jail.js';
import { YARD_COPY, spanWords, numberWords } from '../server/game/kinds/yard.js';
import { kindFor } from '../server/game/kinds/index.js';
import { PLAY } from '../server/game/play.js';
import { buildView } from '../server/game/view.js';
import { copyCheck } from '../server/game/copycheck.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, member, T0, MIN } from './helpers.js';
import { boot, client } from './http-helpers.js';

const { store } = await load('public/js/store.js');
const kinds = await load('public/js/play/kinds/index.js');
const yardClient = await load('public/js/play/kinds/yard.js');
const ops = (await load('public/js/views/ops.js')).default;
const hideout = (await load('public/js/views/hideout.js')).default;
const { clock } = await load('public/js/util.js');
const { ROTARY_UI } = await load('public/js/play/engines/rotary.js');
const { GUARD_UI } = await load('public/js/play/engines/guard.js');

const SOUNDS = ['tap', 'press', 'deny', 'open', 'close', 'key', 'carriage', 'text', 'buzz', 'knock', 'coins', 'cash', 'sting', 'rankup', 'shot', 'busted'];

/**
 * A boss in County at T0 with `left` ms to go of a `span` ms term. `yard`: the term's count; `legacy`: a term from
 * before Do Your Time (no count at all). Both engines have had their practice round unless `seen` says otherwise.
 */
function jailed({ left = 120_000, span = left + 10_000, bail = 1000, yard = freshYard(), legacy = false, seen = { rotary: 1, guard: 1 }, crew = [], jailSeconds = 600 } = {}) {
  const s = newState();
  s.jail = { since: T0 + left - span, until: T0 + left, bail, reason: 'Package bust', ...(legacy ? {} : { yard }) };
  s.plays.seen = { ...seen };
  s.stats.jailSeconds = jailSeconds;
  s.crew = crew;
  return s;
}
const throwsCode = (fn, code, re) => assert.throws(fn, (e) => e instanceof E.GameError && e.code === code && (!re || re.test(e.message)), `expected ${code}`);
/** When a finish with these inputs is honest: after the engine's floor and after the last input, plus a beat. */
function honestAt(play, inputs) {
  const eng = engineFor(play.engine);
  const times = eng.times(eng.sanitize(inputs));
  return play.goAt + Math.max(eng.floorMs(play.params), times.length ? times[times.length - 1] : 0) + 100;
}
const ideal = (play) => engineFor(play.engine).ideal(play.params);
function begin(s, ref, now = T0, seed = 3) {
  const out = E.startPlay(s, now, seededRandom(seed), { kind: 'yard', ref });
  return { s: out.state, play: out.result.play };
}
function end(s, play, inputs, now = honestAt(play, inputs)) {
  const out = E.finishPlay(s, now, seededRandom(1), { id: play.id, inputs });
  return { s: out.state, report: out.result.report, now };
}
/** Digits `ds` dialled as early as the wheel allows. */
function dial(params, ds) {
  const digits = [];
  let prev = null;
  for (const d of ds) {
    prev = { d, at: earliestAt(params, prev) };
    digits.push(prev);
  }
  return { digits };
}
/** Still until `from`, then the envelope slides at full pace to `to` (a sample every 50 ms), then stays put. */
function slide(params, from, to, x0 = 0) {
  const path = [];
  if (from > 0) path.push([from, x0]);
  let t = from;
  let x = x0;
  while (t < to) {
    const step = Math.min(50, to - t);
    t += step;
    x = Math.min(params.track, x + params.speed * step);
    path.push([t, Math.round(x * 1000) / 1000]);
  }
  return path;
}

describe('jail terms: shortenJail and lengthenJail', () => {
  test('a cut moves the release by the share of the time left, keeps bail proportional and jailSeconds honest', () => {
    const s = jailed({ left: 100_000, span: 200_000, bail: 2000, jailSeconds: 500 });
    const before = bailCost(s.jail, T0);
    const r = shortenJail(s, T0, 0.2);
    assert.equal(r.ms, -20_000);
    assert.equal(s.jail.until, T0 + 80_000);
    assert.equal(r.until, s.jail.until);
    assert.ok(Math.abs(bailCost(s.jail, T0) - before * 0.8) <= 1, `${bailCost(s.jail, T0)} vs ${before * 0.8}`);
    assert.equal(r.bail, bailCost(s.jail, T0) - before);
    assert.equal(s.stats.jailSeconds, 480);
    assert.equal(jailLeft(s, T0), 80_000);
    const l = lengthenJail(s, T0, 0.15);
    assert.equal(l.ms, 12_000);
    assert.equal(s.jail.until, T0 + 92_000);
    assert.ok(l.bail > 0);
    assert.ok(Math.abs(bailCost(s.jail, T0) - before * 0.92) <= 1);
    assert.equal(s.stats.jailSeconds, 492);
  });

  test('never sooner than now + 5 s, never longer on a cut, and nothing at all when free', () => {
    const s = jailed({ left: 8000 });
    assert.equal(shortenJail(s, T0, 0.9).ms, -3000);
    assert.equal(s.jail.until, T0 + 5000);
    assert.deepEqual(shortenJail(s, T0, 0.5), { until: T0 + 5000, ms: 0, bail: 0 });
    const t = jailed({ left: 4000 });
    assert.equal(shortenJail(t, T0, 0.5).ms, 0, 'inside the last 5 s a cut changes nothing');
    assert.equal(t.jail.until, T0 + 4000);
    const free = newState();
    for (const fn of [shortenJail, lengthenJail]) assert.deepEqual(fn(free, T0, 0.3), { until: 0, ms: 0, bail: 0 });
    assert.equal(free.jail ?? null, null);
    assert.deepEqual(shortenJail(jailed(), T0, 0), { until: T0 + 120_000, ms: 0, bail: 0 });
    const by = jailed({ left: 60_000 });
    assert.equal(shortenJailBy(by, T0, 10_000).ms, -10_000);
    assert.equal(lengthenJailBy(by, T0, 4000).ms, 4000);
    assert.equal(jailSafe(by), true);
  });

  test('a term carries its count: a merged bust keeps it, a fresh term starts over, the first term is marked', () => {
    const s = newState();
    s.stats.jailSeconds = 0;
    imposeJail(s, T0, 60, 200, 'First bust');
    assert.deepEqual(s.jail.yard, { call: 0, env: 0, cut: 0, caught: false, first: true, long: false });
    s.jail.yard = { ...s.jail.yard, call: 1, cut: 0.2 };
    imposeJail(s, T0 + 10_000, 120, 300, 'Second bust');
    assert.deepEqual(s.jail.yard, { call: 1, env: 0, cut: 0.2, caught: false, first: true, long: false }, 'merged into the running term');
    imposeJail(s, s.jail.until + 1000, 60, 200, 'Later');
    assert.deepEqual(s.jail.yard, { call: 0, env: 0, cut: 0, caught: false, first: false, long: false }, 'a fresh sentence');
  });
});
const jailSafe = (s) => s.jail.until >= T0 + YARD.floorMs && Number.isFinite(s.jail.bail) && s.stats.jailSeconds >= 0;

describe('the shared rules (shared/play/yard.js)', () => {
  test('cuts compound and stop at half; the envelope count follows the sentence length', () => {
    assert.equal(cappedFrac(0.2, 0), 0.2);
    assert.ok(Math.abs(addCut(0.2, 0.3) - 0.44) < 1e-12);
    assert.ok(Math.abs(cappedFrac(0.3, 0.35) - (1 - 0.5 / 0.65)) < 1e-12);
    assert.equal(addCut(0.35, cappedFrac(0.3, 0.35)), 0.5);
    assert.equal(cappedFrac(0.3, 0.5), 0);
    assert.equal(envMax({ since: 0, until: 299_999 }), 1);
    assert.equal(envMax({ since: 0, until: 300_000 }), 2);
    assert.equal(hasLawyer({ crew: [member('muscle')] }), false);
    assert.equal(hasLawyer({ crew: [member('lawyer')] }), true);
    assert.deepEqual(YARD_REFS.call, { key: 'call', engine: 'rotary' });
    assert.deepEqual(YARD_REFS.envelope, { key: 'env', engine: 'guard' });
  });

  test('a term from before Do Your Time reads as a fresh sentence (the migration), and junk is cleaned', () => {
    assert.deepEqual(yardOf({ since: 0, until: 1 }), { call: 0, env: 0, cut: 0, caught: false, first: false, long: false });
    assert.deepEqual(yardOf({ yard: { call: -2, env: 1.5, cut: 9, caught: 'yes', first: 1 } }), { call: 0, env: 0, cut: 0.5, caught: false, first: false, long: false });
    const s = jailed({ legacy: true });
    const o = yardOptions(s, T0);
    assert.equal(o.call.ok, true);
    assert.equal(o.env.ok, true);
    assert.equal(o.env.show, true);
    assert.equal(yardOptions(newState(), T0), null);
  });

  test('every refusal has its code and the same words the page shows', () => {
    const at = (opts) => yardOptions(jailed(opts), T0);
    assert.deepEqual([at({ yard: freshYard({ first: true }) }).env.code, at({ yard: freshYard({ first: true }) }).env.show], ['first', false]);
    assert.equal(at({ yard: { ...freshYard(), call: 1 } }).call.code, 'used');
    assert.equal(at({ yard: { ...freshYard(), env: 1 } }).env.code, 'used');
    assert.equal(at({ left: 400_000, yard: { ...freshYard(), env: 1 } }).env.ok, true, 'two envelopes on a 5 min sentence');
    assert.equal(at({ yard: { ...freshYard(), cut: 0.5 } }).call.code, 'capped');
    assert.equal(at({ left: 29_999 }).call.code, 'short');
    assert.equal(at({ left: 30_000 }).call.ok, true);
    assert.equal(at({ left: 44_999 }).env.code, 'short');
    assert.equal(at({ left: 45_000 }).env.ok, true);
    assert.equal(at({ crew: [member('lawyer')] }).call.frac, 0.35);
    assert.equal(at({}).call.frac, 0.2);
    assert.equal(at({ yard: { ...freshYard(), cut: 0.35 } }).env.frac, cappedFrac(0.3, 0.35));
  });
});

describe('ROTARY: dial from memory', () => {
  test('the same seed deals the same number; practice keeps the slip longer and pinned', () => {
    const p = ROT.gen(42);
    assert.deepEqual(ROT.gen(42), p);
    assert.match(p.digits, /^555\d{4}$/);
    assert.equal(p.showMs, 1500);
    assert.equal(p.limitMs, 25_000);
    assert.equal(p.pin, false);
    const q = ROT.gen(42, { practice: true });
    assert.equal(q.digits, p.digits);
    assert.deepEqual([q.showMs, q.limitMs, q.pin, q.practice], [2500, 30_000, true, true]);
    assert.notEqual(ROT.gen(43).digits, p.digits);
  });

  test('travel, the spring and the 80% rule', () => {
    assert.deepEqual([steps(0), steps(1), steps(9)], [10, 1, 9]);
    assert.deepEqual([travelDeg(0), travelDeg(1), travelDeg(5)], [300, 30, 150]);
    assert.deepEqual([returnMs(0), returnMs(3)], [1000, 300]);
    assert.equal(dialled(5, 119.9), null);
    assert.equal(dialled(5, 120), 5);
    assert.equal(dialled(0, 240), 0);
    const p = ROT.gen(7);
    assert.equal(earliestAt(p, null), 1500 + 250);
    assert.equal(earliestAt(p, { d: 0, at: 4000 }), 4000 + 1000 + 250);
  });

  test('the ideal dial is PERFECT at the floor and the worst grade 1 ms sooner; a hurried digit is impossible', () => {
    const p = ROT.gen(42);
    const ok = ROT.ideal(p);
    const floor = ROT.floorMs(p);
    assert.equal(floor, ok.digits.at(-1).at);
    assert.equal(gradeRound(ROT, p, ok, floor).grade, 'PERFECT');
    assert.equal(gradeRound(ROT, p, ok, floor - 1).fault, 'early');
    const rushed = structuredClone(ok);
    rushed.digits[3].at -= 1;
    for (let k = 4; k < 7; k++) rushed.digits[k].at -= 1;
    assert.equal(ROT.grade(p, rushed).fault, 'gap');
    assert.equal(ROT.grade(p, { digits: [...ok.digits, { d: 1, at: 30_000 }] }).fault, 'count');
    assert.equal(ROT.sanitize({ digits: [{ d: 10, at: 2000 }] }), null);
    assert.equal(ROT.sanitize({ digits: [{ d: 1.5, at: 2000 }] }), null);
  });

  test('one wrong digit is a wrong number, a missing one too, and so is a digit after the limit', () => {
    const p = ROT.gen(42);
    const ds = [...p.digits].map(Number);
    const wrong = [...ds];
    wrong[4] = (wrong[4] + 1) % 10;
    const g = ROT.grade(p, dial(p, wrong));
    assert.deepEqual([g.grade, g.wrongAt, g.dialled], ['MISS', 4, wrong.join('')]);
    assert.deepEqual(g.marks, ['perfect', 'perfect', 'perfect', 'perfect', 'wrong', 'perfect', 'perfect']);
    const short = ROT.grade(p, dial(p, ds.slice(0, 6)));
    assert.deepEqual([short.grade, short.wrongAt, short.marks[6]], ['MISS', 6, 'miss']);
    const late = dial(p, ds);
    late.digits[6].at = p.limitMs + 1;
    assert.equal(ROT.grade(p, late).wrongAt, 6);
    // a practice call grades GOOD at worst, but the kind still wants all seven (below)
    const q = ROT.gen(42, { practice: true });
    assert.equal(ROT.grade(q, dial(q, wrong)).grade, 'GOOD');
  });
});

describe('GUARD: the envelope under his eye', () => {
  test('the schedule: he starts looking away, looks 0.8-1.6 s, away 0.9-2.0 s, seeded; practice is kinder', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const p = GRD.gen(seed);
      assert.deepEqual(GRD.gen(seed), p);
      let prev = 0;
      for (const w of p.watches) {
        const away = w.a - prev;
        assert.ok(away >= 900 && away <= 2000, `away ${away}`);
        if (w.b < GUARD.limitMs) assert.ok(w.b - w.a >= 800 && w.b - w.a <= 1600, `watch ${w.b - w.a}`);
        prev = w.b;
      }
      assert.equal(watchAt(p, 0), null);
      assert.equal(watchAt(p, p.watches[0].a), p.watches[0]);
      assert.equal(nextWatch(p, 0), p.watches[0]);
      const q = GRD.gen(seed, { practice: true });
      assert.ok(q.watches[0].a >= Math.round(900 * 1.3));
      assert.equal(q.practice, true);
    }
  });

  test('the ideal path slips through; full pace straight across is caught', () => {
    for (const seed of [1, 2, 3, 42, 99]) {
      const p = GRD.gen(seed);
      const ok = GRD.ideal(p);
      const g = gradeRound(GRD, p, ok, Math.max(GRD.floorMs(p), ok.path.at(-1)[0]));
      assert.equal(g.grade, 'PERFECT', `seed ${seed}`);
      assert.deepEqual(g.marks, ['slipped']);
      assert.equal(g.reachedAt, Math.round(reachedAt(p, ok.path)));
      const straight = { path: slide(p, 0, Math.ceil(p.track / p.speed / 50) * 50).filter((x) => x[0] > 0) };
      const s = GRD.grade(p, straight);
      // a full 100 ms at full pace under his eye (15 px) is always seen
      if (p.watches[0].a + p.graceMs + 100 <= reachedAt(p, straight.path)) assert.equal(s.caught, true, `seed ${seed}`);
    }
  });

  test('the grace edge: still by a + 150 is clean, 2 px into the watch is clean, 4.5 px is caught', () => {
    const p = GRD.gen(42);
    const w = p.watches[0];
    const edge = w.a + p.graceMs;
    assert.equal(caughtAt(p, slide(p, edge - 300, edge)), null, 'stopped exactly as his grace ran out');
    assert.equal(caughtAt(p, slide(p, w.a, edge)), null, 'moved only inside the grace');
    assert.equal(caughtAt(p, slide(p, edge - 285, edge + 15)), null, '2.25 px in his eye is not moving');
    const c = caughtAt(p, slide(p, edge - 270, edge + 30));
    assert.ok(c !== null && c > edge && c <= edge + 30, `caught at ${c}`);
    const g = GRD.grade(p, { path: slide(p, edge - 270, edge + 30) });
    assert.deepEqual([g.grade, g.caught, g.marks[0]], ['MISS', true, 'caught']);
    // a practice guard never catches
    const q = GRD.gen(42, { practice: true });
    const qe = q.watches[0].a + q.graceMs;
    assert.equal(caughtAt(q, slide(q, qe - 270, qe + 300)), null);
  });

  test('teleports are malformed: too fast for the felt, a jump over 60 px, or off the table', () => {
    const p = GRD.gen(42);
    assert.equal(pathFault(p, [[1000, 0], [1030, 8.4]]), null);
    assert.equal(pathFault(p, [[1000, 0], [1030, 9]]), 'malformed');
    assert.equal(pathFault(p, [[2000, 0], [2500, 61]]), 'malformed');
    assert.equal(pathFault(p, [[30, 9]]), 'malformed', 'the first step counts from (0, 0)');
    assert.equal(pathFault(p, [[3000, -1]]), 'malformed');
    assert.equal(GRD.grade(p, { path: [[1000, 0], [1030, 9]] }).fault, 'malformed');
    assert.equal(GRD.grade(p, { path: [[1, 2, 3]] }).fault, 'malformed');
    assert.equal(GRD.sanitize({ path: Array.from({ length: 301 }, (_, k) => [k * 40, 0]) }), null);
    assert.equal(xAt([[100, 10]], 50), 5);
    assert.equal(xAt([[100, 10]], 500), 10);
    const tooClose = { path: [[100, 1], [120, 2]] };
    assert.equal(gradeRound(GRD, p, tooClose, 5000).fault, 'gap');
  });

  test('time runs out short of the hand: a miss, not a catch', () => {
    const p = GRD.gen(42, { practice: true });
    const g = GRD.grade(p, { path: [[200, 10]] });
    assert.deepEqual([g.marks[0], g.caught, g.reachedAt], ['short', false, null]);
  });
});

describe('the yard kind: start and finish', () => {
  test('live, with its refs, and refused out of jail, with a bad ref, short on time or on the first sentence', () => {
    assert.equal(isLive('yard'), true);
    assert.equal(kindFor('yard').stub, undefined);
    throwsCode(() => E.startPlay(newState(), T0, seededRandom(1), { kind: 'yard', ref: 'call' }), 'not_jailed', /^You are not in jail\.$/);
    throwsCode(() => E.startPlay(jailed(), T0, seededRandom(1), { kind: 'yard', ref: 'phone' }), 'bad_ref', /^Pick the call or the envelope\.$/);
    throwsCode(() => E.startPlay(jailed({ left: 20_000 }), T0, seededRandom(1), { kind: 'yard', ref: 'call' }), 'short', /under 30 seconds/);
    throwsCode(() => E.startPlay(jailed({ left: 40_000 }), T0, seededRandom(1), { kind: 'yard', ref: 'envelope' }), 'short', /under 45 seconds/);
    throwsCode(() => E.startPlay(jailed({ yard: freshYard({ first: true }) }), T0, seededRandom(1), { kind: 'yard', ref: 'envelope' }), 'first');
  });

  test('a play belongs to the sentence it was started on: bail mid-call and a fresh charge, and the call lands on nothing', () => {
    const boss = jailed({ left: 120_000 });
    boss.stash = 10_000;
    const { s, play } = begin(boss, 'call');
    assert.equal(s.jail.yard.call, 1);
    // Out on bail while dialling, and straight back inside on a new charge: a fresh sentence with its own call.
    const out = E.postBail(s, T0 + 500, seededRandom(2)).state;
    assert.equal(out.jail, null);
    imposeJail(out, T0 + 1000, 200, 500, 'Another charge');
    const fresh = structuredClone(out.jail);
    assert.equal(fresh.yard.call, 0);
    assert.notEqual(fresh.term, s.jail.term, 'a new identity');
    const { s: after, report } = end(out, play, ideal(play));
    assert.equal(report.grade, null, 'refused');
    assert.equal(report.refused, YARD_COPY.out);
    assert.deepEqual(after.jail, fresh, 'the new sentence is untouched');
    assert.equal(yardOptions(after, honestAt(play, ideal(play))).call.ok, true, 'and its own call is still there');
    // A second bust that merges into the running term keeps its identity: the call still lands there.
    const two = begin(jailed({ left: 120_000 }), 'call');
    const term = two.s.jail.term ?? two.s.jail.since;
    imposeJail(two.s, T0 + 500, 300, 500, 'Another charge');
    assert.equal(two.s.jail.term, term);
    assert.equal(end(two.s, two.play, ideal(two.play)).report.grade, 'CONNECTED');
  });

  test('LIVE.yard off: the server refuses every start, as LIVE.chase off does for The Getaway', () => {
    // A fresh process with shared/play/features.js read as if the switch were off.
    const hooks = `export async function load(url, ctx, next) {
      const r = await next(url, ctx);
      return url.endsWith('/shared/play/features.js') ? { ...r, source: String(r.source).replace(/yard: true/, 'yard: false') } : r;
    }`;
    const script = `
      import { register } from 'node:module';
      register('data:text/javascript,' + encodeURIComponent(${JSON.stringify(hooks)}));
      const root = ${JSON.stringify(new URL('..', import.meta.url).href)};
      const { isLive } = await import(root + 'shared/play/features.js');
      const E = await import(root + 'server/game/engine.js');
      const { seededRandom } = await import(root + 'server/game/rng.js');
      const { newState, T0 } = await import(root + 'test/helpers.js');
      const s = newState();
      s.jail = { since: T0, until: T0 + 120_000, bail: 500, reason: 'x', yard: { call: 0, env: 0, cut: 0, caught: false, first: false, long: false } };
      let out;
      try { E.startPlay(s, T0 + 1000, seededRandom(1), { kind: 'yard', ref: 'call' }); out = 'started'; } catch (e) { out = e.code + ': ' + e.message; }
      console.log(JSON.stringify({ live: isLive('yard'), out }));`;
    const res = execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(res.trim().split('\n').at(-1)), { live: false, out: 'not_open: Not open yet.' });
  });

  test('a call that connects cuts 20% of the time left and of the bail, books it, and is spent', () => {
    const { s, play } = begin(jailed({ left: 120_000, bail: 1000 }), 'call');
    assert.equal(play.engine, 'rotary');
    assert.equal(play.params.practice, false);
    assert.equal(s.jail.yard.call, 1, 'spent the moment it starts');
    const left = s.jail.until - honestAt(play, ideal(play));
    const bailBefore = bailCost(s.jail, honestAt(play, ideal(play)));
    const secondsBefore = s.stats.jailSeconds;
    const { s: t, report } = end(s, play, ideal(play));
    assert.equal(report.grade, 'CONNECTED');
    assert.equal(report.stamp, 'Connected');
    assert.equal(report.line, YARD_COPY.connected);
    assert.equal(report.ref, 'call');
    assert.equal(report.lawyer, false);
    const jail = report.effects.find((e) => e.k === 'jail');
    const bail = report.effects.find((e) => e.k === 'bail');
    assert.ok(Math.abs(jail.v + left * 0.2) <= 1, `${jail.v} vs ${-left * 0.2}`);
    assert.ok(bail.v < 0 && Math.abs(bail.v + bailBefore * 0.2) <= 2, `${bail.v} vs ${-bailBefore * 0.2}`);
    assert.ok(Math.abs(t.jail.yard.cut - 0.2) < 1e-3);
    assert.equal(t.stats.jailSeconds, secondsBefore + Math.round(jail.v / 1000));
    assert.match(t.log[0].text, /^One call to Ferro, and the lawyer is on his way: .+ off your sentence\.$/);
    assert.equal(t.log[0].kind, 'jail');
    throwsCode(() => E.startPlay(t, report.at ?? T0 + 20_000, seededRandom(2), { kind: 'yard', ref: 'call' }), 'used', /^You made your call\. One per sentence\.$/);
  });

  test('a Lawyer on the crew makes it 35%; a wrong digit or a hurried one is a wrong number and changes nothing', () => {
    const law = begin(jailed({ crew: [member('lawyer')] }), 'call');
    const done = end(law.s, law.play, ideal(law.play));
    assert.equal(done.report.lawyer, true);
    assert.equal(done.report.line, YARD_COPY.connectedLawyer);
    assert.ok(Math.abs(done.report.effects[0].v + (law.s.jail.until - done.now) * 0.35) <= 1);

    const { s, play } = begin(jailed(), 'call');
    const ds = [...play.params.digits].map(Number);
    ds[2] = (ds[2] + 3) % 10;
    const until = s.jail.until;
    const wrong = end(s, play, dial(play.params, ds));
    assert.deepEqual([wrong.report.grade, wrong.report.stamp, wrong.report.wrongAt, wrong.report.effects], ['WRONG_NUMBER', 'Wrong number', 2, []]);
    assert.equal(wrong.s.jail.until, until);
    assert.equal(wrong.s.jail.yard.call, 1);

    const b = begin(jailed(), 'call');
    const rushed = ideal(b.play);
    rushed.digits[1].at -= 1;
    const r = end(b.s, b.play, rushed, honestAt(b.play, ideal(b.play)));
    assert.deepEqual([r.report.grade, r.report.fault], ['WRONG_NUMBER', 'gap']);
    const c = begin(jailed(), 'call');
    const early = end(c.s, c.play, ideal(c.play), c.play.goAt + ROT.floorMs(c.play.params) - 50);
    assert.deepEqual([early.report.grade, early.report.fault], ['WRONG_NUMBER', 'early']);
  });

  test('the first call is a practice call: easier, never free', () => {
    const { s, play } = begin(jailed({ seen: {} }), 'call');
    assert.equal(play.params.practice, true);
    assert.equal(play.params.pin, true);
    const none = end(s, play, { digits: [] }, play.goAt + ROT.floorMs(play.params) + 100);
    assert.equal(none.report.grade, 'WRONG_NUMBER', 'nothing dialled is no call, practice or not');
    const again = begin(jailed({ seen: {} }), 'call');
    assert.equal(end(again.s, again.play, ideal(again.play)).report.grade, 'CONNECTED');
  });

  test('an envelope that slips cuts 30% and says by how much', () => {
    const { s, play } = begin(jailed({ left: 210_000 }), 'envelope');
    assert.equal(play.engine, 'guard');
    assert.equal(s.jail.yard.env, 1);
    const at = honestAt(play, ideal(play));
    const left = s.jail.until - at;
    const { s: t, report } = end(s, play, ideal(play), at);
    assert.equal(report.grade, 'SLIPPED');
    assert.equal(report.stamp, 'Slipped');
    const ms = report.effects.find((e) => e.k === 'jail').v;
    assert.ok(Math.abs(ms + left * 0.3) <= 1);
    assert.equal(report.line, `${spanWords(ms).replace(/^./, (c) => c.toUpperCase())} off. Somebody upstairs likes you.`);
    assert.match(report.line, /^One minute off\. Somebody upstairs likes you\.$/);
    assert.ok(Math.abs(t.jail.yard.cut - 0.3) < 1e-3);
    assert.match(t.log[0].text, /^An envelope across the visiting table: one minute off your sentence\.$/);
    throwsCode(() => E.startPlay(t, at + 1000, seededRandom(2), { kind: 'yard', ref: 'envelope' }), 'used', /^No more envelopes this sentence\.$/);
  });

  test('CAUGHT adds 15% once per sentence; the second catch only costs the envelope; a teleport is caught', () => {
    const s0 = jailed({ left: 400_000, span: 400_000 });
    const first = begin(s0, 'envelope');
    const w = first.play.params.watches[0];
    const caughtPath = { path: slide(first.play.params, w.a + 150 - 100, w.a + 150 + 200) };
    const at = honestAt(first.play, caughtPath);
    const left = first.s.jail.until - at;
    const one = end(first.s, first.play, caughtPath, at);
    assert.equal(one.report.grade, 'CAUGHT');
    assert.equal(one.report.stamp, 'Caught');
    assert.ok(one.report.caughtAt > w.a + 150);
    const added = one.report.effects.find((e) => e.k === 'jail').v;
    assert.ok(Math.abs(added - left * 0.15) <= 1);
    assert.ok(one.report.effects.find((e) => e.k === 'bail').v > 0);
    assert.equal(one.report.line, YARD_COPY.caught.replace('{span}', spanWords(added)));
    assert.equal(one.s.jail.yard.caught, true);
    assert.equal(one.s.jail.yard.cut, 0, 'a catch is not a cut');

    const second = begin(one.s, 'envelope', one.now + 1000);
    const until = second.s.jail.until;
    const two = end(second.s, second.play, { path: [[1000, 0], [1030, 30]] }, second.play.goAt + GRD.floorMs(second.play.params) + 100);
    assert.deepEqual([two.report.grade, two.report.fault, two.report.effects, two.report.line], ['CAUGHT', 'malformed', [], YARD_COPY.caughtAgain]);
    assert.equal(two.s.jail.until, until);
    assert.equal(two.s.jail.yard.env, 2);
    throwsCode(() => E.startPlay(two.s, two.now + 1000, seededRandom(2), { kind: 'yard', ref: 'envelope' }), 'used');
  });

  test('time running out short of the hand changes nothing (Visiting over); a practice guard never catches', () => {
    const { s, play } = begin(jailed({ left: 200_000 }), 'envelope');
    const until = s.jail.until;
    const out = end(s, play, { path: [[500, 20]] }, play.deadline + 500);
    assert.deepEqual([out.report.grade, out.report.stamp, out.report.line, out.report.effects], ['MISS', 'Visiting over', YARD_COPY.envTime, []]);
    assert.equal(out.s.jail.until, until);

    const p = begin(jailed({ left: 200_000, seen: {} }), 'envelope');
    assert.equal(p.play.params.practice, true);
    const pw = p.play.params.watches[0];
    const from = Math.max(1250, pw.a + 200);
    const sloppy = { path: [...slide(p.play.params, 0, 1200).filter((x) => x[0] > 0), ...slide(p.play.params, from, from + 700, 180)] };
    assert.ok(sloppy.path.some(([t], i) => i && t > pw.a + 150 && t < pw.b && sloppy.path[i][1] !== sloppy.path[i - 1][1]), 'moved under his eye');
    assert.equal(end(p.s, p.play, sloppy).report.grade, 'SLIPPED');
  });

  test('the cap: a Lawyer call and an envelope stop at half the sentence, then nothing more is offered', () => {
    const s0 = jailed({ left: 600_000, span: 600_000, crew: [member('lawyer')] });
    const call = begin(s0, 'call');
    const a = end(call.s, call.play, ideal(call.play));
    assert.ok(Math.abs(a.s.jail.yard.cut - 0.35) < 1e-3);
    const env = begin(a.s, 'envelope', a.now + 1000);
    const at = honestAt(env.play, ideal(env.play));
    const left = env.s.jail.until - at;
    const b = end(env.s, env.play, ideal(env.play), at);
    assert.equal(b.report.grade, 'SLIPPED');
    assert.ok(Math.abs(b.report.effects[0].v + left * (1 - 0.5 / 0.65)) <= 2, 'trimmed to land on half');
    assert.equal(b.s.jail.yard.cut, YARD.cap);
    const o = yardOptions(b.s, b.now + 1000);
    assert.equal(o.capped, true);
    assert.deepEqual([o.env.ok, o.env.code], [false, 'capped']);
    throwsCode(() => E.startPlay(b.s, b.now + 1000, seededRandom(2), { kind: 'yard', ref: 'envelope' }), 'capped', /^That is all the time this sentence will give\.$/);
  });

  test('a long sentence keeps its second envelope after a cut takes it under 5 min', () => {
    const s0 = jailed({ left: 300_000, span: 310_000 });
    assert.equal(envMax(s0.jail), 2);
    const env = begin(s0, 'envelope');
    const b = end(env.s, env.play, ideal(env.play));
    assert.equal(b.report.grade, 'SLIPPED');
    assert.ok(b.s.jail.until - b.s.jail.since < YARD.env.longMs, 'the cut took it under 5 min');
    assert.equal(b.s.jail.yard.long, true);
    assert.equal(envMax(b.s.jail), 2);
    const o = yardOptions(b.s, b.now + 1000);
    assert.deepEqual([o.env.ok, o.env.used, o.env.max], [true, 1, 2]);
    assert.equal(begin(b.s, 'envelope', b.now + 1000).play.engine, 'guard');
    // a short one stays at one
    const short = begin(jailed({ left: 200_000 }), 'envelope');
    const one = end(short.s, short.play, ideal(short.play));
    assert.equal(one.report.grade, 'SLIPPED');
    assert.equal(one.s.jail.yard.long, false);
    throwsCode(() => E.startPlay(one.s, one.now + 1000, seededRandom(2), { kind: 'yard', ref: 'envelope' }), 'used');
  });

  test('counters survive a bust that merges into the term; a term from before Do Your Time gets them on first use', () => {
    const { s, play } = begin(jailed({ left: 120_000 }), 'call');
    const out = end(s, play, ideal(play));
    imposeJail(out.s, out.now, 300, 500, 'Another bust');
    assert.equal(out.s.jail.yard.call, 1);
    throwsCode(() => E.startPlay(out.s, out.now + 1000, seededRandom(2), { kind: 'yard', ref: 'call' }), 'used');

    const old = jailed({ legacy: true });
    assert.equal(buildView(old, T0).state.jail.yard, undefined);
    const st = begin(old, 'call');
    assert.deepEqual(st.s.jail.yard, { call: 1, env: 0, cut: 0, caught: false, first: false, long: false });
  });

  test('a forfeit, a late finish and an expiry spend the attempt and change nothing else; out of jail is refused', () => {
    const f = begin(jailed(), 'call');
    const until = f.s.jail.until;
    const ff = E.forfeitPlay(f.s, T0 + 2000, seededRandom(1), { id: f.play.id });
    assert.deepEqual([ff.result.report.grade, ff.result.report.line, ff.result.report.effects], ['FORFEIT', YARD_COPY.forfeitCall, []]);
    assert.equal(ff.state.jail.until, until);
    assert.equal(ff.state.jail.yard.call, 1);

    const l = begin(jailed({ left: 200_000 }), 'call');
    const late = end(l.s, l.play, ideal(l.play), l.play.deadline + PLAY.finishGraceMs + 1);
    assert.deepEqual([late.report.grade, late.report.stamp, late.report.effects, late.report.line], ['MISS', 'Line dead', [], YARD_COPY.late]);
    assert.equal(late.s.jail.until, l.s.jail.until);

    const x = begin(jailed({ left: 200_000 }), 'envelope');
    const gone = E.tick(x.s, x.play.deadline + PLAY.expireAfterMs + 1, seededRandom(1)).state;
    assert.equal(gone.plays.open, null);
    assert.equal(gone.jail.until, x.s.jail.until);
    assert.equal(gone.jail.yard.env, 1);

    const o = begin(jailed(), 'call');
    o.s.jail = null; // bailed out from another tab mid-call
    const out = E.finishPlay(o.s, honestAt(o.play, ideal(o.play)), seededRandom(1), { id: o.play.id, inputs: ideal(o.play) });
    assert.equal(out.result.report.refused, 'You are already out.');
    assert.deepEqual(out.result.report.effects, []);
  });
});

describe('Do Your Time over HTTP', () => {
  const avatar = { seed: 11, gender: 'm' };
  let dev;
  let prod;
  after(async () => {
    await dev?.close();
    await prod?.close();
  });

  test('jailed, the call starts, connects and is spent; the envelope waits for the next sentence', async () => {
    dev = await boot();
    const c = client(dev.base);
    assert.equal((await c.post('/api/auth/register', { name: 'County Boss', password: 'secret123', avatar })).status, 200);
    const free = await c.post('/api/play/start', { kind: 'yard', ref: 'call' });
    assert.deepEqual([free.status, free.body.error], [400, 'You are not in jail.']);
    dev.clock.now += 2000;
    const j = await c.post('/api/dev/jail', { seconds: 120 });
    assert.equal(j.status, 200);
    assert.deepEqual(j.body.view.state.jail.yard, { call: 0, env: 0, cut: 0, caught: false, first: true, long: false });
    dev.clock.now += 1000;
    const env = await c.post('/api/play/start', { kind: 'yard', ref: 'envelope' });
    assert.deepEqual([env.status, env.body.error], [400, 'The envelope comes with your next sentence.']);
    dev.clock.now += 1000;
    const st = await c.post('/api/play/start', { kind: 'yard', ref: 'call' });
    assert.equal(st.status, 200);
    const { play } = st.body.result;
    assert.equal(play.engine, 'rotary');
    assert.match(play.params.digits, /^555\d{4}$/);
    assert.doesNotMatch(st.text, /"seedUsed"|"hidden"/);
    const untilBefore = st.body.view.state.jail.until;
    dev.clock.now = honestAt(play, ideal(play));
    const fin = await c.post('/api/play/finish', { id: play.id, inputs: ideal(play) });
    assert.equal(fin.status, 200);
    const rep = fin.body.result.report;
    assert.equal(rep.grade, 'CONNECTED');
    const cut = rep.effects.find((e) => e.k === 'jail').v;
    assert.ok(cut < 0);
    assert.equal(fin.body.view.state.jail.until, untilBefore + cut);
    assert.equal(fin.body.view.state.jail.yard.call, 1);
    dev.clock.now += 1000;
    const again = await c.post('/api/play/start', { kind: 'yard', ref: 'call' });
    assert.deepEqual([again.status, again.body.error], [400, 'You made your call. One per sentence.']);
    dev.clock.now += 1000;
    const bad = await c.post('/api/play/start', { kind: 'yard', ref: 'bribe' });
    assert.deepEqual([bad.status, bad.body.error], [400, 'Pick the call or the envelope.']);
  });

  test('the dev jail is not there outside dev mode', async () => {
    prod = await boot({ dev: false });
    const c = client(prod.base);
    await c.post('/api/auth/register', { name: 'Clean Boss', password: 'secret123', avatar });
    assert.equal((await c.post('/api/dev/jail', { seconds: 60 })).status, 404);
  });
});

describe('Do Your Time on the page', () => {
  const view = (s) => buildView(s, T0);
  const freeView = () => view(newState());

  test('the jail banner gets the row on Operations and the Hideout, and nothing changes anywhere else', () => {
    const v = view(jailed());
    store.view = v;
    try {
      const o = ops.render({ view: v, now: T0, params: [] });
      assert.match(o, /<div class="banner__extra">[\s\S]*data-act="yard-call"/);
      assert.match(o, /data-act="yard-envelope"/);
      const h = hideout.render({ view: v, now: T0, params: [] });
      assert.match(h, /banner--play[\s\S]*data-yard[\s\S]*data-act="yard-call"/);
      // In County there is nothing else to do: the banner is the first thing on the Hideout, above the hero.
      assert.ok(h.indexOf('data-key="hb-jail"') > 0 && h.indexOf('data-key="hb-jail"') < h.indexOf('class="hero"'), 'the jail banner leads the Hideout');
      for (const other of [freeView(), view(Object.assign(newState(), { layLowUntil: T0 + 600_000 }))]) {
        store.view = other;
        for (const html of [ops.render({ view: other, now: T0, params: [] }), hideout.render({ view: other, now: T0, params: [] })]) {
          assert.doesNotMatch(html, /data-yard|yard-call|yard-envelope/);
        }
      }
    } finally {
      store.view = null;
    }
    assert.equal(kinds.blockerExtras('laylow', v, T0), '');
    assert.equal(kinds.blockerExtras('jail', freeView(), T0), '');
    // A first sentence offers the call alone; on a wide banner it keeps a button's width (half the row, as beside
    // the envelope), never one button stretched across the desk.
    const first = kinds.blockerExtras('jail', view(jailed({ yard: freshYard({ first: true }) })), T0);
    assert.match(first, /<div class="yard__btns">\s*<button[^>]*data-act="yard-call"[\s\S]*?<\/button>\s*<\/div>/);
    assert.doesNotMatch(first, /yard-envelope/);
    assert.match(src('public/css/play-yard.css'), /\.banner \.yard__btns > \.yard__btn:only-child \{ max-width: max\(280px, calc\(50% - 4px\)\); \}/);
  });

  test('the HUD jail chip and Ferro\'s text lead to the row', () => {
    // The chip's dialog carries the row under the bail, and still opens (with no pay button) when bail is out of reach.
    const main = src('public/js/main.js');
    const bail = main.slice(main.indexOf('async function bailPrompt'), main.indexOf('}', main.indexOf('if (ok) act(\'/jail/bail\'')));
    assert.match(bail, /blockerExtras\('jail', v, serverNow\(\)\)/);
    assert.match(bail, /if \(short && !row\)/, 'the old toast only when there is nothing to offer');
    assert.match(bail, /confirm: short \? '' :/);
    assert.match(bail, /extra: row \?/);
    assert.match(src('public/js/ui.js'), /\$\{confirm \? `<button[^`]*data-confirm-yes/, 'a dialog with no yes button');
    // A start from the dialog closes it under the stage.
    assert.match(src('public/js/play/kinds/yard.js'), /closest\?\.\('\.modal--outcome, \.modal--confirm'\)/);
    const call = PLAY_TEXTS.find((x) => x.id === 'jail.call');
    assert.equal(call.app, 'ops');
    assert.equal(call.label, 'Make your call');
  });

  test('the buttons say what each does, how many are left, and why not in the server\'s words', () => {
    const fresh = yardClient.yardRow(view(jailed()), T0);
    assert.match(fresh, /Make your call[\s\S]*−20% time and bail/);
    assert.match(fresh, /Slip an envelope[\s\S]*−30% time and bail\u00a0·\u00a0risky/);
    assert.equal((fresh.match(/class="is-left"/g) || []).length, 2);
    assert.doesNotMatch(fresh, / disabled/);
    const first = yardClient.yardRow(view(jailed({ yard: freshYard({ first: true }) })), T0);
    assert.doesNotMatch(first, /yard-envelope/, 'no envelope on the first sentence');
    const used = yardClient.yardRow(view(jailed({ yard: { ...freshYard(), call: 1, cut: 0.2 } })), T0);
    assert.match(used, /data-act="yard-call" disabled title="You made your call\. One per sentence\."/);
    assert.match(used, /Call made/);
    assert.match(used, /This sentence is 20% shorter\. It stops at 50%\./);
    const law = yardClient.yardRow(view(jailed({ crew: [member('lawyer')] })), T0);
    assert.match(law, /−35% time and bail\u00a0·\u00a0lawyer/);
    const short = yardClient.yardRow(view(jailed({ left: 40_000 })), T0);
    assert.match(short, /data-act="yard-envelope" disabled[\s\S]*Under 45 s left/);
    const capped = yardClient.yardRow(view(jailed({ yard: { ...freshYard(), cut: 0.5 } })), T0);
    assert.match(capped, /Half this sentence is gone/);
    // While the sirens wait: both buttons out, in the server's words, and awake again when the fuse is out.
    const chased = jailed();
    chased.plays.chase = { id: 'c-r1', runId: 'r1', opId: 'pickpocket', at: T0, until: T0 + 30_000, tutorial: false, started: false };
    const sirens = yardClient.yardRow(view(chased), T0);
    assert.match(sirens, /data-act="yard-call" disabled title="The sirens come first\."[\s\S]*Sirens first/);
    assert.match(sirens, /data-act="yard-envelope" disabled title="The sirens come first\."/);
    assert.ok(sirens.includes(`<i hidden data-cd="${T0 + 30_250}" data-cd-on="refresh"></i>`), sirens);
    assert.equal(yardClient.yardRow(view(chased), T0, { report: true }), '', 'nothing in a report while they wait');
    assert.doesNotMatch(yardClient.yardRow(view(chased), T0 + 31_000), / disabled/, 'a fuse past its end is gone');
    const two = yardClient.yardRow(view(jailed({ left: 400_000, span: 400_000 })), T0);
    assert.equal((two.match(/class="is-left"/g) || []).length, 3, 'one call and two envelopes');
    assert.match(src('public/css/play-yard.css'), /\.btn\.yard__btn \{\s*--h: 52px;[^}]*min-height: 52px/);
  });

  test('a live button goes out when the server would start refusing it: a silent countdown refreshes the page then', () => {
    const v = view(jailed());
    const until = v.state.jail.until;
    const row = yardClient.yardRow(v, T0);
    assert.ok(row.includes(`<i hidden data-cd="${until - YARD.call.minLeftMs}" data-cd-on="refresh"></i>`), row);
    assert.ok(row.includes(`<i hidden data-cd="${until - YARD.env.minLeftMs}" data-cd-on="refresh"></i>`), row);
    const spent = yardClient.yardRow(view(jailed({ yard: { ...freshYard(), call: 1, cut: 0.2 }, left: 40_000 })), T0);
    assert.match(spent, /data-act="yard-call" disabled/);
    assert.doesNotMatch(spent, /data-cd=/, 'a spent or short button has nothing to wait for');
    assert.match(src('public/js/main.js'), /onExpire\('refresh', \(\) => refreshSoon\(\)\)/);
  });

  test('a report taller than the screen scrolls so its buttons stay in reach; one that fits keeps today\'s look', () => {
    assert.match(src('public/css/play-yard.css'), /\.modal--outcome \.modal__panel\.is-tall \{ overflow: auto; \}/);
    assert.match(src('public/css/screens.css'), /\.modal--outcome \.modal__panel \{[^}]*overflow: visible;/, 'today\'s report is untouched');
    const panel = (scrollHeight, clientHeight, outcome = true) => {
      const on = new Set();
      return {
        isConnected: true, scrollHeight, clientHeight, on,
        closest: (sel) => (outcome && sel === '.modal--outcome' ? {} : null),
        classList: { toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)), contains: (c) => on.has(c) }
      };
    };
    const tall = panel(781, 690); // the chased report with the row at 360x740
    yardClient.fitReport(tall);
    assert.ok(tall.on.has('is-tall'));
    tall.scrollHeight = 640;
    yardClient.fitReport(tall);
    assert.ok(!tall.on.has('is-tall'), 'the row gone, the look back');
    const fits = panel(671, 671);
    yardClient.fitReport(fits);
    assert.ok(!fits.on.has('is-tall'));
    const other = panel(900, 600, false);
    yardClient.fitReport(other);
    assert.ok(!other.on.has('is-tall'), 'only the operation report');
    assert.match(src('public/js/play/kinds/chase.js'), /reportRow\(p\.panel, p\.modal\);\s*fitReport\(p\.panel\);/);
  });

  test('a bust or a raid that put the boss in County carries the row in its report, once any chase from it is settled', () => {
    const keep = store.offset;
    store.offset = T0 - Date.now(); // the report reads the server's clock
    try {
      const v = view(jailed());
      const busted = { type: 'busted', opId: 'package' };
      const [x, ...more] = kinds.outcomeExtra(busted, v);
      assert.equal(more.length, 0);
      assert.ok(!x.replacesStamp, 'beside the stamp, not in its place');
      assert.equal(typeof x.wire, 'function');
      assert.match(x.html, /^<div class="outcome__yard"><div class="yard yard--report" data-yard>/);
      assert.match(x.html, /data-act="yard-call"[\s\S]*Make your call/);
      assert.equal(kinds.outcomeExtra({ ...busted, type: 'raid' }, v).length, 1, 'a raid too');
      for (const type of ['success', 'botched']) assert.deepEqual(kinds.outcomeExtra({ ...busted, type }, v), [], type);
      assert.deepEqual(kinds.outcomeExtra(busted, freeView()), [], 'free: nothing');
      // Nothing to start right now (spent, or not worth it): no row in the report (the banner still says why).
      assert.deepEqual(kinds.outcomeExtra(busted, view(jailed({ yard: { ...freshYard({ first: true }), call: 1 } }))), []);
      assert.deepEqual(kinds.outcomeExtra(busted, view(jailed({ left: 20_000 }))), []);
      // SIRENS for this bust: not yet (the boss may still get away). A chase that is over, or another one: the row.
      const sirens = jailed();
      sirens.plays.chase = { id: 'c-r1', runId: 'r1', opId: 'package', at: T0, until: T0 + 30_000, tutorial: false, started: false };
      const chased = { ...busted, chase: { id: 'c-r1', until: T0 + 30_000, tutorial: false } };
      assert.deepEqual(kinds.outcomeExtra(chased, view(sirens)).filter((e) => /outcome__yard/.test(e.html)), []);
      assert.equal(kinds.outcomeExtra(chased, v).length, 1, 'the chase is settled');
      assert.match(src('public/js/play/kinds/chase.js'), /reportRow\(p\.panel, p\.modal\)/, 'The Getaway adds it when the chase lands');
      assert.match(src('public/css/play-yard.css'), /\.outcome__yard \{/);
    } finally {
      store.offset = keep;
    }
  });

  test('Ferro\'s texts from County wait until any chase from the bust is settled', async () => {
    const { deliverTexts } = await load('public/js/phonebook.js');
    const { storage } = await load('test/client-env.js');
    const phoned = (s) => {
      s.upgrades.burners = 1;
      s.phone = { booted: T0 - 60_000, got: {}, read: {} };
      return s;
    };
    const keep = store.view;
    try {
      const sirens = phoned(jailed());
      sirens.plays.chase = { id: 'c-r1', runId: 'r1', opId: 'package', at: T0, until: T0 + 30_000, tutorial: false, started: false };
      store.view = view(sirens);
      storage.clear();
      assert.deepEqual(deliverTexts(store.view).map((t) => t.id).filter((id) => id.startsWith('jail.')), [], 'not while the sirens wait');
      const boxed = phoned(jailed());
      store.view = view(boxed);
      storage.clear();
      const ids = deliverTexts(store.view).map((t) => t.id);
      assert.ok(ids.includes('jail.call') && ids.includes('jail.1'), ids.join(' '));
    } finally {
      store.view = keep;
      storage.clear();
    }
  });

  test('the stage looks, the stamps (CAUGHT looks BUSTED), the actions and the sounds', () => {
    assert.equal(kinds.stageLook({ kind: 'yard', engine: 'rotary', params: {} }, null, T0).title, 'Call Ferro');
    assert.equal(kinds.stageLook({ kind: 'yard', engine: 'guard', params: { practice: true } }, null, T0).title, 'Slip the Guard');
    assert.equal(kinds.stageLook({ kind: 'yard', engine: 'rotary', params: {} }, null, T0).icon, 'rotary-phone');
    assert.equal(typeof kinds.reportHook('yard'), 'function');
    for (const [type, label] of Object.entries({ CONNECTED: 'Connected', WRONG_NUMBER: 'Wrong number', SLIPPED: 'Slipped', CAUGHT: 'Caught' })) {
      assert.equal(kinds.stamps[type].label, label);
      assert.equal(YARD_COPY.stamps[type], label, 'the server stamps the same word');
      assert.ok(SOUNDS.includes(kinds.stamps[type].sound), type);
    }
    assert.match(kinds.stamps.CAUGHT.cls, /stamp--busted/);
    assert.deepEqual([kinds.stamps.CAUGHT.sound, kinds.stamps.SLIPPED.sound, kinds.stamps.WRONG_NUMBER.sound], ['busted', 'coins', 'deny']);
    assert.equal(typeof kinds.actions['yard-call'], 'function');
    assert.equal(typeof kinds.actions['yard-envelope'], 'function');
    // the renderers only play the game's own sounds
    for (const file of ['rotary', 'guard']) {
      const js = src(`public/js/play/engines/${file}.js`);
      for (const [, name] of js.matchAll(/sfx\('([a-z]+)'/g)) assert.ok(SOUNDS.includes(name), `${file}: ${name}`);
    }
    assert.match(src('public/js/play/engines/rotary.js'), /api\.sfx\('key'/);
    assert.match(src('public/js/play/engines/rotary.js'), /api\.sfx\('buzz'\)/);
    assert.match(src('public/js/play/engines/guard.js'), /api\.sfx\('key'/);
  });

  test('the envelope is hold to slide, the dial keeps a press made while it springs home, Done comes after the chips', () => {
    // GUARD: a finger held anywhere (the stage's press and release) slides at the felt's pace; nothing reads a drag,
    // so no stroke is thrown away and a resting thumb never twitches the envelope.
    const guard = src('public/js/play/engines/guard.js');
    assert.match(guard, /holdAcrossGo: true/);
    assert.match(guard, /press\(\) \{ hold\(true\); \}/);
    assert.match(guard, /release\(\) \{ hold\(false\); \}/);
    assert.doesNotMatch(guard, /pointermove|pointerdown|addEventListener\('pointer/, 'no drag code left');
    assert.match(guard, /let want = holding \|\| keyHold \? Infinity : 0;/);
    assert.match(guard, /data-slide-word/, 'the SLIDE plate in the thumb zone');
    assert.equal(GUARD_UI.tell, 'He turns: let go');
    // ROTARY: a hole pressed while the wheel is still coming home is kept and caught when it is back.
    const rot = src('public/js/play/engines/rotary.js');
    const take = rot.slice(rot.indexOf('function take('), rot.indexOf('if (practice && d !== expected())'));
    assert.match(take, /waiting = how\.auto \? \{ d, key: true \} : \{ d, pointerId: how\.pointerId, angle: how\.angle \}/);
    assert.match(rot, /if \(waiting && !grab && !spring && t >= lockUntil\)/);
    assert.ok(Number(rot.match(/^const RH = (\d+);/m)[1]) >= 24, 'finger holes 48 units across');
    // On an upright phone the dial's console keeps the height 44 px holes need (the art above gives way): 50% of a
    // 667 px screen holds a 268 px dial (45 px holes), and a 568 px screen drops the hint to fit one.
    const yardCss = src('public/css/play-yard.css');
    assert.match(yardCss, /@media \(max-width: 759px\) and \(min-height: 521px\) \{ \.stage--rotary \.stage__play \{ --deck: clamp\(250px, 50dvh, 340px\); \} \}/);
    assert.match(yardCss, /@container deck \(max-height: 299px\) \{ \.rot-pad > \.stage__hint \{ display: none; \} \}/);
    // The stage's report: line, chips, then Done in thumb reach.
    assert.match(src('public/js/play/kinds/yard.js'), /if \(fxs\) fxs\.after\(done\);/);
    // … right under the stamped art, not adrift in the middle of the tall zone the dial needed, with no empty box
    // left under them (the veil on the art alone, the zone's frame gone); centred beside it on a landscape screen.
    const css = src('public/css/play-yard.css');
    assert.match(css, /:is\(\.stage--rotary, \.stage--guard\) \.stage__after \{ justify-content: flex-start;/);
    assert.match(css, /:is\(\.stage--rotary, \.stage--guard\) \.stage__result \{ background: none; \}/);
    assert.match(css, /:is\(\.stage--rotary, \.stage--guard\) \.stage__stamp \{[^}]*background: linear-gradient/);
    assert.match(css, /:is\(\.stage--rotary, \.stage--guard\)\.has-result \.stage__thumb \{ background: none; box-shadow: none; \}/);
    assert.match(css, /@media \(max-height: 520px\) and \(min-width: 560px\) \{ :is\(\.stage--rotary, \.stage--guard\) \.stage__after \{ justify-content: center;/);
    // Esc or the X mid-round says the attempt is spent.
    assert.match(src('public/js/play/kinds/yard.js'), /toast\(w\.ref === 'call' \? YARD_UI\.hungUp : YARD_UI\.pulledBack/);
  });

  test('the envelope says LET GO once: the plate under the thumb, never a second lamp, rail or HUD saying it again', () => {
    // The art keeps FREEZE (while he looks) and the table is the only picture of the envelope; the thumb zone is the
    // hint and the plate, whose word follows his mood: HOLD while he looks away, LET GO from the keys until he does.
    const guard = src('public/js/play/engines/guard.js');
    for (const gone of ['grd-lamp', 'data-lamp', 'grd-rail', 'data-rail', 'grd__hud', 'data-state']) assert.ok(!guard.includes(gone), gone);
    assert.equal(GUARD_UI.still, undefined, 'no second "Let go" string');
    assert.match(guard, /const PLATE = \{\s*away: \[GUARD_UI\.hold, GUARD_UI\.holdSub\],\s*tell: \[GUARD_UI\.letGo, GUARD_UI\.tellSub\],\s*watch: \[GUARD_UI\.letGo, GUARD_UI\.letGoSub\]\s*\};/);
    assert.deepEqual([GUARD_UI.hold, GUARD_UI.holdSub, GUARD_UI.letGo, GUARD_UI.tellSub, GUARD_UI.letGoSub], ['Hold', 'to slide', 'Let go', 'he turns', 'he is looking']);
    // His mood reaches a screen reader as it changes, now that no visible line spells it out.
    assert.match(guard, /if \(was\) api\.say\(text\);/);
    // The envelope's way along the felt drives the plate's hairline, not a track of its own.
    assert.match(guard, /pad\.style\.setProperty\('--p'/);
    const css = src('public/css/play-yard.css');
    for (const gone of ['.grd-lamp', '.grd-rail', '.grd__hud']) assert.ok(!css.includes(gone), gone);
    assert.match(css, /\.grd-slide::after \{[^}]*width: calc\(var\(--p\) \* \(100% - 56px\)\)/);
  });

  test("the sentence card: County's clock before and after the move, always apart by the chip's figure", () => {
    const { sentenceClock, sentenceHtml, YARD_UI } = yardClient;
    const secs = (x) => 60 * Number(x.split(':')[0]) + Number(x.split(':')[1]);
    // The chip counts whole seconds rounded up (util.js clock); the two figures stay exactly that far apart at any
    // instant, however the clock's milliseconds fall.
    for (const [until, ms] of [[T0 + 90_000, -18_400], [T0 + 125_000, 59_245], [T0 + 61_000, 59_245], [T0 + 200_123, -5137], [T0 + 30_999, -1]]) {
      const c = sentenceClock(until, ms, T0);
      assert.equal(c.step, Math.sign(ms) * secs(clock(Math.abs(ms) / 1000)) * 1000, 'the step is the chip');
      assert.equal(c.free, false);
      for (let t = T0; t < T0 + 30_000; t += 777) {
        const was = clock(Math.max(0, c.at(0, t)) / 1000);
        const now = clock(Math.max(0, c.at(1, t)) / 1000);
        // (until one of them reaches 0:00: a catch on a clock about to run out strikes through a 0:00)
        if (c.at(0, t) > 0 && c.at(1, t) > 0) assert.equal(secs(now) - secs(was), c.step / 1000, `${was} → ${now}`);
      }
      assert.equal(c.at(1, T0), until - T0);
      assert.equal(c.wasUntil, until - c.step, "the struck figure is a countdown to the term's old end");
    }
    // A call that cut the last seconds: the boss walked, and the card counts the cut down to nothing.
    const out = sentenceClock(T0 - 1, -4_200, T0);
    assert.deepEqual([out.free, out.step, out.at(0, T0), out.at(1, T0)], [true, -5000, 5000, 0]);

    const jail = { since: T0 - 60_000, until: T0 + 90_000, bail: 1000, yard: { ...freshYard(), cut: 0.2 } };
    const cut = sentenceHtml({ jail, now: T0, ms: -18_400, meter: true });
    assert.match(cut, /<s class="yard-clock__was" data-cd="\d+" data-cd-fmt="clock" data-cd-done="0:00">1:49<\/s>/);
    assert.ok(cut.includes(`data-cd="${T0 + 90_000 + 19_000}"`), 'the struck figure ticks toward the old end');
    assert.match(cut, /<b class="yard-clock__now" data-yard-now>1:49<\/b>/, 'the big figure starts at the old time and rolls');
    assert.ok(cut.includes(`<b data-bail>${formatMoney(bailCost(jail, T0))}</b>`), "the bail at today's price, live");
    assert.match(cut, /class="yard-clock__meter" style="--cut:0\.400"/);
    assert.ok(cut.includes(YARD_UI.cut(20)));
    assert.ok(cut.includes(YARD_UI.clockKicker));
    // At the 50% stop the note says so; a chase has no meter; nothing moved: just the clock, no struck figure.
    assert.ok(sentenceHtml({ jail: { ...jail, yard: { ...freshYard(), cut: 0.5 } }, now: T0, ms: -1000, meter: true }).includes(YARD_UI.cappedNote));
    const chase = sentenceHtml({ jail, now: T0, ms: 16_000 });
    assert.ok(!chase.includes('yard-clock__meter') && !chase.includes('yard-clock__note'));
    assert.match(chase, /yard-clock__was[^>]*>1:14</);
    const still = sentenceHtml({ jail, now: T0, ms: 0, meter: true });
    assert.ok(!still.includes('yard-clock__was'));
    assert.match(still, /data-yard-now>1:30</);
    // Walked free on the call: no ticking, no bail; out of County with nothing moved: no card at all.
    const walked = sentenceHtml({ jail: { ...jail, until: T0 - 1 }, now: T0, ms: -4_200, meter: true });
    assert.ok(!walked.includes('data-cd') && !walked.includes('data-bail'));
    assert.equal(sentenceHtml({ jail: null, now: T0, ms: 0 }), '');
    assert.equal(sentenceHtml({ jail: { ...jail, until: T0 - 1 }, now: T0, ms: 0 }), '');
    assert.equal(copyCheck('sentence card', [cut, walked].map((h) => h.replace(/<[^>]+>/g, ' '))), true);

    // On the stage it comes after the chips, before Done; the yard's stamps fit the art at 390 px.
    const js = src('public/js/play/kinds/yard.js');
    assert.match(js, /const card = sentenceCard\(\{ ms: \(rep\.effects \|\| \[\]\)\.find\(\(e\) => e\.k === 'jail'\)\?\.v \|\| 0, meter: true \}\);\s*if \(card\) done\.before\(card\);/);
    // It lands whether or not it rolls (a cut of nothing, reduced motion), before the stage puts it on the page.
    assert.match(js, /if \(!c\.step \|\| reduced\) land\(\);/);
    assert.doesNotMatch(js.slice(js.indexOf('const land = () => {'), js.indexOf('const reduced')), /isConnected/);
    const css = src('public/css/play-yard.css');
    assert.match(css, /:is\(\.stage--rotary, \.stage--guard\) \.stage__stamp \.stamp \{ font-size: 32px; \}/);
    // A desk keeps the zone as tall as the result needs, so the sheet does not jump when the card lands.
    assert.match(css, /@media \(min-width: 760px\) and \(min-height: 760px\) \{ :is\(\.stage--rotary, \.stage--guard\) \.stage__thumb \{ min-height: 350px; \} \}/);
  });
});

describe('Do Your Time copy', () => {
  test('number and span words', () => {
    assert.deepEqual([numberWords(1), numberWords(21), numberWords(40), numberWords(140)], ['one', 'twenty-one', 'forty', '140']);
    assert.deepEqual([spanWords(1000), spanWords(-21_000), spanWords(58_400), spanWords(240_000)], ['one second', 'twenty-one seconds', 'fifty-nine seconds', 'four minutes']);
    // Seconds round up, as the stage's chip and the jail clock count them (util.js clock): the line and the chip under
    // it never disagree by a second (a 59.245 s catch is the chip's +1:00, a 5.137 s cut its −0:06).
    assert.deepEqual([spanWords(59_245), spanWords(5137), spanWords(-21_000.4), spanWords(400)], ['one minute', 'six seconds', 'twenty-two seconds', 'one second']);
    for (let ms = 1000; ms < 60_000; ms += 137) {
      const chip = clock(ms / 1000);
      const secs = Number(chip.split(':')[1]) + 60 * Number(chip.split(':')[0]);
      assert.equal(spanWords(ms), secs < 60 ? `${numberWords(secs)} second${secs === 1 ? '' : 's'}` : 'one minute', `${ms} ms is the chip's ${chip}`);
    }
    // From a minute on, to the nearest half minute, so the words agree with the chip (−1:29 is a minute and a half).
    assert.deepEqual([spanWords(60_000), spanWords(74_000), spanWords(89_000), spanWords(105_000), spanWords(150_000), spanWords(275_000)],
      ['one minute', 'one minute', 'a minute and a half', 'two minutes', 'two and a half minutes', 'four and a half minutes']);
  });

  test("the inmate phone's placard: its small print fits on the cream label", () => {
    // The label is a 74-unit card on the steel box. Special Elite advances about half an em a letter (0.52 measured
    // in the browser), so a line longer than the label spills onto the steel and under the handset's clip.
    const label = Number(src('public/js/play/engines/rotary.js').match(/<rect x="55" y="43" width="(\d+)"/)[1]);
    const size = Number(src('public/css/play-yard.css').match(/\.rot__plate-b \{ font: 400 ([\d.]+)px/)[1]);
    const wide = ROTARY_UI.plateSub.length * size * 0.55;
    assert.ok(wide <= label - 4, `"${ROTARY_UI.plateSub}" is about ${wide.toFixed(0)} units on a ${label}-unit label`);
  });

  test('every string the feature shows passes the copy check', () => {
    const filled = [1000, 21_000, 300_000].flatMap((ms) => Object.values(YARD_COPY).filter((v) => typeof v === 'string' && v.includes('{'))
      .map((v) => v.replace('{Span}', spanWords(ms)).replace('{span}', spanWords(ms))));
    assert.equal(copyCheck('yard server copy', { ...YARD_COPY, filled }), true);
    const whys = [];
    const sirens = jailed();
    sirens.plays.chase = { id: 'c-r1', runId: 'r1', opId: 'pickpocket', at: T0, until: T0 + 30_000, tutorial: false, started: false };
    for (const opts of [{ yard: freshYard({ first: true }) }, { yard: { ...freshYard(), call: 1, env: 1 } }, { yard: { ...freshYard(), cut: 0.5 } }, { left: 20_000 }, { left: 40_000 }, sirens]) {
      const o = yardOptions(opts === sirens ? sirens : jailed(opts), T0);
      whys.push(o.call.why, o.env.why);
    }
    assert.equal(copyCheck('yard refusals', whys.filter(Boolean)), true);
    const ui = yardClient.YARD_UI;
    const lines = Object.entries(ui).flatMap(([, v]) => (typeof v === 'function' ? [v(20, true), v(35, false)] : [v]));
    assert.equal(copyCheck('yard page copy', lines), true);
    assert.equal(copyCheck('yard stamps', Object.fromEntries(Object.entries(kinds.stamps).map(([k, s]) => [k, s.label]))), true);
    assert.equal(copyCheck('rotary copy', ROTARY_UI), true);
    assert.equal(copyCheck('guard copy', GUARD_UI), true);
    assert.equal(copyCheck('jail.call', PLAY_TEXTS.find((t) => t.id === 'jail.call').text), true);
    // no word of the trade's slang or the racket's id anywhere in the feature's files
    for (const file of ['public/js/play/kinds/yard.js', 'public/js/play/engines/rotary.js', 'public/js/play/engines/guard.js', 'server/game/kinds/yard.js', 'shared/play/yard.js']) {
      assert.doesNotMatch(src(file), /\bpimp|\bvice\b/i, file);
    }
  });
});
