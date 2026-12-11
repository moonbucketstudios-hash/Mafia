// The Getaway (docs/plays/chase.md, PLAN §3.4): the JUNCTION engine, the chase kind on the server (apply, then refund),
// and the copy and sounds of its client files.
// client-env first: it stubs the few browser globals the client modules touch and maps /shared/ for load().
import { load, src } from './client-env.js';
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import J, { JUNCTION, EXITS, CROSS_STREETS, openDirs, cornerAt, turnScore } from '../shared/play/junction.js';
import { engineFor, engineBuilt } from '../shared/play/index.js';
import { gradeRound } from '../shared/play/core.js';
import { seededRandom } from '../server/game/rng.js';
import { copyCheck } from '../server/game/copycheck.js';
import * as E from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { imposeJail, lengthenJail, lengthenJailBy, releaseJailBy } from '../server/game/jail.js';
import { OUTCOME_LINES } from '../server/game/story.js';
import { PLAY } from '../server/game/play.js';
import { registerKind, unregisterKind, kindFor } from '../server/game/kinds/index.js';
import * as CHASE_KIND from '../server/game/kinds/chase.js';
import { CHASE, CHASE_GRADES, GETAWAY_WIRE, chaseChance } from '../server/game/kinds/chase.js';
import { isLive } from '../shared/play/features.js';
import { yardOptions, YARD } from '../shared/play/yard.js';
const YARD_CAP = YARD.cap;
import { crewQuality, bailCost } from '../shared/formulas.js';
import { GAME } from '../shared/data.js';
import { newState, member, T0, MIN } from './helpers.js';
import { boot, client } from './http-helpers.js';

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

// ───────────────────────────── the chase kind ─────────────────────────────

const rng = (n) => seededRandom(n);
const always = (v) => () => v;

/**
 * A boss with a job on the clock that is a bust when collected. `crew` members ride on it; `arrest` is the arrest
 * chance; `seen` marks the chase tutorial as done (seen.junction).
 */
function bustReady({ stash = 5000, crew = [], arrest = 0.35, seen = 0, respect = 0, runRespect } = {}) {
  let s = newState({ stash, respect });
  s.crew.push(...crew);
  if (seen) s.plays.seen.junction = seen;
  s = E.startOp(s, T0, rng(1), { opId: 'pickpocket', crewIds: [] }).state;
  const run = s.active[0];
  run.risk = 1;
  run.botch = 0;
  run.arrestChance = arrest;
  if (runRespect !== undefined) run.respect = runRespect;
  run.crew = crew.map((m) => m.id);
  for (const m of s.crew) if (run.crew.includes(m.id)) m.runId = run.runId;
  return { s, run, at: run.endsAt };
}

/** The same collect with The Getaway switched off: today's game. */
function today(fn) {
  registerKind({ kind: 'chase', start() { throw new Error('off'); }, finish() {}, forfeit() {}, expire() {} });
  try {
    return fn();
  } finally {
    unregisterKind('chase');
  }
}

/** A state without the chase's own records (and when it was last active), to compare with today's game. */
function bare(st) {
  const c = structuredClone(st);
  c.plays.chase = null;
  delete c.hidden.chase;
  delete c.lastActive;
  return c;
}

/** Collects a bust and opens the chase: { s (after Floor it), play, bust (state after the collect), outcome, at }. */
function floorIt(opts = {}, { startAt = 3000, reduced = false } = {}) {
  const { s, run, at } = bustReady(opts);
  const col = E.collectOp(s, at, opts.collectRng || rng(3), { runId: run.runId });
  const chase = col.state.plays.chase;
  assert.ok(chase, 'the bust is chaseable');
  const st = E.startPlay(col.state, at + startAt, rng(4), { kind: 'chase', ref: chase.id, reduced });
  return { s: st.state, play: st.result.play, bust: col.state, outcome: col.result.outcome, at, start: st };
}

const finishAt = (play) => play.goAt + play.params.limitMs;
function finish(state, play, inputs, now = finishAt(play)) {
  return E.finishPlay(state, now, rng(5), { id: play.id, inputs });
}
/** Turns that make exactly `n` corners clean (the rest hesitate). */
const cleanTurns = (params, n) => ({ turns: J.ideal(params).turns.slice(0, n) });

/** The hidden-state rule: no key named L, secret, seed, seedUsed or hidden outside the params. */
function noSecrets(obj, where) {
  const walk = (o, path) => {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (k === 'params') continue;
      assert.ok(!['L', 'secret', 'seed', 'seedUsed', 'hidden'].includes(k), `${where}: ${path}.${k}`);
      walk(v, `${path}.${k}`);
    }
  };
  walk(obj, where);
  assert.doesNotMatch(JSON.stringify(obj), /jailBefore|avgPay|loyaltyBefore|"pen"|"refund":\{/, where);
}

describe('The Getaway: the offer', () => {
  test('is live, with its kind replacing the stub', () => {
    assert.equal(isLive('chase'), true);
    const K = kindFor('chase');
    assert.notEqual(K.stub, true);
    for (const hook of ['start', 'finish', 'forfeit', 'expire', 'take', 'housekeeping', 'onCollect']) assert.equal(typeof K[hook], 'function', hook);
  });

  test('applyBust keeps today\'s numbers: the chase only adds its offer', () => {
    for (const seen of [0, 1]) {
      const crew = [member('driver', { skill: 70 }), member('muscle')];
      const { s, run, at } = bustReady({ crew, arrest: 1, seen, respect: 40, runRespect: 40 });
      s.jail = { since: T0, until: at + 10_000, bail: 200, reason: 'Old charge' };
      const pick = seen ? always(0.01) : rng(3); // the tutorial draws nothing; a later bust draws once, last
      const withIt = E.collectOp(s, at, pick, { runId: run.runId });
      const without = today(() => E.collectOp(s, at, seen ? always(0.01) : rng(3), { runId: run.runId }));
      assert.ok(withIt.state.plays.chase, `seen ${seen}: chaseable`);
      assert.deepEqual(bare(withIt.state), bare(without.state), `seen ${seen}: the same bust`);
      const { chase, ...out } = withIt.result.outcome;
      assert.deepEqual(out, without.result.outcome);
      assert.deepEqual(chase, { id: withIt.state.plays.chase.id, until: at + 30_000, tutorial: seen === 0 });
      // Today's numbers, as the engine tests know them.
      const b = without.state;
      assert.equal(out.type, 'busted');
      assert.ok(Math.abs(b.stash - (s.stash - out.seized)) < 1, 'the seizure comes out of the stash');
      assert.equal(b.jail.until, at + 25_000);
      assert.equal(b.stats.busts, 1);
      assert.equal(out.heatDelta, GAME.bustHeat);
      assert.equal(out.respect, -10);
      for (const m of crew) {
        const after = b.crew.find((c) => c.id === m.id);
        assert.equal(after.jailUntil, at + 2 * 25 * 1000);
        assert.equal(after.loyalty, m.loyalty - 10);
      }
    }
  });

  test('chaseable: 40% + 15% × quality per Wheelman on the job + 4% per Armored Cars level, at most 85%', () => {
    const d1 = member('driver', { skill: 50, level: 1 });
    const d2 = member('driver', { skill: 90, level: 3 });
    const mu = member('muscle', { skill: 99 });
    const s = newState();
    s.crew.push(d1, d2, mu);
    const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);
    close(chaseChance(s, { crew: [] }), 0.40);
    close(chaseChance(s, { crew: [mu.id] }), 0.40);
    close(chaseChance(s, { crew: [d1.id, mu.id] }), 0.40 + 0.15 * crewQuality(d1));
    s.upgrades.armored = 2;
    close(chaseChance(s, { crew: [d1.id] }), 0.40 + 0.15 * crewQuality(d1) + 0.08);
    s.upgrades.armored = 5;
    assert.equal(chaseChance(s, { crew: [d1.id, d2.id] }), 0.85);
    // The draw: one rng() after every existing one, against that share.
    const yes = bustReady({ seen: 1 });
    assert.ok(E.collectOp(yes.s, yes.at, always(0.39), { runId: yes.run.runId }).state.plays.chase);
    const no = bustReady({ seen: 1 });
    const out = E.collectOp(no.s, no.at, always(0.41), { runId: no.run.runId });
    assert.equal(out.state.plays.chase, null);
    assert.equal(out.result.outcome.chase, undefined);
    assert.equal(out.result.outcome.type, 'busted');
  });

  test('the first chase is the tutorial: always on offer, with no draw, until it has been run once', () => {
    const a = bustReady();
    const col = E.collectOp(a.s, a.at, always(0.99), { runId: a.run.runId });
    assert.equal(col.result.outcome.chase.tutorial, true);
    // Hands up on it: the next bust offers the tutorial again.
    const up = E.forfeitPlay(col.state, a.at + 1000, rng(2), { id: col.state.plays.chase.id }).state;
    up.jail = null;
    const again = E.startOp(up, a.at + 2000, rng(3), { opId: 'pickpocket', crewIds: [] }).state;
    Object.assign(again.active[0], { risk: 1, botch: 0 });
    const col2 = E.collectOp(again, again.active[0].endsAt, always(0.99), { runId: again.active[0].runId });
    assert.equal(col2.result.outcome.chase.tutorial, true);
    // Floor it: the practice round (1.8× windows, the arrow), and from then on a bust is a draw.
    const st = E.startPlay(col2.state, again.active[0].endsAt + 1000, rng(4), { kind: 'chase', ref: col2.state.plays.chase.id });
    assert.equal(st.result.play.params.practice, true);
    assert.deepEqual(st.result.play.meta, { tutorial: true, op: 'Lift Some Wallets' });
    assert.equal(st.state.plays.seen.junction, 1);
    const b = bustReady({ seen: 1 });
    assert.equal(E.collectOp(b.s, b.at, always(0.99), { runId: b.run.runId }).state.plays.chase, null);
    const c = floorIt({ seen: 1, collectRng: always(0.01) });
    assert.equal(c.play.params.practice, false);
    assert.equal(c.play.meta.tutorial, false);
  });

  test('Collect all and raids never chase; one chase at a time', () => {
    const a = bustReady();
    const all = E.collectAll(a.s, a.at, rng(3));
    assert.equal(all.result.outcomes[0].type, 'busted');
    assert.equal(all.state.plays.chase, null);
    assert.equal(all.result.outcomes[0].chase, undefined);
    // A raid (starting a job at 90+ heat) is not a collect at all.
    const hot = newState({ heat: 95, stash: 9000 });
    const raid = E.startOp(hot, T0, always(0.01), { opId: 'pickpocket', crewIds: [] });
    assert.equal(raid.result.outcome.type, 'raid');
    assert.equal(raid.state.plays.chase, null);
    // Two busts: the second waits for the first chase to be over.
    const b = bustReady();
    const first = E.collectOp(b.s, b.at, rng(3), { runId: b.run.runId });
    const again = structuredClone(first.state);
    again.jail = null; // out already (a test shortcut), and straight back to work
    const st = E.startOp(again, b.at + 100, rng(1), { opId: 'pickpocket', crewIds: [] }).state;
    Object.assign(st.active[0], { risk: 1, botch: 0, endsAt: b.at + 500 });
    const second = E.collectOp(st, b.at + 500, rng(3), { runId: st.active[0].runId });
    assert.equal(second.result.outcome.type, 'busted');
    assert.equal(second.result.outcome.chase, undefined);
    assert.deepEqual(second.state.plays.chase, first.state.plays.chase);
  });
});

