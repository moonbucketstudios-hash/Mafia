// Do Your Time's rules (docs/plays/yard.md), shared by the server kind (server/game/kinds/yard.js), the jail terms
// (server/game/jail.js) and the client hooks (public/js/play/kinds/yard.js), so a button the page shows is a start the
// server takes, and a refusal reads the same on both sides. Pure and public: it holds no secrets.
//
// In County the boss gets one phone call per sentence (the ROTARY) and, from the second sentence on, one envelope
// across the visiting table (the GUARD; two when the sentence is 5 min or more). Each is used up the moment it starts.
// A call that connects cuts 20% of the time left and of the bail (35% with a Lawyer on the crew); an envelope that
// slips cuts 30%; one that is caught adds 15%, once per sentence. All the cuts of one sentence together stop at 50%,
// and none of it is ever cash.

export const YARD = Object.freeze({
  call: Object.freeze({ frac: 0.2, lawyerFrac: 0.35, minLeftMs: 30_000, max: 1 }),
  env: Object.freeze({ frac: 0.3, minLeftMs: 45_000, max: 1, longMax: 2, longMs: 5 * 60_000 }),
  caughtFrac: 0.15, // CAUGHT adds this share of the time left, once per sentence
  cap: 0.5, // the most one sentence can be cut, all cuts together
  floorMs: 5000 // nothing releases the boss sooner than 5 s from now
});

/** The two ways to do your time: the ref a start names → its counter in s.jail.yard and its engine. */
export const YARD_REFS = Object.freeze({
  call: Object.freeze({ key: 'call', engine: 'rotary' }),
  envelope: Object.freeze({ key: 'env', engine: 'guard' })
});

const count = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);

/** Do Your Time's count for a fresh sentence: nothing used, nothing cut. `first`: the boss's very first term. */
export const freshYard = ({ first = false } = {}) => ({ call: 0, env: 0, cut: 0, caught: false, first: first === true, long: false });

/**
 * The count of a term as the rules read it: { call, env, cut (0..cap), caught, first, long }. `long`: the sentence ran
 * 5 min or more before a cut shortened it (a cut never takes the second envelope away). A term that began before Do
 * Your Time (no `yard`), or a malformed one, reads as a fresh sentence that is not the boss's first.
 */
export function yardOf(jail) {
  const y = jail && typeof jail.yard === 'object' && jail.yard ? jail.yard : {};
  const cut = Number.isFinite(y.cut) ? Math.min(YARD.cap, Math.max(0, y.cut)) : 0;
  return { call: count(y.call), env: count(y.env), cut, caught: y.caught === true, first: y.first === true, long: y.long === true };
}

/** Whether a Lawyer is on the crew (the call then cuts 35%). */
export const hasLawyer = (s) => Array.isArray(s?.crew) && s.crew.some((m) => m && m.role === 'lawyer');

/**
 * The share a cut of `frac` may still take once `cut` of this sentence is gone, so that all the cuts together stop at
 * the cap: they compound (20% then 30% is 44% in all), and the last one is trimmed to land on 50% exactly.
 */
export function cappedFrac(frac, cut) {
  const room = 1 - (1 - YARD.cap) / Math.max(1e-9, 1 - Math.min(YARD.cap, Math.max(0, cut)));
  return Math.max(0, Math.min(Math.max(0, frac), room));
}

/** The sentence's total cut after a further cut of `frac` of the time left. */
export const addCut = (cut, frac) => Math.min(YARD.cap, 1 - (1 - cut) * (1 - Math.max(0, frac)));

/** Whether a term counts as long: it runs 5 min or more (since → until), or did before a cut shortened it. */
export const isLong = (jail) => !!jail && (jail.until - jail.since >= YARD.env.longMs || yardOf(jail).long);

/** How many envelopes a term allows: two when it is long (isLong), else one. */
export const envMax = (jail) => (isLong(jail) ? YARD.env.longMax : YARD.env.max);

/**
 * Whether The Getaway has a chase on the books at `now` (on offer with its fuse still burning, or running): the sirens
 * decide what is left of the sentence first, so Do Your Time waits for them. A chase gives a bust's time back after
 * a good run; a cut made on the bust's time while the sirens wait would be given back twice.
 */
export function sirensOn(s, now) {
  const c = s?.plays?.chase;
  return !!c && typeof c === 'object' && typeof c.id === 'string' && (c.started === true || Number(c.until) >= now);
}

/**
 * What the boss can do about the term at `now`. → null when free, else
 * { left (ms), cut, capped, lawyer, sirens, call: Option, env: Option } with
 * Option = { ref, used, max, frac (what it would cut), ok, why?, code? }; env.show is false on the boss's first term
 * (the envelope comes with the second). `why` is the refusal a start gets (the same words on both sides), `code` its
 * code: 'first' | 'used' | 'capped' | 'chase' | 'short'. `sirens`: a chase is on the books (sirensOn), and neither
 * move can start until it is settled.
 */
export function yardOptions(s, now) {
  const j = s?.jail && s.jail.until > now ? s.jail : null;
  if (!j) return null;
  const y = yardOf(j);
  const left = j.until - now;
  const lawyer = hasLawyer(s);
  const capped = y.cut >= YARD.cap - 1e-9;
  const sirens = sirensOn(s, now);
  const option = (ref, used, max, frac, minLeftMs, extra = {}) => {
    const o = { ref, used, max, frac: cappedFrac(frac, y.cut), ok: true, ...extra };
    const why = extra.show === false ? ['first', 'The envelope comes with your next sentence.']
      : used >= max ? ['used', ref === 'call' ? 'You made your call. One per sentence.' : 'No more envelopes this sentence.']
        : capped ? ['capped', 'That is all the time this sentence will give.']
          : sirens ? ['chase', 'The sirens come first.']
            : left < minLeftMs ? ['short', `Not worth it with under ${Math.round(minLeftMs / 1000)} seconds to go.`]
              : null;
    if (why) Object.assign(o, { ok: false, code: why[0], why: why[1] });
    return o;
  };
  return {
    left,
    cut: y.cut,
    capped,
    lawyer,
    sirens,
    call: option('call', y.call, YARD.call.max, lawyer ? YARD.call.lawyerFrac : YARD.call.frac, YARD.call.minLeftMs),
    env: option('envelope', y.env, envMax(j), YARD.env.frac, YARD.env.minLeftMs, { show: !y.first })
  };
}
