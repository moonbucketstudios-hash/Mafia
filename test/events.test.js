import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

import * as SHARED_CONTENT from '../shared/content.js';
import * as STORY from '../server/game/story.js';

const CONTENT = { ...SHARED_CONTENT, ...STORY };
import { ROLES, CATEGORIES } from '../shared/data.js';
import { rankThreshold, rankScale, crewStatus, crewDisplayName, bailCost } from '../shared/formulas.js';
import * as EV from '../server/game/events.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { scripted, newState, member, T0, MIN } from './helpers.js';

after(() => EV.useEvents());

// Synthetic events that exercise every effect and rule regardless of what the writers ship.
const SYNTH = [
  {
    id: 'shakedown', npc: 'detective', weight: 5, minRank: 0, when: { heatMin: 10 },
    title: 'Shakedown in {city}',
    text: '"Nice place, {player}. {amount} keeps it that way."',
    options: [
      { id: 'pay', label: 'Pay {amount}', hint: 'Heat drops', cost: 400, outcomes: [{ chance: 1, text: 'Paid.', effects: { heat: -15 } }] },
      { id: 'muscle', label: 'Send muscle', requires: { role: 'muscle' }, boost: { role: 'muscle', per: 0.1 },
        outcomes: [{ chance: 0.5, text: 'She backs off.', effects: { respect: 10 } }, { chance: 0.5, text: 'Bad idea.', effects: { heat: 30, jail: 60 } }] },
      { id: 'fine', label: 'Eat the fine', outcomes: [{ chance: 1, text: 'It hurts.', effects: { cash: -1000 } }] }
    ]
  },
  {
    id: 'raise', npc: 'crew', weight: 5, minRank: 0, when: { minCrew: 1 },
    title: '{crew} wants a word', text: '{crew} leans on the doorframe.',
    options: [
      { id: 'yes', label: 'Give the raise', outcomes: [{ chance: 1, text: '{crew} grins.', effects: { crewWageMult: 1.25, crewLoyalty: 15 } }] },
      { id: 'hurt', label: 'Teach a lesson', outcomes: [{ chance: 1, text: 'Ouch.', effects: { hurtCrew: 30, loyalty: -5 } }] },
      { id: 'out', label: 'Show the door', outcomes: [{ chance: 1, text: '{crew} leaves.', effects: { removeCrew: true, news: '{player} fired {crew} in public.' } }] }
    ]
  },
  {
    id: 'rat', npc: 'consigliere', weight: 1000, minRank: 0, when: { lowLoyalty: true },
    title: 'A rat', text: 'It is {crew}.',
    options: [{ id: 'ok', label: 'Handle it', outcomes: [{ chance: 1, text: 'Handled.', effects: { layLow: 10, cash: 500, buff: { kind: 'payout', value: 0.5, cat: 'drugs', uses: 2, label: 'Tip-off' } } }] }]
  },
  { id: 'big_shot', npc: 'senator', weight: 5, minRank: 5, title: 'x', text: 'y', options: [{ id: 'a', label: 'a', outcomes: [{ chance: 1, text: 'z' }] }] }
];

