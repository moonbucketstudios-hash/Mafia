import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { GAME, OPS, FRONTS, UPGRADES, PAYROLL, ROLES } from '../shared/data.js';
import {
  OPS_BY_ID, FRONTS_BY_ID, empireModifiers, opPreview, crewWage, hireCost, trainCost, bonusCost, bribeCost, bailCost,
  rerollCost, frontUpgradeCost, upgradeCost, xpForNext, hideoutInfo, rankThreshold, crewStatus, hasPhone, STREET_CATS, JOB_CATS, VICE_FLAG
} from '../shared/formulas.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { seededRandom } from '../server/game/rng.js';
import { generateName, MALE_FIRST, FEMALE_FIRST, SURNAMES, NICKNAMES } from '../server/game/names.js';
import { imposeJail } from '../server/game/jail.js';
import { scripted, newState, member, T0, MIN, HOUR } from './helpers.js';

const rich = (extra = {}) => newState({ stash: 10_000_000, ...extra });
const throwsGame = (fn, re) => assert.throws(fn, (e) => e instanceof GameError && (!re || re.test(e.message)), `expected GameError ${re}`);

describe('new player', () => {
  test('starts with cash, a hideout, candidates, a welcome line and a join post', () => {
    const { state, posts } = E.createPlayerState({ name: 'Nora Vane', avatar: { seed: 9, gender: 'f' }, now: T0, rng: seededRandom(2) });
    assert.equal(state.stash, GAME.startCash);
    assert.equal(state.clean, 0);
    assert.equal(state.hideout, 1);
    assert.equal(state.nextEventAt, T0 + 3 * MIN);
    assert.equal(state.recruits.list.length, GAME.recruitPoolSize);
    assert.equal(state.recruits.list[0].role, 'lookout');
    assert.equal(state.recruits.list[1].role, 'dealer');
    assert.equal(state.recruits.refreshAt, T0 + GAME.recruitRefreshMinutes * MIN);
    assert.equal(state.log.length, 1);
    assert.equal(state.log[0].kind, 'system');
    assert.deepEqual(posts.map((p) => p.kind), ['join']);
    assert.match(posts[0].text, /Nora Vane/);
    assert.deepEqual(state.avatar, { seed: 9, gender: 'f' });
    for (const c of state.recruits.list) {
      assert.ok(ROLES[c.role].rank <= 0);
      assert.ok(c.skill >= 25 && c.skill <= 99);
      assert.ok(c.loyalty >= 55 && c.loyalty <= 80);
      assert.ok(Number.isInteger(c.seed) && c.seed >= 0 && c.seed <= 2147483647);
      assert.ok(c.gender === 'm' || c.gender === 'f');
    }
  });

  test('candidates respect rank-gated roles and grow with the hideout', () => {
    const s = newState({ respect: rankThreshold(3), hideout: 7 });
    const list = E.generateCandidates(s, T0, seededRandom(4));
    assert.equal(list.length, Math.min(8, GAME.recruitPoolSize + Math.floor(7 / 3)));
    for (const c of list) assert.ok(ROLES[c.role].rank <= 3, c.role);
    const many = [];
    const rng = seededRandom(11);
    for (let i = 0; i < 60; i++) many.push(...E.generateCandidates(s, T0, rng));
    const roles = new Set(many.map((c) => c.role));
    assert.ok(roles.has('cook') || roles.has('accountant'), 'higher roles appear');
    const lookouts = many.filter((c) => c.role === 'lookout').length;
    const cooks = many.filter((c) => c.role === 'cook').length;
    assert.ok(lookouts > cooks, 'cheaper roles are more common');
    const women = many.filter((c) => c.gender === 'f').length / many.length;
    assert.ok(women > 0.25 && women < 0.45, `female share ${women}`);
  });
});

describe('names', () => {
  test('lists are large and diverse', () => {
    assert.ok(MALE_FIRST.length >= 60);
    assert.ok(FEMALE_FIRST.length >= 50);
    assert.ok(SURNAMES.length >= 100);
    assert.ok(NICKNAMES.length >= 60);
    assert.equal(new Set(NICKNAMES).size, NICKNAMES.length, 'no duplicate nicknames');
  });
  test('nicknames ~60% of the time, gendered first names', () => {
    const rng = seededRandom(5);
    let nicks = 0;
    for (let i = 0; i < 2000; i++) {
      const g = i % 2 ? 'f' : 'm';
      const { name, nick } = generateName(rng, g, 'muscle');
      const first = name.split(' ')[0];
      assert.ok((g === 'f' ? FEMALE_FIRST : MALE_FIRST).includes(first), `${first} (${g})`);
      if (nick) nicks++;
    }
    assert.ok(nicks / 2000 > 0.55 && nicks / 2000 < 0.65, `nick share ${nicks / 2000}`);
  });
});