describe('The Getaway: Hands up and the fuse', () => {
  test('Hands up is today\'s bust exactly', () => {
    const crew = [member('driver'), member('dealer')];
    const { s, run, at } = bustReady({ crew, arrest: 1, respect: 40, runRespect: 40 });
    const col = E.collectOp(s, at, rng(3), { runId: run.runId });
    const id = col.state.plays.chase.id;
    const up = E.forfeitPlay(col.state, at + 9000, rng(6), { id });
    assert.deepEqual(up.result.report, { grade: 'HANDS_UP', stamp: 'BUSTED', parts: [], score: 0, effects: [], id, kind: 'chase' });
    assert.equal(up.state.plays.chase, null);
    assert.equal(up.state.hidden.chase, undefined);
    const base = today(() => {
      const c = E.collectOp(s, at, rng(3), { runId: run.runId }).state;
      return E.tick(c, at + 9000, rng(6)).state;
    });
    assert.deepEqual(bare(up.state), bare(base));
    // It is over: no Floor it, no second Hands up.
    assert.throws(() => E.startPlay(up.state, at + 9500, rng(1), { kind: 'chase', ref: id }), /sirens have moved on/);
    assert.throws(() => E.forfeitPlay(up.state, at + 9500, rng(1), { id }), /round is over/);
  });

  test('a fuse that runs out is today\'s bust exactly; Floor it after that is refused', () => {
    const { s, run, at } = bustReady({ crew: [member('muscle')], arrest: 1 });
    const col = E.collectOp(s, at, rng(3), { runId: run.runId });
    const { id, until } = col.state.plays.chase;
    assert.equal(until, at + CHASE.fuseMs);
    const still = E.tick(col.state, until, rng(6)).state;
    assert.equal(still.plays.chase.id, id, 'still on offer at the last moment');
    const gone = E.tick(col.state, until + 1, rng(6)).state;
    assert.equal(gone.plays.chase, null);
    assert.equal(gone.hidden.chase, undefined);
    const base = today(() => E.tick(E.collectOp(s, at, rng(3), { runId: run.runId }).state, until + 1, rng(6)).state);
    assert.deepEqual(bare(gone), bare(base));
    assert.throws(() => E.startPlay(gone, until + 2, rng(1), { kind: 'chase', ref: id }), /sirens have moved on/);
    assert.throws(() => E.finishPlay(col.state, at + 1000, rng(1), { id, inputs: { turns: [] } }), /round is over/, 'the offer is not a round');
  });
});

describe('The Getaway: Floor it', () => {
  test('commits you: the jail grows by 25% of the bust\'s time and heat by 4, now, and the round opens (in jail)', () => {
    const { s, play, bust, at } = floorIt();
    assert.ok(bust.jail.until > at, 'jailed while deciding');
    const added = 25 * 1000 * CHASE.penaltyJail;
    assert.equal(s.jail.until, bust.jail.until + added);
    assert.equal(play.kind, 'chase');
    assert.equal(play.engine, 'junction');
    assert.equal(play.ref, bust.plays.chase.id);
    assert.equal(s.plays.open.id, play.id);
    assert.equal(s.plays.chase.started, true);
    assert.ok(Math.abs(s.heat - Math.min(100, bust.heat + 4)) < 0.2, `heat ${bust.heat} → ${s.heat}`);
    assert.ok(s.stats.jailSeconds >= bust.stats.jailSeconds + 6);
    // Bail grows with the time: what is owed stays proportional to the time left.
    const now = at + 3000;
    assert.ok(Math.abs(bailCost(s.jail, now) - bailCost(bust.jail, now) * ((s.jail.until - now) / (bust.jail.until - now))) <= 1);
    assert.throws(() => E.startPlay(s, at + 3500, rng(1), { kind: 'chase', ref: play.ref }), /sirens have moved on/, 'once');
    assert.throws(() => E.startPlay(bust, at + 3000, rng(1), { kind: 'chase', ref: 'c-nope' }), /sirens have moved on/);
  });

  test('lengthenJail (server/game/jail.js, shared with Do Your Time) keeps bail proportional and stats.jailSeconds in step; no term, no change', () => {
    assert.equal(CHASE_KIND.lengthenJail, undefined, 'no local copy: the Getaway uses the jail module\'s');
    const s = newState();
    s.jail = { since: T0, until: T0 + 100_000, bail: 1000, reason: 'x' };
    s.stats.jailSeconds = 100;
    const now = T0 + 20_000;
    const owed = bailCost(s.jail, now);
    const r = lengthenJail(s, now, 0.5);
    assert.equal(r.until, T0 + 140_000);
    assert.equal(r.ms, 40_000);
    assert.ok(Math.abs(r.bail - owed * 0.5) <= 1);
    assert.equal(s.jail.bail, 1400);
    assert.equal(s.stats.jailSeconds, 140);
    assert.ok(Math.abs(bailCost(s.jail, now) - owed * 1.5) <= 1);
    // The penalty for running goes through lengthenJailBy: exactly the ms asked for, even with under 5 s left.
    const late = newState();
    late.jail = { since: T0, until: now + 2000, bail: 100, reason: 'x' };
    assert.equal(lengthenJailBy(late, now, 3000).ms, 3000);
    assert.equal(late.jail.until, now + 5000);
    const free = newState();
    assert.deepEqual(lengthenJail(free, now, 0.5), { until: 0, ms: 0, bail: 0 });
    assert.equal(free.jail, null);
  });

  test('releaseJailBy gives a bust\'s time back in full: no 5 s floor, and the boss walks when it covers the rest', () => {
    const s = newState();
    s.jail = { since: T0, until: T0 + 100_000, bail: 1000, reason: 'x' };
    s.stats.jailSeconds = 100;
    const now = T0 + 20_000;
    const r = releaseJailBy(s, now, 78_000);
    assert.equal(r.ms, -78_000);
    assert.equal(s.jail.until, now + 2000, 'down to 2 s: no floor on time that is no longer owed');
    assert.equal(s.stats.jailSeconds, 22);
    assert.equal(s.jail.bail, 220);
    const walk = releaseJailBy(s, now, 60_000);
    assert.equal(walk.until, 0);
    assert.equal(walk.ms, -2000);
    assert.ok(walk.bail < 0);
    assert.equal(s.jail, null, 'free');
    assert.equal(s.stats.jailSeconds, 20);
    assert.deepEqual(releaseJailBy(s, now, 1000), { until: 0, ms: 0, bail: 0 });
  });
});

