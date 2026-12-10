// Sound effects: every synthesized sound renders clean (length, level, no clipping, no clicks), the rules that pick a
// sound (clicks, reports, dialogue results, the phone, the typewriter's rate limit), the saved preference, and the
// browser module's wiring (it is served, its imports resolve, the views call it).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { SOUNDS, SOUND_NAMES, renderSound, soundLength, prng } from '../public/js/sfx-synth.js';
import {
  SFX_KEY, SFX_DEFAULT, loadSfxPrefs, saveSfxPrefs, CLICKABLE, clickSound, outcomeSounds, effectsSound, moneyGain,
  bigPayout, phoneApp, phoneTransition, textSound, TypingGate, STAMP_AT
} from '../public/js/sfx-rules.js';
import { boot } from './http-helpers.js';

const dB = (x) => 20 * Math.log10(x);
const peakOf = (a) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Loudest 50 ms RMS, in dBFS. */
function loudest(a, sr) {
  const w = Math.round(0.05 * sr);
  let acc = 0;
  let best = 0;
  for (let i = 0; i < a.length; i++) {
    acc += a[i] * a[i];
    if (i >= w) acc -= a[i - w] * a[i - w];
    best = Math.max(best, acc);
  }
  return dB(Math.sqrt(best / w));
}

describe('sfx: synthesis', () => {
  test('the catalogue covers the game moments', () => {
    for (const name of ['tap', 'press', 'deny', 'open', 'close', 'key', 'carriage', 'text', 'buzz', 'knock', 'coins', 'cash', 'sting', 'rankup', 'busted']) {
      assert.ok(SOUNDS[name], name);
    }
    for (const [name, def] of Object.entries(SOUNDS)) {
      assert.ok(def.dur > 0 && def.dur <= 2.5, `${name}: duration`);
      assert.ok(def.peak <= -1, `${name}: peak at or below -1 dBFS`);
      assert.ok(def.variants >= 1 && Number.isInteger(def.variants), `${name}: variants`);
      assert.ok(['ui', 'story'].includes(def.group), `${name}: group`);
    }
    assert.ok(SOUNDS.busted.dur >= 1.5 && SOUNDS.busted.dur <= 2.5, 'BUSTED lasts 1.5-2.5 s');
  });

  for (const sr of [48000, 44100]) {
    test(`every sound and variant renders at ${sr} Hz: right length, not silent, unclipped, no click at either end`, () => {
      for (const name of SOUND_NAMES) {
        for (let v = 0; v < SOUNDS[name].variants; v++) {
          const a = renderSound(name, sr, v);
          const at = `${name}#${v}@${sr}`;
          assert.ok(a instanceof Float32Array, at);
          assert.equal(a.length, soundLength(name, sr), `${at}: length`);
          assert.equal(a.length, Math.round(SOUNDS[name].dur * sr), `${at}: length from the duration`);
          assert.ok(a.every(Number.isFinite), `${at}: finite samples`);
          const peak = peakOf(a);
          assert.ok(peak > 0.01, `${at}: audible (peak ${dB(peak).toFixed(1)} dBFS)`);
          assert.ok(dB(peak) <= -1 + 1e-6, `${at}: peak ${dB(peak).toFixed(2)} dBFS is above -1`);
          assert.ok(dB(peak) <= SOUNDS[name].peak + 1e-6, `${at}: peak at its own level or below`);
          assert.equal(a[0], 0, `${at}: starts at zero`);
          assert.ok(Math.abs(a[a.length - 1]) < 1e-6, `${at}: ends at zero`);
          // faded in and out: the first and last millisecond stay far below the peak
          const ms = Math.round(sr / 1000);
          assert.ok(peakOf(a.subarray(0, Math.round(ms / 4))) < peak * 0.5, `${at}: soft start`);
          assert.ok(peakOf(a.subarray(a.length - ms)) < peak * 0.05, `${at}: soft end`);
          const mean = a.reduce((s, x) => s + x, 0) / a.length;
          assert.ok(Math.abs(mean) < peak * 0.01, `${at}: no DC offset (${mean})`);
        }
      }
    });
  }

  test('renders are deterministic, variants differ', () => {
    assert.deepEqual(renderSound('cash', 48000, 0), renderSound('cash', 48000, 0));
    assert.deepEqual(renderSound('key', 48000, 2), renderSound('key', 48000, 2));
    assert.notDeepEqual(renderSound('key', 48000, 0), renderSound('key', 48000, 1));
    assert.deepEqual(renderSound('tap', 48000, 3), renderSound('tap', 48000, 0), 'variant numbers wrap');
    const r = prng(7);
    const s = prng(7);
    for (let i = 0; i < 5; i++) assert.equal(r(), s());
  });

  test('levels: UI ticks sit far below the payout, and BUSTED is the loudest of all', () => {
    const sr = 48000;
    const level = Object.fromEntries(SOUND_NAMES.map((n) => [n, loudest(renderSound(n, sr, 0), sr)]));
    for (const n of SOUND_NAMES) if (n !== 'busted') assert.ok(level.busted > level[n], `busted louder than ${n}`);
    for (const n of ['tap', 'deny', 'open', 'close', 'key']) {
      assert.ok(level[n] < level.busted - 20, `${n} at least 20 dB under BUSTED (${level[n].toFixed(1)} vs ${level.busted.toFixed(1)})`);
      assert.ok(level[n] < level.cash - 15, `${n} well under the payout`);
    }
    assert.ok(level.press > level.tap && level.press < level.tap + 10, 'a primary press is a little firmer than a tap');
    assert.ok(level.coins < level.cash, 'small payouts are the smaller cousin');
    assert.ok(level.key < level.tap, 'the typewriter sits under the words');
  });

  test('an unknown sound is an error, not silence', () => {
    assert.throws(() => renderSound('nope'), /Unknown sound/);
    assert.throws(() => renderSound('constructor'), /Unknown sound/);
  });
});

