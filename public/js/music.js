// Background music: "Smooth Criminals" (an original track supplied by the game's owner) looping quietly under the
// whole app: title screen, every view, dialogues, sign-in and sign-out (the app never reloads).
//
// Rules (docs/DESIGN.md "Audio"):
// - On by default at a modest volume; the choice is kept in localStorage 'rl.music' = { on, vol }.
// - Browsers only let sound start from a user gesture, so nothing is created or downloaded before the first one:
//   the first click / key / tap anywhere starts it (play() and the AudioContext inside that very handler, which iOS
//   requires), fading in. With the music off the MP3 is never requested.
// - Volume goes through Web Audio (one AudioContext, one MediaElementSource, a GainNode) because iOS ignores
//   element.volume; without Web Audio it falls back to element.volume. Every change is a short ramp: no clicks.
// - A hidden tab fades out and pauses; it comes back when the tab does. A file that will not load or decode turns
//   the music off for this visit, quietly (the toggle says it is unavailable). Every play() promise is caught.
// - The toggle shows what you hear: on (playing), paused (on, but silent: before the first gesture, blocked, or paused
//   by the OS) or off. Pressing it (or M) while paused starts the music instead of switching it off.
// - When the OS pauses the music (a call, another app took the audio focus, headphones unplugged), stray taps in the
//   page do not take the audio back: only the toggle, M, the OS media controls or coming back to the tab resume it.
// - On iOS the page's audio session is 'ambient': the music mixes with other apps' audio and follows the silent switch.
import { esc, cls } from './util.js';
import { icon, toast, SPRITE } from './ui.js';
import { registerActions } from './actions.js';

const SRC = '/assets/audio/smooth-criminals.mp3';
const KEY = 'rl.music';
const DEFAULT_VOL = 0.35;
const FADE_IN = 2.5; // seconds, from silence
const FADE_OUT = 0.5; // seconds, before a pause
const NUDGE = 0.12; // seconds, volume slider changes
const TITLE = 'Smooth Criminals';
const ARTIST = 'RED LEDGER';

const clamp01 = (v) => Math.min(1, Math.max(0, v));

let prefs = load();
let audio = null; // HTMLAudioElement, created at the first start (never while the music is off)
let ctx = null; // AudioContext (one per page)
let gain = null; // GainNode: the volume (null = element.volume fallback)
let playing = false; // we want sound out of the element right now
let failed = false; // the file could not be loaded or decoded: off for this visit
let held = false; // the OS / browser paused the element: wait for explicit intent, not just any tap
let token = 0; // bumps on every play/pause so a late promise from an older call is ignored
let pauseTimer = 0;
let fadeTimer = 0; // element.volume fallback ramps
let installed = false;

// ───────────────────────────── preferences ─────────────────────────────
function load() {
  let p = null;
  try { p = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch { p = null; }
  return {
    on: typeof p?.on === 'boolean' ? p.on : true,
    vol: typeof p?.vol === 'number' && Number.isFinite(p.vol) ? clamp01(p.vol) : DEFAULT_VOL
  };
}

function save() {
  try { window.localStorage.setItem(KEY, JSON.stringify({ on: prefs.on, vol: Math.round(prefs.vol * 100) / 100 })); } catch { /* private mode, blocked storage: keep it for this visit */ }
}

// ───────────────────────────── audio graph ─────────────────────────────
/** True while the browser counts this moment as a user gesture (or cannot tell us). */
const activated = () => !navigator.userActivation || navigator.userActivation.isActive;
const everActivated = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

/** Creates the element and the Web Audio graph. Must run inside a user gesture (synchronously). */
function build() {
  // iOS 16.4+: background music for a game mixes with other apps' audio and honours the silent switch, instead of
  // stopping the player's own music or podcast at the first tap (the default 'auto' takes over the audio).
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* not supported here */ }
  try {
    audio = new Audio();
  } catch {
    fail();
    return;
  }
  audio.preload = 'none';
  audio.loop = true;
  audio.addEventListener('error', fail);
  audio.addEventListener('pause', onElementPause);
  audio.addEventListener('play', onElementPlay);
  audio.src = SRC;

  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) {
    try {
      try { ctx = new AC({ latencyHint: 'playback' }); } catch { ctx = new AC(); }
      try { ctx.addEventListener('statechange', update); } catch { /* old webkitAudioContext */ }
      const g = ctx.createGain();
      g.gain.value = 0;
      const source = ctx.createMediaElementSource(audio); // exactly once for this element
      source.connect(g);
      g.connect(ctx.destination);
      gain = g;
    } catch {
      closeContext();
      gain = null;
    }
  }
  if (!gain) audio.volume = 0;
  setupMediaSession();
}

