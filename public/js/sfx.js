// Sound effects (docs/DESIGN.md "Sound"): short, original, synthesized sounds for taps, the phone, the typewriter,
// payouts, stings, promotions and the bust. The samples come from sfx-synth.js (rendered once per page, in a worker
// when the browser allows); which click or result plays what comes from sfx-rules.js.
//
// - Its own AudioContext ('interactive' latency, so taps are not late), created at the first user gesture and never
//   before: nothing plays on page load. The music (music.js) keeps its own context and element; effects never touch,
//   duck, pause or restart it. On iOS the audio session is 'ambient' (mixes with other apps, follows the silent switch).
// - On by default at a moderate volume; localStorage 'rl.sfx' = { on, vol }, set in Settings next to the music.
// - Silent while the tab is hidden; the context sleeps when hidden or idle and wakes on the next sound.
// - One delegated capture-phase click listener gives every button its tap ('press' for the red primary action,
//   'deny' for a refused or disabled one); views call sfx('name') or the small helpers below for everything else.
// - Without Web Audio every call is a quiet no-op.
import { HEAT_LEVELS } from '/shared/data.js';
import { heatLevel } from '/shared/formulas.js';
import { SOUNDS, renderSound } from './sfx-synth.js';
import {
  loadSfxPrefs, saveSfxPrefs, SFX_KEY, CLICKABLE, clickSound, outcomeSounds, effectsSound, phoneTransition, textSound,
  TypingGate, STAMP_AT
} from './sfx-rules.js';
import { esc, cls, prefersReducedMotion } from './util.js';
import { icon, modalOpen, SPRITE } from './ui.js';
import { registerActions } from './actions.js';
import { subscribe, economyAt } from './store.js';

const IDLE_SLEEP_MS = 30_000; // the context sleeps after this long without a sound
const DEV = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const store = () => { try { return window.localStorage; } catch { return null; } };

let prefs = loadSfxPrefs(store());
let ctx = null; // AudioContext, created at the first gesture (with effects on)
let out = null; // master GainNode: the volume
let rate = 48000; // render rate: the context's, within 22.05-48 kHz
const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
let unsupported = !AC;
let gestured = false; // the player has clicked, tapped or typed in this page
let gestureAt = -1e9; // performance.now() of the last trusted gesture
let uiAt = -1e9; // last button sound
let storyAt = -1e9; // last request for a story sound (payout, sting, bust…)
let bustUntil = 0; // the bust owns the stage until then (ms)
let quietUntil = 0; // the typewriter waits for a knock to finish (ms)
let idleTimer = 0;
let installed = false;
const buffers = new Map(); // name → AudioBuffer[] (one per variant), or a Promise while rendering
const lastAt = new Map(); // name → when it last played (ms), for each sound's minimum gap
const lastVariant = new Map();
const live = new Set(); // { src, gain, name, group } playing or scheduled

// Development only (localhost): window.__sfxLog lists every request ({ name, played, why, t }), window.__sfxStarted
// counts the sources really started, window.__sfxState() reports the context, for the browser checks.
function log(name, played, why = '') {
  if (!DEV) return;
  const l = (window.__sfxLog ||= []);
  l.push({ name, played, why, t: Math.round(performance.now()) });
  if (l.length > 300) l.splice(0, l.length - 300);
}
if (DEV) window.__sfxState = () => (ctx ? ctx.state : 'none');

// ───────────────────────────── the context ─────────────────────────────
/** True while the browser counts this moment as a user gesture (or cannot tell us). */
const activated = () => !navigator.userActivation || navigator.userActivation.isActive;