/** A minimal element for clickSound: attributes, classes, `disabled`. */
function el(attrs = {}, classes = '', { disabled = false } = {}) {
  return {
    disabled,
    classList: new Set(classes.split(/\s+/).filter(Boolean)),
    getAttribute: (k) => (Object.hasOwn(attrs, k) ? String(attrs[k]) : null)
  };
}

describe('sfx: clicks', () => {
  test('ghost, primary and disabled controls', () => {
    assert.equal(clickSound(el({}, 'btn btn--ghost btn--sm')), 'tap');
    assert.equal(clickSound(el({ 'data-act': 'hire' }, 'btn btn--primary')), 'press');
    assert.equal(clickSound(el({ 'data-act': 'plan' }, 'btn btn--ghost btn--accent btn--block')), 'press');
    assert.equal(clickSound(el({}, 'pill pill--primary')), 'press', 'the phone\'s primary pill');
    assert.equal(clickSound(el({}, 'pill pill--ghost')), 'tap');
    assert.equal(clickSound(el({}, 'pbtn pbtn--primary pbtn--stretch')), 'press', 'the phone kit\'s pill button');
    assert.equal(clickSound(el({}, 'pbtn pbtn--ghost')), 'tap');
    assert.equal(clickSound(el({}, 'btn btn--danger')), 'press');
    assert.equal(clickSound(el({}, 'btn btn--primary btn--lg nophone__cta')), 'press');
    assert.equal(clickSound(el({}, 'btn btn--primary', { disabled: true })), 'deny');
    assert.equal(clickSound(el({ 'aria-disabled': 'true' }, 'pill pill--primary')), 'deny');
    assert.equal(clickSound(el({ 'aria-busy': 'true' }, 'btn btn--primary')), 'deny');
    assert.equal(clickSound(el({}, 'btn btn--primary is-busy')), 'deny');
    assert.equal(clickSound(el({ role: 'button' }, 'card')), 'tap');
    for (const sel of ['button', '[data-act]', '[role="button"]', 'a.btn', 'a.pill', 'a.pbtn']) assert.ok(CLICKABLE.split(', ').includes(sel), sel);
  });

  test('silent controls and controls with their own sound', () => {
    assert.equal(clickSound(el({ 'data-sfx': 'off' }, 'btn btn--primary')), null);
    assert.equal(clickSound(el({ 'data-sfx': 'self', 'aria-disabled': 'true' })), null);
    assert.equal(clickSound(el({ 'data-act': 'collect' }, 'btn btn--primary')), null, 'the report plays the money');
    assert.equal(clickSound(el({ 'data-act': 'collect-all' }, 'btn btn--primary')), null);
    assert.equal(clickSound(el({ 'data-sfx': 'deny' }, 'btn')), 'deny');
    assert.equal(clickSound(el({ 'data-sfx': 'busted' }, 'btn')), 'tap', 'only button sounds can be named on a button');
    assert.equal(clickSound(null), null);
    assert.equal(clickSound({}), null);
  });
});

