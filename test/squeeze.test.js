// The Squeeze (docs/plays/squeeze.md, PLAN §3.3): the HOLD engine, the deal (flares, the snap, cold ones and bluffs),
// the collect hook (who qualifies, draws last, never on Collect all, three open at most), the finish (the bonus curve,
// FOLDED, WALKED clamped to the stash, the streak and Steady hands), single use, expiry, the hidden snap that never
// leaves the server, the counterparts (never one of the women who work the Nightlife trade), the copy, the phone text
// behind the switch, the client's squeeze row, and the routes.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { PLAY } from '../server/game/play.js';
import { buildView } from '../server/game/view.js';
import { kindFor, registerKind, unregisterKind } from '../server/game/kinds/index.js';
import SQ, { SQUEEZE, SQUEEZE_COPY, COUNTERPARTS, dealSnap, gradeHold } from '../server/game/kinds/squeeze.js';
import { HOLD, bonusAt, shareAt } from '../shared/play/hold.js';
import { engineFor, engineBuilt } from '../shared/play/index.js';
import { LIVE, isLive } from '../shared/play/features.js';
import { PHONE_TEXTS, PLAY_TEXTS } from '../shared/content.js';
import { OPS_BY_ID, rankForRespect } from '../shared/formulas.js';
import { copyCheck, copyErrors } from '../server/game/copycheck.js';
import { seededRandom } from '../server/game/rng.js';
import { scripted, newState, member, T0 } from './helpers.js';
import { boot, client } from './http-helpers.js';
import { load } from './client-env.js';

const throwsGame = (fn, re, code) => assert.throws(
  fn,
  (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code),
  `expected GameError ${re} ${code || ''}`
);

/** A Runner (respect 100) with three clean jobs behind him and money in the stash. */
function runner(extra = {}) {
  const s = newState({ respect: 100, stash: 5000, ...extra });
  s.stats.opsSuccess = 3;
  return s;
}

/** Starts `opId` at `now` with no risk of a bust or a botch: { s, run }. */
function start(s, now = T0, opId = 'dime_bags') {
  const st = E.startOp(s, now, seededRandom(3), { opId }).state;
  const run = st.active[st.active.length - 1];
  run.risk = 0;
  run.botch = 0;
  return { s: st, run };
}

/** Starts and collects a job by hand: { s, outcome, at }. */
function job(s, now = T0, { opId = 'dime_bags', rng = seededRandom(11) } = {}) {
  const { s: st, run } = start(s, now, opId);
  const out = E.collectOp(st, run.endsAt, rng, { runId: run.runId });
  return { s: out.state, outcome: out.result.outcome, at: run.endsAt, run };
}

/**
 * Deals a squeeze straight through the hook with a scripted deal: { cold, T, lead, bluff, coldBluff } pick the
 * draws (ms values are turned into the rng values that give them). Returns { s, q (outcome.squeeze), secret }.
 */
function dealt(s, { now = T0, base = 1000, respect = 10, opId = 'dime_bags', runId = 'rx', cold = false, T = 1500, lead = 500, bluff = null } = {}) {
  const frac = (v, [a, b]) => (v - a + 0.5) / (b - a + 1);
  const values = cold
    ? [0.01, bluff === null ? 0.99 : 0.01, ...(bluff === null ? [] : [frac(bluff, SQUEEZE.flareMs)])]
    : [0.5, frac(T, SQUEEZE.flareMs), frac(lead, SQUEEZE.leadMs), bluff === null ? 0.99 : 0.01, ...(bluff === null ? [] : [frac(bluff, [SQUEEZE.flareMs[0], T - SQUEEZE.bluffGapMs])])];
  const run = { runId, opId, planned: 20_000 };
  const outcome = { type: 'success', payout: base, respect };
  SQ.onCollect(s, run, outcome, now, { rng: scripted(values, 99) });
  return { s, q: outcome.squeeze, secret: s.hidden.squeeze?.[outcome.squeeze?.id] };
}

/** Finishes squeeze `q` with a hold of `holdMs` (undefined: no inputs) at `now` (default: just after the hold). */
function finish(s, q, holdMs, now = q.issuedAt + 1500 + (holdMs || 0)) {
  const out = E.finishPlay(s, now, seededRandom(5), { id: q.id, inputs: holdMs === undefined ? {} : { holdMs } });
  return { s: out.state, report: out.result.report, view: out.view };
}

/** Every key anywhere in a value (objects and arrays, recursively). */
function keysOf(v, out = new Set()) {
  if (Array.isArray(v)) for (const x of v) keysOf(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysOf(x, out); }
  return out;
}
const SECRET_KEYS = ['L', 'secret', 'seedUsed', 'hidden'];
function noSecrets(label, v) {
  const keys = keysOf(v);
  for (const k of SECRET_KEYS) assert.ok(!keys.has(k), `${label} carries "${k}"`);
}

