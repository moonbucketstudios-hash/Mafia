// A seeded bot plays thousands of random (valid and invalid) actions through the engine and checks invariants
// after every step: no NaN, no negative money, heat within 0..100, consistent crew/run bookkeeping, and for the plays
// (docs/plays/README.md) one stage play at most, no hidden record without its play, a capped 24 h ledger and a view
// with no hidden bag.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OPS, FRONTS, UPGRADES, PAYROLL } from '../shared/data.js';
import { validateOp, totalCash, empireValue, crewStatus } from '../shared/formulas.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { KIND_IDS } from '../server/game/kinds/index.js';
import { engineFor } from '../shared/play/index.js';
import { T0 } from './helpers.js';

function checkInvariants(s, now, where) {
  const fin = (v, k) => assert.ok(Number.isFinite(v), `${where}: ${k} is ${v}`);
  fin(s.stash, 'stash'); fin(s.clean, 'clean'); fin(s.respect, 'respect'); fin(s.heat, 'heat');
  assert.ok(s.stash >= 0 && s.clean >= 0, `${where}: negative money`);
  assert.ok(s.heat >= 0 && s.heat <= 100, `${where}: heat ${s.heat}`);
  assert.ok(s.log.length <= 60);
  const runIds = new Set(s.active.map((r) => r.runId));
  const ids = new Set();
  for (const m of s.crew) {
    assert.ok(!ids.has(m.id), 'duplicate crew id');
    ids.add(m.id);
    assert.ok(m.loyalty >= 0 && m.loyalty <= 100, `${where}: loyalty ${m.loyalty}`);
    assert.ok(m.skill >= 0 && m.skill <= 100);
    if (m.runId) assert.ok(runIds.has(m.runId), `${where}: member on a missing run`);
  }
  for (const r of s.active) for (const id of r.crew) {
    const m = s.crew.find((c) => c.id === id);
    if (m) assert.equal(m.runId, r.runId, `${where}: run/member mismatch`);
  }
  fin(empireValue(s).total, 'empire');
  // The plays: the open stage play is the only one with a hidden record; the ledger stays capped.
  const open = s.plays.open;
  for (const id of Object.keys(s.hidden.plays)) assert.equal(id, open?.id, `${where}: hidden record ${id} without its play`);
  if (open) {
    assert.ok(s.hidden.plays[open.id], `${where}: the open play lost its hidden record`);
    assert.ok(open.goAt <= open.deadline && open.issuedAt <= open.goAt, `${where}: play clock`);
  }
  for (const n of Object.values(s.plays.seen)) assert.ok(Number.isSafeInteger(n) && n > 0, `${where}: seen ${n}`);
  assert.ok(s.day.b.length <= 24, `${where}: ${s.day.b.length} ledger buckets`);
  const v = buildView(s, now);
  assert.equal(v.state.hidden, undefined, `${where}: the view shows the hidden bag`);
  JSON.stringify(v);
}

/** The hidden-state rule (docs/plays/README.md §5): a play action's result has no key named L, secret or seed (nor hidden, seedUsed) outside the params. */
function assertCleanResult(x, where, path = '$') {
  if (Array.isArray(x)) return x.forEach((v, i) => assertCleanResult(v, where, `${path}[${i}]`));
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    if (k === 'params') continue;
    assert.ok(!['L', 'secret', 'seed', 'seedUsed', 'hidden'].includes(k), `${where}: ${path}.${k} in a play result`);
    assertCleanResult(v, where, `${path}.${k}`);
  }
}

/**
 * The bot. With `plays` it also starts, finishes, forfeits and answers plays (the stubs refuse, the dev drill plays
 * real rounds); without, its action list and its draws are exactly the original bot's.
 */