describe('sfx: reports, results, the phone', () => {
  test('an operation report plays its sound with the stamp; BUSTED wins over everything', () => {
    assert.deepEqual(outcomeSounds({ type: 'busted', rankUp: { to: {} }, payout: 9000 }), [{ name: 'busted', at: 0 }]);
    assert.deepEqual(outcomeSounds({ type: 'raid' }), [{ name: 'busted', at: 0 }]);
    assert.deepEqual(outcomeSounds({ type: 'botched', payout: 100 }), [{ name: 'sting', at: STAMP_AT }]);
    assert.deepEqual(outcomeSounds({ type: 'success', payout: 30 }, { cash: 30 }), [{ name: 'coins', at: STAMP_AT }]);
    assert.deepEqual(outcomeSounds({ type: 'success', payout: 1200 }, { cash: 1500 }), [{ name: 'cash', at: STAMP_AT }]);
    assert.deepEqual(outcomeSounds({ type: 'success', payout: 1200 }, { cash: 5e6 }), [{ name: 'coins', at: STAMP_AT }], 'small next to the empire');
    const violent = outcomeSounds({ type: 'success', payout: 1100, rankUp: { to: {} } }, { violent: true, cash: 1100, stamp: 0 });
    assert.deepEqual(violent.map((s) => s.name), ['shot', 'cash', 'rankup']);
    assert.ok(violent[1].at > violent[0].at && violent[2].at > violent[1].at, 'in order, never on top of each other');
    assert.deepEqual(outcomeSounds(null), []);
    assert.equal(bigPayout(499, 0), false);
    assert.equal(bigPayout(500, 500), true);
  });

  test('a dialogue result plays one sound for its effects', () => {
    assert.equal(effectsSound(['+$400', 'Jail 2h']), 'busted');
    assert.equal(effectsSound(['Respect +40', 'Promoted to Soldier']), 'rankup');
    assert.equal(effectsSound(['Respect +30', 'Nightlife racket open', 'Made The Wire']), 'rankup', "Roxie's word reads as a promotion");
    assert.equal(effectsSound(['+$2,000', 'Heat +5'], { cash: 2500 }), 'cash');
    assert.equal(effectsSound(['+$200'], { cash: 90_000 }), 'coins');
    assert.equal(effectsSound(['Heat +8']), 'sting');
    assert.equal(effectsSound(['Vinnie is gone']), 'sting');
    assert.equal(effectsSound(['Delia Ashe left Port Carmine']), 'sting', 'a story character walking out');
    assert.equal(effectsSound(['Delia joins your crew']), null);
    assert.equal(effectsSound(['-$500', 'Heat -10']), null);
    assert.equal(effectsSound([]), null);
    assert.equal(effectsSound(undefined), null);
    assert.equal(moneyGain('+$1,234'), 1234);
    assert.equal(moneyGain('+$1.2M'), 1_200_000);
    assert.equal(moneyGain('-$50'), null);
  });

  test('phone apps open and close; texts ping on the phone and buzz elsewhere', () => {
    assert.equal(phoneApp('http://x/#/phone'), '');
    assert.equal(phoneApp('http://x/#/phone/jobs/street'), 'jobs');
    assert.equal(phoneApp('http://x/#/street'), null);
    assert.equal(phoneApp('http://x/'), null);
    assert.equal(phoneTransition('http://x/#/phone', 'http://x/#/phone/crew'), 'open');
    assert.equal(phoneTransition('http://x/#/phone/crew', 'http://x/#/phone/jobs'), 'open');
    assert.equal(phoneTransition('http://x/#/phone/crew/recruit', 'http://x/#/phone'), 'close');
    assert.equal(phoneTransition('http://x/#/phone/msgs', 'http://x/#/phone/msgs/consigliere'), null, 'deeper in the same app');
    assert.equal(phoneTransition('http://x/#/hideout', 'http://x/#/phone/jobs'), null, 'the tab bar is not an app');
    assert.equal(textSound('#/phone/msgs'), 'text');
    assert.equal(textSound('#/hideout'), 'buzz');
  });
});