describe('content validation', () => {
  test('all shipped content is valid (EVENTS, OUTCOME_LINES, TUTORIAL, ...)', () => {
    assert.deepEqual(EV.listContentErrors(), []);
    assert.equal(EV.validateContent(), true);
    assert.ok(CONTENT.EVENTS.length >= 1);
  });

  test('synthetic events are valid', () => {
    assert.deepEqual(EV.listContentErrors({ ...CONTENT, EVENTS: SYNTH }), []);
  });

  test('broken content is reported precisely', () => {
    const bad = [
      { id: 'a', npc: 'nobody', weight: 1, minRank: 0, title: 't', text: 'hi {nme}', when: { role: 'pilot', mood: 1 },
        options: [
          { id: 'x', label: 'x', requires: { role: 'wizard' }, outcomes: [] },
          { id: 'x', label: 'y', cost: -5, outcomes: [{ chance: 1.5, text: 'ok', effects: { teleport: 1, buff: { kind: 'xp', value: 1, cat: 'space', uses: 0, label: '' } } }] },
          { id: 'z', label: 'z', boost: { role: 'muscle', per: 2 }, outcomes: [{ chance: 0, text: '' }] }
        ] },
      { id: 'a', npc: 'crew', weight: 0, minRank: -1, title: '', text: 't', options: [] }
    ];
    const errors = EV.listContentErrors({ ...CONTENT, EVENTS: bad });
    const joined = errors.join('\n');
    for (const re of [/unknown npc "nobody"/, /unknown token \{nme\}/, /unknown when-condition "mood"/, /unknown role "pilot"/, /unknown role "wizard"/,
      /missing outcomes/, /duplicate option id/, /cost must be/, /chance must be in/, /unknown effect "teleport"/, /unknown buff kind/,
      /unknown buff category "space"/, /buff.uses/, /buff.label/, /boost.per/, /missing text/, /duplicate id/, /weight must be/, /minRank/,
      /missing title/, /needs at least one option/]) {
      assert.match(joined, re);
    }
    assert.throws(() => EV.validateContent({ ...CONTENT, EVENTS: bad }), /Invalid game content/);
  });

  test('outcome lines and tutorial are checked too', () => {
    const errors = EV.listContentErrors({ ...CONTENT, OUTCOME_LINES: { success: { moon: ['x'] }, botched: { all: [] } }, TUTORIAL: [{ npc: 'ghost', text: 'x', focus: 'nowhere' }] });
    const joined = errors.join('\n');
    assert.match(joined, /unknown category "moon"/);
    assert.match(joined, /missing "busted"/);
    assert.match(joined, /non-empty array/);
    assert.match(joined, /unknown npc "ghost"/);
    assert.match(joined, /unknown focus "nowhere"/);
  });

  test('phone texts are checked: sender, trigger, app and unique ids', () => {
    const ok = { id: 'x.1', from: 'ferro', when: 'rank:2', text: 'Hello.', app: 'fronts' };
    assert.deepEqual(EV.listContentErrors({ ...CONTENT, PHONE_TEXTS: [ok] }), []);
    const errors = EV.listContentErrors({ ...CONTENT, PHONE_TEXTS: [
      ok, { ...ok }, { id: 'x.2', from: 'mom', when: 'birthday', text: '', app: 'tinder' }
    ] });
    const joined = errors.join('\n');
    assert.match(joined, /duplicate id "x.1"/);
    assert.match(joined, /unknown sender "mom"/);
    assert.match(joined, /unknown when "birthday"/);
    assert.match(joined, /unknown app "tinder"/);
    assert.match(joined, /missing text/);
  });
});

