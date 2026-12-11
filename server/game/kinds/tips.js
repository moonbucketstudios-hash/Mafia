// Street Tips (docs/plays/tips.md): while the boss has the game open, the street drops a tip every 4-7 minutes: an
// offer with a burning fuse. Take it and play a short round for cash (or, for the Snitch, for heat relief); let it
// go, or let the fuse burn out, and nothing is lost. Four kinds: the Fat Wallet (LIFT: draw it out of his coat at his
// pace), the Running Engine (POUR, one "bag" read as an RPM gauge), the Snitch in the Window (SCAN: find his window
// through binoculars and mark him) and Three-Card Monte (MONTE, with a walk or double choice after a win). Every one is
// a grown-up, physical round: no tap-on-a-cue game is dealt here (the NEEDLE and the WHACK stay for the dev drill only).
//
// State (public, the view shows it): s.tips = { offer, nextAt, lastKind, n, gap?, snitchAt?, quietAt?, kinds?, times?,
// cools? }.
//   offer: { id, kind, name, title, line, move, from?, at, until, minutes, clean, perfect, cap, respect, heat,
//            coat?, stake?, pots?, relief?, coach?, first?, fresh? } | null (coat: the Fat Wallet's mark wears it)
//   nextAt: when the next tip may spawn (0: 90 s after the next presence tick); lastKind: the last kind spawned (never
//   twice in a row); n: tips spawned ever; gap: the seeded wait after the current one; snitchAt: the last Snitch
//   spawn (one per 15 min); quietAt: when Rosa last said the street went quiet (the daily cap); kinds: kinds seen;
//   times: the spawn times inside the last 24 h (at most 40: the daily cap, counted exactly); cools: [[at, heat]] the
//   Snitch's relief inside the last hour (the hourly relief cap, counted exactly).
// Nothing is hidden: a tip's seed is drawn when it is taken, like every play. The pot of a Monte lives in the play's
// meta (and the open choice's).
import { GameError } from '../errors.js';
import { isLive } from '../../../shared/play/features.js';
import { prepare, isPractice } from '../play.js';
import { addLog, spend, checkRankUp } from '../engine.js';
import { POUR_RPM, POUR_LOOKS, rpmParams } from '../../../shared/play/pour.js';
import { LIFT_LOOKS } from '../../../shared/play/lift.js';
import { SCAN_LOOKS } from '../../../shared/play/scan.js';
import { clamp, crewStatus, rankForRespect, streetMinute, totalCash, typicalSlots, TIME } from '../../../shared/formulas.js';
import { formatMoney } from '../../../shared/format.js';
import { randInt, pick } from '../rng.js';
import { dayAdd, dayTotal } from '../day.js';

/** The Running Engine's params: one POUR bag read as an RPM gauge (the reading lives in shared/play/pour.js). */
export { rpmParams };

const { MIN, HOUR } = TIME;
const DAY = 24 * HOUR;

export const TIPS = Object.freeze({
  firstMs: 90_000, // the scripted first tip comes this long after the first presence tick past the tutorial
  gapS: Object.freeze([240, 420]), // seeded wait between tips (s), counted from a take or pass, or from the burnout
  fuseMs: Object.freeze({ wallet: 50_000, engine: 60_000, snitch: 40_000, monte: 60_000 }),
  lookoutMs: 5_000, // an idle Lookout adds this to every fuse
  graceMs: 1_500, // a take this late past the fuse still counts (the request was on its way)
  dayCap: 40, // tips spawned per rolling 24 h (s.tips.times)
  minutes: Object.freeze([150, 250]), // a tip's worth, seeded, in hundredths of a street minute
  perfect: 1.5, // Perfect pays this × Clean
  capSm: 3.75, // no tip pays more than this many street minutes
  respectPerMinute: 8, // respect = this × minutes × the slot factor
  takeHeat: Object.freeze({ wallet: 2, engine: 4, snitch: 0, monte: 3 }),
  fumbleHeat: 4,
  relief: Object.freeze({ clean: 6, perfect: 10 }), // the Snitch's heat relief
  reliefPerHour: 20, // play-driven heat relief, per rolling hour (s.tips.cools; s.day 'heatRelief' keeps the books)
  snitchHeat: 20, // the Snitch spawns at this heat (or while laying low)
  snitchEveryMs: 15 * MIN,
  stakeSm: 0.5, // Monte
  potSm: Object.freeze([1, 2, 4]), // a win, a double, a second double (the cap)
  dealerSlow: 1.1, // an idle Dealer slows the shuffle by 10%
  rpm: POUR_RPM, // the Running Engine's gauge (shared/play/pour.js): green 72-88, perfect 77-83, the alarm at 92
  quietMs: 24 * HOUR // Rosa says the street went quiet at most this often
});

