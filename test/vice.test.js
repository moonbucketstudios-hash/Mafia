// The adults-only content: the Vice racket, the bloodier jobs, the new fronts, Odette Marchand's story arc, and the
// rules that keep every job on the existing balance curve and every icon in the sprite.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

import { CATEGORIES, OPS, FRONTS, ROLES, RANKS, UPGRADES, PAYROLL, HIDEOUT, LEGEND } from '../shared/data.js';
import { OPS_BY_ID, FRONTS_BY_ID, CATEGORIES_BY_ID, rankThreshold, validateOp } from '../shared/formulas.js';
import { NPCS } from '../shared/content.js';
import * as STORY from '../server/game/story.js';
import * as SHARED_CONTENT from '../shared/content.js';
import * as EV from '../server/game/events.js';
import * as E from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { formatMoney } from '../shared/format.js';
import { scripted, newState, member, T0 } from './helpers.js';

const CONTENT = { ...SHARED_CONTENT, ...STORY };
const VICE = OPS.filter((o) => o.cat === 'vice');
const BLOODY = ['kneecap', 'cement_shoes', 'corner_war', 'contract_hit'];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const netPerMin = (o) => ((o.pay[0] + o.pay[1]) / 2 - o.cost) / (o.time / 60);
const respectPerMin = (o) => o.respect / (o.time / 60);

after(() => EV.useEvents());

describe('the Vice racket', () => {
  test('is the sixth category, with an icon and a one-line description', () => {
    assert.deepEqual(CATEGORIES.map((c) => c.id), ['street', 'drugs', 'arms', 'rackets', 'heists', 'vice']);
    const v = CATEGORIES_BY_ID.vice;
    assert.ok(v.name && v.icon && v.desc && !v.desc.includes('\n'));
  });

  test('runs from Runner to Don, one rung at a time', () => {
    assert.ok(VICE.length >= 6 && VICE.length <= 8, `${VICE.length} vice jobs`);
    const ranks = VICE.map((o) => o.rank);
    assert.equal(Math.min(...ranks), 1, 'opens at Runner');
    assert.ok(Math.max(...ranks) >= 9, 'reaches the top families');
    assert.deepEqual([...ranks].sort((a, b) => a - b), ranks, 'listed in rank order');
    assert.equal(new Set(ranks).size, ranks.length, 'one vice job per rank');
  });

  test('every job can be started at its own rank with crew that rank can hire', () => {
    for (const op of OPS) {
      for (const role of Object.keys(op.crew)) {
        assert.ok(ROLES[role], `${op.id}: unknown role ${role}`);
        assert.ok(ROLES[role].rank <= op.rank, `${op.id} needs a ${role} before the rank can hire one`);
        assert.ok(!ROLES[role].onRetainer, `${op.id} needs a ${role}, who never works jobs`);
      }
      const crew = Object.entries(op.crew).flatMap(([r, n]) => Array.from({ length: n }, () => member(r)));
      const at = newState({ respect: rankThreshold(op.rank), stash: op.cost, crew, hideout: 9 });
      assert.equal(validateOp(at, op, crew.map((m) => m.id), T0), null, `${op.id} at ${RANKS[op.rank].title}`);
      if (op.rank > 0) {
        const below = newState({ respect: rankThreshold(op.rank - 1), stash: op.cost, crew, hideout: 9 });
        assert.match(validateOp(below, op, crew.map((m) => m.id), T0), /Requires rank/);
      }
    }
  });

  test('Muscle and Bookkeepers earn their keep on vice jobs', () => {
    assert.ok(ROLES.muscle.effects.payout.vice > 0);
    assert.ok(ROLES.accountant.effects.payout.vice > 0);
    assert.match(ROLES.muscle.desc, /vice/);
  });
});