describe('the HOLD engine', () => {
  const H = engineFor('hold');

  test('is built, and its curve climbs to +20% at the full 3.2 s and no further', () => {
    assert.equal(engineBuilt('hold'), true);
    const p = H.gen(1, { flares: [900] });
    assert.equal(bonusAt(p, 0), 0);
    assert.equal(bonusAt(p, HOLD.fullMs), 0.2);
    assert.equal(bonusAt(p, 9999), 0.2, 'capped at the full hold');
    assert.ok(Math.abs(bonusAt(p, 1600) - 0.2 * 0.5 ** 0.8) < 1e-12);
    let last = -1;
    for (let h = 0; h <= HOLD.fullMs; h += 50) {
      const b = bonusAt(p, h);
      assert.ok(b >= last, `monotonic at ${h}`);
      last = b;
    }
    assert.ok(Math.abs(shareAt(p, 800) - 0.25 ** 0.8) < 1e-12);
  });

  test('takes one whole hold of 0-3,600 ms; anything else is malformed, and no hold is no hold', () => {
    const p = H.gen(1, { flares: [] });
    assert.deepEqual(H.sanitize({ holdMs: 1200 }), { holdMs: 1200 });
    assert.deepEqual(H.sanitize({}), { holdMs: null });
    assert.deepEqual(H.sanitize(undefined), { holdMs: null });
    for (const bad of [{ holdMs: 12.5 }, { holdMs: -1 }, { holdMs: 3601 }, { holdMs: '900' }, 'x', 7]) assert.equal(H.sanitize(bad), null, JSON.stringify(bad));
    const g = H.grade(p, { holdMs: 3200 });
    assert.equal(g.ok, true);
    assert.equal(g.holdMs, 3200);
    assert.equal(g.bonus, 0.2);
    assert.equal(g.grade, 'PERFECT');
    assert.equal(H.grade(p, { holdMs: 3600 }).holdMs, 3600, 'held past the full squeeze still reads as held');
    assert.equal(H.grade(p, {}).holdMs, null);
    assert.equal(H.grade(p, { holdMs: 1.5 }).ok, false);
    assert.equal(H.maxInputs, 1);
    assert.deepEqual(H.ideal(p), { holdMs: 3200 });
    assert.equal(H.limitMs(H.gen(1, { flares: [], limitMs: 60_000 })), 60_000);
  });

  test('keeps the flares it is given clean (whole ms, inside the hold, in order, four at most); a drill deals its own', () => {
    assert.deepEqual(H.gen(1, { flares: [2500.4, 700, -3, 4000, NaN] }).flares, [700, 2500]);
    assert.equal(H.gen(1, { flares: [1, 2, 3, 4, 5, 6] }).flares.length, 4);
    const demo = H.gen(42, {});
    assert.ok(demo.flares.length >= 1 && demo.flares.every((t) => t >= HOLD.flareMs[0] && t <= HOLD.flareMs[1]));
    assert.deepEqual(H.gen(42, {}), demo, 'a drill is the same from the same seed');
  });
});

describe('the deal', () => {
  test('flares are honest: T in 300-2,700, the snap 350-800 ms after it, bluffs at least 500 ms before; 15% cold', () => {
    const rng = seededRandom(2026);
    const n = 40_000;
    let cold = 0;
    let coldBluff = 0;
    let canBluff = 0;
    let bluffed = 0;
    for (let i = 0; i < n; i++) {
      const { flares, L } = dealSnap(rng);
      if (L === null) {
        cold += 1;
        if (flares.length) coldBluff += 1;
        assert.ok(flares.length <= 1);
        continue;
      }
      const T = flares[flares.length - 1];
      assert.ok(T >= 300 && T <= 2700, `T ${T}`);
      assert.ok(L - T >= 350 && L - T <= 800, `lead ${L - T}`);
      assert.ok(Number.isInteger(L) && flares.every(Number.isInteger));
      if (T - 500 > 300) canBluff += 1;
      if (flares.length === 2) {
        bluffed += 1;
        assert.ok(flares[0] >= 300 && flares[0] <= T - 500, `bluff ${flares[0]} before ${T}`);
      }
      assert.ok(flares.length <= 2);
    }
    assert.ok(Math.abs(cold / n - 0.15) < 0.01, `cold ${cold / n}`);
    assert.ok(Math.abs(coldBluff / cold - 0.35) < 0.03, `cold bluffs ${coldBluff / cold}`);
    assert.ok(Math.abs(bluffed / canBluff - 0.25) < 0.015, `bluffs ${bluffed / canBluff}`);
  });

  test('a bot that lets go on the last flare makes about +13.5%, under the +20% cap; the best blind hold under +8%', () => {
    const ev = (strategy, seed = 7, n = 60_000) => {
      const rng = seededRandom(seed);
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const { flares, L } = dealSnap(rng);
        const h = Math.min(HOLD.fullMs, Math.round(strategy(flares)));
        sum += gradeHold(L, h, { full: HOLD.fullMs }).frac;
      }
      return sum / n;
    };
    const lastFlare = ev((f) => (f.length ? f[f.length - 1] + 349 : HOLD.fullMs));
    const firstFlare = ev((f) => (f.length ? f[0] + 349 : HOLD.fullMs));
    assert.ok(lastFlare > 0.125 && lastFlare < 0.15, `bot, last flare ${lastFlare}`);
    assert.ok(firstFlare > 0.115 && firstFlare < lastFlare, `bot, first flare ${firstFlare}`);
    const human = ev((f) => (f.length ? f[0] + 330 : HOLD.fullMs));
    assert.ok(human > 0.10 && human < 0.14, `human ${human}`);
    let blind = -1;
    for (let h = 300; h <= HOLD.fullMs; h += 100) blind = Math.max(blind, ev(() => h, 11, 20_000));
    assert.ok(blind < 0.08, `best blind ${blind}`);
  });

  test('gradeHold: up to the snap is WALKED, a full hold with no snap FOLDED, anything shorter the curve', () => {
    const p = { full: 3200 };
    assert.deepEqual(gradeHold(1800, 1800, p), { grade: 'WALKED', frac: -0.1 });
    assert.deepEqual(gradeHold(1800, 1799, p), { grade: 'SQUEEZED', frac: bonusAt(p, 1799) });
    assert.deepEqual(gradeHold(null, 3200, p), { grade: 'FOLDED', frac: 0.25 });
    assert.deepEqual(gradeHold(3400, 3200, p), { grade: 'FOLDED', frac: 0.25 }, 'a snap past the full hold never comes');
    assert.deepEqual(gradeHold(null, 3199, p).grade, 'SQUEEZED');
  });
});

