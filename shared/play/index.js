// TEMP (client package P0-C): a stand-in for the server package's shared/play/index.js, so the dev sandbox can run.
// Engine id → engine (PLAN §4.2). Engines that are not built yet point to a stub that grades everything as not open.
import needle from './needle.js';
import pour from './pour.js';

export const ENGINE_IDS = ['needle', 'pour', 'sort', 'dial', 'whack', 'monte', 'hold', 'junction', 'rotary', 'guard'];

const stub = (id) => ({
  id,
  stub: true,
  bands: { perfect: Infinity, good: Infinity },
  minGapMs: 0,
  maxInputs: 0,
  gen: () => ({}),
  floorMs: () => 0,
  limitMs: () => 0,
  sanitize: () => null,
  grade: () => ({ ok: false, parts: [], score: 0, grade: 'MISS' })
});

const BUILT = { needle, pour };
export const ENGINES = Object.fromEntries(ENGINE_IDS.map((id) => [id, BUILT[id] || stub(id)]));

/** The engine for an id (a stub for any id not listed). */
export const engineOf = (id) => (Object.hasOwn(ENGINES, id) ? ENGINES[id] : stub(String(id)));
