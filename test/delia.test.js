// Delia Ashe's arc: the judge's photograph decides whether she ever comes to you; if you shake on her terms she works
// for herself under your protection (a story-only crew member who never takes a job), pays you a cut every hour,
// and leaves town on her own when you stop keeping your end.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

import { ROLES, ROLE_ORDER, HIRE_ROLES, OPS, FRONTS, GAME } from '../shared/data.js';
import {
  rankThreshold, validateOp, crewWage, crewPassive, empireModifiers, bedsUsed, isStoryMember, worksJobs, hideoutInfo
} from '../shared/formulas.js';
import { NPCS } from '../shared/content.js';
import * as STORY from '../server/game/story.js';
import * as SHARED_CONTENT from '../shared/content.js';
import * as EV from '../server/game/events.js';
import * as E from '../server/game/engine.js';
import { buildView } from '../server/game/view.js';
import { seededRandom } from '../server/game/rng.js';
import { scripted, newState, member, T0, HOUR } from './helpers.js';

const CONTENT = { ...SHARED_CONTENT, ...STORY };
const def = (id) => CONTENT.EVENTS.find((e) => e.id === id);
const ARC = ['delia_offer', 'saltmarket_shakedown', 'delia_better_split', 'delia_one_way'];
const RANK = 6;

after(() => EV.useEvents());

/** A rank-6 boss with a working crew and deep pockets; `flags` are story flags. */
function stage({ flags = [], crew, ...extra } = {}) {
  EV.useEvents();
  return newState({
    respect: rankThreshold(RANK), heat: 30, stash: 1e12, hideout: 6,
    crew: crew || [member('muscle'), member('driver'), member('lookout')],
    storyFlags: flags, ...extra
  });
}
const choose = (s, eventId, optionId, rng = seededRandom(1)) => {
  const shown = E.devEvent(s, T0, seededRandom(1), { eventId }).state;
  return E.chooseEvent(shown, T0, rng, { optionId });
};
const deliaOf = (s) => s.crew.find((m) => m.npc === 'delia');
/** A boss who protected her at the judge's meeting and shook on her terms. */
function withDelia(extra = {}) {
  return choose(stage({ flags: ['delia_protected'], ...extra }), 'delia_offer', 'take').state;
}

describe(`Delia Ashe: the judge's photograph decides`, () => {
  test('the judge event keeps its four options; only the flags are new', () => {
    assert.deepEqual(def('judge_photograph').options.map((o) => o.id), ['deal', 'squeeze', 'name', 'herald']);
    assert.equal(def('judge_photograph').minRank, RANK);
  });

  test('keeping her name out of it protects her; naming her closes the arc; the Herald does neither', () => {
    const flagsAfter = (opt, roll) => choose(stage(), 'judge_photograph', opt, scripted([roll])).state.storyFlags;
    assert.deepEqual(flagsAfter('deal', 0), ['delia_protected']);
    assert.deepEqual(flagsAfter('squeeze', 0), ['delia_protected'], 'Pike pays');
    assert.deepEqual(flagsAfter('squeeze', 0.99), ['delia_protected'], 'Pike calls the bluff, her name still stays out');
    assert.deepEqual(flagsAfter('name', 0), ['delia_named']);
    assert.deepEqual(flagsAfter('herald', 0), []);
  });

  test('her offer comes once, at rank 6, only to a boss who kept her name out of it', () => {
    const offer = def('delia_offer');
    assert.equal(offer.npc, 'delia');
    assert.ok(offer.weight >= 20, 'high weight: she comes soon');
    assert.equal(EV.isEligible(offer, stage(), T0), false, 'no flag, no offer');
    assert.equal(EV.isEligible(offer, stage({ flags: ['delia_protected'] }), T0), true);
    assert.equal(EV.isEligible(offer, stage({ flags: ['delia_protected', 'delia_named'] }), T0), false, 'named once is named for good');
    assert.equal(EV.isEligible(offer, stage({ flags: ['delia_named'] }), T0), false);
    assert.equal(EV.isEligible(offer, stage({ flags: ['delia_protected'], respect: rankThreshold(RANK - 1) }), T0), false, 'rank 6');
    for (const opt of offer.options) {
      const after = choose(stage({ flags: ['delia_protected'] }), 'delia_offer', opt.id).state;
      assert.ok(after.storyFlags.includes('delia_met'), opt.id);
      assert.equal(EV.isEligible(offer, after, T0), false, `${opt.id}: she does not ask twice`);
    }
  });

  test('the protected flag from the real judge event leads to her offer', () => {
    const dealt = choose(stage(), 'judge_photograph', 'deal').state;
    assert.equal(EV.isEligible(def('delia_offer'), dealt, T0), true);
    const shown = E.devEvent(dealt, T0, seededRandom(1), { eventId: 'delia_offer' }).state;
    const view = buildView(shown, T0).event;
    assert.equal(view.npc, 'delia');
    assert.ok(!/\{\w+\}/.test(view.text));
  });

  test('a fresh start elsewhere costs money, earns respect, and she leaves town', () => {
    const s = stage({ flags: ['delia_protected'] });
    const { state, result } = choose(s, 'delia_offer', 'ticket');
    assert.ok(state.stash < s.stash, 'paid');
    assert.ok(state.respect > s.respect, 'respected');
    assert.ok(state.storyFlags.includes('delia_left'));
    assert.equal(deliaOf(state), undefined);
    assert.ok(result.effects.some((e) => e.startsWith('Respect +')));
  });

  test('declining leaves the crew as it was', () => {
    const s = stage({ flags: ['delia_protected'] });
    const { state, result } = choose(s, 'delia_offer', 'decline');
    assert.deepEqual(state.crew.map((m) => m.id), s.crew.map((m) => m.id));
    assert.deepEqual(result.effects, []);
  });
});

