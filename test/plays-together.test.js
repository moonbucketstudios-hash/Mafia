// The five Release 1 features together (docs/plays/README.md): Work It, Street Tips, The Squeeze, The Getaway and Do
// Your Time, all live at once. One stage play at a time across every kind; the side plays never collide with it; County
// blocks what it should; and the owner's rule for every round a player can reach: no tap-on-cue game (the NEEDLE and
// the WHACK stay in the dev drill and the sandbox). The mapping of every Street and Rackets job to its round, the money
// a COUNT shows, the coats on the Fat Wallet, the copy, and the payout ceilings of PLAN §2.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { OPS } from '../shared/data.js';
import { OPS_BY_ID, streetMinute } from '../shared/formulas.js';
import { engineFor } from '../shared/play/index.js';
import { isLive, LIVE } from '../shared/play/features.js';
import { WORK, WORK_SKINS, workSkin, workRound, lastWorkAt, roundShare, minLeftMs, roundMsOf, perfectCut, spanClock } from '../shared/play/skins.js';
import { COUNT_SCALES, countHint } from '../shared/play/count.js';
import { LIFT_LOOKS } from '../shared/play/lift.js';
import { SCAN_LOOKS } from '../shared/play/scan.js';
import { POUR_LOOKS, POUR_RPM } from '../shared/play/pour.js';
import { PLAY_TEXTS, PHONE_TEXTS } from '../shared/content.js';
import * as E from '../server/game/engine.js';
import { GameError } from '../server/game/engine.js';
import { KIND_IDS } from '../server/game/kinds/index.js';
import { TIPS, TIP_KINDS, FIRST_TIP, spawnTip } from '../server/game/kinds/tips.js';
import { planRun, workRounds } from '../server/game/runmods.js';
import { imposeJail } from '../server/game/jail.js';
import { copyCheck } from '../server/game/copycheck.js';
import { seededRandom } from '../server/game/rng.js';
import { newState, T0 } from './helpers.js';
import { inputsFor } from './play-inputs.js';

const rng = (n) => seededRandom(n);
const throwsGame = (fn, re, code) => assert.throws(
  fn,
  (e) => e instanceof GameError && (!re || re.test(e.message)) && (!code || e.code === code),
  `expected GameError ${re} ${code || ''}`
);
/** The tap-on-cue games: dev only. */
const ARCADE = Object.freeze(['needle', 'whack']);
/** Words no player-facing line of a play may use (the red queen of the Monte is a card, not a target). */
const ARCADE_WORDS = /needle|whack|tap when|\bin the red\b|\bthe red\b(?!\s+queen)/i;
/** Roxie has given her word: the Nightlife racket (and its door) is open. */
const ROXIE = { storyFlags: ['vice_open'] };
/** Past every practice round a Release 1 feature deals. */
const SEEN = Object.freeze({ count: 5, lift: 5, scan: 5, pour: 5, sort: 5, dial: 5, monte: 5, hold: 5, junction: 5, rotary: 5, guard: 5, 'sort:crates': 5, 'sort:door': 5, 'pour:scale': 5, 'pour:rpm': 5 });

/** A boss past the tutorial, with every practice round behind him. */
function boss(over = {}) {
  const s = newState({ stash: 10_000, ...over });
  s.flags.tutorialDone = true;
  Object.assign(s.plays.seen, SEEN);
  return s;
}
/** Puts a job on the clock: `opId`, planned `planned` ms (its own time by default), started at `startedAt`. */
function withRun(s, opId, { planned = OPS_BY_ID[opId].time * 1000, startedAt = T0, runId = `r-${opId}` } = {}) {
  const run = {
    runId, opId, startedAt, endsAt: startedAt + planned, crew: [], cost: 0, risk: 0, botch: 0,
    payMin: 100, payMax: 200, respect: 4, heat: 2, jailSeconds: 60, seizeFrac: 0.1, arrestChance: 0
  };
  planRun(run, planned);
  s.active.push(run);
  return run;
}
const runOf = (s, id) => s.active.find((r) => r.runId === id);
const workIt = (s, now, ref, seed = 9) => {
  const out = E.startPlay(s, now, rng(seed), { kind: 'work', ref });
  return { state: out.state, play: out.result.play, result: out.result };
};
/** When a finish with these inputs is honest: after the engine's floor and the last input, plus a beat. */
function honestAt(play, inputs) {
  const eng = engineFor(play.engine);
  const times = eng.times(eng.sanitize(inputs));
  return play.goAt + Math.max(eng.floorMs(play.params), times.length ? times[times.length - 1] : 0) + 100;
}
function play(s, p, grade, now) {
  const inputs = inputsFor(p.engine, p.params, grade);
  const out = E.finishPlay(s, now ?? honestAt(p, inputs), rng(1), { id: p.id, inputs });
  return { state: out.state, report: out.result.report, at: now ?? honestAt(p, inputs) };
}
/** A tip of `kind` on the street now, as the spawner would deal it. */
function offered(s, kind, now = T0, seed = 5) {
  const out = structuredClone(s);
  spawnTip(out, now, rng(seed), kind);
  return out;
}
const takeTip = (s, now, seed = 9) => {
  const out = E.startPlay(s, now, rng(seed), { kind: 'tip', ref: s.tips.offer.id });
  return { state: out.state, play: out.result.play, result: out.result };
};
const poll = (s, now, seed = 3) => E.tick(s, now, rng(seed), { present: true }).state;

