// The view: what GET /api/state and every action return to the browser (docs/CONTRACT.md §4).
import {
  rankForRespect, heatLevel, empireModifiers, hideoutInfo, empireValue, bailCost, bribeCost, rerollCost, viceOpen
} from '../../shared/formulas.js';
import { eventView } from './events.js';

/**
 * @param {object} state  ticked player state
 * @param {number} now    server time (ms)
 * @param {{ position?: number|null }} [extras]
 */
export function buildView(state, now, extras = {}) {
  // `event` is exposed in its sanitized form below; recentEvents, eventCooldowns and storyFlags are server bookkeeping
  // (story flags would reveal which dialogue branches are still to come). `hidden` is the plays' server-only bag (play
  // seeds and secrets, docs/plays/README.md), stripped wholesale; the public s.plays stays.
  const { event, recentEvents, eventCooldowns, storyFlags, hidden, ...rest } = state;
  const publicState = structuredClone(rest);
  // The one story flag the browser needs: Roxie's word opens the Vice racket (formulas.viceOpen reads it from here).
  publicState.flags = { ...publicState.flags, viceOpen: viceOpen(state) };
  const rank = rankForRespect(state.respect || 0);
  const heat = state.heat || 0;
  return {
    now,
    state: publicState,
    event: eventView(state, now),
    derived: {
      rank,
      heat: { value: heat, level: heatLevel(heat) },
      mods: empireModifiers(state, now),
      hideout: hideoutInfo(state.hideout || 1),
      empire: empireValue(state),
      bail: bailCost(state.jail, now),
      bribeCost: bribeCost(heat, rank.index),
      rerollCost: rerollCost(rank.index),
      position: extras.position ?? null
    }
  };
}