describe('Delia Ashe on the crew', () => {
  test('shaking on her terms adds exactly one story member with her own role and her own look', () => {
    const s = stage({ flags: ['delia_protected'] });
    const { state, result } = choose(s, 'delia_offer', 'take');
    assert.equal(state.crew.length, s.crew.length + 1);
    const d = deliaOf(state);
    assert.equal(state.crew.filter((m) => m.npc === 'delia').length, 1);
    assert.equal(d.name, NPCS.delia.name);
    assert.equal(d.role, 'courtesan');
    assert.equal(d.npc, 'delia', 'the crew card draws her NPC portrait');
    assert.equal(d.gender, 'f');
    assert.equal(d.loyalty, STORY.STORY_CREW.delia.loyalty);
    assert.equal(d.invested, 0, 'no signing fee');
    assert.ok(isStoryMember(d) && !worksJobs(d));
    assert.ok(result.effects.includes('Delia joins your crew'));
    // The view carries her look to the client; she is listed like anyone else on the books.
    const vs = buildView(state, T0).state;
    assert.equal(vs.crew.find((m) => m.id === d.id).npc, 'delia');
  });

  test('she can never be added twice', () => {
    const s = withDelia();
    assert.equal(EV.storyMember(s, 'delia', T0, () => 'mX'), null);
    assert.equal(EV.storyMember(s, 'nobody', T0, () => 'mX'), null);
    // Even an event that tries again leaves one of her.
    EV.useEvents([{ id: 'again', npc: 'delia', weight: 1, minRank: 0, title: 't', text: 't', options: [{ id: 'a', label: 'a', outcomes: [{ chance: 1, text: 'x', effects: { joinCrew: 'delia' } }] }] }]);
    const again = E.chooseEvent(E.devEvent(s, T0, seededRandom(1), { eventId: 'again' }).state, T0, seededRandom(1), { optionId: 'a' });
    EV.useEvents();
    assert.equal(again.state.crew.filter((m) => m.npc === 'delia').length, 1);
    assert.deepEqual(again.result.effects, []);
  });

  test('never in the recruit pool, never in the hiring lists', () => {
    assert.ok(ROLES.courtesan.story);
    assert.ok(ROLE_ORDER.includes('courtesan'), 'the roster still sorts her');
    assert.ok(!HIRE_ROLES.includes('courtesan'));
    for (let seed = 1; seed <= 60; seed++) {
      const s = newState({ respect: rankThreshold(11), hideout: 9 });
      for (const c of E.generateCandidates(s, T0, seededRandom(seed))) assert.notEqual(c.role, 'courtesan');
    }
  });

  test('she keeps her own rooms: no bed in the hideout, no bump in signing fees', () => {
    const cap = hideoutInfo(1).crewCap;
    const crew = Array.from({ length: cap - 1 }, () => member('lookout'));
    const s = withDelia({ crew, hideout: 1 });
    assert.equal(s.crew.length, cap);
    assert.equal(bedsUsed(s), cap - 1);
    const hired = E.hireCrew(s, T0, seededRandom(1), { candidateId: s.recruits.list[0].id });
    assert.equal(hired.state.crew.length, cap + 1, 'the last bed was still free');
  });

  test('she never works a job: the planner refuses her and the engine will not start one with her', () => {
    const s = withDelia();
    const d = deliaOf(s);
    for (const op of OPS.filter((o) => o.rank <= RANK).slice(0, 12)) {
      const err = validateOp(s, op, [d.id], T0);
      assert.match(err, /^Delia works for herself, never on your jobs\.$/, op.id);
    }
    const op = OPS.find((o) => o.id === 'pickpocket');
    assert.throws(() => E.startOp(s, T0, seededRandom(1), { opId: op.id, crewIds: [d.id] }), /works for herself/);
  });

  test('she cannot be trained; a bonus still works; parting ways logs her own line', () => {
    const s = withDelia();
    const d = deliaOf(s);
    assert.throws(() => E.trainCrew(s, T0, seededRandom(1), { crewId: d.id }), /works for herself and sets the rates/);
    const low = withDelia();
    deliaOf(low).loyalty = 40;
    const bonused = E.bonusCrew(low, T0, seededRandom(1), { crewId: deliaOf(low).id }).state;
    assert.equal(deliaOf(bonused).loyalty, 40 + GAME.bonusLoyalty);
    const fired = E.fireCrew(s, T0, seededRandom(1), { crewId: d.id }).state;
    assert.equal(deliaOf(fired), undefined);
    assert.equal(fired.log[0].text, STORY.STORY_CREW.delia.fired);
    assert.equal(EV.isEligible(def('delia_offer'), fired, T0), false, 'she does not come back');
  });

  test('her book pays an hourly cut while she works, worth having at rank 6', () => {
    const s = withDelia({ crew: [], stash: 0, clean: 1e6 });
    const d = deliaOf(s);
    const mods = empireModifiers(s, T0);
    assert.equal(mods.dirtyPerHour, crewPassive(d).dirty);
    assert.equal(mods.wagesPerHour, crewWage(d));
    const net = crewPassive(d).dirty - crewWage(d);
    const jazz = FRONTS.find((f) => f.id === 'jazz_club').income;
    assert.ok(net > jazz * 0.5 && net < jazz * 1.5, `net ${Math.round(net)}/h next to a jazz club's ${jazz}/h`);
    const later = E.tick(s, T0 + HOUR, seededRandom(1)).state;
    const before = s.stash + s.clean, after = later.stash + later.clean;
    assert.ok(Math.abs(after - before - net) < 1, `an hour later: +${Math.round(after - before)}`);
  });

  test('a payday that comes up short costs her loyalty, like anyone on the books', () => {
    // An overextended boss: six expensive triggermen and an empty safe. Her book still pays in, but not enough.
    const heavy = Array.from({ length: 6 }, () => member('triggerman', { level: 10 }));
    const s = withDelia({ crew: heavy, stash: 0, clean: 0 });
    const later = E.tick(s, T0 + 3 * HOUR, seededRandom(1)).state;
    assert.ok(deliaOf(later).loyalty < STORY.STORY_CREW.delia.loyalty, 'she counts what you owe her');
    assert.ok(deliaOf(later).loyalty >= 1, 'missed pay alone never walks anyone out');
    assert.ok(later.log.some((e) => e.kind === 'wage'));
  });
});

