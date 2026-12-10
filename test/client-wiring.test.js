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
});