describe('who gets a squeeze', () => {
  test('a Runner with 3 clean jobs collecting a job of 20 s or more by hand', () => {
    const { s, outcome } = job(runner());
    const q = outcome.squeeze;
    assert.ok(q, 'dealt');
    assert.equal(q.base, outcome.payout);
    assert.equal(q.full, 3200);
    assert.equal(q.until, q.issuedAt + 60_000);
    assert.equal(q.runId, outcome.runId ?? s.plays.squeeze[0].runId);
    assert.deepEqual(q.who, { as: 'fence', name: 'Two-Tone', npc: 'fence' });
    assert.ok(COUNTERPARTS.fence.open.includes(q.line));
    assert.ok(COUNTERPARTS.fence.flare.includes(q.flare));
    assert.equal(q.coach, true, 'the first squeeze coaches');
    assert.equal(s.plays.squeeze.length, 1);
    assert.equal(s.plays.squeeze[0].id, q.id);
    assert.ok(Object.hasOwn(s.hidden.squeeze, q.id));
  });

  test('nobody else: a Street Rat, fewer than 3 clean jobs, a job under 20 s, a bust, Collect all', () => {
    assert.equal(job(runner({ respect: 20 })).outcome.squeeze, undefined, 'Street Rat');
    // The collect counts itself: the third clean job is the first one squeezed.
    const green = runner();
    green.stats.opsSuccess = 1;
    assert.equal(job(green).outcome.squeeze, undefined, 'two clean jobs');
    green.stats.opsSuccess = 2;
    assert.ok(job(green).outcome.squeeze, 'the third clean job');
    assert.equal(job(runner(), T0, { opId: 'pickpocket' }).outcome.squeeze, undefined, 'an 8 s job');
    // A bust: the same job with the risk at 1.
    const { s: st, run } = start(runner());
    run.risk = 1;
    const busted = E.collectOp(st, run.endsAt, seededRandom(4), { runId: run.runId });
    assert.equal(busted.result.outcome.type, 'busted');
    assert.equal(busted.result.outcome.squeeze, undefined);
    assert.deepEqual(busted.state.plays.squeeze, []);
    // Collect all: a job that qualifies, collected with the rest, deals no squeeze.
    const b = start(runner(), T0);
    const all = E.collectAll(b.s, b.run.endsAt, seededRandom(4), {});
    assert.equal(all.result.outcomes.length, 1);
    assert.ok(all.result.outcomes.every((o) => o.type === 'success' && o.squeeze === undefined));
    assert.deepEqual(all.state.plays.squeeze, []);
    assert.equal(all.state.hidden.squeeze, undefined);
    assert.equal(all.state.stats.opsSuccess, 4);
  });

  test('the draws come last: the outcome and the state are a plain collect\'s, plus the squeeze', () => {
    const { s: st, run } = start(runner());
    registerKind({ kind: 'squeeze', start() {}, finish() {}, forfeit() {}, expire() {} });
    let plain;
    try {
      plain = E.collectOp(structuredClone(st), run.endsAt, seededRandom(21), { runId: run.runId });
    } finally {
      unregisterKind('squeeze');
    }
    const real = E.collectOp(structuredClone(st), run.endsAt, seededRandom(21), { runId: run.runId });
    const { squeeze, ...rest } = real.result.outcome;
    assert.ok(squeeze);
    assert.deepEqual(rest, plain.result.outcome);
    const strip = (x) => {
      const c = structuredClone(x);
      c.plays.squeeze = [];
      delete c.hidden.squeeze;
      c.seq = 0;
      return c;
    };
    assert.deepEqual(strip(real.state), strip(plain.state));
    assert.equal(real.state.seq, plain.state.seq + 1, 'one id for the squeeze');
  });

  test('one per job, three open at most: a fourth lets the oldest go with its secret', () => {
    let s = runner();
    const ids = [];
    let at = T0;
    for (let i = 0; i < 4; i++) {
      const r = job(s, at);
      s = r.s;
      at = r.at;
      ids.push(r.outcome.squeeze.id);
    }
    assert.deepEqual(s.plays.squeeze.map((q) => q.id), ids.slice(1));
    assert.deepEqual(Object.keys(s.hidden.squeeze).sort(), ids.slice(1).sort());
    // The same job is never squeezed twice (a second hook call for it deals nothing).
    const q = s.plays.squeeze[2];
    const outcome = { type: 'success', payout: 100, respect: 1 };
    SQ.onCollect(s, { runId: q.runId, opId: q.opId, planned: 20_000 }, outcome, at, { rng: seededRandom(1) });
    assert.equal(outcome.squeeze, undefined);
  });
});