/** The four kinds of tip, in unlock order. Titles and lines go in pairs (the same index). */
export const TIP_KINDS = Object.freeze({
  wallet: {
    rank: 0, engine: 'lift', art: 'coat', icon: 'robber-hand', name: 'Fat Wallet', move: 'Lift it', stamp: 'LIFTED',
    hint: LIFT_LOOKS.coat.hint,
    titles: ["A sailor's fat roll", 'A drunk alderman', "A tout's fat take"],
    coats: ['navy', 'camel', 'tweed'], // the coat each mark wears (the same index): a sailor's pea coat, an alderman's camel
    lines: [
      'A sailor on shore leave is flashing a roll at the bar on Pier 9.',
      'The alderman sent his driver home. His billfold rides in the back pocket.',
      'A tout is counting his take on the stairs of the Orpheum.'
    ],
    won: ['Lifted a fat wallet off the street', 'Lifted a fat wallet so smooth he never felt it'],
    lost: 'Fumbled a wallet on the street. The mark shouted, and a beat cop looked your way.'
  },
  engine: {
    rank: 0, engine: 'pour', art: 'rpm', icon: 'car-key', name: 'Running Engine', move: 'Boost it', stamp: 'BOOSTED',
    hint: POUR_LOOKS.rpm.hint,
    titles: ['A purring Packard', 'A cab, still warm', 'The bread truck'],
    lines: [
      'The driver ran into the cigar shop and left her purring at the curb.',
      'A cabbie stepped into the diner for pie. The engine is still warm.',
      'The bread truck driver is arguing at the back door. Keys in the ignition.'
    ],
    won: ['Drove off in a running engine and sold it by morning', 'Drove off in a running engine without a scratch on her'],
    lost: 'Stalled a running engine at the curb and ran for it. The block will remember your face.'
  },
  snitch: {
    rank: 1, engine: 'scan', art: 'tenement', icon: 'hooded-figure', name: 'Snitch in the Window', move: 'Find him', stamp: 'SPOOKED',
    hint: SCAN_LOOKS.tenement.hint,
    titles: ['A rat at the windows', 'Somebody is singing'],
    lines: [
      'A rat in a Delancey tenement has been phoning the precinct. Find his window and mark him for the boys.',
      'A snitch watches the block from a tenement window across the street. Mark him and the badges lose their eyes.'
    ],
    won: ['Spooked the snitch in the window. The precinct lost an eye on the block.', 'Spooked the snitch so bad he packed a bag and left town.'],
    lost: 'The snitch in the window saw you coming and stayed put.'
  },
  monte: {
    rank: 2, engine: 'monte', icon: 'card-ace-spades', name: 'Three-Card Monte', move: 'Find her', stamp: 'WON',
    hint: 'Watch the red queen through the shuffle, then tap her',
    titles: ['Cards on a crate', 'Monte on Canal'],
    lines: [
      'A dealer on Water Street is running three cards on a crate. Follow the red queen.',
      'The crowd around the crate on Canal is betting big. Honest dealer, fast hands.'
    ],
    won: ['Walked from the monte crate with the pot'],
    lost: 'Lost the queen at the monte crate. The stake stays on the crate.'
  }
});
const ORDER = Object.freeze(['wallet', 'engine', 'snitch', 'monte']);