/** Creates the context (inside a user gesture: iOS needs that) the first time effects are wanted. */
function ensureContext() {
  if (ctx || unsupported || !prefs.on) return ctx;
  try { if (navigator.audioSession && navigator.audioSession.type === 'auto') navigator.audioSession.type = 'ambient'; } catch { /* not here */ }
  try {
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch { ctx = new AC(); }
    out = ctx.createGain();
    out.gain.value = prefs.vol;
    out.connect(ctx.destination);
    rate = Math.max(22050, Math.min(48000, Math.round(ctx.sampleRate) || 48000));
    // iOS: a silent one-sample buffer started inside the gesture unlocks the context for good
    const s = ctx.createBufferSource();
    s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
    s.connect(ctx.destination);
    s.start(0);
  } catch {
    ctx = null;
    out = null;
    unsupported = true;
    syncControls();
    return null;
  }
  warmUp();
  return ctx;
}

function resume() {
  if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return Promise.resolve();
  try { return Promise.resolve(ctx.resume()); } catch (e) { return Promise.reject(e); }
}

function sleep() {
  clearTimeout(idleTimer);
  if (!ctx || ctx.state !== 'running') return;
  try { ctx.suspend().catch(() => {}); } catch { /* ignore */ }
}

function sleepWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!live.size) sleep(); }, IDLE_SLEEP_MS);
}

// ───────────────────────────── rendering ─────────────────────────────
let worker = null;
let workerDead = false;
let nextId = 1;
const pending = new Map();

function startWorker() {
  if (worker) return true;
  if (workerDead || typeof Worker !== 'function') return false;
  try {
    worker = new Worker(new URL('./sfx-worker.js', import.meta.url), { type: 'module' });
  } catch {
    workerDead = true;
    return false;
  }
  worker.onmessage = (e) => {
    const { id, data, error } = e.data || {};
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error || !data) p.reject(new Error(error || 'no data'));
    else p.resolve(data);
  };
  worker.onerror = () => {
    workerDead = true;
    for (const p of pending.values()) p.reject(new Error('worker failed'));
    pending.clear();
    try { worker.terminate(); } catch { /* ignore */ }
    worker = null;
  };
  return true;
}

const askWorker = (name, variant) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  try { worker.postMessage({ id, name, rate, variant }); } catch (e) { pending.delete(id); reject(e); }
});

function toBuffers(list) {
  return list.map((data) => {
    const b = ctx.createBuffer(1, data.length, rate);
    b.getChannelData(0).set(data);
    return b;
  });
}

const renderHere = (name) => toBuffers(Array.from({ length: SOUNDS[name].variants }, (_, v) => renderSound(name, rate, v)));

/**
 * The buffers of a sound: an array when ready, else a Promise. Button and typewriter sounds take a few ms and are
 * rendered on the spot; the longer ones go to the worker (or render here when there is none).
 */
function load(name) {
  const have = buffers.get(name);
  if (have) return have;
  if (SOUNDS[name].group === 'ui' || !startWorker()) {
    const list = renderHere(name);
    buffers.set(name, list);
    return list;
  }
  const p = Promise.all(Array.from({ length: SOUNDS[name].variants }, (_, v) => askWorker(name, v)))
    .then((arrays) => toBuffers(arrays))
    .catch(() => renderHere(name))
    .then((list) => { buffers.set(name, list); return list; });
  buffers.set(name, p);
  return p;
}

/**
 * After the context exists: the long sounds queue in the worker at once (or render here in idle time when there is
 * none), and the short ones render here, one per idle moment, those a player hears first first.
 */
const FIRST = ['tap', 'press', 'key', 'deny', 'open', 'close', 'carriage'];
function warmUp() {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 60));
  const names = Object.keys(SOUNDS).sort((a, b) => (FIRST.indexOf(b) + 1 ? 1 : 0) - (FIRST.indexOf(a) + 1 ? 1 : 0) || FIRST.indexOf(a) - FIRST.indexOf(b));
  if (startWorker()) for (const n of names) if (SOUNDS[n].group === 'story') load(n);
  const queue = names.filter((n) => !buffers.has(n));
  const next = () => {
    const n = queue.shift();
    if (!n || !ctx) return;
    if (!buffers.has(n)) load(n);
    idle(next);
  };
  idle(next);
}