function resumeContext() {
  if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return;
  try { ctx.resume().catch(() => {}); } catch { /* not allowed yet: the next gesture tries again */ }
}

function suspendContext() {
  if (!ctx || ctx.state !== 'running') return;
  try { ctx.suspend().catch(() => {}); } catch { /* ignore */ }
}

function closeContext() {
  if (!ctx) return;
  try { ctx.close().catch(() => {}); } catch { /* ignore */ }
  ctx = null;
}

/** Sets the level at once (only while silent). */
function setLevel(v) {
  if (gain) {
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(v, t);
  } else if (audio) {
    clearInterval(fadeTimer);
    audio.volume = clamp01(v);
  }
}

/** Ramps the level from wherever it is now to `target` over `sec` seconds. */
function fadeTo(target, sec) {
  if (gain) {
    const p = gain.gain;
    const t = ctx.currentTime;
    const from = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(from, t);
    p.linearRampToValueAtTime(target, t + Math.max(0.02, sec));
    return;
  }
  if (!audio) return;
  clearInterval(fadeTimer);
  const from = audio.volume;
  const t0 = performance.now();
  const ms = Math.max(20, sec * 1000);
  fadeTimer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    try { audio.volume = clamp01(from + (target - from) * k); } catch { /* read-only volume (iOS) */ }
    if (k >= 1) clearInterval(fadeTimer);
  }, 30);
}

// ───────────────────────────── play / pause ─────────────────────────────
/**
 * Starts (or keeps) the music if the player wants it. `gesture`: we are inside a user-gesture handler, so the
 * element and the AudioContext may be created. `force`: play even in a hidden tab (an explicit OS media command).
 */
function play({ gesture = false, force = false } = {}) {
  if (!prefs.on || failed) return;
  if (document.hidden && !force) return;
  if (!audio) {
    if (!gesture || !activated()) return; // the first start needs a real gesture
    build();
    if (failed || !audio) return;
  }
  clearTimeout(pauseTimer);
  resumeContext();
  const fromSilence = audio.paused;
  const my = ++token;
  playing = true;
  if (fromSilence) setLevel(0);
  let p;
  try {
    p = audio.play();
  } catch (err) {
    playFailed(err, my);
    return;
  }
  // Fade in once sound really flows (buffering can take a moment), or right away when it already does.
  Promise.resolve(p).then(() => {
    if (my === token && playing) fadeTo(prefs.vol, FADE_IN);
  }, (err) => playFailed(err, my));
  update();
}

function playFailed(err, my) {
  if (my !== token) return; // a later play/pause already took over
  playing = false;
  const name = err?.name;
  // NotAllowedError: no gesture yet → wait silently for the next one. AbortError: a pause() interrupted it.
  if (name !== 'NotAllowedError' && name !== 'AbortError') fail();
  update();
}