/** The scripted first tip: Rosa, the bartender at The Last Call. */
export const FIRST_TIP = Object.freeze({
  from: 'bartender',
  title: 'The camel coat',
  line: 'The camel coat just paid with a hundred. He is drunk.',
  coat: 'camel',
  coach: 'Take it, then draw his wallet out slow. Crawl when he stirs.'
});
/** What Rosa says at the daily cap (a Log line; the client shows it once as a toast). */
export const QUIET_LINE = 'Rosa at The Last Call: "Street\'s gone quiet tonight."';
/** Refusals. */
export const TIP_ERRORS = Object.freeze({
  closed: 'Not open yet.',
  gone: 'That tip is gone.',
  jail: 'Nothing on the street reaches a cell.',
  low: 'You are laying low. Only the snitch is worth the risk.'
});

// ───────────────────────────── helpers ─────────────────────────────

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (k) => typeof k === 'string' && Object.hasOwn(TIP_KINDS, k);
const round2 = (n) => Math.round(n * 100) / 100;
const jailed = (s, now) => !!(s.jail && s.jail.until > now);
const layingLow = (s, now) => s.layLowUntil > now;
const rankOf = (s) => rankForRespect(s.respect).index;
const idle = (s, now, role) => s.crew.some((m) => m.role === role && crewStatus(m, now) === 'idle');
const slotFactor = (rank) => 1 + 0.25 * (typicalSlots(rank) - 1);
/** The seeded wait after the current tip (a default for a state that never spawned one). */
const gapOf = (t) => (Number.isFinite(t.gap) && t.gap > 0 ? t.gap : TIPS.gapS[0] * 1000);
const timeOf = (v) => (Number.isFinite(v) ? v : 0);

/** A saved offer the kind can still use (anything else is dropped). */
function validOffer(o) {
  return isObj(o) && typeof o.id === 'string' && own(o.kind) && Number.isFinite(o.until) && Number.isFinite(o.clean)
    && Number.isFinite(o.perfect) && Number.isFinite(o.heat);
}

/** Adds heat through the 0-100 clamp; returns what was actually added. */
function addHeat(s, n) {
  const before = s.heat;
  s.heat = clamp(Math.round((s.heat + n) * 100) / 100, 0, 100);
  return round2(s.heat - before);
}

/** Pays cash into the stash (dirty money: a bust can seize it). */
function payCash(s, n) {
  s.stash = round2(s.stash + n);
  return n;
}

/** Adds respect and logs a promotion. → the rankUp record or null. */
function payRespect(s, n, now, ctx) {
  if (!(n > 0)) return null;
  const before = s.respect;
  s.respect += n;
  return checkRankUp(s, before, now, ctx);
}

/** The spawn times inside the last 24 h, oldest first (a time stamped later than now, a clock gone back, counts). */
function spawnTimes(s, now) {
  const list = Array.isArray(s.tips.times) ? s.tips.times : [];
  return list.filter((t) => Number.isFinite(t) && t > now - DAY).sort((a, b) => a - b).slice(-TIPS.dayCap);
}
/** Tips spawned in the last 24 h, exactly (the ledger's hourly buckets only ever count fewer). */
const spawnedToday = (s, now) => Math.max(spawnTimes(s, now).length, dayTotal(s, now, 'tips'));

/** The Snitch's relief inside the last hour: [[at, heat], …]. */
function coolsOf(s, now) {
  const list = Array.isArray(s.tips.cools) ? s.tips.cools : [];
  return list.filter((e) => Array.isArray(e) && Number.isFinite(e[0]) && Number.isFinite(e[1]) && e[0] > now - HOUR);
}

