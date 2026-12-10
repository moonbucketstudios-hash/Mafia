// Regression tests for the shared foundation (shared/format.js, shared/formulas.js, shared/data.js balance knobs).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { GAME, RANKS, LEGEND, OPS, FRONTS, FRONT_SCALING, HIDEOUT, CATEGORIES, PAYROLL, UPGRADES } from '../shared/data.js';
import {
  OPS_BY_ID, rankForRespect, rankThreshold, rankScale, eventRespectScale, rankPayoutMult, bribeCost, rerollCost,
  patternRuns, bailCost, empireModifiers, jobsRunning, opPreview, payoutBuffs, bestUnlockedPay, buffActive,
  empireValue, crewScoreMult, frontIncome, hideoutInfo, hasPhone, hasProgress, phoneAppRank, STREET_CATS, JOB_CATS,
  upgradeCost, validateOp
} from '../shared/formulas.js';
import { formatMoney, formatNumber } from '../shared/format.js';

const T = Date.UTC(2026, 0, 1, 12, 0, 0);
const MIN = 60_000;
const HOUR = 3_600_000;
const KINGPIN = RANKS.length - 1;

/** A minimal state for formula tests (formulas never need more than this). */
function st(extra = {}) {
  return {
    stash: 0, clean: 0, respect: 0, heat: 0, layLowUntil: 0, hideout: 1, upgrades: {}, payroll: {}, crew: [],
    fronts: {}, active: [], pattern: {}, buffs: [], ...extra
  };
}
let seq = 0;
function member(role, extra = {}) {
  seq += 1;
  return { id: `m${seq}`, name: `Pat Tester${seq}`, nick: null, gender: 'm', seed: seq, role, level: 1, xp: 0, skill: 50,
    loyalty: 70, invested: 1000, hiredAt: T, runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1, ...extra };
}
const buff = (id, value, cat = null, extra = {}) => ({ id, kind: 'payout', value, cat, uses: 1, label: id, ...extra });

describe('formatMoney / formatNumber', () => {
  test('rounding never prints 1000 of a tier: it moves up one tier', () => {
    assert.equal(formatMoney(999_949), '$999.9K');
    assert.equal(formatMoney(999_950), '$1.00M');
    assert.equal(formatMoney(999_999), '$1.00M');
    assert.equal(formatMoney(999_999_999), '$1.00B');
    assert.equal(formatMoney(9.9999e14), '$1.00Qa');
    assert.equal(formatMoney(-999_999), '-$1.00M');
    assert.equal(formatNumber(999_999), '1.00M');
    // every tier boundary, just below it
    for (let tier = 2; tier <= 11; tier++) {
      const out = formatMoney(10 ** (tier * 3) * 0.99999);
      assert.doesNotMatch(out, /1000\.0/, out);
      assert.match(out, /^\$1\.00/, out);
    }
  });
  test('past the last suffix the exponent form takes over, including after rounding up', () => {
    assert.equal(formatMoney(9.99e35), '$999.0Dc');
    assert.equal(formatMoney(9.9999e35), '$1.00e36');
    assert.equal(formatMoney(1e36), '$1.00e36');
    assert.equal(formatMoney(Number.MAX_VALUE), '$1.80e308');
    assert.equal(formatMoney(Infinity), '$—');
  });
  test('amounts that round to zero carry no sign', () => {
    assert.equal(formatMoney(-0.4), '$0');
    assert.equal(formatMoney(-0), '$0');
    assert.equal(formatMoney(0.4, { sign: true }), '$0');
    assert.equal(formatMoney(-0.6), '-$1');
    assert.equal(formatMoney(5, { sign: true }), '+$5');
    assert.equal(formatNumber(-0.4), '0');
    assert.equal(formatNumber(-3), '-3');
  });
  test('the plain range is unchanged', () => {
    assert.equal(formatMoney(1234), '$1,234');
    assert.equal(formatMoney(99_999.4), '$99,999');
    assert.equal(formatMoney(100_000), '$100.0K');
    assert.equal(formatMoney(1_234_567), '$1.23M');
    assert.equal(formatMoney(1500, { compactFrom: 1000 }), '$1.50K');
  });
});

