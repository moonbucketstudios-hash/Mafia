// The adults-only content: the Nightlife racket (id 'vice'), the bloodier jobs, the new fronts, Odette Marchand's story arc, and the
// rules that keep every job on the existing balance curve and every icon in the sprite.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { CATEGORIES, OPS, FRONTS, ROLES, RANKS, UPGRADES, PAYROLL, HIDEOUT, LEGEND, VICE_RESPECT } from '../shared/data.js';
import {
  OPS_BY_ID, FRONTS_BY_ID, CATEGORIES_BY_ID, rankThreshold, validateOp, viceOpen, roxieReady, VICE_FLAG, VICE_LOCKED
} from '../shared/formulas.js';
import { NPCS } from '../shared/content.js';
import * as DATA from '../shared/data.js';
import * as STORY from '../server/game/story.js';
import * as SHARED_CONTENT from '../shared/content.js';
import * as EV from '../server/game/events.js';
import * as E from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { formatMoney } from '../shared/format.js';
import { scripted, newState, member, T0, HOUR } from './helpers.js';

const CONTENT = { ...SHARED_CONTENT, ...STORY };
const VICE = OPS.filter((o) => o.cat === 'vice');
const BLOODY = ['kneecap', 'cement_shoes', 'corner_war', 'contract_hit'];
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const netPerMin = (o) => ((o.pay[0] + o.pay[1]) / 2 - o.cost) / (o.time / 60);
const respectPerMin = (o) => o.respect / (o.time / 60);

after(() => EV.useEvents());

