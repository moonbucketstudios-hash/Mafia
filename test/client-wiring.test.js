// Client wiring that the browser modules cannot be imported for here (they load /shared/... by absolute URL), so
// these read the source. Each one pins a fix for something a player hit.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (path) => readFileSync(new URL(`../public/js/${path}`, import.meta.url), 'utf8');

describe('client wiring', () => {
  test('postponing or reopening an event redraws the view too (the phone draws its own chips)', () => {
    const main = src('main.js');
    const line = main.split('\n').find((l) => l.includes('onDirectorChange('));
    assert.ok(line, 'main.js registers a director change handler');
    assert.match(line, /renderShell\(\)/);
    assert.match(line, /renderView\(\)/);
  });

  test("the tutorial's last button ends on the Street racket of Operations; Skip leaves the player where they are", () => {
    const dlg = src('dialogue.js');
    assert.match(dlg, /const finish = async \(toWork = false\)/);
    assert.match(dlg, /if \(toWork && .*\) location\.hash = '#\/ops\/street'/);
    assert.match(dlg, /if \(i >= steps\.length\) finish\(true\)/);
    assert.match(dlg, /dataset\.tut === 'skip'\) \{ finish\(\); return; \}/);
  });

  test('a card blocked only by full slots counts down calmly instead of showing the server reason in red', () => {
    const ops = src('views/ops.js');
    assert.match(ops, /err\.startsWith\('All operation slots are busy'\)/);
    assert.match(ops, /Your hands are full/);
    assert.match(ops, /data-cd="\$\{next\}"/);
  });

  test('a result with a play opens the stage at once, before any report, and pump lets the result land first', () => {
    const dir = src('director.js');
    assert.match(dir, /import \{ openStage \} from '\.\/play\/stage\.js';/);
    const handler = dir.slice(dir.indexOf('onResult((result) =>'));
    assert.ok(handler.indexOf('if (result.play) openStage(result.play);') > 0, 'the director opens the stage');
    assert.ok(handler.indexOf('openStage(result.play)') < handler.indexOf('outcomes.push'), 'before the operation reports queue');
    const pump = dir.slice(dir.indexOf('export async function pump()'));
    assert.ok(pump.indexOf('await null;') > 0 && pump.indexOf('await null;') < pump.indexOf('for (let guard'), 'the view and its result land together');
  });

  test('the play kinds plug into the pages, the pocket, the reports and the actions through their hook slots', () => {
    const main = src('main.js');
    assert.match(main, /import \{ actions as playActions \} from '\.\/play\/kinds\/index\.js';/);
    assert.match(main, /registerActions\(playActions\);/);
    assert.match(src('views/common.js'), /const extra = runExtras\(run, view, now\);/);
    const ops = src('views/ops.js');
    assert.match(ops, /\$\{nowRail\(v, now\)\}/);
    assert.match(ops, /extra: blockerExtras\('jail', v, now\)/);
    assert.match(ops, /extra: blockerExtras\('laylow', v, now\)/);
    assert.match(src('views/hideout.js'), /\$\{nowRail\(v, now\)\}/);
    const shell = src('shell.js');
    assert.match(shell, /const html = pocketPill\(store\.view, serverNow\(\), \{ route: current \}\);/);
    assert.match(shell, /renderPocketPill\(el\);/);
    const out = src('outcome.js');
    assert.match(out, /outcomeExtra\(o, v\)|outcomeExtra\(o, store\.view\)/);
    // The kinds' stamps plug in at draw time (stampOf), never by a spread while the modules load (an import cycle).
    assert.match(out, /if \(Object\.hasOwn\(kindStamps, type\)\) return kindStamps\[type\];/);
    assert.match(out, /const s = stampOf\(type\);/);
  });
});