/** Fades out, then pauses (and lets the audio device sleep). */
function stop(sec = FADE_OUT) {
  token += 1;
  const wasPlaying = playing;
  playing = false;
  if (!audio || failed) { update(); return; }
  clearTimeout(pauseTimer);
  if (wasPlaying || !audio.paused) {
    fadeTo(0, sec);
    pauseTimer = setTimeout(() => {
      if (playing || !audio) return;
      try { audio.pause(); } catch { /* ignore */ }
      suspendContext();
    }, sec * 1000 + 60);
  }
  update();
}

/** The file cannot be played: switch the music off for this visit, without retrying. */
function fail() {
  if (failed) return;
  failed = true;
  playing = false;
  held = false;
  token += 1;
  clearTimeout(pauseTimer);
  clearInterval(fadeTimer);
  if (audio) {
    audio.removeEventListener('error', fail);
    audio.removeEventListener('pause', onElementPause);
    audio.removeEventListener('play', onElementPlay);
    try { audio.pause(); } catch { /* ignore */ }
  }
  closeContext();
  gain = null;
  const ms = navigator.mediaSession;
  if (ms) {
    for (const a of ['play', 'pause', 'stop']) { try { ms.setActionHandler(a, null); } catch { /* ignore */ } }
    try { ms.playbackState = 'none'; } catch { /* ignore */ }
  }
  update();
}

// Something outside the page paused or resumed the element (the OS took the audio focus for a call or another app,
// a headset was unplugged). An outside pause is the player's or the OS's decision: the toggle shows "paused" and the
// music waits for explicit intent (the toggle, M, the OS media controls, or leaving and coming back to the tab).
function onElementPause() {
  if (!playing) return; // our own pause
  playing = false;
  held = true;
  token += 1;
  update();
}
function onElementPlay() {
  if (playing) return; // our own play
  if (prefs.on && !failed && !document.hidden) {
    playing = true;
    held = false;
    token += 1;
    resumeContext();
    fadeTo(prefs.vol, FADE_IN);
    update();
  } else {
    try { audio.pause(); } catch { /* ignore */ }
  }
}

/** Audible right now (or about to be: play() was called and the context runs). */
const audible = () => playing && audio && !audio.paused && (!ctx || ctx.state === 'running');

// ───────────────────────────── public API ─────────────────────────────
/** Turns the music on or off (and remembers it). */
export function setMusic(on, { gesture = false, force = false } = {}) {
  if (failed) return;
  held = false; // an explicit choice
  prefs.on = !!on;
  save();
  if (prefs.on) play({ gesture, force });
  else stop(FADE_OUT);
  update();
}

export const toggleMusic = (opts) => setMusic(!prefs.on, opts);

/**
 * The toggle button and the M key: while the music is on but silent ("paused": before the first gesture, after a
 * blocked play() or an OS pause) a press starts it, as the button shows; otherwise it flips the setting.
 */
function pressMusic() {
  if (failed) return;
  if (musicStatus() === 'waiting') setMusic(true, { gesture: true });
  else toggleMusic({ gesture: true });
}

/** Volume 0..1 (remembered). Applied with a short ramp while playing. */
export function setMusicVolume(v) {
  const vol = clamp01(Number(v) || 0);
  if (vol === prefs.vol) return;
  prefs.vol = vol;
  save();
  if (playing && audio) fadeTo(prefs.vol, NUDGE);
  syncSliders();
}

/**
 * 'off' | 'waiting' (on, but silent: before the first gesture, play() blocked, paused by the OS, an iOS audio
 * interruption, or the tab is hidden) | 'playing' | 'unavailable'
 */
export function musicStatus() {
  if (failed) return 'unavailable';
  if (!prefs.on) return 'off';
  return playing && !(ctx && ctx.state === 'interrupted') ? 'playing' : 'waiting';
}

export const musicPrefs = () => ({ ...prefs });

/**
 * A soft two-note text tone (the burner's first text). Only while the music is on and audible: the music toggle is
 * the game's one sound setting, and the AudioContext exists only after a gesture.
 */
