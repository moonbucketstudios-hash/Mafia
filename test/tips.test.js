// Street Tips (docs/plays/tips.md, PLAN §3.2): the WHACK and MONTE engines, the offer spawner (presence only, the
// scripted first tip, the gap, no kind twice running, the fuses, the gates and the daily cap), taking and passing,
// every grader at its edges, the payouts and their caps, the Monte walk-or-double, the hourly relief cap, the HTTP
// routes, the dev helper, and a copy check over every string the feature shows.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { PLAY } from '../server/game/play.js';
import { kindFor, registerKind, unregisterKind } from '../server/game/kinds/index.js';
import tipKind, { TIPS, TIP_KINDS, FIRST_TIP, QUIET_LINE, TIP_ERRORS, eligibleKinds, rpmParams, spawnTip, makeTipKind } from '../server/game/kinds/tips.js';
import { dayAdd, dayTotal } from '../server/game/day.js';
import { buildView } from '../server/game/view.js';
import { copyCheck } from '../server/game/copycheck.js';
import { engineFor } from '../shared/play/index.js';
import { gradeRound } from '../shared/play/core.js';
import { WHACK, popAt } from '../shared/play/whack.js';
import { MONTE, slotsAfter, queenSlot, cardsAt } from '../shared/play/monte.js';
import { POUR, fillAt } from '../shared/play/pour.js';
import { HOLD, bonusAt } from '../shared/play/hold.js';
import { isLive } from '../shared/play/features.js';
import { streetMinute, typicalSlots } from '../shared/formulas.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, member, T0, MIN, HOUR } from './helpers.js';
import { boot, client } from './http-helpers.js';
import { inputsFor as gradeInputs } from './play-inputs.js';
import { load, src, storage } from './client-env.js';

const whack = engineFor('whack');
const monte = engineFor('monte');
const boom = () => { throw new Error('drew from rng'); };
const throwsGame = (fn, re, code) => assert.throws(
  fn,
  (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code),
  `expected GameError ${re} ${code || ''}`
);
const RUNNER = 60;
const HUSTLER = 250;

/** A boss past the tutorial (the spawner's first gate), optionally with some respect, heat and crew. */
function boss(over = {}) {
  const s = newState(over);
  s.flags.tutorialDone = true;
  return s;
}
/** A presence tick (GET /api/state). */
const poll = (s, now, seed = 3) => E.tick(s, now, seededRandom(seed), { present: true }).state;
/** A tip of `kind` on the street now, as the spawner would deal it. */
function offered(s, kind, now = T0, seed = 5) {
  const out = structuredClone(s);
  spawnTip(out, now, seededRandom(seed), kind);
  return out;
}
/** Takes the offer on the street. → { state, play } */
function take(s, now = T0, seed = 9, extra = {}) {
  const out = E.startPlay(s, now, seededRandom(seed), { kind: 'tip', ref: s.tips.offer.id, ...extra });
  return { state: out.state, play: out.result.play, result: out.result };
}
/** When a finish with these inputs is honest: after the floor and the last input, plus a beat. */
function honestAt(play, inputs) {
  const eng = engineFor(play.engine);
  const times = eng.times(eng.sanitize(inputs));
  return play.goAt + Math.max(eng.floorMs(play.params), times.length ? times[times.length - 1] : 0) + 100;
}
const ideal = (play) => engineFor(play.engine).ideal(play.params);
function finish(s, play, inputs, now = honestAt(play, inputs)) {
  const out = E.finishPlay(s, now, seededRandom(1), { id: play.id, inputs });
  return { state: out.state, report: out.result.report };
}
const eff = (report, k) => report.effects.find((e) => e.k === k)?.v ?? 0;
/** Not a practice round any more on these engines and looks (practice floors a MISS at GOOD). */
function seasoned(s) {
  for (const id of ['lift', 'pour', 'pour:rpm', 'scan', 'monte']) s.plays.seen[id] = 5;
  return s;
}
/** A yank from rest: he turns at once (a LIFT MISS, fumbled). */
const YANK = Object.freeze({ path: [[40, 0], [80, 160]] });
/** POUR hold (ms from GO) that lands the gauge on `rpm` for this bag. */
const holdFor = (bag, rpm, exp = POUR.exp) => Math.max(1, Math.round(bag.hit * (rpm / bag.g) ** (1 / exp) - bag.drift));

// ───────────────────────────── the engines ─────────────────────────────

describe('WHACK: the snitch in the window', () => {
  test('the same seed deals the same five pops, never the same window twice running, about six seconds long', () => {
    for (const seed of [1, 2, 99, 12345, 4_000_000_000]) {
      const p = whack.gen(seed, {});
      assert.deepEqual(whack.gen(seed, {}), p);
      assert.equal(p.pops.length, WHACK.pops);
      assert.equal(p.windows, 6);
      assert.ok(p.pops[0].at >= WHACK.firstMs[0] && p.pops[0].at <= WHACK.firstMs[1]);
      for (let k = 0; k < p.pops.length; k++) {
        const pop = p.pops[k];
        assert.ok(pop.w >= 0 && pop.w < 6 && Number.isInteger(pop.w));
        assert.ok(pop.ms >= WHACK.popMs[0] && pop.ms <= WHACK.popMs[1]);
        if (k) {
          assert.notEqual(pop.w, p.pops[k - 1].w);
          const rest = pop.at - (p.pops[k - 1].at + p.pops[k - 1].ms);
          assert.ok(rest >= WHACK.restMs[0] && rest <= WHACK.restMs[1], 'pops never overlap');
        }
      }
      assert.equal(p.limitMs, p.pops[4].at + p.pops[4].ms + WHACK.tailMs);
      assert.ok(p.limitMs > 3000 && p.limitMs < 6500, `limit ${p.limitMs}`);
      assert.equal(popAt(p, p.pops[2].at), 2);
      assert.equal(popAt(p, p.pops[2].at + p.pops[2].ms + 40), -1);
      assert.equal(popAt(p, p.pops[2].at + p.pops[2].ms + 40, { grace: true }), 2);
    }
  });

  test('five hits is PERFECT, three or four is GOOD, an empty window costs half, each pop counts once', () => {
    const p = whack.gen(7, {});
    const hit = (k, d = 10) => ({ w: p.pops[k].w, at: p.pops[k].at + d });
    const empty = (k) => ({ w: (p.pops[k].w + 3) % 6, at: p.pops[k].at + 20 });
    const g = (hits) => whack.grade(p, { hits });
    assert.equal(whack.grade(p, whack.ideal(p)).grade, 'PERFECT');
    assert.deepEqual(g([0, 1, 2, 3, 4].map((k) => hit(k))).marks, ['hit', 'hit', 'hit', 'hit', 'hit']);
    assert.equal(g([0, 1, 2, 3].map((k) => hit(k))).grade, 'GOOD');
    assert.equal(g([0, 1, 2].map((k) => hit(k))).grade, 'GOOD');
    assert.equal(g([0, 1].map((k) => hit(k))).grade, 'MISS');
    const wild = g([hit(0), empty(1), hit(1, 30), hit(2), hit(3), hit(4)]);
    assert.equal(wild.score, 4.5);
    assert.equal(wild.wild, 1);
    assert.equal(wild.grade, 'GOOD', 'one wild tap spoils a perfect');
    // A second tap on a pop already hit is wild.
    const twice = g([hit(0, 10), hit(0, 120), hit(1), hit(2)]);
    assert.equal(twice.score, 2.5);
    assert.equal(twice.grade, 'MISS');
    // Edges: the moment he shows counts, the end of the grace counts, a millisecond later is wild; before he shows too.
    const pop = p.pops[1];
    assert.deepEqual(g([{ w: pop.w, at: pop.at }]).marks[1], 'hit');
    assert.deepEqual(g([{ w: pop.w, at: pop.at + pop.ms + WHACK.graceMs }]).marks[1], 'hit');
    assert.equal(g([{ w: pop.w, at: pop.at + pop.ms + WHACK.graceMs + 1 }]).wild, 1);
    assert.equal(g([{ w: pop.w, at: pop.at - 1 }]).wild, 1);
    // Taps after the limit count for nothing, either way.
    assert.deepEqual(g([{ w: 0, at: p.limitMs + 1 }]).parts, [0, 0, 0, 0, 0]);
    // No taps at all: a MISS.
    assert.equal(whack.grade(p, undefined).grade, 'MISS');
    assert.equal(whack.grade(p, {}).grade, 'MISS');
  });

  test('malformed taps get the worst grade, and the generic rules hold (70 ms apart, at most 8, the floor)', () => {
    const p = whack.gen(11, {});
    for (const bad of [null, [], 'x', { hits: 'x' }, { hits: [{ w: 6, at: 10 }] }, { hits: [{ w: 1.5, at: 10 }] }, { hits: [{ w: -1, at: 10 }] },
      { hits: [{ w: 1, at: 'x' }] }, { hits: [{ w: 1, at: Infinity }] }, { hits: [[1, 10]] }, { hits: [null] }]) {
      assert.equal(whack.grade(p, bad).fault, 'malformed', JSON.stringify(bad));
    }
    const end = p.limitMs;
    assert.equal(gradeRound(whack, p, { hits: [{ w: 0, at: 100 }, { w: 1, at: 160 }] }, end).fault, 'gap');
    assert.equal(gradeRound(whack, p, { hits: [{ w: 0, at: -5 }] }, end).fault, 'time');
    const nine = Array.from({ length: 9 }, (_, i) => ({ w: i % 6, at: 100 + i * 100 }));
    assert.equal(gradeRound(whack, p, { hits: nine }, end).fault, 'count');
    assert.equal(gradeRound(whack, p, whack.ideal(p), p.pops[4].at - 1).fault, 'early', 'nobody finishes before the last pop');
    assert.equal(gradeRound(whack, p, whack.ideal(p), end).grade, 'PERFECT');
    assert.deepEqual(whack.sanitize({ hits: [{ w: 2, at: 5, x: 1 }] }), { hits: [{ w: 2, at: 5 }] });
  });

  test('practice shows every pop 1.35× longer and floors at GOOD; reduced motion changes no timing', () => {
    const p = whack.gen(5, {});
    const pr = whack.gen(5, { practice: true });
    for (let k = 0; k < 5; k++) assert.ok(Math.abs(pr.pops[k].ms - p.pops[k].ms * WHACK.practice.pop) <= 1);
    assert.equal(whack.grade(pr, {}).grade, 'GOOD');
    const red = whack.gen(5, { reduced: true });
    assert.equal(red.reduced, true);
    assert.deepEqual(red.pops, p.pops);
    assert.equal(red.limitMs, p.limitMs);
  });
});