describe('how she is treated', () => {
  test('her own events need her; generic crew events never single her out', () => {
    for (const id of ARC.slice(1)) {
      assert.equal(EV.isEligible(def(id), stage(), T0), false, `${id} without her`);
      assert.equal(def(id).when.role, 'courtesan');
    }
    // Only Delia, disloyal: the generic walkout and rat events have nobody to pick.
    const alone = withDelia({ crew: [] });
    deliaOf(alone).loyalty = 5;
    assert.equal(EV.isEligible(def('walkout'), alone, T0), false);
    assert.equal(EV.isEligible(def('rat_in_walls'), alone, T0), false);
    assert.equal(EV.isEligible(def('delia_one_way'), alone, T0), true);
    // With others on the crew, chance events pick them, never her.
    const s = withDelia({ crew: [member('muscle'), member('driver')] });
    for (let seed = 1; seed <= 80; seed++) {
      const t = structuredClone(s);
      t.event = null;
      const inst = EV.spawnEvent(t, T0, seededRandom(seed));
      if (!inst || inst.crewId === null) continue;
      if (!ARC.includes(inst.id)) assert.notEqual(inst.crewId, deliaOf(s).id, `${inst.id} picked her`);
    }
  });

  test('backing her up wins loyalty; shrugging or squeezing loses a lot of it', () => {
    const s = withDelia();
    const loy = (opt, roll = 0) => deliaOf(choose(s, 'saltmarket_shakedown', opt, scripted([roll])).state)?.loyalty;
    const start = deliaOf(s).loyalty;
    assert.ok(loy('pay') > start);
    assert.ok(loy('muscle', 0) > start && loy('muscle', 0.99) > start);
    assert.ok(loy('shrug') < start - 20);
    const squeezed = choose(s, 'saltmarket_shakedown', 'cut');
    assert.ok(deliaOf(squeezed.state).loyalty < start - 35);
    assert.ok(squeezed.state.stash > s.stash, 'cash now');
  });

  test('the split: raising it costs you, refusing it costs her loyalty', () => {
    const s = withDelia();
    const d0 = deliaOf(s);
    const raised = deliaOf(choose(s, 'delia_better_split', 'raise').state);
    assert.ok(raised.wageMult > 1 && crewWage(raised) > crewWage(d0));
    assert.ok(raised.loyalty > d0.loyalty);
    assert.ok(deliaOf(choose(s, 'delia_better_split', 'refuse').state).loyalty < d0.loyalty);
  });

  test('when her loyalty runs out she leaves town with her own Log line and Wire item', () => {
    const s = withDelia();
    deliaOf(s).loyalty = 30;
    const { state, posts } = choose(s, 'saltmarket_shakedown', 'cut');
    assert.equal(deliaOf(state), undefined, 'she is gone');
    const lines = STORY.STORY_CREW.delia.walkout;
    assert.ok(state.log.some((e) => e.kind === 'crew' && e.text === lines.log), 'her note');
    const wire = posts.find((p) => p.kind === 'crew');
    assert.equal(wire.text, lines.wire.replace('{city}', GAME.city).replace('{player}', s.name));
    assert.ok(!state.log.some((e) => /empty chair/.test(e.text)), 'not the generic walkout');
    assert.ok(!posts.some((p) => /unhappy crews talk/.test(p.text)));
    assert.equal(EV.isEligible(def('delia_offer'), state, T0), false, 'she never comes back');
  });

  test('the one-way ticket: only when she is disloyal, and only about her', () => {
    const s = withDelia({ crew: [member('muscle', { loyalty: 2 })] });
    assert.equal(EV.isEligible(def('delia_one_way'), s, T0), false, 'she is still square with you');
    deliaOf(s).loyalty = 20;
    assert.equal(EV.isEligible(def('delia_one_way'), s, T0), true);
    const shown = E.devEvent(s, T0, seededRandom(1), { eventId: 'delia_one_way' }).state;
    assert.equal(shown.event.crewId, deliaOf(s).id, 'the more disloyal muscle is not the one holding the ticket');
    const view = buildView(shown, T0).event;
    assert.equal(view.crew.npc, 'delia');
    const square = E.chooseEvent(shown, T0, seededRandom(1), { optionId: 'square' }).state;
    assert.ok(deliaOf(square).loyalty >= 50);
    const gone = E.chooseEvent(shown, T0, seededRandom(1), { optionId: 'go' });
    assert.equal(deliaOf(gone.state), undefined);
    assert.ok(gone.result.effects.includes(`Delia left ${GAME.city}`));
    assert.ok(gone.posts.some((p) => p.kind === 'event' && /Delia Ashe/.test(p.text)));
  });
});