describe('tick', () => {
  test('idle dealer earns dirty cash, wages are paid hourly', () => {
    const d = member('dealer');
    const s = newState({ crew: [d] });
    const mods = empireModifiers(s, T0);
    const { state } = E.tick(s, T0 + HOUR, seededRandom(1));
    const expected = GAME.startCash + mods.dirtyPerHour - mods.wagesPerHour;
    assert.ok(Math.abs(state.stash - expected) < 0.05, `${state.stash} vs ${expected}`);
    assert.ok(Math.abs(state.stats.wagesPaid - crewWage(d)) < 0.05);
    assert.equal(state.lastTick, T0 + HOUR);
    assert.equal(state.lastActive, T0, 'reads do not count as activity');
  });

  test('passive income stops at the offline cap, heat keeps cooling', () => {
    const s = newState({ crew: [member('dealer')], heat: 60 });
    const mods = empireModifiers(s, T0);
    const { state } = E.tick(s, T0 + 20 * HOUR, seededRandom(1));
    const expected = GAME.startCash + (mods.dirtyPerHour - mods.wagesPerHour) * GAME.offlineCapHours;
    assert.ok(Math.abs(state.stash - expected) < 0.5, `${state.stash} vs ${expected}`);
    assert.equal(state.heat, 0);
    // A second tick later accrues nothing more.
    const again = E.tick(state, T0 + 30 * HOUR, seededRandom(1)).state;
    assert.equal(again.stash, state.stash);
  });

  test('unpaid wages drop the payroll first, then cost crew loyalty', () => {
    const m = member('muscle', { loyalty: 70 });
    const s = newState({ stash: 0, crew: [m], payroll: { ...newState().payroll, beat_cop: true } });
    const { state } = E.tick(s, T0 + HOUR, seededRandom(1));
    assert.equal(state.payroll.beat_cop, false);
    const loss = 70 - state.crew[0].loyalty;
    assert.ok(Math.abs(loss - GAME.wageMissedLoyaltyPerHour) < 0.01, `lost ${loss}`);
    const kinds = state.log.map((l) => l.kind);
    assert.ok(kinds.filter((k) => k === 'wage').length >= 2, 'payroll + wage lines');
  });

  test('crew with no loyalty left walk out (log + wire)', () => {
    const s = newState({ stash: 0, crew: [member('muscle', { loyalty: 0 })] });
    const { state, posts } = E.tick(s, T0 + MIN, seededRandom(1));
    assert.equal(state.crew.length, 0);
    assert.ok(posts.some((p) => p.kind === 'crew'));
    assert.ok(state.log.some((l) => l.kind === 'crew' && /walked out/.test(l.text)));
  });

  test('missed pay alone never empties the crew while you are away (loyalty floors at 1)', () => {
    // A Capo-sized payroll with no money and no fronts, offline for 12 hours.
    const crew = Array.from({ length: 9 }, () => member('muscle', { loyalty: 70, level: 6 }));
    const s = newState({ stash: 0, clean: 0, crew });
    const { state, posts } = E.tick(s, T0 + 12 * HOUR, seededRandom(1));
    assert.equal(state.crew.length, 9, 'nobody walked out while the boss was away');
    for (const m of state.crew) assert.equal(m.loyalty, 1);
    assert.ok(!posts.some((p) => p.kind === 'crew'));
    assert.ok(state.log.some((l) => l.kind === 'wage'));
    // Members already below the floor are not pushed further; loyal ones lose the normal amount.
    const mixed = newState({ stash: 0, crew: [member('muscle', { loyalty: 0.5 }), member('muscle', { loyalty: 90 })] });
    const after = E.tick(mixed, T0 + 30 * MIN, seededRandom(1)).state;
    assert.equal(after.crew.length, 2);
    assert.equal(after.crew[0].loyalty, 0.5);
    assert.ok(Math.abs(after.crew[1].loyalty - (90 - GAME.wageMissedLoyaltyPerHour * 0.5)) < 0.01, `${after.crew[1].loyalty}`);
  });

  test('fronts produce clean income and launder the stash', () => {
    const s = newState({ stash: 1000, fronts: { laundromat: { level: 1, invested: 3000 } } });
    const { state } = E.tick(s, T0 + HOUR, seededRandom(1));
    const def = FRONTS_BY_ID.laundromat;
    assert.equal(state.stash, 0);
    assert.ok(Math.abs(state.clean - (def.income + 1000)) < 0.05, `clean ${state.clean}`);
  });

  test('heat decays per minute; laying low triples it until it expires', () => {
    const plain = E.tick(newState({ heat: 30 }), T0 + 10 * MIN, seededRandom(1)).state;
    assert.ok(Math.abs(plain.heat - (30 - GAME.baseHeatDecayPerMin * 10)) < 0.01);
    const low = E.tick(newState({ heat: 50, layLowUntil: T0 + 5 * MIN }), T0 + 10 * MIN, seededRandom(1)).state;
    const expected = 50 - GAME.baseHeatDecayPerMin * GAME.layLowDecayMult * 5 - GAME.baseHeatDecayPerMin * 5;
    assert.ok(Math.abs(low.heat - expected) < 0.01, `${low.heat} vs ${expected}`);
    assert.equal(low.layLowUntil, 0);
  });

  test('jail expires, recruits refresh on schedule', () => {
    const s = newState({ jail: { since: T0, until: T0 + MIN, bail: 500, reason: 'x' } });
    const ids = s.recruits.list.map((c) => c.id).join();
    const early = E.tick(s, T0 + 2 * MIN, seededRandom(1)).state;
    assert.equal(early.jail, null);
    assert.ok(early.log.some((l) => l.kind === 'jail'));
    assert.equal(early.recruits.list.map((c) => c.id).join(), ids);
    const later = E.tick(s, T0 + 11 * MIN, seededRandom(1)).state;
    assert.notEqual(later.recruits.list.map((c) => c.id).join(), ids);
    assert.equal(later.recruits.refreshAt, T0 + 11 * MIN + GAME.recruitRefreshMinutes * MIN);
  });

  test('tick does not mutate its input', () => {
    const s = newState({ crew: [member('dealer')] });
    const snapshot = JSON.stringify(s);
    E.tick(s, T0 + HOUR, seededRandom(1));
    assert.equal(JSON.stringify(s), snapshot);
  });
});

describe('starting operations', () => {
  test('validation errors are GameErrors with readable messages', () => {
    const s = newState();
    throwsGame(() => E.startOp(s, T0, seededRandom(1), { opId: 'nope' }), /Unknown operation/);
    throwsGame(() => E.startOp(s, T0, seededRandom(1), { opId: 'constructor' }), /Unknown operation/);
    throwsGame(() => E.startOp(s, T0, seededRandom(1), { opId: 'boost_car' }), /Requires rank Runner/);
    throwsGame(() => E.startOp(newState({ respect: 60, stash: 10 }), T0, seededRandom(1), { opId: 'corner' }), /Not enough cash/);
    throwsGame(() => E.startOp(newState({ respect: 60, stash: 1000 }), T0, seededRandom(1), { opId: 'corner' }), /Missing crew: 1 Dealer/);
    throwsGame(() => E.startOp(newState({ jail: { since: T0, until: T0 + MIN, bail: 100, reason: 'x' } }), T0, seededRandom(1), { opId: 'pickpocket' }), /jail/);
    throwsGame(() => E.startOp(newState({ layLowUntil: T0 + MIN }), T0, seededRandom(1), { opId: 'pickpocket' }), /laying low/);
    const m = member('lookout');
    throwsGame(() => E.startOp(newState({ crew: [m] }), T0, seededRandom(1), { opId: 'pickpocket', crewIds: [m.id, m.id] }), /twice/);
    throwsGame(() => E.startOp(newState(), T0, seededRandom(1), { opId: 'pickpocket', crewIds: ['ghost'] }), /Unknown crew/);
    throwsGame(() => E.startOp(newState(), T0, seededRandom(1), { opId: 'pickpocket', crewIds: 'm1' }), /Bad crew/);
    const law = member('lawyer');
    throwsGame(() => E.startOp(newState({ crew: [law] }), T0, seededRandom(1), { opId: 'pickpocket', crewIds: [law.id] }), /retainer/);
    const a = member('lookout'), b = member('lookout');
    throwsGame(() => E.startOp(newState({ crew: [a, b] }), T0, seededRandom(1), { opId: 'pickpocket', crewIds: [a.id, b.id] }), /At most 1/);
    const one = E.startOp(newState(), T0, seededRandom(1), { opId: 'pickpocket' }).state;
    throwsGame(() => E.startOp(one, T0, seededRandom(1), { opId: 'pickpocket' }), /slots/);
  });

  test('start pays, snapshots the preview, adds heat, pattern and assigns crew', () => {
    const d = member('dealer');
    const s = newState({ respect: 60, stash: 1000, crew: [d] });
    const op = OPS_BY_ID.corner;
    const preview = opPreview(s, op, [d.id], T0);
    const { state, result } = E.startOp(s, T0, seededRandom(1), { opId: 'corner', crewIds: [d.id] });
    const run = result.run;
    assert.equal(state.stash, 1000 - op.cost);
    assert.equal(run.endsAt, T0 + preview.time * 1000);
    assert.equal(run.risk, preview.risk);
    assert.equal(run.payMin, preview.payMin);
    assert.equal(run.payMax, preview.payMax);
    assert.equal(run.seizeFrac, preview.seizeFrac);
    assert.deepEqual(run.crew, [d.id]);
    assert.equal(state.crew[0].runId, run.runId);
    assert.equal(crewStatus(state.crew[0], T0), 'busy');
    assert.equal(state.heat, op.heat);
    assert.deepEqual(state.pattern.corner, { n: 1, t: T0 });
    assert.equal(state.stats.opsStarted, 1);
    assert.equal(state.lastActive, T0);
    assert.equal(state.active.length, 1);
  });

  test('cost is paid from the stash first, then clean money', () => {
    const d = member('dealer');
    const { state } = E.startOp(newState({ respect: 60, stash: 100, clean: 500, crew: [d] }), T0, seededRandom(1), { opId: 'corner', crewIds: [d.id] });
    assert.equal(state.stash, 0);
    assert.equal(state.clean, 300);
  });

  test('payout buffs are consumed by the next matching job', () => {
    const d = member('dealer');
    const s = newState({ respect: 60, stash: 1000, crew: [d], buffs: [{ id: 'b1', kind: 'payout', value: 0.5, cat: 'drugs', uses: 1, label: 'x' }, { id: 'b2', kind: 'payout', value: 0.2, cat: 'arms', uses: 1, label: 'y' }] });
    const { state, result } = E.startOp(s, T0, seededRandom(1), { opId: 'corner', crewIds: [d.id] });
    assert.deepEqual(state.buffs.map((b) => b.id), ['b2']);
    assert.ok(result.run.payMin >= Math.round(OPS_BY_ID.corner.pay[0] * 1.5));
  });

  test('federal heat can trigger a raid: seizure, jail, heat drop, nothing started', () => {
    const s = newState({ heat: 95, stash: 10_000 });
    const { state, result, posts } = E.startOp(s, T0, scripted([0.1]), { opId: 'pickpocket' });
    const o = result.outcome;
    assert.equal(o.type, 'raid');
    assert.equal(o.title, 'RAIDED');
    assert.equal(o.seized, Math.round(10_000 * GAME.raidSeize));
    assert.equal(state.stash, 10_000 - o.seized);
    assert.equal(o.jailSeconds, GAME.raidJailSeconds);
    assert.equal(state.jail.until, T0 + GAME.raidJailSeconds * 1000);
    assert.equal(state.heat, 65);
    assert.equal(state.active.length, 0);
    assert.equal(state.stats.raids, 1);
    assert.equal(state.stats.opsStarted, 0);
    assert.ok(posts.some((p) => p.kind === 'raid'));
    // Above the raid line but lucky: the job starts.
    const lucky = E.startOp(s, T0, scripted([0.5]), { opId: 'pickpocket' });
    assert.ok(lucky.result.run);
  });

  test('repeating the same job builds a pattern that raises risk and fades over time', () => {
    let s = newState({ stash: 10_000, hideout: 7 }); // 4 op slots
    const risk0 = opPreview(s, OPS_BY_ID.pickpocket, [], T0).risk;
    for (let i = 0; i < 4; i++) s = E.startOp(s, T0, seededRandom(i), { opId: 'pickpocket' }).state;
    assert.equal(s.pattern.pickpocket.n, 4);
    const p = opPreview(s, OPS_BY_ID.pickpocket, [], T0);
    assert.equal(p.patternRuns, 4);
    assert.ok(p.predictable);
    assert.ok(p.risk > risk0);
    const later = opPreview(s, OPS_BY_ID.pickpocket, [], T0 + 6 * MIN);
    assert.equal(later.patternRuns, 2);
  });
});