/** Heat relief through the cap of 20 per rolling hour; returns what was actually taken off. */
function relieve(s, now, want) {
  const cools = coolsOf(s, now);
  const used = Math.max(cools.reduce((sum, e) => sum + e[1], 0), dayTotal(s, now, 'heatRelief', 1));
  const room = Math.max(0, TIPS.reliefPerHour - used);
  const r = round2(Math.min(want, room, s.heat));
  if (r > 0) {
    s.heat = round2(Math.max(0, s.heat - r));
    dayAdd(s, now, 'heatRelief', r);
    cools.push([now, r]);
  }
  s.tips.cools = cools;
  return Math.max(0, r);
}

/** Drops spawn times and relief the caps no longer count (every tick). */
function prune(s, now) {
  if (Array.isArray(s.tips.times)) s.tips.times = spawnTimes(s, now);
  if (Array.isArray(s.tips.cools)) s.tips.cools = coolsOf(s, now);
}

// ───────────────────────────── the spawner ─────────────────────────────

/** The kinds that could spawn now, in order (never the last kind; laying low: the Snitch only). */
export function eligibleKinds(s, now) {
  const rank = rankOf(s);
  const low = layingLow(s, now);
  const out = [];
  for (const k of ORDER) {
    const K = TIP_KINDS[k];
    if (k === s.tips.lastKind || rank < K.rank) continue;
    if (k === 'snitch') {
      if (!(s.heat >= TIPS.snitchHeat || low)) continue;
      if (now < timeOf(s.tips.snitchAt) + TIPS.snitchEveryMs) continue;
    } else if (low) continue;
    if (k === 'monte' && totalCash(s) < Math.round(TIPS.stakeSm * streetMinute(rank))) continue;
    out.push(k);
  }
  return out;
}

/** Why no tip can spawn right now (a string for tests and the dev helper), or null. The fuse and cap come after. */
function blocked(s, now) {
  if (!s.flags?.tutorialDone) return 'tutorial';
  if (jailed(s, now)) return 'jail';
  if (s.event) return 'event';
  if (s.plays.open || s.plays.choice) return 'play';
  if (s.tips.offer) return 'offer';
  return null;
}

/**
 * Puts a tip of `kind` on the street now: draws its worth, its gap and its line (or uses the scripted first one).
 * Counts it in the 24 h ledger. Mutates s; returns the offer. The caller decided it may spawn (the dev helper too).
 */
export function spawnTip(s, now, rng, kind, { first = false } = {}) {
  const K = TIP_KINDS[kind];
  const rank = rankOf(s);
  const sm = streetMinute(rank);
  const minutes = randInt(rng, TIPS.minutes[0], TIPS.minutes[1]) / 100;
  const gap = randInt(rng, TIPS.gapS[0], TIPS.gapS[1]) * 1000;
  const v = first ? -1 : randInt(rng, 0, K.titles.length - 1);
  const fuse = TIPS.fuseMs[kind] + (idle(s, now, 'lookout') ? TIPS.lookoutMs : 0);
  const cap = Math.round(TIPS.capSm * sm);
  const cash = kind === 'wallet' || kind === 'engine';
  const clean = cash ? Math.min(cap, Math.round(minutes * sm)) : 0;
  const seen = Array.isArray(s.tips.kinds) ? s.tips.kinds.filter(own) : [];
  const offer = {
    id: `t${s.seq}`,
    kind,
    name: K.name,
    title: first ? FIRST_TIP.title : K.titles[v],
    line: first ? FIRST_TIP.line : K.lines[v],
    move: K.move,
    at: now,
    until: now + fuse,
    minutes,
    clean,
    perfect: cash ? Math.min(cap, Math.round(clean * TIPS.perfect)) : 0,
    cap,
    respect: Math.round(TIPS.respectPerMinute * minutes * slotFactor(rank)),
    heat: TIPS.takeHeat[kind]
  };
  s.seq += 1;
  if (kind === 'monte') {
    offer.stake = Math.round(TIPS.stakeSm * sm);
    offer.pots = TIPS.potSm.map((p) => Math.round(p * sm));
    offer.clean = offer.pots[0];
    offer.perfect = offer.pots[offer.pots.length - 1];
  }
  if (kind === 'snitch') offer.relief = { ...TIPS.relief };
  if (kind === 'wallet') offer.coat = first ? FIRST_TIP.coat : K.coats[v] || K.coats[0];
  if (first) {
    offer.from = FIRST_TIP.from;
    offer.coach = FIRST_TIP.coach;
    offer.first = true;
  }
  if (!seen.includes(kind)) offer.fresh = true;
  s.tips.offer = offer;
  s.tips.lastKind = kind;
  s.tips.n += 1;
  s.tips.gap = gap;
  s.tips.nextAt = offer.until + gap;
  s.tips.kinds = seen.includes(kind) ? seen : [...seen, kind];
  if (kind === 'snitch') s.tips.snitchAt = now;
  s.tips.times = [...spawnTimes(s, now), now].slice(-TIPS.dayCap);
  dayAdd(s, now, 'tips');
  return offer;
}