describe('eligibility and instantiation', () => {
  test('minRank, heat, crew and low-loyalty conditions', () => {
    EV.useEvents(SYNTH);
    const cold = newState({ heat: 0 });
    assert.deepEqual(EV.eligibleEvents(cold, T0).map((e) => e.id), []);
    const hot = newState({ heat: 20, crew: [member('lookout')] });
    assert.deepEqual(EV.eligibleEvents(hot, T0).map((e) => e.id).sort(), ['raise', 'shakedown']);
    const disloyal = newState({ crew: [member('lookout', { loyalty: 10 })] });
    const picked = EV.pickEvent(disloyal, T0, seededRandom(1));
    assert.equal(picked.id, 'rat');
    const boss = newState({ respect: rankThreshold(5) });
    assert.ok(EV.eligibleEvents(boss, T0).some((e) => e.id === 'big_shot'));
  });

  test('costs scale with rank; tokens are filled in the view; raw event is not exposed', () => {
    EV.useEvents(SYNTH);
    const s = newState({ respect: rankThreshold(2), heat: 30, stash: 5000 });
    const inst = EV.instantiateEvent(SYNTH[0], s, T0, seededRandom(1));
    assert.equal(inst.options[0].cost, 400 * rankScale(2));
    s.event = inst;
    const view = buildView(s, T0, { position: 3 });
    assert.equal(view.state.event, undefined);
    assert.equal(view.derived.position, 3);
    const ev = view.event;
    assert.equal(ev.title, 'Shakedown in Port Carmine');
    assert.equal(ev.text, '"Nice place, Test Boss. $1,600 keeps it that way."');
    assert.equal(ev.options[0].label, 'Pay $1,600');
    assert.equal(ev.options[0].cost, 1600);
    assert.equal(ev.options[0].disabled, false);
    assert.equal(ev.options[1].disabled, true);
    assert.match(ev.options[1].reason, /Muscle/);
    assert.equal(ev.crew, null);
    s.stash = 100;
    assert.equal(buildView(s, T0).event.options[0].reason, 'Not enough cash.');
  });

  test('crew events pick a target and expose a safe crew card', () => {
    EV.useEvents(SYNTH);
    const m = member('dealer', { nick: 'Sweets' });
    const s = newState({ crew: [m] });
    const out = E.devEvent(s, T0, seededRandom(1), { eventId: 'raise' });
    assert.equal(out.state.event.crewId, m.id);
    const v = buildView(out.state, T0).event;
    assert.deepEqual(v.crew, { id: m.id, name: m.name, nick: 'Sweets', gender: m.gender, seed: m.seed, role: 'dealer' });
    assert.equal(v.title, `${crewDisplayName(m)} wants a word`);
    assert.throws(() => E.devEvent(newState(), T0, seededRandom(1), { eventId: 'raise' }), GameError);
    assert.throws(() => E.devEvent(newState(), T0, seededRandom(1), { eventId: 'constructor' }), GameError);
  });
});