describe('collecting operations', () => {
  function started(extra = {}, crewRoles = []) {
    const crew = crewRoles.map((r) => member(r));
    const s = newState({ stash: 1000, crew, ...extra });
    const { state, result } = E.startOp(s, T0, seededRandom(3), { opId: 'pickpocket', crewIds: crew.map((m) => m.id) });
    return { state, run: result.run };
  }

  test('cannot collect early or a job that does not exist', () => {
    const { state, run } = started();
    throwsGame(() => E.collectOp(state, T0 + 1000, seededRandom(1), { runId: run.runId }), /Not finished/);
    throwsGame(() => E.collectOp(state, T0 + 60_000, seededRandom(1), { runId: 'r999' }), /not on your books/);
    throwsGame(() => E.collectAll(state, T0 + 1000, seededRandom(1)), /Nothing is ready/);
    // Within the 1 s grace window it is fine.
    assert.ok(E.collectOp(state, run.endsAt - 900, scripted([0.9, 0.9]), { runId: run.runId }).result.outcome);
  });

  test('success pays out, adds respect, xp and loyalty', () => {
    const { state, run } = started({}, ['lookout']);
    const before = state.crew[0];
    const { state: s, result } = E.collectOp(state, run.endsAt, scripted([0.9, 0.9, 0.5]), { runId: run.runId });
    const base = E.tick(state, run.endsAt, seededRandom(1)).state; // wages for the 8 seconds
    const o = result.outcome;
    assert.equal(o.type, 'success');
    assert.equal(o.title, 'CLEAN JOB');
    assert.ok(o.payout >= run.payMin && o.payout <= run.payMax);
    assert.ok(Math.abs(s.stash - (base.stash + o.payout)) < 0.011);
    assert.equal(o.respect, run.respect);
    assert.equal(s.respect, run.respect);
    assert.equal(s.crew[0].xp, run.respect);
    assert.equal(s.crew[0].loyalty, before.loyalty + 1);
    assert.equal(s.crew[0].runId, null);
    assert.equal(s.active.length, 0);
    assert.equal(s.stats.opsSuccess, 1);
    assert.equal(s.stats.earned, o.payout);
    assert.equal(typeof o.line, 'string');
    assert.ok(o.line.length > 0);
    assert.ok(s.log[0].kind === 'op');
    for (const k of ['opId', 'runId', 'payout', 'respect', 'heatDelta', 'seized', 'jailSeconds', 'crewArrested', 'crewLevelUps', 'rankUp', 'event']) assert.ok(k in o, k);
  });

  test('botched jobs pay 30-50% and halve respect', () => {
    const { state, run } = started({ respect: 0 });
    const { state: s, result } = E.collectOp(state, run.endsAt, scripted([0.9, 0.0, 0.99, 0.99]), { runId: run.runId });
    const base = E.tick(state, run.endsAt, seededRandom(1)).state;
    const o = result.outcome;
    assert.equal(o.type, 'botched');
    assert.equal(o.title, 'SIDEWAYS');
    assert.ok(o.payout <= Math.round(run.payMax * 0.5) && o.payout >= Math.round(run.payMin * 0.3));
    assert.equal(o.respect, Math.round(run.respect / 2));
    assert.equal(s.heat, base.heat + 3);
    assert.equal(o.heatDelta, 3);
    assert.equal(s.stats.opsBotched, 1);
  });

  test('busts seize part of the stash, jail the boss and may arrest crew', () => {
    const { state, run } = started({ stash: 20_000 }, ['lookout']);
    const { state: s, result, posts } = E.collectOp(state, run.endsAt, scripted([0.0, 0.0]), { runId: run.runId });
    const base = E.tick(state, run.endsAt, seededRandom(1)).state;
    const o = result.outcome;
    assert.equal(o.type, 'busted');
    assert.equal(o.title, 'BUSTED');
    assert.equal(o.payout, 0);
    assert.equal(o.seized, Math.round(base.stash * run.seizeFrac));
    assert.ok(Math.abs(s.stash - (base.stash - o.seized)) < 0.011);
    assert.equal(o.jailSeconds, run.jailSeconds);
    assert.equal(s.jail.since, run.endsAt);
    assert.equal(s.jail.until, run.endsAt + run.jailSeconds * 1000);
    assert.equal(s.jail.bail, Math.max(100, Math.round(0.25 * (run.payMin + run.payMax) / 2 + 50)));
    assert.equal(s.jail.reason, OPS_BY_ID.pickpocket.name);
    assert.equal(s.heat, base.heat + GAME.bustHeat);
    assert.equal(o.crewArrested.length, 1);
    assert.equal(s.crew[0].jailUntil, run.endsAt + 2 * run.jailSeconds * 1000);
    assert.equal(s.crew[0].loyalty, state.crew[0].loyalty - 10);
    assert.equal(crewStatus(s.crew[0], run.endsAt), 'jailed');
    assert.equal(s.stats.busts, 1);
    assert.equal(s.stats.seized, o.seized);
    assert.equal(s.stats.jailSeconds, run.jailSeconds);
    assert.equal(s.log[0].kind, 'bust');
    assert.equal(posts.filter((p) => p.kind === 'bust').length, 0, 'street jobs do not make the news');
    // Not arrested: loyalty -3.
    const again = E.collectOp(state, run.endsAt, scripted([0.0, 0.99]), { runId: run.runId }).state;
    assert.equal(again.crew[0].loyalty, state.crew[0].loyalty - 3);
    assert.equal(again.crew[0].jailUntil, 0);
  });

  test('a vault protects part of the stash; big busts hit The Wire', () => {
    const crew = [member('muscle'), member('driver')];
    const s0 = newState({ respect: rankThreshold(3), stash: 100_000, crew, upgrades: { ...newState().upgrades, vault: 2 } });
    const { state, result } = E.startOp(s0, T0, seededRandom(1), { opId: 'jewelry', crewIds: crew.map((m) => m.id) });
    const run = result.run;
    const out = E.collectOp(state, run.endsAt, scripted([0.0, 0.99, 0.99]), { runId: run.runId });
    const base = E.tick(state, run.endsAt, seededRandom(1)).state;
    assert.equal(out.result.outcome.seized, Math.round(base.stash * (1 - 0.2) * run.seizeFrac));
    assert.ok(out.posts.some((p) => p.kind === 'bust'));
  });

  test('successful heists make The Wire', () => {
    const crew = [member('muscle'), member('driver')];
    const s0 = newState({ respect: rankThreshold(3), stash: 100_000, crew });
    const { state, result } = E.startOp(s0, T0, seededRandom(1), { opId: 'jewelry', crewIds: crew.map((m) => m.id) });
    const out = E.collectOp(state, result.run.endsAt, scripted([0.99, 0.99]), { runId: result.run.runId });
    assert.equal(out.result.outcome.type, 'success');
    assert.ok(out.posts.some((p) => p.kind === 'heist' && p.text.includes('Test Boss')));
  });

  test('crew level up when xp crosses the threshold', () => {
    const m = member('lookout', { xp: xpForNext(1) - 1, skill: 50 });
    const s0 = newState({ crew: [m] });
    const { state, result } = E.startOp(s0, T0, seededRandom(1), { opId: 'pickpocket', crewIds: [m.id] });
    const { state: s, result: r } = E.collectOp(state, result.run.endsAt, scripted([0.9, 0.9]), { runId: result.run.runId });
    assert.equal(s.crew[0].level, 2);
    assert.equal(s.crew[0].xp, xpForNext(1) - 1 + result.run.respect - xpForNext(1));
    assert.ok(s.crew[0].skill >= 52 && s.crew[0].skill <= 56);
    assert.deepEqual(r.outcome.crewLevelUps.map((x) => x.level), [2]);
  });

  test('rank up is reported, logged and posted from Associate on', () => {
    const { state, run } = started({ respect: rankThreshold(1) - 1 });
    const r1 = E.collectOp(state, run.endsAt, scripted([0.9, 0.9]), { runId: run.runId });
    assert.deepEqual(r1.result.outcome.rankUp, { from: { index: 0, title: 'Street Rat' }, to: { index: 1, title: 'Runner' } });
    assert.ok(r1.state.log.some((l) => l.kind === 'rank'));
    assert.equal(r1.posts.filter((p) => p.kind === 'rank').length, 0);
    const b = started({ respect: rankThreshold(3) - 1 });
    const r3 = E.collectOp(b.state, b.run.endsAt, scripted([0.9, 0.9]), { runId: b.run.runId });
    assert.equal(r3.result.outcome.rankUp.to.title, 'Associate');
    assert.ok(r3.posts.some((p) => p.kind === 'rank'));
  });

  test('collect-all resolves every finished job and only those', () => {
    let s = newState({ stash: 10_000, hideout: 3 });
    s = E.startOp(s, T0, seededRandom(1), { opId: 'pickpocket' }).state;
    s = E.startOp(s, T0, seededRandom(2), { opId: 'dime_bags' }).state;
    const { state, result } = E.collectAll(s, T0 + 10_000, scripted([0.9, 0.9, 0.5]));
    assert.equal(result.outcomes.length, 1);
    assert.equal(state.active.length, 1);
    const all = E.collectAll(s, T0 + 60_000, seededRandom(9));
    assert.equal(all.result.outcomes.length, 2);
  });

  test('collecting can trigger a dialogue event after the cooldown', () => {
    const { state, run } = started({ nextEventAt: 0, heat: 40 });
    const { state: s, result } = E.collectOp(state, run.endsAt, scripted([0.9, 0.9, 0.5, 0.5, 0.0, 0.0, 0.0, 0.0]), { runId: run.runId });
    assert.equal(result.outcome.event, true);
    assert.ok(s.event);
    assert.equal(s.nextEventAt, run.endsAt + GAME.eventCooldownMinutes * MIN);
    assert.equal(s.stats.eventsSeen, 1);
    // Pending event: no second one.
    const s2 = E.startOp(s, run.endsAt, seededRandom(2), { opId: 'pickpocket' }).state;
    const again = E.collectOp(s2, run.endsAt + 60 * MIN, scripted([0.9, 0.9, 0.5, 0.5, 0.0, 0.0]), { runId: s2.active[0].runId });
    assert.equal(again.result.outcome.event, false);
  });
});