/** Rosa's one line at the daily cap (at most once a day). */
function quiet(s, now) {
  if (Number.isFinite(s.tips.quietAt) && now - s.tips.quietAt < TIPS.quietMs) return;
  s.tips.quietAt = now;
  addLog(s, 'event', QUIET_LINE, now);
}

/** A presence tick: schedules the first tip, or spawns one when it is due. The only place tips draw from rng. */
function spawnTick(s, now, rng) {
  if (blocked(s, now)) return;
  if (!(s.tips.nextAt > 0)) {
    s.tips.nextAt = now + TIPS.firstMs;
    return;
  }
  if (now < s.tips.nextAt) return;
  if (spawnedToday(s, now) >= TIPS.dayCap) {
    quiet(s, now);
    return;
  }
  if (s.tips.n === 0) {
    // The scripted Fat Wallet, whatever the rank; it waits while the boss lays low.
    if (!layingLow(s, now)) spawnTip(s, now, rng, 'wallet', { first: true });
    return;
  }
  const list = eligibleKinds(s, now);
  if (list.length) spawnTip(s, now, rng, pick(rng, list));
}

/**
 * Dev only (/api/dev/tip, RL_DEV=1): with a kind, puts that tip on the street now (any rank; `fuseS` shortens its
 * fuse); without one, makes the next tip due now (the next presence tick spawns it, the scripted one first).
 * Mutates s.
 */
export function devTip(s, now, rng, { kind, fuseS } = {}) {
  if (kind === undefined) {
    s.tips.offer = null;
    s.tips.nextAt = now;
    return null;
  }
  if (!own(kind)) throw new GameError(`No such tip. Try one of: ${ORDER.join(', ')}.`, 'bad_tip');
  s.tips.offer = null;
  const offer = spawnTip(s, now, rng, kind);
  if (Number.isFinite(fuseS) && fuseS > 0) {
    offer.until = now + Math.round(fuseS * 1000);
    s.tips.nextAt = offer.until + gapOf(s.tips);
  }
  return offer;
}

// ───────────────────────────── a round ─────────────────────────────

/** Draws the round of a tip (or a Monte double). → the start spec without skin and meta. */
function deal(s, now, rng, kind, { level = 0, reduced = false, offer = null } = {}) {
  const K = TIP_KINDS[kind];
  if (kind === 'monte') {
    return prepare(s, now, rng, 'monte', { reduced, opts: { level, slow: idle(s, now, 'dealer') ? TIPS.dealerSlow : 1 } });
  }
  return prepare(s, now, rng, K.engine, { practice: isPractice(s, K.engine, K.art), reduced, opts: dealOpts(s, now, kind, offer) });
}