describe('MONTE: three cards on a crate', () => {
  test('the same seed deals the same shuffle; each level has more swaps in less time, never the same pair running', () => {
    for (const seed of [1, 2, 99, 12345]) {
      for (const level of [0, 1, 2]) {
        const p = monte.gen(seed, { level });
        assert.deepEqual(monte.gen(seed, { level }), p);
        const [lo, hi, span] = MONTE.levels[level];
        assert.ok(p.swaps.length >= lo && p.swaps.length <= hi, `level ${level}: ${p.swaps.length} swaps`);
        assert.equal(p.shuffleEnd - (MONTE.showMs + MONTE.flipMs), span);
        assert.equal(p.openAt, p.shuffleEnd + MONTE.openAfterMs);
        assert.equal(p.limitMs, p.shuffleEnd + MONTE.pickMs);
        for (let k = 1; k < p.swaps.length; k++) {
          const [a, b] = [p.swaps[k], p.swaps[k - 1]];
          assert.ok(!(a.a === b.a && a.b === b.b), 'never the same pair twice running');
          assert.ok(a.at >= b.at + b.ms, 'one swap at a time');
        }
        assert.ok(p.start >= 0 && p.start <= 2);
        assert.equal(slotsAfter(p, 0)[p.start], 0, 'the queen starts where she is shown');
        assert.equal(queenSlot(p), slotsAfter(p).indexOf(0));
        const end = cardsAt(p, p.shuffleEnd + 1);
        assert.equal(end.swap, -1);
        assert.equal(Math.round(end.at[0]), queenSlot(p), 'what the page draws is where the queen is');
      }
    }
    // A Dealer slows it by 10%; slow is held to 1.5.
    assert.equal(monte.gen(3, { slow: 1.1 }).shuffleEnd - 1000, 3300);
    assert.equal(monte.gen(3, { slow: 9 }).shuffleEnd - 1000, 4500);
    assert.equal(monte.gen(3, { reduced: true }).shuffleEnd, monte.gen(3, {}).shuffleEnd, 'reduced motion is never slower');
  });

  test('the queen is PERFECT, any other card or none is a MISS, a pick before the shuffle ends is the worst grade', () => {
    const p = monte.gen(21, {});
    const q = queenSlot(p);
    assert.equal(monte.grade(p, monte.ideal(p)).grade, 'PERFECT');
    assert.deepEqual(monte.grade(p, { pick: q, at: p.limitMs }).marks, ['queen'], 'the last moment counts');
    assert.deepEqual(monte.grade(p, { pick: q, at: p.limitMs + 1 }).marks, ['none'], 'after the limit: no pick');
    assert.deepEqual(monte.grade(p, { pick: (q + 1) % 3, at: p.openAt }).marks, ['wrong']);
    assert.equal(monte.grade(p, { pick: (q + 1) % 3, at: p.openAt }).grade, 'MISS');
    assert.equal(monte.grade(p, {}).grade, 'MISS');
    assert.equal(monte.grade(p, undefined).grade, 'MISS');
    assert.equal(monte.grade(p, { pick: q, at: p.openAt - 1 }).fault, 'early');
    for (const bad of [null, [], { pick: 3, at: 4000 }, { pick: -1, at: 4000 }, { pick: 1.5, at: 4000 }, { pick: '1', at: 4000 }, { pick: 1 }, { at: 4000, pick: null }]) {
      assert.equal(monte.grade(p, bad).fault, 'malformed', JSON.stringify(bad));
    }
    assert.equal(gradeRound(monte, p, monte.ideal(p), p.openAt - 1).fault, 'early', 'a finish before the pick opens');
    assert.equal(gradeRound(monte, p, monte.ideal(p), p.openAt + 50).grade, 'PERFECT');
    // A practice round would floor a MISS at GOOD: the street never deals one (see the kind).
    assert.equal(monte.grade(monte.gen(21, { practice: true }), {}).grade, 'GOOD');
  });
});

// ───────────────────────────── the spawner ─────────────────────────────

describe('the spawner', () => {
  test('Street Tips is live; the kind is no stub and has its hooks', () => {
    assert.equal(isLive('tip'), true);
    assert.equal(kindFor('tip'), tipKind);
    assert.notEqual(tipKind.stub, true);
    for (const h of ['start', 'finish', 'forfeit', 'expire', 'next', 'pass', 'housekeeping']) assert.equal(typeof tipKind[h], 'function', h);
  });

  test('no presence, no tip: the sweep and every action leave the street alone and draw nothing', () => {
    const s = boss();
    s.tips.nextAt = T0 - 1;
    const swept = E.tick(s, T0 + 1000, boom).state;
    assert.equal(swept.tips.offer, null);
    assert.equal(swept.tips.n, 0);
    const acted = E.layLow(s, T0 + 1000, seededRandom(1), { on: false }).state;
    assert.equal(acted.tips.offer, null);
    // The first presence tick past the tutorial schedules the scripted tip 90 s out, with no draw either.
    const fresh = boss();
    const first = E.tick(fresh, T0 + 1000, boom, { present: true }).state;
    assert.equal(first.tips.nextAt, T0 + 1000 + TIPS.firstMs);
    assert.equal(first.tips.offer, null);
    assert.equal(E.tick(first, T0 + 1000 + TIPS.firstMs - 1, boom, { present: true }).state.tips.offer, null, 'not a moment early');
  });

  test('the first tip is the scripted Fat Wallet from Rosa, 90 s later, with the coach line', () => {
    const s = poll(boss(), T0);
    const at = T0 + TIPS.firstMs;
    const t = poll(s, at);
    const o = t.tips.offer;
    assert.equal(o.kind, 'wallet');
    assert.equal(o.title, FIRST_TIP.title);
    assert.equal(o.line, FIRST_TIP.line);
    assert.equal(o.from, 'bartender');
    assert.equal(o.coach, FIRST_TIP.coach);
    assert.equal(o.first, true);
    assert.equal(o.fresh, true);
    assert.equal(o.until, at + TIPS.fuseMs.wallet);
    assert.equal(o.move, 'Lift it');
    assert.equal(o.heat, 2);
    assert.ok(o.minutes >= 1.5 && o.minutes <= 2.5);
    assert.equal(o.clean, Math.round(o.minutes * streetMinute(0)));
    assert.equal(o.perfect, Math.round(o.clean * 1.5));
    assert.ok(o.clean >= 630 && o.clean <= 1050 && o.perfect <= 1575, `${o.clean} / ${o.perfect}`);
    assert.equal(o.respect, Math.round(8 * o.minutes));
    assert.equal(t.tips.n, 1);
    assert.equal(t.tips.lastKind, 'wallet');
    assert.deepEqual(t.tips.kinds, ['wallet']);
    assert.ok(t.tips.gap >= 240_000 && t.tips.gap <= 420_000);
    assert.equal(t.tips.nextAt, o.until + t.tips.gap);
    assert.equal(dayTotal(t, at, 'tips'), 1);
    // One offer at a time: more polls change nothing while it burns.
    const again = poll(poll(t, at + 10_000), at + 20_000);
    assert.deepEqual(again.tips, t.tips);
    // An existing boss (no nextAt yet, well past the tutorial, any rank) gets the same scripted wallet.
    const old = boss({ respect: 5000 });
    const firstOld = poll(poll(old, T0), T0 + TIPS.firstMs).tips.offer;
    assert.equal(firstOld.kind, 'wallet');
    assert.equal(firstOld.title, FIRST_TIP.title);
  });

  test('no spawn in the tutorial, during an event, in jail, with a play or a choice open, or past the daily cap', () => {
    const due = (over = {}) => {
      const s = boss(over);
      s.tips.nextAt = T0;
      s.tips.n = 3;
      return s;
    };
    const tut = due();
    tut.flags.tutorialDone = false;
    assert.equal(poll(tut, T0 + 1000).tips.offer, null, 'tutorial');
    const ev = due();
    ev.event = { id: 'last_call', options: [] };
    assert.equal(E.tick(ev, T0 + 1000, seededRandom(1), { present: true }).state.tips.offer, null, 'event');
    assert.equal(poll(due({ jail: { since: T0 - 1000, until: T0 + HOUR } }), T0 + 1000).tips.offer, null, 'jail');
    const open = due();
    const drill = E.startPlay(open, T0, seededRandom(2), { kind: 'drill', ref: 'needle', dev: true }).state;
    assert.equal(poll(drill, T0 + 500).tips.offer, null, 'a play is open');
    const capped = due();
    for (let h = 0; h < 24; h++) dayAdd(capped, T0 - h * HOUR, 'tips', h < 20 ? 2 : 0);
    assert.equal(dayTotal(capped, T0, 'tips'), 40);
    const quiet = poll(capped, T0 + 1000);
    assert.equal(quiet.tips.offer, null, 'past the cap');
    assert.equal(quiet.tips.quietAt, T0 + 1000);
    assert.equal(quiet.log.filter((l) => l.text === QUIET_LINE).length, 1, "Rosa's line, once");
    const later = poll(poll(quiet, T0 + 60_000), T0 + 120_000);
    assert.equal(later.log.filter((l) => l.text === QUIET_LINE).length, 1, 'and only once');
    // Once the oldest hours roll off the books, the street wakes up again.
    const woke = poll(later, T0 + 5 * HOUR);
    assert.ok(woke.tips.offer, 'the ledger rolled');
    // In good order, the same boss gets a tip.
    assert.ok(poll(due(), T0 + 1000).tips.offer);
  });

  test('never the same kind twice running; a Street Rat sees wallets and engines; the gap is 4-7 minutes', () => {
    let s = poll(boss(), T0);
    let now = T0 + TIPS.firstMs;
    const kinds = [];
    const gaps = [];
    for (let i = 0; i < 30; i++) {
      s = poll(s, now, 100 + i);
      const o = s.tips.offer;
      assert.ok(o, `tip ${i}`);
      kinds.push(o.kind);
      gaps.push(s.tips.gap);
      s = E.passPlay(s, now + 1000, seededRandom(1), { kind: 'tip', ref: o.id }).state;
      assert.equal(s.tips.nextAt, now + 1000 + s.tips.gap);
      assert.equal(poll(s, s.tips.nextAt - 1).tips.offer, null, 'not before the gap is up');
      now = s.tips.nextAt;
    }
    for (let i = 1; i < kinds.length; i++) assert.notEqual(kinds[i], kinds[i - 1]);
    assert.deepEqual([...new Set(kinds)].sort(), ['engine', 'wallet']);
    assert.ok(gaps.every((g) => g >= 240_000 && g <= 420_000));
    assert.ok(new Set(gaps).size > 10, 'the gap is seeded');
  });

  test('the Snitch: Runner and up, only at heat 20 or laying low, at most once per 15 minutes; laying low, only him', () => {
    const runner = boss({ respect: RUNNER, heat: 30 });
    runner.tips.n = 1;
    assert.deepEqual(eligibleKinds(runner, T0), ['wallet', 'engine', 'snitch']);
    assert.deepEqual(eligibleKinds(boss({ respect: RUNNER, heat: 19 }), T0), ['wallet', 'engine'], 'not below heat 20');
    assert.deepEqual(eligibleKinds(boss({ respect: 59, heat: 50 }), T0), ['wallet', 'engine'], 'not for a Street Rat');
    runner.tips.snitchAt = T0 - 14 * MIN;
    assert.deepEqual(eligibleKinds(runner, T0), ['wallet', 'engine'], 'one per 15 minutes');
    runner.tips.snitchAt = T0 - 15 * MIN;
    assert.ok(eligibleKinds(runner, T0).includes('snitch'));
    const low = boss({ respect: RUNNER, heat: 5, layLowUntil: T0 + 10 * MIN });
    assert.deepEqual(eligibleKinds(low, T0), ['snitch'], 'laying low: the snitch only, at any heat');
    low.tips.lastKind = 'snitch';
    assert.deepEqual(eligibleKinds(low, T0), [], 'and never twice running');
    assert.deepEqual(eligibleKinds(boss({ heat: 50, layLowUntil: T0 + 10 * MIN }), T0), [], 'a Street Rat laying low: nothing');
    // The spawner keeps the spacing.
    let s = boss({ respect: RUNNER, heat: 40 });
    s.tips.n = 1;
    s.tips.nextAt = T0;
    const spawned = [];
    let now = T0;
    for (let i = 0; i < 40; i++) {
      s.heat = 40;
      s = poll(s, now, 200 + i);
      if (s.tips.offer) {
        spawned.push([s.tips.offer.kind, now]);
        s = E.passPlay(s, now, seededRandom(1), { kind: 'tip', ref: s.tips.offer.id }).state;
      }
      now = Math.max(now + 30_000, s.tips.nextAt);
    }
    const snitches = spawned.filter(([k]) => k === 'snitch').map(([, t]) => t);
    assert.ok(snitches.length >= 2, `snitches ${snitches.length}`);
    for (let i = 1; i < snitches.length; i++) assert.ok(snitches[i] - snitches[i - 1] >= 15 * MIN);
    assert.equal(spawned.find(([k]) => k === 'snitch') && TIP_KINDS.snitch.name, 'Snitch in the Window');
    // Laying low clears a waiting wallet (it could not be taken), and the scripted first tip waits.
    const waiting = offered(boss(), 'wallet');
    const lying = E.layLow(waiting, T0 + 1000, seededRandom(1), { on: true }).state;
    assert.equal(E.tick(lying, T0 + 2000, boom).state.tips.offer, null);
    const lowFirst = poll(poll(boss({ layLowUntil: T0 + HOUR }), T0), T0 + TIPS.firstMs);
    assert.equal(lowFirst.tips.offer, null);
    assert.equal(lowFirst.tips.n, 0);
  });

  test('Three-Card Monte: Hustler and up, only with the stake in hand', () => {
    const h = boss({ respect: HUSTLER, stash: 5000 });
    h.tips.n = 1;
    assert.ok(eligibleKinds(h, T0).includes('monte'));
    assert.ok(!eligibleKinds(boss({ respect: HUSTLER, stash: 100 }), T0).includes('monte'));
    assert.ok(!eligibleKinds(boss({ respect: RUNNER, stash: 1e6 }), T0).includes('monte'));
    const o = offered(h, 'monte').tips.offer;
    const sm = streetMinute(2);
    assert.equal(o.stake, Math.round(0.5 * sm));
    assert.deepEqual(o.pots, [1, 2, 4].map((p) => Math.round(p * sm)));
    assert.equal(o.clean, o.pots[0]);
    assert.equal(o.perfect, o.pots[2]);
    assert.equal(o.until, T0 + TIPS.fuseMs.monte);
  });

  test('fuses: 50 s wallet, 60 s engine and monte, 40 s snitch, +5 s with an idle Lookout; a burnt fuse goes on any tick', () => {
    for (const [kind, ms] of Object.entries(TIPS.fuseMs)) assert.equal(offered(boss(), kind).tips.offer.until, T0 + ms, kind);
    assert.deepEqual(TIPS.fuseMs, { wallet: 50_000, engine: 60_000, snitch: 40_000, monte: 60_000 });
    const look = member('lookout');
    assert.equal(offered(boss({ crew: [look] }), 'snitch').tips.offer.until, T0 + 45_000);
    assert.equal(offered(boss({ crew: [{ ...look, runId: 'r9' }] }), 'snitch').tips.offer.until, T0 + 40_000, 'a busy Lookout adds nothing');
    const s = offered(boss(), 'wallet');
    const o = s.tips.offer;
    assert.ok(E.tick(s, o.until + TIPS.graceMs, boom).state.tips.offer, 'the grace');
    const burnt = E.tick(s, o.until + TIPS.graceMs + 1, boom).state;
    assert.equal(burnt.tips.offer, null, 'the sweep clears it, with no draw');
    assert.equal(burnt.tips.nextAt, o.until + s.tips.gap);
    assert.equal(burnt.stash, s.stash);
    assert.equal(burnt.heat, s.heat, 'a burnt tip costs nothing');
  });

  test('pass: lets it go at no cost; the next one after the gap; a wrong or missing ref is refused', () => {
    const s = offered(boss({ heat: 10 }), 'engine');
    const o = s.tips.offer;
    const out = E.passPlay(s, T0 + 5000, seededRandom(1), { kind: 'tip', ref: o.id });
    const idle = E.tick(s, T0 + 5000, boom).state;
    assert.deepEqual(out.result, {});
    assert.equal(out.state.tips.offer, null);
    assert.equal(out.state.tips.nextAt, T0 + 5000 + s.tips.gap);
    assert.equal(out.state.stash, idle.stash);
    assert.equal(out.state.heat, idle.heat, 'heat only cools, as it would have anyway');
    throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind: 'tip', ref: 'nope' }), /^That tip is gone\.$/, 'play_gone');
    throwsGame(() => E.passPlay(s, T0, seededRandom(1), { kind: 'tip' }), /gone/, 'play_gone');
    throwsGame(() => E.passPlay(out.state, T0, seededRandom(1), { kind: 'tip', ref: o.id }), /gone/, 'play_gone');
  });

  test('a saved offer the kind cannot read is dropped; an old save keeps its defaults until it is present', () => {
    const s = boss();
    s.tips.offer = { id: 5, kind: 'wallet' };
    assert.equal(E.tick(s, T0 + 1000, boom).state.tips.offer, null);
    const odd = boss();
    odd.tips.offer = { id: 't1', kind: 'constructor', until: T0 + 9e9, clean: 1, perfect: 1, heat: 0 };
    assert.equal(E.tick(odd, T0 + 1000, boom).state.tips.offer, null);
    const old = boss();
    delete old.tips;
    assert.deepEqual(E.tick(old, T0 + 1000, boom).state.tips, { offer: null, nextAt: 0, lastKind: null, n: 0 });
  });
});