describe('economy actions', () => {
  test('hire: price, invested, cap, gone from the list', () => {
    const s = rich();
    const c = s.recruits.list[0];
    const price = hireCost(c, 0);
    const { state, result } = E.hireCrew(s, T0, seededRandom(1), { candidateId: c.id });
    assert.equal(state.stash, s.stash - price);
    assert.equal(result.member.invested, price);
    assert.equal(result.member.role, c.role);
    assert.equal(result.member.runId, null);
    assert.equal(result.member.wageMult, 1);
    assert.ok(!state.recruits.list.some((x) => x.id === c.id));
    throwsGame(() => E.hireCrew(state, T0, seededRandom(1), { candidateId: c.id }), /moved on/);
    const full = rich({ crew: [member('lookout'), member('lookout'), member('lookout')] });
    throwsGame(() => E.hireCrew(full, T0, seededRandom(1), { candidateId: full.recruits.list[0].id }), /Upgrade the hideout/);
    throwsGame(() => E.hireCrew(newState({ stash: 1 }), T0, seededRandom(1), { candidateId: s.recruits.list[0].id }), /Not enough cash/);
  });

  test('hiring gets pricier as the crew grows', () => {
    const c = { role: 'lookout', skill: 50, level: 1 };
    assert.ok(hireCost(c, 5) > hireCost(c, 0));
  });

  test('fire: not while busy; the rest of the crew notices', () => {
    const a = member('lookout', { loyalty: 50 }), b = member('dealer', { loyalty: 50 });
    const s = rich({ crew: [a, b] });
    const { state } = E.fireCrew(s, T0, seededRandom(1), { crewId: a.id });
    assert.deepEqual(state.crew.map((m) => m.id), [b.id]);
    assert.equal(state.crew[0].loyalty, 48);
    const busy = E.startOp(s, T0, seededRandom(1), { opId: 'pickpocket', crewIds: [a.id] }).state;
    throwsGame(() => E.fireCrew(busy, T0, seededRandom(1), { crewId: a.id }), /on a job/);
    throwsGame(() => E.fireCrew(s, T0, seededRandom(1), { crewId: 'nobody' }), /No such crew/);
  });

  test('train: costs trainCost, +1 level, +2..5 skill, invested grows', () => {
    const m = member('dealer', { skill: 50, invested: 400 });
    const s = rich({ crew: [m] });
    const cost = trainCost(m);
    const { state, result } = E.trainCrew(s, T0, seededRandom(1), { crewId: m.id });
    assert.equal(state.stash, s.stash - cost);
    assert.equal(result.member.level, 2);
    assert.ok(result.member.skill >= 52 && result.member.skill <= 55);
    assert.equal(result.member.invested, 400 + cost);
  });

  test('bonus: +loyalty capped at 100', () => {
    const m = member('dealer', { loyalty: 90 });
    const s = rich({ crew: [m] });
    const { state } = E.bonusCrew(s, T0, seededRandom(1), { crewId: m.id });
    assert.equal(state.crew[0].loyalty, 100);
    assert.equal(state.stash, s.stash - bonusCost(m));
    throwsGame(() => E.bonusCrew(state, T0, seededRandom(1), { crewId: m.id }), /already as loyal/);
  });

  test('reroll: new candidates, timer reset', () => {
    const s = rich();
    const { state } = E.rerollRecruits(s, T0 + 1000, seededRandom(9));
    assert.equal(state.stash, s.stash - rerollCost(0));
    assert.notDeepEqual(state.recruits.list.map((c) => c.id), s.recruits.list.map((c) => c.id));
    assert.equal(state.recruits.refreshAt, T0 + 1000 + GAME.recruitRefreshMinutes * MIN);
  });

  test('fronts: rank gated purchase, upgrades, invested tracks spending, big buys hit The Wire', () => {
    throwsGame(() => E.buyFront(rich(), T0, seededRandom(1), { frontId: 'laundromat' }), /Requires rank Runner/);
    const s = rich({ respect: rankThreshold(1) });
    const def = FRONTS_BY_ID.laundromat;
    const bought = E.buyFront(s, T0, seededRandom(1), { frontId: 'laundromat' });
    assert.deepEqual(bought.state.fronts.laundromat, { level: 1, invested: def.cost });
    assert.equal(bought.posts.length, 0);
    throwsGame(() => E.buyFront(bought.state, T0, seededRandom(1), { frontId: 'laundromat' }), /already own/);
    const up = E.upgradeFront(bought.state, T0, seededRandom(1), { frontId: 'laundromat' }).state;
    assert.deepEqual(up.fronts.laundromat, { level: 2, invested: def.cost + frontUpgradeCost(def, 1) });
    throwsGame(() => E.upgradeFront(s, T0, seededRandom(1), { frontId: 'pizzeria' }), /do not own/);
    throwsGame(() => E.buyFront(s, T0, seededRandom(1), { frontId: 'nope' }), /No such business/);
    const big = E.buyFront(rich({ respect: rankThreshold(5), stash: 1e9 }), T0, seededRandom(1), { frontId: 'jazz_club' });
    assert.ok(big.posts.some((p) => p.kind === 'front'));
  });

  test('hideout upgrade: cost, more crew and op slots', () => {
    const s = rich();
    const { state } = E.upgradeHideout(s, T0, seededRandom(1));
    assert.equal(state.hideout, 2);
    assert.equal(state.stash, s.stash - hideoutInfo(1).nextCost);
    assert.equal(hideoutInfo(2).opSlots, 2);
  });

  test('hideout upgrade: refuses a move made from a stale level (another device moved first)', () => {
    const s = rich();
    assert.equal(E.upgradeHideout(s, T0, seededRandom(1), { level: 1 }).state.hideout, 2);
    const moved = E.upgradeHideout(s, T0, seededRandom(1)).state;
    throwsGame(() => E.upgradeHideout(moved, T0, seededRandom(1), { level: 1 }), /already moved/);
    assert.equal(moved.hideout, 2);
  });

  test('equipment: refuses a purchase made from a stale level (the burner bought in another tab)', () => {
    const s = rich();
    const one = E.buyUpgrade(s, T0, seededRandom(1), { upgradeId: 'burners', level: 0 }).state;
    assert.equal(one.upgrades.burners, 1);
    assert.equal(one.flags.burnerAt, T0, 'the first burner remembers when it was bought');
    assert.equal(E.buyUpgrade(one, T0 + 5, seededRandom(1), { upgradeId: 'burners' }).state.flags.burnerAt, T0, 'later levels do not move it');
    throwsGame(() => E.buyUpgrade(one, T0, seededRandom(1), { upgradeId: 'burners', level: 0 }), /already have a burner/);
    throwsGame(() => E.buyUpgrade(one, T0, seededRandom(1), { upgradeId: 'burners', level: 2 }), /Burner Phones are at level 1 now/);
    assert.equal(E.buyUpgrade(one, T0, seededRandom(1), { upgradeId: 'burners', level: 1 }).state.upgrades.burners, 2);
    assert.equal(E.buyUpgrade(one, T0, seededRandom(1), { upgradeId: 'burners' }).state.upgrades.burners, 2, 'no level: no guard');
    try {
      E.buyUpgrade(one, T0, seededRandom(1), { upgradeId: 'burners', level: 0 });
    } catch (e) {
      assert.equal(e.code, 'stale');
    }
  });

  test('equipment: rank gated, levels up to max', () => {
    let s = rich();
    for (let l = 0; l < UPGRADES.burners.max; l++) {
      const cost = upgradeCost('burners', l);
      const next = E.buyUpgrade(s, T0, seededRandom(1), { upgradeId: 'burners' }).state;
      assert.equal(next.stash, s.stash - cost);
      s = next;
    }
    assert.equal(s.upgrades.burners, UPGRADES.burners.max);
    throwsGame(() => E.buyUpgrade(s, T0, seededRandom(1), { upgradeId: 'burners' }), /maxed/);
    throwsGame(() => E.buyUpgrade(s, T0, seededRandom(1), { upgradeId: 'armored' }), /Requires rank/);
    throwsGame(() => E.buyUpgrade(s, T0, seededRandom(1), { upgradeId: 'toString' }), /No such equipment/);
  });

  test('payroll: rank gated, pays upfront, can be dropped', () => {
    throwsGame(() => E.hirePayroll(rich(), T0, seededRandom(1), { payrollId: 'beat_cop' }), /Requires rank/);
    const s = rich({ respect: rankThreshold(2) });
    const { state } = E.hirePayroll(s, T0, seededRandom(1), { payrollId: 'beat_cop' });
    assert.equal(state.payroll.beat_cop, true);
    assert.equal(state.stash, s.stash - PAYROLL.beat_cop.upfront);
    assert.equal(state.stats.bribesPaid, PAYROLL.beat_cop.upfront);
    throwsGame(() => E.hirePayroll(state, T0, seededRandom(1), { payrollId: 'beat_cop' }), /already/);
    const dropped = E.dropPayroll(state, T0, seededRandom(1), { payrollId: 'beat_cop' }).state;
    assert.equal(dropped.payroll.beat_cop, false);
    throwsGame(() => E.dropPayroll(dropped, T0, seededRandom(1), { payrollId: 'beat_cop' }), /not on your payroll/);
  });

  test('lay low on/off', () => {
    const on = E.layLow(rich(), T0, seededRandom(1), { on: true }).state;
    assert.equal(on.layLowUntil, T0 + GAME.layLowMinutes * MIN);
    throwsGame(() => E.startOp(on, T0, seededRandom(1), { opId: 'pickpocket' }), /laying low/);
    const off = E.layLow(on, T0, seededRandom(1), { on: false }).state;
    assert.equal(off.layLowUntil, 0);
    throwsGame(() => E.layLow(on, T0, seededRandom(1), { on: 'yes' }), /on or off/);
  });

  test('bribe: needs heat, drops it by 30', () => {
    throwsGame(() => E.bribe(rich({ heat: 2 }), T0, seededRandom(1)), /Nobody downtown/);
    const s = rich({ heat: 50 });
    const { state } = E.bribe(s, T0, seededRandom(1));
    assert.equal(state.heat, 50 - GAME.bribeHeatDrop);
    assert.equal(state.stash, s.stash - bribeCost(50, 0));
    assert.equal(state.stats.bribesPaid, bribeCost(50, 0));
  });

  test('bail: pays the remaining share and frees the boss', () => {
    throwsGame(() => E.postBail(rich(), T0, seededRandom(1)), /not in jail/);
    const jail = { since: T0 - 60_000, until: T0 + 60_000, bail: 1000, reason: 'x' };
    const s = rich({ jail });
    const { state } = E.postBail(s, T0, seededRandom(1));
    assert.equal(state.jail, null);
    assert.equal(state.stash, s.stash - bailCost(jail, T0));
    assert.equal(bailCost(jail, T0), 500);
  });

  test('tutorial done flag', () => {
    assert.equal(E.tutorialDone(newState(), T0, seededRandom(1)).state.flags.tutorialDone, true);
  });

  test('every op, front, upgrade and payroll id round-trips through the engine without crashing', () => {
    const roles = Object.keys(ROLES).filter((r) => !ROLES[r].onRetainer);
    for (const op of OPS) {
      const crew = [];
      for (const [role, n] of Object.entries(op.crew)) for (let i = 0; i < n; i++) crew.push(member(role));
      // Vice jobs need Roxie's word (the story flag); every other job only its rank.
      const s = newState({ respect: rankThreshold(op.rank), stash: op.cost + 10, crew, ...(op.cat === 'vice' ? { storyFlags: [VICE_FLAG] } : {}) });
      const { state, result } = E.startOp(s, T0, seededRandom(1), { opId: op.id, crewIds: crew.map((m) => m.id) });
      for (const seed of [1, 2, 3]) {
        const o = E.collectOp(state, result.run.endsAt, seededRandom(seed), { runId: result.run.runId }).result.outcome;
        assert.ok(['success', 'botched', 'busted'].includes(o.type));
        assert.ok(o.line.length > 0, `line for ${op.id}`);
      }
    }
    assert.ok(roles.length > 5);
    for (const f of FRONTS) E.buyFront(newState({ respect: rankThreshold(f.rank), stash: f.cost }), T0, seededRandom(1), { frontId: f.id });
    for (const id of Object.keys(PAYROLL)) E.hirePayroll(newState({ respect: rankThreshold(PAYROLL[id].rank), stash: PAYROLL[id].upfront }), T0, seededRandom(1), { payrollId: id });
  });
});