describe('The Getaway: the result', () => {
  test('GOT AWAY: no jail, no arrests, half the seizure back, no lost face, +6 heat in all, and 25% of the take', () => {
    const crew = [member('driver', { skill: 60 }), member('muscle', { loyalty: 80 })];
    const { s, play, bust, outcome, at } = floorIt({ crew, arrest: 1, respect: 40, runRespect: 40, stash: 8000 });
    const before = bustReady({ crew, arrest: 1, respect: 40, runRespect: 40, stash: 8000 }).s;
    const fin = finish(s, play, J.ideal(play.params));
    const r = fin.result.report;
    const after = fin.state;
    const refund = Math.floor(outcome.seized / 2);
    const take = Math.round(0.25 * ((before.active[0].payMin + before.active[0].payMax) / 2));
    assert.equal(r.grade, 'GOT_AWAY');
    assert.equal(r.stamp, CHASE_GRADES.GOT_AWAY);
    assert.equal(r.clean, 3);
    assert.equal(r.refund, refund);
    assert.equal(r.take, take);
    assert.ok(Math.abs(after.stash - (bust.stash + refund + take)) < 1, `${bust.stash} + ${refund + take} → ${after.stash}`);
    assert.equal(after.jail, null, 'no County');
    for (const m of crew) {
      const a = after.crew.find((c) => c.id === m.id);
      assert.equal(a.jailUntil, 0);
      assert.equal(a.loyalty, m.loyalty, 'the arrest\'s loyalty back');
    }
    assert.deepEqual(r.freed.map((f) => f.id), crew.map((m) => m.id));
    assert.equal(after.respect, 40, 'no lost face');
    // The bust's 10 and the 4 for running, less 8: the bust cost 6 heat in all.
    assert.equal(r.effects[2].v, -(GAME.bustHeat + CHASE.penaltyHeat - CHASE.getawayHeat));
    assert.ok(after.heat < bust.heat);
    assert.equal(after.stats.getaways, 1);
    assert.equal(after.stats.closeCalls, 0);
    assert.equal(after.stats.seized, outcome.seized - refund);
    assert.equal(after.plays.chase, null);
    assert.equal(after.hidden.chase, undefined);
    assert.equal(after.plays.open, null);
    assert.ok(OUTCOME_LINES.escaped.all.map((l) => l.replace('{payout}', `$${take}`)).includes(r.line));
    assert.deepEqual(r.effects.map((e) => e.k), ['cash', 'jail', 'heat', 'respect']);
    assert.equal(r.effects[0].v, refund + take);
    assert.ok(r.effects[1].v < 0 && r.effects[2].v < 0 && r.effects[3].v === 10);
    assert.match(after.log[0].text, /^Got away after Lift Some Wallets\./);
    noSecrets(fin.result, 'finish');
  });

  test('GOT AWAY puts back the term that was running before the bust', () => {
    const { s, run, at } = bustReady();
    const old = { since: T0, until: at + 20_000, bail: 200, reason: 'Old charge' }; // still running when the chase ends
    s.jail = { ...old };
    const col = E.collectOp(s, at, rng(3), { runId: run.runId });
    assert.equal(col.state.jail.until, at + 25_000);
    const st = E.startPlay(col.state, at + 1000, rng(4), { kind: 'chase', ref: col.state.plays.chase.id });
    const fin = finish(st.state, st.result.play, J.ideal(st.result.play.params));
    assert.equal(fin.result.report.grade, 'GOT_AWAY');
    assert.deepEqual(fin.state.jail, old);
  });

  test('GOT AWAY shortens a term that grew after Floor it by the bust\'s time and the penalty instead', () => {
    const { s, play, bust } = floorIt();
    const pen = s.jail.until - bust.jail.until;
    const now = play.goAt + 1000;
    imposeJail(s, now, 120, 500, 'Another charge'); // a second bust lands while the sirens are still behind you
    const merged = s.jail.until;
    const fin = finish(s, play, J.ideal(play.params));
    assert.equal(fin.result.report.grade, 'GOT_AWAY');
    assert.equal(fin.state.jail.until, merged - 25_000 - pen);
  });

  test('GOT AWAY after bail was posted: the cash comes back, and there is no term to touch', () => {
    const { s, run, at } = bustReady({ stash: 5000 });
    const col = E.collectOp(s, at, rng(3), { runId: run.runId });
    const bailed = E.postBail(col.state, at + 1000, rng(2)).state;
    assert.equal(bailed.jail, null);
    const st = E.startPlay(bailed, at + 2000, rng(4), { kind: 'chase', ref: bailed.plays.chase.id });
    assert.equal(st.state.jail, null, 'no term to lengthen');
    const fin = finish(st.state, st.result.play, J.ideal(st.result.play.params));
    assert.equal(fin.result.report.grade, 'GOT_AWAY');
    assert.equal(fin.state.jail, null);
    assert.ok(fin.result.report.refund > 0);
  });

  test('WINGED: the arrests are undone and the bust\'s jail halved; the seizure and the lost face stand', () => {
    const crew = [member('driver'), member('muscle')];
    const { s, play, bust, at } = floorIt({ seen: 1, collectRng: always(0.01), crew, arrest: 1, respect: 40, runRespect: 40 });
    const fin = finish(s, play, cleanTurns(play.params, 2));
    const r = fin.result.report;
    assert.equal(r.grade, 'WINGED');
    assert.equal(r.clean, 2);
    assert.equal(fin.state.jail.until, bust.jail.until - 12_500, 'half the bust\'s 25 s off, and the penalty back');
    for (const m of crew) assert.equal(fin.state.crew.find((c) => c.id === m.id).jailUntil, 0);
    assert.ok(Math.abs(fin.state.stash - bust.stash) < 1, 'the seizure stands');
    assert.equal(fin.state.respect, bust.respect, 'so does the lost face');
    assert.ok(Math.abs(fin.state.heat - (s.heat - 4)) < 0.2, 'the 4 heat for running back');
    assert.equal(fin.state.stats.closeCalls, 1);
    assert.equal(fin.state.stats.getaways, 0);
    assert.ok(OUTCOME_LINES.winged.all.includes(r.line));
    assert.ok(at > 0);
  });

  test('BOXED IN keeps everything, the penalty for running included', () => {
    const crew = [member('driver')];
    const { s, play, bust } = floorIt({ seen: 1, collectRng: always(0.01), crew, arrest: 1 });
    const fin = finish(s, play, cleanTurns(play.params, 1));
    const r = fin.result.report;
    assert.equal(r.grade, 'BOXED_IN');
    assert.equal(r.stamp, 'BOXED IN');
    assert.equal(fin.state.jail.until, s.jail.until);
    assert.equal(fin.state.jail.until - bust.jail.until, 6250);
    assert.ok(fin.state.crew[0].jailUntil > fin.state.lastTick, 'the Wheelman stays inside');
    assert.deepEqual(r.effects, [{ k: 'jail', v: 6250 }, { k: 'heat', v: 4 }]);
    assert.ok(OUTCOME_LINES.boxed.all.map((l) => l.replace('{op}', 'Lift Some Wallets')).includes(r.line));
    assert.match(fin.state.log[0].text, /^Boxed in after Lift Some Wallets\. Running cost you 7s more in County and 4 heat\.$/);
  });

  test('a started chase that expires, is forfeited, is run over by another play or finishes late is BOXED IN', () => {
    const { s, play } = floorIt({ seen: 1, collectRng: always(0.01) });
    const boxed = (st) => {
      assert.equal(st.plays.chase, null);
      assert.equal(st.hidden.chase, undefined);
      assert.equal(st.plays.open, null);
      assert.equal(st.jail.until, s.jail.until, 'the penalty stays');
    };
    // Expiry: housekeeping, 5 s past the deadline.
    assert.ok(E.tick(s, play.deadline + PLAY.expireAfterMs, rng(1)).state.plays.chase, 'not yet');
    const ex = E.tick(s, play.deadline + PLAY.expireAfterMs + 1, rng(1)).state;
    boxed(ex);
    assert.match(ex.log[0].text, /^Boxed in after/);
    // Forfeit.
    const ff = E.forfeitPlay(s, play.goAt + 500, rng(1), { id: play.id });
    assert.equal(ff.result.report.grade, 'BOXED_IN');
    boxed(ff.state);
    // Hands up is over once you have floored it.
    assert.throws(() => E.forfeitPlay(s, play.goAt + 500, rng(1), { id: play.ref }), /round is over/);
    // Another play over it forfeits it.
    const over = E.startPlay(s, play.goAt + 500, rng(1), { kind: 'drill', ref: 'needle', dev: true });
    assert.equal(over.result.forfeited.grade, 'BOXED_IN');
    assert.equal(over.state.plays.chase, null);
    // A finish later than deadline + 2 s costs what sending nothing would: perfect turns or not.
    const late = finish(s, play, J.ideal(play.params), play.deadline + PLAY.finishGraceMs + 1);
    assert.equal(late.result.report.grade, 'BOXED_IN');
    assert.equal(late.result.report.late, true);
    boxed(late.state);
    assert.deepEqual(late.result.report.effects, ff.result.report.effects);
  });

  test('replays are refused', () => {
    const { s, play } = floorIt();
    const fin = finish(s, play, J.ideal(play.params));
    assert.throws(() => finish(fin.state, play, J.ideal(play.params)), /round is over/);
    assert.throws(() => E.finishPlay(fin.state, finishAt(play), rng(1), { id: play.ref, inputs: J.ideal(play.params) }), /round is over/);
    assert.throws(() => E.startPlay(fin.state, finishAt(play), rng(1), { kind: 'chase', ref: play.ref }), /sirens have moved on/);
    assert.throws(() => E.forfeitPlay(fin.state, finishAt(play), rng(1), { id: play.ref }), /round is over/);
    // Turns into the lights, guesses and a doubled corner are crashes or malformed, never a free retry.
    const c0 = play.params.junctions[0];
    const bad = finish(s, play, { turns: [{ j: 0, d: c0.blocked[0], at: c0.reveal + 300 }] });
    assert.notEqual(bad.result.report.grade, 'GOT_AWAY');
    assert.deepEqual(bad.result.report.marks, ['blocked', 'hesitated', 'hesitated']);
  });

  test('the stash never goes negative: spending it all while the sirens wail dodges nothing', () => {
    for (const grade of ['GOT_AWAY', 'WINGED', 'BOXED_IN', 'HANDS_UP']) {
      const { s, run, at } = bustReady({ seen: 1, crew: [member('driver')], arrest: 1 });
      const col = E.collectOp(s, at, always(0.01), { runId: run.runId });
      col.state.stash = 0;
      col.state.clean = 0;
      if (grade === 'HANDS_UP') {
        const up = E.forfeitPlay(col.state, at + 1000, rng(1), { id: col.state.plays.chase.id });
        assert.ok(up.state.stash >= 0);
        continue;
      }
      const st = E.startPlay(col.state, at + 1000, rng(4), { kind: 'chase', ref: col.state.plays.chase.id });
      const play = st.result.play;
      const fin = finish(st.state, play, cleanTurns(play.params, { GOT_AWAY: 3, WINGED: 2, BOXED_IN: 0 }[grade]));
      assert.equal(fin.result.report.grade, grade);
      assert.ok(fin.state.stash >= 0 && fin.state.clean >= 0, grade);
      if (grade === 'GOT_AWAY') assert.equal(fin.state.stash, fin.result.report.refund + fin.result.report.take);
    }
  });

  test('the Wire hears of a getaway at Associate and up, once an hour', () => {
    const one = floorIt({ seen: 1, collectRng: always(0.01), respect: 900 });
    const fin = finish(one.s, one.play, J.ideal(one.play.params));
    assert.equal(fin.posts.length, 1);
    assert.equal(fin.posts[0].kind, 'event');
    assert.ok(GETAWAY_WIRE.map((l) => l.replace('{name}', 'Test Boss')).includes(fin.posts[0].text));
    // A second getaway in the same hour: no second line.
    const s2 = fin.state;
    s2.jail = null;
    const st = E.startOp(s2, finishAt(one.play) + 1000, rng(1), { opId: 'pickpocket', crewIds: [] }).state;
    Object.assign(st.active[0], { risk: 1, botch: 0 });
    const col = E.collectOp(st, st.active[0].endsAt, always(0.01), { runId: st.active[0].runId });
    const two = E.startPlay(col.state, st.active[0].endsAt + 1000, rng(4), { kind: 'chase', ref: col.state.plays.chase.id });
    const fin2 = finish(two.state, two.result.play, J.ideal(two.result.play.params));
    assert.equal(fin2.result.report.grade, 'GOT_AWAY');
    assert.equal(fin2.posts.length, 0);
    // A Street Rat's getaway is nobody's news.
    const rat = floorIt({ seen: 1, collectRng: always(0.01) });
    assert.equal(finish(rat.s, rat.play, J.ideal(rat.play.params)).posts.length, 0);
  });
});