describe('balance: new jobs sit on the existing curve', () => {
  // For every rank with several jobs: each job's net $/min and respect/min stay within a factor of 2.5 of the rank's
  // median, so no new job (vice, bloody or otherwise) becomes the obvious best or a trap.
  const byRank = Map.groupBy(OPS, (o) => o.rank);
  for (const [rank, ops] of byRank) {
    if (ops.length < 2) continue;
    test(`${RANKS[rank].title}: ${ops.map((o) => o.id).join(', ')}`, () => {
      const mPay = median(ops.map(netPerMin));
      const mRes = median(ops.map(respectPerMin));
      for (const o of ops) {
        const p = netPerMin(o) / mPay;
        const r = respectPerMin(o) / mRes;
        assert.ok(p >= 0.4 && p <= 2.5, `${o.id} pays ${p.toFixed(2)}× the rank median per minute`);
        assert.ok(r >= 0.4 && r <= 2.5, `${o.id} earns ${r.toFixed(2)}× the rank median respect per minute`);
      }
    });
  }

  test('no job is strictly better than another job of its rank', () => {
    // Better or equal on every axis the player trades (net $/min, respect/min, heat, risk, crew, stake) means the
    // other job is pointless. Every pair at a rank must trade something.
    const crewSize = (o) => Object.values(o.crew).reduce((a, b) => a + b, 0);
    for (const [, ops] of byRank) for (const a of ops) for (const b of ops) {
      if (a === b) continue;
      const dominates = netPerMin(a) >= netPerMin(b) && respectPerMin(a) >= respectPerMin(b) && a.heat <= b.heat &&
        a.risk <= b.risk && crewSize(a) <= crewSize(b) && a.cost <= b.cost;
      assert.ok(!dominates, `${a.id} is at least as good as ${b.id} on every axis`);
    }
  });

  test('risk, heat, time and crew stay in the ranges the rest of the game uses', () => {
    for (const o of [...VICE, ...BLOODY.map((id) => OPS_BY_ID[id])]) {
      assert.ok(o, 'job exists');
      assert.ok(o.risk >= 0.03 && o.risk <= 0.18, `${o.id} risk ${o.risk}`);
      assert.ok(o.heat >= 1 && o.heat <= 50, `${o.id} heat ${o.heat}`);
      assert.ok(o.pay[0] < o.pay[1] && o.cost < o.pay[0], `${o.id} pays more than it costs`);
      assert.ok(o.support >= 1 && o.support <= 3);
      assert.ok(o.desc.length <= 160, `${o.id} description fits a card (${o.desc.length})`);
    }
  });

  test('violence pays in respect and heat: bloody jobs run hotter than the quiet jobs of their rank', () => {
    for (const id of BLOODY) {
      const o = OPS_BY_ID[id];
      const peers = OPS.filter((p) => p.rank === o.rank && p.id !== id && !BLOODY.includes(p.id));
      assert.ok(o.heat >= Math.min(...peers.map((p) => p.heat)), `${id} is not the coolest job of its rank`);
    }
  });

  test('the new fronts follow the front curve (payback grows with rank, laundering shrinks)', () => {
    for (const id of ['motel', 'burlesque']) {
      const f = FRONTS_BY_ID[id];
      const peers = FRONTS.filter((p) => p.id !== id && Math.abs(p.rank - f.rank) <= 1);
      const payback = f.cost / f.income;
      assert.ok(payback >= Math.min(...peers.map((p) => p.cost / p.income)) && payback <= Math.max(...peers.map((p) => p.cost / p.income)), `${id} payback ${payback.toFixed(1)} h`);
      const ratio = f.launder / f.cost;
      assert.ok(ratio >= Math.min(...peers.map((p) => p.launder / p.cost)) && ratio <= Math.max(...peers.map((p) => p.launder / p.cost)), `${id} launder ratio ${ratio.toFixed(3)}`);
    }
    // Fronts stay listed in rank order (the Business screen and the next-unlocks panel read them in order).
    assert.deepEqual(FRONTS.map((f) => f.rank), [...FRONTS.map((f) => f.rank)].sort((a, b) => a - b));
  });
});

describe('icons', () => {
  const sprite = new Set(JSON.parse(readFileSync(new URL('../public/assets/icons.json', import.meta.url), 'utf8')));
  test('every icon the data names is in the built sprite (npm run build:icons)', () => {
    const used = [
      ...CATEGORIES.map((c) => c.icon), ...OPS.map((o) => o.icon), ...FRONTS.map((f) => f.icon),
      ...Object.values(ROLES).map((r) => r.icon), ...RANKS.map((r) => r.icon), LEGEND.icon, ...HIDEOUT.icons,
      ...Object.values(UPGRADES).map((u) => u.icon), ...Object.values(PAYROLL).map((p) => p.icon)
    ];
    for (const ic of used) assert.ok(sprite.has(ic), `icon "${ic}" missing from public/assets/icons.svg`);
    for (const ic of ['high-heel', 'lipstick', 'cement-shoes', 'broken-bone', 'chalk-outline-murder', 'blood', 'bloody-stash']) assert.ok(sprite.has(ic), ic);
  });
});