export function textTone() {
  if (musicStatus() !== 'playing' || !ctx || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const peak = 0.05 + 0.1 * prefs.vol;
    for (const [freq, at] of [[987.77, 0], [1318.51, 0.12]]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(peak, t + at + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.32);
      osc.connect(g).connect(ctx.destination);
      osc.start(t + at);
      osc.stop(t + at + 0.36);
    }
  } catch { /* no tone */ }
}

// ───────────────────────────── controls (HTML builders) ─────────────────────────────
// The button tells the truth: pressed only while the music actually plays. "Paused" (on, silent) is not pressed,
// and pressing it starts the music (pressMusic).
function toggleInfo() {
  const st = musicStatus();
  if (st === 'unavailable') return { pressed: false, label: 'Music unavailable', title: 'Music unavailable', ic: 'sound-off', state: 'is-unavailable', disabled: true };
  if (st === 'playing') return { pressed: true, label: 'Music on', title: 'Music (M)', ic: 'sound-on', state: 'is-on', disabled: false };
  if (st === 'waiting') return { pressed: false, label: 'Music paused', title: 'Music (M)', ic: 'sound-on', state: 'is-paused', disabled: false };
  return { pressed: false, label: 'Music off', title: 'Music (M)', ic: 'sound-off', state: 'is-off', disabled: false };
}

/**
 * The music toggle: a real <button> handled by the delegated data-act system. Its markup always reflects the
 * current state, so a morph() re-render keeps it right; state changes also patch every toggle in the page.
 * opts.text adds a visible label next to the icon; opts.key sets data-key for morph().
 */
export function musicToggle({ extra = '', key = '', text = false } = {}) {
  const t = toggleInfo();
  return `<button class="${cls('music-btn', extra, t.state)}" type="button" data-act="music"${key ? ` data-key="${esc(key)}"` : ''} aria-pressed="${t.pressed}" aria-label="${t.label}" title="${t.title}"${t.disabled ? ' aria-disabled="true"' : ''}>${icon(t.ic)}${text ? `<span class="music-btn__text">${t.label}</span>` : ''}</button>`;
}

/** The labelled volume slider (kept in step with every other one by syncSliders). */
export function musicVolume({ label = 'Volume' } = {}) {
  const pct = Math.round(prefs.vol * 100);
  return `<div class="sound__vol">
      <label class="sound__label"><span>${esc(label)}</span><input class="range" type="range" min="0" max="100" step="1" value="${pct}" data-music-vol aria-valuetext="${pct}%" style="--p:${pct}%"${failed ? ' disabled' : ''}></label>
      <span class="sound__pct" data-music-pct aria-hidden="true">${pct}%</span>
    </div>`;
}

/** Toggle + labelled volume slider (Dossier → Sound). */
export function musicControls({ extra = '' } = {}) {
  return `<div class="${cls('sound', extra)}">
    ${musicToggle({ extra: 'btn btn--ghost music-btn--wide', text: true })}
    ${musicVolume()}
  </div>`;
}

function syncSliders() {
  const pct = Math.round(prefs.vol * 100);
  for (const r of document.querySelectorAll('input[data-music-vol]')) {
    // The slider being dragged already shows its own value.
    if (document.activeElement !== r && r.value !== String(pct)) r.value = String(pct);
    r.setAttribute('value', String(pct));
    r.setAttribute('aria-valuetext', `${pct}%`);
    r.style.setProperty('--p', `${pct}%`);
    r.disabled = failed;
  }
  for (const o of document.querySelectorAll('[data-music-pct]')) o.textContent = `${pct}%`;
}

function syncToggles() {
  const t = toggleInfo();
  for (const b of document.querySelectorAll('[data-act="music"]')) {
    b.setAttribute('aria-pressed', String(t.pressed));
    b.setAttribute('aria-label', t.label);
    b.setAttribute('title', t.title);
    if (t.disabled) b.setAttribute('aria-disabled', 'true');
    else b.removeAttribute('aria-disabled');
    b.classList.remove('is-on', 'is-paused', 'is-off', 'is-unavailable');
    b.classList.add(t.state);
    b.querySelector('use')?.setAttribute('href', `${SPRITE}#gi-${t.ic}`);
    const txt = b.querySelector('.music-btn__text');
    if (txt) txt.textContent = t.label;
  }
}

