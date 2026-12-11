// Copy and content safety for play strings, written once (docs/plays/README.md §15). Every
// play kind's test runs copyCheck over its own strings (skin titles, card captions, counterpart lines, stamps, texts);
// Nightlife copy also runs the Nightlife list. The rules are the game's content lines, the same ones the content tests
// hold the events, outcome lines and texts to (test/vice.test.js, test/delia.test.js): an 18+ noir game with blood and
// adult language, but no minors, no sexual violence, no nudity or sex acts, no trafficking, no slurs (the trade's
// included), no gore, and the racket the players read as Nightlife never says its internal id. Plus a length budget
// per line.

/** Banned everywhere: [pattern, why]. */
export const COPY_RULES = Object.freeze([
  [/\b(teen|teenage|teenager|underage|minor|schoolgirl|child bride|jailbait|virgin)s?\b/i, 'no minors or age play'],
  [/\bgirl(s|ish)?\b/i, 'adults are women and men, never "girls"'],
  [/\brap(e|ed|es|ing|ist)\b|\bmolest/i, 'no sexual violence'],
  [/\btraffick/i, 'no trafficking'],
  [/\bnaked|\bnude\b|\bnudity|\btopless|\bundress/i, 'no nudity'],
  [/\b(sex act|sexual|intercourse|orgasm|fondl\w*|grop(e|ed|ing))\b/i, 'no sex acts on screen'],
  [/\b(pimp|whore|hooker)s?\b/i, 'none of the trade slurs: the boss sells protection and connections, never people'],
  [/\bvice\b/i, 'players read the racket as Nightlife (the id stays internal)'],
  [/\bwelsh(er|ed|ing)?\b|\bpaddy\b|\bgyp(ped|py)?\b/i, 'no slurs, including the old ones hiding in crime slang'],
  [/\b(entrails|intestines|disembowel\w*|decapitat\w*|dismember\w*|eyeballs?|brain matter|skull fragments?)\b/i, 'blood yes, gory anatomy no']
]);

/**
 * Banned in Nightlife copy on top of COPY_RULES. The women who work the Nightlife trade do it by their own choice and
 * are never cards to be judged, owned, held or rated; no age words near the trade.
 */
export const NIGHTLIFE_RULES = Object.freeze([
  [/\b(yours|belongs?|belonging|propert(y|ies)|owns|owned|owner)\b/i, 'nobody owns anybody'],
  [/\b(force[ds]?|forcing|chain(ed)?|locked up|captive|slaves?)\b|\bkeep(s|ing)? her\b|\bbreak(s|ing)? her\b/i, 'nobody is held or broken'],
  [/\b(young|younger|youngest|fresh|barely|kids?|innocent)\b/i, 'no age words in the trade'],
  [/\b(dancers?|hostess(es)?|escorts?|courtesans?|showgirls?|working (women|woman))\b/i, 'the women who work there are never cards or marks'],
  [/\b(rate|rates|rating|judge|judging|pick|choose|swipe (left|right) on) (her|them|the women)\b/i, 'nobody rates the women']
]);

/** Every string leaf of a string, array or object (object keys are names, not copy). */
function leaves(value, path, out) {
  if (typeof value === 'string') out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => leaves(v, `${path}[${i}]`, out));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) leaves(v, `${path}.${k}`, out);
  return out;
}

/**
 * Every problem in a set of copy, as readable strings (empty = clean). `strings` is a string, an array or an object of
 * strings (nested is fine). opts.max: longest allowed line (160, the outcome budget); opts.nightlife: add the
 * Nightlife rules.
 */
export function copyErrors(label, strings, { max = 160, nightlife = false } = {}) {
  const errors = [];
  const rules = nightlife ? [...COPY_RULES, ...NIGHTLIFE_RULES] : COPY_RULES;
  for (const [path, text] of leaves(strings, label, [])) {
    if (!text.trim()) errors.push(`${path}: empty`);
    if (text.length > max) errors.push(`${path}: ${text.length} chars (max ${max})`);
    for (const [re, why] of rules) {
      const hit = text.match(re);
      if (hit) errors.push(`${path}: "${hit[0]}" (${why})`);
    }
  }
  return errors;
}

/** Throws with every problem listed if the copy breaks a rule; returns true when it is clean. */
export function copyCheck(label, strings, opts) {
  const errors = copyErrors(label, strings, opts);
  if (errors.length) {
    const e = new Error(`Copy check failed for ${label} (${errors.length} problem${errors.length > 1 ? 's' : ''}):\n  - ${errors.join('\n  - ')}`);
    e.errors = errors;
    throw e;
  }
  return true;
}