/**
 * Every Street and Rackets job's round, as the owner mapped it: the engine, the art, the title, and the options its
 * engine is dealt with (a COUNT's label and scale, the running engine's one key, the pickpocket's coat).
 */
const MAPPING = Object.freeze({
  pickpocket: { engine: 'lift', art: 'coat', title: 'Lift a Wallet', icon: 'robber-hand', hint: LIFT_LOOKS.coat.hint, params: { coat: 'camel' } },
  dime_bags: { engine: 'count', art: 'roll', title: 'Count His Money', icon: 'money-stack', hint: countHint('price'), params: { label: 'price', scale: 1 } },
  boost_car: { engine: 'pour', art: 'rpm', title: 'Spark the Wires', icon: 'car-key', hint: POUR_LOOKS.rpm.hint, params: { art: 'rpm' } },
  liquor_store: { engine: 'count', art: 'register', title: 'Empty the Drawer', icon: 'banknote', hint: countHint('tape'), params: { label: 'tape', scale: 2 } },
  kneecap: { engine: 'count', art: 'roll', title: 'Count What He Owes', icon: 'money-stack', hint: countHint('owes'), params: { label: 'owes', scale: 2 } },
  protection: { engine: 'count', art: 'envelope', title: 'Count the Envelope', icon: 'envelope', hint: countHint('owes'), params: { label: 'owes', scale: 3 } },
  card_game: { engine: 'count', art: 'roll', title: 'Count the Pot', icon: 'money-stack', hint: countHint('take'), params: { label: 'take', scale: 4 } },
  loan_shark: { engine: 'count', art: 'envelope', title: 'Count the Vig', icon: 'envelope', hint: countHint('owes'), params: { label: 'owes', scale: 3 } }
});