function update() {
  const st = musicStatus();
  document.documentElement.setAttribute('data-music', st);
  syncToggles();
  syncSliders();
  const ms = navigator.mediaSession;
  if (ms && audio && !failed) {
    try { ms.playbackState = playing ? 'playing' : 'paused'; } catch { /* ignore */ }
  }
}

// ───────────────────────────── Media Session ─────────────────────────────
function setupMediaSession() {
  const ms = navigator.mediaSession;
  if (!ms) return;
  try {
    if (typeof window.MediaMetadata === 'function') ms.metadata = new window.MediaMetadata({ title: TITLE, artist: ARTIST });
  } catch { /* ignore */ }
  const on = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* action not supported here */ } };
  on('play', () => setMusic(true, { force: true }));
  on('pause', () => setMusic(false));
  on('stop', () => setMusic(false));
}

// ───────────────────────────── wiring ─────────────────────────────
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** The M shortcut: plain M, not typed into a field, no modifier keys. */
function isShortcut(e) {
  if (e.type !== 'keydown' || (e.key !== 'm' && e.key !== 'M')) return false;
  if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || e.isComposing) return false;
  const t = e.target;
  if (t && t.nodeType === 1 && (t.isContentEditable || t.closest(TYPING))) return false;
  return true;
}

/**
 * Any activation-triggering gesture starts the music: the first one of the visit, or the next one after the browser
 * blocked play(). Not after the OS paused it (held): a stray tap must not take the audio back from another app.
 */
function onGesture(e) {
  if (!prefs.on || failed || held || document.hidden || audible()) return;
  if (isShortcut(e)) return; // M toggles instead
  const t = e.target;
  if (t && t.nodeType === 1 && t.closest('[data-act="music"]')) return; // the toggle decides for itself
  if (!activated()) return;
  play({ gesture: true });
}

function onKey(e) {
  if (!isShortcut(e)) return;
  if (failed) {
    toast('The music could not be loaded.', 'info', { ic: 'sound-off', ms: 2200 });
    return;
  }
  pressMusic();
  toast(prefs.on ? 'Music on' : 'Music off', 'info', { ic: prefs.on ? 'sound-on' : 'sound-off', ms: 1600 });
}

function onVisibility() {
  if (document.hidden) {
    if (playing) stop(FADE_OUT);
  } else if (audio && prefs.on && !failed && everActivated()) {
    held = false; // back in the tab: resume as if it had only been hidden
    play();
  }
}

/** Another tab changed the setting: follow it. */
function onStorage(e) {
  if (e.key !== KEY) return;
  const next = load();
  const volChanged = next.vol !== prefs.vol;
  prefs.vol = next.vol;
  if (next.on !== prefs.on) {
    prefs.on = next.on;
    held = false;
    if (prefs.on) play();
    else stop(FADE_OUT);
  } else if (volChanged && playing) {
    fadeTo(prefs.vol, NUDGE);
  }
  update();
}

/** Installs the listeners and the 'music' action. Call once at startup. */
export function initMusic() {
  if (installed) return;
  installed = true;
  const opts = { capture: true, passive: true };
  for (const type of ['click', 'keydown', 'pointerup', 'touchend']) window.addEventListener(type, onGesture, opts);
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('storage', onStorage);
  document.addEventListener('input', (e) => {
    const r = e.target;
    if (!r || r.nodeType !== 1 || !r.matches('input[data-music-vol]')) return;
    setMusicVolume(Number(r.value) / 100);
  });
  registerActions({ music: () => pressMusic() });
  update();
}
