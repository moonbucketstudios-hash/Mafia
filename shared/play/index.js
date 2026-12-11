// Every play engine by id (docs/plays/README.md). The ten Release 1 ids are listed, then the engines added since; an
// engine that is not built yet points to a stub that grades everything as "not open". A feature package swaps its stub
// line for its import here (a new engine adds its id and its line), and touches nothing else in this file.
import { stubEngine } from './core.js';
import needle from './needle.js';
import pour from './pour.js';
import sort from './sort.js';
import dial from './dial.js';
import count from './count.js';

export const ENGINE_IDS = Object.freeze(['needle', 'pour', 'sort', 'dial', 'whack', 'monte', 'hold', 'junction', 'rotary', 'guard', 'count']);

export const ENGINES = Object.freeze({
  needle,
  pour,
  sort, // P1b: Work It, Check the Crates and Work the Door
  dial, // P1b: Work It, Crack the Dial
  whack: stubEngine('whack'), // P2: Street Tips, Snitch in the Window
  monte: stubEngine('monte'), // P2: Street Tips, Three-Card Monte
  hold: stubEngine('hold'), // P3: The Squeeze
  junction: stubEngine('junction'), // P4: The Getaway
  rotary: stubEngine('rotary'), // P5: Do Your Time, the phone call
  guard: stubEngine('guard'), // P5: Do Your Time, the envelope
  count // counting cash by hand: Work It's Street and Rackets rounds (docs/plays/README.md §7)
});

/** The engine with this id, or null (stubs included: check `engine.stub` for "not built yet"). */
export function engineFor(id) {
  return typeof id === 'string' && Object.hasOwn(ENGINES, id) ? ENGINES[id] : null;
}

/** True when the engine exists and is built (not a stub). */
export const engineBuilt = (id) => !!engineFor(id) && !engineFor(id).stub;