// ───────────────────────────── taking a tip ─────────────────────────────

describe('taking a tip', () => {
  test('take: the heat goes on, the offer goes, the round is dealt in the kind\'s look', () => {
    for (const [kind, heat, engine] of [['wallet', 2, 'lift'], ['engine', 4, 'pour'], ['snitch', 0, 'scan'], ['monte', 3, 'monte']]) {
      const s = offered(boss({ respect: HUSTLER, stash: 5000, heat: 10 }), kind);
      const o = s.tips.offer;
      const { state, play } = take(s, T0 + 2000);
      assert.equal(state.heat, Math.round((E.tick(s, T0 + 2000, boom).state.heat + heat) * 100) / 100, kind);
      assert.equal(state.tips.offer, null);
      assert.equal(state.tips.nextAt, T0 + 2000 + s.tips.gap);
      assert.equal(play.kind, 'tip');
      assert.equal(play.ref, o.id);
      assert.equal(play.engine, engine);
      assert.equal(play.skin.title, o.title);
      assert.equal(play.skin.icon, TIP_KINDS[kind].icon);
      assert.equal(play.meta.tip, o.id);
      assert.equal(play.meta.kind, kind);
      assert.equal(play.meta.clean, o.clean);
      assert.equal(play.meta.perfect, o.perfect);
      if (kind === 'wallet') {
        assert.deepEqual([play.skin.art, play.params.art, play.params.coat], ['coat', 'coat', o.coat], 'his coat on the card is the coat on the stage');
        assert.ok(TIP_KINDS.wallet.coats.includes(o.coat), o.coat);
      }
      if (kind === 'engine') assert.deepEqual([play.params.bags.length, play.params.art, play.skin.art], [1, 'rpm', 'rpm']);
      if (kind === 'snitch') assert.deepEqual([play.skin.art, play.params.art], ['tenement', 'tenement']);
      if (kind === 'monte') {
        assert.equal(play.params.practice, false, 'the street never deals a practice Monte');
        assert.equal(state.stash, 5000 - o.stake, 'the stake comes out of the stash first');
        assert.equal(play.meta.level, 0);
      }
      throwsGame(() => E.startPlay(state, T0 + 2500, seededRandom(1), { kind: 'tip', ref: o.id }), /gone/, 'play_gone');
    }
  });

  test('take: the fuse (with its grace), jail, laying low and the Monte stake are checked', () => {
    const s = offered(boss(), 'wallet');
    const o = s.tips.offer;
    assert.ok(take(s, o.until + TIPS.graceMs).play, 'within the grace');
    throwsGame(() => take(s, o.until + TIPS.graceMs + 1), /^That tip is gone\.$/, 'play_gone');
    throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'tip', ref: 'r1' }), /gone/, 'play_gone');
    throwsGame(() => E.startPlay(s, T0, seededRandom(1), { kind: 'tip' }), /gone/, 'play_gone');
    // In jail, or laying low with a wallet, the offer is gone before the take even looks (and the kind refuses anyway).
    const jailed = structuredClone(s);
    jailed.jail = { since: T0 - 1000, until: T0 + HOUR };
    throwsGame(() => take(jailed, T0 + 100), /gone/, 'play_gone');
    throwsGame(() => tipKind.start(jailed, T0, seededRandom(1), {}, { ref: o.id }), new RegExp(`^${TIP_ERRORS.jail}$`), 'jail');
    const low = structuredClone(s);
    low.layLowUntil = T0 + HOUR;
    throwsGame(() => tipKind.start(low, T0, seededRandom(1), {}, { ref: o.id }), /laying low/, 'laylow');
    const lowSnitch = offered(boss({ respect: RUNNER, layLowUntil: T0 + HOUR }), 'snitch');
    assert.ok(take(lowSnitch, T0 + 100).play, 'the snitch can be taken while laying low');
    // The Monte stake: stash first, then clean money; short of it, refused with nothing changed.
    const m = offered(boss({ respect: HUSTLER, stash: 300, clean: 5000 }), 'monte');
    const paid = take(m, T0 + 100).state;
    assert.equal(paid.stash, 0);
    assert.equal(paid.clean, 5300 - m.tips.offer.stake);
    const broke = offered(boss({ respect: HUSTLER, stash: 300, clean: 0 }), 'monte');
    throwsGame(() => take(broke, T0 + 100), /Not enough cash for the stake/, 'cash');
  });

  test('Fat Wallet: PERFECT and CLEAN pay what the card said, a fumble adds +4 heat and pays nothing', () => {
    const base = seasoned(offered(boss({ heat: 10 }), 'wallet'));
    const o = base.tips.offer;
    const run = (inputs) => {
      const { state, play } = take(base, T0 + 1000);
      const ms = typeof inputs === 'function' ? inputs(play) : inputs;
      return { ...finish(state, play, ms), before: state };
    };
    const perfect = run((play) => ideal(play));
    assert.equal(perfect.report.grade, 'PERFECT');
    assert.equal(perfect.report.stamp, 'PERFECT');
    assert.equal(perfect.state.stash, perfect.before.stash + o.perfect);
    assert.equal(eff(perfect.report, 'cash'), o.perfect);
    assert.equal(eff(perfect.report, 'heat'), 2);
    assert.equal(eff(perfect.report, 'respect'), o.respect);
    assert.equal(perfect.state.respect, perfect.before.respect + o.respect);
    assert.match(perfect.state.log[0].text, /^Lifted a fat wallet so smooth he never felt it\. \$[\d,]+ into the stash\.$/);
    // Drawn two fifths over his pace, crawling through the stirs: he feels it, but it comes out (CLEAN).
    const clean = run((play) => gradeInputs('lift', play.params, 'GOOD'));
    assert.equal(clean.report.grade, 'CLEAN');
    assert.equal(clean.report.stamp, 'LIFTED');
    assert.equal(eff(clean.report, 'cash'), o.clean);
    const miss = run(YANK);
    assert.equal(miss.report.grade, 'FUMBLED');
    assert.equal(miss.report.stamp, 'FUMBLED');
    assert.ok(Math.abs(miss.state.heat - (miss.before.heat + 4)) < 0.2, 'the fumble heat (less a few seconds of cooling)');
    assert.equal(miss.state.stash, miss.before.stash);
    assert.equal(eff(miss.report, 'heat'), 6, 'the take and the fumble');
    assert.equal(eff(miss.report, 'cash'), 0);
    assert.equal(miss.state.log[0].text, TIP_KINDS.wallet.lost);
    // No input at all is a fumble too.
    assert.equal(run({ path: [] }).report.grade, 'FUMBLED');
  });

  test('edge timings: early, late, replayed and double-finished rounds', () => {
    const base = seasoned(offered(boss({ heat: 10 }), 'wallet'));
    const { state, play } = take(base, T0 + 1000);
    // Early: a finish before the floor is the worst grade (a fumble with the fumble heat).
    const early = finish(state, play, { path: [] }, play.goAt - 1);
    assert.equal(early.report.grade, 'FUMBLED');
    assert.equal(early.report.fault, 'early');
    // Late (past deadline + 2 s): the same as an expiry, a fumble with no extra heat.
    const late = finish(state, play, ideal(play), play.deadline + PLAY.finishGraceMs + 1);
    assert.equal(late.report.grade, 'FUMBLED');
    assert.equal(late.report.late, true);
    assert.ok(late.state.heat <= state.heat, 'late is never worse than walking away');
    assert.equal(late.state.stash, state.stash);
    // Replayed and double-finished: the round is spent.
    const done = finish(state, play, ideal(play));
    throwsGame(() => E.finishPlay(done.state, honestAt(play, ideal(play)) + 10, seededRandom(1), { id: play.id, inputs: ideal(play) }), /over/, 'play_gone');
    throwsGame(() => E.forfeitPlay(done.state, honestAt(play, ideal(play)) + 10, seededRandom(1), { id: play.id }), /over/, 'play_gone');
    // A future-dated input: the worst grade.
    const future = finish(state, play, { path: [[play.deadline - play.goAt, 500]] }, play.goAt + 100);
    assert.equal(future.report.grade, 'FUMBLED');
    // Expired (never finished): FUMBLED with no extra heat, on any tick.
    const expired = E.tick(state, play.deadline + PLAY.expireAfterMs + 1, seededRandom(1)).state;
    assert.equal(expired.plays.open, null);
    assert.equal(expired.heat <= state.heat, true);
    assert.equal(expired.log[0].text, TIP_KINDS.wallet.lost);
    // Forfeit (the stage closed early): the same.
    const ff = E.forfeitPlay(state, play.goAt + 500, seededRandom(1), { id: play.id });
    assert.equal(ff.result.report.grade, 'FUMBLED');
    assert.ok(ff.state.heat <= state.heat);
  });

  test('Running Engine: an RPM gauge, green 72-88, perfect 77-83, the alarm at 92; a Wheelman widens the green by 4', () => {
    const p = rpmParams(engineFor('pour').gen(3, { bags: 1 }));
    assert.equal(p.art, 'rpm');
    assert.equal(p.bags[0].g, 80);
    assert.deepEqual(p.tol, [0.0375, 0.1, 0.1]);
    assert.equal(p.spill, 0.15);
    for (let seed = 1; seed < 60; seed++) {
      const d = rpmParams(engineFor('pour').gen(seed, { bags: 1 })).bags[0].drift;
      assert.ok(d >= 150 && d <= 300, `drift ${d}`);
    }
    assert.deepEqual(rpmParams(engineFor('pour').gen(3, { bags: 1 }), { wheelman: true }).tol, [0.0375, 0.125, 0.125]);
    assert.deepEqual(rpmParams(engineFor('pour').gen(3, { bags: 1, practice: true })).tol, [0.05625, 0.15, 0.15]);

    const base = seasoned(offered(boss({ heat: 10 }), 'engine'));
    const o = base.tips.offer;
    const at = (rpm) => {
      const { state, play } = take(base, T0 + 1000);
      assert.equal(play.params.art, 'rpm');
      assert.equal(play.skin.art, 'rpm');
      const bag = play.params.bags[0];
      const inputs = { holds: [[0, holdFor(bag, rpm)]] };
      return { ...finish(state, play, inputs), before: state };
    };
    const perfect = at(80);
    assert.equal(perfect.report.grade, 'PERFECT');
    assert.equal(eff(perfect.report, 'cash'), o.perfect);
    const clean = at(86);
    assert.equal(clean.report.grade, 'CLEAN');
    assert.equal(clean.report.stamp, 'BOOSTED');
    assert.equal(eff(clean.report, 'cash'), o.clean);
    const short = at(70);
    assert.equal(short.report.grade, 'FUMBLED');
    assert.deepEqual(short.report.marks, ['miss']);
    const alarm = at(95);
    assert.equal(alarm.report.grade, 'FUMBLED');
    assert.deepEqual(alarm.report.marks, ['spilt']);
    assert.ok(Math.abs(alarm.state.heat - (alarm.before.heat + 4)) < 0.3);
    // With an idle Wheelman, 89 is still in the green.
    const wheel = seasoned(offered(boss({ crew: [member('driver')] }), 'engine'));
    const w = take(wheel, T0 + 1000);
    assert.equal(finish(w.state, w.play, { holds: [[0, holdFor(w.play.params.bags[0], 89)]] }).report.grade, 'CLEAN');
    assert.equal(Math.round(fillAt(w.play.params.bags[0], holdFor(w.play.params.bags[0], 89) + w.play.params.bags[0].drift)), 89);
  });

  test('Snitch: Clean takes 6 heat off, Perfect 10 and respect; relief is capped at 20 an hour; a fumble costs nothing', () => {
    const play1 = (s, now, inputs) => {
      const t = take(offered(s, 'snitch', now), now);
      return finish(t.state, t.play, typeof inputs === 'function' ? inputs(t.play) : inputs);
    };
    let s = seasoned(boss({ respect: RUNNER, heat: 60 }));
    const r1 = play1(s, T0, ideal);
    assert.equal(r1.report.grade, 'PERFECT');
    assert.equal(r1.report.relief, 10);
    assert.equal(eff(r1.report, 'heat'), -10);
    assert.ok(eff(r1.report, 'respect') > 0);
    assert.ok(Math.abs(r1.state.heat - 50) < 0.3, `${r1.state.heat}`);
    assert.equal(r1.state.stash, s.stash, 'the snitch pays no cash');
    // His window, marked a moment after the par: CLEAN.
    const slow = (play) => gradeInputs('scan', play.params, 'GOOD');
    const r2 = play1(r1.state, T0 + 60_000, slow);
    assert.equal(r2.report.grade, 'CLEAN');
    assert.equal(r2.report.stamp, 'SPOOKED');
    assert.equal(r2.report.relief, 6);
    assert.equal(eff(r2.report, 'respect'), 0);
    const r3 = play1(r2.state, T0 + 120_000, ideal);
    assert.equal(r3.report.relief, 4, 'the hour has 20 to give');
    const r4 = play1(r3.state, T0 + 180_000, ideal);
    assert.equal(r4.report.relief, 0);
    assert.equal(dayTotal(r4.state, T0 + 180_000, 'heatRelief', 1), 20);
    const warm = E.devGrant(r4.state, T0 + HOUR, seededRandom(1), { heat: 60 }).state;
    const nextHour = play1(warm, T0 + HOUR, ideal);
    assert.equal(nextHour.report.relief, 10, 'a new hour');
    const fumble = play1(r4.state, T0 + 200_000, { taps: [] });
    assert.equal(fumble.report.grade, 'FUMBLED');
    assert.ok(fumble.state.heat <= r4.state.heat, 'no heat for a fumbled snitch');
    assert.deepEqual(fumble.report.effects, []);
    // Relief never takes heat below zero.
    s = seasoned(boss({ respect: RUNNER, heat: 3, layLowUntil: T0 + HOUR }));
    assert.equal(play1(s, T0, ideal).state.heat, 0);
  });

  test('payouts are capped at 3.75 street minutes, whatever the meta says', () => {
    for (const respect of [0, RUNNER, HUSTLER, 13000, 800_000]) {
      for (let seed = 1; seed < 15; seed++) {
        const o = offered(boss({ respect }), 'wallet', T0, seed).tips.offer;
        const rank = [0, RUNNER, HUSTLER, 13000, 800_000].indexOf(respect);
        assert.ok(o.perfect <= Math.round(3.75 * streetMinute([0, 1, 2, 6, 11][rank])) + 1, `${respect}: ${o.perfect}`);
        assert.equal(o.cap, Math.round(3.75 * streetMinute([0, 1, 2, 6, 11][rank])));
      }
    }
    const s = seasoned(offered(boss(), 'wallet'));
    const { state, play } = take(s, T0 + 1000);
    state.plays.open.meta.perfect = 1e9;
    const r = finish(state, play, ideal(play));
    assert.equal(eff(r.report, 'cash'), play.meta.cap);
    // Respect scales with the slot factor: ~16 Street Rat, ~18 Runner, ~20 Hustler, ~30 Capo for a 2-minute tip.
    const expect = { 0: 16, 1: 18, 2: 20, 6: 30 };
    for (const [rank, r2] of Object.entries(expect)) assert.equal(Math.round(8 * 2 * (1 + 0.25 * (typicalSlots(+rank) - 1))), r2);
  });

  test('Three-Card Monte: win, walk or double (at most twice, 4 sm at most), auto-walk after 30 s, abandon is LOST', () => {
    const start = seasoned(boss({ respect: HUSTLER, stash: 10_000 }));
    const s = offered(start, 'monte');
    const o = s.tips.offer;
    const t = take(s, T0 + 1000);
    // Win the first round: a choice opens, nothing is banked yet.
    const w1 = finish(t.state, t.play, ideal(t.play));
    assert.equal(w1.report.grade, 'WON');
    assert.deepEqual(w1.report.next, { options: ['walk', 'again'], pot: o.pots[0], double: o.pots[1] });
    assert.equal(w1.state.plays.choice.id, t.play.id);
    assert.equal(w1.state.stash, 10_000 - o.stake);
    // Walk: the pot goes into the stash, with respect.
    const walk = E.nextPlay(w1.state, T0 + 20_000, seededRandom(1), { id: t.play.id, choice: 'walk' });
    assert.equal(walk.result.report.grade, 'WON');
    assert.equal(walk.result.report.stamp, 'BANKED');
    assert.equal(walk.state.stash, 10_000 - o.stake + o.pots[0]);
    assert.equal(eff(walk.result.report, 'respect'), o.respect);
    assert.equal(walk.state.plays.choice, null);
    // Double: a faster shuffle, the pot carried in meta.
    const d1 = E.nextPlay(w1.state, T0 + 20_000, seededRandom(4), { id: t.play.id, choice: 'again' });
    const p2 = d1.result.play;
    assert.equal(p2.engine, 'monte');
    assert.equal(p2.meta.level, 1);
    assert.equal(p2.params.level, 1);
    assert.equal(p2.skin.title, o.title);
    assert.equal(d1.state.stash, 10_000 - o.stake, 'no second stake');
    const w2 = finish(d1.state, p2, ideal(p2));
    assert.deepEqual(w2.report.next, { options: ['walk', 'again'], pot: o.pots[1], double: o.pots[2] });
    const d2 = E.nextPlay(w2.state, honestAt(p2, ideal(p2)) + 500, seededRandom(5), { id: p2.id, choice: 'again' });
    const p3 = d2.result.play;
    assert.equal(p3.params.level, 2);
    const w3 = finish(d2.state, p3, ideal(p3));
    assert.equal(w3.report.grade, 'WON');
    assert.equal(w3.report.next, undefined, 'the second double is the last: it banks');
    assert.equal(eff(w3.report, 'cash'), o.pots[2]);
    assert.equal(o.pots[2], Math.round(4 * streetMinute(2)), 'the cap: 4 street minutes');
    assert.equal(w3.state.stash, 10_000 - o.stake + o.pots[2]);
    assert.equal(w3.state.plays.choice, null);
    // Losing the double loses the pot (and the stake), banks nothing.
    const wrong = (play) => ({ pick: (queenSlot(play.params) + 1) % 3, at: play.params.openAt });
    const l2 = finish(d1.state, p2, wrong(p2));
    assert.equal(l2.report.grade, 'LOST');
    assert.equal(l2.report.pot, o.pots[0]);
    assert.equal(eff(l2.report, 'cash'), -o.stake);
    assert.equal(l2.state.stash, 10_000 - o.stake);
    assert.equal(l2.state.plays.choice, null);
    // Losing the first round, or picking nothing.
    const l1 = finish(t.state, t.play, wrong(t.play));
    assert.equal(l1.report.grade, 'LOST');
    assert.equal(finish(t.state, t.play, {}).report.grade, 'LOST');
    // Unanswered for 30 s: the walk (banks the pot) on any tick.
    const auto = E.tick(w1.state, w1.state.plays.choice.until + 1, boom).state;
    assert.equal(auto.plays.choice, null);
    assert.equal(auto.stash, 10_000 - o.stake + o.pots[0]);
    // Forfeiting the choice is the walk too.
    assert.equal(E.forfeitPlay(w1.state, T0 + 15_000, seededRandom(1), { id: t.play.id }).state.stash, 10_000 - o.stake + o.pots[0]);
    // Abandoning a shuffle (closed early, or never finished) is LOST: the page could see the queen.
    const ab = E.forfeitPlay(d1.state, p2.goAt + 300, seededRandom(1), { id: p2.id });
    assert.equal(ab.result.report.grade, 'LOST');
    assert.equal(ab.state.stash, 10_000 - o.stake);
    const ex = E.tick(t.state, t.play.deadline + PLAY.expireAfterMs + 1, seededRandom(1)).state;
    assert.equal(ex.plays.open, null);
    assert.equal(ex.stash, 10_000 - o.stake);
    assert.equal(ex.log[0].text, TIP_KINDS.monte.lost);
    // A late finish is LOST as well.
    assert.equal(finish(t.state, t.play, ideal(t.play), t.play.deadline + PLAY.finishGraceMs + 1).report.grade, 'LOST');
    // An idle Dealer slows the shuffle by 10%.
    const dealt = take(offered(boss({ respect: HUSTLER, stash: 10_000, crew: [member('dealer')] }), 'monte'), T0 + 1000).play;
    assert.equal(dealt.params.shuffleEnd - 1000, 3300);
  });

  test('the hidden-state rule: nothing secret in a tip, its play or its report', () => {
    const s = offered(boss({ respect: HUSTLER, stash: 10_000 }), 'monte');
    const t = take(s, T0 + 1000);
    const w = finish(t.state, t.play, ideal(t.play));
    const view = buildView(w.state, T0 + 9000);
    assert.equal(view.state.hidden, undefined);
    const text = JSON.stringify([s.tips, t.result, w.report, view.state.tips, view.state.plays]);
    assert.doesNotMatch(text, /"(secret|seed|seedUsed|hidden)"/);
  });

  test('a random bot that only plays the street never breaks the books', () => {
    const rng = seededRandom(2025);
    let s = boss({ respect: HUSTLER, stash: 20_000, heat: 30 });
    let now = T0;
    let spawned = 0, taken = 0, finished = 0, errors = 0;
    const roll = (list) => list[Math.floor(rng() * list.length)];
    for (let i = 0; i < 2000; i++) {
      now += Math.floor(rng() * 40_000);
      try {
        if (s.plays.choice && rng() < 0.7) {
          s = E.nextPlay(s, now, rng, { id: s.plays.choice.id, choice: roll(['walk', 'again']) }).state;
          if (s.plays.open) {
            const p = s.plays.open;
            now = Math.max(now, honestAt(p, ideal(p)));
            s = E.finishPlay(s, now, rng, { id: p.id, inputs: roll([ideal(p), {}]) }).state;
          }
        } else if (s.tips.offer && rng() < 0.7) {
          s = E.startPlay(s, now, rng, { kind: 'tip', ref: rng() < 0.9 ? s.tips.offer.id : 'x' }).state;
          taken++;
          if (rng() < 0.85) {
            // Play it out: good, bad, junk or no inputs, on time or late.
            const p = s.plays.open;
            const inputs = roll([ideal(p), ideal(p), ideal(p), {}, undefined, null, { hits: [{ w: 9, at: 1 }] }, { taps: [p.params.limitMs || 1] }]);
            now = Math.max(now, honestAt(p, ideal(p)) + Math.floor(rng() * (rng() < 0.9 ? 1500 : 15_000)));
            s = E.finishPlay(s, now, rng, { id: p.id, inputs }).state;
            finished++;
          }
        } else if (s.tips.offer && rng() < 0.3) {
          s = E.passPlay(s, now, rng, { kind: 'tip', ref: s.tips.offer.id }).state;
        } else if (rng() < 0.05) {
          s = E.layLow(s, now, rng, { on: rng() < 0.5 }).state;
        } else if (rng() < 0.05) {
          s = E.devGrant(s, now, rng, { heat: Math.floor(rng() * 60), cash: 2000 }).state;
        } else {
          const before = s.tips.offer?.id;
          s = E.tick(s, now, rng, { present: rng() < 0.8 }).state;
          if (s.tips.offer && s.tips.offer.id !== before) spawned++;
        }
      } catch (e) {
        if (!(e instanceof GameError)) throw e;
        errors++;
      }
      assert.ok(Number.isFinite(s.stash) && s.stash >= 0 && Number.isFinite(s.clean) && s.clean >= 0, `step ${i} cash`);
      assert.ok(s.heat >= 0 && s.heat <= 100, `step ${i} heat`);
      assert.ok(dayTotal(s, now, 'tips') <= TIPS.dayCap, `step ${i} cap`);
      assert.ok(dayTotal(s, now, 'heatRelief', 1) <= TIPS.reliefPerHour + 1e-9, `step ${i} relief`);
      if (s.tips.offer) assert.ok(!(s.plays.open && s.plays.open.meta?.tip === s.tips.offer.id), 'a taken tip is off the street');
    }
    assert.ok(spawned >= 40 && taken > 20 && finished > 20, `${spawned} spawned, ${taken} taken, ${finished} finished`);
    assert.ok(errors > 0);
  });
});