/** The gen opts of a tip's round: the wallet's coat, the engine's rpm reading (one engine, wider with a Wheelman). */
function dealOpts(s, now, kind, offer) {
  if (kind === 'wallet') return { coat: TIP_KINDS.wallet.coats.includes(offer?.coat) ? offer.coat : FIRST_TIP.coat };
  if (kind === 'engine') return { bags: 1, art: 'rpm', wheelman: idle(s, now, 'driver') };
  return {};
}

/** The stage's look for a tip: its title, the kind's icon, art and hint. */
function skinFor(offer) {
  const K = TIP_KINDS[offer.kind];
  return { title: offer.title, icon: K.icon, ...(K.art ? { art: K.art } : {}), hint: K.hint };
}

/**
 * The play's meta: what the card promised, carried to the finish (public: the stage shows it). heatAdded is the heat
 * the take really added (less than `heat` near the 100 ceiling): the report says that, never more.
 */
function metaFor(offer, { reduced, heatAdded }) {
  const m = {
    tip: offer.id, kind: offer.kind, name: offer.name, minutes: offer.minutes, clean: offer.clean, perfect: offer.perfect,
    cap: offer.cap, respect: offer.respect, heat: offer.heat, heatAdded
  };
  if (offer.kind === 'monte') Object.assign(m, { stake: offer.stake, pots: offer.pots, level: 0, reduced: !!reduced });
  if (offer.kind === 'snitch') m.relief = offer.relief;
  return m;
}

const report = (grade, stamp, effects, extra = {}) => ({ grade, stamp, effects: effects.filter((e) => e.v), ...extra });
/** The heat the take added (an older play's meta has only the nominal figure). */
const takeHeat = (m) => (Number.isFinite(m.heatAdded) ? m.heatAdded : Number(m.heat) || 0);

/**
 * True when the round had no input at all: the wallet never moved, no hold, no mark. A practice round floors every
 * grade at GOOD, so the kind has to tell "tried and missed" (the practice gift) from "did nothing" (a fumble) itself.
 * A round dealt on the old tap engines before the tips moved off them (an open play in a save from then) is still
 * judged the way it was: no tap at all.
 */
function untouched(engine, graded) {
  if (engine === 'lift') return graded.marks?.[0] === 'still'; // LIFT: the wallet never moved (a yank that turns him is a try)
  if (engine === 'scan') return !(graded.taps > 0); // SCAN: no window marked
  if (!Array.isArray(graded.marks) || graded.marks.some((k) => k !== 'miss')) return false;
  if (Array.isArray(graded.fills)) return graded.fills.every((f) => f == null); // POUR: where each hold settled
  if (Array.isArray(graded.pos)) return graded.pos.every((p) => p == null); // NEEDLE (an old save): where each tap landed
  if (Object.hasOwn(graded, 'wild')) return !(graded.wild > 0); // WHACK (an old save): five misses and no stray tap
  return false;
}

/** A wallet, engine or snitch that came to nothing: FUMBLED (a fumble on the street adds heat, an abandon does not). */
function fumbled(s, play, now, { heat = 0 } = {}) {
  const m = play.meta || {};
  const K = TIP_KINDS[m.kind] || TIP_KINDS.wallet;
  const added = heat ? addHeat(s, heat) : 0;
  addLog(s, 'op', K.lost, now);
  return report('FUMBLED', 'FUMBLED', [{ k: 'heat', v: round2(takeHeat(m) + added) }]);
}

/** A Monte lost (a wrong card, no card, or an abandoned shuffle): the stake and any pot stay on the crate. */
function lost(s, play, now) {
  const m = play.meta || {};
  const level = Number.isInteger(m.level) ? m.level : 0;
  addLog(s, 'op', TIP_KINDS.monte.lost, now);
  return report('LOST', 'LOST', [{ k: 'cash', v: -(m.stake || 0) }], { pot: level > 0 ? m.pots?.[level - 1] || 0 : 0 });
}