describe('choosing', () => {
  function withEvent(id, extra = {}) {
    EV.useEvents(SYNTH);
    const s = newState({ heat: 30, stash: 5000, ...extra });
    return E.devEvent(s, T0, seededRandom(1), { eventId: id }).state;
  }

  test('pay cost + heat effect, human readable effects, event cleared and logged', () => {
    const s = withEvent('shakedown');
    const { state, result } = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'pay' });
    assert.deepEqual(result, { title: 'Shakedown in Port Carmine', text: 'Paid.', effects: ['-$400', 'Heat -15'] });
    assert.equal(state.stash, 4600);
    assert.equal(state.heat, 15);
    assert.equal(state.event, null);
    assert.equal(state.log[0].kind, 'event');
    assert.throws(() => E.chooseEvent(state, T0, seededRandom(1), { optionId: 'pay' }), /Nothing needs your answer/);
  });

  test('disabled and unknown options are rejected', () => {
    const s = withEvent('shakedown');
    assert.throws(() => E.chooseEvent(s, T0, seededRandom(1), { optionId: 'muscle' }), /Needs an idle Muscle/);
    assert.throws(() => E.chooseEvent(s, T0, seededRandom(1), { optionId: 'nope' }), /not one of your choices/);
    const broke = withEvent('shakedown', { stash: 10 });
    assert.throws(() => E.chooseEvent(broke, T0, seededRandom(1), { optionId: 'pay' }), /Not enough cash/);
  });

  test('negative cash empties stash then clean, never below zero', () => {
    const s = withEvent('shakedown', { stash: 300, clean: 200 });
    const { state, result } = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'fine' });
    assert.equal(state.stash, 0);
    assert.equal(state.clean, 0);
    assert.deepEqual(result.effects, ['-$500']);
  });

  test('boost raises the first outcome per idle member of the role (max 95%)', () => {
    const muscles = [member('muscle'), member('muscle')];
    const s = withEvent('shakedown', { crew: muscles });
    const opt = SYNTH[0].options[1];
    assert.deepEqual(EV.outcomeChances(s, T0, opt).map((p) => Math.round(p * 100)), [70, 30]);
    const many = withEvent('shakedown', { crew: Array.from({ length: 9 }, () => member('muscle')) });
    assert.deepEqual(EV.outcomeChances(many, T0, opt).map((p) => Math.round(p * 100)), [95, 5]);
    const good = E.chooseEvent(s, T0, scripted([0.65]), { optionId: 'muscle' });
    assert.equal(good.result.text, 'She backs off.');
    assert.deepEqual(good.result.effects, ['Respect +10']);
    const bad = E.chooseEvent(s, T0, scripted([0.75]), { optionId: 'muscle' });
    assert.equal(bad.result.text, 'Bad idea.');
    assert.ok(bad.state.jail && bad.state.jail.until === T0 + 60_000);
    assert.deepEqual(bad.result.effects, ['Heat +30', 'Jail 1m']);
  });

  test('crew-targeted effects: wage, loyalty, hurt, removal and news', () => {
    const m = member('dealer', { loyalty: 50 });
    const other = member('lookout', { loyalty: 50 });
    const s = withEvent('raise', { crew: [m, other] });
    const target = s.event.crewId;
    const yes = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'yes' });
    const t = yes.state.crew.find((c) => c.id === target);
    assert.equal(t.wageMult, 1.25);
    assert.equal(t.loyalty, 65);
    assert.equal(yes.result.effects.length, 2);
    const hurt = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'hurt' });
    const h = hurt.state.crew.find((c) => c.id === target);
    assert.equal(h.hurtUntil, T0 + 30 * MIN);
    assert.equal(crewStatus(h, T0), 'hurt');
    assert.ok(hurt.state.crew.every((c) => c.loyalty === 45));
    const out = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'out' });
    assert.equal(out.state.crew.length, 1);
    assert.ok(!out.state.crew.some((c) => c.id === target));
    assert.equal(out.posts.length, 1);
    assert.equal(out.posts[0].kind, 'event');
    assert.match(out.posts[0].text, /^Test Boss fired .+ in public\.$/);
    assert.match(out.result.text, /leaves\.$/);
    assert.ok(!out.result.text.includes('{crew}'));
  });

  test('lay low, cash and buff effects; respect can promote', () => {
    const s = withEvent('rat', { crew: [member('muscle', { loyalty: 5 })], respect: 0 });
    const { state, result } = E.chooseEvent(s, T0, seededRandom(1), { optionId: 'ok' });
    assert.equal(state.layLowUntil, T0 + 10 * MIN);
    assert.equal(state.stash, 5500);
    assert.equal(state.buffs.length, 1);
    assert.equal(state.buffs[0].uses, 2);
    assert.equal(state.buffs[0].cat, 'drugs');
    assert.match(state.buffs[0].id, /^b\d+$/);
    assert.deepEqual(result.effects, ['+$500', 'Laying low 10m', 'Tip-off: +50% payout']);
    // Respect effects scale and can cross a rank.
    const sh = withEvent('shakedown', { crew: [member('muscle')], respect: rankThreshold(1) - 5 });
    const promoted = E.chooseEvent(sh, T0, scripted([0.0]), { optionId: 'muscle' });
    assert.ok(promoted.result.effects.includes('Promoted to Runner'));
  });
});