describe('outcome lines and The Wire', () => {
  function runOnce(opId, rng, extra = {}) {
    const op = OPS_BY_ID[opId];
    const crew = Object.entries(op.crew).flatMap(([r, n]) => Array.from({ length: n }, () => member(r)));
    const s = newState({ respect: rankThreshold(op.rank), stash: op.cost + 10, crew, hideout: 9, ...extra });
    const { state, result } = E.startOp(s, T0, seededRandom(1), { opId, crewIds: crew.map((m) => m.id) });
    return E.collectOp(state, result.run.endsAt, rng, { runId: result.run.runId });
  }

  test('a job with lines of its own uses them alongside its category', () => {
    const own = new Set(STORY.OUTCOME_LINES.success.kneecap);
    const allowed = new Set([...own, ...STORY.OUTCOME_LINES.success.street]);
    let ownSeen = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { result } = runOnce('kneecap', scripted([0.99, 0.99], seed));
      assert.equal(result.outcome.type, 'success');
      assert.ok(!/\{\w+\}/.test(result.outcome.line), result.outcome.line);
      const template = [...allowed].find((l) => new RegExp('^' + l.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '.+') + '$').test(result.outcome.line));
      assert.ok(template, `unexpected line: ${result.outcome.line}`);
      if (own.has(template)) ownSeen++;
    }
    assert.ok(ownSeen > 0, 'its own lines come up');
  });

  test('vice jobs have clean, sideways, busted and raid lines', () => {
    for (const type of ['success', 'botched', 'busted', 'raid']) assert.ok(STORY.OUTCOME_LINES[type].vice?.length >= 2, type);
    const busted = runOnce('cathouse', scripted([0]));
    assert.equal(busted.result.outcome.type, 'busted');
    assert.ok(busted.result.outcome.line.length > 0);
  });

  test('a clean vice or bloody job of note makes The Wire; small ones do not', () => {
    const posted = (opId) => runOnce(opId, scripted([0.99, 0.99])).posts.filter((p) => p.kind !== 'rank');
    const pimp = posted('pimp_war');
    assert.equal(pimp.length, 1);
    assert.equal(pimp[0].kind, 'vice');
    assert.match(pimp[0].text, /Test Boss/);
    const pier = posted('cement_shoes');
    assert.equal(pier[0].kind, 'blood');
    const hit = posted('contract_hit');
    assert.equal(hit[0].kind, 'heist');
    assert.match(hit[0].text, /witness/);
    assert.deepEqual(posted('avenue'), []);
    assert.deepEqual(posted('kneecap'), []);
  });

  test('violent jobs are flagged for the blood on the report, and every job that posts blood is one', () => {
    assert.deepEqual(OPS.filter((o) => o.violent).map((o) => o.id).sort(), ['cement_shoes', 'contract_hit', 'corner_war', 'kneecap', 'pimp_war']);
    for (const o of OPS) assert.ok(o.violent === undefined || o.violent === true, `${o.id}: violent is a flag`);
    for (const id of BLOODY) assert.ok(OPS_BY_ID[id].violent, `${id} draws blood`);
    for (const o of OPS) {
      const posts = runOnce(o.id, scripted([0.99, 0.99])).posts;
      if (posts.some((p) => p.kind === 'blood')) assert.ok(o.violent, `${o.id} posts blood on the Wire but is not violent`);
    }
  });

  test('The Wire has a label and an icon for vice and blood posts', () => {
    const src = readFileSync(new URL('../public/js/views/common.js', import.meta.url), 'utf8');
    const sprite = new Set(JSON.parse(readFileSync(new URL('../public/assets/icons.json', import.meta.url), 'utf8')));
    for (const table of ['WIRE_ICONS', 'WIRE_LABEL']) {
      const line = src.split('\n').find((l) => l.startsWith(`const ${table} =`));
      assert.ok(line, table);
      for (const kind of ['vice', 'blood']) assert.match(line, new RegExp(`\\b${kind}: '[^']+'`), `${table}.${kind}`);
      if (table === 'WIRE_ICONS') for (const [, ic] of line.matchAll(/: '([^']+)'/g)) assert.ok(sprite.has(ic), `wire icon ${ic}`);
    }
  });

  test('buying the motel or the burlesque club posts its own line, any rank', () => {
    for (const id of ['motel', 'burlesque']) {
      const f = FRONTS_BY_ID[id];
      const { posts } = E.buyFront(newState({ respect: rankThreshold(f.rank), stash: f.cost }), T0, seededRandom(1), { frontId: id });
      assert.equal(posts.length, 1);
      assert.equal(posts[0].kind, 'front');
      assert.match(posts[0].text, /^.*Test Boss.*$/);
      assert.ok(!posts[0].text.includes('{'));
    }
  });
});