describe('sfx: the typewriter', () => {
  const run = (cps, chars, seed = 1) => {
    const gate = new TypingGate(prng(seed));
    const text = 'The docks are quiet tonight, boss. Too quiet. Somebody paid the harbor cops to look at the water. '.repeat(3).slice(0, chars);
    const ticks = [];
    // like requestAnimationFrame at 60 fps
    for (let t = 0; ; t += 1 / 60) {
      const n = Math.min(text.length, Math.floor(t * cps));
      const tick = gate.feed(n, text, t);
      if (tick) ticks.push({ n, t, ...tick, ch: text[n - 1] });
      if (n >= text.length) break;
    }
    return { ticks, text, gate };
  };

  test('at 75 characters a second: a key every 2-3 characters at most, never a machine-gun', () => {
    const { ticks, text, gate } = run(75, 240);
    assert.equal(gate.count, ticks.length);
    assert.ok(ticks.length >= 20, `it does clack (${ticks.length})`);
    assert.ok(ticks.length <= text.length / 3, `${ticks.length} keys for ${text.length} characters`);
    for (let i = 1; i < ticks.length; i++) {
      assert.ok(ticks[i].n - ticks[i - 1].n >= 2, 'two characters apart at least');
      assert.ok(ticks[i].t - ticks[i - 1].t >= 0.045 - 1e-9, 'never closer than 45 ms');
    }
    const perSecond = ticks.length / (text.length / 75);
    assert.ok(perSecond <= 22, `${perSecond.toFixed(1)} keys a second`);
  });

  test('at a slow pace: every 2 or 3 characters; varied keys; the space bar on spaces', () => {
    const { ticks } = run(12, 120, 3);
    for (let i = 1; i < ticks.length; i++) {
      const d = ticks[i].n - ticks[i - 1].n;
      assert.ok(d === 2 || d === 3, `step ${d}`);
    }
    const letters = ticks.filter((t) => t.variant < 4);
    for (let i = 1; i < letters.length; i++) if (ticks.indexOf(letters[i]) === ticks.indexOf(letters[i - 1]) + 1) assert.notEqual(letters[i].variant, letters[i - 1].variant, 'never the same key twice running');
    assert.ok(new Set(letters.map((t) => t.variant)).size >= 3, 'several key sounds');
    for (const t of ticks) assert.equal(t.variant >= 4, /\s/.test(t.ch), `"${t.ch}" → variant ${t.variant}`);
  });
});

/** Storage double: a Map behind getItem / setItem; `broken` throws like a full or blocked localStorage. */
function storage(initial = {}, { broken = false } = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    getItem: (k) => { if (broken) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (broken) throw new Error('blocked'); m.set(k, String(v)); }
  };
}

describe('sfx: the preference', () => {
  test('on by default at a moderate volume', () => {
    assert.deepEqual(SFX_DEFAULT, { on: true, vol: 0.6 });
    assert.deepEqual(loadSfxPrefs(storage()), { on: true, vol: 0.6 });
    assert.deepEqual(loadSfxPrefs(null), { on: true, vol: 0.6 });
    assert.deepEqual(loadSfxPrefs(storage({}, { broken: true })), { on: true, vol: 0.6 });
    assert.equal(SFX_KEY, 'rl.sfx');
    assert.notEqual(SFX_KEY, 'rl.music', 'its own setting, not the music\'s');
  });

  test('saved and read back; bad values fall back to the defaults', () => {
    const s = storage();
    assert.equal(saveSfxPrefs(s, { on: false, vol: 0.237 }), true);
    assert.equal(s.m.get(SFX_KEY), JSON.stringify({ on: false, vol: 0.24 }));
    assert.deepEqual(loadSfxPrefs(s), { on: false, vol: 0.24 });
    saveSfxPrefs(s, { on: true, vol: 7 });
    assert.deepEqual(loadSfxPrefs(s), { on: true, vol: 1 });
    assert.deepEqual(loadSfxPrefs(storage({ [SFX_KEY]: '{"on":"yes","vol":"loud"}' })), { on: true, vol: 0.6 });
    assert.deepEqual(loadSfxPrefs(storage({ [SFX_KEY]: 'not json' })), { on: true, vol: 0.6 });
    assert.deepEqual(loadSfxPrefs(storage({ [SFX_KEY]: '{"on":false,"vol":-3}' })), { on: false, vol: 0 });
    assert.equal(saveSfxPrefs(storage({}, { broken: true }), { on: true, vol: 0.5 }), false, 'private mode: no throw');
  });
});