describe('The Getaway and Do Your Time together', () => {
  /** A chaseable bust with a sentence long enough for the call (`secs` of County). */
  function longBust({ secs = 120, seen = 0 } = {}) {
    const { s, run, at } = bustReady({ seen });
    run.jailSeconds = secs;
    const col = E.collectOp(s, at, seen ? always(0.01) : rng(3), { runId: run.runId });
    assert.ok(col.state.plays.chase, 'chaseable');
    return { bust: col.state, at, id: col.state.plays.chase.id };
  }

  test('BOXED IN lands in County with Do Your Time open at once: the call works on the very first term', () => {
    const { bust, at, id } = longBust();
    assert.equal(bust.jail.yard.first, true, 'the boss\'s first term');
    const st = E.startPlay(bust, at + 2000, rng(4), { kind: 'chase', ref: id });
    assert.equal(st.state.jail.until - bust.jail.until, 30_000, 'the penalty: 25% of the 120 s the bust added');
    assert.deepEqual(st.state.jail.yard, bust.jail.yard, 'running does not touch the count');
    const play = st.result.play;
    const fin = finish(st.state, play, cleanTurns(play.params, 0));
    assert.equal(fin.result.report.grade, 'WINGED', 'the tutorial never lands below a close call');
    // A boss who is not on the tutorial any more is boxed in by the same turns.
    const again = longBust({ seen: 1 });
    const st2 = E.startPlay(again.bust, again.at + 2000, rng(4), { kind: 'chase', ref: again.id });
    const done = finish(st2.state, st2.result.play, cleanTurns(st2.result.play.params, 1));
    assert.equal(done.result.report.grade, 'BOXED_IN');
    const now = finishAt(st2.result.play) + 500;
    const opts = yardOptions(done.state, now);
    assert.equal(opts.call.ok, true, 'the jail banner offers the call');
    assert.equal(opts.env.show, false, 'the envelope waits for the next sentence');
    const call = E.startPlay(done.state, now, rng(7), { kind: 'yard', ref: 'call' });
    assert.equal(call.result.play.kind, 'yard');
    assert.equal(call.result.play.engine, 'rotary');
    assert.equal(call.state.jail.yard.call, 1);
  });

  test('the sirens come first: no call or envelope while a chase is on offer or running; both open once it lands', () => {
    const { bust, at, id } = longBust({ seen: 1 });
    bust.jail.yard.first = false; // the envelope is on the table too
    const opts = yardOptions(bust, at + 1000);
    for (const o of [opts.call, opts.env]) assert.deepEqual([o.ok, o.code, o.why], [false, 'chase', 'The sirens come first.']);
    assert.equal(opts.sirens, true);
    for (const ref of ['call', 'envelope']) {
      assert.throws(() => E.startPlay(bust, at + 1000, rng(7), { kind: 'yard', ref }), (e) => e.code === 'chase' && /The sirens come first/.test(e.message), ref);
    }
    // Running: the row waits too; a start sent over the running round is the one-stage-play rule's (below).
    const st = E.startPlay(bust, at + 2000, rng(4), { kind: 'chase', ref: id });
    assert.equal(yardOptions(st.state, at + 3000).sirens, true);
    assert.equal(yardOptions(st.state, at + 3000).call.code, 'chase');
    // Landed (boxed in): the call is open at once.
    const done = finish(st.state, st.result.play, cleanTurns(st.result.play.params, 0));
    assert.equal(done.result.report.grade, 'BOXED_IN');
    const after = finishAt(st.result.play) + 100;
    assert.equal(yardOptions(done.state, after).call.ok, true);
    assert.equal(E.startPlay(done.state, after, rng(7), { kind: 'yard', ref: 'call' }).result.play.engine, 'rotary');
    // Hands up: open at once too.
    const two = longBust({ seen: 1 });
    const up = E.forfeitPlay(two.bust, two.at + 1000, rng(1), { id: two.id });
    assert.equal(up.result.report.grade, 'HANDS_UP');
    assert.equal(E.startPlay(up.state, two.at + 1500, rng(7), { kind: 'yard', ref: 'call' }).result.play.engine, 'rotary');
    // The fuse burnt out: the chase is gone, and so is the wait.
    const three = longBust({ seen: 1 });
    const late = three.at + CHASE.fuseMs + 1000;
    assert.equal(yardOptions(three.bust, late).call.ok, true, 'the page reads a fuse past its end as gone');
    assert.equal(E.startPlay(three.bust, late, rng(7), { kind: 'yard', ref: 'call' }).result.play.engine, 'rotary');
  });

  test('one stage play at a time: a call sent over a running chase boxes the chase in; Floor it over a call hangs up', () => {
    const one = longBust({ seen: 1 });
    const st = E.startPlay(one.bust, one.at + 2000, rng(4), { kind: 'chase', ref: one.id });
    const call = E.startPlay(st.state, one.at + 3000, rng(7), { kind: 'yard', ref: 'call' });
    assert.equal(call.result.forfeited.kind, 'chase');
    assert.equal(call.result.forfeited.grade, 'BOXED_IN', 'running was committed');
    assert.equal(call.state.plays.chase, null);
    assert.equal(call.state.plays.open.kind, 'yard');
    assert.equal(call.state.jail.until, st.state.jail.until, 'the penalty stands');
    // The other way round: a call already dialling when the bust lands, then Floor it from the sirens.
    const { s, run, at } = bustReady({ seen: 1 });
    run.jailSeconds = 120;
    s.jail = { since: T0, until: at + 200_000, bail: 900, reason: 'Old charge' };
    // The call starts before the bust (nothing on the books yet), and the bust lands while it is open.
    const dial = E.startPlay(s, at - 500, rng(7), { kind: 'yard', ref: 'call' });
    const col = E.collectOp(dial.state, at, always(0.01), { runId: run.runId });
    assert.equal(col.state.plays.open.kind, 'yard', 'a collect leaves the call alone');
    const id = col.state.plays.chase.id;
    const runIt = E.startPlay(col.state, at + 2000, rng(4), { kind: 'chase', ref: id });
    assert.equal(runIt.result.forfeited.kind, 'yard');
    assert.equal(runIt.result.forfeited.grade, 'FORFEIT');
    assert.equal(runIt.state.jail.yard.call, 1, 'the call is spent');
    assert.equal(runIt.state.plays.open.kind, 'chase');
  });

  test('GOT AWAY that puts back an older term keeps what was used of Do Your Time on it', () => {
    const { s, run, at } = bustReady({ seen: 1 });
    run.jailSeconds = 60;
    s.jail = { since: T0, until: at + 200_000, bail: 900, reason: 'Old charge' };
    // A call already dialling when the bust lands, and a wrong number while the sirens wait: the release does not
    // move, the call is spent.
    const dial = E.startPlay(s, at - 500, rng(7), { kind: 'yard', ref: 'call' });
    const col = E.collectOp(dial.state, at, always(0.01), { runId: run.runId });
    const id = col.state.plays.chase.id;
    const wrong = E.finishPlay(col.state, dial.result.play.goAt + 4000, rng(8), { id: dial.result.play.id, inputs: { digits: [{ d: 0, at: 3000 }] } });
    assert.equal(wrong.result.report.grade, 'WRONG_NUMBER');
    const st = E.startPlay(wrong.state, at + 6000, rng(4), { kind: 'chase', ref: id });
    const fin = finish(st.state, st.result.play, J.ideal(st.result.play.params));
    assert.equal(fin.result.report.grade, 'GOT_AWAY');
    assert.equal(fin.state.jail.until, at + 200_000, 'the older term is back');
    assert.equal(fin.state.jail.yard.call, 1, 'and the call made on it stays made');
    assert.throws(() => E.startPlay(fin.state, finishAt(st.result.play) + 100, rng(9), { kind: 'yard', ref: 'call' }), /One per sentence/);
  });

  test('the 50% cap holds when a cut lands on the bust\'s time before the chase: a getaway gives back only what is left of it', () => {
    // A 1,000 s term already running, a Lawyer on the crew, a bust that adds 200 s. The call (35%) was already
    // dialling when the bust landed and connects while the sirens wait; the getaway, then the envelope (30%, trimmed
    // to the cap). The honest order (the getaway first, then both moves) must end in the same place.
    const R = engineFor('rotary');
    const G = engineFor('guard');
    const dialNow = (state, now) => {
      const a = E.startPlay(state, now, rng(7), { kind: 'yard', ref: 'call' });
      const inputs = R.ideal(a.result.play.params);
      return { a, inputs, t: a.result.play.goAt + inputs.digits.at(-1).at + 10 };
    };
    const slip = (state, now) => {
      const a = E.startPlay(state, now, rng(9), { kind: 'yard', ref: 'envelope' });
      const inputs = G.ideal(a.result.play.params);
      const t = a.result.play.goAt + inputs.path.at(-1)[0] + 10;
      return { st: E.finishPlay(a.state, t, rng(10), { id: a.result.play.id, inputs }).state, t };
    };
    const releases = {};
    for (const order of ['in flight', 'honest']) {
      const { s, run, at } = bustReady({ seen: 1, crew: [member('lawyer')] });
      s.plays.seen.rotary = 3;
      s.plays.seen.guard = 3;
      run.jailSeconds = 1200;
      s.jail = { since: at - 200_000, until: at + 1_000_000, bail: 5000, reason: 'Old charge', yard: { call: 0, env: 0, cut: 0, caught: false, first: false, long: true } };
      s.stats.jailSeconds = 1200;
      let st;
      let t;
      let id;
      if (order === 'in flight') {
        const c = dialNow(s, at - 1500);
        const col = E.collectOp(c.a.state, at, always(0.01), { runId: run.runId });
        assert.equal(col.result.outcome.jailSeconds, 1200);
        id = col.state.plays.chase.id;
        t = Math.max(c.t, at + 100);
        const done = E.finishPlay(col.state, t, rng(8), { id: c.a.result.play.id, inputs: c.inputs });
        assert.equal(done.result.report.grade, 'CONNECTED', 'the call was already dialling: it lands');
        st = done.state;
      } else {
        const col = E.collectOp(s, at, always(0.01), { runId: run.runId });
        id = col.state.plays.chase.id;
        st = col.state;
        t = at + 100;
      }
      const go = E.startPlay(st, t + 300, rng(4), { kind: 'chase', ref: id });
      const fin = finish(go.state, go.result.play, J.ideal(go.result.play.params));
      assert.equal(fin.result.report.grade, 'GOT_AWAY', order);
      st = fin.state;
      t = finishAt(go.result.play) + 100;
      if (order === 'honest') {
        const c = dialNow(st, t);
        st = E.finishPlay(c.a.state, c.t, rng(8), { id: c.a.result.play.id, inputs: c.inputs }).state;
        t = c.t;
      }
      ({ st, t } = slip(st, t + 300));
      assert.equal(st.jail.yard.cut, YARD_CAP, `${order}: the sentence is capped`);
      releases[order] = st.jail.until - at;
      // What was left of the old term at the bust: 1,000 s. Half of it may go, no more (a few seconds pass between
      // the cuts, and each cut takes its share of the time left then).
      assert.ok(releases[order] >= 500_000 - 15_000, `${order}: the old term was cut to ${Math.round(releases[order] / 1000)} s of 1,000`);
    }
    assert.ok(Math.abs(releases['in flight'] - releases.honest) < 15_000, `${Math.round(releases['in flight'] / 1000)} s against ${Math.round(releases.honest / 1000)} s`);
  });

  test('a getaway gives back time only on the sentence it ran from: bail and a fresh charge mid-chase are left alone', () => {
    const { s, run, at } = bustReady({ seen: 1 });
    run.jailSeconds = 120;
    const col = E.collectOp(s, at, always(0.01), { runId: run.runId });
    const id = col.state.plays.chase.id;
    const go = E.startPlay(col.state, at + 1000, rng(4), { kind: 'chase', ref: id });
    const p = go.result.play;
    // Bail out while the corners come, and a second job (already on the clock) busts: a fresh sentence.
    let st = E.postBail(go.state, p.goAt + 500, rng(2)).state;
    assert.equal(st.jail, null);
    imposeJail(st, p.goAt + 1000, 120, 400, 'Another charge');
    const fresh = structuredClone(st.jail);
    const fin = finish(st, p, J.ideal(p.params));
    assert.equal(fin.result.report.grade, 'GOT_AWAY');
    assert.equal(fin.state.jail.until, fresh.until, 'the new sentence keeps every second');
    assert.equal(fin.state.jail.bail, fresh.bail);
    assert.ok(!fin.result.report.effects.some((e) => e.k === 'jail' && e.v), 'and the report claims none of it');
    // WINGED likewise.
    const w = E.startPlay(E.collectOp(bustReady({ seen: 1 }).s, at, always(0.01), { runId: run.runId }).state, at + 1000, rng(4), { kind: 'chase', ref: id });
    let ws = E.postBail(w.state, w.result.play.goAt + 500, rng(2)).state;
    imposeJail(ws, w.result.play.goAt + 1000, 120, 400, 'Another charge');
    const before = ws.jail.until;
    const wf = finish(ws, w.result.play, cleanTurns(w.result.play.params, 2));
    assert.equal(wf.result.report.grade, 'WINGED');
    assert.equal(wf.state.jail.until, before);
    // Bail before Floor it and a fresh charge: running does not lengthen a sentence the bust never gave.
    const b = bustReady({ seen: 1 });
    b.run.jailSeconds = 120;
    const c2 = E.collectOp(b.s, b.at, always(0.01), { runId: b.run.runId });
    const out = E.postBail(c2.state, b.at + 500, rng(2)).state;
    imposeJail(out, b.at + 800, 90, 300, 'Another charge');
    const until = out.jail.until;
    const run2 = E.startPlay(out, b.at + 1000, rng(4), { kind: 'chase', ref: c2.state.plays.chase.id });
    assert.equal(run2.state.jail.until, until, 'no penalty on the new sentence');
    assert.ok(run2.state.heat > out.heat, 'the heat of running still lands');
  });

  test('WINGED or GOT AWAY that covers the rest of the stay lets the boss walk: no 5 s floor on time given back', () => {
    const { s, play } = floorIt({ seen: 1, collectRng: always(0.01) });
    // A pickpocket's 25 s: half of it and the 6.25 s penalty (18.75 s) cover what is left by the end of the round.
    const now = play.deadline + 1500;
    assert.ok(s.jail.until - now < 18_750 && s.jail.until - now > 0, `left ${s.jail.until - now}`);
    const fin = finish(s, play, cleanTurns(play.params, 2), now);
    assert.equal(fin.result.report.grade, 'WINGED');
    assert.equal(fin.state.jail, null, 'out, not held for 5 s more');
    assert.ok(fin.result.report.effects[0].v < 0);
  });
});