/** Banks a Monte pot into the stash. */
function bank(s, m, now, ctx, { stamp = 'BANKED' } = {}) {
  const level = Number.isInteger(m.level) ? m.level : 0;
  const pot = Math.max(0, Math.round(m.pots?.[level] || 0));
  payCash(s, pot);
  const rankUp = payRespect(s, m.respect || 0, now, ctx);
  addLog(s, 'op', `${TIP_KINDS.monte.won[0]}: ${formatMoney(pot)} into the stash.`, now);
  return report('WON', stamp, [{ k: 'cash', v: pot }, { k: 'respect', v: m.respect || 0 }], { pot, ...(rankUp ? { rankUp } : {}) });
}

/** The finish of a Fat Wallet or a Running Engine. A practice round with no input at all pays nothing either. */
function finishCash(s, play, graded, now, ctx) {
  const m = play.meta;
  if (graded.grade === 'MISS') return fumbled(s, play, now, { heat: TIPS.fumbleHeat });
  if (play.params?.practice && untouched(play.engine, graded)) return fumbled(s, play, now);
  const perfect = graded.grade === 'PERFECT';
  const cash = Math.max(0, Math.min(perfect ? m.perfect : m.clean, m.cap));
  payCash(s, cash);
  const rankUp = payRespect(s, m.respect, now, ctx);
  const K = TIP_KINDS[m.kind];
  addLog(s, 'op', `${K.won[perfect ? 1 : 0]}. ${formatMoney(cash)} into the stash.`, now);
  return report(perfect ? 'PERFECT' : 'CLEAN', perfect ? 'PERFECT' : K.stamp,
    [{ k: 'cash', v: cash }, { k: 'heat', v: takeHeat(m) }, { k: 'respect', v: m.respect }], rankUp ? { rankUp } : {});
}

/** The finish of a Snitch in the Window: heat off (through the hourly cap), and respect on a Perfect. */
function finishSnitch(s, play, graded, now, ctx) {
  const m = play.meta;
  if (graded.grade === 'MISS' || (play.params?.practice && untouched(play.engine, graded))) return fumbled(s, play, now);
  const perfect = graded.grade === 'PERFECT';
  const relief = relieve(s, now, perfect ? TIPS.relief.perfect : TIPS.relief.clean);
  const respect = perfect ? m.respect : 0;
  const rankUp = payRespect(s, respect, now, ctx);
  addLog(s, 'op', TIP_KINDS.snitch.won[perfect ? 1 : 0], now);
  return report(perfect ? 'PERFECT' : 'CLEAN', perfect ? 'PERFECT' : TIP_KINDS.snitch.stamp,
    [{ k: 'heat', v: -relief }, { k: 'respect', v: respect }], { relief, ...(rankUp ? { rankUp } : {}) });
}

/** The finish of a Monte round: a win banks at the top level or opens Walk away / Double it; anything else is LOST. */
function finishMonte(s, play, graded, now, ctx) {
  const m = play.meta;
  if (graded.grade !== 'PERFECT') return lost(s, play, now);
  const level = Number.isInteger(m.level) ? m.level : 0;
  if (level >= TIPS.potSm.length - 1) return bank(s, m, now, ctx, { stamp: 'WON' });
  const pot = m.pots[level];
  return report('WON', 'WON', [], { pot, next: { options: ['walk', 'again'], pot, double: m.pots[level + 1] } });
}

/** A round never finished (closed early, timed out, or finished too late): FUMBLED with no extra heat, or a LOST Monte. */
function abandoned(s, play, now) {
  return play.meta?.kind === 'monte' ? lost(s, play, now) : fumbled(s, play, now);
}

// ───────────────────────────── the kind ─────────────────────────────

/**
 * The kind. `live` is the feature switch (LIVE.tip): off, no tip spawns, an offer on the street goes, and taking or
 * passing one is refused with "Not open yet."; a round already dealt still finishes. Tests build it with their own.
 */