describe('her words', () => {
  const texts = () => {
    const out = [NPCS.delia.name, NPCS.delia.title, NPCS.delia.blurb, ROLES.courtesan.name, ROLES.courtesan.desc, ROLES.courtesan.status, ROLES.courtesan.offJobs];
    const c = STORY.STORY_CREW.delia;
    out.push(c.walkout.log, c.walkout.wire, c.fired);
    for (const id of [...ARC, 'judge_photograph']) {
      const e = def(id);
      out.push(e.title, e.text);
      for (const o of e.options) {
        out.push(o.label, o.hint || '');
        for (const r of o.outcomes) out.push(r.text, r.effects?.news || '');
      }
    }
    return out;
  };

  test('nobody owns her, holds her or breaks her; she is a woman, never a "girl"', () => {
    const all = texts().join('\n');
    for (const re of [
      /\byours\b/i, /\bbelongs?\b/i, /\bpropert(y|ies)\b/i, /\bescap(e|ed|es|ing)\b/i, /\b(owns|owned|owner)\b/i,
      /\bkeep(s|ing)? her\b(?! (out of it|own)\b)/i, /\bbreak(s|ing)? her\b/i, /\bgirls?\b/i, /\b(whore|hooker|pimp)s?\b/i,
      /\b(force[ds]?|forcing|chain(ed)?|locked up|captive|slave)\b/i
    ]) assert.doesNotMatch(all, re);
  });

  test('every line fits its panel', () => {
    for (const id of ARC) {
      const e = def(id);
      assert.ok(e.text.length <= 255, `${id}: text`);
      for (const o of e.options) {
        assert.ok(o.label.length <= 40, `${id}.${o.id}: label`);
        assert.ok((o.hint || '').length <= 26, `${id}.${o.id}: hint`);
        for (const r of o.outcomes) assert.ok(r.text.length <= 160, `${id}.${o.id}: outcome`);
      }
    }
    const c = STORY.STORY_CREW.delia;
    for (const l of [c.walkout.log, c.walkout.wire, c.fired]) assert.ok(l.length <= 160, l);
    assert.ok(NPCS.delia.blurb.length <= 160);
  });

  test('she is plainly an adult with a life of her own', () => {
    assert.match(NPCS.delia.blurb, /\bThirty-two\b/);
  });
});