// ───────────────────────────── playing ─────────────────────────────
function why(name, def, now, free = false) {
  if (!prefs.on) return 'off';
  if (!gestured) return 'no-gesture';
  if (typeof document !== 'undefined' && document.hidden) return 'hidden';
  if (!ctx) return unsupported ? 'unsupported' : 'no-context';
  if (def.group === 'story' && name !== 'busted' && now < bustUntil) return 'busted';
  if (!free && now - (lastAt.get(name) ?? -1e9) < def.gap * 1000) return 'gap';
  return '';
}

function pickVariant(name, n) {
  if (n <= 1) return 0;
  let v = Math.floor(Math.random() * n);
  if (v === lastVariant.get(name)) v = (v + 1) % n;
  lastVariant.set(name, v);
  return v;
}

function fadeOut(item, sec = 0.02) {
  try {
    const t = ctx.currentTime;
    const g = item.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + sec);
    item.src.stop(t + sec + 0.005);
  } catch { /* already stopped */ }
}

/**
 * Starts a buffer source now (+delay s), with a touch of pitch and level variation. `cut` (s): fade it out after this
 * long (the first raps of a knock as a heartbeat). Returns the live item.
 */
function start(name, list, { delay = 0, variant, gain = 1, cut = 0 }) {
  if (!ctx || !out || !prefs.on) return null;
  const def = SOUNDS[name];
  const src = ctx.createBufferSource();
  src.buffer = list[(variant ?? pickVariant(name, list.length)) % list.length];
  const [cents, db] = def.vary;
  if (cents) src.playbackRate.value = 2 ** (((Math.random() * 2 - 1) * cents) / 1200);
  const g = ctx.createGain();
  g.gain.value = gain * 10 ** (-(Math.random() * db) / 20); // only ever quieter than the rendered peak
  src.connect(g);
  g.connect(out);
  const item = { src, gain: g, name, group: def.group };
  live.add(item);
  src.onended = () => {
    live.delete(item);
    try { src.disconnect(); g.disconnect(); } catch { /* ignore */ }
    if (!live.size) sleepWhenIdle();
  };
  const at = ctx.currentTime + Math.max(0, delay);
  try { src.start(at); } catch { live.delete(item); return null; }
  if (cut > 0) {
    try {
      g.gain.setValueAtTime(g.gain.value, at + Math.max(0, cut - 0.03));
      g.gain.linearRampToValueAtTime(0, at + cut);
      src.stop(at + cut + 0.005);
    } catch { /* plays out in full */ }
  }
  clearTimeout(idleTimer);
  if (DEV) { const c = (window.__sfxStarted ||= {}); c[name] = (c[name] || 0) + 1; }
  return item;
}

/**
 * Plays a sound by name (sfx-synth.js SOUNDS), `delay` seconds from now. Returns the live item when it started at
 * once, true when it will start shortly (a context waking up, a buffer still rendering), or null when it is not played
 * (effects off, no gesture yet, the tab hidden, the bust playing, too soon after the same sound). `sync`: play only
 * if it can start right now (the typewriter: a late key is worse than none). `free`: never mind the sound's minimum gap
 * (a heartbeat of knocks); `cut` (s): fade it out after this long.
 */
function play(name, { delay = 0, variant, gain = 1, sync = false, cut = 0, free = false } = {}) {
  const def = Object.hasOwn(SOUNDS, name) ? SOUNDS[name] : null;
  if (!def) return null;
  const now = performance.now();
  if (def.group === 'story') storyAt = now + delay * 1000;
  const no = why(name, def, now, free);
  if (no) { log(name, false, no); return null; }
  lastAt.set(name, now + delay * 1000);
  if (name === 'busted') {
    bustUntil = now + (delay + def.dur) * 1000;
    for (const it of live) if (it.group === 'story') fadeOut(it, 0.03);
  }
  if (name === 'knock') quietUntil = now + (delay + 0.42) * 1000;
  const running = ctx.state === 'running';
  const list = load(name);
  if (running && Array.isArray(list)) {
    log(name, true);
    return start(name, list, { delay, variant, gain, cut });
  }
  if (sync) {
    resume().catch(() => {});
    log(name, false, 'waking');
    return null;
  }
  // A context waking up (iOS, or after an idle sleep) or a buffer still rendering: play once ready, unless the moment
  // has passed (a sound half a second late reads as a glitch, not feedback).
  const due = now + delay * 1000;
  Promise.all([resume(), Promise.resolve(list)]).then(([, ready]) => {
    if (!prefs.on || document.hidden || performance.now() - due > 450) { log(name, false, 'late'); return; }
    if (def.group === 'story' && name !== 'busted' && performance.now() < bustUntil) { log(name, false, 'busted'); return; }
    start(name, ready, { delay: Math.max(0, (due - performance.now()) / 1000), variant, gain, cut });
  }).catch(() => log(name, false, 'failed'));
  log(name, true, 'deferred');
  return true;
}