// ───────────────────────────── the browser module ─────────────────────────────
const JS = fileURLToPath(new URL('../public/js/', import.meta.url));
const src = (path) => readFileSync(new URL(`../public/js/${path}`, import.meta.url), 'utf8');

/** The named imports of a module: [{ names, from }]. */
function importsOf(code) {
  const out = [];
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)) {
    out.push({ names: m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean), from: m[2] });
  }
  return out;
}

describe('sfx: the browser module', () => {
  let ctx;
  before(async () => { ctx = await boot(); });
  after(() => ctx.close());

  test('the modules parse', () => {
    for (const f of ['sfx.js', 'sfx-synth.js', 'sfx-rules.js', 'sfx-worker.js']) {
      const r = spawnSync(process.execPath, ['--check', `${JS}${f}`], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    }
  });

  test('they are served as JavaScript, and every name sfx.js imports exists where it imports it from', async () => {
    for (const f of ['sfx.js', 'sfx-synth.js', 'sfx-rules.js', 'sfx-worker.js']) {
      const res = await fetch(`${ctx.base}/js/${f}`);
      assert.equal(res.status, 200, f);
      assert.match(res.headers.get('content-type'), /javascript/, f);
      await res.arrayBuffer();
    }
    for (const file of ['sfx.js', 'sfx-worker.js']) {
      for (const { names, from } of importsOf(src(file))) {
        const url = from.startsWith('/') ? new URL(`..${from}`, new URL('../public/', import.meta.url)) : new URL(from, new URL(`../public/js/${file}`, import.meta.url));
        if (from.startsWith('/shared/')) {
          const mod = await import(new URL(`..${from}`, import.meta.url));
          for (const n of names) assert.ok(n in mod, `${file}: ${n} from ${from}`);
          continue;
        }
        const res = await fetch(`${ctx.base}${from.startsWith('/') ? from : `/js/${from.replace(/^\.\//, '')}`}`);
        assert.equal(res.status, 200, `${file} imports ${from}`);
        const code = readFileSync(url, 'utf8');
        for (const n of names) {
          assert.match(code, new RegExp(`export\\s+(?:async\\s+)?(?:function|const|let|class)\\s+${n}\\b|export\\s*\\{[^}]*\\b${n}\\b`), `${file}: ${n} is exported by ${from}`);
        }
      }
    }
  });

  test('the game calls it: clicks, typewriter, reports, results, events, texts, settings', () => {
    assert.match(src('main.js'), /\binitSfx\(\);/);
    assert.match(src('main.js'), /sfxTexts\(fresh\)/);
    const dlg = src('dialogue.js');
    assert.match(dlg, /const keys = typingSound\(el\)/);
    assert.match(dlg, /keys\.at\(n, text\)/);
    assert.match(dlg, /if \(n >= text\.length\) finish\(true\)/);
    assert.match(dlg, /keys\.end\(complete\)/);
    assert.match(dlg, /skip: \(\) => finish\(\)/, 'a skip is never a completed line');
    assert.match(dlg, /el\.classList\.remove\('is-typed'\)/, 'a new line starts untyped (Continue completes it before moving on)');
    assert.match(dlg, /sfxEvent\(ev\)/);
    assert.match(dlg, /sfxEffects\(res\.effects\)/);
    assert.match(src('outcome.js'), /sfxOutcome\(o, \{ violent: !!op\.violent \}\)/);
    assert.match(src('views/dossier.js'), /\$\{musicControls\(\)\}\s*\$\{sfxControls\(\)\}/, 'next to the music controls');
    const phone = src('views/phone.js');
    assert.match(phone, /musicVolume\(\)[\s\S]{0,400}sfxToggle\(\{ extra: 'pswitch'/, "the phone's Settings app: under the music");
    assert.match(phone, /\$\{sfxVolume\(\)\}/);
    assert.match(src('music.js'), /export function textTone\(\) \{\s*sfx\('text'\);/);
  });

  test('effects never reach for the music: no music import, no media elements', () => {
    const code = src('sfx.js') + src('sfx-synth.js') + src('sfx-rules.js');
    assert.doesNotMatch(code, /from '\.\/music\.js'/);
    assert.doesNotMatch(code, /new Audio\(|createMediaElementSource|\.pause\(\)/);
    assert.match(src('sfx.js'), /latencyHint: 'interactive'/);
  });
});
