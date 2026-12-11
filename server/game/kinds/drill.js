// The drill (dev only: RL_DEV=1, docs/plays/README.md): a round on any built engine with no game effect, so the stage
// sandbox and QA can play a real start → finish over HTTP. POST /api/play/start { kind: 'drill', ref: 'needle' }
// (or any other built engine; add ':practice' for practice params, and reduced: true for the reduced-motion pace). It never counts towards an engine's practice round or countdown,
// and changes nothing but the open play. Outside dev mode the route's enum and the engine both refuse it.
import { GameError } from '../errors.js';
import { prepare } from '../play.js';
import { ENGINE_IDS, engineBuilt } from '../../../shared/play/index.js';

/** The engines a drill can run: the built ones, in registry order ("needle, pour, whack, monte or hold"). */
const BUILT = ENGINE_IDS.filter((id) => engineBuilt(id));
const BUILT_WORDS = BUILT.length > 1 ? `${BUILT.slice(0, -1).join(', ')} or ${BUILT.at(-1)}` : BUILT.join('');

export default {
  kind: 'drill',
  devOnly: true,
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    const [engine, mode, extra] = String(ref ?? '').split(':');
    if (!engineBuilt(engine) || extra !== undefined || (mode !== undefined && mode !== 'practice')) {
      throw new GameError(`Drill on a built engine: ${BUILT_WORDS} (add :practice for a practice round).`, 'bad_ref');
    }
    return { ...prepare(s, now, rng, engine, { practice: mode === 'practice', reduced, count: false }), skin: 'drill', meta: { drill: true } };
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
