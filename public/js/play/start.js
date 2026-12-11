// Starting a play, and fetching the renderers ahead of time (PLAN §4.8). A leaf module on purpose: it imports only the
// action runner, util.js and the shared engine list, never the stage or the outcome modal, so a kind's client file
// (play/kinds/<kind>.js) can start plays from its data-act actions without closing an import cycle through
// outcome.js → kinds/index.js → the kind → the stage → outcome.js. stage.js re-exports what it needs from here.
import { ENGINE_IDS, engineBuilt } from '/shared/play/index.js';
import { act } from '../actions.js';
import { prefersReducedMotion } from '../util.js';

/**
 * The tap-on-cue engines (the NEEDLE, the WHACK): the dev drill's and the sandbox's only. No feature deals them, so the
 * game never fetches them ahead (the sandbox loads them on use) and the stage draws them for the drill alone.
 */
export const DRILL_ONLY = Object.freeze(['needle', 'whack']);

const renderers = new Map();
/** The renderer module for an engine (loaded once, on first use: a new engine needs no change here). */
export function loadRenderer(id) {
  if (!/^[a-z]{2,16}$/.test(String(id))) return Promise.reject(new Error('Unknown engine.'));
  if (!renderers.has(id)) {
    renderers.set(id, import(`./engines/${id}.js`).then((m) => m.default || m.mount).catch((e) => {
      renderers.delete(id);
      throw e;
    }));
  }
  return renderers.get(id);
}
/** Fetches an engine's renderer ahead of time (a card that is about to start a play). */
export const preloadEngine = (id) => loadRenderer(id).catch(() => null);

/**
 * Fetches every built engine's renderer but the drill's while the browser is idle (after sign-in), so the first round of each never
 * waits on a download: the stage holds GO until its renderer is up, and a slow line would eat into the round.
 */
export function preloadEngines() {
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => { for (const id of ENGINE_IDS) if (engineBuilt(id) && !DRILL_ONLY.includes(id)) preloadEngine(id); });
}

/**
 * The body of POST /api/play/start: { kind, ref }, plus reduced: true when this device asks for reduced motion (an
 * engine may then deal a slower pace, never one that is easier in time).
 */
export function startBody(kind, ref) {
  return { kind, ...(ref == null ? {} : { ref: String(ref) }), ...(prefersReducedMotion() ? { reduced: true } : {}) };
}

/**
 * Starts a play from a button (a kind's data-act action, the stage's Next job ›): POST /api/play/start through act(),
 * so the view lands and the director opens the stage from the result. opts go to act ({ btn }); opts.engine, when the
 * kind knows which engine the round runs on, fetches its renderer while the request is out.
 */
export function startPlay(kind, ref, opts = {}) {
  const { engine, ...rest } = opts;
  if (engine) preloadEngine(engine);
  return act('/play/start', startBody(kind, ref), rest);
}
