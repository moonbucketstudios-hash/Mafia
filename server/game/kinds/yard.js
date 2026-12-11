// Do Your Time (docs/plays/yard.md): jail is no longer dead air. In County the boss can make one phone call per
// sentence (the ROTARY: dial Ferro's number from memory) and, from the second sentence on, slide one envelope across the
// visiting table while the guard looks away (the GUARD; two on a sentence of 5 min or more). A call that connects cuts
// 20% of the time left and of the bail (35% with a Lawyer on the crew); an envelope that slips cuts 30%, one that is
// caught adds 15% (once per sentence). All the cuts of one sentence stop at 50%, and none of it is cash.
//
// POST /api/play/start { kind: 'yard', ref: 'call' | 'envelope' } while in jail, with the time left the attempt needs
// (30 s for the call, 45 s for the envelope) and the attempt unused: the attempt is spent the moment it starts. The
// counters live on the term itself (s.jail.yard, shared/play/yard.js yardOf), so a second bust that merges into the
// running term keeps them, and a term from before Do Your Time reads as a fresh one. A forfeit, an expiry or a late
// finish spends the attempt and changes nothing else. A play belongs to the sentence it was started on (its identity,
// jail.js termOf, kept in the play's hidden record): if the boss is out by the finish, or serving a new sentence, the
// finish is refused ("You are already out.") and nothing moves. While a chase from The Getaway is on the books
// (shared/play/yard.js sirensOn) neither move starts: the sirens come first. With LIVE.yard off the kind refuses every
// start ("Not open yet.").
import { GameError } from '../errors.js';
import { prepare, isPractice } from '../play.js';
import { shortenJail, lengthenJail, jailLeft, termOf } from '../jail.js';
import { addLog } from '../engine.js';
import { isLive } from '../../../shared/play/features.js';
import { YARD, YARD_REFS, yardOf, yardOptions, hasLawyer, cappedFrac, addCut, isLong } from '../../../shared/play/yard.js';

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 1 → 'one', 21 → 'twenty-one', 140 → '140'. */
export function numberWords(n) {
  if (!Number.isInteger(n) || n < 0 || n > 99) return String(n);
  if (n < 20) return NUMBER_WORDS[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? `-${NUMBER_WORDS[n % 10]}` : '');
}
/**
 * A length of time in words: 'twenty-one seconds', 'one second', and from a minute on, to the nearest half minute:
 * 'one minute', 'a minute and a half' (89 s, the chip's −1:29), 'two minutes', 'four and a half minutes'. Seconds
 * round up, as the stage's chip and the jail clock count them (util.js clock): 59.2 s is the chip's +1:00, so "one
 * minute", and 5.1 s is its 0:06, so "six seconds".
 */