describe('dev tools', () => {
  test('grant adds money and respect, sets heat; finish ends runs and clears jail', () => {
    const g = E.devGrant(newState(), T0, seededRandom(1), { cash: 1000, clean: 50, respect: 300, heat: 42 });
    assert.equal(g.state.stash, GAME.startCash + 1000);
    assert.equal(g.state.clean, 50);
    assert.equal(g.state.heat, 42);
    assert.equal(g.state.respect, 300);
    const started = E.startOp(newState({ stash: 10_000 }), T0, seededRandom(1), { opId: 'dime_bags' }).state;
    const f = E.devFinish({ ...started, jail: { since: T0, until: T0 + HOUR, bail: 1, reason: 'x' } }, T0 + 1000, seededRandom(1)).state;
    assert.equal(f.active[0].endsAt, T0 + 1000);
    assert.equal(f.jail, null);
  });

  test('finish and bust move a run back whole: its planned time stands, so a job ended early still gets its squeeze', () => {
    const runner = () => {
      const s = newState({ respect: 100, stash: 10_000 });
      s.stats.opsSuccess = 3;
      return E.startOp(s, T0, seededRandom(1), { opId: 'dime_bags' }).state;
    };
    const started = runner();
    const r0 = started.active[0];
    assert.equal(r0.planned, 20_000);
    for (const dev of [E.devFinish, E.devBust]) {
      const r = dev(structuredClone(started), T0 + 1000, seededRandom(1)).state.active[0];
      assert.equal(r.endsAt, T0 + 1000, dev.name);
      assert.equal(r.endsAt - r.startedAt, r0.endsAt - r0.startedAt, `${dev.name}: the span is kept`);
      assert.equal(r.planned, 20_000, `${dev.name}: the planned time is kept`);
    }
    const f = E.devFinish(runner(), T0 + 1000, seededRandom(1)).state;
    f.active[0].risk = 0;
    f.active[0].botch = 0;
    const out = E.collectOp(f, T0 + 1000, seededRandom(11), { runId: f.active[0].runId }).result.outcome;
    assert.equal(out.type, 'success');
    assert.ok(out.squeeze, 'a 20 s job finished by the dev tool is still squeezed');
    // a run already over is left where it is
    const late = E.devFinish(started, r0.endsAt + 5000, seededRandom(1)).state.active[0];
    assert.equal(late.startedAt, r0.startedAt);
    assert.equal(late.endsAt, r0.endsAt);
  });
});