describe('ranks', () => {
  test('rankForRespect is total: Infinity, NaN and huge values return at once', () => {
    const t = Date.now();
    const inf = rankForRespect(Infinity);
    const max = rankForRespect(Number.MAX_VALUE);
    assert.ok(Date.now() - t < 500, 'no unbounded loop');
    assert.ok(Number.isInteger(inf.index) && inf.index > KINGPIN);
    assert.equal(inf.index, max.index);
    assert.ok(inf.progress >= 0 && inf.progress <= 1);
    assert.match(inf.title, /^Legend [MDCLXVI]+$/);
    assert.equal(rankForRespect(NaN).index, 0);
    assert.equal(rankForRespect(-50).index, 0);
  });
  test('the logarithm shortcut agrees with the thresholds at and around every boundary', () => {
    for (let i = 0; i < KINGPIN + 60; i++) {
      const th = rankThreshold(i);
      assert.equal(rankForRespect(th).index, i, `at threshold ${i}`);
      if (i > 0) assert.equal(rankForRespect(th * (1 - 1e-12) - 1e-9).index, i - 1, `just below threshold ${i}`);
      const mid = (th + rankThreshold(i + 1)) / 2;
      const r = rankForRespect(mid);
      assert.equal(r.index, i, `mid ${i}`);
      assert.ok(r.min <= mid && mid < r.next);
    }
  });
  test('Legend tiers grow by LEGEND.growth', () => {
    assert.equal(LEGEND.growth, 1.5);
    assert.equal(rankThreshold(KINGPIN + 1), RANKS[KINGPIN].respect * 1.5);
  });
  test('rankScale doubles up to Kingpin, then stays put (bribes, bail and fees stop exploding)', () => {
    assert.equal(rankScale(0), 1);
    assert.equal(rankScale(5), 32);
    assert.equal(rankScale(KINGPIN), 2 ** KINGPIN);
    assert.equal(rankScale(KINGPIN + 1), 2 ** KINGPIN);
    assert.equal(rankScale(1030), 2 ** KINGPIN);
    assert.equal(rankScale(Infinity), 2 ** KINGPIN);
    assert.equal(rankScale(NaN), 1);
    assert.equal(bribeCost(100, 900), bribeCost(100, KINGPIN));
    assert.equal(rerollCost(900), rerollCost(KINGPIN));
    assert.ok(Number.isFinite(bribeCost(100, 1e6)));
  });
  test('event respect: full base value early, a quarter of rankScale later, capped at Kingpin', () => {
    assert.equal(GAME.eventRespectMult, 0.25);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map(eventRespectScale), [1, 1, 1, 2, 4, 8]);
    assert.equal(eventRespectScale(KINGPIN), 2 ** KINGPIN / 4);
    assert.equal(eventRespectScale(KINGPIN + 40), 2 ** KINGPIN / 4);
    // No fixed-time escalator: the biggest respect effect (50 base) is a shrinking share of each Legend gap
    // (it was a constant share while event respect doubled with every tier).
    const share = (r) => (50 * eventRespectScale(r)) / (rankThreshold(r + 1) - rankThreshold(r));
    assert.ok(share(KINGPIN + 5) < 0.02);
    for (let r = KINGPIN + 1; r < KINGPIN + 40; r++) assert.ok(share(r + 1) < share(r), `rank ${r}`);
  });
});

