// The drill (dev only: RL_DEV=1, docs/plays/README.md): a round on any built engine with no game effect, so the stage
// sandbox and QA can play a real start → finish over HTTP. POST /api/play/start { kind: 'drill', ref: 'needle' }
// (or any other built engine; add ':practice' for practice params, and reduced: true for the reduced-motion pace). It
// never counts towards an engine's practice round or countdown, and changes nothing but the open play. Outside dev mode
// the route's enum and the engine both refuse it.
// An engine with decks (the SORT: crates, door) takes the deck as a part of the ref too: 'sort:door', 'sort:door:practice';
// so does the COUNT's art (roll, envelope, register): 'count:envelope', 'count:register:practice'.
// An engine with drill looks (the LIFT's coats: camel, navy, tweed) takes the look the same way: 'lift:navy:practice'.
import { GameError } from '../errors.js';
import { prepare } from '../play.js';
import { engineBuilt, engineFor } from '../../../shared/play/index.js';

/**
 * The ref's parts after the engine: at most one deck the engine has, at most one of its drill looks and at most one
 * 'practice', else null.
 */
function drillMods(engine, mods) {
  const E = engineFor(engine);
  const decks = E?.decks || [];
  const looks = E?.drillLooks || {};
  const out = { practice: false, deck: undefined, look: undefined };
  for (const m of mods) {
    if (m === 'practice' && !out.practice) out.practice = true;
    else if (decks.includes(m) && out.deck === undefined) out.deck = m;
    else if (Object.hasOwn(looks, m) && out.look === undefined) out.look = looks[m];
    else return null;
  }
  return out;
}

export default {
  kind: 'drill',
  devOnly: true,
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    const [engine, ...rest] = String(ref ?? '').split(':');
    const mods = engineBuilt(engine) ? drillMods(engine, rest) : null;
    if (!mods) {
      throw new GameError('Drill on a built engine: needle, pour, sort (add :door for the Door), count (add :envelope or :register), whack, monte, hold, junction, rotary, guard, lift (add :navy or :tweed for the coat), scan or dial (add :practice for a practice round).', 'bad_ref');
    }
    const opts = mods.deck || mods.look ? { ...(mods.deck ? { deck: mods.deck } : {}), ...(mods.look || {}) } : undefined;
    return { ...prepare(s, now, rng, engine, { practice: mods.practice, reduced, opts, count: false }), skin: 'drill', meta: { drill: true } };
  },
  finish(s, play, graded) {
    return { grade: graded.grade, stamp: graded.grade, parts: graded.parts, score: graded.score, marks: graded.marks || [], effects: [] };
  },
  forfeit() {
    return { grade: 'FORFEIT', stamp: null, effects: [] };
  },
  expire() {
    return { grade: 'MISS', stamp: 'MISS', expired: true, effects: [] };
  }
};