describe('the snap never leaves the server', () => {
  test('not in the outcome, the view, the action result or any report', () => {
    const { s, outcome } = job(runner());
    noSecrets('outcome', outcome);
    const view = buildView(s, T0 + 30_000);
    noSecrets('view', view);
    assert.equal(view.state.hidden, undefined);
    assert.doesNotMatch(JSON.stringify(view), /"L"|"secret"/);
    const q = outcome.squeeze;
    const done = finish(s, q, 600);
    noSecrets('report', done.report);
    noSecrets('view after', buildView(done.s, T0 + 31_000));
    assert.equal(done.s.hidden.squeeze, undefined, 'the bag goes when it is empty');
  });

  test('it comes from the rng, never from a seed: the same public squeeze can snap at different places', () => {
    const a = dealt(runner(), { T: 1500, lead: 400 });
    const b = dealt(runner(), { T: 1500, lead: 750 });
    assert.deepEqual(a.q.flares, b.q.flares);
    assert.deepEqual(a.q.who, b.q.who);
    assert.notEqual(a.secret.L, b.secret.L);
    assert.equal(a.secret.L, 1900);
    assert.equal(b.secret.L, 2250);
  });
});

describe('the finish', () => {
  test('SQUEEZED: let go before the snap, paid on the curve; the take, the stash and the stats agree', () => {
    const { s, q } = dealt(runner(), { base: 1000, T: 2000, lead: 600 });
    const stash = s.stash;
    const { s: after, report } = finish(s, q, 1600);
    assert.equal(report.grade, 'SQUEEZED');
    const cash = Math.round(1000 * bonusAt({ full: 3200 }, 1600));
    assert.equal(report.cash, cash);
    assert.equal(report.pct, Math.round(bonusAt({ full: 3200 }, 1600) * 100));
    assert.equal(report.stamp, `Squeezed +${report.pct}%`);
    assert.deepEqual(report.effects, [{ k: 'cash', v: cash }]);
    assert.equal(after.stash, stash + cash);
    assert.equal(after.stats.squeezed, cash);
    assert.equal(after.stats.squeezeStreak, 1);
    assert.equal(after.stats.bestSqueezeStreak, 1);
    assert.equal(after.plays.seen.hold, 1);
    assert.deepEqual(after.plays.squeeze, []);
    assert.ok(COUNTERPARTS.fence.paid.includes(report.line));
    assert.match(after.log[0].text, /Leaned on Two-Tone over Sell Dime Bags\. \+\$\d+ more\./);
  });

  test('FOLDED: a cold one held the full squeeze pays +25% and half the job\'s respect again', () => {
    const { s, q } = dealt(runner(), { cold: true, base: 2000, respect: 12 });
    assert.equal(q.flares.length, 0);
    const respect = s.respect;
    const { s: after, report } = finish(s, q, 3200);
    assert.equal(report.grade, 'FOLDED');
    assert.equal(report.cash, 500);
    assert.equal(report.respect, 6);
    assert.deepEqual(report.effects, [{ k: 'cash', v: 500 }, { k: 'respect', v: 6 }]);
    assert.equal(after.respect, respect + 6);
    assert.equal(report.stamp, 'He folded');
  });

  test('a cold one can still flare once, as a bluff', () => {
    const { q, secret } = dealt(runner(), { cold: true, bluff: 1200 });
    assert.deepEqual(q.flares, [1200]);
    assert.equal(secret.L, null);
  });

  test('WALKED: held up to the snap costs 10% of the take, from the stash, clamped to what is there', () => {
    const { s, q, secret } = dealt(runner(), { base: 1000, T: 1000, lead: 400 });
    s.stats.squeezeStreak = 4;
    s.stats.bestSqueezeStreak = 4;
    const { s: after, report } = finish(s, q, secret.L);
    assert.equal(report.grade, 'WALKED');
    assert.equal(report.cash, -100);
    assert.equal(report.pct, -10);
    assert.equal(after.stash, 4900);
    assert.equal(after.stats.squeezeStreak, 0, 'the streak resets');
    assert.equal(after.stats.bestSqueezeStreak, 4);
    assert.equal(after.stats.squeezed, 0);
    assert.ok(COUNTERPARTS.fence.walk.includes(report.line));
    // A stash with less than the loss in it goes to 0, never below.
    const poor = dealt(runner({ stash: 30 }), { base: 1000, T: 1000, lead: 400 });
    const broke = finish(poor.s, poor.q, 3000);
    assert.equal(broke.report.cash, -30);
    assert.equal(broke.s.stash, 0);
    const empty = dealt(runner({ stash: 0 }), { base: 1000, T: 1000, lead: 400 });
    const none = finish(empty.s, empty.q, 3000);
    assert.equal(none.report.cash, 0);
    assert.deepEqual(none.report.effects, []);
    assert.equal(none.s.stash, 0);
  });

  test('the streak: Steady hands from ×5 adds 5% of the job\'s respect (at least 1) to every squeeze', () => {
    let s = runner();
    let at = T0;
    for (let i = 1; i <= 6; i++) {
      const d = dealt(s, { base: 500, respect: 40, T: 2500, lead: 700, runId: `r${i}`, now: at });
      const r = finish(d.s, d.q, 1000, at + 3000);
      s = r.s;
      at += 10_000;
      assert.equal(r.report.streak, i);
      assert.equal(r.report.steady, i >= 5);
      assert.equal(r.report.respect, i >= 5 ? 2 : 0, `respect at ×${i}`);
      if (i === 5) assert.match(s.log[0].text, /Steady hands: respect \+2\./);
    }
    assert.equal(s.stats.squeezeStreak, 6);
    assert.equal(s.stats.bestSqueezeStreak, 6);
    const small = dealt(s, { base: 500, respect: 3, runId: 'r7', now: at });
    assert.equal(finish(small.s, small.q, 1000, at + 3000).report.respect, 1, 'at least 1');
  });

  test('single use: a second finish (or a forfeit) finds nothing', () => {
    const { s, q } = dealt(runner());
    const { s: after } = finish(s, q, 700);
    throwsGame(() => finish(after, q, 700), /That round is over/, 'play_gone');
    throwsGame(() => E.forfeitPlay(after, q.issuedAt + 5000, seededRandom(1), { id: q.id }), /That round is over/, 'play_gone');
  });

  test('a hold longer than the time since the collect is refused, and the squeeze is spent', () => {
    const { s, q } = dealt(runner(), { T: 2500, lead: 700 });
    const { s: after, report } = finish(s, q, 2000, q.issuedAt + 1000);
    assert.equal(report.grade, null);
    assert.equal(report.refused, SQUEEZE_COPY.refused.bad);
    assert.deepEqual(report.effects, []);
    assert.equal(after.stash, s.stash);
    assert.deepEqual(after.plays.squeeze, []);
    assert.equal(after.hidden.squeeze, undefined);
    // Within 300 ms of slack is fine (the clocks are never quite together).
    const ok = dealt(runner(), { T: 2500, lead: 700 });
    assert.equal(finish(ok.s, ok.q, 1250, ok.q.issuedAt + 1000).report.grade, 'SQUEEZED');
    // Malformed holds are refused the same way.
    for (const holdMs of [1.5, 3601, -5]) {
      const m = dealt(runner(), { T: 2500, lead: 700 });
      const r = finish(m.s, m.q, holdMs, m.q.issuedAt + 10_000);
      assert.equal(r.report.refused, SQUEEZE_COPY.refused.bad, String(holdMs));
      assert.equal(r.s.stash, m.s.stash);
    }
  });

  test('no hold, a forfeit, a late finish and an expiry change nothing', () => {
    const a = dealt(runner());
    const noHold = finish(a.s, a.q, undefined);
    assert.equal(noHold.report.grade, 'FORFEIT');
    assert.deepEqual(noHold.report.effects, []);
    assert.equal(noHold.s.stash, a.s.stash);

    const b = dealt(runner());
    const f = E.forfeitPlay(b.s, b.q.issuedAt + 5000, seededRandom(1), { id: b.q.id });
    assert.equal(f.result.report.grade, 'FORFEIT');
    assert.deepEqual(f.result.report.effects, []);
    assert.deepEqual(f.state.plays.squeeze, []);
    assert.equal(f.state.hidden.squeeze, undefined);
    assert.equal(f.state.stats.squeezeStreak, 0);

    const c = dealt(runner(), { T: 2500, lead: 700 });
    const late = finish(c.s, c.q, 1000, c.q.until + 2001);
    assert.equal(late.report.grade, 'EXPIRED');
    assert.equal(late.report.late, true);
    assert.deepEqual(late.report.effects, []);
    assert.equal(late.s.stash, c.s.stash);
    // Just inside the 2 s grace it still counts.
    const d = dealt(runner(), { T: 2500, lead: 700 });
    assert.equal(finish(d.s, d.q, 1000, d.q.until + 2000).report.grade, 'SQUEEZED');

    const e = dealt(runner());
    const kept = E.tick(e.s, e.q.until + PLAY.expireAfterMs, seededRandom(1)).state;
    assert.equal(kept.plays.squeeze.length, 1, 'kept until 5 s past the window');
    const gone = E.tick(e.s, e.q.until + PLAY.expireAfterMs + 1, seededRandom(1)).state;
    assert.deepEqual(gone.plays.squeeze, []);
    assert.equal(gone.hidden.squeeze, undefined);
    assert.equal(gone.stash, e.s.stash);
    throwsGame(() => finish(gone, e.q, 1000, e.q.until + 6000), /That round is over/, 'play_gone');
  });

  test('housekeeping draws nothing and drops a secret nothing points at', () => {
    const { s, q } = dealt(runner());
    s.hidden.squeeze.q999 = { L: 1000, at: T0 };
    const rng = () => { throw new Error('housekeeping drew'); };
    SQ.housekeeping(s, T0 + 1000, rng, { present: true });
    assert.deepEqual(Object.keys(s.hidden.squeeze), [q.id]);
    delete s.hidden.squeeze[q.id];
    SQ.housekeeping(s, T0 + 1000, rng, { present: true });
    assert.deepEqual(s.plays.squeeze, [], 'a squeeze with no secret cannot be graded: it goes');
  });

  test('there is nothing to start: The Squeeze only comes from a collect', () => {
    throwsGame(() => E.startPlay(runner(), T0, seededRandom(1), { kind: 'squeeze', ref: 'r1' }), /cannot be started/, 'no_start');
    assert.equal(kindFor('squeeze').stub, undefined);
  });
});