describe(`Odette Marchand's arc (story flags)`, () => {
  const def = (id) => CONTENT.EVENTS.find((e) => e.id === id);
  const stage = (extra = {}) => newState({
    respect: rankThreshold(7), heat: 30, stash: 1e12,
    crew: [member('muscle'), member('muscle'), member('accountant'), member('triggerman'), member('driver'), member('lookout')],
    ...extra
  });

  test('the madam is a story character with a title', () => {
    assert.ok(NPCS.madam.name && NPCS.madam.title && NPCS.madam.blurb);
    assert.ok(CONTENT.EVENTS.filter((e) => e.npc === 'madam').length >= 3);
  });

  test('offer → book → fire, each beat once, and a betrayal ends it', () => {
    EV.useEvents();
    const s = stage();
    assert.equal(EV.isEligible(def('lantern_house'), s, T0), true);
    assert.equal(EV.isEligible(def('odettes_book'), s, T0), false, 'no follow-up before the deal');
    const offered = E.devEvent(s, T0, seededRandom(1), { eventId: 'lantern_house' }).state;
    const dealt = E.chooseEvent(offered, T0, seededRandom(1), { optionId: 'partner' }).state;
    assert.deepEqual(dealt.storyFlags, ['madam_partner']);
    assert.equal(EV.isEligible(def('lantern_house'), dealt, T0), false, 'she does not ask twice');
    assert.equal(EV.isEligible(def('odettes_book'), dealt, T0), true);
    assert.equal(EV.isEligible(def('lantern_fire'), dealt, T0), false);

    const book = E.devEvent(dealt, T0, seededRandom(1), { eventId: 'odettes_book' }).state;
    const burned = E.chooseEvent(book, T0, seededRandom(1), { optionId: 'burn' }).state;
    assert.equal(EV.isEligible(def('odettes_book'), burned, T0), false, 'one-shot');
    assert.equal(EV.isEligible(def('lantern_fire'), burned, T0), true);
    const fire = E.devEvent(burned, T0, seededRandom(1), { eventId: 'lantern_fire' }).state;
    const rebuilt = E.chooseEvent(fire, T0, seededRandom(1), { optionId: 'rebuild' }).state;
    assert.equal(EV.isEligible(def('lantern_fire'), rebuilt, T0), false);

    const sold = E.chooseEvent(book, T0, seededRandom(1), { optionId: 'sell' }).state;
    assert.ok(sold.storyFlags.includes('madam_betrayed'));
    assert.equal(EV.isEligible(def('lantern_fire'), sold, T0), false, 'no war for a partner who sold her out');
    assert.equal(EV.isEligible(def('lantern_house'), sold, T0), false);
  });

  test('pushing her too hard at the first meeting closes the arc', () => {
    const s = E.devEvent(stage(), T0, seededRandom(1), { eventId: 'lantern_house' }).state;
    const shown = E.chooseEvent(s, T0, scripted([0.99]), { optionId: 'squeeze' }).state;
    assert.deepEqual(shown.storyFlags, ['madam_spurned']);
    for (const id of ['lantern_house', 'odettes_book', 'lantern_fire']) assert.equal(EV.isEligible(def(id), shown, T0), false, id);
    const half = E.chooseEvent(s, T0, scripted([0]), { optionId: 'squeeze' }).state;
    assert.deepEqual(half.storyFlags, ['madam_partner'], 'a lucky squeeze still makes her a partner');
  });

  test('flags stay on the server: the view never shows them, and choosing one adds no visible effect', () => {
    const s = E.devEvent(stage(), T0, seededRandom(1), { eventId: 'lantern_house' }).state;
    const { state, result } = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'pass' });
    assert.deepEqual(result.effects, []);
    const dealt = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'partner' });
    assert.equal(buildView(dealt.state, T0).state.storyFlags, undefined);
    assert.ok(!JSON.stringify(dealt.result).includes('madam_partner'));
    assert.deepEqual(state.storyFlags, []);
  });

  test('front-bound events need the front', () => {
    const room = def('room_fourteen');
    const crew = [member('muscle'), member('driver')];
    assert.equal(EV.isEligible(room, newState({ respect: rankThreshold(3), crew }), T0), false);
    assert.equal(EV.isEligible(room, newState({ respect: rankThreshold(3), crew, fronts: { motel: { level: 1, invested: 1 } } }), T0), true);
  });

  test('old saves without story flags load cleanly', () => {
    const s = stage();
    delete s.storyFlags;
    const { state } = E.tick(s, T0 + 1000, seededRandom(1));
    assert.deepEqual(state.storyFlags, []);
  });

  test('the validator catches flags nobody sets, bad flag names and unknown fronts', () => {
    const bad = [{
      id: 'x', npc: 'madam', weight: 1, minRank: 0, when: { flag: 'never_set', noFlag: 'Bad Name', front: 'moon_base' }, title: 't', text: 't',
      options: [{ id: 'a', label: 'a', outcomes: [{ chance: 1, text: 'z', effects: { flag: ['ok_flag', 7] } }] }]
    }];
    const joined = EV.listContentErrors({ ...CONTENT, EVENTS: bad }).join('\n');
    assert.match(joined, /reads flag "never_set", which no outcome ever sets/);
    assert.match(joined, /when.noFlag must be a flag name/);
    assert.match(joined, /unknown front "moon_base"/);
    assert.match(joined, /effect flag must be a flag name/);
    assert.match(EV.listContentErrors({ ...CONTENT, OUTCOME_LINES: { ...CONTENT.OUTCOME_LINES, success: { ...CONTENT.OUTCOME_LINES.success, nope: ['x'] } } }).join('\n'), /unknown category "nope"/);
  });
});