describe('operations', () => {
  const corner = OPS_BY_ID.corner;
  const fed = OPS_BY_ID.federal_reserve;
  test('rank payout bonus compounds and multiplies crew and buff bonuses', () => {
    assert.equal(GAME.rankPayoutBonus, 0.1);
    assert.ok(Math.abs(rankPayoutMult(KINGPIN) - 1.1 ** KINGPIN) < 1e-9);
    const s = st({ respect: RANKS[KINGPIN].respect });
    const plain = opPreview(s, fed, [], T);
    assert.ok(Math.abs(plain.payMult - 1.1 ** KINGPIN) < 1e-9);
    const buffed = opPreview({ ...s, buffs: [buff('b1', 0.5, 'heists')] }, fed, [], T);
    assert.ok(Math.abs(buffed.payMult - 1.1 ** KINGPIN * 1.5) < 1e-9, 'a +50% buff is +50% at any rank');
    assert.equal(opPreview(st(), OPS_BY_ID.pickpocket, [], T).payMult, 1, 'rank 0, nothing else: ×1');
  });
  test('patternRuns never grows when the clock reads earlier than the last run', () => {
    const s = st({ pattern: { dime_bags: { n: 1, t: T } } });
    assert.equal(patternRuns(s, 'dime_bags', T), 1);
    assert.equal(patternRuns(s, 'dime_bags', T - 1), 1);
    assert.equal(patternRuns(s, 'dime_bags', T - 10 * MIN), 1);
    assert.equal(patternRuns(s, 'dime_bags', T + GAME.patternDecayMinutes * MIN), 0);
    const ahead = opPreview(st({ pattern: { dime_bags: { n: 2, t: T } } }), OPS_BY_ID.dime_bags, [], T - 10 * MIN);
    const atT = opPreview(st({ pattern: { dime_bags: { n: 2, t: T } } }), OPS_BY_ID.dime_bags, [], T);
    assert.equal(ahead.risk, atT.risk);
  });
  test('payout buffs: category buffs first, capped at GAME.maxBuffBonus, extra buffs are not consumed', () => {
    assert.equal(GAME.maxBuffBonus, 1);
    const s = st({ respect: rankThreshold(1), buffs: [buff('any1', 0.75), buff('drugs1', 0.5, 'drugs'), buff('arms1', 2, 'arms'), buff('drugs2', 0.4, 'drugs'), buff('any2', 0.3)] });
    const p = payoutBuffs(s, corner, T);
    assert.deepEqual(p.ids, ['drugs1', 'drugs2', 'any1']);
    assert.equal(p.bonus, 1);
    const prev = opPreview(s, corner, [], T);
    assert.deepEqual(prev.buffIds, p.ids);
    assert.equal(prev.buffBonus, 1);
    assert.ok(Math.abs(prev.payMult - rankPayoutMult(1) * 2) < 1e-9);
    // a single big buff is capped too
    assert.equal(payoutBuffs(st({ buffs: [buff('x', 3)] }), OPS_BY_ID.pickpocket, T).bonus, GAME.maxBuffBonus);
  });
  test('payout buffs expire at expiresAt; buffs saved without one stay live', () => {
    const s = st({ buffs: [buff('old', 0.5), buff('fresh', 0.2, null, { expiresAt: T + HOUR })] });
    assert.deepEqual(payoutBuffs(s, OPS_BY_ID.dime_bags, T).ids, ['old', 'fresh']);
    assert.deepEqual(payoutBuffs(s, OPS_BY_ID.dime_bags, T + HOUR).ids, ['old']);
    assert.equal(buffActive({ expiresAt: T }, T), false);
    assert.equal(buffActive({ expiresAt: T + 1 }, T), true);
    assert.equal(buffActive({}, T), true);
    assert.equal(GAME.buffHours, 24);
  });
  test('general buffs skip trivial jobs, category buffs do not', () => {
    const s = st({ respect: rankThreshold(KINGPIN), buffs: [buff('any', 0.75), buff('street', 1, 'street')] });
    assert.ok(bestUnlockedPay(KINGPIN) >= (fed.pay[0] + fed.pay[1]) / 2);
    const pick = payoutBuffs(s, OPS_BY_ID.pickpocket, T);
    assert.deepEqual(pick.ids, ['street'], 'a $30 job at Kingpin does not eat the general buff');
    assert.deepEqual(payoutBuffs(s, fed, T).ids, ['any']);
    // at rank 0 nothing is trivial
    assert.deepEqual(payoutBuffs(st({ buffs: [buff('any', 0.75)] }), OPS_BY_ID.pickpocket, T).ids, ['any']);
  });
});

describe('heat: laying low only works once the crew is home', () => {
  const run = (endsAt) => ({ runId: 'r1', opId: 'fix_fight', startedAt: T - MIN, endsAt, crew: [] });
  test('the multiplier applies with no job out, or only finished (uncollected) jobs', () => {
    const base = empireModifiers(st(), T).heatDecayPerMin;
    const low = empireModifiers(st({ layLowUntil: T + 5 * MIN }), T);
    assert.equal(low.layLowMult, GAME.layLowDecayMult);
    assert.equal(low.heatDecayPerMin, base * GAME.layLowDecayMult);
    const done = empireModifiers(st({ layLowUntil: T + 5 * MIN, active: [run(T)] }), T);
    assert.equal(done.layLowMult, GAME.layLowDecayMult);
    assert.equal(jobsRunning(st({ active: [run(T)] }), T), false);
  });
  test('a job still running blocks the extra decay', () => {
    const base = empireModifiers(st(), T).heatDecayPerMin;
    const busy = empireModifiers(st({ layLowUntil: T + 5 * MIN, active: [run(T + 20 * MIN)] }), T);
    assert.equal(busy.layLowMult, 1);
    assert.equal(busy.heatDecayPerMin, base);
    assert.equal(empireModifiers(st(), T).layLowMult, 1);
  });
});

