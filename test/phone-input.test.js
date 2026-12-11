// The phone home's input wiring (public/js/views/phone.js), driven through the listeners it registers: the pager is
// wired once per node however often the view re-renders (the 10-second poll, a banner's timers), a re-render neither
// yanks a page that a finger is moving nor ends a mouse drag, and the key that skips the boot does nothing else.
import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { load, storage } from './client-env.js';

// Record what the module listens to on document and window (client-env stubs them as no-ops).
const listeners = { document: [], window: [] };
for (const [name, target] of [['document', globalThis.document], ['window', globalThis.window]]) {
  target.addEventListener = (type, fn, opts) => listeners[name].push({ type, fn, capture: opts === true || !!opts?.capture });
  target.removeEventListener = (type, fn) => { listeners[name] = listeners[name].filter((l) => l.type !== type || l.fn !== fn); };
}
globalThis.document.getElementById ||= () => null; // the screen reader's live region (shell.js announce)
const on = (name, type, capture = false) => listeners[name].filter((l) => l.type === type && l.capture === capture).map((l) => l.fn);

const { newState, T0 } = await load('test/helpers.js');
const { buildView } = await load('server/game/view.js');
const { PHONE_TEXTS } = await load('shared/content.js');
const { store } = await load('public/js/store.js');
const phone = await load('public/js/views/phone.js');

function view({ booted = true } = {}) {
  const s = newState({ respect: 70, stash: 5000 });
  s.upgrades.burners = 1;
  const boot = PHONE_TEXTS.filter((t) => t.when === 'boot').map((t) => t.id);
  if (booted) s.phone = { booted: T0, got: Object.fromEntries(boot.map((id, i) => [id, T0 + i * 1000])), read: {} };
  const v = buildView(s, T0);
  store.view = v;
  return v;
}
const render = (v) => phone.default.render({ view: v, now: T0, params: [] });

/** A stand-in for the drawn pager inside its home screen, counting the listeners put on it. */
function fakeHome() {
  const count = { pager: 0, home: 0 };
  const classes = new Set(['hpager']);
  const home = { addEventListener: () => { count.home++; } };
  const pager = {
    scrollLeft: 0, clientWidth: 390, dataset: {}, listeners: {},
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    addEventListener(type, fn) { count.pager++; (this.listeners[type] ||= []).push(fn); },
    getBoundingClientRect: () => ({ left: 0, right: 390, width: 390 }),
    scrollTo({ left }) { this.scrollLeft = left; },
    closest: () => home,
    querySelectorAll: () => []
  };
  const root = { querySelector: (sel) => (sel === '.phome .hpager' ? pager : null), querySelectorAll: () => [] };
  return { root, pager, count, classes };
}
const after_ = (root) => phone.default.afterRender(root, { params: [] });

after(() => phone.default.leave());

describe('the home pager: wired once, left alone by a re-render', () => {
  test('a re-render adds no listeners and does not move a page the finger is moving', () => {
    render(view());
    phone.goHomePage(1); // the widgets were on screen when the home screen was drawn
    const { root, pager, count } = fakeHome();
    after_(root);
    assert.equal(pager.scrollLeft, 390, 'a fresh pager comes back on the page that was on screen');
    const wired = { ...count };
    assert.ok(wired.pager >= 4 && wired.home === 1);
    pager.scrollLeft = 275; // a finger is dragging back toward the apps
    for (let i = 0; i < 3; i++) {
      pager.dataset = {}; // what morph.js does to an attribute the markup does not carry
      after_(root); // the poll lands mid-swipe
    }
    assert.equal(pager.scrollLeft, 275, 'the page stays under the finger');
    assert.deepEqual(count, wired, 'no second set of listeners');
  });

  test('a mouse drag keeps its class (no snapping) through a re-render, and drops it once released', () => {
    const v = view();
    phone.goHomePage(0);
    const { root, pager, classes } = fakeHome();
    after_(root);
    pager.listeners.pointerdown[0]({ pointerType: 'mouse', button: 0, currentTarget: pager, clientX: 300, timeStamp: 0 });
    on('window', 'pointermove')[0]({ clientX: 210, timeStamp: 40 });
    assert.ok(classes.has('is-dragging'));
    assert.match(render(v), /<div class="hpager is-dragging" role="group" data-key="ph-pager"/, 'the markup keeps it while the drag lasts');
    on('window', 'pointerup')[0]({ clientX: 120, timeStamp: 80 });
    assert.equal(pager.scrollLeft, 390, 'a flick turns the page');
    assert.match(render(v), /<div class="hpager" role="group" data-key="ph-pager"/);
    assert.deepEqual(on('window', 'pointermove'), [], 'the window lets go of the mouse');
  });
});

describe('the boot', () => {
  test('the key that skips the boot does nothing else: the home screen opens on the apps', () => {
    phone.default.leave();
    storage.clear(); // this device has never booted the phone
    const v = view({ booted: false });
    render(v);
    const skip = on('document', 'keydown', true);
    assert.equal(skip.length, 1, 'the boot listens for a key while it plays');
    const e = { key: 'ArrowRight', repeat: false, defaultPrevented: false, target: globalThis.document.body, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; } };
    skip[0](e);
    assert.ok(e.defaultPrevented && e.stopped, 'the keystroke is spent on the skip');
    assert.deepEqual(on('document', 'keydown', true), [], 'the boot is over');
    for (const fn of on('document', 'keydown')) fn(e); // the home screen's arrow keys see it after the skip
    assert.match(render(v), /<button class="hdot is-on" type="button" data-act="home-page" data-page="0"/, 'still the first page');
  });
});