function runBot({ seed = 2024, steps = 4000, plays = false } = {}) {
  const rng = seededRandom(seed);
  let now = T0;
  let { state } = E.createPlayerState({ name: 'Bot Boss', avatar: { seed: 1, gender: 'm' }, now, rng });
  let errors = 0, ok = 0, outcomes = 0, events = 0;
  const rounds = { started: 0, finished: 0, grades: {}, faults: {} };
  const pick = (list) => list[Math.floor(rng() * list.length)];
  for (let step = 0; step < steps; step++) {
    now += Math.floor(rng() * 120_000);
    if (step % 500 === 0) now += 6 * 3_600_000; // go offline now and then
    // Keep the bot solvent enough to explore the whole game.
    if (step % 50 === 0) state = E.devGrant(state, now, rng, { cash: totalCash(state) * 0.5 + 5000, respect: 50 + state.respect * 0.05 }).state;
    const idle = state.crew.filter((m) => crewStatus(m, now) === 'idle');
    const staff = (o) => {
      const ids = [];
      for (const [role, n] of Object.entries(o.crew)) ids.push(...idle.filter((m) => m.role === role).slice(0, n).map((m) => m.id));
      return ids;
    };
    const actions = [
      () => {
        // Usually pick a job the bot can actually staff; sometimes a random (often invalid) one.
        const staffable = OPS.filter((o) => !validateOp(state, o, staff(o), now));
        const op = staffable.length && rng() < 0.8 ? pick(staffable) : pick(OPS);
        const need = [];
        for (const [role, n] of Object.entries(op.crew)) need.push(...idle.filter((m) => m.role === role).slice(0, n).map((m) => m.id));
        const extra = idle.filter((m) => !need.includes(m.id) && m.role !== 'lawyer').slice(0, op.support).map((m) => m.id);
        const crewIds = [...need, ...extra.slice(0, Math.floor(rng() * (extra.length + 1)))];
        if (!validateOp(state, op, crewIds, now)) outcomes++;
        return E.startOp(state, now, rng, { opId: op.id, crewIds });
      },
      () => (state.active[0] ? E.collectOp(state, now, rng, { runId: state.active[0].runId }) : E.collectAll(state, now, rng)),
      () => E.collectAll(state, now, rng),
      () => E.hireCrew(state, now, rng, { candidateId: pick(state.recruits.list)?.id }),
      () => E.rerollRecruits(state, now, rng),
      () => E.fireCrew(state, now, rng, { crewId: pick(state.crew)?.id }),
      () => E.trainCrew(state, now, rng, { crewId: pick(state.crew)?.id }),
      () => E.bonusCrew(state, now, rng, { crewId: pick(state.crew)?.id }),
      () => E.buyFront(state, now, rng, { frontId: pick(FRONTS).id }),
      () => E.upgradeFront(state, now, rng, { frontId: pick(FRONTS).id }),
      () => E.upgradeHideout(state, now, rng),
      () => E.buyUpgrade(state, now, rng, { upgradeId: pick(Object.keys(UPGRADES)) }),
      () => E.hirePayroll(state, now, rng, { payrollId: pick(Object.keys(PAYROLL)) }),
      () => E.dropPayroll(state, now, rng, { payrollId: pick(Object.keys(PAYROLL)) }),
      () => E.layLow(state, now, rng, { on: rng() < 0.5 }),
      () => E.bribe(state, now, rng),
      () => E.postBail(state, now, rng),
      () => {
        if (!state.event) return E.devEvent(state, now, rng, {});
        events++;
        return E.chooseEvent(state, now, rng, { optionId: pick(state.event.options).id });
      },
      () => E.devGrant(state, now, rng, { heat: Math.floor(rng() * 101) }),
      () => E.tick(state, now, rng)
    ];
    if (plays) {
      const kinds = [...KIND_IDS, 'drill', 'drill', 'drill', 'bogus', undefined];
      const ref = () => pick(['needle', 'pour', 'needle:practice', 'pour:practice', 'sort', 'needle:x', state.active[0]?.runId, undefined]);
      const drillRound = () => {
        // A whole round: start a drill, then finish it a moment after the last input, with good, bad or no inputs.
        const st = E.startPlay(state, now, rng, { kind: 'drill', ref: pick(['needle', 'pour', 'needle:practice', 'pour:practice']), dev: true });
        const { play } = st.result;
        state = st.state;
        rounds.started++;
        const eng = engineFor(play.engine);
        const best = eng.ideal(play.params);
        const inputs = pick([best, best, best, undefined, null, { taps: [Math.floor(rng() * 3000)] }, { holds: [[0, 1 + Math.floor(rng() * 2000)]] }, { taps: 'x' }, { taps: [5, 6, 7] }]);
        const clean = inputs && eng.sanitize(inputs);
        const last = clean ? eng.times(clean).at(-1) || 0 : 0;
        now = Math.max(now, play.goAt + Math.max(eng.floorMs(play.params), last) + Math.floor(rng() * (rng() < 0.9 ? 1500 : 12_000)));
        const out = E.finishPlay(state, now, rng, { id: play.id, inputs });
        const { report } = out.result;
        rounds.finished++;
        rounds.grades[report.grade] = (rounds.grades[report.grade] || 0) + 1;
        if (report.fault || report.late) rounds.faults[report.fault || 'late'] = (rounds.faults[report.fault || 'late'] || 0) + 1;
        return out;
      };
      const checked = (fn) => () => {
        const out = fn();
        assertCleanResult(out.result, `step ${step}`);
        return out;
      };
      actions.push(...[
        () => E.startPlay(state, now, rng, { kind: pick(kinds), ref: ref(), dev: rng() < 0.9 }),
        drillRound,
        () => E.finishPlay(state, now, rng, { id: state.plays.open?.id ?? pick(['p1', 'bogus', undefined]), inputs: pick([{ taps: [100, 800, 1500] }, undefined, null]) }),
        () => E.forfeitPlay(state, now, rng, { id: state.plays.open?.id ?? pick(['p1', 'bogus']) }),
        () => E.nextPlay(state, now, rng, { id: state.plays.choice?.id ?? 'p1', choice: pick(['walk', 'again']) }),
        () => E.passPlay(state, now, rng, { kind: pick(kinds), ref: ref(), dev: rng() < 0.5 }),
        () => E.tick(state, now, rng, { present: true })
      ].map(checked));
    }
    const weighted = [actions[0], actions[0], actions[0], actions[1], actions[1], actions[2], actions[3], actions[3], actions[10], ...actions];
    if (rng() < 0.7) weighted.splice(weighted.indexOf(actions[5]), 1); // firing is rarer
    if (plays) weighted.push(actions[21], actions[21], actions[21], actions[20]);
    try {
      const out = pick(weighted)();
      state = out.state;
      for (const p of out.posts) assert.ok(typeof p.kind === 'string' && typeof p.text === 'string' && !p.text.includes('{'), `bad post ${p.text}`);
      ok++;
    } catch (e) {
      if (!(e instanceof GameError)) throw e;
      assert.ok(e.message.length > 3);
      errors++;
    }
    checkInvariants(state, now, `step ${step}`);
  }
  return { state, ok, errors, outcomes, events, rounds };
}