describe('review fixes: jail terms, busts, raids, lay low, activity, log order', () => {
  const bustRun = (id, extra = {}) => ({
    runId: id, opId: 'pickpocket', startedAt: T0 - 10_000, endsAt: T0, crew: [], cost: 0, risk: 1, botch: 0,
    payMin: 10, payMax: 20, respect: 2, heat: 1, jailSeconds: 92, seizeFrac: 0.1, arrestChance: 0, ...extra
  });

  test('a second, smaller sentence never lowers bail: charges stack, release is the later one (ENG-1/BAL-6)', () => {
    const s = newState({ stash: 1e7 });
    imposeJail(s, T0, 1640, 137_500, 'Crack a Bank Vault');
    const before = bailCost(s.jail, T0 + 1000);
    imposeJail(s, T0 + 1000, 92, 1724, 'Shake Down a Shop');
    assert.equal(s.jail.until, T0 + 1640 * 1000, 'release time unchanged');
    assert.equal(s.jail.reason, 'Crack a Bank Vault', 'the charge that holds you longest is shown');
    assert.equal(bailCost(s.jail, T0 + 1000), before + 1724);
    assert.equal(s.stats.jailSeconds, 1640, 'nothing added: the stay did not get longer (ENG-5)');
    // The other way round: a long sentence on top of a short one extends the stay and keeps what was owed.
    const t = newState();
    imposeJail(t, T0, 92, 1000, 'small');
    imposeJail(t, T0 + 1000, 1640, 50_000, 'big');
    assert.equal(t.jail.until, T0 + 1000 + 1640 * 1000);
    assert.equal(t.jail.reason, 'big');
    assert.equal(t.jail.bail, Math.round(bailCost({ since: T0, until: T0 + 92_000, bail: 1000 }, T0 + 1000)) + 50_000);
    assert.equal(t.stats.jailSeconds, 1641, 'equals the real length of the stay');
  });

  test('two busts collected together: bail adds up, jail time counts once (ENG-1/ENG-5)', () => {
    const s = newState({ stash: 1000, active: [bustRun('r90'), bustRun('r91')] });
    const { state, result } = E.collectAll(s, T0, scripted([0.0, 0.5, 0.0, 0.5]));
    assert.deepEqual(result.outcomes.map((o) => o.type), ['busted', 'busted']);
    const single = Math.max(100, Math.round(0.25 * 15 + 50));
    assert.equal(state.jail.bail, 2 * single);
    assert.equal(state.jail.until, T0 + 92_000);
    assert.equal(state.stats.jailSeconds, 92);
    assert.equal(state.stats.busts, 2);
  });

  test('a bust costs a quarter of the job\'s respect, but never a rank (BAL-2)', () => {
    const lo = rankThreshold(3);
    const mid = newState({ respect: lo + 1000, active: [bustRun('r90', { respect: 400 })] });
    const a = E.collectOp(mid, T0, scripted([0.0, 0.5]), { runId: 'r90' });
    assert.equal(a.result.outcome.type, 'busted');
    assert.equal(a.result.outcome.respect, -100);
    assert.equal(a.state.respect, lo + 900);
    const edge = newState({ respect: lo + 30, active: [bustRun('r90', { respect: 400 })] });
    const b = E.collectOp(edge, T0, scripted([0.0, 0.5]), { runId: 'r90' });
    assert.equal(b.result.outcome.respect, -30, 'stops at the rank floor');
    assert.equal(b.state.respect, lo);
    assert.equal(b.result.outcome.rankUp, null);
    const rookie = newState({ respect: 0, active: [bustRun('r90', { respect: 400 })] });
    assert.equal(E.collectOp(rookie, T0, scripted([0.0, 0.5]), { runId: 'r90' }).state.respect, 0);
  });

  test('a federal raid also freezes a slice of clean money (BAL-2)', () => {
    const frac = GAME.raidCleanSeize;
    const s = newState({ heat: 95, stash: 10_000, clean: 1_000_000 });
    const { state, result } = E.startOp(s, T0, scripted([0.1]), { opId: 'pickpocket' });
    const frozen = Math.round(1_000_000 * frac);
    assert.equal(result.outcome.type, 'raid');
    assert.equal(result.outcome.seized, Math.round(10_000 * GAME.raidSeize) + frozen);
    assert.equal(state.clean, 1_000_000 - frozen);
    assert.equal(state.stats.seized, result.outcome.seized);
    assert.match(state.log[0].text, /frozen in your accounts/);
    // A vault protects clean money too.
    const vaulted = newState({ heat: 95, stash: 0, clean: 1_000_000, upgrades: { ...newState().upgrades, vault: 2 } });
    const v = E.startOp(vaulted, T0, scripted([0.1]), { opId: 'pickpocket' });
    const protect = empireModifiers(vaulted, T0).protect;
    assert.equal(v.state.clean, 1_000_000 - Math.round(1_000_000 * frac * (1 - protect)));
  });

  test('ending a chosen lay-low early gives the extra cooling back; sitting it out keeps it (SEC-2)', () => {
    const decay = GAME.baseHeatDecayPerMin;
    const on = E.layLow(rich({ heat: 80 }), T0, seededRandom(1), { on: true }).state;
    const off = E.layLow(on, T0 + 5 * MIN, seededRandom(1), { on: false }).state;
    assert.equal(off.layLowUntil, 0);
    assert.ok(Math.abs(off.heat - (80 - decay * 5)) < 0.02, `heat ${off.heat}: only normal cooling counts`);
    assert.match(off.log[0].text, /heat \+\d+/);
    assert.equal(E.startOp(off, T0 + 5 * MIN, seededRandom(1), { opId: 'pickpocket' }).state.active.length, 1);
    const sat = E.tick(on, T0 + GAME.layLowMinutes * MIN, seededRandom(1)).state;
    assert.ok(Math.abs(sat.heat - (80 - decay * GAME.layLowDecayMult * GAME.layLowMinutes)) < 0.02);
    assert.equal(sat.layLowUntil, 0);
    assert.equal(sat.layLowBonus, 0);
    // Laying low again never shortens a longer lay-low that is already running.
    const long = rich({ heat: 50, layLowUntil: T0 + 30 * MIN });
    assert.equal(E.layLow(long, T0, seededRandom(1), { on: true }).state.layLowUntil, T0 + 30 * MIN);
  });

  test('a lay-low imposed by a dialogue cannot be ended early (ENG-3)', () => {
    const forced = rich({ heat: 60, layLowUntil: T0 + 15 * MIN, layLowLockedUntil: T0 + 15 * MIN });
    throwsGame(() => E.layLow(forced, T0 + MIN, seededRandom(1), { on: false }), /promised to stay dark/);
    throwsGame(() => E.startOp(forced, T0 + MIN, seededRandom(1), { opId: 'pickpocket' }), /laying low/);
    const done = E.tick(forced, T0 + 15 * MIN, seededRandom(1)).state;
    assert.equal(done.layLowUntil, 0);
    assert.equal(done.layLowLockedUntil, 0);
    // Choosing to stay down longer: only the part after the promise can be ended, and only its bonus comes back.
    const ext = E.layLow({ ...forced, layLowUntil: T0 + 5 * MIN, layLowLockedUntil: T0 + 5 * MIN }, T0, seededRandom(1), { on: true }).state;
    assert.equal(ext.layLowUntil, T0 + GAME.layLowMinutes * MIN);
    throwsGame(() => E.layLow(ext, T0 + 4 * MIN, seededRandom(1), { on: false }), /promised/);
    const out = E.layLow(ext, T0 + 7 * MIN, seededRandom(1), { on: false }).state;
    const d = GAME.baseHeatDecayPerMin;
    const expected = 60 - d * GAME.layLowDecayMult * 5 - d * 2; // forced part keeps its bonus, chosen part does not
    assert.ok(Math.abs(out.heat - expected) < 0.02, `${out.heat} vs ${expected}`);
  });

  test('free no-op requests do not keep the offline cap open (BAL-10)', () => {
    const def = FRONTS_BY_ID.laundromat;
    const s = newState({ fronts: { laundromat: { level: 1, invested: def.cost } } });
    let st = s;
    for (let h = 11; h <= 44; h += 11) {
      st = E.tutorialDone(st, T0 + h * HOUR, seededRandom(1)).state;
      st = E.layLow(st, T0 + h * HOUR, seededRandom(1), { on: false }).state;
    }
    assert.equal(st.lastActive, T0);
    assert.equal(st.flags.tutorialDone, true);
    const capped = E.tick(st, T0 + 48 * HOUR, seededRandom(1)).state;
    const expected = GAME.startCash + def.income * GAME.offlineCapHours;
    assert.ok(Math.abs(capped.stash + capped.clean - expected) < 1, `${capped.stash + capped.clean} vs ${expected}`);
    // A real action still counts.
    assert.equal(E.layLow(s, T0 + HOUR, seededRandom(1), { on: true }).state.lastActive, T0 + HOUR);
  });

  test('the log stays newest first when a jail release is back-dated (ENG-6)', () => {
    const s = newState({ stash: 0, crew: [member('muscle')], jail: { since: T0, until: T0 + 3 * MIN, bail: 500, reason: 'x' } });
    const { state } = E.tick(s, T0 + 2 * HOUR, seededRandom(1));
    const release = state.log.find((l) => l.kind === 'jail');
    assert.equal(release.t, T0 + 3 * MIN);
    assert.equal(state.log[0].kind, 'wage');
    for (let i = 1; i < state.log.length; i++) assert.ok(state.log[i - 1].t >= state.log[i].t, `log[${i}] out of order`);
  });
});

