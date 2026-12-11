// The stage's gesture classifiers (public/js/gesture.js): tap or hold, swipe direction and its 40 px threshold,
// hold times, drag sampling every 50 ms, and cumulative rotation around a centre. Pure functions, run in node.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { load, src } from './client-env.js';

const g = await load('public/js/gesture.js');

describe('gesture: classify', () => {
  test('a short press that stays put is a tap; a long one is a hold', () => {
    assert.equal(g.classify({ dx: 0, dy: 0, ms: 90 }), 'tap');
    assert.equal(g.classify({ dx: 4, dy: -6, ms: g.TAP_MAX_MS }), 'tap');
    assert.equal(g.classify({ dx: 3, dy: 3, ms: g.TAP_MAX_MS + 1 }), 'hold');
    assert.equal(g.classify({ dx: 0, dy: 0, ms: 2400 }), 'hold');
  });

  test('travel past the threshold is a swipe when quick, a drag when slow; in between it is a drag', () => {
    assert.equal(g.classify({ dx: 60, dy: 0, ms: 180 }), 'swipe');
    assert.equal(g.classify({ dx: 0, dy: -40, ms: 180 }), 'swipe', 'exactly 40 px is enough');
    assert.equal(g.classify({ dx: 60, dy: 0, ms: 1500 }), 'drag');
    assert.equal(g.classify({ dx: 25, dy: 0, ms: 150 }), 'drag', 'past the slop but short of a swipe');
  });
});

describe('gesture: swipe', () => {
  test('the longer axis decides the direction; below 40 px there is no swipe', () => {
    assert.equal(g.swipeOf({ dx: 41, dy: 10, ms: 100 }).dir, 'right');
    assert.equal(g.swipeOf({ dx: -80, dy: 30, ms: 100 }).dir, 'left');
    assert.equal(g.swipeOf({ dx: 10, dy: -55, ms: 100 }).dir, 'up');
    assert.equal(g.swipeOf({ dx: -20, dy: 70, ms: 100 }).dir, 'down');
    assert.equal(g.swipeOf({ dx: 39, dy: 0, ms: 100 }), null);
    assert.equal(g.swipeOf({ dx: 30, dy: 30, ms: 100 }), null, 'a diagonal is measured on one axis');
    assert.equal(g.swipeOf({ dx: 30, dy: 0, ms: 100 }, { min: 20 }).dir, 'right', 'the threshold is a parameter');
  });

  test('velocity is distance over time in px/ms, never divided by zero', () => {
    const s = g.swipeOf({ dx: 120, dy: 0, ms: 200 });
    assert.equal(s.distance, 120);
    assert.equal(s.velocity, 0.6);
    assert.equal(g.swipeOf({ dx: 50, dy: 0, ms: 0 }).velocity, 50);
  });
});

describe('gesture: hold', () => {
  test('down and up times in whole ms, never a negative length', () => {
    assert.deepEqual(g.holdOf(120.4, 1310.6), { down: 120, up: 1311, ms: 1191 });
    assert.deepEqual(g.holdOf(500, 480), { down: 500, up: 500, ms: 0 });
  });
});

describe('gesture: drag', () => {
  test('samples at most every 50 ms, plus the release point', () => {
    const s = g.sampler(50);
    const kept = [];
    for (let t = 0; t <= 230; t += 10) if (s.push({ t, x: t, y: 0 })) kept.push(t);
    assert.deepEqual(kept, [0, 50, 100, 150, 200]);
    s.end({ t: 236, x: 236, y: 0 });
    assert.deepEqual(s.path.map((p) => p.t), [0, 50, 100, 150, 200, 236]);
    for (let i = 1; i < s.path.length; i++) assert.ok(s.path[i].t > s.path[i - 1].t);
  });

  test('a release at the time of the last sample adds nothing', () => {
    const s = g.sampler();
    s.push({ t: 0, x: 0, y: 0 });
    s.end({ t: 0, x: 5, y: 5 });
    assert.equal(s.path.length, 1);
  });
});

describe('gesture: rotate', () => {
  test('angles run clockwise on screen from three o\'clock', () => {
    assert.equal(g.angleAt(0, 0, 10, 0), 0);
    assert.equal(g.angleAt(0, 0, 0, 10), 90, 'down the screen is a quarter turn clockwise');
    assert.equal(Math.abs(g.angleAt(0, 0, -10, 0)), 180);
  });

  test('every step is taken the short way, across the ±180 seam', () => {
    assert.equal(g.turnBetween(170, -170), 20);
    assert.equal(g.turnBetween(-170, 170), -20);
    assert.equal(g.turnBetween(10, 40), 30);
  });

  test('whole turns add up: two laps clockwise are 720 degrees, one back is −360', () => {
    const lap = (dir, laps) => {
      const pts = [];
      for (let i = 0; i <= 36 * laps; i++) {
        const a = (dir * i * 10 * Math.PI) / 180;
        pts.push({ x: 100 + 50 * Math.cos(a), y: 100 + 50 * Math.sin(a) });
      }
      return pts;
    };
    assert.ok(Math.abs(g.rotationOf(lap(1, 2), 100, 100) - 720) < 1e-6);
    assert.ok(Math.abs(g.rotationOf(lap(-1, 1), 100, 100) + 360) < 1e-6);
  });
});

describe('gesture: capture() on the stage', () => {
  test('touch-action: none and the long-press guards live on the captured element only', () => {
    const js = src('public/js/gesture.js');
    assert.match(js, /el\.style\.touchAction = 'none'/);
    for (const type of ['contextmenu', 'selectstart', 'dragstart']) assert.ok(js.includes(`'${type}'`), type);
    assert.match(js, /setPointerCapture/);
    for (const file of ['public/css/app.css', 'public/css/screens.css', 'public/css/phone.css', 'public/css/play.css']) {
      const css = src(file).replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of css.matchAll(/([^{}]+)\{[^}]*touch-action:\s*none/g)) {
        assert.match(m[1], /stage/, `${file}: touch-action: none outside the stage (${m[1].trim()})`);
      }
    }
  });
});
