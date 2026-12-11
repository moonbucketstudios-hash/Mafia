// Every play engine by id (docs/plays/README.md). All ten Release 1 ids are listed; an engine that is not built yet
// points to a stub that grades everything as "not open". A feature package swaps its stub line for its import here,
// and touches nothing else in this file.
import { stubEngine } from './core.js';
import needle from './needle.js';
import pour from './pour.js';
import whack from './whack.js';
import monte from './monte.js';
import hold from './hold.js';

export const ENGINE_IDS = Object.freeze(['needle', 'pour', 'sort', 'dial', 'whack', 'monte', 'hold', 'junction', 'rotary', 'guard']);

export const ENGINES = Object.freeze({
  needle,
  pour,
  sort: stubEngine('sort'), // P1b: Work It, Check the Crates and Work the Door
  dial: stubEngine('dial'), // P1b: Work It, Crack the Dial
  whack, // P2: Street Tips, Snitch in the Window
  monte, // P2: Street Tips, Three-Card Monte
  hold, // P3: The Squeeze
  junction: stubEngine('junction'), // P4: The Getaway
  rotary: stubEngine('rotary'), // P5: Do Your Time, the phone call
  guard: stubEngine('guard') // P5: Do Your Time, the envelope
});

/** The engine with this id, or null (stubs included: check `engine.stub` for "not built yet"). */
export function engineFor(id) {
  return typeof id === 'string' && Object.hasOwn(ENGINES, id) ? ENGINES[id] : null;
}

/** True when the engine exists and is built (not a stub). */
export const engineBuilt = (id) => !!engineFor(id) && !engineFor(id).stub;
