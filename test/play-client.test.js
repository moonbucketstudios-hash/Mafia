// The play core on the client (PLAN §4.8): the kind hooks, the "Right now" rail, the fuse ring, the play stamps, and the
// promise that with every kind still a stub nothing on the existing pages changes. Rendered from real views.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { load, src, ROOT } from './client-env.js';

const { newState, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const E = await load('server/game/engine.js');
const { store } = await load('public/js/store.js');
const kinds = await load('public/js/play/kinds/index.js');
const rail = await load('public/js/play/rail.js');
const outcome = await load('public/js/outcome.js');
const common = await load('public/js/views/common.js');
const ops = (await load('public/js/views/ops.js')).default;
const hideout = (await load('public/js/views/hideout.js')).default;
const stage = await load('public/js/play/stage.js');
const SHARED = await load('shared/play/index.js');
const { isLive } = await load('shared/play/features.js');

const KIND_FILES = { work: 'work', tip: 'tips', squeeze: 'squeeze', chase: 'chase', yard: 'yard' };

/** Views worth rendering: a fresh boss, a job on the clock, one ready to collect, County, laying low. */
function views() {
  const out = { fresh: newState() };
  out.running = E.startOp(newState(), T0 - 2000, () => 0.5, { opId: 'pickpocket', crewIds: [] }).state;
  out.done = E.startOp(newState(), T0 - 3_600_000, () => 0.5, { opId: 'pickpocket', crewIds: [] }).state;
  out.jail = Object.assign(newState(), { jail: { until: T0 + 600_000, since: T0 - 1000 } });
  out.laylow = Object.assign(newState(), { layLowUntil: T0 + 600_000, layLowLockedUntil: T0 + 300_000 });
  return Object.entries(out).map(([name, s]) => [name, buildView(s, T0)]);
}

describe('play kinds: the hook slots', () => {
  test('every Release 1 kind has the full hook set, the ones still to ship as stubs, and on a fresh boss nothing says a word', () => {
    for (const [kind, file] of Object.entries(KIND_FILES)) {
      const k = kinds.kindOf(kind);
      assert.ok(k, kind);
      assert.match(src(`public/js/play/kinds/${file}.js`), new RegExp(`kind: '${kind}'`));
      for (const hook of ['runExtras', 'railCards', 'blockerExtras', 'pocketPill', 'outcomeExtra', 'stage']) assert.equal(typeof k[hook], 'function', `${kind}.${hook}`);
      // A kind that has shipped (its LIVE line flipped) brings its own stamps and actions; the rest stay empty.
      if (isLive(kind)) {
        assert.equal(typeof k.stamps, 'object', `${kind}.stamps`);
        assert.ok(Object.values(k.actions).every((f) => typeof f === 'function'), `${kind}.actions`);
        continue;
      }
      assert.deepEqual(k.stamps, {});
      assert.deepEqual(k.actions, {});
      assert.equal(kinds.stageLook({ kind, engine: 'needle' }, null, T0), null, kind);
      assert.equal(kinds.reportHook(kind), null, kind);
    }
    const [[, v]] = views();
    assert.equal(kinds.runExtras({ id: 'r1', opId: 'pickpocket' }, v, T0), '');
    assert.equal(kinds.blockerExtras('jail', v, T0), '');
    assert.equal(kinds.pocketPill(v, T0, { route: 'hideout' }), '');
    assert.deepEqual(kinds.railCards(v, T0), []);
    assert.deepEqual(kinds.outcomeExtra({ type: 'success' }, v), []);
    assert.equal(kinds.kindOf('nope'), null);
  });

  test('a hook that throws is skipped, not fatal', () => {
    const k = kinds.kindOf('work');
    const keep = k.runExtras;
    k.runExtras = () => { throw new Error('boom'); };
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(kinds.runExtras({ id: 'r1' }, null, T0), '');
    } finally {
      console.warn = warn;
      k.runExtras = keep;
    }
  });

  test('the rail sorts the kinds\' cards, ready ones first, and is gone when there are none', () => {
    const [[, v]] = views();
    assert.equal(rail.nowRail(v, T0), '');
    const tip = kinds.kindOf('tip');
    const yard = kinds.kindOf('yard');
    const keep = [tip.railCards, yard.railCards];
    tip.railCards = () => [{ key: 'tip-1', order: 2, html: '<b>Tip</b>' }, { key: 'bad' }];
    yard.railCards = () => [{ key: 'yard', order: 1, ready: true, html: '<b>Yard</b>' }];
    try {
      const html = rail.nowRail(v, T0);
      assert.match(html, /^<section class="nowrail" data-key="nowrail" aria-label="Right now">/);
      assert.ok(html.indexOf('now-yard') < html.indexOf('now-tip-1'), 'the ready card leads');
      assert.match(html, /class="nowcard is-ready" data-key="now-yard"/);
      assert.doesNotMatch(html, /now-bad/, 'a card without html is dropped');
      yard.railCards = () => [];
      assert.match(rail.nowRail(v, T0), /class="nowrail nowrail--one"/);
    } finally {
      [tip.railCards, yard.railCards] = keep;
    }
  });

  test('the fuse ring burns from its start to its end through live.js data-fuse', () => {
    const html = rail.fuseRing(T0, T0 + 60_000, '<b>1:00</b>', { size: 48, now: T0 + 15_000 });
    assert.match(html, new RegExp(`class="fuse" data-fuse="${T0}:${T0 + 60_000}"`));
    assert.match(html, /--fuse:0\.75/);
    assert.match(html, /--fuse-s:48px/);
    // Drawn without a `now`, the ring starts at the fill live.js keeps (the server's clock), not the device's.
    const keep = store.offset;
    store.offset = -30_000; // this device's clock runs 30 s fast
    try {
      const start = Date.now() + store.offset - 30_000;
      assert.match(rail.fuseRing(start, start + 60_000), /--fuse:0\.5\d*;/);
    } finally {
      store.offset = keep;
    }
    const live = src('public/js/live.js');
    assert.match(live, /querySelectorAll\('\[data-fuse\]'\)/);
    assert.match(live, /setProperty\('--fuse'/);
    assert.match(src('public/css/play.css'), /@property --fuse/);
  });
});

describe('play kinds: the existing pages are unchanged while every kind is a stub', () => {
  test('Operations, the Hideout and every job row carry no play markup', () => {
    // A shipped kind (its LIVE switch on) draws its own markup, and its test file checks where; here every kind is
    // held to a stub, so the pages must be exactly today's.
    const muted = kinds.KINDS.filter((k) => isLive(k.kind)).map((k) => [k, { ...k }]);
    for (const [k] of muted) Object.assign(k, { runExtras: () => '', railCards: () => [], blockerExtras: () => '', pocketPill: () => '', outcomeExtra: () => null });
    try {
      for (const [name, v] of views()) {
        store.view = v;
        const pages = [ops.render({ view: v, now: T0, params: [] }), ops.render({ view: v, now: T0, params: ['street'] }), hideout.render({ view: v, now: T0, params: [] })];
        for (const run of v.state.active) pages.push(common.runRow(run, v, T0));
        for (const html of pages) {
          assert.doesNotMatch(String(html), /nowrail|nowcard|run__extra|banner__extra|banner--play|pocket-pill|data-fuse/, name);
        }
      }
    } finally {
      for (const [k, keep] of muted) Object.assign(k, keep);
      store.view = null;
    }
  });

  test('a kind\'s run extra takes the ETA\'s place on a running job and sits before Collect on a finished one', () => {
    const [, running] = views().find(([n]) => n === 'running');
    const [, done] = views().find(([n]) => n === 'done');
    const work = kinds.kindOf('work');
    const keep = work.runExtras;
    work.runExtras = () => '<button data-act="play-work">Work it</button>';
    try {
      const a = common.runRow(running.state.active[0], running, T0);
      assert.match(a, /<div class="run__extra"><button data-act="play-work">Work it<\/button><\/div>/);
      assert.doesNotMatch(a, /run__eta/);
      const b = common.runRow(done.state.active[0], done, T0);
      assert.ok(b.indexOf('run__extra') > 0 && b.indexOf('run__extra') < b.indexOf('Collect'), 'before Collect');
    } finally {
      work.runExtras = keep;
    }
  });
});

describe('play stamps and the stage', () => {
  test('the outcome stamps keep their looks and gain PERFECT, GOOD and MISS', () => {
    for (const type of ['success', 'botched', 'busted', 'raid', 'PERFECT', 'GOOD', 'MISS']) {
      assert.ok(outcome.STAMPS[type], type);
      assert.match(outcome.STAMPS[type].cls, /^stamp--/);
    }
    assert.equal(outcome.STAMPS.PERFECT.sound, 'cash');
    assert.equal(outcome.STAMPS.GOOD.sound, 'coins');
    assert.equal(outcome.STAMPS.MISS.sound, 'deny');
    const html = outcome.stampHtml('PERFECT', 'Perfect');
    assert.match(html, /^<div class="stamp stamp--perfect"><svg class="icon"[^>]*><use href="[^"]*#gi-checked-shield"><\/use><\/svg><span>Perfect<\/span><\/div>$/);
    assert.match(outcome.stampHtml('success', 'Clean job'), /^<div class="stamp stamp--success">.*#gi-[a-z-]+".*<span>Clean job<\/span><\/div>$/, 'the old stamps, as before');
    for (const cls of ['stamp--perfect', 'stamp--good', 'stamp--miss']) assert.match(src('public/css/play.css'), new RegExp(`\\.${cls} \\{`));
  });

  test('the stage opens on a modal kind of its own and only for a built engine', () => {
    assert.equal(typeof stage.openStage, 'function');
    assert.equal(stage.stageOpen(), false);
    const js = src('public/js/play/stage.js');
    assert.match(js, /kind: 'stage'/);
    assert.match(js, /e && !e\.stub && typeof e\.grade === 'function'/);
    assert.match(js, /post\('\/play\/finish', \{ id: play\.id, inputs \}/);
    assert.match(js, /post\('\/play\/forfeit', \{ id: play\.id \}/);
    assert.match(js, /startPlay\(rep\.kind \|\| play\.kind, next\.runId, \{ btn: e\.currentTarget \}\)/, 'Next job › starts the next round');
    assert.match(src('public/js/play/start.js'), /return act\('\/play\/start', startBody\(kind, ref\), rest\);/);
    assert.match(js, /export \{ preloadEngine, preloadEngines, startBody, startPlay \} from '\.\/start\.js';/);
    assert.match(js, /act\('\/play\/next', \{ id: rep\.id \|\| play\.id, choice:/);
    assert.match(js, /performance\.now\(\) \+ lead/, 'the time base runs from the server\'s goAt');
    assert.match(src('public/js/ui.js'), /dismissible && kind !== 'stage' \? ' data-modal-close'/, 'a stray click beside the stage never closes it');
    assert.ok(SHARED.engineFor('needle') && SHARED.engineFor('pour'));
  });

  test('the tap-on-cue engines are the drill\'s alone: the game never fetches them, the stage draws them for no other kind', async () => {
    const start = await load('public/js/play/start.js');
    assert.deepEqual([...start.DRILL_ONLY], ['needle', 'whack']);
    assert.match(src('public/js/play/start.js'), /if \(engineBuilt\(id\) && !DRILL_ONLY\.includes\(id\)\) preloadEngine\(id\);/);
    const js = src('public/js/play/stage.js');
    assert.match(js, /const barred = DRILL_ONLY\.includes\(play\.engine\) && play\.kind !== 'drill';\n\s*const engine = barred \? null : engineFor\(play\.engine\);/);
    assert.match(js, /const looks = \(!barred && LOOKS\[play\.engine\]\) \|\| \{\};/, 'nor its words');
    assert.match(js, /if \(!engine\) unavailable\('This round is not open yet\.'\);/, 'the round is given back');
    // The words the game's own looks show never ask for a tap on a cue.
    const looks = js.slice(js.indexOf('const LOOKS = {'), js.indexOf('const FIRST_ART'));
    for (const line of looks.split('\n').filter((l) => /hint: '/.test(l) && !/^\s*(needle|whack|sweep|gauge)\b/.test(l) && !/windows:/.test(l))) {
      assert.doesNotMatch(line, /tap when|needle|the red\b(?! queen)/i, line.trim());
    }
  });

  test('every engine has a look of its own, so a drill never falls back to "On the job" and "Tap"', async () => {
    const js = src('public/js/play/stage.js');
    const first = js.slice(js.indexOf('const FIRST_ART = {'), js.indexOf('};', js.indexOf('const FIRST_ART = {')));
    const looks = js.slice(js.indexOf('const LOOKS = {'), js.indexOf('const FIRST_ART'));
    for (const id of SHARED.ENGINE_IDS) {
      assert.match(first, new RegExp(`\\b${id}: '`), `${id} has a first art`);
      assert.match(looks, new RegExp(`^  ${id}: `, 'm'), `${id} has looks`);
    }
    // The Getaway's and Do Your Time's engines wear their kinds' words in the drill (and their practice hint).
    assert.match(js, /import \{ COPY as CHASE_COPY \} from '\.\/kinds\/chase\.js';\nimport \{ YARD_UI \} from '\.\/kinds\/yard\.js';/);
    assert.match(looks, /junction: \{ map: \{ title: 'The Getaway', icon: 'police-car', hint: CHASE_COPY\.stageHint \} \}/);
    assert.match(looks, /rotary: \{ phone: yardLook\(YARD_UI\.stage\.call, YARD_UI\.stage\.callPractice\) \}/);
    assert.match(looks, /guard: \{ visit: yardLook\(YARD_UI\.stage\.envelope, YARD_UI\.stage\.envelopePractice\) \}/);
    assert.match(js, /const \{ practice: practiceLook, \.\.\.base \} = looks\[art\] \|\|[^\n]*\n\s*const look = \{ \.\.\.base, \.\.\.\(practice && practiceLook\), \.\.\.skin, \.\.\.hook \};/);
    const { YARD_UI } = await load('public/js/play/kinds/yard.js');
    const { COPY } = await load('public/js/play/kinds/chase.js');
    for (const l of [YARD_UI.stage.call, YARD_UI.stage.callPractice, YARD_UI.stage.envelope, YARD_UI.stage.envelopePractice]) {
      assert.ok(l.title && l.icon && l.hint, 'a whole look');
      assert.doesNotMatch(l.hint, /tap when|needle|whack/i);
    }
    assert.equal(COPY.stageHint, 'Swipe away from the lights');
  });

  test('on an upright phone the HOLD drill\'s face and ring take the art\'s width', () => {
    const css = src('public/css/play-squeeze.css');
    const upright = css.slice(css.indexOf('the HOLD on the stage'), css.indexOf('@media (prefers-reduced-motion'));
    assert.match(upright, /@media \(max-width: 759px\) and \(min-height: 521px\) \{\n\s*\.holdstage \{ gap: 4cqw;[^}]*\}\n\s*\.holdstage__face \{ width: 52cqw; height: auto; aspect-ratio: 150 \/ 176; \}\n\s*\.holdstage__meter \{ width: 44cqw; height: auto; aspect-ratio: 1; \}/);
  });

  test('the time chip rounds a cut down to the second, the same as the stamp over it', async () => {
    const { spanClock } = await load('shared/play/skins.js');
    const js = src('public/js/play/stage.js');
    assert.match(js, /import \{ spanClock \} from '\/shared\/play\/skins\.js';/);
    assert.match(js, /time: \['stopwatch', `\$\{n < 0 \? '−' : '\+'\}\$\{spanClock\(n, \{ down: n < 0 \}\)\} on the clock`, n < 0\]/);
    // A Heists PERFECT that takes 16.1 s off stamps "PERFECT −0:16" (server/game/kinds/work.js), and the chip agrees.
    assert.equal(spanClock(-16100, { down: n0(-16100) }), '0:16');
    assert.equal(spanClock(-2400, { down: true }), '0:02');
    assert.equal(spanClock(-7500, { down: true }), '0:07', 'never more than was taken off');
    assert.equal(spanClock(12000, { down: n0(12000) }), '0:12');
    assert.equal(spanClock(1200, { down: n0(1200) }), '0:02', 'time added still rounds up');
    function n0(n) { return n < 0; }
  });

  test('a start asks for the reduced-motion pace only when the device wants reduced motion', () => {
    assert.deepEqual(stage.startBody('work', 'r12'), { kind: 'work', ref: 'r12' });
    assert.deepEqual(stage.startBody('tip'), { kind: 'tip' });
    assert.deepEqual(stage.startBody('work', 7), { kind: 'work', ref: '7' });
    const keep = window.matchMedia;
    window.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)', addEventListener() {} });
    try {
      assert.deepEqual(stage.startBody('work', 'r12'), { kind: 'work', ref: 'r12', reduced: true });
    } finally {
      window.matchMedia = keep;
    }
  });

  test('the stage reads the server\'s play: kind extras from meta, practice and the reduced pace from params', () => {
    const js = src('public/js/play/stage.js');
    assert.match(js, /meta\.round && meta\.of > 1 \? ` · Round \$\{meta\.round\} of \$\{meta\.of\}`/);
    assert.match(js, /typeof meta\.countdown === 'boolean' \? meta\.countdown : lead - \(practice \? 2000 : 0\) >= 1100/);
    assert.match(js, /const practice = !!params\.practice;/);
    assert.match(js, /const reduced = !!\(wantReduced \|\| params\.reduced\);/);
    assert.doesNotMatch(js, /play\.(round|of|countdown|practice)\b/, 'nothing the server does not send');
  });

  test('the stage\'s instant feedback runs the server\'s finish checks on the same inputs', () => {
    const js = src('public/js/play/stage.js');
    assert.match(js, /import \{ gradeRound \} from '\/shared\/play\/core\.js';/);
    assert.match(js, /graded = gradeRound\(engine, params, inputs, elapsed\);/);
    assert.match(src('server/game/play.js'), /return gradeRound\(E, play\.params, inputs, now - play\.goAt, \{ slackMs: PLAY\.futureSlackMs \}\);/);
    assert.doesNotMatch(js, /engine\.grade\(/, 'never the bare grade, which skips the timing rules');
  });

  test('the renderers draw with the engines\' own curves', () => {
    assert.match(src('public/js/play/engines/needle.js'), /import \{ needleAt, stopScore, closeOf, NEEDLE \} from '\/shared\/play\/needle\.js';/);
    assert.match(src('public/js/play/engines/needle.js'), /stopScore\(params\.stops\[stop\], u, near\)/, 'with the round\'s own close margin');
    assert.match(src('public/js/play/engines/pour.js'), /import \{ fillAt, POUR \} from '\/shared\/play\/pour\.js';/);
  });

  test('a finish that never comes back shows no grade of this page\'s own, and one answer per round', () => {
    const js = src('public/js/play/stage.js');
    // NO WORD (grey, an existing sound) in place of the page's own grade; a refused finish shows its reason, no stamp.
    assert.equal(outcome.STAMPS.NOWORD.cls, 'stamp--noword');
    assert.equal(outcome.stampOf('NOWORD').label, 'No word');
    assert.match(src('public/css/play.css'), /\.stamp--noword \{/);
    assert.match(js, /const type = error \? 'NOWORD' : rep\?\.grade \|\| 'MISS';/);
    assert.match(js, /const showStamp = error \? !!gradedHere : !!\(rep && !refused && rep\.grade\);/);
    assert.match(js, /This round may not have counted\./);
    // A stalled finish is a dead line: a time limit, one retry while the server still grades it, and a word on screen.
    assert.match(js, /post\('\/play\/finish', \{ id: play\.id, inputs \}, \{ quiet: true, timeoutMs: FINISH_TIMEOUT \}\)/);
    assert.match(js, /stageEl\.classList\.add\('is-sending'\)/);
    // The first tap on a result button holds the others until its request is back.
    assert.match(js, /if \(locked\) return;\n\s*lock\(\);\n\s*\/\/ The director opens the next stage/);
    assert.match(js, /if \(!d && m\.open\) unlock\(\);/);
  });

  test('a request with a time limit gives up as a dead line instead of hanging', async () => {
    const { post } = await load('public/js/api.js');
    const keep = globalThis.fetch;
    let aborted = false;
    globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
    });
    try {
      await assert.rejects(post('/play/finish', { id: 'p1', inputs: {} }, { quiet: true, timeoutMs: 20 }), (e) => e.code === 'timeout' && /in time/.test(e.message));
      assert.ok(aborted, 'the request itself is called off');
    } finally {
      globalThis.fetch = keep;
    }
    assert.match(src('public/js/actions.js'), /'timeout'/, 'a timed-out action refreshes the view like a dead line');
  });

  test('closing stops the round at once, and the page behind the stage waits for it', () => {
    const js = src('public/js/play/stage.js');
    assert.match(js, /onClosing: \(why\) => shut\(why\),/, 'no input counts while the sheet fades out');
    assert.match(src('public/js/ui.js'), /root\.classList\.add\('is-closing'\);\n(\s*\/\/.*\n)*\s*try \{ onClosing\?\.\(value\); \}/);
    assert.match(js, /if \(now\(\) > LATE_MOUNT\) \{\n\s*unavailable\('Lost the line\. Try again\.'\);/, 'a renderer up too late gives the round back');
    assert.match(js, /if \(state === 'loading' && t >= 0\) \{ text = 'Ready'; kind = 'ready'; \}/, 'never GO over a stage that is not up');
    assert.match(js, /if \(!byPress && held\(\) && r\?\.holdAcrossGo\) r\.press\?\.\(0\);/, 'a finger down at GO pours from GO');
    assert.match(src('public/js/play/engines/pour.js'), /holdAcrossGo: true/);
    assert.doesNotMatch(src('public/js/play/engines/needle.js'), /holdAcrossGo/, 'a tap is never invented');
    const main = src('public/js/main.js');
    assert.match(main, /if \(stageOpen\(\)\) \{/, 'no redraw behind an open stage');
    assert.match(main, /onStageClosed\(/);
  });

  test('the stage lays out by its cells: the cues cover the art, landscape puts the pad beside it', () => {
    const css = src('public/css/play.css');
    assert.match(css, /\.stage__area, \.stage__count, \.stage__early \{ grid-area: area; \}/);
    assert.match(css, /\.stage__early \{[^}]*visibility: hidden;/);
    assert.match(css, /\.stage\.is-early \.stage__early \{ visibility: visible; \}/);
    assert.match(css, /@media \(max-height: 520px\) and \(min-width: 560px\) \{[^@]*grid-template: "area thumb"/);
    assert.match(css, /\.stage\.has-result \.stage__thumb > \* \{ opacity: 0; \}/, 'no pad shows through the result');
    assert.match(css, /\.stage\.has-result:not\(:has\(\.stage__actions\)\) \.stage__thumb \{ background: none; box-shadow: none; \}/,
      'a round with no next step leaves no lit, empty console round its chips; one with buttons keeps it lit');
    assert.match(css, /\.stage \{[^}]*user-select: none;[^}]*-webkit-touch-callout: none;/);
  });

  test('only the stage surface turns off touch scrolling, and sounds are the existing ones', () => {
    const css = src('public/css/play.css');
    for (const m of css.matchAll(/([^{}]+)\{[^}]*touch-action:\s*none/g)) assert.match(m[1], /stage/, m[1].trim());
    const SOUNDS = new Set(['tap', 'press', 'deny', 'open', 'close', 'key', 'carriage', 'text', 'buzz', 'knock', 'coins', 'cash', 'sting', 'rankup', 'shot', 'busted']);
    for (const file of ['public/js/play/stage.js', 'public/js/play/engines/needle.js', 'public/js/play/engines/pour.js']) {
      for (const [, name] of src(file).matchAll(/sfx\('([a-z]+)'/g)) assert.ok(SOUNDS.has(name), `${file}: ${name}`);
      for (const [, name] of src(file).matchAll(/\[\s*'[A-Za-z ]+',\s*'([a-z]+)'\s*\]/g)) assert.ok(SOUNDS.has(name), `${file}: ${name}`);
    }
  });
});

describe('the client module graph', () => {
  // A kind's client file starts plays (play/start.js) and may open the stage itself (play/stage.js). Either import
  // used to close a cycle (outcome.js → kinds/index.js → the kind → stage.js → outcome.js) in which outcome.js read the
  // kinds' stamps before kinds/index.js had defined them, and the whole client failed to boot. Every way into the graph
  // is loaded first in a fresh process, on a copy where Work It's file imports both (it imports start.js of its own
  // and reaches stage.js lazily; the copy adds a static openStage import on top).
  test('a kind that imports startPlay and openStage loads from every entry point', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rl-graph-'));
    try {
      const root = fileURLToPath(ROOT);
      cpSync(join(root, 'public/js'), join(dir, 'public/js'), { recursive: true });
      cpSync(join(root, 'shared'), join(dir, 'shared'), { recursive: true });
      const work = join(dir, 'public/js/play/kinds/work.js');
      const code = readFileSync(work, 'utf8');
      assert.match(code, /^import \{ startPlay \} from '\.\.\/start\.js';$/m);
      assert.doesNotMatch(code, /^import .* from '\.\.\/stage\.js';$/m, 'Work It reaches stage.js lazily, so the phone may load it first');
      writeFileSync(work, `import { openStage as openStageToo } from '../stage.js';\n${code}\nexport const open = () => openStageToo;\n`);
      const base = pathToFileURL(`${dir}/`).href;
      for (const entry of ['views/common.js', 'play/kinds/index.js', 'outcome.js', 'play/stage.js', 'director.js', 'views/ops.js', 'views/hideout.js', 'shell.js', 'views/phone.js']) {
        const script = `
          import { register } from 'node:module';
          register('data:text/javascript,' + encodeURIComponent(\`export async function resolve(s, c, n) { return n(s.startsWith('/shared/') ? ${JSON.stringify(base)} + s.slice(1) : s, c); }\`));
          const classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
          globalThis.document = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: { classList, style: { setProperty() {}, removeProperty() {} } } };
          globalThis.window = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
          await import(${JSON.stringify(`${base}public/js/${entry}`)});
          const kinds = await import(${JSON.stringify(`${base}public/js/play/kinds/index.js`)});
          if (typeof kinds.actions['work-it'] !== 'function') throw new Error('the kind action is missing');
        `;
        assert.doesNotThrow(() => execFileSync(process.execPath, ['--input-type=module', '-e', script], { stdio: 'pipe' }), entry);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('play/start.js is a leaf: no stage, no outcome modal, no kinds', () => {
    const imports = [...src('public/js/play/start.js').matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
    assert.deepEqual(imports.sort(), ['../actions.js', '../util.js', '/shared/play/index.js']);
    assert.doesNotMatch(src('public/js/outcome.js'), /\.\.\.kindStamps/, 'the kinds\' stamps are read at draw time (stampOf)');
  });
});