describe('the counterparts', () => {
  test('by racket: Two-Tone for Street, Arms and Heists, the buyer for Narcotics, the shopkeeper for Rackets', () => {
    const as = (opId) => dealt(runner(), { opId }).q.who;
    const byCat = {};
    for (const op of Object.values(OPS_BY_ID)) {
      const who = as(op.id);
      byCat[op.cat] = who.as;
      if (who.npc) assert.equal(who.npc, 'fence');
      else {
        assert.ok(Number.isInteger(who.seed) && who.seed >= 0 && who.seed < 1_000_000);
        assert.ok(['dealer', 'accountant', 'boss'].includes(who.look));
      }
    }
    assert.deepEqual(byCat, { street: 'fence', arms: 'fence', heists: 'fence', drugs: 'buyer', rackets: 'shop', vice: 'club' });
  });

  test('on Nightlife jobs it is the club manager, a man on the house\'s books: never one of the women who work', () => {
    const s = runner({ respect: 300 });
    s.storyFlags = [...(s.storyFlags || []), 'vice_open'];
    const lookout = member('lookout');
    s.crew.push(lookout);
    const st = E.startOp(s, T0, seededRandom(3), { opId: 'avenue', crewIds: [lookout.id] }).state;
    const run = st.active[st.active.length - 1];
    run.risk = 0;
    run.botch = 0;
    const out = E.collectOp(st, run.endsAt, seededRandom(8), { runId: run.runId });
    const q = out.result.outcome.squeeze;
    assert.ok(q, 'Nightlife jobs squeeze too');
    assert.equal(q.who.as, 'club');
    assert.equal(q.who.name, 'The club manager');
    assert.equal(q.who.npc, undefined, 'no story character (Roxie is never squeezed)');
    assert.equal(q.who.look, 'boss');
    assert.ok(COUNTERPARTS.club.open.includes(q.line));
    const done = E.finishPlay(out.state, q.issuedAt + 2500, seededRandom(1), { id: q.id, inputs: { holdMs: 400 } });
    assert.match(done.state.log[0].text, /the club manager over Watch Pell Avenue/);
  });

  test('every word keeps the copy rules (Nightlife rules for the club manager)', () => {
    for (const [as, C] of Object.entries(COUNTERPARTS)) {
      assert.equal(copyCheck(`COUNTERPARTS.${as}`, C, { nightlife: as === 'club' }), true);
      for (const key of ['open', 'flare', 'paid', 'fold', 'walk']) assert.ok(C[key].length >= 2, `${as}.${key}`);
      // Every line is his, about money: no women in it at all.
      assert.deepEqual(copyErrors(`COUNTERPARTS.${as}`, C, { nightlife: true }), []);
      assert.doesNotMatch(JSON.stringify(C), /\b(she|her|hers|woman|women|lady|ladies)\b/i);
    }
    assert.equal(copyCheck('SQUEEZE_COPY', SQUEEZE_COPY, { nightlife: true }), true);
    const text = PLAY_TEXTS.find((t) => t.id === 'nico.squeeze');
    assert.equal(copyCheck('nico.squeeze', text.text), true);
  });
});

