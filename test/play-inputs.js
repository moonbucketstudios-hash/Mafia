// Inputs that earn a grade on any engine a feature deals, for the features' tests (Work It, Street Tips, the rounds
// played together): PERFECT is the engine's ideal, GOOD a known honest round a little off it, MISS no input at all.
import { engineFor } from '../shared/play/index.js';

/** A POUR (the scale or the running engine) with every bag let go in the middle of its good band, short of the line. */
function pourGood(params) {
  const holds = [];
  let from = 0;
  const err = (params.tol[0] + params.tol[1]) / 2;
  for (const bag of params.bags) {
    // pour.js fillAt(bag, ms) = (1 - err) × g at ms = hit × (1 - err)^(1 / exp), the drift included
    const ms = bag.hit * (1 - err) ** (1 / params.exp);
    const up = from + Math.max(1, Math.round(ms - bag.drift));
    holds.push([from, up]);
    from = up + params.gapMs;
  }
  return { holds };
}

/** Inputs for a grade on this engine: PERFECT (the ideal), GOOD (a known honest round a little off it) or MISS (none). */
export function inputsFor(engine, params, grade) {
  const eng = engineFor(engine);
  const best = eng.ideal(params);
  if (grade === 'PERFECT') return best;
  if (grade === 'MISS') return undefined;
  switch (engine) {
    case 'needle': return { taps: best.taps.slice(0, 2) };
    case 'pour': return pourGood(params);
    // Five cards right, the last one called the wrong way.
    case 'sort': return { calls: best.calls.map((c, i, all) => (i === all.length - 1 ? { ...c, d: c.d === 'in' ? 'out' : 'in' } : c)) };
    // Two numbers dead on and the third two off: 1 + 1 + 0.3.
    case 'dial': return { stops: best.stops.map((st, i) => (i === 2 ? { ...st, n: (st.n + 2) % params.numbers } : st)) };
    // The honest count, slapped a moment after the par: slow.
    case 'count': return { calls: best.calls, at: params.par + 1 };
    // Drawn two fifths over his pace, still crawling through the stirs: he feels it, but it comes out.
    case 'lift': return eng.ideal(params, { pace: 1.4 });
    // His window, marked a moment after the par.
    case 'scan': return { taps: [[params.par + 1, params.rat]] };
    default: throw new Error(`no GOOD inputs for ${engine}`);
  }
}