/** Plays a sound effect by name. Returns whether it plays. Never throws. */
export function sfx(name, opts) {
  try { return !!play(name, opts); } catch { return false; }
}

// ───────────────────────────── game moments ─────────────────────────────
/** An operation report opened (outcome.js): its sound lands with the stamp; BUSTED wins over everything. */
export function sfxOutcome(o, { violent = false } = {}) {
  const stamp = prefersReducedMotion() ? 0 : STAMP_AT;
  for (const { name, at } of outcomeSounds(o, { violent, cash: economyAt().cash, stamp })) sfx(name, { delay: at });
}

/** A dialogue result's effect chips appear (dialogue.js). */
export function sfxEffects(effects) {
  const name = effectsSound(effects, { cash: economyAt().cash });
  if (name) sfx(name);
}

const knocked = new Set();
/** A dialogue event opens (dialogue.js): someone knocks, once per event (not again when it is reopened). */
export function sfxEvent(ev) {
  const key = `${ev?.id}:${String(ev?.text || '').length}`;
  if (knocked.has(key)) return;
  knocked.add(key);
  sfx('knock');
}

/** New texts arrived (main.js): a ping on the phone, the vibration anywhere else. */
export function sfxTexts(fresh) {
  if (fresh?.length) sfx(textSound(location.hash));
}

/**
 * Key sounds for one typewriter run (dialogue.js typewriter()): at(shown, text) as the text grows, end(complete) when
 * it is skipped (false) or done (true). Rate-limited (sfx-rules.js TypingGate), quiet, cut the moment the text is
 * skipped or completed, with a small carriage return when a line finishes by itself. Stops if `el` leaves the page.
 */
export function typingSound(el) {
  const gate = new TypingGate();
  const mine = new Set();
  let over = false;
  if (ctx && prefs.on) load('key'); // render before the first character, not in the middle of the first key
  const end = (complete) => {
    if (over) return;
    over = true;
    for (const it of mine) if (live.has(it)) fadeOut(it, 0.006);
    mine.clear();
    if (complete && gate.count >= 3 && (!el || el.isConnected)) sfx('carriage');
  };
  return {
    at(shown, text) {
      if (over) return;
      if (el && !el.isConnected) { end(false); return; }
      if (performance.now() < quietUntil) return;
      const tick = gate.feed(shown, text, performance.now() / 1000);
      if (!tick) return;
      const it = play('key', { variant: tick.variant, sync: true });
      if (it && typeof it === 'object') mine.add(it);
    },
    end
  };
}

// Heat climbing into a hotter band (Hot, Blazing, Federal) after an action: the sting, unless a report or a dialogue
// already speaks for the moment.
let heatSeen = null;
function onView(view) {
  const s = view?.state;
  if (!s) { heatSeen = null; return; }
  const band = HEAT_LEVELS.indexOf(heatLevel(Math.round(Math.max(0, Math.min(100, Number(s.heat) || 0)))));
  const rose = heatSeen && heatSeen.name === s.name && band > heatSeen.band && band >= 2;
  heatSeen = { name: s.name, band };
  if (!rose) return;
  const asked = performance.now();
  setTimeout(() => {
    if (storyAt > asked - 1500 || modalOpen()) return;
    sfx('sting');
  }, 450);
}