describe('every shipped event can be spawned and every option chosen', () => {
  function stageFor(def) {
    EV.useEvents();
    const w = def.when || {};
    const crew = Object.keys(ROLES).map((r) => member(r, { loyalty: 70 }));
    // The disloyal one is a member of when.role if the event names a role (story crew only star in their own events).
    if (w.lowLoyalty) (crew.find((m) => m.role === w.role) || crew[0]).loyalty = 10;
    for (let i = crew.length; i < (w.minCrew || 0); i++) crew.push(member('muscle'));
    const heat = Math.min(w.heatMax ?? 100, Math.max(w.heatMin ?? 0, 40));
    const fronts = w.front ? { [w.front]: { level: 1, invested: 0 } } : {};
    const storyFlags = w.flag === undefined ? [] : [].concat(w.flag);
    const respect = Math.max(rankThreshold(def.minRank || 0), w.respectMin ?? 0);
    return newState({ respect, heat, stash: 1e12, clean: 0, crew, fronts, storyFlags, nextEventAt: 0 });
  }

  for (const def of CONTENT.EVENTS) {
    test(`${def.id}`, () => {
      const s = stageFor(def);
      assert.ok(EV.isEligible(def, s, T0), 'eligible in a staged state');
      const spawned = E.devEvent(s, T0, seededRandom(1), { eventId: def.id }).state;
      const view = buildView(spawned, T0).event;
      assert.equal(view.id, def.id);
      assert.ok(!/\{\w+\}/.test(view.title + view.text + view.options.map((o) => o.label + o.hint).join('')), 'all tokens filled');
      for (const opt of def.options) {
        for (const seed of [1, 2, 3, 4]) {
          const { state, result } = E.chooseEvent(spawned, T0, seededRandom(seed), { optionId: opt.id });
          assert.equal(state.event, null);
          assert.equal(typeof result.title, 'string');
          assert.ok(result.text.length > 0);
          assert.ok(!/\{\w+\}/.test(result.text), 'outcome tokens filled');
          assert.ok(Array.isArray(result.effects) && result.effects.every((e) => typeof e === 'string'));
          assert.ok(state.heat >= 0 && state.heat <= 100);
          assert.ok(state.stash >= 0 && state.clean >= 0);
        }
      }
    });
  }

  test('random spawning over many states never throws', () => {
    EV.useEvents();
    const rng = seededRandom(77);
    for (let i = 0; i < 200; i++) {
      const s = newState({
        respect: rankThreshold(Math.floor(rng() * 12)), heat: Math.floor(rng() * 100), stash: rng() * 1e7,
        crew: Object.keys(ROLES).filter(() => rng() < 0.5).map((r) => member(r, { loyalty: Math.floor(rng() * 100) }))
      });
      const inst = EV.spawnEvent(s, T0, rng);
      if (!inst) continue;
      const v = EV.eventView(s, T0);
      assert.ok(v && v.options.length >= 1);
    }
    assert.ok(CATEGORIES.length > 0);
  });
});