// ───────────────────────────── the caps and the edges ─────────────────────────────

describe('the caps, exactly, and the edges of a round', () => {
  test('the daily cap is a true rolling 24 h: a Capo who passes every tip for 30 h never sees 41 in any 24 h', () => {
    let s = boss({ respect: 15_000, stash: 1e9 });
    const rng = seededRandom(5);
    const spawns = [];
    const end = T0 + 30 * HOUR;
    let last = null;
    for (let t = T0; t < end; t += 10_000) {
      s = E.tick(s, t, rng, { present: true }).state;
      const o = s.tips.offer;
      if (o && o.id !== last) {
        last = o.id;
        spawns.push(t);
        s = E.passPlay(s, t, rng, { kind: 'tip', ref: o.id }).state;
      }
    }
    let most = 0;
    for (const a of spawns) most = Math.max(most, spawns.filter((b) => b >= a && b < a + 24 * HOUR).length);
    assert.equal(most, TIPS.dayCap, `at most ${TIPS.dayCap} in any 24 h (${spawns.length} in 30 h)`);
    assert.ok(spawns.length > TIPS.dayCap, 'and the street wakes up again');
    assert.ok(s.tips.times.length <= TIPS.dayCap, 'the spawn times the cap keeps');
    assert.ok(s.tips.times.every((t) => t > end - 25 * HOUR), 'only the last 24 h');
  });

  test('Snitch relief: at most 20 heat in any rolling hour, across the turn of a clock hour', () => {
    const play1 = (s, now) => {
      const t = take(offered(s, 'snitch', now), now);
      return finish(t.state, t.play, ideal(t.play));
    };
    const hot = (s, now) => E.devGrant(s, now, seededRandom(1), { heat: 90 - s.heat }).state;
    let s = seasoned(boss({ respect: RUNNER, heat: 90 }));
    const a = play1(s, T0 + 50 * MIN);
    assert.equal(a.report.relief, 10);
    const b = play1(hot(a.state, T0 + 58 * MIN), T0 + 58 * MIN);
    assert.equal(b.report.relief, 10);
    // 13:05 is a new clock hour, but both reliefs (12:50, 12:58) are inside the last 60 minutes.
    const c = play1(hot(b.state, T0 + 65 * MIN), T0 + 65 * MIN);
    assert.equal(c.report.relief, 0, 'the rolling hour is full');
    assert.equal(eff(c.report, 'heat'), 0);
    // 13:51: the first relief (12:50) is more than an hour old; the second still counts.
    const d = play1(hot(c.state, T0 + 111 * MIN), T0 + 111 * MIN);
    assert.equal(d.report.relief, 10);
    assert.deepEqual(d.state.tips.cools.map(([, n]) => n), [10, 10], 'the books: the 12:58 relief and this one');
    const e = play1(hot(d.state, T0 + 112 * MIN), T0 + 112 * MIN);
    assert.equal(e.report.relief, 0, 'twenty in the last hour again');
    s = E.tick(d.state, T0 + 4 * HOUR, seededRandom(1)).state;
    assert.deepEqual(s.tips.cools, [], 'old relief is dropped from the books');
  });

  test('a Monte double is refused to a boss jailed or laying low since the win: he walks with the pot', () => {
    const start = seasoned(boss({ respect: HUSTLER, stash: 10_000 }));
    const s = offered(start, 'monte');
    const o = s.tips.offer;
    const t = take(s, T0 + 1000);
    const w = finish(t.state, t.play, ideal(t.play));
    assert.ok(w.report.next);
    const at = honestAt(t.play, ideal(t.play)) + 500;
    for (const [why, over] of [['jail', { jail: { since: at - 100, until: at + HOUR, bail: 1000 } }], ['laying low', { layLowUntil: at + 10 * MIN }]]) {
      const held = structuredClone(w.state);
      Object.assign(held, over);
      const n = E.nextPlay(held, at, seededRandom(4), { id: t.play.id, choice: 'again' });
      assert.equal(n.result.play, undefined, `${why}: no double`);
      assert.equal(n.result.report.grade, 'WON', why);
      assert.equal(n.result.report.stamp, 'BANKED', why);
      assert.equal(eff(n.result.report, 'cash'), o.pots[0], `${why}: the pot is banked`);
      assert.equal(n.state.stash, 10_000 - o.stake + o.pots[0], why);
      assert.equal(n.state.plays.open, null, why);
    }
  });

  test('the feature switch: off, no tip spawns, the offer goes, take and pass are refused; a dealt round still ends', () => {
    const off = makeTipKind({ live: () => false });
    let s = offered(boss({ heat: 10 }), 'wallet');
    const ref = s.tips.offer.id;
    const dealt = take(seasoned(structuredClone(s)), T0 + 1000);
    registerKind(off);
    try {
      throwsGame(() => E.startPlay(s, T0 + 1000, seededRandom(1), { kind: 'tip', ref }), /^Not open yet\.$/, 'not_open');
      throwsGame(() => E.passPlay(s, T0 + 1000, seededRandom(1), { kind: 'tip', ref }), /^Not open yet\.$/, 'not_open');
      s = poll(s, T0 + 2000);
      assert.equal(s.tips.offer, null, 'the offer goes');
      for (let t = T0 + 2000; t < T0 + 2 * HOUR; t += 30_000) s = poll(s, t);
      assert.equal(s.tips.offer, null, 'nothing spawns');
      assert.equal(s.tips.n, 1);
      const r = finish(dealt.state, dealt.play, ideal(dealt.play));
      assert.equal(r.report.grade, 'PERFECT', 'a round dealt before the switch still pays');
    } finally {
      unregisterKind('tip');
    }
    assert.equal(kindFor('tip'), tipKind);
    assert.ok(poll(s, T0 + 3 * HOUR).tips.offer, 'switched back on, the street wakes up');
  });

  test('the report says the heat the take really added, rounded, even at the 100 ceiling', () => {
    const s = seasoned(offered(boss({ heat: 99.3 }), 'wallet'));
    const { state, play } = take(s, T0 + 1000);
    assert.equal(state.heat, 100);
    const added = play.meta.heatAdded;
    assert.ok(added > 0.6 && added < 0.8, `the take added what was left under 100 (${added}), not +2`);
    assert.equal(play.meta.heat, 2, 'the card\'s figure stays in the meta');
    const r = finish(state, play, YANK);
    assert.equal(r.report.grade, 'FUMBLED');
    const v = eff(r.report, 'heat');
    assert.ok(v < 1, `far less than the nominal +6: ${v}`);
    assert.equal(v, Math.round(v * 100) / 100, 'rounded to cents');
    const won = finish(state, play, ideal(play));
    assert.equal(eff(won.report, 'heat'), added);
    // An engine at heat 99: about +1 of its +4.
    const e = take(seasoned(offered(boss({ heat: 99 }), 'engine')), T0 + 1000);
    assert.ok(e.play.meta.heatAdded > 0.9 && e.play.meta.heatAdded < 1.1, `${e.play.meta.heatAdded}`);
  });

  test('a practice round (the first of each engine) still pays a miss, but no input at all is a fumble', () => {
    const fresh = (kind, over = {}) => take(offered(boss({ respect: RUNNER, heat: 30, ...over }), kind), T0 + 1000);
    for (const [kind, empty] of [['wallet', { path: [] }], ['engine', { holds: [] }], ['snitch', { taps: [] }]]) {
      const t = fresh(kind);
      assert.equal(t.play.params.practice, true, `${kind}: the practice round`);
      const r = finish(t.state, t.play, empty, t.play.goAt + engineFor(t.play.engine).floorMs(t.play.params) + 100);
      assert.equal(r.report.grade, 'FUMBLED', `${kind}: nothing done`);
      assert.equal(eff(r.report, 'cash'), 0, kind);
      assert.equal(eff(r.report, 'respect'), 0, kind);
      assert.ok(r.state.heat <= t.state.heat, `${kind}: no fumble heat on a practice round`);
      assert.equal(r.state.stash, t.state.stash, kind);
      const none = finish(t.state, t.play, undefined, t.play.goAt + engineFor(t.play.engine).floorMs(t.play.params) + 100);
      assert.equal(none.report.grade, 'FUMBLED', `${kind}: no inputs at all`);
    }
    // Tried and missed: the practice gift still pays Clean.
    const w = fresh('wallet');
    assert.equal(engineFor('lift').grade({ ...w.play.params, practice: false }, YANK).grade, 'MISS', 'a yank he would have felt');
    const tried = finish(w.state, w.play, YANK);
    assert.equal(tried.report.grade, 'CLEAN');
    assert.equal(eff(tried.report, 'cash'), w.play.meta.clean);
    const s = fresh('snitch');
    const p = s.play.params;
    const stray = finish(s.state, s.play, { taps: [[p.minMs + 10, (p.rat + 1) % (p.cols * p.rows)]] });
    assert.equal(stray.report.grade, 'CLEAN', 'a wrong window is a try');
  });

  test('a practice round an older save dealt on the NEEDLE or the WHACK is still a fumble with no tap at all', () => {
    // Before the tips moved to the LIFT and the SCAN, a Fat Wallet was a NEEDLE and a Snitch a WHACK. A round left open
    // in a save from then finishes on its own params, and nothing done is still nothing done.
    for (const [kind, engine] of [['wallet', 'needle'], ['snitch', 'whack']]) {
      const t = take(offered(boss({ respect: RUNNER, heat: 30 }), kind), T0 + 1000);
      const E2 = engineFor(engine);
      const params = E2.gen(1234, { practice: true });
      t.state.plays.open = { ...t.state.plays.open, engine, params, deadline: t.state.plays.open.goAt + E2.limitMs(params) };
      const old = { ...t.play, engine, params };
      const at = old.goAt + E2.floorMs(params) + 100;
      const none = finish(t.state, old, undefined, at);
      assert.equal(none.report.grade, 'FUMBLED', `${engine}: no tap at all`);
      assert.equal(none.state.stash, t.state.stash, engine);
      const tried = finish(t.state, old, E2.ideal(params), old.goAt + Math.max(E2.floorMs(params), ...E2.times(E2.sanitize(E2.ideal(params)))) + 100);
      assert.notEqual(tried.report.grade, 'FUMBLED', `${engine}: a round played still pays`);
    }
  });
});