describe('the phone: legacy migration and per-racket collect', () => {
  /** A stored state from before the phone existed: no phoneChecked flag yet. */
  const oldState = (extra = {}) => {
    const s = structuredClone(newState(extra));
    delete s.flags.phoneChecked;
    delete s.flags.phoneGrandfathered;
    return s;
  };

  test('a boss who was already in business gets a burner, once (crew, front, payroll or rank 1+)', () => {
    const cases = {
      crew: { crew: [member('lookout')] },
      front: { fronts: { laundromat: { level: 1 } } },
      payroll: { payroll: { beat_cop: true } },
      rank: { respect: 60 }
    };
    for (const [why, extra] of Object.entries(cases)) {
      const s = E.normalizeState(oldState(extra));
      assert.equal(s.upgrades.burners, 1, why);
      assert.equal(s.flags.phoneGrandfathered, true, why);
      assert.equal(s.flags.phoneChecked, true, why);
      assert.ok(hasPhone(s), why);
    }
  });

  test('a fresh boss starts without a phone and is never grandfathered later', () => {
    const s = newState();
    assert.equal(s.upgrades.burners, 0);
    assert.equal(s.flags.phoneChecked, true);
    assert.equal(hasPhone(s), false);
    const grown = E.normalizeState(structuredClone({ ...s, crew: [member('dealer')], respect: 300 }));
    assert.equal(grown.upgrades.burners, 0);
    assert.equal(grown.flags.phoneGrandfathered, undefined);
    // and through a real action (mutate normalizes the stored state every time)
    const t = E.tick({ ...s, crew: [member('dealer')], respect: 300 }, T0 + MIN, seededRandom(1)).state;
    assert.equal(t.upgrades.burners, 0);
  });

  test('a legacy boss who already owned burners keeps the level and gets the welcome-back flag', () => {
    const s = E.normalizeState(oldState({ crew: [member('lookout')], upgrades: { burners: 3 } }));
    assert.equal(s.upgrades.burners, 3);
    assert.equal(s.flags.phoneGrandfathered, true);
  });

  test('an old state with no progress is checked but not grandfathered (it buys its burner like a new boss)', () => {
    const s = E.normalizeState(oldState());
    assert.equal(s.flags.phoneChecked, true);
    assert.equal(s.upgrades.burners, 0);
    assert.equal(s.flags.phoneGrandfathered, undefined);
  });

  test('the migration is idempotent and free', () => {
    const before = oldState({ crew: [member('lookout')], stash: 777 });
    const once = E.normalizeState(structuredClone(before));
    const twice = E.normalizeState(structuredClone(once));
    assert.deepEqual(twice, once);
    assert.equal(once.stash, 777, 'no money changes hands');
    assert.equal(once.log.length, before.log.length, 'no log line');
    // persisted by the next request: GET /state runs tick → mutate → normalizeState
    assert.equal(E.tick(before, T0 + 1000, seededRandom(1)).state.upgrades.burners, 1);
  });

  test("the phone's memory: earliest times win, read only grows, unknown ids are dropped", () => {
    const s = rich({ upgrades: { burners: 1 } });
    throwsGame(() => E.syncPhone(newState(), T0, seededRandom(1), { booted: T0 }), /phone/);
    let p = E.syncPhone(s, T0 + 10_000, seededRandom(1), { booted: T0 + 5000, got: { 'boot.1': T0 + 6000, 'rank.1a': T0 + 9000, 'legend.3': T0 + 9500, 'legend.0': T0, 'legend.x': T0, toString: T0, 'boot.2': 'soon' }, read: ['boot.1', 'crew.1', 7] }).state;
    assert.deepEqual(p.phone, { booted: T0 + 5000, got: { 'boot.1': T0 + 6000, 'rank.1a': T0 + 9000, 'legend.3': T0 + 9500 }, read: { 'boot.1': 1 } });
    // a second device: later times do not overwrite, earlier ones do; nothing in the future
    p = E.syncPhone(p, T0 + 20_000, seededRandom(1), { booted: T0 + 15_000, got: { 'boot.1': T0 + 1000, 'rank.1a': T0 + 19_000, 'boot.2': T0 + 99_000 }, read: ['rank.1a'] }).state;
    assert.equal(p.phone.booted, T0 + 5000);
    assert.equal(p.phone.got['boot.1'], T0 + 1000);
    assert.equal(p.phone.got['rank.1a'], T0 + 9000);
    assert.equal(p.phone.got['boot.2'], T0 + 20_000, 'clamped to now');
    assert.deepEqual(p.phone.read, { 'boot.1': 1, 'rank.1a': 1 });
    // old and odd stored records are cleaned up by normalizeState
    assert.deepEqual(E.normalizeState({ ...structuredClone(s), phone: null }).phone, { booted: 0, got: {}, read: {} });
    assert.deepEqual(E.normalizeState({ ...structuredClone(s), phone: { booted: 'x', got: { 'boot.1': 5, bad: 6 }, read: { 'boot.1': 1, 'boot.2': 1 } } }).phone, { booted: 0, got: { 'boot.1': 5 }, read: { 'boot.1': 1 } });
    assert.ok(E.isPhoneTextId('legend.12') && !E.isPhoneTextId('legend') && !E.isPhoneTextId('__proto__'));
  });

  test('collect-all can be limited to some rackets', () => {
    let s = rich({ respect: 60, hideout: 2 }); // two job slots
    s = E.startOp(s, T0, seededRandom(1), { opId: 'pickpocket' }).state; // street, 8 s
    s = E.startOp(s, T0, seededRandom(2), { opId: 'fence_pistols' }).state; // arms, 90 s
    const later = T0 + 10 * MIN;
    throwsGame(() => E.collectAll(s, later, seededRandom(1), { cats: ['drugs', 'vice'] }), /Nothing is ready/);
    const street = E.collectAll(s, later, seededRandom(3), { cats: STREET_CATS });
    assert.equal(street.result.outcomes.length, 1);
    assert.deepEqual(street.state.active.map((r) => r.opId), ['fence_pistols']);
    const jobs = E.collectAll(street.state, later, seededRandom(4), { cats: JOB_CATS });
    assert.equal(jobs.result.outcomes.length, 1);
    assert.equal(jobs.state.active.length, 0);
    // without a filter (or with an empty one) everything ready is collected
    for (const opts of [undefined, {}, { cats: [] }]) {
      const all = E.collectAll(s, later, seededRandom(5), opts);
      assert.equal(all.result.outcomes.length, 2);
      assert.equal(all.state.active.length, 0);
    }
  });
});