describe('the owner\'s rule: no tap-on-cue game a player can reach', () => {
  test('every job of every racket deals a grown-up round; the NEEDLE and the WHACK are nobody\'s', () => {
    for (const op of OPS) {
      const k = workSkin(op, newState(ROXIE));
      assert.ok(!ARCADE.includes(k.engine), `${op.id}: ${k.engine}`);
      assert.ok(k.on, `${op.id} is open`);
    }
    for (const [cat, k] of Object.entries(WORK_SKINS)) {
      assert.ok(!ARCADE.includes(k.engine), cat);
      for (const [id, j] of Object.entries(k.jobs)) assert.ok(typeof j === 'string' || !ARCADE.includes(j.engine), id);
    }
    // Dealt for real, on every job long enough for a round (with any job of an unknown racket counted as Street).
    for (const op of [...OPS.filter((o) => o.time >= 20), { id: 'gone', time: 60 }]) {
      const s = boss(ROXIE);
      const run = withRun(s, op.id, { planned: op.time * 1000 });
      const { play: p } = workIt(s, T0 + 1000, run.runId);
      assert.ok(!ARCADE.includes(p.engine), `${op.id}: ${p.engine}`);
    }
  });

  test('every tip on the street deals a grown-up round: the wallet on the LIFT, the snitch on the SCAN', () => {
    const want = { wallet: ['lift', 'coat'], engine: ['pour', 'rpm'], snitch: ['scan', 'tenement'], monte: ['monte', undefined] };
    for (const kind of Object.keys(TIP_KINDS)) {
      assert.deepEqual([TIP_KINDS[kind].engine, TIP_KINDS[kind].art], want[kind], kind);
      const s = offered(boss({ respect: 250, stash: 5000 }), kind);
      const { play: p } = takeTip(s, T0 + 1000);
      assert.equal(p.engine, want[kind][0], kind);
      assert.ok(!ARCADE.includes(p.engine), kind);
    }
  });

  test('no live kind but the drill names a tap-on-cue engine in its code', () => {
    assert.deepEqual([...KIND_IDS], ['work', 'tip', 'squeeze', 'chase', 'yard']);
    const dir = new URL('../server/game/kinds/', import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'drill.js');
    assert.ok(files.length >= 6, files.join(','));
    for (const f of files) {
      const code = readFileSync(new URL(f, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.doesNotMatch(code, /['"`](needle|whack)['"`]/, f);
    }
  });

  test('every word of a round a player can reach keeps clear of the needle, the whack and the red', () => {
    const lines = [];
    for (const op of OPS) {
      const k = workSkin(op, newState(ROXIE));
      lines.push(k.title, k.hint);
    }
    for (const K of Object.values(TIP_KINDS)) lines.push(K.name, K.move, K.hint, K.stamp, ...K.titles, ...K.lines, ...K.won, K.lost);
    lines.push(...Object.values(FIRST_TIP), ...PLAY_TEXTS.map((t) => t.text));
    lines.push(...Object.values(LIFT_LOOKS).flatMap((l) => [l.title, l.hint]), ...Object.values(SCAN_LOOKS).flatMap((l) => [l.title, l.hint]));
    lines.push(...Object.values(POUR_LOOKS).flatMap((l) => [l.title, l.hint]));
    for (const line of lines) assert.doesNotMatch(String(line), ARCADE_WORDS, line);
  });
});

describe('the mapping: every Street and Rackets job and its round', () => {
  test('the shared table gives each job its engine, art, title, medal, hint and options', () => {
    for (const [opId, m] of Object.entries(MAPPING)) {
      const k = workSkin(OPS_BY_ID[opId]);
      assert.deepEqual([k.engine, k.art, k.title, k.icon, k.hint], [m.engine, m.art, m.title, m.icon, m.hint], opId);
      assert.equal(k.on, true, opId);
      for (const [key, v] of Object.entries(m.params)) assert.equal(k.opts[key], v, `${opId}: opts.${key}`);
    }
    // Every other Rackets job counts the envelope, what he owes, in rackets money.
    for (const op of OPS.filter((o) => o.cat === 'rackets' && !MAPPING[o.id])) {
      const k = workSkin(op);
      assert.deepEqual([k.engine, k.art, k.title, k.opts.label, k.opts.scale], ['count', 'envelope', 'Count the Envelope', 'owes', 3], op.id);
    }
    // A Street job the table does not name counts the take.
    const other = workSkin({ id: 'new_job', cat: 'street' });
    assert.deepEqual([other.engine, other.art, other.title, other.opts.label, other.opts.scale], ['count', 'roll', 'Count the Take', 'take', 1]);
    // Narcotics, Arms, Nightlife and Heists as they were.
    assert.deepEqual(['corner', 'fence_pistols', 'avenue', 'jewelry'].map((id) => {
      const k = workSkin(OPS_BY_ID[id], newState(ROXIE));
      return [k.engine, k.art, k.title];
    }), [['pour', 'scale', 'Bag It'], ['sort', 'crates', 'Check the Crates'], ['sort', 'door', 'Work the Door'], ['dial', 'dial', 'Crack the Dial']]);
  });

  test('the round on the stage carries the look into its params: the art, the label, the scale, the coat', () => {
    for (const [opId, m] of Object.entries(MAPPING)) {
      const s = boss();
      // Lift Some Wallets (8 s) gets no round; a run planned long enough (an old save, a future change) shows its look.
      const run = withRun(s, opId, { planned: Math.max(20_000, OPS_BY_ID[opId].time * 1000) });
      const { play: p } = workIt(s, T0 + 1000, run.runId);
      assert.equal(p.engine, m.engine, opId);
      assert.deepEqual([p.skin.title, p.skin.icon, p.skin.art, p.skin.hint], [m.title, m.icon, m.art, m.hint], opId);
      assert.equal(p.params.art, m.art, `${opId}: the renderer's art`);
      for (const [key, v] of Object.entries(m.params)) assert.equal(p.params[key], v, `${opId}: params.${key}`);
      if (m.engine === 'count') {
        // The money looks like the job's: every bill a note of its scale.
        const notes = COUNT_SCALES[m.params.scale].notes;
        assert.ok(p.params.bills.every((b) => notes.includes(b.d)), `${opId}: ${p.params.bills.map((b) => b.d)}`);
      }
      if (m.engine === 'pour') {
        assert.equal(p.params.bags.length, 1, 'one key');
        assert.equal(p.params.bags[0].g, POUR_RPM.target, 'every engine runs to 8,000 r/min');
      }
    }
  });

  test('a job too short for any round never offers Work It; every other job can open its first round at the start', () => {
    for (const op of OPS) {
      const n = workRounds(op.time * 1000);
      if (op.time < 20) {
        assert.equal(n, 0, op.id);
        continue;
      }
      const k = workSkin(op);
      assert.ok(op.time * 1000 >= minLeftMs(k.engine, k.art), `${op.id}: ${op.time} s for a ${k.engine} round`);
    }
    const s = boss();
    const wallets = E.startOp(s, T0, rng(1), { opId: 'pickpocket', crewIds: [] }).result.run;
    assert.equal(wallets.work.n, 0, 'Lift Some Wallets runs itself');
    throwsGame(() => workIt(E.startOp(s, T0, rng(1), { opId: 'pickpocket', crewIds: [] }).state, T0 + 1000, wallets.runId), /runs itself/, 'no_round');
  });

  test('the new rounds\' timings: each from its engine\'s tested par and limit, none longer than the DIAL\'s', () => {
    assert.deepEqual(['count', 'lift', 'scan'].map((e) => roundMsOf(e)), [8000, 7000, 6000]);
    assert.equal(roundMsOf('pour', 'rpm'), 4000);
    assert.equal(roundMsOf('pour', 'scale'), WORK.roundMs.pour);
    assert.ok(Object.values(WORK.roundMs).every((ms) => ms <= WORK.roundMs.dial));
    // A typical honest round fits its figure: the countdown (at most 1.2 s) and the play.
    for (let seed = 1; seed <= 40; seed++) {
      const count = engineFor('count').gen(seed, { art: 'roll' });
      assert.ok(1200 + count.par <= roundMsOf('count'), `count par ${count.par}`);
      const scan = engineFor('scan').gen(seed, {});
      assert.ok(1200 + scan.par <= roundMsOf('scan'), `scan par ${scan.par}`);
      const rpm = engineFor('pour').gen(seed, { bags: 1, art: 'rpm' });
      const r = engineFor('pour').ideal(rpm);
      assert.ok(1200 + r.holds[0][1] + rpm.bags[0].drift <= roundMsOf('pour', 'rpm'), `rpm ${r.holds[0][1]}`);
      const lift = engineFor('lift').gen(seed, {});
      const best = engineFor('lift').ideal(lift);
      assert.ok(1200 + best.path.at(-1)[0] <= roundMsOf('lift'), `lift clears at ${best.path.at(-1)[0]}`);
    }
  });
});

describe('a practice round keeps the run bar\'s promise', () => {
  /** A new boss past the tutorial: every engine's practice round still to come. */
  function rookie() {
    const s = newState({ stash: 10_000 });
    s.flags.tutorialDone = true;
    return s;
  }
  /**
   * A PERFECT played at a human pace: the COUNT's right calls spread over its par and squared just inside it, each
   * POUR bag pressed 300 ms after it slides in, each SORT card called a second after it shows. → { inputs, ms: the
   * finish, from GO }
   */
  function humanPerfect(p) {
    const best = engineFor(p.engine).ideal(p.params);
    if (p.engine === 'count') {
      const n = best.calls.length;
      return { inputs: { calls: best.calls.map((c, i) => [Math.round(((i + 1) * (p.params.par - 300)) / (n + 1)), c[1]]), at: p.params.par - 50 }, ms: p.params.par + 250 };
    }
    if (p.engine === 'pour') {
      const holds = [];
      let from = 0;
      let end = 0;
      for (const bag of p.params.bags) {
        const down = from + 300;
        const up = down + Math.max(1, bag.hit - bag.drift);
        holds.push([down, up]);
        end = up + bag.drift;
        from = up + p.params.gapMs;
      }
      return { inputs: { holds }, ms: end + 250 };
    }
    if (p.engine === 'sort') {
      const calls = [];
      let at = 0;
      p.params.cards.forEach((card, i) => {
        const t = at + 1000;
        calls.push({ ...best.calls[i], at: t });
        at = t + p.params.gapMs;
      });
      return { inputs: { calls }, ms: calls.at(-1).at + 250 };
    }
    throw new Error(p.engine);
  }

  test('opened at its last moment and played PERFECT at the practice pace, it takes off at least what the bar said', () => {
    // The first Work It round a new boss meets is a practice COUNT on Sell Dime Bags: the demo and 1.5× the par.
    for (const opId of ['dime_bags', 'liquor_store', 'boost_car', 'package', 'fence_pistols']) {
      for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const s = rookie();
        const run = withRun(s, opId);
        const { until } = workRound(run, T0, 0, s.plays.seen);
        const k = workSkin(OPS_BY_ID[opId]);
        assert.equal(until, run.endsAt - minLeftMs(k.engine, k.art, true), opId);
        assert.equal(workRound(run, until, 0, s.plays.seen).state, 'ready', opId);
        assert.equal(workRound(run, until + 1, 0, s.plays.seen).state, 'lapsed', opId);
        const promised = perfectCut(run, until, 0, s.plays.seen);
        assert.ok(promised >= WORK.practiceCutMs, `${opId}: the bar promises ${promised}`);
        const st = workIt(s, until, run.runId, seed);
        assert.equal(st.play.params.practice, true, `${opId}: the first round on its engine and look is practice`);
        const { inputs, ms } = humanPerfect(st.play);
        const rep = E.finishPlay(st.state, st.play.goAt + ms, rng(1), { id: st.play.id, inputs }).result.report;
        assert.equal(rep.grade, 'PERFECT', `${opId} seed ${seed}`);
        const cut = -(rep.effects.find((e) => e.k === 'time')?.v ?? 0);
        assert.ok(cut >= promised, `${opId} seed ${seed}: promised ${promised} ms, took ${cut} ms off ("${rep.stamp}")`);
        assert.ok(rep.stamp.endsWith(spanClock(cut, { down: true })) && cut >= 1000, rep.stamp);
      }
    }
  });

  test('a seasoned boss gets the normal window; a rookie\'s Dime Bags stays open for its first 6 s', () => {
    const vet = boss();
    const rook = rookie();
    const a = withRun(vet, 'dime_bags');
    const b = withRun(rook, 'dime_bags');
    assert.equal(workRound(a, T0, 0, vet.plays.seen).until, T0 + 7000);
    assert.equal(workRound(b, T0, 0, rook.plays.seen).until, T0 + 6000);
    assert.equal(workRound(b, T0, 0).until, T0 + 7000, 'no counters: a seasoned boss');
    throwsGame(() => workIt(rook, T0 + 6001, b.runId), /Too late to work this one/, 'no_round');
  });

  test('each POUR look keeps its own practice round: the running engine\'s one key teaches nothing about the scale', () => {
    const s = rookie();
    const engine = workIt(s, T0 + 1000, withRun(s, 'boost_car').runId);
    assert.equal(engine.play.params.practice, true);
    const scale = workIt(engine.state, T0 + 5000, withRun(engine.state, 'package').runId);
    assert.equal(scale.play.params.practice, true, 'the scale after the rpm: practice, with its demo');
    assert.deepEqual([scale.state.plays.seen.pour, scale.state.plays.seen['pour:rpm'], scale.state.plays.seen['pour:scale']], [2, 1, 1]);
    // And the other way round: a boss who has only bagged on the scale meets the Running Engine tip with its demo.
    const bagger = rookie();
    Object.assign(bagger.plays.seen, { pour: 3, 'pour:scale': 3 });
    const tip = takeTip(offered(bagger, 'engine'), T0 + 1000);
    assert.deepEqual([tip.play.params.art, tip.play.params.practice], ['rpm', true]);
    assert.equal(tip.state.plays.seen['pour:rpm'], 1);
    const again = takeTip(offered(tip.state, 'engine', T0 + 600_000), T0 + 601_000);
    assert.equal(again.play.params.practice, false, 'once is enough');
  });
});

describe('the ceilings of PLAN §2 hold on the new rounds', () => {
  test('all PERFECT takes exactly 20% off every job, GOOD 60% of that, MISS nothing, whatever the engine', () => {
    assert.deepEqual([WORK.shave, WORK.good], [0.2, 0.6]);
    for (let n = 1; n <= 3; n++) {
      assert.ok(Math.abs(n * roundShare(n, 'PERFECT') - 0.2) < 1e-12, `${n} rounds`);
      assert.ok(Math.abs(roundShare(n, 'GOOD') - 0.6 * roundShare(n, 'PERFECT')) < 1e-12);
      assert.equal(roundShare(n, 'MISS'), 0);
    }
  });

  test('played for real: every round PERFECT takes exactly 20% off each COUNT and running-engine job', () => {
    for (const opId of ['dime_bags', 'boost_car', 'liquor_store', 'kneecap', 'protection', 'card_game']) {
      let s = boss();
      const planned = OPS_BY_ID[opId].time * 1000;
      const run = withRun(s, opId);
      let now = T0;
      for (let k = 0; k < run.work.n; k++) {
        const w = workRound(runOf(s, run.runId), now, lastWorkAt(s.active));
        assert.ok(['ready', 'wait'].includes(w.state), `${opId} round ${k + 1}: ${w.state}`);
        now = Math.max(now, w.at);
        const st = workIt(s, now, run.runId);
        const fin = play(st.state, st.play, 'PERFECT');
        assert.equal(fin.report.grade, 'PERFECT', opId);
        s = fin.state;
        now = fin.at;
      }
      assert.equal(runOf(s, run.runId).endsAt, T0 + planned - Math.round(planned * WORK.shave), `${opId}: exactly 20% off`);
      assert.equal(runOf(s, run.runId).work.done.join(''), 'P'.repeat(run.work.n));
    }
  });

  test('the Fat Wallet on the LIFT pays no more than 3.75 street minutes, its coats vary, Rosa\'s first one is camel', () => {
    const coats = new Set();
    for (const respect of [0, 60, 250]) {
      for (let seed = 1; seed < 30; seed++) {
        const o = offered(boss({ respect }), 'wallet', T0, seed).tips.offer;
        coats.add(o.coat);
        const rank = [0, 60, 250].indexOf(respect);
        assert.equal(o.cap, Math.round(TIPS.capSm * streetMinute(rank)));
        assert.ok(o.perfect <= o.cap + 1, `${o.perfect} ≤ ${o.cap}`);
      }
    }
    assert.deepEqual([...coats].sort(), ['camel', 'navy', 'tweed']);
    const s = poll(boss(), T0);
    const first = poll(s, T0 + TIPS.firstMs).tips.offer;
    assert.deepEqual([first.kind, first.coat, first.coach], ['wallet', 'camel', FIRST_TIP.coach]);
    const t = takeTip(poll(s, T0 + TIPS.firstMs), T0 + TIPS.firstMs + 1000);
    assert.equal(t.play.params.coat, 'camel', 'the camel coat Rosa named is the coat on the stage');
  });
});

describe('the copy of the new rounds', () => {
  test('every title, hint and coach line passes the copy check', () => {
    const titles = new Set();
    const hints = new Set();
    for (const op of OPS) {
      const k = workSkin(op, newState(ROXIE));
      titles.add(k.title);
      hints.add(k.hint);
    }
    assert.ok(copyCheck('work titles', [...titles], { max: 30 }));
    assert.ok(copyCheck('work hints', [...hints], { max: 80 }));
    for (const id of ['wallet', 'snitch']) {
      const K = TIP_KINDS[id];
      assert.ok(copyCheck(`tips.${id}`, { name: K.name, move: K.move, hint: K.hint, titles: K.titles, lines: K.lines, won: K.won, lost: K.lost, stamp: K.stamp }));
    }
    assert.ok(copyCheck('tips.first', { coach: FIRST_TIP.coach, line: FIRST_TIP.line, title: FIRST_TIP.title }, { max: 80 }));
    assert.deepEqual([TIP_KINDS.wallet.move, TIP_KINDS.wallet.stamp, TIP_KINDS.snitch.move, TIP_KINDS.snitch.stamp], ['Lift it', 'LIFTED', 'Find him', 'SPOOKED']);
  });
});

describe('the five features at once', () => {
  test('all five are live, and their phone texts read right', () => {
    for (const f of ['work', 'tip', 'squeeze', 'chase', 'yard']) assert.equal(isLive(f), true, f);
    assert.deepEqual(Object.keys(LIVE).sort(), ['chase', 'squeeze', 'tip', 'work', 'yard']);
    for (const t of PLAY_TEXTS) {
      assert.ok(isLive(t.feature), t.id);
      assert.ok(PHONE_TEXTS.some((p) => p.id === t.id), `${t.id} is on the phone`);
      assert.ok(copyCheck(`text ${t.id}`, t.text, { max: 140 }));
    }
    assert.deepEqual(PLAY_TEXTS.map((t) => [t.id, t.when]), [['nico.squeeze', 'rank:1'], ['nico.wheel', 'rank:2'], ['jail.call', 'jail']]);
  });

  test('one stage play at a time: a tip taken over a Work It round gives the round up, and the other way round', () => {
    const s = offered(boss(), 'wallet', T0 + 500);
    const run = withRun(s, 'protection');
    const w = workIt(s, T0 + 1000, run.runId);
    const t = takeTip(w.state, T0 + 1500);
    assert.equal(t.result.forfeited?.kind, 'work', 'the round was given up');
    assert.deepEqual(runOf(t.state, run.runId).work.done, ['F']);
    assert.equal(runOf(t.state, run.runId).endsAt, run.endsAt, 'nothing came off the clock');
    assert.equal(t.state.plays.open.kind, 'tip');
    // A Work It round over an open tip: the tip is fumbled with no heat of its own (an abandon, not a fumble).
    const s2 = offered(boss({ heat: 10 }), 'snitch', T0 + 500);
    const run2 = withRun(s2, 'card_game');
    const t2 = takeTip(s2, T0 + 1000);
    const w2 = workIt(t2.state, T0 + 1500, run2.runId);
    assert.equal(w2.result.forfeited?.kind, 'tip');
    assert.equal(w2.result.forfeited?.grade, 'FUMBLED');
    assert.ok(w2.state.heat <= t2.state.heat, 'no fumble heat for a round given up');
    assert.equal(w2.state.plays.open.kind, 'work');
  });

  test('the side plays never touch the stage: a squeeze graded over a Work It round leaves it open', () => {
    const s = boss({ respect: 100 });
    s.stats.opsSuccess = 3;
    const done = withRun(s, 'dime_bags', { startedAt: T0 - 20_000 });
    const job = withRun(s, 'card_game');
    const w = workIt(s, T0 + 1000, job.runId);
    const col = E.collectOp(w.state, T0 + 2000, rng(11), { runId: done.runId });
    const q = col.result.outcome.squeeze;
    assert.ok(q?.id, 'the collect dealt a squeeze');
    assert.equal(col.state.plays.open?.id, w.play.id, 'collecting another job leaves the open round alone');
    const sq = E.finishPlay(col.state, T0 + 3000, rng(5), { id: q.id, inputs: { holdMs: 400 } });
    assert.equal(sq.result.report.kind, 'squeeze');
    assert.equal(sq.state.plays.open?.id, w.play.id, 'the round is still on the stage');
    const fin = play(sq.state, w.play, 'PERFECT');
    assert.equal(fin.report.grade, 'PERFECT');
    assert.deepEqual(runOf(fin.state, job.runId).work.done, ['P']);
  });

  test('no tip spawns over an open round; the next poll after it does', () => {
    const s = boss();
    s.tips.n = 3;
    s.tips.lastKind = 'engine';
    s.tips.nextAt = T0 + 2000;
    const run = withRun(s, 'protection');
    const w = workIt(s, T0 + 1000, run.runId);
    assert.equal(poll(w.state, T0 + 3000).tips.offer, null, 'a round on the stage holds the street back');
    const fin = play(w.state, w.play, 'GOOD');
    assert.ok(poll(fin.state, fin.at + 1000).tips.offer, 'the street wakes up once the round is done');
  });

  test('a round left open when the boss goes to County does not count', () => {
    const s = boss();
    const run = withRun(s, 'card_game');
    const w = workIt(s, T0 + 1000, run.runId);
    imposeJail(w.state, T0 + 2000, 600, 500, 'test');
    const out = play(w.state, w.play, 'PERFECT');
    assert.equal(out.report.grade, null);
    assert.match(out.report.refused, /County/);
    assert.deepEqual(runOf(out.state, run.runId).work.done, ['F']);
    assert.equal(runOf(out.state, run.runId).endsAt, run.endsAt);
    assert.equal(out.report.next, undefined, 'no Next job › from a cell');
  });

  test('a tip round or a squeeze already in hand when the boss goes to County comes to nothing', () => {
    // A squeeze dealt on a clean collect, then a bust: he lets it go, and nothing changes.
    const s = boss({ respect: 100 });
    s.stats.opsSuccess = 3;
    const done = withRun(s, 'dime_bags', { startedAt: T0 - 20_000 });
    const col = E.collectOp(s, T0 + 100, rng(11), { runId: done.runId });
    const q = col.result.outcome.squeeze;
    assert.ok(q?.id, 'the collect dealt a squeeze');
    imposeJail(col.state, T0 + 200, 600, 500, 'test');
    const stash = col.state.stash;
    const sq = E.finishPlay(col.state, T0 + 900, rng(5), { id: q.id, inputs: { holdMs: 400 } });
    assert.deepEqual([sq.result.report.grade, sq.result.report.effects], ['FORFEIT', []]);
    assert.equal(sq.state.stash, stash, 'nobody haggles through the glass');
    assert.deepEqual(sq.state.plays.squeeze, []);
    // A Fat Wallet taken, then a bust: an abandon (no pay, no fumble heat on top of the take's).
    const t = takeTip(offered(boss(), 'wallet'), T0 + 500);
    imposeJail(t.state, T0 + 1000, 600, 500, 'test');
    const before = { stash: t.state.stash, heat: t.state.heat };
    const w = play(t.state, t.play, 'PERFECT');
    assert.equal(w.report.grade, 'FUMBLED');
    assert.deepEqual(w.report.effects, [{ k: 'heat', v: t.play.meta.heatAdded }], 'the take heat, nothing more');
    assert.equal(w.state.stash, before.stash);
    assert.ok(w.state.heat <= before.heat);
    // A Monte hand: LOST, the stake stays on the crate.
    const m = takeTip(offered(boss({ respect: 900 }), 'monte'), T0 + 500);
    imposeJail(m.state, T0 + 1000, 600, 500, 'test');
    const lost = play(m.state, m.play, 'PERFECT');
    assert.equal(lost.report.grade, 'LOST');
    assert.equal(lost.state.stash, m.state.stash);
  });

  test('County: no Work It, no tip, no squeeze; the call and the sirens still go through', () => {
    const s = offered(boss({ respect: 100 }), 'wallet', T0);
    s.stats.opsSuccess = 3;
    const run = withRun(s, 'card_game');
    const done = withRun(s, 'dime_bags', { startedAt: T0 - 20_000 });
    imposeJail(s, T0 + 500, 600, 500, 'test');
    throwsGame(() => workIt(s, T0 + 1000, run.runId), /^You can't work a job from County\.$/, 'jailed');
    throwsGame(() => takeTip(s, T0 + 1000), /gone/, 'play_gone');
    const later = poll(s, T0 + 2000);
    assert.equal(later.tips.offer, null, 'the offer goes, and nothing spawns in a cell');
    for (let t = T0 + 2000; t < T0 + 9 * 60_000; t += 60_000) assert.equal(poll(later, t).tips.offer, null);
    // The crew brings a finished job in: it pays, but nobody haggles through the glass.
    const col = E.collectOp(later, T0 + 3000, rng(11), { runId: done.runId });
    assert.equal(col.result.outcome.type, 'success');
    assert.equal(col.result.outcome.squeeze, undefined, 'no squeeze from County');
    assert.deepEqual(col.state.plays.squeeze || [], []);
    // Free again: the same collect is squeezed.
    const free = boss({ respect: 100 });
    free.stats.opsSuccess = 3;
    const job = withRun(free, 'dime_bags', { startedAt: T0 - 20_000 });
    assert.ok(E.collectOp(free, T0 + 3000, rng(11), { runId: job.runId }).result.outcome.squeeze?.id);
    // The call from County is a stage play like any other.
    const call = E.startPlay(col.state, T0 + 4000, rng(7), { kind: 'yard', ref: 'call' });
    assert.equal(call.result.play.engine, 'rotary');
  });

  test('the sirens over an open round: Floor it gives the round up, and the round\'s job keeps its clock', () => {
    const s = boss();
    delete s.plays.seen.junction; // the first chase is the tutorial: always on offer
    const job = withRun(s, 'card_game');
    const bust = withRun(s, 'pickpocket', { startedAt: T0 - 8000 });
    Object.assign(bust, { risk: 1, botch: 0, arrestChance: 0.35 });
    const w = workIt(s, T0 + 1000, job.runId);
    const col = E.collectOp(w.state, T0 + 2000, rng(3), { runId: bust.runId });
    const chase = col.state.plays.chase;
    assert.ok(chase, 'the bust is chaseable');
    assert.equal(col.state.plays.open?.id, w.play.id, 'the bust leaves the open round alone');
    const st = E.startPlay(col.state, T0 + 3000, rng(4), { kind: 'chase', ref: chase.id });
    assert.equal(st.result.forfeited?.kind, 'work');
    assert.deepEqual(runOf(st.state, job.runId).work.done, ['F']);
    assert.equal(st.result.play.engine, 'junction');
    assert.equal(runOf(st.state, job.runId).endsAt, job.endsAt);
  });

  test('a new round left on the stage expires on a tick like the rest: a MISS, and the job runs on', () => {
    const s = boss();
    const run = withRun(s, 'liquor_store');
    const w = workIt(s, T0 + 1000, run.runId);
    const gone = E.tick(w.state, w.play.deadline + 5 * 60_000, rng(1)).state;
    assert.equal(gone.plays.open, null);
    assert.deepEqual(runOf(gone, run.runId).work.done, ['M']);
    assert.equal(runOf(gone, run.runId).endsAt, run.endsAt);
  });
});