describe('jail', () => {
  test('bailCost never exceeds the full bail, even with the clock before `since`', () => {
    const jail = { since: T, until: T + 60_000, bail: 5000, reason: 'x' };
    assert.equal(bailCost(jail, T), 5000);
    assert.equal(bailCost(jail, T - 60_000), 5000);
    assert.equal(bailCost(jail, T + 30_000), 2500);
    assert.equal(bailCost(jail, T + 60_000), 0);
  });
});

describe('The Ledger score', () => {
  test('every crew member adds GAME.crewScoreBonus to the whole empire', () => {
    assert.equal(GAME.crewScoreBonus, 0.02);
    const none = empireValue(st({ stash: 10_000 }));
    assert.equal(none.crewMult, 1);
    assert.equal(none.total, 10_000);
    const crew = Array.from({ length: 10 }, () => member('lookout', { invested: 500 }));
    const v = empireValue(st({ stash: 10_000, crew }));
    assert.equal(v.crew, 5000);
    assert.equal(v.crewMult, crewScoreMult(10));
    assert.ok(Math.abs(v.crewMult - 1.2) < 1e-12);
    assert.equal(v.total, Math.round((10_000 + 5000) * 1.2));
    assert.equal(v.total, Math.round((v.cash + v.crew + v.fronts + v.property) * v.crewMult));
  });
  test('the score stays finite at the very top', () => {
    const v = empireValue(st({ stash: Number.MAX_VALUE, crew: [member('lookout')] }));
    assert.ok(Number.isFinite(v.total));
  });
});

describe('economy knobs', () => {
  test('fronts are the idle backbone, not the whole economy', () => {
    assert.equal(FRONT_SCALING.incomeGrowth, 1.25);
    assert.equal(FRONT_SCALING.upgradeGrowth, 1.6);
    assert.equal(HIDEOUT.costGrowth, 2.3);
    // The biggest front at level 1 no longer out-earns a slot of the biggest job run around the clock.
    const media = FRONTS.find((f) => f.id === 'media');
    const fedPerHour = ((fed().pay[0] + fed().pay[1]) / 2) * rankPayoutMult(KINGPIN) / (fed().time / 3600);
    assert.ok(frontIncome(media, 1) < fedPerHour);
    function fed() { return OPS.find((o) => o.id === 'federal_reserve'); }
    // every front still pays for itself within a few days of income
    for (const f of FRONTS) assert.ok(f.cost / f.income < 100, `${f.id} payback ${f.cost / f.income} h`);
    assert.ok(hideoutInfo(20).nextCost < 1e12);
  });
});

// The engine is authoritative, but takes these numbers straight from the shared formulas: check the wiring.
describe('engine uses the shared rules', async () => {
  const E = await import('../server/game/engine.js');
  const { seededRandom } = await import('../server/game/rng.js');
  const fresh = (extra = {}) => Object.assign(E.createPlayerState({ name: 'Shared Test', avatar: { seed: 1, gender: 'm' }, now: T, rng: seededRandom(3) }).state, extra);

  test('starting a job consumes only the buffs that were applied', () => {
    const d = member('dealer');
    const s = fresh({ respect: rankThreshold(1), stash: 10_000, crew: [d], buffs: [buff('b1', 1, 'drugs'), buff('b2', 0.5, 'drugs'), buff('b3', 0.5)] });
    const { state, result } = E.startOp(s, T, seededRandom(1), { opId: 'corner', crewIds: [d.id] });
    assert.deepEqual(state.buffs.map((b) => b.id), ['b2', 'b3']);
    const pay = opPreview(s, OPS_BY_ID.corner, [d.id], T);
    assert.equal(result.run.payMax, pay.payMax);
  });

  test('a lay-low while a job is out cools at the normal rate', () => {
    const s = fresh({ heat: 60, layLowUntil: T + 10 * MIN, active: [{ runId: 'r9', opId: 'pickpocket', startedAt: T, endsAt: T + 30 * MIN, crew: [], cost: 0, risk: 0.05, botch: 0.05, payMin: 1, payMax: 2, respect: 1, heat: 1, jailSeconds: 20, seizeFrac: 0.1, arrestChance: 0.1 }] });
    const rate = empireModifiers({ ...s, layLowUntil: 0 }, T).heatDecayPerMin;
    const after = E.tick(s, T + 5 * MIN, seededRandom(1)).state;
    assert.ok(Math.abs(after.heat - (60 - rate * 5)) < 0.02, `heat ${after.heat}`);
    const home = E.tick({ ...s, active: [] }, T + 5 * MIN, seededRandom(1)).state;
    assert.ok(Math.abs(home.heat - (60 - rate * GAME.layLowDecayMult * 5)) < 0.02, `heat ${home.heat}`);
  });
});

