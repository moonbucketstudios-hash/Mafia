// A seeded bot plays thousands of random (valid and invalid) actions through the engine and checks invariants
// after every step: no NaN, no negative money, heat within 0..100, consistent crew/run bookkeeping.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OPS, FRONTS, UPGRADES, PAYROLL } from '../shared/data.js';
import { validateOp, totalCash, empireValue, crewStatus } from '../shared/formulas.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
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
  const v = buildView(s, now);
  JSON.stringify(v);
}

test('a random bot never breaks the engine', () => {
  const rng = seededRandom(2024);
  let now = T0;
  let { state } = E.createPlayerState({ name: 'Bot Boss', avatar: { seed: 1, gender: 'm' }, now, rng });
  let errors = 0, ok = 0, outcomes = 0, events = 0;
  const pick = (list) => list[Math.floor(rng() * list.length)];
  for (let step = 0; step < 4000; step++) {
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
    const weighted = [actions[0], actions[0], actions[0], actions[1], actions[1], actions[2], actions[3], actions[3], actions[10], ...actions];
    if (rng() < 0.7) weighted.splice(weighted.indexOf(actions[5]), 1); // firing is rarer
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
  assert.ok(ok > 800, `ok ${ok}`);
  assert.ok(errors > 100, 'invalid actions were exercised too');
  assert.ok(state.stats.opsStarted > 50, `ops ${state.stats.opsStarted}`);
  assert.ok(state.stats.opsSuccess + state.stats.busts + state.stats.opsBotched > 30);
  assert.ok(events > 10, `events ${events}`);
  assert.ok(outcomes > 0);
});