// ───────────────────────────── with The Squeeze ─────────────────────────────

describe('Street Tips and The Squeeze together', () => {
  /** A Runner with three clean jobs, past every practice round, and a job of Sell Dime Bags that cannot go wrong. */
  function runnerWithJob(over = {}, now = T0) {
    const s = seasoned(boss({ respect: RUNNER + 40, stash: 5000, ...over }));
    s.stats.opsSuccess = 3;
    const st = E.startOp(s, now, seededRandom(3), { opId: 'dime_bags' }).state;
    const run = st.active[st.active.length - 1];
    run.risk = 0;
    run.botch = 0;
    return { s: st, run };
  }

  test('a tip on the street and a squeeze in the report each keep their own play, and the books add up', () => {
    // The tip was on the street before the job came in; the collect deals a squeeze and leaves the tip alone.
    const { s: s0, run } = runnerWithJob();
    const s1 = offered(s0, 'wallet', run.endsAt - 5000);
    const offer = s1.tips.offer;
    const stash0 = s1.stash;
    const col = E.collectOp(s1, run.endsAt, seededRandom(11), { runId: run.runId });
    const outcome = col.result.outcome;
    assert.equal(outcome.type, 'success');
    assert.ok(outcome.squeeze?.id, 'the single collect dealt a squeeze');
    assert.deepEqual(col.state.tips.offer, offer, 'the tip waits on the street, untouched');
    const q = outcome.squeeze;
    // Take the tip while the squeeze is open: one stage play, and the squeeze is no stage play to forfeit.
    const t1 = run.endsAt + 400;
    const { state: s2, play, result } = take(col.state, t1);
    assert.equal(result.forfeited, undefined);
    assert.equal(s2.plays.open.id, play.id);
    assert.ok(s2.plays.squeeze.some((x) => x.id === q.id), 'the squeeze is still open');
    assert.ok(s2.hidden.squeeze[q.id], 'and its snap still hidden on the server');
    // The squeeze is graded while the tip's round is on the stage: a short hold (well before any snap) is SQUEEZED.
    const hold = 400;
    const sq = E.finishPlay(s2, t1 + 900, seededRandom(5), { id: q.id, inputs: { holdMs: hold } });
    const sr = sq.result.report;
    assert.equal(sr.kind, 'squeeze');
    assert.equal(sr.grade, 'SQUEEZED');
    assert.equal(sr.cash, Math.round(q.base * bonusAt({ full: q.full, cap: HOLD.cap, exp: HOLD.exp }, hold)));
    assert.equal(sq.state.plays.open?.id, play.id, 'the tip round is still on the stage');
    assert.deepEqual(sq.state.plays.squeeze.filter((x) => x.id === q.id), [], 'the squeeze is spent');
    // Then the tip round: a perfect lift pays what the card said.
    const { state: s3, report: tr } = finish(sq.state, play, ideal(play));
    assert.equal(tr.kind, 'tip');
    assert.equal(tr.grade, 'PERFECT');
    assert.equal(eff(tr, 'cash'), offer.perfect);
    assert.equal(s3.plays.open, null);
    assert.equal(s3.stash, stash0 + outcome.payout + sr.cash + offer.perfect, 'job + squeeze + tip, nothing else');
    assert.ok(Math.abs(s2.heat - (col.state.heat + offer.heat)) < 0.2, `the take heat went on (${col.state.heat} → ${s2.heat})`);
    // Neither secret reached the view on the way.
    for (const st of [col.state, s2, sq.state, s3]) {
      const v = buildView(st, run.endsAt);
      assert.equal(v.state.hidden, undefined);
      assert.doesNotMatch(JSON.stringify(v), /"L":|"secret":|"seedUsed":|"hidden":/);
    }
  });

  test('an open squeeze never holds a tip back, and a tip offer never stops a squeeze being dealt', () => {
    const { s: s0, run } = runnerWithJob();
    s0.tips.n = 3;
    s0.tips.lastKind = 'engine';
    s0.tips.nextAt = run.endsAt + 1000;
    const col = E.collectOp(s0, run.endsAt, seededRandom(11), { runId: run.runId });
    assert.ok(col.result.outcome.squeeze, 'a squeeze is open');
    assert.equal(col.state.tips.offer, null, 'an action spawns nothing');
    const s1 = poll(col.state, run.endsAt + 2000);
    assert.ok(s1.tips.offer, 'the next presence poll spawns a tip with the squeeze still open');
    assert.ok(s1.plays.squeeze.some((x) => x.id === col.result.outcome.squeeze.id));
    // And the other way round: with a tip on the street, the next single collect still deals its squeeze.
    const { s: s2, run: run2 } = runnerWithJob({}, run.endsAt);
    const s3 = offered(s2, 'engine', run2.endsAt - 1000);
    const col2 = E.collectOp(s3, run2.endsAt, seededRandom(11), { runId: run2.runId });
    assert.ok(col2.result.outcome.squeeze);
    assert.equal(col2.state.tips.offer.id, s3.tips.offer.id);
  });

  test('on the page: the squeeze row and the tip card never share a slot', async () => {
    const kinds = await load('public/js/play/kinds/index.js');
    const { store } = await load('public/js/store.js');
    const { s: s0, run } = runnerWithJob();
    const s1 = offered(s0, 'wallet', run.endsAt - 5000);
    const col = E.collectOp(s1, run.endsAt, seededRandom(11), { runId: run.runId });
    const v = buildView(col.state, run.endsAt);
    // The operation report carries the squeeze row only; the rail the tip card only; the pill is the tip's.
    const offset = store.offset;
    store.offset = run.endsAt - Date.now(); // the page's clock at the collect
    let rows;
    try { rows = kinds.outcomeExtra(col.result.outcome, v); } finally { store.offset = offset; }
    assert.equal(rows.length, 1);
    assert.match(rows[0].html, /class="sqz"/);
    assert.doesNotMatch(rows[0].html, /tipcard|tippill/);
    const cards = kinds.railCards(v, run.endsAt);
    assert.deepEqual(cards.map((c) => c.key), [`tip-${col.state.tips.offer.id}`]);
    assert.doesNotMatch(kinds.pocketPill(v, run.endsAt, { route: 'fronts' }), /sqz/);
    // While a report, the stage or a sheet is up, the pill steps aside and the tip's buzz waits its turn.
    assert.match(src('public/css/play-tips.css'), /\.has-modal \.tippill[^{]*\{[^}]*visibility: hidden/);
    assert.match(src('public/js/play/kinds/tips.js'), /if \(modalOpen\(\)\) \{ waiting = key; return; \}/);
  });
});

// ───────────────────────────── over HTTP ─────────────────────────────

describe('Street Tips over HTTP', () => {
  let dev;
  let prod;
  const avatar = { seed: 3, gender: 'm' };
  after(async () => {
    await dev?.close();
    await prod?.close();
  });

  test('GET /state spawns, the sweep never does; take, play and pass through the play routes', async () => {
    dev = await boot();
    const c = client(dev.base);
    assert.equal((await c.post('/api/auth/register', { name: 'Street Ears', password: 'secret123', avatar })).status, 200);
    await c.post('/api/tutorial/done');
    let v = (await c.get('/api/state')).body.view;
    assert.equal(v.state.tips.offer, null);
    assert.equal(v.state.tips.nextAt, dev.clock.now + TIPS.firstMs);
    // The sweep ticks the stale boss with no presence: no tip, however late it is.
    dev.clock.now += 10 * MIN;
    const swept = await dev.app.locals.sweep();
    assert.ok(swept.ticked >= 1);
    const row = await dev.db.get('SELECT state, last_tick FROM players WHERE name = ?', ['Street Ears']);
    assert.equal(Number(row.last_tick), dev.clock.now, 'the sweep ticked this boss');
    assert.equal(JSON.parse(row.state).tips.offer, null, 'and spawned nothing');
    v = (await c.get('/api/state')).body.view;
    const o = v.state.tips.offer;
    assert.equal(o.kind, 'wallet');
    assert.equal(o.title, FIRST_TIP.title);
    // Take it and play it with the ideal tap: the payout matches the card.
    const before = v.state.stash;
    const st = await c.post('/api/play/start', { kind: 'tip', ref: o.id });
    assert.equal(st.status, 200);
    const { play } = st.body.result;
    assert.equal(play.kind, 'tip');
    assert.equal(st.body.view.state.tips.offer, null);
    assert.doesNotMatch(st.text, /"secret"|"seedUsed"|"hidden"/);
    dev.clock.now = honestAt(play, ideal(play));
    const fin = await c.post('/api/play/finish', { id: play.id, inputs: ideal(play) });
    assert.equal(fin.status, 200);
    const rep = fin.body.result.report;
    assert.equal(rep.grade, 'PERFECT');
    assert.equal(fin.body.view.state.stash, before + o.perfect);
    // Pass the next one.
    dev.clock.now = fin.body.view.state.tips.nextAt;
    const third = (await c.get('/api/state')).body.view.state.tips.offer;
    assert.ok(third && third.kind !== 'wallet', 'never the same kind twice running');
    const pass = await c.post('/api/play/pass', { kind: 'tip', ref: third.id });
    assert.equal(pass.status, 200);
    assert.equal(pass.body.view.state.tips.offer, null);
    const again = await c.post('/api/play/pass', { kind: 'tip', ref: third.id });
    assert.equal(again.status, 400);
    assert.equal(again.body.error, 'That tip is gone.');
  });

  test('the dev helper puts any tip on the street (dev mode only)', async () => {
    const c = client(dev.base);
    await c.post('/api/auth/register', { name: 'Dev Ears', password: 'secret123', avatar });
    await c.post('/api/tutorial/done');
    const r = await c.post('/api/dev/tip', { kind: 'snitch', fuseS: 5 });
    assert.equal(r.status, 200);
    const o = r.body.view.state.tips.offer;
    assert.equal(o.kind, 'snitch');
    assert.equal(o.until, dev.clock.now + 5000);
    assert.equal((await c.post('/api/dev/tip', { kind: 'bogus' })).status, 400);
    const due = await c.post('/api/dev/tip', {});
    assert.equal(due.body.view.state.tips.offer, null);
    assert.equal(due.body.view.state.tips.nextAt, dev.clock.now);
    assert.ok((await c.get('/api/state')).body.view.state.tips.offer, 'the next poll spawns');
    prod = await boot({ dev: false });
    const p = client(prod.base);
    await p.post('/api/auth/register', { name: 'Plain Ears', password: 'secret123', avatar });
    assert.equal((await p.post('/api/dev/tip', { kind: 'wallet' })).status, 404);
  });
});

// ───────────────────────────── copy ─────────────────────────────

describe('Street Tips copy', () => {
  test('every string the server shows keeps the copy rules', () => {
    const stamps = Object.values(TIP_KINDS).map((k) => k.stamp);
    for (const [id, K] of Object.entries(TIP_KINDS)) {
      copyCheck(`tips.${id}`, { name: K.name, move: K.move, hint: K.hint, titles: K.titles, lines: K.lines, won: K.won, lost: K.lost });
      assert.equal(K.titles.length, K.lines.length, `${id}: titles and lines pair up`);
      // the stage's one-line head holds about 20 characters of its title font at 360 px before it cuts the title short
      for (const t of K.titles) assert.ok(t.length <= 20, `${id}: "${t}" fits the stage head`);
      // the card's kicker ("FIND HIM · NO HEAT") holds one line at 360 px up to about 19 characters in all
      assert.ok(K.move.length <= 9, `${id}: the move "${K.move}" leaves room for the heat on the card's kicker`);
    }
    assert.ok(FIRST_TIP.title.length <= 20, 'the scripted title fits the stage head');
    copyCheck('tips.first', FIRST_TIP);
    copyCheck('tips.quiet', QUIET_LINE);
    copyCheck('tips.errors', TIP_ERRORS);
    copyCheck('tips.stamps', [...stamps, 'PERFECT', 'FUMBLED', 'WON', 'LOST', 'BANKED']);
    assert.doesNotMatch(JSON.stringify([TIP_KINDS, FIRST_TIP, QUIET_LINE]), /pimp|\bvice\b/i);
  });

  test('every string the client shows keeps the copy rules', async () => {
    // The kind's client module is reached through the registry only (it closes an import cycle through the rail).
    const tips = (await load('public/js/play/kinds/index.js')).kindOf('tip');
    assert.ok(tips.COPY, 'the client keeps its copy in one place');
    const offer = { stake: 798, pots: [1595, 3190, 6380] };
    const sample = (v) => (typeof v === 'function' ? [v(4), v('Fat Wallet'), v(offer), v(0), v(2), v(3190)].filter((x) => typeof x === 'string') : v);
    copyCheck('tips.client', Object.fromEntries(Object.entries(tips.COPY).map(([k, v]) => [k, sample(v)])));
    copyCheck('tips.client.stamps', Object.values(tips.stamps).map((x) => x.label));
    // Every word the stage draws (the renderers' HUDs and callouts) and the settings rows, scraped from the source.
    for (const file of ['public/js/play/engines/lift.js', 'public/js/play/engines/scan.js', 'public/js/play/engines/monte.js',
      'public/js/play/engines/pour-rpm.js', 'public/js/play/engines/whack.js', 'public/js/play/kinds/tips.js', 'public/js/play/tips-quiet.js']) {
      copyCheck(file, shownStrings(file));
    }
  });
});

/** The words a client file can show: its quoted strings and the text between tags (template holes blanked). */
function shownStrings(file) {
  const code = src(file);
  const out = new Set();
  for (const m of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) out.add(m[1]);
  for (const m of code.matchAll(/>([^<>`]+)</g)) out.add(m[1]);
  return [...out].map((x) => x.replace(/\$\{[^}]*\}/g, ' ').trim()).filter((x) => /[A-Za-z]{3}/.test(x) && x.length <= 160);
}

// ───────────────────────────── on the page ─────────────────────────────

describe('Street Tips on the page', async () => {
  const kinds = await load('public/js/play/kinds/index.js');
  const quiet = await load('public/js/play/tips-quiet.js');
  const tips = kinds.kindOf('tip');
  const viewOf = (s, now = T0) => buildView(s, now);
  const first = () => { const s = boss(); spawnTip(s, T0, seededRandom(5), 'wallet', { first: true }); return s; };

  test('the offer is a red card first in the rail, with its fuse, its money and its two buttons', () => {
    const s = offered(boss({ respect: RUNNER }), 'engine');
    const o = s.tips.offer;
    const cards = kinds.railCards(viewOf(s), T0 + 1000);
    assert.equal(cards.length, 1);
    const [c] = cards;
    assert.equal(c.key, `tip-${o.id}`);
    assert.equal(c.ready, true);
    assert.match(c.html, new RegExp(`data-fuse="${o.at}:${o.until}"`));
    assert.match(c.html, /--fuse-s:56px/);
    assert.match(c.html, /data-act="tip-take"[^>]*data-engine="pour"/);
    assert.match(c.html, /data-act="tip-pass"/);
    assert.match(c.html, /Boost it · Heat \+4/);
    for (const n of [o.clean, o.perfect]) assert.ok(c.html.includes(n.toLocaleString('en-US')), `shows $${n}`);
    assert.ok(c.html.includes(o.title.replace(/'/g, '&#39;')));
  });

  test('the scripted first tip is Rosa\'s, with her line and the one-time coach line', () => {
    const [c] = kinds.railCards(viewOf(first()), T0);
    assert.match(c.html, /tipcard--first/);
    assert.ok(c.html.includes(FIRST_TIP.coach));
    assert.match(c.html, /Rosa, The Last Call/);
    // Her coach line is for the round the wallet plays now: the LIFT, never a tap on a cue.
    assert.match(c.html, /data-act="tip-take"[^>]*data-engine="lift"/);
    assert.doesNotMatch(FIRST_TIP.coach, /needle|tap when|the red/i);
  });

  test('Take it fetches the round the server deals: each kind\'s card names its engine', () => {
    for (const kind of Object.keys(TIP_KINDS)) {
      const s = offered(boss({ respect: 250, stash: 5000 }), kind);
      const [c] = kinds.railCards(viewOf(s), T0 + 1000);
      assert.match(c.html, new RegExp(`data-act="tip-take"[^>]*data-engine="${TIP_KINDS[kind].engine}"`), kind);
      assert.doesNotMatch(c.html, /data-engine="(needle|whack)"/, kind);
    }
  });

  test('on a desk the card is one unit: the buttons on its right edge, the tip\'s own line filling the middle', () => {
    const s = offered(boss({ respect: RUNNER }), 'engine');
    const html = kinds.railCards(viewOf(s), T0)[0].html;
    const esc = (t) => t.replace(/'/g, '&#39;').replace(/"/g, '&quot;');
    assert.ok(html.includes(`<p class="tipcard__line tipcard__line--wide">${esc(s.tips.offer.line)}</p>`), 'an ordinary tip carries its line for the wide rail');
    assert.equal((kinds.railCards(viewOf(first()), T0)[0].html.match(/tipcard__line/g) || []).length, 1, 'Rosa\'s card says her line once');
    const css = src('public/css/play-tips.css');
    assert.match(css, /\.tipcard__line--wide \{ display: none; \}/, 'off a desk the ordinary line stays hidden: phones keep their card');
    const wide = css.match(/@container tipcard \(min-width: 640px\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(wide, /\.tipcard \{ grid-template-columns: 56px minmax\(0, 1fr\) auto;/, 'the words take the room, the buttons sit on the right edge');
    assert.doesNotMatch(wide, /justify-content: start/, 'never parked mid-card with the right third empty');
    const desk = css.match(/@container tipcard \(min-width: 900px\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(desk, /grid-template-areas: 'fuse text line acts'/);
    assert.match(desk, /\.tipcard__line, \.tipcard__line--wide \{ display: block; grid-area: line;/);
  });

  test('a Snitch shows the heat it takes off; a Monte its stake, its win and its odds', () => {
    const snitch = kinds.railCards(viewOf(offered(boss({ respect: RUNNER, heat: 40 }), 'snitch')), T0)[0].html;
    assert.match(snitch, /Heat −6/);
    assert.match(snitch, /Heat −10/);
    assert.match(snitch, /No heat/);
    const s = offered(boss({ respect: HUSTLER }), 'monte');
    const monteCard = kinds.railCards(viewOf(s), T0)[0].html;
    assert.ok(monteCard.includes(s.tips.offer.stake.toLocaleString('en-US')));
    assert.ok(monteCard.includes(s.tips.offer.pots[0].toLocaleString('en-US')));
    assert.match(monteCard, /data-act="tip-odds"/);
  });

  test('the Monte on an upright phone: the console is the crate lid, the three keys lie on it as card backs', () => {
    const monte = src('public/js/play/engines/monte.js');
    // each key carries a card back drawn like the crate's (the art's own gradient and lattice), over its number and place
    assert.match(monte, /<span class="mnt-pad__key" data-slot="\$\{s\}"><svg class="mnt-pad__card" viewBox="[^"]+" aria-hidden="true">\$\{backSvg\(id\)\}<\/svg><span class="mnt-pad__tag"><b>/);
    assert.match(monte, /api\.thumb\.innerHTML = padHtml\(api\.hint \|\| '[^']+', id\);/);
    const css = src('public/css/play-tips.css');
    assert.match(css, /\.mnt-pad__card \{ display: none; \}/, 'desks and phones on their side keep the compact keys');
    const upright = css.match(/@media \(max-width: 759px\) and \(min-height: 521px\) \{([\s\S]*?)\n\}/)?.[1] || '';
    assert.match(upright, /\.mnt-pad__row \{[^}]*flex: 1 1 auto;[^}]*align-self: stretch;/, 'the lid takes all the height under the hint: no dark panel round three small keys');
    assert.match(upright, /\.mnt-pad__card \{[^}]*display: block;[^}]*aspect-ratio: 72 \/ 100;[^}]*max-height: max\(84px, calc\(var\(--deck\) - 168px\)\);/, 'a card as large as the console lets it, whole');
    assert.match(upright, /\.mnt-pad__key\.is-open \.mnt-pad__card \{ filter:/, 'the cards glow once the pick is open');
  });

  test('a burnt-out fuse takes the card away (after its crumple) and the pill with it', () => {
    const s = offered(boss(), 'wallet');
    const { until } = s.tips.offer;
    const v = viewOf(s);
    assert.equal(kinds.railCards(v, until + 200).length, 1, 'still crumpling');
    assert.deepEqual(kinds.railCards(v, until + 1000), []);
    assert.equal(kinds.pocketPill(v, until + 1, { route: 'fronts' }), '');
  });

  test('the pocket pill: a 44 px fuse off Operations and the Hideout, never on the phone, never while quiet', () => {
    const s = offered(boss(), 'wallet');
    const v = viewOf(s);
    const pill = kinds.pocketPill(v, T0, { route: 'fronts' });
    assert.match(pill, /class="tippill/);
    assert.match(pill, /data-act="tip-open"/);
    assert.match(pill, /--fuse-s:44px/);
    for (const route of ['ops', 'hideout', 'phone']) assert.equal(kinds.pocketPill(v, T0, { route }), '', route);
    try {
      quiet.setTipsQuiet(true);
      assert.equal(JSON.parse(storage.get('rl.tips')).quiet, true, 'kept on this device');
      assert.equal(kinds.pocketPill(v, T0, { route: 'fronts' }), '');
      assert.equal(kinds.railCards(v, T0).length, 1, 'the card still shows on Operations');
      assert.match(quiet.tipsQuietToggle({ text: true }), /aria-pressed="true"[^>]*>.*Tips quiet/);
    } finally {
      quiet.setTipsQuiet(false);
    }
    assert.match(quiet.tipsQuietToggle(), /aria-pressed="false"/);
  });

  test('the pill says what is on the table: the clean take, the Monte\'s first pot, or the heat off', () => {
    const tag = (html) => html.match(/class="tippill__tag"[^>]*>([^<]*)</)?.[1];
    const wallet = offered(boss(), 'wallet');
    const w = tag(kinds.pocketPill(viewOf(wallet), T0, { route: 'fronts' }));
    assert.ok(w, 'a tag under the fuse');
    const k = wallet.tips.offer.clean / 1000;
    assert.equal(w, wallet.tips.offer.clean < 1000 ? `$${wallet.tips.offer.clean}` : `$${k.toFixed(k < 10 ? 1 : 0).replace(/\.0$/, '')}K`);
    const monte = offered(boss({ respect: HUSTLER }), 'monte');
    assert.match(tag(kinds.pocketPill(viewOf(monte), T0, { route: 'fronts' })), /^\$[\d.]+K?$/);
    assert.equal(tag(kinds.pocketPill(viewOf(offered(boss({ respect: RUNNER, heat: 40 }), 'snitch')), T0, { route: 'fronts' })), 'Heat −10');
    assert.match(src('public/css/play-tips.css'), /:root:has\(#pocket-pill \.tippill\) \.content \{[^}]*padding-bottom/, 'the page makes room for it on phones');
  });

  test('on a phone the pill\'s tag never meets the dead handset\'s $600 ticket, and a toast stacks above the pill', () => {
    const css = src('public/css/play-tips.css');
    // Only on a phone (the desk's pill sits clear of the handset): the rules live in a max-width: 759px block.
    const phone = css.slice(css.indexOf('@media (max-width: 759px) {\n  .tippill {'));
    assert.ok(phone.length < css.length, 'the pill\'s phone block');
    // No burner yet: the pocket shows .hs__tag. The pill steps up and wears its tag on top, away from the ticket.
    assert.match(phone, /^@media[^\n]*\n[^@]*#pocket:has\(\.hs__tag\) \+ \.pocket-pill \.tippill \{ margin-bottom: 20px; \}/);
    assert.match(phone, /^@media[^\n]*\n[^@]*#pocket:has\(\.hs__tag\) \+ \.pocket-pill \.tippill__tag \{ bottom: auto; top: -9px; \}/);
    assert.match(css, /:root:not\(\.has-modal\):has\(#pocket-pill \.tippill\) \.toasts \{ bottom: calc\(.*\+ 44px\); \}/);
    // The `+` above holds only while the pill's slot comes right after the pocket.
    assert.match(src('public/js/shell.js'), /el\.id = 'pocket-pill';[\s\S]{0,80}pocket\.after\(el\);/);
    assert.match(src('public/js/pocket.js'), /hs__tag/, 'the ticket the rule looks for');
  });

  test('the feature switch off: no card and no pill, whatever the view says', async () => {
    const { makeTipHooks } = await load('public/js/play/kinds/tips.js');
    const v = viewOf(offered(boss(), 'wallet'));
    const on = makeTipHooks({ live: () => true });
    const off = makeTipHooks({ live: () => false });
    assert.equal(on.railCards(v, T0).length, 1);
    assert.match(on.pocketPill(v, T0, { route: 'fronts' }), /tippill/);
    assert.deepEqual(off.railCards(v, T0), []);
    assert.equal(off.pocketPill(v, T0, { route: 'fronts' }), '');
    assert.match(src('public/js/play/kinds/tips.js'), /if \(!t \|\| !isLive\('tip'\)\) return;/, 'and no buzz');
  });

  test('no offer, no card and no pill: ignoring the street changes nothing on the page', () => {
    const v = viewOf(boss());
    assert.deepEqual(kinds.railCards(v, T0), []);
    for (const route of ['ops', 'fronts', 'dossier']) assert.equal(kinds.pocketPill(v, T0, { route }), '');
  });

  test('the stage: the tip in the kicker, its money over the play, and the Monte\'s walk-or-double buttons', () => {
    const wallet = tips.stage({ kind: 'tip', meta: { kind: 'wallet', name: 'Fat Wallet', clean: 1050, perfect: 1575 } });
    assert.equal(wallet.kicker, 'Street tip · Fat Wallet');
    assert.match(wallet.bar, /\$1,050/);
    const m = { kind: 'monte', name: 'Three-Card Monte', stake: 798, pots: [1595, 3190, 6380] };
    const second = tips.stage({ kind: 'tip', meta: { ...m, level: 1 } });
    assert.equal(second.nextLabels.walk, 'Walk away · bank $3,190');
    assert.equal(second.nextLabels.again, 'Double it');
    assert.match(second.bar, /is-won[^>]*>\$1,595/);
    assert.equal(tips.stage({ kind: 'drill', meta: { drill: true } }), null);
  });

  test('a tip given up on the stage (Esc, the X) says what it cost once the sheet is gone: the heat, the stake, the pot', () => {
    const COPY_GIVEN = { plain: tips.COPY.given, heat: tips.COPY.givenHeat, snitch: tips.COPY.givenSnitch, stake: tips.COPY.givenStake };
    const given = (meta) => tips.stage({ kind: 'tip', meta: { name: 'A tip', clean: 100, perfect: 150, ...meta } }).given;
    assert.equal(given({ kind: 'wallet', heat: 2, heatAdded: 2 }), 'Tip given up. The heat stays on you.');
    assert.equal(given({ kind: 'engine', heat: 4 }), 'Tip given up. The heat stays on you.', 'an older meta: the nominal heat');
    assert.equal(given({ kind: 'engine', heat: 4, heatAdded: 0 }), 'Tip given up.', 'at the ceiling the take added none');
    assert.equal(given({ kind: 'snitch', heat: 0, heatAdded: 0 }), 'Tip given up. The snitch keeps his window.');
    const m = { kind: 'monte', heat: 3, heatAdded: 3, stake: 798, pots: [1595, 3190, 6380] };
    assert.equal(given({ ...m, level: 0 }), 'You walked from the crate mid-shuffle. The stake stays on it.');
    assert.equal(given({ ...m, level: 1 }), 'You walked from the crate mid-shuffle. The stake and the $1,595 pot stay on it.');
    assert.equal(given({ ...m, level: 2 }), 'You walked from the crate mid-shuffle. The stake and the $3,190 pot stay on it.');
    // The stage says it in a toast when a round still running is closed, the same way as Work It's.
    assert.match(src('public/js/play/stage.js'), /if \(!local && hook\.given\) toast\(hook\.given, /);
    // And it is what the server does: a forfeit is a fumble with the take's heat, or a lost hand with the stake gone.
    for (const [kind, grade] of [['wallet', 'FUMBLED'], ['engine', 'FUMBLED'], ['snitch', 'FUMBLED'], ['monte', 'LOST']]) {
      const s = offered(boss({ respect: 2000, stash: 50_000 }), kind);
      const o = s.tips.offer;
      const { state, play } = take(s);
      const ff = E.forfeitPlay(state, play.goAt + 500, seededRandom(1), { id: play.id });
      assert.equal(ff.result.report.grade, grade, kind);
      assert.ok(ff.state.heat <= state.heat, `${kind}: no heat on top of the take's`);
      if (kind === 'monte') assert.deepEqual(ff.result.report.effects, [{ k: 'cash', v: -o.stake }]);
      else {
        assert.equal(eff(ff.result.report, 'heat'), play.meta.heatAdded, `${kind}: the take's heat stays`);
        assert.equal(ff.state.stash, state.stash, kind);
      }
      assert.equal(tips.stage(play).given, kind === 'monte' ? COPY_GIVEN.stake : kind === 'snitch' ? COPY_GIVEN.snitch : o.heat > 0 ? COPY_GIVEN.heat : COPY_GIVEN.plain, kind);
    }
  });

  test('the Monte\'s ladder keeps one format: whole dollars, or every step short once a pot reaches $100K', () => {
    const steps = (pots) => [...tips.stage({ kind: 'tip', meta: { kind: 'monte', name: 'Three-Card Monte', stake: 1, pots, level: 0 } }).bar
      .matchAll(/tipladder__step[^>]*>([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(steps([1595, 3190, 6380]), ['$1,595', '$3,190', '$6,380']);
    assert.deepEqual(steps([13689, 27378, 54756]), ['$13,689', '$27,378', '$54,756']);
    assert.deepEqual(steps([27378, 54756, 109512]), ['$27.4K', '$54.8K', '$109.5K']);
    // Clean and Perfect, over the stage and on the card, the same way.
    const bar = tips.stage({ kind: 'tip', meta: { kind: 'wallet', name: 'Fat Wallet', clean: 67623, perfect: 101434 } }).bar;
    assert.match(bar, /\$67\.6K[\s\S]*\$101\.4K/);
    assert.doesNotMatch(bar, /67,623/);
    const s = offered(boss(), 'wallet');
    Object.assign(s.tips.offer, { clean: 67623, perfect: 101434 });
    const card = kinds.railCards(viewOf(s), T0)[0].html;
    assert.match(card, /\$67\.6K[\s\S]*\$101\.4K/);
  });

  test('closing the stage on the Monte\'s choice is the walk, said out loud; nothing else waits on the close', () => {
    const ctl = () => { const c = { waits: 0, closed: { then: () => { c.waits += 1; } } }; return c; };
    const won = ctl();
    assert.equal(tips.onReport({ id: 'p1', grade: 'WON', pot: 1595, next: { options: ['walk', 'again'], pot: 1595 } }, won), false);
    assert.equal(won.waits, 1);
    for (const rep of [{ grade: 'WON', pot: 6380 }, { grade: 'BANKED' }, { grade: 'LOST' }, { grade: 'CLEAN' }]) {
      const c = ctl();
      tips.onReport({ id: 'p2', ...rep }, c);
      assert.equal(c.waits, 0, rep.grade);
    }
    const code = src('public/js/play/kinds/tips.js');
    assert.match(code, /plays\?\.choice\?\.id !== id\) return;/, 'a choice already answered on the stage is left alone');
    assert.match(code, /post\('\/play\/next', \{ id, choice: 'walk' \}/);
  });

  test('toasts never sit over the stage\'s pad, and a tip clears its own toasts when it is taken', () => {
    assert.match(src('public/css/play-tips.css'), /:root:has\(\.modal--stage\) \.toasts \.toast \{ pointer-events: none; \}/);
    const code = src('public/js/play/kinds/tips.js');
    assert.match(code, /'tip-take'[\s\S]{0,200}clearNotes\(\)/);
    assert.match(code, /'tip-pass'[\s\S]{0,200}clearNotes\(\)/);
    assert.match(src('public/js/ui.js'), /export function toast\([\s\S]*?return \(\) => \{ clearTimeout\(t\);/, 'toast() hands back its own close');
  });

  test('stamps and sounds: only the game\'s own sounds, one per stamp', () => {
    const SOUNDS = new Set(['tap', 'press', 'deny', 'open', 'close', 'key', 'carriage', 'text', 'buzz', 'knock', 'coins', 'cash', 'sting', 'rankup', 'shot', 'busted']);
    for (const [type, st] of Object.entries(tips.stamps)) assert.ok(SOUNDS.has(st.sound), `${type}: ${st.sound}`);
    for (const file of ['public/js/play/engines/whack.js', 'public/js/play/engines/monte.js', 'public/js/play/engines/pour-rpm.js', 'public/js/play/kinds/tips.js']) {
      for (const [, name] of src(file).matchAll(/sfx\('([a-z]+)'/g)) assert.ok(SOUNDS.has(name), `${file}: ${name}`);
      for (const [, name] of src(file).matchAll(/data-sfx="([a-z]+)"/g)) assert.ok(SOUNDS.has(name) || ['off', 'self'].includes(name), `${file}: ${name}`);
    }
  });

  test('the settings: the Dossier and the phone both draw the same quiet switch', async () => {
    const { settingsPanel } = await load('public/js/views/dossier.js');
    assert.match(settingsPanel(), /data-act="tips-quiet"/);
    assert.match(src('public/js/views/phone.js'), /tipsQuietToggle\(\{ extra: 'pswitch'/);
    assert.equal(typeof tips.actions['tips-quiet'], 'function');
    for (const a of ['tip-take', 'tip-pass', 'tip-open', 'tip-odds']) assert.equal(typeof tips.actions[a], 'function', a);
  });
});