// ───────────────────────────── settings ─────────────────────────────
export const sfxPrefs = () => ({ ...prefs });

/** Turns the effects on or off (and remembers it). `preview`: play a press so the player hears the level. */
export function setSfx(on, { preview = false } = {}) {
  prefs.on = !!on;
  saveSfxPrefs(store(), prefs);
  if (prefs.on) {
    if (activated()) gestured = true;
    if (gestured && ensureContext()) {
      out.gain.setValueAtTime(prefs.vol, ctx.currentTime);
      resume().catch(() => {});
      if (preview) sfx('press');
    }
  } else {
    for (const it of live) fadeOut(it, 0.02);
  }
  syncControls();
}

/** Volume 0..1 (remembered), applied with a short ramp. */
export function setSfxVolume(v) {
  const vol = clamp01(Number(v) || 0);
  if (vol === prefs.vol) return;
  prefs.vol = vol;
  saveSfxPrefs(store(), prefs);
  if (ctx && out) {
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(vol, t + 0.05);
  }
  syncControls();
}

function toggleInfo() {
  if (unsupported) return { pressed: false, label: 'Effects unavailable', aria: 'Sound effects unavailable', ic: 'sound-off', state: 'is-unavailable', disabled: true };
  return prefs.on
    ? { pressed: true, label: 'Effects on', aria: 'Sound effects on', ic: 'sound-on', state: 'is-on', disabled: false }
    : { pressed: false, label: 'Effects off', aria: 'Sound effects off', ic: 'sound-off', state: 'is-off', disabled: false };
}

/**
 * The sound effects switch, a delegated data-act="sfx" button styled like the music's (`extra`: 'btn btn--ghost
 * music-btn--wide' in the Dossier, 'pswitch' in the phone's Settings app; `text`: show its label). The markup always
 * reflects the current state (morph()-safe).
 */
export function sfxToggle({ extra = '', key = '', text = false } = {}) {
  const t = toggleInfo();
  return `<button class="${cls('music-btn', extra, t.state)}" type="button" data-act="sfx" data-sfx="self"${key ? ` data-key="${esc(key)}"` : ''} aria-pressed="${t.pressed}" aria-label="${t.aria}" title="Sound effects"${t.disabled ? ' aria-disabled="true"' : ''}>${icon(t.ic)}${text ? `<span class="music-btn__text">${t.label}</span>` : ''}</button>`;
}

/** The effects' own labelled volume slider. */
export function sfxVolume({ label = 'Volume' } = {}) {
  const pct = Math.round(prefs.vol * 100);
  return `<div class="sound__vol">
      <label class="sound__label"><span>${label}</span><input class="range" type="range" min="0" max="100" step="1" value="${pct}" data-sfx-vol aria-label="Sound effects volume" aria-valuetext="${pct}%" style="--p:${pct}%"${unsupported ? ' disabled' : ''}></label>
      <span class="sound__pct" data-sfx-pct aria-hidden="true">${pct}%</span>
    </div>`;
}

/** Toggle + volume slider (the Dossier's Settings panel, under the music controls). */
export function sfxControls({ extra = '' } = {}) {
  return `<div class="${cls('sound sound--sfx', extra)}">
    ${sfxToggle({ extra: 'btn btn--ghost music-btn--wide', text: true })}
    ${sfxVolume()}
  </div>`;
}

function syncControls() {
  if (typeof document === 'undefined') return;
  const t = toggleInfo();
  for (const b of document.querySelectorAll('[data-act="sfx"]')) {
    b.setAttribute('aria-pressed', String(t.pressed));
    b.setAttribute('aria-label', t.aria);
    if (t.disabled) b.setAttribute('aria-disabled', 'true');
    else b.removeAttribute('aria-disabled');
    b.classList.remove('is-on', 'is-off', 'is-unavailable');
    b.classList.add(t.state);
    b.querySelector('use')?.setAttribute('href', `${SPRITE}#gi-${t.ic}`);
    const txt = b.querySelector('.music-btn__text');
    if (txt) txt.textContent = t.label;
  }
  const pct = Math.round(prefs.vol * 100);
  for (const r of document.querySelectorAll('input[data-sfx-vol]')) {
    if (document.activeElement !== r && r.value !== String(pct)) r.value = String(pct);
    r.setAttribute('value', String(pct));
    r.setAttribute('aria-valuetext', `${pct}%`);
    r.style.setProperty('--p', `${pct}%`);
    r.disabled = unsupported;
  }
  for (const o of document.querySelectorAll('[data-sfx-pct]')) o.textContent = `${pct}%`;
}