export function spanWords(ms) {
  const secs = Math.max(1, Math.ceil(Math.abs(ms) / 1000 - 1e-9));
  if (secs < 60) return `${numberWords(secs)} second${secs === 1 ? '' : 's'}`;
  const halves = Math.max(2, Math.round(secs / 30));
  const mins = Math.floor(halves / 2);
  if (halves % 2 === 0) return `${numberWords(mins)} minute${mins === 1 ? '' : 's'}`;
  return mins === 1 ? 'a minute and a half' : `${numberWords(mins)} and a half minutes`;
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every line the kind shows or logs ({span}: spanWords of the time cut or added). */
export const YARD_COPY = Object.freeze({
  stamps: Object.freeze({ CONNECTED: 'Connected', WRONG_NUMBER: 'Wrong number', SLIPPED: 'Slipped', CAUGHT: 'Caught', MISS: 'Visiting over', LATE: 'Line dead' }),
  connected: 'Ferro. Sit tight, the lawyer is on his way.',
  connectedLawyer: 'Ferro. Sit tight. Your lawyer is already in the judge\'s chambers.',
  wrong: 'Wrong number. The guard taps his watch.',
  slipped: '{Span} off. Somebody upstairs likes you.',
  slippedNone: 'It slipped, but this clock is already as short as it gets.',
  caught: 'Caught. The guard pockets the envelope and adds {span} to your sentence.',
  caughtAgain: 'Caught again. He keeps the envelope and only shakes his head.',
  envTime: 'Visiting hours are over. The envelope goes back in your coat.',
  late: 'The line went dead before anyone heard you.',
  forfeitCall: 'You hung up.',
  forfeitEnv: 'You kept the envelope in your coat.',
  logConnected: 'One call to Ferro, and the lawyer is on his way: {span} off your sentence.',
  logSlipped: 'An envelope across the visiting table: {span} off your sentence.',
  logCaught: 'The guard caught the envelope: {span} added to your sentence.',
  badRef: 'Pick the call or the envelope.',
  notJailed: 'You are not in jail.',
  out: 'You are already out.'
});
const fill = (line, ms) => line.replace('{Span}', cap(spanWords(ms))).replace('{span}', spanWords(ms));

/** What a change to the sentence did, as the stage's effect chips: the time left (ms) and what bail costs now ($). */
const effectsOf = (r) => [{ k: 'jail', v: r.ms }, { k: 'bail', v: r.bail }].filter((e) => e.v);

/** Cuts `frac` of the time left (trimmed to the cap) and books it on the sentence. → { r, frac } (frac: the share cut). */
function cut(s, now, frac, y) {
  const left = jailLeft(s, now);
  const long = isLong(s.jail); // before the cut: a long sentence keeps its second envelope
  const want = cappedFrac(frac, y.cut);
  const r = shortenJail(s, now, want);
  const done = left ? -r.ms / left : 0;
  // Trimmed to the cap: this sentence has given all it will, whatever the rounding of the release to the ms left over.
  s.jail.yard = { ...y, long, cut: want < frac - 1e-12 ? YARD.cap : addCut(y.cut, done) };
  return { r, frac: done };
}

/** The neutral report: the attempt is spent, nothing else changes. */
const spent = (play, extra = {}) => ({ grade: 'MISS', stamp: null, effects: [], ref: play.ref, ...extra });

function callReport(s, play, graded, now, y) {
  // All seven right, as the engine marks them: a practice call is easier (the number stays on the wall), never free.
  const connected = graded.ok === true && graded.wrongAt === -1;
  const dialled = typeof graded.dialled === 'string' ? graded.dialled : '';
  if (!connected) {
    return { grade: 'WRONG_NUMBER', stamp: YARD_COPY.stamps.WRONG_NUMBER, effects: [], line: YARD_COPY.wrong, ref: play.ref, dialled, wrongAt: graded.wrongAt ?? -1 };
  }
  const lawyer = hasLawyer(s);
  const { r } = cut(s, now, lawyer ? YARD.call.lawyerFrac : YARD.call.frac, y);
  if (r.ms) addLog(s, 'jail', fill(YARD_COPY.logConnected, r.ms), now);
  return {
    grade: 'CONNECTED', stamp: YARD_COPY.stamps.CONNECTED, effects: effectsOf(r), line: lawyer ? YARD_COPY.connectedLawyer : YARD_COPY.connected,
    ref: play.ref, dialled, lawyer, cut: s.jail.yard.cut
  };
}

function envelopeReport(s, play, graded, now, y) {
  // Caught, or inputs no honest hand could make (the worst grade): the guard has it.
  if (graded.fault || graded.caught) {
    const base = { grade: 'CAUGHT', stamp: YARD_COPY.stamps.CAUGHT, ref: play.ref, caughtAt: graded.caughtAt ?? null };
    if (y.caught) return { ...base, effects: [], line: YARD_COPY.caughtAgain, cut: y.cut };
    const r = lengthenJail(s, now, YARD.caughtFrac);
    s.jail.yard = { ...y, caught: true };
    if (r.ms) addLog(s, 'jail', fill(YARD_COPY.logCaught, r.ms), now);
    return { ...base, effects: effectsOf(r), line: fill(YARD_COPY.caught, r.ms), cut: y.cut };
  }
  // At the hand before the limit and unseen, as the engine marks it (a practice guard never catches, but the envelope
  // still has to get there).
  if (graded.ok === true && graded.marks?.[0] === 'slipped') {
    const { r } = cut(s, now, YARD.env.frac, y);
    if (r.ms) addLog(s, 'jail', fill(YARD_COPY.logSlipped, r.ms), now);
    return {
      grade: 'SLIPPED', stamp: YARD_COPY.stamps.SLIPPED, effects: effectsOf(r), line: r.ms ? fill(YARD_COPY.slipped, r.ms) : YARD_COPY.slippedNone, ref: play.ref,
      reachedAt: graded.reachedAt ?? null, cut: s.jail.yard.cut
    };
  }
  return { grade: 'MISS', stamp: YARD_COPY.stamps.MISS, effects: [], line: YARD_COPY.envTime, ref: play.ref, cut: y.cut };
}

export default {
  kind: 'yard',
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    if (!isLive('yard')) throw new GameError('Not open yet.', 'not_open');
    if (typeof ref !== 'string' || !Object.hasOwn(YARD_REFS, ref)) throw new GameError(YARD_COPY.badRef, 'bad_ref');
    const opts = yardOptions(s, now);
    if (!opts) throw new GameError(YARD_COPY.notJailed, 'not_jailed');
    const o = ref === 'call' ? opts.call : opts.env;
    if (!o.ok) throw new GameError(o.why, o.code);
    const { key, engine } = YARD_REFS[ref];
    const spec = prepare(s, now, rng, engine, { practice: isPractice(s, engine), reduced });
    // Spent the moment it starts (on the term, so a merged bust keeps the count).
    const y = yardOf(s.jail);
    s.jail.yard = { ...y, [key]: y[key] + 1 };
    // The sentence this play is for (hidden: the page has no use for it).
    return { ...spec, skin: null, meta: null, secret: { term: termOf(s.jail) } };
  },
  finish(s, play, graded, now, ctx) {
    // A finish later than deadline + 2 s is an expiry: it costs no more than sending nothing would.
    if (graded.late) return spent(play, { stamp: YARD_COPY.stamps.LATE, line: YARD_COPY.late });
    if (!(s.jail && s.jail.until > now)) throw new GameError(YARD_COPY.out, 'not_jailed');
    // Out on bail mid-call and back inside on a new charge: the call was made from the old sentence, and the new one
    // keeps its own. (A play from before identities has none, and lands on the term that is running.)
    const term = ctx?.hidden?.secret?.term;
    if (Number.isFinite(term) && term !== termOf(s.jail)) throw new GameError(YARD_COPY.out, 'not_jailed');
    const y = yardOf(s.jail);
    return play.engine === 'rotary' ? callReport(s, play, graded, now, y) : envelopeReport(s, play, graded, now, y);
  },
  forfeit(s, play) {
    return { grade: 'FORFEIT', stamp: null, effects: [], ref: play.ref, line: play.engine === 'rotary' ? YARD_COPY.forfeitCall : YARD_COPY.forfeitEnv };
  },
  expire(s, play) {
    return spent(play, { expired: true });
  }
};