export const makeTipKind = ({ live = () => isLive('tip') } = {}) => ({
  kind: 'tip',

  /** POST /api/play/start { kind: 'tip', ref: offerId }: takes the offer (heat, the Monte stake) and deals the round. */
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    if (!live()) throw new GameError(TIP_ERRORS.closed, 'not_open');
    const o = validOffer(s.tips.offer) ? s.tips.offer : null;
    if (!o || o.id !== ref || now > o.until + TIPS.graceMs) throw new GameError(TIP_ERRORS.gone, 'play_gone');
    if (jailed(s, now)) throw new GameError(TIP_ERRORS.jail, 'jail');
    if (o.kind !== 'snitch' && layingLow(s, now)) throw new GameError(TIP_ERRORS.low, 'laylow');
    if (o.kind === 'monte') spend(s, o.stake, 'the stake');
    const heatAdded = addHeat(s, o.heat);
    s.tips.offer = null;
    s.tips.nextAt = now + gapOf(s.tips);
    const spec = deal(s, now, rng, o.kind, { reduced, offer: o });
    return { ...spec, skin: skinFor(o), meta: metaFor(o, { reduced, heatAdded }) };
  },

  /**
   * The round, graded and paid. A round taken before the boss went to County comes to nothing once he is there: an
   * abandon (FUMBLED with no extra heat; a Monte is LOST), the same as Work It, whose rounds stop counting at the cell
   * door.
   */
  finish(s, play, graded, now, ctx) {
    const kind = play.meta?.kind;
    if (graded.late || jailed(s, now)) return abandoned(s, play, now);
    const out = kind === 'monte' ? finishMonte(s, play, graded, now, ctx)
      : kind === 'snitch' ? finishSnitch(s, play, graded, now, ctx)
        : finishCash(s, play, graded, now, ctx);
    return Array.isArray(graded.marks) ? { marks: graded.marks, ...out } : out;
  },

  /** Closed early: a fumble with no extra heat; an abandoned Monte is LOST (the page could see the queen). */
  forfeit(s, play, now) {
    return abandoned(s, play, now);
  },

  /** Never finished: the same as a forfeit. */
  expire(s, play, now) {
    return abandoned(s, play, now);
  },

  /**
   * POST /api/play/next after a Monte win: 'walk' banks the pot, 'again' deals the double. Unanswered: walk. A boss
   * jailed or laying low since the win cannot sit down for the double (the same rules as a take): he walks with the pot.
   */
  next(s, c, choice, now, rng, ctx) {
    const m = c.meta || {};
    const level = Number.isInteger(m.level) ? m.level : 0;
    const barred = jailed(s, now) || layingLow(s, now);
    if (choice === 'again' && rng && !barred && level < TIPS.potSm.length - 1) {
      const spec = deal(s, now, rng, 'monte', { level: level + 1, reduced: m.reduced === true });
      return { start: { ...spec, skin: c.skin, meta: { ...m, level: level + 1 } } };
    }
    return { report: bank(s, m, now, ctx) };
  },

  /** POST /api/play/pass { kind: 'tip', ref: offerId }: lets the offer go, at no cost. */
  pass(s, ref, now) {
    if (!live()) throw new GameError(TIP_ERRORS.closed, 'not_open');
    const o = s.tips.offer;
    if (!isObj(o) || o.id !== ref) throw new GameError(TIP_ERRORS.gone, 'play_gone');
    s.tips.offer = null;
    s.tips.nextAt = now + gapOf(s.tips);
  },

  /** Every tick: a burnt-out offer (or one the boss can no longer take) goes. Presence ticks only: the spawner. */
  housekeeping(s, now, rng, ctx) {
    prune(s, now);
    const o = s.tips.offer;
    if (o && (!live() || !validOffer(o) || now > o.until + TIPS.graceMs || jailed(s, now) || (o.kind !== 'snitch' && layingLow(s, now)))) {
      s.tips.offer = null;
    }
    if (ctx?.present && live()) spawnTick(s, now, rng);
  }
});

export default makeTipKind();
