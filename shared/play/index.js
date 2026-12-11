// Every play engine by id (docs/plays/README.md). The ten Release 1 ids are listed, then the engines added since
// (COUNT, LIFT and SCAN); an engine that is not built yet points to a stub that grades everything as "not open". A
// feature package swaps its stub line for its import here (a new engine adds its id and its line), and touches nothing
// else in this file.
import { stubEngine } from './core.js';
import needle from './needle.js';
import pour from './pour.js';
import sort from './sort.js';
import dial from './dial.js';
import whack from './whack.js';
import monte from './monte.js';
import hold from './hold.js';
import junction from './junction.js';
import rotary from './rotary.js';
import guard from './guard.js';
import count from './count.js';
import lift from './lift.js';
import scan from './scan.js';

export const ENGINE_IDS = Object.freeze(['needle', 'pour', 'sort', 'dial', 'whack', 'monte', 'hold', 'junction', 'rotary', 'guard', 'count', 'lift', 'scan']);

export const ENGINES = Object.freeze({
  needle,
  pour,
  sort, // P1b: Work It, Check the Crates and Work the Door
  dial, // P1b: Work It, Crack the Dial
  whack, // P2: the tap game Street Tips once played (dev only now: the drill and the sandbox)
  monte, // P2: Street Tips, Three-Card Monte
  hold, // P3: The Squeeze
  junction, // P4: The Getaway
  rotary, // P5: Do Your Time, the phone call
  guard, // P5: Do Your Time, the envelope
  count, // counting cash by hand: Work It's Street and Rackets rounds (docs/plays/README.md §7)
  lift, // Street Tips, the Fat Wallet, and Work It's pickpocket: draw it out of his coat
  scan // Street Tips, the Snitch: find the rat through binoculars
});

/** The engine with this id, or null (stubs included: check `engine.stub` for "not built yet"). */
export function engineFor(id) {
  return typeof id === 'string' && Object.hasOwn(ENGINES, id) ? ENGINES[id] : null;
}

/** True when the engine exists and is built (not a stub). */
export const engineBuilt = (id) => !!engineFor(id) && !engineFor(id).stub;

/**
 * The engines whose looks each keep a practice round of their own beside the engine's, by look (an unknown or missing
 * look is the engine's default, as its gen reads it): a SORT deck has its own tells (crates, door), and the POUR's two
 * looks are two different moves (two bags on the scale, one key in the ignition). Every other look shares its
 * engine's practice round (a COUNT's art, a LIFT's coat: the same move in another coat of paint).
 */
const OWN_PRACTICE = Object.freeze({
  sort: (look) => (look === 'door' ? 'door' : 'crates'),
  pour: (look) => (look === 'rpm' ? 'rpm' : 'scale')
});

/** The counter of a look's own practice round in s.plays.seen ('sort:door', 'pour:rpm'), or null when it has none. */
export const practiceKey = (engine, look) => (Object.hasOwn(OWN_PRACTICE, engine) ? `${engine}:${OWN_PRACTICE[engine](look)}` : null);

/**
 * True while the next counted round on this engine, in this look, is its practice round: nobody has played the engine
 * yet, or (for a look with its own) that look. `seen` is s.plays.seen, the server's or the view's (the same counters).
 */
export function practiceDue(seen, engine, look) {
  const n = (k) => (seen && Number.isFinite(Number(seen[k])) ? Number(seen[k]) : 0);
  const key = practiceKey(engine, look);
  return !(n(engine) > 0) || (!!key && !(n(key) > 0));
}