describe('review fixes: event jail, forced lay-low, who an event can target', () => {
  const TARGETING = [
    {
      id: 'snitch', npc: 'consigliere', weight: 5, minRank: 0, when: { lowLoyalty: true },
      title: 'A rat', text: '{crew} talked.',
      options: [
        { id: 'example', label: 'Have your Muscle make an example', requires: { role: 'muscle' }, boost: { role: 'muscle', per: 0.1 },
          outcomes: [{ chance: 0.5, text: '{crew} is gone.', effects: { removeCrew: true } }, { chance: 0.5, text: 'Missed.' }] },
        { id: 'talk', label: 'Talk', outcomes: [{ chance: 1, text: 'Talked.', effects: { crewLoyalty: 10 } }] }
      ]
    },
    {
      id: 'hackjob', npc: 'crew', weight: 5, minRank: 0, when: { role: 'hacker' },
      title: '{crew} found a file', text: '{crew} can wipe it.',
      options: [
        { id: 'wipe', label: 'Wipe it', boost: { role: 'hacker', per: 0.1 }, outcomes: [{ chance: 0.5, text: 'Gone.' }, { chance: 0.5, text: 'Half gone.' }] }
      ]
    }
  ];
  after(() => EV.useEvents());

  test('an event jail while already jailed adds its bail and keeps the later release (ENG-1)', () => {
    EV.useEvents(SYNTH);
    const s = newState({ heat: 30, stash: 5000, crew: [member('muscle'), member('muscle')] });
    const ev = E.devEvent(s, T0, seededRandom(1), { eventId: 'shakedown' }).state;
    ev.jail = { since: T0, until: T0 + 1800e3, bail: 2_000_000, reason: 'big' };
    const bad = E.chooseEvent(ev, T0, scripted([0.99]), { optionId: 'muscle' });
    assert.equal(bad.result.text, 'Bad idea.');
    assert.equal(bad.state.jail.until, T0 + 1800e3);
    assert.equal(bad.state.jail.reason, 'big');
    assert.equal(bailCost(bad.state.jail, T0), 2_000_000 + Math.max(100, 100 + 2 * 60));
    assert.equal(bad.state.stats.jailSeconds, 0, 'the stay did not get longer');
  });

  test('a lay-low promised in a dialogue is locked until it runs out (ENG-3)', () => {
    EV.useEvents(SYNTH);
    const s = newState({ heat: 30, stash: 5000, crew: [member('muscle', { loyalty: 5 })] });
    const ev = E.devEvent(s, T0, seededRandom(1), { eventId: 'rat' }).state;
    const { state } = E.chooseEvent(ev, T0, seededRandom(1), { optionId: 'ok' });
    assert.equal(state.layLowUntil, T0 + 10 * MIN);
    assert.equal(state.layLowLockedUntil, T0 + 10 * MIN);
    assert.throws(() => E.layLow(state, T0 + MIN, seededRandom(1), { on: false }), /promised to stay dark/);
    assert.throws(() => E.startOp(state, T0 + MIN, seededRandom(1), { opId: 'pickpocket' }), /laying low/);
    assert.equal(E.startOp(state, T0 + 10 * MIN, seededRandom(1), { opId: 'pickpocket' }).state.active.length, 1);
  });

  test('a disloyal member in jail is never the target; idle ones come first (ENG-4)', () => {
    EV.useEvents(TARGETING);
    const def = TARGETING[0];
    const jailed = member('dealer', { loyalty: 5, jailUntil: T0 + 3600e3 });
    const loyal = member('muscle', { loyalty: 70 });
    const only = newState({ crew: [jailed, loyal] });
    assert.equal(EV.isEligible(def, only, T0), false, 'nobody to single out');
    assert.equal(EV.instantiateEvent(def, only, T0, seededRandom(1)), null);
    const busy = member('lookout', { loyalty: 2, runId: 'r1' });
    const idle = member('lookout', { loyalty: 20 });
    const s = newState({ crew: [jailed, busy, idle, loyal], active: [{ runId: 'r1', opId: 'pickpocket', endsAt: T0 + 60e3, crew: [busy.id] }] });
    assert.equal(EV.isEligible(def, s, T0), true);
    assert.equal(EV.instantiateEvent(def, s, T0, seededRandom(1)).crewId, idle.id);
    const noIdle = newState({ crew: [jailed, busy, loyal], active: [{ runId: 'r1', opId: 'pickpocket', endsAt: T0 + 60e3, crew: [busy.id] }] });
    assert.equal(EV.instantiateEvent(def, noIdle, T0, seededRandom(1)).crewId, busy.id);
  });

  test('the target cannot answer or boost an option aimed at them (ENG-4)', () => {
    EV.useEvents(TARGETING);
    const rocco = member('muscle', { loyalty: 10 });
    const alone = E.devEvent(newState({ crew: [rocco] }), T0, seededRandom(1), { eventId: 'snitch' }).state;
    assert.equal(alone.event.crewId, rocco.id);
    const opt = buildView(alone, T0).event.options.find((o) => o.id === 'example');
    assert.equal(opt.disabled, true);
    assert.match(opt.reason, /another idle Muscle/);
    assert.throws(() => E.chooseEvent(alone, T0, seededRandom(1), { optionId: 'example' }), /another idle Muscle/);
    // With a second Muscle the option opens up, and only that one counts toward the boost.
    const withHelp = E.devEvent(newState({ crew: [rocco, member('muscle', { loyalty: 80 })] }), T0, seededRandom(1), { eventId: 'snitch' }).state;
    assert.equal(withHelp.event.crewId, rocco.id);
    assert.equal(buildView(withHelp, T0).event.options.find((o) => o.id === 'example').disabled, false);
    assert.deepEqual(EV.outcomeChances(withHelp, T0, TARGETING[0].options[0]).map((p) => Math.round(p * 100)), [60, 40]);
    // An event that picked its target *for* the role lets that member do the work.
    const hacker = member('hacker');
    const hj = E.devEvent(newState({ crew: [hacker] }), T0, seededRandom(1), { eventId: 'hackjob' }).state;
    assert.equal(hj.event.crewId, hacker.id);
    assert.deepEqual(EV.outcomeChances(hj, T0, TARGETING[1].options[0]).map((p) => Math.round(p * 100)), [60, 40]);
  });
});