// SEC-9: everything under shared/ is served to the browser, so the dialogue odds and effects must live server-side
// (server/game/story.js). Reported as a TODO until that move (a handoff from the shared fixer) has landed.
describe('client-served content', async () => {
  const { readFileSync, readdirSync, existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const shared = fileURLToPath(new URL('../shared/', import.meta.url));
  const moved = existsSync(fileURLToPath(new URL('../server/game/story.js', import.meta.url)));
  test('no file under shared/ carries event outcome odds or effects', { todo: !moved && 'pending: move EVENTS/OUTCOME_LINES to server/game/story.js' }, () => {
    for (const f of readdirSync(shared).filter((n) => n.endsWith('.js'))) {
      const src = readFileSync(shared + f, 'utf8');
      assert.doesNotMatch(src, /outcomes:\s*\[/, `${f} ships event outcomes`);
      assert.doesNotMatch(src, /export const (EVENTS|OUTCOME_LINES)\b/, `${f} exports server-only story data`);
    }
  });
});

describe('heat and bust risk (shared with the ops heat banner)', () => {
  test('heatRiskMult is ×0.5 cold, ×1 at 20, ×3 at 100, and opPreview uses it', async () => {
    const F = await import('../shared/formulas.js');
    assert.equal(F.heatRiskMult(0), 0.5);
    assert.equal(F.heatRiskMult(20), 1);
    assert.equal(F.heatRiskMult(100), 3);
    const op = OPS.find((o) => o.id === 'fence_pistols');
    const base = { respect: 0, heat: 0, crew: [], buffs: [], pattern: {}, upgrades: {}, payroll: {}, fronts: {}, hideout: 1, active: [] };
    const cold = F.opPreview({ ...base, heat: 20 }, op, [], 0).risk;
    const hot = F.opPreview({ ...base, heat: 60 }, op, [], 0).risk;
    assert.ok(Math.abs(hot / cold - F.heatRiskMult(60) / F.heatRiskMult(20)) < 1e-9, `${hot} / ${cold}`);
  });
});

describe('names in sentences', () => {
  test('roleCount uses irregular plurals and the singular for one', async () => {
    const { roleCount } = await import('../shared/formulas.js');
    assert.equal(roleCount('driver', 3), 'Wheelmen');
    assert.equal(roleCount('triggerman', 2), 'Triggermen');
    assert.equal(roleCount('muscle', 4), 'Muscle');
    assert.equal(roleCount('lookout', 2), 'Lookouts');
    assert.equal(roleCount('driver', 1), 'Wheelman');
  });
  test('theHideout drops the article for numbered Fortress levels', async () => {
    const { theHideout } = await import('../shared/formulas.js');
    assert.equal(theHideout(hideoutInfo(4).name), 'the Warehouse');
    assert.equal(theHideout(hideoutInfo(HIDEOUT.names.length + 3).name), 'Fortress III');
  });
  test('endSentence never doubles a period', async () => {
    const { endSentence } = await import('../shared/format.js');
    assert.equal(endSentence('Construction Co.'), 'Construction Co.');
    assert.equal(endSentence('the Pizzeria'), 'the Pizzeria.');
    assert.ok(FRONTS.some((f) => f.name.endsWith('.')), 'a front name still ends in a period, so the helper matters');
  });
});

describe('the phone (burner gate)', () => {
  test('hasPhone is true from the first burner on, and tolerant of missing data', () => {
    assert.equal(hasPhone(st()), false);
    assert.equal(hasPhone(st({ upgrades: { burners: 0 } })), false);
    assert.equal(hasPhone(st({ upgrades: { burners: 1 } })), true);
    assert.equal(hasPhone(st({ upgrades: { burners: 5 } })), true);
    assert.equal(hasPhone(null), false);
    assert.equal(hasPhone({}), false);
  });

  test('the first burner is the $600 the docs promise, reachable from the starting cash', () => {
    assert.equal(UPGRADES.burners.rank, 0, 'a Street Rat can buy it');
    assert.equal(upgradeCost('burners', 0), 600);
    assert.ok(GAME.startCash < 600, 'the first burner is a goal, not a gift');
  });

  test('street and job rackets split the categories with nothing lost', () => {
    assert.deepEqual(STREET_CATS, ['street']);
    assert.deepEqual([...STREET_CATS, ...JOB_CATS].sort(), CATEGORIES.map((c) => c.id).sort());
    assert.ok(!JOB_CATS.includes('street'));
    for (const op of OPS) if (op.cat !== 'street') assert.ok(op.rank >= phoneAppRank('jobs'), op.id);
  });

  test('phoneAppRank: the lowest rank that opens anything inside the app', () => {
    const lowest = (list) => Math.min(...list.map((x) => x.rank || 0));
    assert.equal(phoneAppRank('jobs'), lowest(OPS.filter((o) => o.cat !== 'street')));
    assert.equal(phoneAppRank('jobs'), 0, 'Jobs opens with the burner');
    assert.equal(phoneAppRank('fronts'), lowest(FRONTS));
    assert.equal(phoneAppRank('fronts'), 1);
    assert.equal(phoneAppRank('contacts'), lowest(Object.values(PAYROLL)));
    assert.equal(phoneAppRank('contacts'), 2);
    for (const id of ['crew', 'market', 'msgs', 'ledger', 'wire', 'settings', 'nope']) assert.equal(phoneAppRank(id), 0, id);
  });

  test('the phone hands out work the day it boots: a job outside the street that a Street Rat can run alone', () => {
    const first = OPS.filter((o) => o.cat !== 'street' && o.rank === 0);
    assert.ok(first.length >= 1, 'a rank-0 phone job');
    for (const o of first) {
      assert.deepEqual(o.crew, {}, `${o.id} needs no crew`);
      assert.ok(o.cost <= GAME.startCash, `${o.id} is affordable`);
    }
    // the other rackets still open by rank
    for (const cat of JOB_CATS) if (!first.some((o) => o.cat === cat)) assert.ok(Math.min(...OPS.filter((o) => o.cat === cat).map((o) => o.rank)) >= 1, cat);
  });

  test('validateOp: full slots have their own reason, after rank, jail and laying low (the cards show it calmly)', () => {
    // public/js/views/ops.js matches this text to draw "Your hands are full · free in 0:18" instead of a red reason.
    const op = OPS_BY_ID.pickpocket;
    const run = { runId: 'r1', opId: 'pickpocket', startedAt: T, endsAt: T + MIN, crew: [] };
    const busy = st({ stash: 1000, active: [run] });
    assert.match(validateOp(busy, op, [], T), /^All operation slots are busy/);
    assert.equal(validateOp(st({ stash: 1000 }), op, [], T), null);
    assert.equal(validateOp({ ...busy, jail: { until: T + MIN } }, op, [], T), 'You are in jail.');
    assert.equal(validateOp({ ...busy, layLowUntil: T + MIN }, op, [], T), 'You are laying low.');
    assert.match(validateOp(busy, OPS.find((o) => o.rank > 0), [], T), /^Requires rank/);
  });

  test('hasProgress: crew, a front, anybody on the payroll, or Runner and up', () => {
    assert.equal(hasProgress(st()), false);
    assert.equal(hasProgress(st({ stash: 1e9, heat: 80 })), false, 'money and heat alone are not a business');
    assert.equal(hasProgress(st({ crew: [member('lookout')] })), true);
    assert.equal(hasProgress(st({ fronts: { laundromat: { level: 1 } } })), true);
    assert.equal(hasProgress(st({ fronts: { laundromat: { level: 0 } } })), false);
    assert.equal(hasProgress(st({ payroll: { beat_cop: true } })), true);
    assert.equal(hasProgress(st({ payroll: { beat_cop: false } })), false);
    assert.equal(hasProgress(st({ respect: RANKS[1].respect - 1 })), false);
    assert.equal(hasProgress(st({ respect: RANKS[1].respect })), true);
  });
});
