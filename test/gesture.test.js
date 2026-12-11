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

describe('gesture: classify and swipeOf agree', () => {
  test('every press classify calls a swipe has a direction in swipeOf, diagonals included', () => {
    assert.equal(g.classify({ dx: 30, dy: 30, ms: 200 }), 'drag', '42 px on the diagonal, but no axis reaches 40');
    assert.equal(g.classify({ dx: 39, dy: -39, ms: 200 }), 'drag');
    assert.equal(g.classify({ dx: 40, dy: 40, ms: 200 }), 'swipe');
    for (let dx = -80; dx <= 80; dx += 3) {
      for (let dy = -80; dy <= 80; dy += 3) {
        for (const ms of [50, 300, 700, 900]) {
          const p = { dx, dy, ms };
          if (g.classify(p) === 'swipe') assert.ok(g.swipeOf(p), `${dx},${dy},${ms}`);
        }
      }
    }
  });
});

describe('gesture: drag end', () => {
  test('a release a fraction of a ms after the last sample adds no second sample at the same whole ms', () => {
    const s = g.sampler(50);
    s.push({ t: 0, x: 0, y: 0 });
    s.push({ t: 50, x: 1, y: 0 });
    s.end({ t: 50.4, x: 2, y: 0 });
    assert.deepEqual(s.path.map((p) => p.t), [0, 50]);
    s.end({ t: 50.6, x: 3, y: 0 });
    assert.deepEqual(s.path.map((p) => p.t), [0, 50, 51]);
  });
});

/** A stand-in element and pointer events for capture() under node. */
function fakeEl() {
  const listeners = {};
  const captured = new Set();
  const el = {
    style: {},
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    getBoundingClientRect: () => ({ left: 10, top: 20 }),
    setPointerCapture: (id) => captured.add(id),
    releasePointerCapture: (id) => captured.delete(id),
    fire(type, { id = 1, x = 0, y = 0, age = 0, pointerType = 'touch', button = 0 } = {}) {
      const e = { pointerId: id, pointerType, button, clientX: x + 10, clientY: y + 20, timeStamp: performance.now() - age, preventDefault() {} };
      for (const fn of listeners[type] || []) fn(e);
    },
    listeners,
    captured
  };
  return el;
}

describe('gesture: capture() timing and pointers', () => {
  test('an input is timed when the finger touched, not when its handler got to run', () => {
    const el = fakeEl();
    const got = [];
    let now = 1000;
    g.capture(el, { press: (i) => got.push(['press', i.t]), release: (i) => got.push(['release', i.t]) }, { clock: () => now });
    el.fire('pointerdown', { age: 30 }); // the main thread was busy for 30 ms
    now = 1200;
    el.fire('pointerup', { age: 0 });
    assert.ok(Math.abs(got[0][1] - 970) < 2, `press at ${got[0][1]}`);
    assert.ok(Math.abs(got[1][1] - 1200) < 2);
    assert.equal(g.eventAge({ timeStamp: performance.now() - 25 }) > 20, true);
    assert.equal(g.eventAge({ timeStamp: Date.now() }), 0, 'an epoch stamp is not on this time base');
    assert.equal(g.eventAge({}), 0);
  });

  test('one pointer at a time: a second finger takes over from a resting thumb', () => {
    const el = fakeEl();
    const got = [];
    const gest = g.capture(el, { press: (i) => got.push(['press', i.id]), release: (i) => got.push(['release', i.id, i.cancelled]) }, { clock: () => 0 });
    el.fire('pointerdown', { id: 1 });
    el.fire('pointerdown', { id: 2 });
    assert.deepEqual(got, [['press', 1], ['release', 1, true], ['press', 2]]);
    assert.ok(gest.pressed);
    el.fire('pointerup', { id: 1 }); // the thumb lifts later: already let go
    el.fire('pointerup', { id: 2 });
    assert.deepEqual(got.at(-1), ['release', 2, false]);
    assert.equal(gest.pressed, false);
  });

  test('multi: every pointer is followed on its own', () => {
    const el = fakeEl();
    const got = [];
    const gest = g.capture(el, { press: (i) => got.push(['press', i.id]), release: (i) => got.push(['release', i.id]), tap: (i) => got.push(['tap', i.id]) }, { clock: () => 0, multi: true });
    el.fire('pointerdown', { id: 1 });
    el.fire('pointerdown', { id: 2 });
    el.fire('pointerup', { id: 2 });
    assert.ok(gest.pressed, 'the first finger is still down');
    el.fire('pointerup', { id: 1 });
    assert.deepEqual(got, [['press', 1], ['press', 2], ['release', 2], ['tap', 2], ['release', 1], ['tap', 1]]);
    assert.equal(gest.pressed, false);
  });

  test('a diagonal flick short of 40 px on both axes is a drag, never a swipe without a direction', () => {
    const el = fakeEl();
    const got = [];
    g.capture(el, { swipe: (i) => got.push(['swipe', i.dir]), drag: () => got.push(['drag']) }, { clock: () => 0 });
    el.fire('pointerdown', { x: 100, y: 100 });
    el.fire('pointerup', { x: 130, y: 130 });
    el.fire('pointerdown', { x: 100, y: 100 });
    el.fire('pointerup', { x: 160, y: 110 });
    assert.deepEqual(got, [['drag'], ['swipe', 'right']]);
  });
});