describe('Roxie on Pell Avenue (the flash scene)', () => {
  const def = () => CONTENT.EVENTS.find((e) => e.id === 'pell_avenue_flash');
  const runner = (extra = {}) => newState({ respect: rankThreshold(1), stash: 5000, heat: 10, ...extra });

  test('a street character of her own, met from Runner on', () => {
    assert.ok(NPCS.roxie.name && NPCS.roxie.title && NPCS.roxie.blurb);
    const e = def();
    assert.equal(e.npc, 'roxie');
    assert.equal(e.minRank, 1);
    assert.match(e.text, /Pell Avenue|this avenue/);
    assert.match(e.text, /fifteen years/i);
    assert.equal(EV.isEligible(e, newState({ respect: rankThreshold(1) - 1 }), T0), false, 'not for a Street Rat');
    assert.equal(EV.isEligible(e, runner(), T0), true, 'a Runner with no crew');
    assert.equal(EV.isEligible(e, newState({ respect: rankThreshold(9) }), T0), true, 'still around at the top');
    assert.ok(!e.when, 'no story flags: never part of an arc');
  });

  test('she introduces herself on the first collect at Runner, then only by chance', () => {
    const collectOnce = (s0, at, rng) => {
      const { state, result } = E.startOp(s0, at, seededRandom(3), { opId: 'pickpocket', crewIds: [] });
      return E.collectOp(state, result.run.endsAt, rng, { runId: result.run.runId });
    };
    // A Street Rat never meets her, however lucky the roll.
    const rat = collectOnce(newState({ stash: 500, nextEventAt: 0 }), T0, scripted(Array(16).fill(0.99)));
    assert.notEqual(rat.state.event?.id, 'pell_avenue_flash');
    assert.ok(!rat.state.flags.metRoxie);
    // A Runner meets her on the first collect even when the event roll would have said no.
    const first = collectOnce(runner({ nextEventAt: 0 }), T0, scripted(Array(16).fill(0.99)));
    assert.equal(first.state.event?.id, 'pell_avenue_flash');
    assert.equal(first.state.flags.metRoxie, true);
    // Once met, a failed roll means no visit (she is back in the random pool with her long cooldown).
    const met = runner({ nextEventAt: 0 });
    met.flags = { ...met.flags, metRoxie: true };
    const later = collectOnce(met, T0, scripted(Array(16).fill(0.99)));
    assert.equal(later.state.event, null);
  });

  test('from Runner a boss can go and find her on Pell Avenue; she is back half an hour after each visit', () => {
    const MIN = 60_000;
    const refuses = (fn, re) => assert.throws(fn, (e) => e.name === 'GameError' && re.test(e.message));
    refuses(() => E.visitRoxie(newState({ stash: 500 }), T0, seededRandom(1)), /Come back a Runner/);
    refuses(() => E.visitRoxie(runner({ jail: { since: T0, until: T0 + MIN, bail: 100, reason: 'x' } }), T0, seededRandom(1)), /County/);
    const first = E.visitRoxie(runner(), T0, seededRandom(1));
    assert.deepEqual(first.result, { visit: 'roxie' });
    assert.equal(first.state.event.id, 'pell_avenue_flash');
    assert.equal(first.state.flags.metRoxie, true);
    assert.equal(first.state.roxieAt, T0 + E.ROXIE_VISIT_MINUTES * MIN);
    refuses(() => E.visitRoxie(first.state, T0 + MIN, seededRandom(1)), /Somebody is already waiting/);
    const waved = E.chooseEvent(first.state, T0 + MIN, seededRandom(1), { optionId: 'wave' }).state;
    refuses(() => E.visitRoxie(waved, T0 + 2 * MIN, seededRandom(1)), /off the avenue\. Back in/);
    // Half an hour on she is back, even though her chance visits are still on their six-hour cooldown.
    const again = E.visitRoxie(waved, T0 + E.ROXIE_VISIT_MINUTES * MIN, seededRandom(1));
    assert.equal(again.state.event.id, 'pell_avenue_flash');
    assert.ok(again.state.eventCooldowns.pell_avenue_flash > T0 + E.ROXIE_VISIT_MINUTES * MIN);
    // The client gets the time she is back (the Street's countdown); the chance cooldowns stay server-side.
    const view = buildView(again.state, T0 + E.ROXIE_VISIT_MINUTES * MIN);
    assert.equal(view.state.roxieAt, again.state.roxieAt);
    assert.equal(view.state.eventCooldowns, undefined);
  });

  test('sending her away is free; the look costs a cheap street job, scales with rank and plays the scene', () => {
    const shown = E.devEvent(runner(), T0, seededRandom(1), { eventId: 'pell_avenue_flash' });
    shown.view = buildView(shown.state, T0);
    assert.equal(shown.view.event.options[0].id, 'wave');
    assert.equal(shown.view.event.options[0].cost, 0);
    const look = shown.view.event.options[1];
    assert.equal(look.id, 'flash');
    assert.equal(look.cost, def().options[1].cost * 2, 'Runner pays base × 2');
    assert.ok(look.cost <= OPS_BY_ID.pickpocket.pay[1] * 2, 'about one cheap street job');
    assert.ok(shown.view.event.text.includes(formatMoney(look.cost)), '{amount} is her price');
    assert.equal(JSON.stringify(shown.view).includes('scene'), false, 'the scene is not announced in the view');

    const waved = E.chooseEvent(shown.state, T0, seededRandom(1), { optionId: 'wave' });
    assert.deepEqual(waved.result.effects, []);
    assert.equal(waved.result.scene, undefined);
    assert.equal(waved.state.stash, shown.state.stash);

    const paid = E.chooseEvent(shown.state, T0, seededRandom(1), { optionId: 'flash' });
    assert.equal(paid.result.scene, 'flash');
    assert.equal(paid.state.stash, shown.state.stash - look.cost);
    assert.equal(paid.state.heat, shown.state.heat, 'no heat');
    assert.ok(paid.state.respect - shown.state.respect <= 1, 'next to no respect');
    assert.ok(paid.result.text.length > 0 && paid.result.text.length <= 160, 'a short closing line');

    const boss = E.devEvent(newState({ respect: rankThreshold(8), stash: 1e9 }), T0, seededRandom(1), { eventId: 'pell_avenue_flash' });
    assert.equal(buildView(boss.state, T0).event.options[1].cost, def().options[1].cost * 2 ** 8);
  });

  test('repeatable, with a long cooldown that stays on the server', () => {
    const e = def();
    assert.ok(e.cooldown >= 180, `cooldown ${e.cooldown} min`);
    EV.useEvents([e]);
    try {
      const s = runner();
      assert.ok(EV.spawnEvent(s, T0, seededRandom(1)));
      assert.equal(s.eventCooldowns.pell_avenue_flash, T0 + e.cooldown * 60_000);
      s.event = null;
      assert.equal(EV.spawnEvent(s, T0 + 60_000, seededRandom(1)), null, 'not again a minute later');
      assert.equal(EV.isEligible(e, s, T0 + e.cooldown * 60_000 - 1), false);
      assert.equal(EV.isEligible(e, s, T0 + e.cooldown * 60_000), true, 'back once the cooldown has passed');
      assert.equal(buildView(s, T0).state.eventCooldowns, undefined, 'the view never shows cooldowns');
      // the dev endpoint can always call her (the scene is reachable for testing)
      const again = E.devEvent(s, T0 + 60_000, seededRandom(1), { eventId: 'pell_avenue_flash' });
      assert.equal(again.state.event.id, 'pell_avenue_flash');
      // expired cooldowns are dropped; old saves without the field load cleanly
      const later = E.tick(s, T0 + e.cooldown * 60_000 + 1000, seededRandom(1)).state;
      assert.deepEqual(later.eventCooldowns, {});
      const old = runner();
      delete old.eventCooldowns;
      assert.deepEqual(E.tick(old, T0 + 1000, seededRandom(1)).state.eventCooldowns, {});
    } finally {
      EV.useEvents();
    }
  });

  test('the validator knows scenes and cooldowns', () => {
    const bad = [{
      id: 'x', npc: 'roxie', weight: 1, minRank: 0, cooldown: -5, title: 't', text: 't',
      options: [{ id: 'a', label: 'a', scene: 'striptease', outcomes: [{ chance: 1, text: 'z' }] }]
    }];
    const joined = EV.listContentErrors({ ...CONTENT, EVENTS: bad }).join('\n');
    assert.match(joined, /cooldown must be a positive number/);
    assert.match(joined, /unknown scene "striptease"/);
    assert.deepEqual(EV.SCENES, ['flash']);
  });

  test("the owner's video: configured files exist, and the drawn scene stays the fallback", async () => {
    const { FLASH } = await import('../public/js/flash-config.js');
    const pub = (p) => new URL('../public' + p, import.meta.url);
    for (const key of ['video', 'poster', 'videoWide']) {
      if (FLASH[key]) assert.ok(existsSync(pub(FLASH[key])), `${key} ${FLASH[key]} is in public/`);
    }
    if (FLASH.video) assert.match(FLASH.video, /^\/assets\/art\/[\w-]+\.(mp4|webm)$/);
    const art = readFileSync(new URL('../public/js/flash.js', import.meta.url), 'utf8');
    assert.match(art, /export async function playFlash/);
    assert.match(art, /if \(src\) \{\s*const \{ v, failed \} = await playVideo\(src\);\s*if \(!failed\) return v;\s*\}\s*return playDrawn\(opts\);/,
      'no video file, or one that fails before it starts → the drawn scene');
    assert.match(art, /addEventListener\('error', fail\)/, 'a broken file closes instead of trapping the player');
    assert.match(art, /const fail = \(\) => \{ if \(!started\) failed = true; end\(\); \}/, 'a failure before the first frame hands over to the drawing');
    assert.match(art, /setTimeout\(\(\) => \{ if \(video\.paused \|\| video\.readyState < 2\) fail\(\); \}, 8000\)/, 'a video that never starts does too');
    assert.match(art, /video\.muted = !prefs\.on/, 'sound only when the music is on');
  });

  test('the censor is one owner switch and the owner image slot sits in one place', () => {
    const cfg = readFileSync(new URL('../public/js/flash-config.js', import.meta.url), 'utf8');
    assert.match(cfg, /censor:\s*(true|false),/);
    assert.match(cfg, /revealImage:\s*'\/assets\/art\/flash-reveal\.webp'/);
    const art = readFileSync(new URL('../public/js/flash.js', import.meta.url), 'utf8');
    assert.match(art, /id="flash-reveal" data-layer="reveal"/);
    assert.match(art, /id="flash-censor"/);
    assert.match(art, /PAID IN FULL/);
    assert.doesNotMatch(art, /\son[a-z]+="/, 'no inline handlers (CSP)');
  });

  test("the drawn scene's options never shadow a helper its body calls (the owner's reveal image swap)", () => {
    const art = readFileSync(new URL('../public/js/flash.js', import.meta.url), 'utf8');
    const helpers = new Set([...art.matchAll(/^(?:const|function|let)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
    const sig = art.match(/function playDrawn\(\{([^}]*)\}/);
    assert.ok(sig, 'playDrawn (the drawn scene behind playFlash) takes an options object');
    // the local names bound by the destructuring: "a = x" binds a, "a: b = x" binds b
    const locals = sig[1].split(',').map((p) => p.split('=')[0].trim()).map((p) => (p.includes(':') ? p.split(':')[1] : p).trim()).filter(Boolean);
    const body = art.slice(sig.index);
    for (const name of locals) {
      if (!helpers.has(name)) continue;
      assert.doesNotMatch(body, new RegExp(`\\b${name}\\(`), `"${name}" is both an option and a helper called in playDrawn`);
    }
    assert.match(body, /layer\.innerHTML = revealImageTag\(src\)/, 'the swap draws the <image> through the helper');
  });
});

describe('the age gate', () => {
  const src = readFileSync(new URL('../public/js/agegate.js', import.meta.url), 'utf8');
  const title = readFileSync(new URL('../public/js/title.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  test('the title screen asks before anyone can sign up, and remembers the answer', () => {
    assert.match(title, /if \(!ageConfirmed\(\)\) askAge\(app\)/);
    assert.match(src, /Adults only\./);
    assert.match(src, /RED LEDGER contains blood, vice and adult language\./);
    assert.match(src, /I'm 18 or older/);
    assert.match(src, /data-age="no">Leave</);
    assert.match(src, /'rl\.age18'/);
    assert.match(src, /about:blank/);
    assert.doesNotMatch(src, /\son[a-z]+="/, 'no inline handlers (CSP)');
  });

  test('a browser that is still signed in is asked too, before the game mounts', () => {
    const enter = main.slice(main.indexOf('async function enterGame('));
    const ask = enter.indexOf('await requireAge(app)');
    assert.ok(ask > 0, 'enterGame waits for the age gate');
    assert.ok(ask < enter.indexOf('mountShell(app)'), 'before the shell is mounted');
    assert.ok(ask < enter.indexOf("get('/state'"), 'before any game state is fetched');
  });
});

describe('content lines (18+)', () => {
  // Cheap tripwires for the agreed lines; the real review is a human reading the text.
  const texts = () => {
    const out = [];
    for (const e of CONTENT.EVENTS) {
      out.push(e.title, e.text);
      for (const o of e.options) {
        out.push(o.label, o.hint || '');
        for (const r of o.outcomes) out.push(r.text, r.effects?.news || '', r.effects?.buff?.label || '');
      }
    }
    for (const table of Object.values(CONTENT.OUTCOME_LINES)) for (const lines of Object.values(table)) out.push(...lines);
    for (const o of OPS) out.push(o.name, o.desc);
    for (const f of FRONTS) out.push(f.name, f.desc, f.news || '');
    for (const c of CATEGORIES) out.push(c.name, c.desc);
    for (const n of Object.values(NPCS)) out.push(n.name, n.title, n.blurb);
    for (const t of SHARED_CONTENT.CONSIGLIERE_TIPS) out.push(t.text);
    out.push(...SHARED_CONTENT.TITLE_QUOTES);
    return out.join('\n');
  };

  test('no minors, no sexual violence, no trafficking as a player action', () => {
    const all = texts();
    for (const re of [/\b(teen|teenage|underage|minor|schoolgirl|child bride|jailbait|virgin)s?\b/i, /\brap(e|ed|ist)\b/i, /\bmolest/i, /\btraffick/i, /\bnaked|\bnude\b|\bnudity/i]) {
      assert.doesNotMatch(all, re);
    }
    // The adults in the vice trade are women and men, never "girls".
    assert.doesNotMatch(all, /\bgirl(s|ish)?\b/i);
  });

  test('no slurs, including the old ethnic ones hiding in crime slang', () => {
    // "welsh/welsher" (debt-dodger), "paddy wagon", "gyp": say deadbeat, police wagon, cheat.
    assert.doesNotMatch(texts(), /\bwelsh(er|ed|ing)?\b|\bpaddy\b|\bgyp(ped|py)?\b/i);
  });

  test('every line fits the dialogue panel and the outcome stamp', () => {
    // Budgets measured on the original writing; the new scenes must not make the panel scroll.
    for (const e of CONTENT.EVENTS) {
      assert.ok(e.text.length <= 255, `${e.id}: text is ${e.text.length} chars`);
      for (const o of e.options) {
        assert.ok(o.label.length <= 40, `${e.id}.${o.id}: label is ${o.label.length} chars`);
        for (const r of o.outcomes) assert.ok(r.text.length <= 160, `${e.id}.${o.id}: outcome is ${r.text.length} chars`);
      }
    }
    for (const [type, table] of Object.entries(CONTENT.OUTCOME_LINES)) {
      for (const [key, lines] of Object.entries(table)) for (const l of lines) assert.ok(l.length <= 110, `${type}.${key}: "${l}"`);
    }
  });

  test('every vice job and new event stays inside the categories the validator knows', () => {
    assert.deepEqual(EV.listContentErrors(), []);
    for (const e of CONTENT.EVENTS) for (const o of e.options) for (const r of o.outcomes) {
      if (r.effects?.buff?.cat) assert.ok(CATEGORIES_BY_ID[r.effects.buff.cat], `${e.id}: buff category`);
    }
  });
});