describe('the Nightlife racket (id vice)', () => {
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
      // Vice jobs also need Roxie's word (the story flag); without it they are refused at any rank.
      const word = op.cat === 'vice' ? { storyFlags: [VICE_FLAG] } : {};
      const at = newState({ respect: rankThreshold(op.rank), stash: op.cost, crew, hideout: 9, ...word });
      assert.equal(validateOp(at, op, crew.map((m) => m.id), T0), null, `${op.id} at ${RANKS[op.rank].title}`);
      if (op.cat === 'vice') assert.equal(validateOp({ ...at, storyFlags: [] }, op, crew.map((m) => m.id), T0), VICE_LOCKED, op.id);
      if (op.rank > 0) {
        const below = newState({ respect: rankThreshold(op.rank - 1), stash: op.cost, crew, hideout: 9, ...word });
        assert.match(validateOp(below, op, crew.map((m) => m.id), T0), /Requires rank/);
      }
    }
  });

  test('Muscle and Bookkeepers earn their keep on vice jobs', () => {
    assert.ok(ROLES.muscle.effects.payout.vice > 0);
    assert.ok(ROLES.accountant.effects.payout.vice > 0);
    assert.match(ROLES.muscle.desc, /nightlife/);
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
    const s = newState({ respect: rankThreshold(op.rank), stash: op.cost + 10, crew, hideout: 9, ...(op.cat === 'vice' ? { storyFlags: [VICE_FLAG] } : {}), ...extra });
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
  // A boss in the trade: Roxie has given her word (no madam partners with anyone else).
  const stage = (extra = {}) => newState({
    respect: rankThreshold(7), heat: 30, stash: 1e12, storyFlags: [VICE_FLAG],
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
    assert.deepEqual(dealt.storyFlags, [VICE_FLAG, 'madam_partner']);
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
    assert.deepEqual(shown.storyFlags, [VICE_FLAG, 'madam_spurned']);
    for (const id of ['lantern_house', 'odettes_book', 'lantern_fire']) assert.equal(EV.isEligible(def(id), shown, T0), false, id);
    const half = E.chooseEvent(s, T0, scripted([0]), { optionId: 'squeeze' }).state;
    assert.deepEqual(half.storyFlags, [VICE_FLAG, 'madam_partner'], 'a lucky squeeze still makes her a partner');
  });

  test('flags stay on the server: the view never shows them, and choosing one adds no visible effect', () => {
    const s = E.devEvent(stage(), T0, seededRandom(1), { eventId: 'lantern_house' }).state;
    const { state, result } = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'pass' });
    assert.deepEqual(result.effects, []);
    const dealt = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'partner' });
    assert.equal(buildView(dealt.state, T0).state.storyFlags, undefined);
    assert.ok(!JSON.stringify(dealt.result).includes('madam_partner'));
    assert.deepEqual(state.storyFlags, [VICE_FLAG]);
  });

  test(`her arc needs Roxie's word: no madam partners with a boss outside the trade`, () => {
    const outside = stage({ storyFlags: [] });
    assert.equal(EV.isEligible(def('lantern_house'), outside, T0), false, 'no offer before the Nightlife racket is open');
    assert.equal(EV.isEligible(def('lantern_house'), stage(), T0), true);
    // every later beat asks for it too (a partner from before the rule who never got Roxie's word waits for it)
    assert.equal(EV.isEligible(def('odettes_book'), stage({ storyFlags: ['madam_partner'] }), T0), false);
    assert.equal(EV.isEligible(def('odettes_book'), stage({ storyFlags: [VICE_FLAG, 'madam_partner'] }), T0), true);
    assert.equal(EV.isEligible(def('lantern_fire'), stage({ storyFlags: ['madam_partner', 'odette_book'] }), T0), false);
    assert.equal(EV.isEligible(def('lantern_fire'), stage({ storyFlags: [VICE_FLAG, 'madam_partner', 'odette_book'] }), T0), true);
    // as do the scenes about the boss's own corners and house
    for (const id of ['pell_avenue_turf', 'thursday_nights']) {
      assert.equal(EV.isEligible(def(id), outside, T0), false, id);
      assert.equal(EV.isEligible(def(id), stage(), T0), true, id);
    }
    // and by chance she never turns up for an outsider
    for (let seed = 1; seed <= 60; seed++) {
      const inst = EV.spawnEvent(stage({ storyFlags: [] }), T0, seededRandom(seed));
      assert.ok(!inst || inst.npc !== 'madam', `seed ${seed}`);
    }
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

describe(`Roxie: the way into the Nightlife racket`, () => {
  const def = (id) => CONTENT.EVENTS.find((e) => e.id === id);
  const VISITS = ['roxie_tip', 'roxie_fine', 'roxie_warning'];
  const MIN = 60_000;
  const refuses = (fn, re) => assert.throws(fn, (e) => e.name === 'GameError' && re.test(e.message));
  const runner = (extra = {}) => newState({ respect: rankThreshold(1), stash: 50_000, heat: 10, ...extra });
  const ready = (extra = {}) => newState({ respect: VICE_RESPECT, stash: 50_000, heat: 10, ...extra });
  const open = (extra = {}) => ready({ storyFlags: [VICE_FLAG], ...extra });
  const collectOnce = (s0, rng) => {
    const { state, result } = E.startOp(s0, T0, seededRandom(3), { opId: 'pickpocket', crewIds: [] });
    return E.collectOp(state, result.run.endsAt, rng, { runId: result.run.runId });
  };
  const noLuck = () => scripted(Array(16).fill(0.99));

  test('the respect she wants is one named constant (Hustler today), and her events read it', () => {
    assert.equal(VICE_RESPECT, 250);
    assert.equal(VICE_RESPECT, RANKS[2].respect, 'Hustler');
    assert.equal(def('roxie_offer').when.respectMin, VICE_RESPECT);
    assert.equal(def('roxie_offer').when.noFlag, VICE_FLAG);
    for (const id of VISITS) assert.equal(def(id).when.flag, VICE_FLAG, id);
    assert.ok(NPCS.roxie.name && NPCS.roxie.title && /fifteen years/i.test(NPCS.roxie.blurb) && /docks/.test(NPCS.roxie.blurb));
    assert.deepEqual(CONTENT.EVENTS.filter((e) => e.npc === 'roxie').map((e) => e.id).sort(), ['roxie_offer', ...VISITS].sort());
    assert.equal(def('pell_avenue_flash'), undefined, 'the old encounter is gone');
  });

  test('vice jobs are refused without her word, below and above the threshold, and open with it', () => {
    const lookout = member('lookout');
    for (const respect of [rankThreshold(1), VICE_RESPECT - 1, VICE_RESPECT, rankThreshold(9)]) {
      const closed = newState({ respect, stash: 1e9, crew: [lookout], hideout: 9 });
      assert.equal(validateOp(closed, OPS_BY_ID.avenue, [lookout.id], T0), VICE_LOCKED, `${respect} respect`);
      refuses(() => E.startOp(closed, T0, seededRandom(1), { opId: 'avenue', crewIds: [lookout.id] }), /Roxie's word/);
      // a job above the boss's rank still names the rank first
      if (respect < rankThreshold(9)) assert.match(validateOp(closed, OPS_BY_ID.ivory_book, [], T0), /Requires rank/);
    }
    assert.match(VICE_LOCKED, /Roxie's word.*Pell Avenue.*250 respect/);
    // every other racket is untouched
    assert.equal(validateOp(runner(), OPS_BY_ID.pickpocket, [], T0), null);
    const opened = open({ crew: [lookout] });
    assert.equal(validateOp(opened, OPS_BY_ID.avenue, [lookout.id], T0), null);
    const run = E.startOp(opened, T0, seededRandom(1), { opId: 'avenue', crewIds: [lookout.id] });
    assert.equal(run.state.active.length, 1);
    // the browser gets the answer as flags.viceOpen (story flags stay on the server) and reaches the same verdict
    const closedView = buildView(ready({ crew: [lookout] }), T0).state;
    const openView = buildView(opened, T0).state;
    assert.equal(closedView.flags.viceOpen, false);
    assert.equal(openView.flags.viceOpen, true);
    assert.equal(openView.storyFlags, undefined);
    assert.equal(viceOpen(closedView), false);
    assert.equal(viceOpen(openView), true);
    assert.equal(validateOp(closedView, OPS_BY_ID.avenue, [lookout.id], T0), VICE_LOCKED);
    assert.equal(validateOp(openView, OPS_BY_ID.avenue, [lookout.id], T0), null);
    assert.equal(roxieReady(closedView), true);
    assert.equal(roxieReady(openView), false);
  });

  test('below the threshold she will not talk business: no offer on a collect, and Find Roxie is refused', () => {
    // (20 short: the street job collected here pays a little respect, and the collect that crosses the line brings her)
    const below = runner({ respect: VICE_RESPECT - 20, nextEventAt: 0 });
    assert.equal(EV.isEligible(def('roxie_offer'), { ...below, respect: VICE_RESPECT - 1 }, T0), false);
    assert.equal(roxieReady(below), false);
    const after = collectOnce(below, noLuck());
    assert.equal(after.state.event, null);
    assert.equal(after.state.flags.metRoxie, undefined);
    assert.throws(() => E.visitRoxie(below, T0, seededRandom(1)), (e) => e.name === 'GameError' && e.code === 'respect' && /with a nobody\. Come back with 250 respect\./.test(e.message));
    // by chance she never turns up for a nobody either
    for (let seed = 1; seed <= 40; seed++) {
      const s = runner({ respect: VICE_RESPECT - 1 });
      const inst = EV.spawnEvent(s, T0, seededRandom(seed));
      assert.ok(!inst || inst.npc !== 'roxie', `seed ${seed}: ${inst?.id}`);
    }
  });

  test('at the threshold her introduction comes on the next collect, and Find Roxie brings it too', () => {
    const first = collectOnce(ready({ nextEventAt: 0 }), noLuck());
    assert.equal(first.state.event?.id, 'roxie_offer', 'guaranteed, even when the event roll says no');
    assert.equal(first.state.flags.metRoxie, true);
    assert.equal(first.state.roxieAt, first.state.lastTick + E.ROXIE_VISIT_MINUTES * MIN);
    const v = buildView(first.state, first.state.lastTick).event;
    assert.equal(v.npc, 'roxie');
    assert.match(v.text, /Fifteen years on this avenue/);
    assert.match(v.text, /The women pick who's next/);
    assert.deepEqual(v.options.map((o) => [o.id, o.cost]), [['take', 0], ['no', 0]]);
    assert.equal(v.options[0].hint, 'Opens the Nightlife racket');

    const found = E.visitRoxie(ready(), T0, seededRandom(1));
    assert.deepEqual(found.result, { visit: 'roxie' });
    assert.equal(found.state.event.id, 'roxie_offer');
    assert.equal(found.state.flags.metRoxie, true);
    assert.equal(found.state.roxieAt, T0 + E.ROXIE_VISIT_MINUTES * MIN);
    refuses(() => E.visitRoxie(found.state, T0 + MIN, seededRandom(1)), /Somebody is already waiting/);
    refuses(() => E.visitRoxie(ready({ jail: { since: T0, until: T0 + MIN, bail: 100, reason: 'x' } }), T0, seededRandom(1)), /County/);
  });

  test('taking her word opens the racket: a flag, respect, the Wire and a promotion', () => {
    const shown = E.visitRoxie(ready({ crew: [member('lookout')] }), T0, seededRandom(1)).state;
    const before = shown.respect;
    const { state, result, posts } = E.chooseEvent(shown, T0 + MIN, seededRandom(1), { optionId: 'take' });
    assert.ok(state.storyFlags.includes(VICE_FLAG));
    assert.equal(viceOpen(state), true);
    assert.equal(state.respect - before, 30);
    assert.equal(result.unlock, 'vice');
    assert.deepEqual(result.effects, ['Respect +30', 'Nightlife racket open', 'Made The Wire']);
    const wire = posts.filter((p) => p.kind === 'vice');
    assert.equal(wire.length, 1);
    assert.match(wire[0].text, /Test Boss/);
    assert.match(wire[0].text, /Pell Avenue/);
    assert.match(state.log[0].text, /Roxie gave you her word/);
    assert.equal(state.log[0].kind, 'rank');
    assert.equal(buildView(state, T0 + MIN).state.flags.viceOpen, true);
    // the racket is open: a lookout can watch the avenue
    const m = state.crew[0];
    assert.equal(validateOp(state, OPS_BY_ID.avenue, [m.id], T0 + MIN), null);
    // she does not ask twice, and the next collect is an ordinary one
    assert.equal(EV.isEligible(def('roxie_offer'), state, T0 + 10 * 60 * MIN), false);
    // her word is for good: a later choice cannot announce it again
    const again = E.visitRoxie(state, T0 + 31 * MIN, seededRandom(1)).state;
    const free = buildView(again, T0 + 31 * MIN).event.options.find((o) => o.cost === 0).id;
    const later = E.chooseEvent(again, T0 + 31 * MIN, seededRandom(1), { optionId: free });
    assert.equal(later.result.unlock, undefined);
    assert.ok(!later.result.effects.includes('Nightlife racket open'));
  });

  test('saying no leaves the door open: she can be found again half an hour later', () => {
    const shown = E.visitRoxie(ready({ nextEventAt: 0 }), T0, seededRandom(1)).state;
    const { state, result, posts } = E.chooseEvent(shown, T0, seededRandom(1), { optionId: 'no' });
    assert.deepEqual(result.effects, []);
    assert.equal(result.unlock, undefined);
    assert.deepEqual(posts, []);
    assert.equal(viceOpen(state), false);
    refuses(() => E.visitRoxie(state, T0 + 2 * MIN, seededRandom(1)), /off the avenue\. Back in/);
    // not forced on every collect after that: she made her offer
    assert.equal(collectOnce(state, noLuck()).state.event, null);
    const back = E.visitRoxie(state, T0 + E.ROXIE_VISIT_MINUTES * MIN, seededRandom(1));
    assert.equal(back.state.event.id, 'roxie_offer', 'the offer, again');
    const took = E.chooseEvent(back.state, T0 + E.ROXIE_VISIT_MINUTES * MIN, seededRandom(1), { optionId: 'take' });
    assert.equal(viceOpen(took.state), true);
  });

  test('after her word, Find Roxie is a light, repeatable visit every half hour', () => {
    let s = open({ crew: [member('lookout'), member('muscle')], heat: 40 });
    const seen = [];
    let t = T0;
    for (let i = 0; i < 12; i++) {
      const v = E.visitRoxie(s, t, seededRandom(i + 1));
      const id = v.state.event.id;
      assert.ok(VISITS.includes(id), id);
      if (seen.length) assert.notEqual(id, seen.at(-1), 'never the same visit twice running');
      seen.push(id);
      refuses(() => E.visitRoxie(v.state, t, seededRandom(1)), /Somebody is already waiting/);
      const view = buildView(v.state, t).event;
      const free = view.options.find((o) => o.cost === 0);
      assert.ok(free, `${id} has a free way out`);
      s = E.chooseEvent(v.state, t, seededRandom(i + 1), { optionId: free.id }).state;
      refuses(() => E.visitRoxie(s, t + MIN, seededRandom(1)), /off the avenue/);
      t += E.ROXIE_VISIT_MINUTES * MIN;
    }
    assert.deepEqual([...new Set(seen)].sort(), [...VISITS].sort(), 'all three come round');
    // the dev tool brings her back at once
    const finished = E.devFinish(E.visitRoxie(open(), T0, seededRandom(1)).state, T0 + MIN, seededRandom(1)).state;
    assert.equal(finished.roxieAt, T0 + MIN);
  });

  test('her visits: a tip for the next vice job, a favor that buys respect and loyalty, a warning that cools heat', () => {
    const choose = (id, optionId, extra = {}) => {
      const s = E.devEvent(open({ crew: [member('lookout', { loyalty: 50 })], heat: 40, ...extra }), T0, seededRandom(1), { eventId: id }).state;
      return { before: s, ...E.chooseEvent(s, T0, scripted([0]), { optionId }) };
    };
    const tip = choose('roxie_tip', 'early');
    assert.equal(tip.state.buffs.at(-1).cat, 'vice');
    assert.equal(tip.state.buffs.at(-1).uses, 1);
    assert.ok(tip.state.stash < tip.before.stash, 'putting people out early costs a little');
    const fine = choose('roxie_fine', 'pay');
    assert.ok(fine.state.stash < fine.before.stash);
    assert.ok(fine.state.respect > fine.before.respect);
    assert.ok(fine.state.crew[0].loyalty > fine.before.crew[0].loyalty);
    const snub = choose('roxie_fine', 'no');
    assert.ok(snub.state.respect < snub.before.respect);
    const warned = choose('roxie_warning', 'dark');
    assert.ok(warned.state.heat < warned.before.heat);
    assert.equal(warned.state.stash, warned.before.stash, 'acting on it is free');
    for (const id of VISITS) {
      const e = def(id);
      assert.ok(e.options.length >= 2 && e.options.length <= 3, `${id}: two or three options`);
      assert.ok(e.cooldown >= 180, `${id}: rare by chance`);
    }
  });

  test('her lines keep the agreed content rules: nothing sexual, no ownership, the player is never the pimp', () => {
    const lines = [];
    for (const e of CONTENT.EVENTS.filter((x) => x.npc === 'roxie')) {
      lines.push(e.title, e.text);
      for (const o of e.options) {
        lines.push(o.label, o.hint || '');
        for (const r of o.outcomes) lines.push(r.text, r.effects?.buff?.label || '');
      }
    }
    const all = lines.join('\n');
    assert.doesNotMatch(all, /\b(yours|belongs?|belonging|property|owns|owned|owner|pimp|look under|coat open|three seconds|undress|naked|topless)\b/i);
    assert.match(all, /our rates/i, 'the women set the terms');
  });

  test('existing bosses: grandfathered once if they had the respect and had met her or worked vice', () => {
    const old = (extra = {}) => {
      const s = newState({ respect: VICE_RESPECT + 100, stash: 1000, ...extra });
      delete s.flags.viceChecked; // a save from before the rule
      return s;
    };
    const tick = (s) => E.tick(s, T0 + 1000, seededRandom(1)).state;
    // met Roxie (her old street encounter) with the respect: her word, silently
    const met = tick(old({ flags: { tutorialDone: true, phoneChecked: true, metRoxie: true } }));
    assert.equal(viceOpen(met), true);
    assert.equal(met.flags.viceGrandfathered, true);
    assert.equal(met.flags.viceChecked, true);
    // worked vice: a job on the clock, one the police remember, or one in the Log
    const lookout = member('lookout', { runId: 'r9' });
    const running = old({ crew: [lookout], active: [{ runId: 'r9', opId: 'avenue', startedAt: T0 - MIN, endsAt: T0 + 60 * MIN, crew: [lookout.id], cost: 0, risk: 0.05, botch: 0.05, payMin: 500, payMax: 800, respect: 10, heat: 4, jailSeconds: 30, seizeFrac: 0.1, arrestChance: 0.2 }] });
    assert.equal(viceOpen(tick(running)), true);
    assert.equal(viceOpen(tick(old({ pattern: { cathouse: { n: 1, t: T0 } } }))), true);
    assert.equal(viceOpen(tick(old({ log: [{ t: T0 - HOUR, kind: 'op', text: 'Watch Pell Avenue: clean job. +$700, respect +10.' }] }))), true);
    assert.equal(viceOpen(tick(old({ log: [{ t: T0 - HOUR, kind: 'bust', text: 'Busted on Run a Cathouse Night. $0 seized, 1m in County.' }] }))), true);
    // the respect without any sign of the trade: through Roxie
    const stranger = tick(old());
    assert.equal(viceOpen(stranger), false);
    assert.equal(stranger.flags.viceGrandfathered, undefined);
    assert.equal(collectOnce({ ...stranger, nextEventAt: 0 }, noLuck()).state.event?.id, 'roxie_offer');
    // met her, but below the threshold: through Roxie, and her offer still comes when they are ready
    const small = tick(old({ respect: VICE_RESPECT - 10, flags: { tutorialDone: true, phoneChecked: true, metRoxie: true } }));
    assert.equal(viceOpen(small), false);
    assert.equal(small.flags.metRoxie, false);
    const grown = E.devGrant(small, T0 + 2000, seededRandom(1), { respect: 20 }).state;
    assert.equal(collectOnce({ ...grown, nextEventAt: 0 }, noLuck()).state.event?.id, 'roxie_offer');
    // a vice job already running below the threshold still finishes and pays
    const smallRun = tick(old({ respect: VICE_RESPECT - 10, crew: [member('lookout', { runId: 'r9' })], active: [{ ...running.active[0], crew: [] }] }));
    assert.equal(viceOpen(smallRun), false);
    const paid = E.collectOp(smallRun, T0 + 61 * MIN, scripted([0.99, 0.99]), { runId: 'r9' });
    assert.equal(paid.result.outcome.type, 'success');
    assert.ok(paid.result.outcome.payout > 0);
    // looked at once: a boss checked below the line is not grandfathered later, and a new boss never is
    const later = E.devGrant(stranger, T0 + 2000, seededRandom(1), { respect: 1000 }).state;
    assert.equal(viceOpen(tick({ ...later, flags: { ...later.flags, metRoxie: true } })), false);
    const fresh = newState({ respect: VICE_RESPECT, pattern: { avenue: { n: 1, t: T0 } } });
    assert.equal(fresh.flags.viceChecked, true);
    assert.equal(viceOpen(tick(fresh)), false);
  });

  test('a chance meeting with her is rare: a long cooldown that stays on the server', () => {
    const e = def('roxie_tip');
    EV.useEvents([e]);
    try {
      const s = open();
      assert.ok(EV.spawnEvent(s, T0, seededRandom(1)));
      assert.equal(s.eventCooldowns.roxie_tip, T0 + e.cooldown * 60_000);
      s.event = null;
      assert.equal(EV.spawnEvent(s, T0 + 60_000, seededRandom(1)), null, 'not again a minute later');
      assert.equal(EV.isEligible(e, s, T0 + e.cooldown * 60_000 - 1), false);
      assert.equal(EV.isEligible(e, s, T0 + e.cooldown * 60_000 - 1, { cooldown: false }), true, 'unless the boss goes looking');
      assert.equal(EV.isEligible(e, s, T0 + e.cooldown * 60_000), true, 'back once the cooldown has passed');
      assert.equal(buildView(s, T0).state.eventCooldowns, undefined, 'the view never shows cooldowns');
      const later = E.tick(s, T0 + e.cooldown * 60_000 + 1000, seededRandom(1)).state;
      assert.deepEqual(later.eventCooldowns, {});
      const oldSave = open();
      delete oldSave.eventCooldowns;
      assert.deepEqual(E.tick(oldSave, T0 + 1000, seededRandom(1)).state.eventCooldowns, {});
    } finally {
      EV.useEvents();
    }
  });

  test('the validator knows cooldowns and respectMin, and an option can no longer carry a scene', () => {
    const bad = [{
      id: 'x', npc: 'roxie', weight: 1, minRank: 0, cooldown: -5, when: { respectMin: -1 }, title: 't', text: 't',
      options: [{ id: 'a', label: 'a', scene: 'flash', outcomes: [{ chance: 1, text: 'z' }] }]
    }];
    const joined = EV.listContentErrors({ ...CONTENT, EVENTS: bad }).join('\n');
    assert.match(joined, /cooldown must be a positive number/);
    assert.match(joined, /when.respectMin must be a number >= 0/);
    assert.match(joined, /unknown key "scene"/);
    assert.equal(EV.SCENES, undefined);
  });

  test('the browser shows the lock: the Vice tile, the job cards, Pell Avenue, Next unlocks, a text and a promotion', () => {
    const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    const ops = src('public/js/views/ops.js');
    assert.match(ops, /viceOpen\(state\)/, 'the tile and the cards read the same verdict as the server');
    assert.match(ops, /Roxie's word/);
    assert.match(ops, /Roxie · \$\{roxieCount\(state\)\}/, 'the tile and the avenue count the respect toward her');
    assert.match(ops, /VICE_LOCKED/, 'the Vice tab gives the reason the server gives');
    assert.match(ops, /roxieReady\(state\)/);
    assert.match(src('public/js/views/hideout.js'), /o\.cat !== 'vice'/, 'Next unlocks does not promise vice jobs by rank');
    assert.match(src('public/js/phonebook.js'), /case 'roxie': return roxieReady\(s\)/);
    const dialogue = src('public/js/dialogue.js');
    assert.match(dialogue, /res\.unlock === 'vice'/);
    assert.match(dialogue, /The new name on Pell Avenue/);
    // the Consigliere's text arrives when she will talk, and its button opens the Vice tab (where Find Roxie is)
    const text = SHARED_CONTENT.PHONE_TEXTS.find((t) => t.when === 'roxie');
    assert.ok(text);
    assert.equal(text.app, 'ops');
    assert.equal(text.cat, 'vice');
    assert.doesNotMatch(JSON.stringify(SHARED_CONTENT.PHONE_TEXTS), /\bpimp/i);
    assert.doesNotMatch(SHARED_CONTENT.PHONE_TEXTS.find((t) => t.id === 'rank.1a').text, /vice|women/i, 'Runner no longer promises the avenue');
  });
});

describe('the flash scene is gone', () => {
  const root = (p) => new URL('../' + p, import.meta.url);
  test('no event option plays a scene or offers a look', () => {
    for (const e of CONTENT.EVENTS) {
      for (const o of e.options) {
        assert.equal(o.scene, undefined, `${e.id}.${o.id}`);
        assert.notEqual(o.id, 'flash', `${e.id} has a flash option`);
      }
      assert.doesNotMatch(`${e.title} ${e.text} ${e.options.map((o) => `${o.label} ${o.hint || ''}`).join(' ')}`, /buys a look|three seconds|under (her|my) coat/i, e.id);
    }
  });

  test('its code, art, video, dev lab and styles are deleted', () => {
    for (const p of ['public/js/flash.js', 'public/js/flash-config.js', 'public/dev/flash.html', 'public/dev/flash.js',
      'public/assets/art/flash.mp4', 'public/assets/art/flash-poster.jpg', 'public/assets/art/flash-reveal.webp']) {
      assert.equal(existsSync(root(p)), false, `${p} still exists`);
    }
    const dialogue = readFileSync(root('public/js/dialogue.js'), 'utf8');
    assert.doesNotMatch(dialogue, /flash|res\.scene/);
    const css = readFileSync(root('public/css/vice.css'), 'utf8');
    assert.doesNotMatch(css, /flash|fx-(open|shut|buzz|splash)/);
    const routes = readFileSync(root('server/routes.js'), 'utf8');
    assert.doesNotMatch(routes, /assets\/art|\.mp4|\.webm/);
  });
});

describe('the age gate', () => {
  const src = readFileSync(new URL('../public/js/agegate.js', import.meta.url), 'utf8');
  const title = readFileSync(new URL('../public/js/title.js', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  test('the title screen asks before anyone can sign up, and remembers the answer', () => {
    assert.match(title, /if \(!ageConfirmed\(\)\) askAge\(app\)/);
    assert.match(src, /Adults only\./);
    assert.match(src, /RED LEDGER contains blood, prostitution and adult language\./);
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

describe('Nightlife: players never read the word "vice"', () => {
  // The racket's id stays 'vice' (saves, story flags, buffs, routes, CSS), but the owner asked for the word itself to
  // go: the racket is Nightlife and the police unit is the morals squad. Only identifiers may still say vice.
  const WORD = /\bvice\b/i;
  const prose = (value, path, out = []) => {
    if (typeof value === 'string') { if (value !== 'vice') out.push([path, value]); } // a lone 'vice' is the racket id
    else if (Array.isArray(value)) value.forEach((v, i) => prose(v, `${path}[${i}]`, out));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) prose(v, `${path}.${k}`, out);
    return out;
  };

  test('no event, outcome line, text, tip, tutorial step, job, racket, role or character says it', () => {
    const all = [...prose(STORY, 'story'), ...prose(SHARED_CONTENT, 'content'), ...prose(DATA, 'data')];
    assert.ok(all.length > 1000, `${all.length} strings`);
    assert.deepEqual(all.filter(([, text]) => WORD.test(text)), []);
    assert.equal(CATEGORIES_BY_ID.vice.name, 'Nightlife');
    assert.match(VICE_LOCKED, /^The Nightlife racket runs on Roxie's word\./);
    assert.equal(NPCS.detective.title, 'Morals Squad, PCPD');
  });

  test('and no string in the code that builds pages, toasts, the Log or The Wire says it either', () => {
    const root = new URL('..', import.meta.url).pathname;
    const walk = (d) => readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
    const files = [...walk('public/js'), ...walk('shared'), ...walk('server'),
      ...readdirSync(join(root, 'public')).filter((f) => f.endsWith('.html')).map((f) => join('public', f))].filter((f) => /\.(js|html)$/.test(f));
    assert.ok(files.includes(join('server', 'game', 'engine.js')) && files.includes(join('public', 'js', 'views', 'ops.js')));
    // comments go; so do the identifiers: 'vice' (the racket id), `vice:` keys, vice.css
    const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').split('\n')
      .map((l) => l.replace(/(^|\s)\/\/.*$/, '').replace(/(['"`])vice\1/g, '').replace(/\bvice:/g, '').replace(/vice\.css/g, ''));
    const hits = files.flatMap((f) => strip(readFileSync(join(root, f), 'utf8')).flatMap((l, i) => (WORD.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : [])));
    assert.deepEqual(hits, []);
  });

  test("taking Roxie's word reads Nightlife on the result, the Log and The Wire", () => {
    const met = E.visitRoxie(newState({ respect: VICE_RESPECT }), T0, seededRandom(3)).state;
    const took = E.chooseEvent(met, T0 + 1000, seededRandom(4), { optionId: 'take' });
    assert.deepEqual(took.result.effects, ['Respect +30', 'Nightlife racket open', 'Made The Wire']);
    assert.match(took.state.log[0].text, /the Nightlife racket is open/);
    assert.equal(took.posts.length, 1);
    for (const text of [...took.result.effects, took.result.text, ...took.state.log.map((l) => l.text), ...took.posts.map((p) => p.text)]) {
      assert.doesNotMatch(String(text), WORD);
    }
  });
});