describe('validator: story crew', () => {
  const bad = (patch) => EV.listContentErrors({ ...CONTENT, ...patch }).join('\n');
  const ev = (effects) => [{ id: 'x', npc: 'delia', weight: 1, minRank: 0, title: 't', text: 't', options: [{ id: 'a', label: 'a', outcomes: [{ chance: 1, text: 'z', effects }] }] }];

  test('the shipped content is valid', () => {
    assert.deepEqual(EV.listContentErrors(), []);
  });

  test('joinCrew must name a STORY_CREW entry', () => {
    assert.match(bad({ EVENTS: ev({ joinCrew: 'nobody' }) }), /joinCrew must name a STORY_CREW entry/);
    assert.match(bad({ EVENTS: ev({ joinCrew: true }) }), /joinCrew must name a STORY_CREW entry/);
    assert.equal(bad({ EVENTS: ev({ joinCrew: 'delia' }) }), '');
  });

  test('story crew need an npc, a story role and their own lines', () => {
    const ok = STORY.STORY_CREW.delia;
    assert.match(bad({ STORY_CREW: { stranger: ok } }), /keyed by an npc id/);
    assert.match(bad({ STORY_CREW: { delia: { ...ok, role: 'muscle' } } }), /story role/);
    assert.match(bad({ STORY_CREW: { delia: { ...ok, walkout: { log: 'x' } } } }), /walkout\.wire missing/);
    assert.match(bad({ STORY_CREW: { delia: { ...ok, fired: 'Bye {crew}' } } }), /unknown token \{crew\}/);
    assert.match(bad({ STORY_CREW: { delia: { ...ok, loyalty: 0 } } }), /loyalty must be/);
    assert.match(bad({ STORY_CREW: { delia: { ...ok, extra: 1 } } }), /unknown key "extra"/);
  });
});