// ───────────────────────────── wiring ─────────────────────────────
/** Any trusted gesture: the page may make sound from now on; the context is created (or woken) inside it. */
function onGesture(e) {
  if (!e.isTrusted) return;
  gestureAt = performance.now();
  if (!activated()) return;
  gestured = true;
  if (!prefs.on || document.hidden || !ensureContext()) return;
  if (ctx.state !== 'running') resume().catch(() => {});
}

const recentGesture = () => performance.now() - gestureAt < 1000;

/** Every button's tap, decided by its classes and attributes (sfx-rules.js clickSound). */
function onClick(e) {
  if (!e.isTrusted && !recentGesture()) return; // a script's click() outside a gesture stays silent
  const t = e.target;
  const el = t && t.nodeType === 1 ? t.closest(CLICKABLE) : null;
  if (!el || el.closest('[data-sfx="off"]')) return;
  const name = clickSound(el);
  if (!name) return;
  uiAt = performance.now();
  sfx(name);
}

/** A disabled control gets no click at all: its refusal is heard on the pointer's release. */
function onPointerUp(e) {
  if (!e.isTrusted || e.button > 0) return;
  const t = e.target;
  const el = t && t.nodeType === 1 ? t.closest(CLICKABLE) : null;
  if (!el || !el.disabled || el.closest('[data-sfx="off"]')) return;
  uiAt = performance.now();
  sfx('deny');
}

/** Phone apps open and close with a glassy tick (a tap, a swipe of Esc, the dock), never on a redirect. */
function onHash(e) {
  const name = phoneTransition(e.oldURL, e.newURL);
  if (!name || !recentGesture() || performance.now() - uiAt < 150) return;
  sfx(name);
}

function onVisibility() {
  if (!ctx) return;
  if (document.hidden) {
    for (const it of live) fadeOut(it, 0.01);
    try { out.gain.setValueAtTime(0, ctx.currentTime); } catch { /* ignore */ }
    sleep();
  } else {
    try { out.gain.setValueAtTime(prefs.vol, ctx.currentTime); } catch { /* ignore */ }
  }
}

/** Another tab changed the setting: follow it. */
function onStorage(e) {
  if (e.key !== SFX_KEY) return;
  const next = loadSfxPrefs(store());
  if (!next.on && prefs.on) for (const it of live) fadeOut(it, 0.02);
  prefs = next;
  if (ctx && out) out.gain.setValueAtTime(prefs.vol, ctx.currentTime);
  syncControls();
}

/** Installs the listeners and the 'sfx' action. Call once at startup (main.js). */
export function initSfx() {
  if (installed) return;
  installed = true;
  const opts = { capture: true, passive: true };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click']) window.addEventListener(type, onGesture, opts);
  document.addEventListener('click', onClick, opts);
  document.addEventListener('pointerup', onPointerUp, opts);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('storage', onStorage);
  window.addEventListener('hashchange', onHash);
  document.addEventListener('input', (e) => {
    const r = e.target;
    if (r && r.nodeType === 1 && r.matches('input[data-sfx-vol]')) setSfxVolume(Number(r.value) / 100);
  });
  // Letting go of the slider plays a sample at the new level.
  document.addEventListener('change', (e) => {
    const r = e.target;
    if (r && r.nodeType === 1 && r.matches('input[data-sfx-vol]')) sfx('press');
  });
  registerActions({ sfx: () => setSfx(!prefs.on, { preview: true }) });
  subscribe(onView);
  syncControls();
}