describe('The Getaway: what shows, and how long it lasts', () => {
  test('nothing secret shows: the view, the offer, the round and the results', () => {
    const { s, play, bust, outcome, start } = floorIt({ crew: [member('driver')], arrest: 1 });
    assert.deepEqual(Object.keys(bust.plays.chase).sort(), ['at', 'id', 'opId', 'runId', 'started', 'tutorial', 'until']);
    assert.deepEqual(Object.keys(outcome.chase).sort(), ['id', 'tutorial', 'until']);
    for (const st of [bust, s]) {
      const v = buildView(st, T0 + MIN);
      assert.equal(v.state.hidden, undefined);
      noSecrets(v.state.plays, 'view plays');
    }
    noSecrets(start.result, 'start');
    noSecrets({ outcome }, 'collect');
    assert.equal(play.params.wheel.name.length > 0, true);
    assert.equal(play.params.wheel.skill, undefined, 'the Wheelman\'s skill stays on the server');
  });

  test('housekeeping drops a stale bag and a started chase whose round is gone, and leaves a foreign side play alone', () => {
    const { s, play } = floorIt();
    const orphan = structuredClone(s);
    orphan.plays.open = null;
    const t = E.tick(orphan, play.goAt + 100, rng(1)).state;
    assert.equal(t.plays.chase, null);
    assert.equal(t.hidden.chase, undefined);
    const stale = newState();
    stale.hidden.chase = { id: 'c-r1', at: T0, refund: {} };
    assert.equal(E.tick(stale, T0 + 1000, rng(1)).state.hidden.chase, undefined);
    const foreign = newState();
    foreign.plays.chase = { id: 'p77', engine: 'needle', params: {}, goAt: T0, deadline: T0 + 5000, issuedAt: T0, meta: null };
    assert.equal(E.tick(foreign, T0 + 1000, rng(1)).state.plays.chase.id, 'p77');
  });

  test('every chase is settled within 60 s of its bust, whatever the player does', () => {
    const behaviours = ['ignore', 'handsUp', 'run', 'runAndClose', 'runLate', 'runAndCrash'];
    let settled = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const pick = seededRandom(seed * 7919);
      const how = behaviours[seed % behaviours.length];
      const { s, run, at } = bustReady({ seen: seed % 3 ? 1 : 0, crew: seed % 2 ? [member('driver', { skill: 30 + seed })] : [], arrest: 0.5 });
      let st = E.collectOp(s, at, always(0.01), { runId: run.runId }).state;
      const id = st.plays.chase.id;
      let now = at;
      const step = () => { now += 500 + Math.floor(pick() * 4000); };
      const sweep = () => { st = E.tick(st, now, rng(seed)).state; };
      if (how === 'handsUp') {
        step();
        st = E.forfeitPlay(st, now, rng(seed), { id }).state;
      } else if (how !== 'ignore') {
        now = at + Math.floor(pick() * CHASE.fuseMs);
        const started = E.startPlay(st, now, rng(seed), { kind: 'chase', ref: id });
        st = started.state;
        const play = started.result.play;
        if (how === 'run') st = finish(st, play, J.ideal(play.params)).state;
        if (how === 'runAndCrash') st = finish(st, play, { turns: [] }).state;
        if (how === 'runLate') st = finish(st, play, J.ideal(play.params), play.deadline + PLAY.finishGraceMs + 1 + Math.floor(pick() * 3000)).state;
        // runAndClose: the tab is gone; only the sweeps below come.
      }
      while (now < at + 60_000) {
        step();
        sweep();
        // Only the open stage play ever has a hidden play record; the chase keeps its own bag.
        for (const k of Object.keys(st.hidden.plays)) assert.equal(k, st.plays.open?.id, `${how}: a hidden record without its play`);
      }
      st = E.tick(st, at + 60_000, rng(seed)).state;
      assert.equal(st.plays.chase, null, `seed ${seed} (${how}): settled`);
      assert.equal(st.hidden.chase, undefined, `seed ${seed} (${how}): no bag left`);
      assert.ok(st.stash >= 0);
      settled += 1;
    }
    assert.equal(settled, 60);
  });

  test('its lines, stamps, log lines and Wire lines are clean copy', () => {
    copyCheck('chase outcome lines', { escaped: OUTCOME_LINES.escaped, winged: OUTCOME_LINES.winged, boxed: OUTCOME_LINES.boxed });
    for (const type of ['escaped', 'winged', 'boxed']) {
      assert.ok(OUTCOME_LINES[type].all.length >= 4, type);
      for (const l of OUTCOME_LINES[type].all) {
        assert.ok(l.length <= 110, l);
        assert.doesNotMatch(l, /\b(he|she|him|her|his|man|woman)\b/i, `the boss can be anyone: ${l}`);
      }
    }
    copyCheck('chase wire', GETAWAY_WIRE.map((l) => l.replace('{name}', 'Test Boss')));
    copyCheck('chase grades', CHASE_GRADES);
    // Every log line and report line a chase writes, end to end.
    const lines = [];
    for (const n of [3, 2, 1]) {
      const { s, play } = floorIt({ seen: 1, collectRng: always(0.01), crew: [member('driver'), member('muscle')], arrest: 1, respect: 900 });
      const fin = finish(s, play, cleanTurns(play.params, n));
      lines.push(fin.result.report.line, fin.state.log[0].text, ...fin.posts.map((p) => p.text));
    }
    copyCheck('chase results', lines);
    for (const err of ['The sirens have moved on.', 'Too late to run. They have you.', 'That chase is over.']) copyCheck('chase errors', [err]);
  });
});