test('a random bot never breaks the engine', () => {
  const { state, ok, errors, outcomes, events } = runBot();
  assert.ok(ok > 800, `ok ${ok}`);
  assert.ok(errors > 100, 'invalid actions were exercised too');
  assert.ok(state.stats.opsStarted > 50, `ops ${state.stats.opsStarted}`);
  assert.ok(state.stats.opsSuccess + state.stats.busts + state.stats.opsBotched > 30);
  assert.ok(events > 10, `events ${events}`);
  assert.ok(outcomes > 0);
});

test('a random bot that also plays never breaks the engine or the play rules', () => {
  const { state, ok, errors, rounds } = runBot({ seed: 77, steps: 3000, plays: true });
  assert.ok(ok > 600, `ok ${ok}`);
  assert.ok(errors > 100, 'refused plays and actions were exercised too');
  assert.ok(rounds.finished > 100, `rounds ${rounds.finished}`);
  assert.ok(rounds.grades.PERFECT > 30, `perfect ${rounds.grades.PERFECT}`);
  assert.ok(rounds.grades.GOOD > 5, `good ${rounds.grades.GOOD}`);
  assert.ok(rounds.grades.MISS > 10, `miss ${rounds.grades.MISS}`);
  assert.ok(rounds.faults.malformed > 3, `malformed ${rounds.faults.malformed}`);
  assert.ok(rounds.faults.late > 0, 'late finishes were exercised');
  assert.equal(state.stats.rounds, 0, 'drills never count as rounds');
  assert.ok(state.stats.opsStarted > 30, `ops ${state.stats.opsStarted}`);
});