describe('the phone text and the switch', () => {
  test('LIVE.squeeze sends Two-Tone\'s nico.squeeze at Runner, and it reads right for the feature as built', () => {
    assert.equal(LIVE.squeeze, true);
    assert.equal(isLive('squeeze'), true);
    const t = PHONE_TEXTS.find((x) => x.id === 'nico.squeeze');
    assert.ok(t, 'nico.squeeze is on the phone');
    assert.equal(t.from, 'nico');
    assert.equal(t.when, 'rank:1');
    assert.equal(E.isPhoneTextId('nico.squeeze'), true);
    assert.match(t.text, /Next time you collect, lean on him\. Let go before he snaps\./);
    assert.equal(rankForRespect(60).index, SQUEEZE.minRank, 'the text and the squeeze open at the same rank');
  });
});

describe('the squeeze row (client)', async () => {
  const { store } = await load('public/js/store.js');
  const K = (await load('public/js/play/kinds/squeeze.js'));
  const row = K.default;
  const q = (extra = {}) => ({
    id: 'q12', runId: 'r3', base: 523, flares: [900, 1700], full: 3200, until: Date.now() + 50_000, issuedAt: Date.now() - 1000,
    who: { as: 'buyer', name: 'The buyer', seed: 4242, look: 'dealer' }, line: 'That\'s the agreed price. Not a dime more.', flare: 'Watch your tone.', coach: true, streak: 3, ...extra
  });

  test('shows on a clean or sideways report that dealt a squeeze, with time left; never otherwise', () => {
    store.offset = 0;
    const x = row.outcomeExtra({ type: 'success', payout: 523, squeeze: q() });
    assert.ok(x && typeof x.html === 'string' && typeof x.wire === 'function');
    assert.equal(x.replacesStamp, undefined, 'it goes after the figures, the stamp stays');
    assert.match(x.html, /data-sqz="q12"/);
    assert.match(x.html, /data-sqz-btn/);
    assert.match(x.html, /Hold to squeeze the buyer for more/);
    assert.match(row.outcomeExtra({ type: 'success', squeeze: q({ who: { as: 'fence', name: 'Two-Tone', npc: 'fence' } }) }).html, /Hold to squeeze Two-Tone for more/);
    assert.match(x.html, /Steady hands ×3/);
    assert.match(x.html, /Hold to squeeze\. Let go before he snaps\./);
    assert.match(x.html, /That&#39;s the agreed price|That's the agreed price/);
    assert.ok(row.outcomeExtra({ type: 'botched', payout: 100, squeeze: q() }));
    assert.equal(row.outcomeExtra({ type: 'busted', squeeze: q() }), null);
    assert.equal(row.outcomeExtra({ type: 'success', payout: 523 }), null);
    assert.equal(row.outcomeExtra({ type: 'success', squeeze: q({ until: Date.now() + 3000 }) }), null, 'too close to the end');
    assert.equal(row.outcomeExtra({ type: 'success', squeeze: q({ base: 0 }) }), null);
    const plain = row.outcomeExtra({ type: 'success', squeeze: q({ coach: false, streak: 0 }) }).html;
    assert.doesNotMatch(plain, /Let go before he snaps/, 'the coach line is for the first squeeze');
    assert.match(plain, /data-sqz-chip hidden/, 'no streak, no chip');
  });

  test('keeps the kind interface: no stamps, no actions, the other hooks empty', () => {
    assert.equal(row.kind, 'squeeze');
    assert.deepEqual(row.stamps, {});
    assert.deepEqual(row.actions, {});
    assert.equal(row.runExtras(), '');
    assert.deepEqual(row.railCards(), []);
    assert.equal(row.stage(), null);
  });

  test('every word on the row keeps the copy rules', () => {
    assert.equal(copyCheck('SQUEEZE_UI', K.SQUEEZE_UI, { nightlife: true }), true);
  });

  test('a result is never silent: a report closed early hears it in a toast; a finger still down sends nothing', () => {
    for (const g of ['SQUEEZED', 'FOLDED', 'WALKED']) assert.match(K.SQUEEZE_UI.toast[g], /\{money\}/, g);
    assert.match(K.SQUEEZE_UI.toast.WALKED, /from your stash/);
    const code = readFileSync(new URL('../public/js/play/kinds/squeeze.js', import.meta.url), 'utf8');
    assert.match(code, /function release\(t\) \{\s*if \(state !== 'held'\) return;\s*if \(!modal\.open\) \{ lapse\(\); return; \}/, 'let go after the close: no finish');
    assert.match(code, /modal\.closed\.then\(\(\) => \{[\s\S]{0,200}if \(landed && performance\.now\(\) - landed\.at < SEEN_MS/, 'closed right after the answer: said again');
    assert.match(code, /if \(!modal\.open\) \{[^}]*if \(rep && RESULTS\.has\(rep\.grade\)\) tell\(rep\);/, 'the answer came back after the close: said in a toast');
  });

  test('the report\'s line names the same take as the Take figure: "$144 richer" becomes "$170 richer"', () => {
    assert.equal(K.lineAt('In and out before anyone looked up. $144 richer, nobody the wiser.', 144, 170), 'In and out before anyone looked up. $170 richer, nobody the wiser.');
    assert.equal(K.lineAt('$1,523 in small bills. Every empire is built out of small bills.', 1523, 1371), '$1,371 in small bills. Every empire is built out of small bills.', 'he walked: the take goes down with the figure');
    assert.equal(K.lineAt('Fear is a business model, and tonight it was a very good one: $144.', 144, 170), 'Fear is a business model, and tonight it was a very good one: $170.', 'at the end of a sentence');
    assert.equal(K.lineAt('Clean in, clean out. Nobody saw a thing.', 144, 170), 'Clean in, clean out. Nobody saw a thing.', 'a line with no take stays');
    assert.equal(K.lineAt('Somebody else made $1,440 and $144.5 tonight.', 144, 170), 'Somebody else made $1,440 and $144.5 tonight.', 'a longer amount is not the take');
    assert.equal(K.lineAt('A $144K score is not this one.', 144, 170), 'A $144K score is not this one.', 'nor is a short amount that starts with it');
    assert.equal(K.lineAt('$123.5K richer, nobody the wiser.', 123456, 140000), '$140.0K richer, nobody the wiser.', 'a short take follows the figure as well');
    assert.equal(K.lineAt('$144 richer.', 144, 144), '$144 richer.');
    assert.equal(K.lineAt('', 144, 170), '');
    const code = readFileSync(new URL('../public/js/play/kinds/squeeze.js', import.meta.url), 'utf8');
    assert.match(code, /const story = panel\.querySelector\('\.outcome__line'\)/, 'the row reads the report\'s line');
    assert.equal((code.match(/showTake\(/g) || []).length, 3, 'the hold, the rest and the result all go through showTake');
    assert.equal((code.match(/take\.textContent = /g) || []).length, 1, 'the figure is written in showTake only, so the line never lags it');
  });

  test('a report the row makes taller than the screen scrolls, so Back to work stays in reach (375x553)', async () => {
    const { keepInReach } = await load('public/js/outcome.js');
    const saved = { raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame, RO: globalThis.ResizeObserver, add: window.addEventListener, remove: window.removeEventListener };
    const resize = new Set();
    const observers = [];
    globalThis.requestAnimationFrame = (f) => { f(); return 1; };
    globalThis.cancelAnimationFrame = () => {};
    globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; this.on = []; observers.push(this); } observe(el) { this.on.push(el); } disconnect() { this.on = []; } };
    window.addEventListener = (type, f) => { if (type === 'resize') resize.add(f); };
    window.removeEventListener = (type, f) => { if (type === 'resize') resize.delete(f); };
    try {
      const body = {};
      const on = new Set();
      const panel = {
        isConnected: true, scrollHeight: 591, clientHeight: 503, // the Dime Bags report with the row, on an iPhone SE in Safari
        closest: (sel) => (sel === '.modal--outcome' ? {} : null),
        querySelector: (sel) => (sel === '.outcome' ? body : null),
        classList: { toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) }
      };
      let shut;
      const modal = { panel, closed: new Promise((r) => { shut = r; }) };
      keepInReach(modal);
      assert.ok(on.has('is-tall'), 'it scrolls as soon as every row is in');
      assert.equal(observers.length, 1);
      assert.deepEqual(observers[0].on, [panel, body], 'a row that grows or goes is noticed');
      panel.clientHeight = 671; // the phone turned, or the browser's bars went away
      for (const f of resize) f();
      assert.ok(!on.has('is-tall'), 'fits again: today\'s look, the stamp over the edges');
      panel.scrollHeight = 760; // the row grew
      observers[0].cb([]);
      assert.ok(on.has('is-tall'));
      shut();
      await modal.closed;
      await new Promise((r) => setImmediate(r));
      assert.equal(resize.size, 0, 'nothing left listening once the report closes');
      assert.deepEqual(observers[0].on, []);
    } finally {
      globalThis.requestAnimationFrame = saved.raf;
      globalThis.cancelAnimationFrame = saved.caf;
      globalThis.ResizeObserver = saved.RO;
      window.addEventListener = saved.add;
      window.removeEventListener = saved.remove;
    }
    const code = readFileSync(new URL('../public/js/outcome.js', import.meta.url), 'utf8');
    assert.match(code, /x\.wire\?\.\(m\.panel, m\);[^\n]*\n\s*\}\n\s*keepInReach\(m\);/, 'checked after every kind has wired its row');
  });

  test('the heartbeat is a fixed curve from one beat a second to one every 0.35 s, whatever the snap', async () => {
    const { beatGap, BEAT } = await load('public/js/play/engines/hold.js');
    assert.equal(beatGap(0), 1000);
    assert.equal(beatGap(BEAT.overMs), 350);
    assert.equal(beatGap(10_000), 350);
    assert.ok(beatGap(1300) < 1000 && beatGap(1300) > 350);
  });
});

describe('the routes', () => {
  let app;
  after(async () => { await app?.close(); });

  test('over HTTP: no start, a squeeze dealt on a collect, finished once, the view never shows the snap', async () => {
    app = await boot();
    const c = client(app.base);
    assert.equal((await c.post('/api/auth/register', { name: 'Hard Bargain', password: 'secret123', avatar: { seed: 3, gender: 'm' } })).status, 200);
    const st = await c.post('/api/play/start', { kind: 'squeeze', ref: 'r1' });
    assert.equal(st.status, 400);
    assert.equal(st.body.code, 'no_start');
    // Three clean jobs by hand, then Runner.
    for (let i = 0; i < 30; i++) {
      const v = (await c.get('/api/state')).body.view;
      if (v.state.stats.opsSuccess >= 3) break;
      await c.post('/api/dev/finish');
      const s = await c.post('/api/ops/start', { opId: 'pickpocket' });
      if (s.status !== 200) continue;
      app.clock.now += 9000;
      for (const r of s.body.view.state.active) await c.post('/api/ops/collect', { runId: r.runId });
    }
    assert.equal((await c.post('/api/dev/grant', { respect: 70, cash: 500 })).status, 200);
    let q = null;
    let text = '';
    for (let i = 0; i < 12 && !q; i++) {
      await c.post('/api/dev/finish');
      const s = await c.post('/api/ops/start', { opId: 'dime_bags' });
      if (s.status !== 200) continue;
      const run = s.body.view.state.active.find((r) => r.opId === 'dime_bags');
      app.clock.now += 21_000;
      const col = await c.post('/api/ops/collect', { runId: run.runId });
      q = col.body.result?.outcome?.squeeze || null;
      text = col.text;
      if (q) {
        assert.equal(col.body.view.state.hidden, undefined);
        assert.ok(col.body.view.state.plays.squeeze.some((x) => x.id === q.id));
      }
    }
    assert.ok(q, 'a squeeze was dealt');
    assert.doesNotMatch(text, /"L"|"secret"|"hidden"/);
    app.clock.now += 1600;
    const before = (await c.get('/api/state')).body.view.state.stash;
    const fin = await c.post('/api/play/finish', { id: q.id, inputs: { holdMs: 300 } });
    assert.equal(fin.status, 200);
    const rep = fin.body.result.report;
    assert.ok(['SQUEEZED', 'WALKED'].includes(rep.grade), rep.grade);
    assert.equal(rep.kind, 'squeeze');
    assert.equal(fin.body.view.state.stash, before + rep.cash);
    assert.doesNotMatch(fin.text, /"L"|"secret"|"hidden"/);
    const again = await c.post('/api/play/finish', { id: q.id, inputs: { holdMs: 300 } });
    assert.equal(again.status, 400);
    assert.equal(again.body.code, 'play_gone');
  });
});