describe('The Getaway over HTTP', () => {
  test('bust, SIRENS, Floor it and a getaway; Hands up; and the dev bust is dev only', async () => {
    const dev = await boot();
    const prod = await boot({ dev: false });
    try {
      const c = client(dev.base);
      assert.equal((await c.post('/api/auth/register', { name: 'Wheel Man', password: 'secret123', avatar: { seed: 3, gender: 'm' } })).status, 200);
      const bustOne = async () => {
        const st = await c.post('/api/ops/start', { opId: 'pickpocket', crewIds: [] });
        assert.equal(st.status, 200, st.text);
        const runId = st.body.view.state.active[0].runId;
        assert.equal((await c.post('/api/dev/bust', {})).status, 200);
        const col = await c.post('/api/ops/collect', { runId });
        assert.equal(col.status, 200, col.text);
        assert.equal(col.body.result.outcome.type, 'busted');
        return col;
      };
      const col = await bustOne();
      const offer = col.body.result.outcome.chase;
      assert.deepEqual(Object.keys(offer).sort(), ['id', 'tutorial', 'until']);
      assert.equal(offer.tutorial, true);
      assert.equal(col.body.view.state.plays.chase.id, offer.id);
      assert.doesNotMatch(col.text, /"hidden"|jailBefore|avgPay/);
      // Floor it, while in jail.
      assert.ok(col.body.view.state.jail);
      const st = await c.post('/api/play/start', { kind: 'chase', ref: offer.id });
      assert.equal(st.status, 200, st.text);
      const { play } = st.body.result;
      assert.equal(play.engine, 'junction');
      assert.doesNotMatch(st.text, /"secret"|"seedUsed"|"hidden"|jailBefore/);
      dev.clock.now = play.goAt + play.params.limitMs;
      const fin = await c.post('/api/play/finish', { id: play.id, inputs: J.ideal(play.params) });
      assert.equal(fin.status, 200, fin.text);
      assert.equal(fin.body.result.report.grade, 'GOT_AWAY');
      assert.equal(fin.body.view.state.jail, null);
      assert.equal(fin.body.view.state.plays.chase, null);
      assert.equal(fin.body.view.state.stats.getaways, 1);
      // Hands up on the next one (if it is chaseable): today's bust.
      dev.clock.now += 1000;
      const col2 = await bustOne();
      if (col2.body.result.outcome.chase) {
        const up = await c.post('/api/play/forfeit', { id: col2.body.result.outcome.chase.id });
        assert.equal(up.status, 200);
        assert.equal(up.body.result.report.grade, 'HANDS_UP');
        assert.ok(up.body.view.state.jail);
      }
      // Production: no dev bust.
      const p = client(prod.base);
      await p.post('/api/auth/register', { name: 'Plain Driver', password: 'secret123', avatar: { seed: 4, gender: 'f' } });
      assert.equal((await p.post('/api/dev/bust', {})).status, 404);
    } finally {
      await dev.close();
      await prod.close();
    }
  });
});

// The client files: the stage renderer (engines/junction.js) and the kind's hooks (kinds/chase.js).
// Through kinds/index.js first, as the app loads it (kinds/chase.js alone would meet the outcome module's import cycle).
const KINDS = await load('public/js/play/kinds/index.js');
const KC = await load('public/js/play/kinds/chase.js');
const JX = await load('public/js/play/engines/junction.js');
const OUTCOME = await load('public/js/outcome.js');
const { store } = await load('public/js/store.js');
const SOUND_NAMES = ['tap', 'press', 'deny', 'open', 'close', 'key', 'carriage', 'text', 'buzz', 'knock', 'coins', 'cash', 'sting', 'rankup', 'shot', 'busted'];
const fillAll = (text) => text.replace(/\{(\w+)\}/g, (m, k) => ({ a: 'Ferris', b: 'Ninth', exit: 'Bridge', n: '1', of: '3', op: 'Pickpocketing', names: 'Vinnie Rizzo' }[k] ?? 'X'));
const strings = (o) => (typeof o === 'string' ? [fillAll(o)] : Object.values(o).flatMap(strings));

