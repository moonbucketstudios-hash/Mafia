// Every play kind (docs/plays/README.md, PLAN §4.1). The five Release 1 kinds ship as stubs that refuse with "Not open
// yet."; each feature package replaces its own file and touches nothing here. The registry is built on first use: the
// kind modules may import the engine, which imports this file.
//
// A kind is { kind, start, finish, forfeit, expire, next?, pass?, take?, housekeeping?, onCollect?, devOnly?, stub? }
// (docs/plays/README.md has the full interface). Hooks (housekeeping, onCollect, take) run in registry order.
import work from './work.js';
import tip from './tips.js';
import squeeze from './squeeze.js';
import chase from './chase.js';
import yard from './yard.js';
import drill from './drill.js';

/** The kinds players can name in /api/play/*, in hook order. */
export const KIND_IDS = Object.freeze(['work', 'tip', 'squeeze', 'chase', 'yard']);
/** Kinds that only exist with RL_DEV=1: the route's enum leaves them out otherwise, and the engine refuses them. */
export const DEV_KIND_IDS = Object.freeze(['drill']);

let registry = null;
const replaced = new Map(); // kind id → stack of the definitions registerKind() covered up
function reg() {
  if (!registry) registry = new Map([work, tip, squeeze, chase, yard, drill].map((k) => [k.kind, k]));
  return registry;
}

/** The kind with this id, or null. */
export function kindFor(id) {
  return typeof id === 'string' ? reg().get(id) || null : null;
}

/** Every registered kind, in hook order. */
export function kinds() {
  return [...reg().values()];
}

/**
 * Tests only: puts a kind in the registry, covering up any kind with the same id until unregisterKind(id). A new id
 * goes last in hook order; a covered id keeps its place.
 */
export function registerKind(def) {
  if (!def || typeof def.kind !== 'string' || !def.kind) throw new Error('registerKind: a kind needs an id');
  const stack = replaced.get(def.kind) || [];
  stack.push(reg().get(def.kind) || null);
  replaced.set(def.kind, stack);
  reg().set(def.kind, def);
  return def;
}

/** Tests only: undoes the last registerKind(id), bringing back whatever it covered (or removing the id). */
export function unregisterKind(id) {
  const stack = replaced.get(id);
  if (!stack?.length) return false;
  const prev = stack.pop();
  if (!stack.length) replaced.delete(id);
  if (prev) reg().set(id, prev);
  else reg().delete(id);
  return true;
}