describe('The Getaway on the client', () => {
  test('every word the renderer and the kind show is clean copy', () => {
    copyCheck('junction renderer', strings(JX.COPY));
    copyCheck('chase kind', strings(KC.COPY));
    copyCheck('chase stamps', Object.values(KC.default.stamps).map((s) => s.label));
    // The radio never says who the boss is: no he, no she.
    for (const line of strings(JX.COPY)) assert.doesNotMatch(line, /\b(him|her|his|he|she)\b/i, line);
    // The result chips, as they read.
    const html = KC.resultHtml({ grade: 'GOT_AWAY', effects: [{ k: 'cash', v: 383 }, { k: 'jail', v: -620_000 }, { k: 'heat', v: -8 }, { k: 'respect', v: 12 }], freed: [{ id: 'm1', name: 'Vinnie Rizzo' }] });
    const words = html.replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.trim()).filter(Boolean);
    assert.ok(words.includes('Got away') && words.some((w) => /in County$/.test(w)) && words.some((w) => /heat$/.test(w)), words.join(' | '));
    copyCheck('chase chips', words);
    // A GOT AWAY that left no time to serve says so, rather than showing a cut.
    const walked = KC.resultHtml({ grade: 'GOT_AWAY', effects: [{ k: 'jail', v: -19_000 }] }, { free: true });
    assert.match(walked, /<span>Walked free<\/span>/);
    assert.doesNotMatch(walked, /in County/);
    assert.match(KC.resultHtml({ grade: 'WINGED', effects: [{ k: 'jail', v: -19_000 }] }, { free: true }), /−0:19 in County/, 'only GOT AWAY says Walked free');
    // The chip counts whole seconds rounded up, as the stage's chip just before it and the log do (a 15.25 s penalty
    // is +0:16 on the stage, in the report and in "16s more in County"), never a second apart.
    assert.match(KC.resultHtml({ grade: 'BOXED_IN', effects: [{ k: 'jail', v: 15_250 }] }), /\+0:16 in County/);
    assert.match(KC.resultHtml({ grade: 'BOXED_IN', effects: [{ k: 'jail', v: 16_000 }] }), /\+0:16 in County/);
    assert.match(KC.resultHtml({ grade: 'WINGED', effects: [{ k: 'jail', v: -59_245 }] }), /−1:00 in County/);
    // No word: no grade, a plain line and a way to ask again.
    const noword = KC.resultHtml({ grade: 'NOWORD' });
    assert.match(noword, /stamp--noword/);
    assert.match(noword, /data-act="net-retry"/);
    copyCheck('chase no word', [KC.COPY.noword, KC.COPY.refresh, KC.COPY.froze]);
  });

  test('a lost answer is read back from the server log, never guessed', () => {
    const log = [
      { t: 5_000, kind: 'op', text: 'Got away after Numbers Racket. $40 of the seizure back, $12 in your coat.' },
      { t: 4_000, kind: 'bust', text: 'Boxed in after Numbers Racket.' }, // an older chase: before this one started
      { t: 3_000, kind: 'op', text: 'Winged after Loan Sharking: shook most of the cruisers.' }
    ];
    const v = { state: { log } };
    assert.deepEqual(KC.loggedResult(v, 4_500, 'Numbers Racket'), { grade: 'GOT_AWAY', text: log[0].text });
    assert.equal(KC.loggedResult(v, 6_000, 'Numbers Racket'), null, 'nothing since the chase started: no word');
    assert.equal(KC.loggedResult(v, 3_500, 'Loan Sharking'), null, 'another job\'s line is not this chase');
    assert.equal(KC.loggedResult({ state: { log: [log[1]] } }, 3_900, 'Numbers Racket').grade, 'BOXED_IN');
    assert.equal(KC.loggedResult(null, 0), null);
    // The page asks instead of landing a grade when the stage closes without a report or Floor it gets no answer.
    const js = src('public/js/play/kinds/chase.js');
    const watch = js.slice(js.indexOf('function watchStage'), js.indexOf('function penaltyOf'));
    assert.match(watch, /settleRun\(/);
    assert.doesNotMatch(watch, /land\(/, 'a closed stage never lands BOXED IN on its own');
    const floor = js.slice(js.indexOf('async function floorIt'), js.indexOf('export default'));
    assert.match(floor, /freshView\(\)/);
    assert.match(floor, /arm\(id, p, c\)/, 'a start that never arrived puts SIRENS back');
    assert.match(floor, /\/play\/forfeit/, 'a start that arrived, answer lost, is put down');
  });

  test('only the existing sounds, no audio files, and every icon is in the sprite', () => {
    const sprite = src('public/assets/icons.svg');
    for (const file of ['public/js/play/engines/junction.js', 'public/js/play/kinds/chase.js']) {
      const js = src(file);
      const used = [...js.matchAll(/sfx\(\s*'([a-z]+)'/g)].map((m) => m[1]);
      assert.ok(used.length > 0, file);
      for (const name of used) assert.ok(SOUND_NAMES.includes(name), `${file}: ${name}`);
      assert.doesNotMatch(js, /\.(mp3|ogg|wav|m4a)\b|new Audio\(/, file);
      for (const [, name] of js.matchAll(/icon\('([a-z-]+)'/g)) assert.match(sprite, new RegExp(`id="gi-${name}"`), `${file}: ${name}`);
    }
    for (const s of Object.values(KC.default.stamps)) {
      assert.ok(SOUND_NAMES.includes(s.sound), s.label);
      assert.match(sprite, new RegExp(`id="gi-${s.icon}"`), s.icon);
    }
    for (const e of Object.values(EXITS)) assert.match(sprite, new RegExp(`id="gi-${e.icon}"`), e.icon);
    const css = src('public/css/play-chase.css');
    for (const c of ['stamp--gotaway', 'stamp--winged', 'sirens', 'jx-card', 'chasecard']) assert.match(css, new RegExp(`\\.${c}\\b`), c);
    // The stage's stamp lands on the map and its chips follow right under it, with no empty box below them.
    assert.match(css, /\.stage--junction \.stage__after \{ justify-content: flex-start;/);
    assert.match(css, /\.stage--junction \.stage__result \{ background: none; \}/);
    assert.match(css, /\.stage--junction\.has-result \.stage__thumb \{ background: none; box-shadow: none; \}/);
    assert.match(src('public/index.html'), /href="\/css\/play-chase\.css"/);
  });

  test('the stamps: GOT AWAY, WINGED and BOXED IN, through the outcome stamp lookup', () => {
    assert.deepEqual(Object.keys(KC.default.stamps).sort(), ['BOXED_IN', 'GOT_AWAY', 'WINGED']);
    assert.match(OUTCOME.stampHtml('GOT_AWAY'), /class="stamp stamp--gotaway".*#gi-race-car.*<span>Got away<\/span>/);
    assert.match(OUTCOME.stampHtml('WINGED'), /stamp--winged.*<span>Winged<\/span>/);
    assert.match(OUTCOME.stampHtml('BOXED_IN'), /stamp--busted.*<span>Boxed in<\/span>/);
    assert.match(KC.resultHtml({ grade: 'HANDS_UP' }), /stamp--busted.*<span>Busted<\/span>/, 'Hands up is the BUSTED stamp');
    for (const a of ['chase-run', 'chase-up']) assert.equal(typeof KINDS.actions[a], 'function', a);
  });

  test('a lit street reads as blocked, the open ones call, and the rule stays under the cards after the tutorial', () => {
    const js = src('public/js/play/engines/junction.js');
    const css = src('public/css/play-chase.css');
    // The card of a street the cruiser blocks: the cruiser over a striped BLOCKED barrier while its light is on, its own
    // exit gone under it, the card a step back; never the brightest way out.
    assert.equal(JX.COPY.blocked, 'Blocked');
    assert.match(js, /<i class="jx-card__block" aria-hidden="true">\$\{icon\('police-car'\)\}<i class="jx-card__bar"><b>\$\{esc\(COPY\.blocked\)\}<\/b><\/i><\/i>/);
    assert.match(css, /\.jx-card\.is-lit \.jx-card__block \{ opacity: 1; \}/);
    assert.match(css, /\.jx-card\.is-lit > :is\(\.jx-card__icon, \.jx-card__name, \.jx-card__street, \.jx-chev\) \{ opacity: 0; \}/);
    assert.match(css, /\.jx-card\.is-lit \{ transform: scale\(\.96\);/);
    // While a light is on the open streets' arrows wake up (still under reduced motion, just no nudge).
    const show = js.slice(js.indexOf('function showLight('), js.indexOf('function hideLight('));
    const hide = js.slice(js.indexOf('function hideLight('), js.indexOf('// ── juice ──'));
    assert.match(show, /cards\.classList\.add\('is-lights'\)/);
    assert.match(hide, /cards\.classList\.remove\('is-lights'\)/);
    assert.match(js, /cards\.classList\.remove\('is-done', 'is-lights'\)/, 'a new corner starts dark');
    assert.match(css, /\.jx-cards\.is-lights \.jx-card:not\(\.is-lit\) \.jx-chev \{[^}]*animation: jxnudge/);
    assert.match(css, /\.modal--stage\.is-reduced \.jx-cards\.is-lights \.jx-card \.jx-chev \{ animation: none; \}/);
    // The rule in a word under the cards of every real chase: the swipe on a phone, the keys on a desk.
    assert.equal(JX.COPY.practice, 'Swipe away from the lights');
    assert.equal(JX.COPY.ruleKeys, 'Away from the lights · ← ↑ →');
    assert.match(js, /<span class="jx-keys jx-keys--rule"><span class="jx-keys__touch">\$\{esc\(COPY\.practice\)\}<\/span><span class="jx-keys__desk">\$\{esc\(COPY\.ruleKeys\)\}<\/span><\/span>/);
    assert.match(css, /@media \(hover: none\) \{\s*\.jx-keys\.jx-keys--rule \{ visibility: visible;/);
  });

  test('the report says Back to work only when the run put the boss back on the street', () => {
    assert.equal(KC.nextLabel('GOT_AWAY', true), 'Back to work');
    assert.equal(KC.nextLabel('WINGED', true), 'Back to work', 'winged all the way out of the door');
    // Still in County: the bust's own label stays next to Post bail.
    assert.equal(KC.nextLabel('WINGED', false), 'Lick your wounds');
    assert.equal(KC.nextLabel('GOT_AWAY', false), 'Lick your wounds', 'got away, but an older sentence still runs');
    assert.equal(KC.nextLabel('BOXED_IN', false), 'Lick your wounds');
    assert.equal(KC.nextLabel('BOXED_IN', true), 'Lick your wounds');
    assert.equal(KC.COPY.wounds, 'Lick your wounds', 'the label outcome.js gives a bust');
    assert.match(src('public/js/outcome.js'), /bad \? 'Lick your wounds' : 'Back to work'/);
    const js = src('public/js/play/kinds/chase.js');
    const land = js.slice(js.indexOf('function land('), js.indexOf('function underStage'));
    assert.match(land, /next\.textContent = nextLabel\(rep\.grade, free\)/);
    assert.match(land, /if \(free\) bail\?\.remove\(\)/, 'Post bail goes exactly when the label turns');
  });

  test('SIRENS stands in for the BUSTED stamp only while a chase is on offer', () => {
    const now = Date.now();
    store.offset = 0;
    const c = { id: 'c-r9', runId: 'r9', opId: 'pickpocket', at: now - 2000, until: now + 28_000, tutorial: false, started: false };
    const view = (chase) => ({ state: { plays: { open: null, chase } } });
    const o = { type: 'busted', opId: 'pickpocket', chase: { id: c.id, until: c.until, tutorial: false } };
    const [x, ...more] = KINDS.outcomeExtra(o, view(c));
    assert.equal(more.length, 0);
    assert.equal(x.replacesStamp, true);
    assert.equal(typeof x.wire, 'function');
    assert.match(x.html, /data-sirens="c-r9"/);
    assert.match(x.html, new RegExp(`data-fuse="${c.at}:${c.until}"`));
    assert.match(x.html, /data-chase-run>.*Floor it<\/button>/s);
    assert.match(x.html, /data-chase-up>.*Hands up<\/button>/s);
    assert.match(x.html, /on your tail after Lift Some Wallets\./, 'the job by its name');
    assert.match(KINDS.outcomeExtra(o, view({ ...c, tutorial: true }))[0].html, /First time: the corners come slower\./);
    // No offer, no SIRENS: today's report exactly.
    assert.deepEqual(KINDS.outcomeExtra({ type: 'busted', opId: 'pickpocket' }, view(c)), []);
    assert.deepEqual(KINDS.outcomeExtra(o, view(null)), [], 'the view has no chase');
    assert.deepEqual(KINDS.outcomeExtra(o, view({ ...c, started: true })), [], 'already running');
    assert.deepEqual(KINDS.outcomeExtra(o, view({ ...c, until: now - 1 })), [], 'the fuse is out');
    assert.deepEqual(KINDS.outcomeExtra(o, view({ ...c, id: 'c-other' })), [], 'another chase');
    for (const type of ['success', 'botched', 'raid']) assert.deepEqual(KINDS.outcomeExtra({ ...o, type }, view(c)), [], type);
  });

  test('a chase still on offer after a reload has a ready card on the rail; nothing otherwise', () => {
    const now = Date.now();
    const c = { id: 'c-r9', runId: 'r9', opId: 'pickpocket', at: now - 2000, until: now + 28_000, tutorial: false, started: false };
    const v = (chase) => ({ state: { plays: { open: null, chase } } });
    const [card, ...rest] = KINDS.railCards(v(c), now);
    assert.equal(rest.length, 0);
    assert.equal(card.key, 'chase');
    assert.equal(card.ready, true);
    assert.match(card.html, /data-act="chase-run" data-id="c-r9">Floor it</);
    assert.match(card.html, /data-act="chase-up" data-id="c-r9">Hands up</);
    assert.deepEqual(KINDS.railCards(v(null), now), []);
    assert.deepEqual(KINDS.railCards(v({ ...c, started: true }), now), []);
    assert.deepEqual(KINDS.railCards(v({ ...c, until: now - 1 }), now), []);
  });

  test('the stage reads the chase: corner one\'s sign, the police car, and the hint', () => {
    const params = J.gen(7, {});
    const look = KINDS.stageLook({ kind: 'chase', engine: 'junction', params }, null, Date.now());
    assert.equal(look.kicker, 'Getaway · Corner 1 of 3');
    assert.equal(look.title, params.junctions[0].sign);
    assert.equal(look.icon, 'police-car');
    assert.equal(look.hint, KC.COPY.stageHint);
    // A kind with no client hooks (the dev drill) keeps the stage's defaults: the chase dresses only its own plays.
    assert.equal(KINDS.stageLook({ kind: 'drill', engine: 'needle' }, null, Date.now()), null);
    assert.equal(typeof KINDS.reportHook('chase'), 'function');
    assert.equal(typeof JX.default, 'function');
  });
  test('after the last corner the stage holds a beat: County\'s clock where the chase left it, then the corners as they went', () => {
    // The corners, each with its sign and the word the stage called there (the renderer's own words).
    assert.deepEqual(KC.COPY.marks, JX.COPY.marks);
    const params = J.gen(7, {});
    const route = KC.routeHtml({ params }, ['clean', 'blocked', 'hesitated']);
    assert.equal((route.match(/<li /g) || []).length, 3);
    assert.match(route, /^<ol class="chase-route" aria-label="The corners">/);
    for (const [i, c] of params.junctions.entries()) assert.ok(route.includes(`<i>${i + 1}</i><span>${c.sign.replace(/&/g, '&amp;')}</span>`), c.sign);
    assert.match(route, /chase-route__c is-clean">\s*<i>1<\/i>.*<b>Clean<\/b>/s);
    assert.match(route, /chase-route__c is-crash">\s*<i>2<\/i>.*<b>Into the lights<\/b>/s);
    assert.match(route, /<b>Froze<\/b><\/li><\/ol>$/);
    assert.equal(KC.routeHtml({ params }, []), '');
    assert.equal(KC.routeHtml({ params }, undefined), '');
    copyCheck('chase route', [route.replace(/<[^>]+>/g, ' ')]);
    // The stage keeps itself open for the beat and closes on the report when it is over (sooner with reduced motion,
    // where nothing rolls); a stage the player closed first clears the timer.
    const js = src('public/js/play/kinds/chase.js');
    assert.match(js, /const card = after && sentenceCard\(\{ ms: \(report\.effects \|\| \[\]\)\.find\(\(e\) => e\.k === 'jail'\)\?\.v \|\| 0, delay: CLOCK_AT \}\);/);
    assert.match(js, /const t = setTimeout\(\(\) => ctl\.close\('done'\), reduced \? BEAT_MS - CLOCK_AT : BEAT_MS\);\s*ctl\.closed\.then\(\(\) => clearTimeout\(t\)\);\s*keep = true;/);
    assert.match(js, /return keep;\s*\},\s*stamps:/);
    const beat = Number(js.match(/^const BEAT_MS = (\d+);/m)[1]);
    assert.ok(beat >= Number(js.match(/^const CLOCK_AT = (\d+);/m)[1]) + 700 + 1000, 'the clock lands with a second to read it');
    const css = src('public/css/play-chase.css');
    assert.match(css, /\.modal--stage\.is-reduced \.chase-route__c \{ animation: none; \}/);
    // On a desk the zone is as tall as the result from the start: the sheet does not jump when the stamp lands.
    assert.match(css, /@media \(min-width: 760px\) and \(min-height: 760px\) \{ \.stage--junction \.stage__thumb \{ min-height: 350px; \} \}/);
  });
});
