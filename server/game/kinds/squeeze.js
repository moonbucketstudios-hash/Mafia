// The Squeeze (docs/plays/squeeze.md, PLAN §3.3): after a single collect, lean on the counterpart for a bigger take.
// Press and hold while the take climbs (up to +20% at the full 3.2 s), and let go before he snaps: hold past the snap
// and he walks with 10% of the take. A cold one never snaps: hold the full squeeze and he folds (+25%, and half the
// job's respect again).
//
// There is no start: onCollect deals a squeeze on a single collect of a clean or sideways job of 20 s or more, from
// Runner once the boss has 3 clean jobs, never in County (Collect all never squeezes). It is a side play: the public
// record sits in s.plays.squeeze (at most 3, one per job, 60 s each) and the secret (L, where he snaps) in
// s.hidden.squeeze, which the view strips. POST /api/play/finish { id, inputs: { holdMs } } grades it (the HOLD engine, shared/play/hold.js) and
// /forfeit lets it go; both reach it through take(). Every draw comes from the injected rng after maybeTriggerEvent,
// and the secret never comes from a seed: the flares are public, where he snaps is not.
import { GameError } from '../errors.js';
import { PLAY } from '../play.js';
import { addLog, checkRankUp, nextId } from '../engine.js';
import { isLive } from '../../../shared/play/features.js';
import { HOLD, bonusAt } from '../../../shared/play/hold.js';
import { randInt, pick, seed32 } from '../../../shared/play/rand.js';
import { OPS_BY_ID, rankForRespect } from '../../../shared/formulas.js';
import { formatMoney, formatNumber } from '../../../shared/format.js';

export const SQUEEZE = Object.freeze({
  minRank: 1, // Runner
  minClean: 3, // clean jobs (stats.opsSuccess) before the first squeeze
  minPlannedMs: 20_000, // only jobs planned at 20 s or more
  windowMs: 60_000, // a squeeze stays open this long after the collect
  maxOpen: 3, // open squeezes at most (one per job): a fourth lets the oldest go
  fullMs: HOLD.fullMs, // the full squeeze (3.2 s)
  flareMs: Object.freeze([300, 2700]), // the real flare T
  leadMs: Object.freeze([350, 800]), // he snaps this long after the real flare: L = T + lead
  cold: 0.15, // he never snaps (L = ∞): hold the full squeeze and he folds
  coldBluff: 0.35, // a cold one still shows one bluff flare
  bluff: 0.25, // the rest: a bluff flare earlier than T − 500 first
  bluffGapMs: 500,
  fold: 0.25, // he folded: +25% of the take
  foldRespect: 0.5, // and half the job's respect again
  walk: 0.1, // he walked: −10% of the take, from the stash, never below 0
  steady: 5, // "Steady hands ×5": from five squeezes in a row
  steadyRespect: 0.05, // every squeeze adds 5% of the job's respect
  futureSlackMs: 300 // a hold can be no longer than the time since the collect, plus this
});

// Who gets squeezed, by racket: always a business or criminal counterpart, never one of the women who work the
// Nightlife trade (there it is the club manager, on the house's books). All men, as the copy says "he".
const WHO_BY_CAT = { street: 'fence', arms: 'fence', heists: 'fence', drugs: 'buyer', rackets: 'shop', vice: 'club' };

/**
 * Every counterpart's copy: the name (in a sentence: `who`), what he says when the squeeze opens, at a flare, and when
 * it ends. `npc` draws a story character's portrait; `look` a seeded face (a portrait role look).
 */
export const COUNTERPARTS = Object.freeze({
  fence: {
    name: 'Two-Tone', who: 'Two-Tone', npc: 'fence',
    open: ['That\'s everything, I swear on my mother.', 'Count it twice if you like. It\'s all there.', 'Times are lean, friend. That\'s the whole take.'],
    flare: ['Easy. Easy now.', 'Don\'t push your luck.', 'You\'re testing me.'],
    paid: ['Fine. Take it and get out of my shop.', 'Here. Happy now?', 'There. Now we\'re square.'],
    fold: ['All right! All of it. Just go.', 'Take it. Take the sock too.'],
    walk: ['We\'re done. Find another fence.', 'Get out. I keep the rest for my trouble.']
  },
  buyer: {
    name: 'The buyer', who: 'the buyer', look: 'dealer',
    open: ['That\'s the agreed price. Not a dime more.', 'Product was light. I\'m being generous.', 'Take it or leave it. I got other suppliers.'],
    flare: ['Careful. I got friends too.', 'Don\'t lean on me.', 'Watch your tone.'],
    paid: ['Fine. Call it a quality bonus.', 'Here. Don\'t make it a habit.'],
    fold: ['All right, all right! Take it.', 'Fine. Everything I brought.'],
    walk: ['Deal\'s off. I keep my cut.', 'I\'m gone. Find another buyer.']
  },
  shop: {
    name: 'The shopkeeper', who: 'the shopkeeper', look: 'accountant',
    open: ['Business is slow. That\'s all I can spare.', 'The register\'s empty, I swear it.', 'That\'s the whole week. Count it.'],
    flare: ['Please. I got a family.', 'Don\'t do this to me.', 'I know people too, you know.'],
    paid: ['Here. From the back room.', 'Take it. Just leave the windows alone.'],
    fold: ['Everything! Take everything!', 'The safe too. Just go.'],
    walk: ['Get out of my store.', 'Next week I pay somebody else.']
  },
  club: {
    name: 'The club manager', who: 'the club manager', look: 'boss',
    open: ['The house had a quiet night. That\'s the cut.', 'The bar only just covered the band. That\'s it.', 'A big spender skipped his tab. That\'s all there is.'],
    flare: ['Not in front of the customers.', 'Keep your voice down.', 'You\'re scaring off the trade.'],
    paid: ['Fine. Straight from the house\'s books.', 'Here. Off the high roller\'s tab.'],
    fold: ['All right! The whole night\'s take.', 'Everything in the office. Go.'],
    walk: ['We\'re finished. The door\'s that way.', 'Out. The house keeps a slice.']
  }
});

/** The words on the squeeze's stamps and in the Log ({who}, {op}, {money}, {respect} filled in). */
export const SQUEEZE_COPY = Object.freeze({
  stamp: { SQUEEZED: 'Squeezed +{pct}%', FOLDED: 'He folded', WALKED: 'He walked' },
  log: {
    SQUEEZED: 'Leaned on {who} over {op}. {money} more.',
    FOLDED: '{name} folded over {op}. {money}, respect +{respect}.',
    WALKED: '{name} walked over {op} and kept {money} of the take.',
    steady: 'Steady hands: respect +{respect}.'
  },
  refused: { gone: 'That squeeze is gone.', bad: 'That squeeze did not count.' }
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const mine = (q) => isObj(q) && q.kind === 'squeeze';
const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? vars[k] : m));
const counterpartOf = (as) => (Object.hasOwn(COUNTERPARTS, as) ? COUNTERPARTS[as] : COUNTERPARTS.fence);
const opName = (opId) => (Object.hasOwn(OPS_BY_ID, opId) ? OPS_BY_ID[opId].name : 'the job');

/** The secret bag, made on first use (an old save, or a boss who never squeezed, has none). */
function bag(s, create = false) {
  if (!isObj(s.hidden.squeeze)) {
    if (!create) return null;
    s.hidden.squeeze = {};
  }
  return s.hidden.squeeze;
}

/** Takes the secret of squeeze `id` out of the bag (null when there is none). The bag goes when it is empty. */
function takeSecret(s, id) {
  const b = bag(s);
  if (!b || !Object.hasOwn(b, id)) return null;
  const secret = b[id];
  delete b[id];
  if (!Object.keys(b).length) delete s.hidden.squeeze;
  return isObj(secret) ? secret : null;
}

/** The squeezes open now (this kind's records only: other side plays may share the list in tests). */
const openSqueezes = (s) => s.plays.squeeze.filter(mine);

/**
 * Deals the counterpart's tell and where he snaps, on the injected rng (never from a seed): the real flare T in
 * U[300, 2,700] ms and the snap L = T + U[350, 800]; 15% are cold (no snap; 35% of those show one bluff flare); 25% of
 * the rest flare once as a bluff earlier than T − 500 first. → { flares: [ms], L: ms | null }
 */
export function dealSnap(rng) {
  const S = SQUEEZE;
  if (rng() < S.cold) {
    const flares = rng() < S.coldBluff ? [randInt(rng, S.flareMs[0], S.flareMs[1])] : [];
    return { flares, L: null };
  }
  const T = randInt(rng, S.flareMs[0], S.flareMs[1]);
  const L = T + randInt(rng, S.leadMs[0], S.leadMs[1]);
  const flares = [T];
  if (rng() < S.bluff && T - S.bluffGapMs > S.flareMs[0]) flares.unshift(randInt(rng, S.flareMs[0], T - S.bluffGapMs));
  return { flares, L };
}

/**
 * What a hold of `h` ms is worth against where he snaps (`L` ms, or null for a cold one that never does): held up to
 * or past the snap he WALKED (−10%); a full hold with no snap, he FOLDED (+25%); anything shorter is SQUEEZED on the
 * bonus curve. → { grade, frac } (frac: of the take)
 */
export function gradeHold(L, h, params) {
  if (L !== null && h >= L) return { grade: 'WALKED', frac: -SQUEEZE.walk };
  if (h >= (params?.full || SQUEEZE.fullMs)) return { grade: 'FOLDED', frac: SQUEEZE.fold };
  return { grade: 'SQUEEZED', frac: bonusAt(params, h) };
}

/** The HOLD params of a squeeze record: the public curve and flares, and the 60 s window as its limit. */
const holdParams = (q) => ({ v: 1, full: q.full, max: HOLD.maxMs, cap: HOLD.cap, exp: HOLD.exp, flares: q.flares.slice(), limitMs: q.until - q.issuedAt, practice: false });

/** What the outcome and the view carry about a squeeze: everything the row needs, never where he snaps. */
function publicSqueeze(q, s) {
  return {
    id: q.id, runId: q.runId, base: q.base, flares: q.flares.slice(), full: q.full, until: q.until, issuedAt: q.issuedAt,
    who: { ...q.who }, line: q.line, flare: q.flare, coach: !(s.plays.seen.hold > 0), streak: s.stats.squeezeStreak || 0
  };
}

/** True while the boss sits a term in County. */
const jailed = (s, now) => !!(s.jail && s.jail.until > now);

/**
 * Whether this collect can be squeezed (checked before anything is drawn). Not from County: the crew may bring a
 * finished job in while the boss sits a term, but nobody haggles through the glass.
 */
function qualifies(s, run, outcome, now) {
  if (!isLive('squeeze')) return false;
  if (jailed(s, now)) return false;
  if (outcome?.type !== 'success' && outcome?.type !== 'botched') return false;
  if (!(outcome.payout > 0)) return false;
  if (rankForRespect(s.respect).index < SQUEEZE.minRank) return false;
  if (!((s.stats.opsSuccess || 0) >= SQUEEZE.minClean)) return false;
  if (!(Number(run?.planned) >= SQUEEZE.minPlannedMs)) return false;
  return !openSqueezes(s).some((q) => q.runId === run.runId);
}

/** A neutral end (let go, expired, a late finish): nothing changes. */
const neutral = (grade, q, extra = {}) => ({ grade, stamp: null, effects: [], runId: q?.runId ?? null, ...extra });

export default {
  kind: 'squeeze',

  /** After a single collect (engine.collectOp, after maybeTriggerEvent): deals a squeeze when the job qualifies. */
  onCollect(s, run, outcome, now, ctx) {
    if (!qualifies(s, run, outcome, now)) return;
    const { rng } = ctx;
    const as = WHO_BY_CAT[OPS_BY_ID[run.opId]?.cat] || 'fence';
    const C = counterpartOf(as);
    const { flares, L } = dealSnap(rng);
    const who = C.npc ? { as, name: C.name, npc: C.npc } : { as, name: C.name, seed: seed32(rng) % 1_000_000, look: C.look };
    const line = pick(rng, C.open);
    const flare = pick(rng, C.flare);
    // One per job, three at most: a fourth lets the oldest go (with no effect, like an expiry).
    let open = openSqueezes(s);
    while (open.length >= SQUEEZE.maxOpen) {
      const old = open.shift();
      takeSecret(s, old.id);
      s.plays.squeeze = s.plays.squeeze.filter((q) => q !== old);
    }
    const q = {
      id: nextId(s, 'q'), kind: 'squeeze', engine: 'hold', runId: run.runId, opId: run.opId,
      base: Math.round(outcome.payout), respect: Math.max(0, Math.round(outcome.respect || 0)),
      flares, full: SQUEEZE.fullMs, issuedAt: now, until: now + SQUEEZE.windowMs, who, line, flare
    };
    s.plays.squeeze.push(q);
    bag(s, true)[q.id] = { L, at: now };
    outcome.squeeze = publicSqueeze(q, s);
  },

  /** A finish or forfeit of an open squeeze: the play, taken off the list so it can only be used once. */
  take(s, id, now, action) {
    const i = s.plays.squeeze.findIndex((q) => mine(q) && q.id === id);
    if (i < 0) return null;
    const [q] = s.plays.squeeze.splice(i, 1);
    if (!Array.isArray(q.flares) || !Number.isFinite(q.issuedAt) || !Number.isFinite(q.until)) {
      takeSecret(s, id);
      return null;
    }
    return { id, kind: 'squeeze', ref: q.runId ?? null, engine: 'hold', skin: null, params: holdParams(q), goAt: q.issuedAt, deadline: q.until, issuedAt: q.issuedAt, meta: null, sq: q };
  },

  /**
   * The hold, graded: SQUEEZED (the bonus curve, up to +20%), FOLDED (the full hold on a cold one: +25% and half the
   * job's respect) or WALKED (held up to or past the snap: −10% of the take from the stash). A finish later than the
   * window's end + 2 s counts as no hold (the same as letting it expire); a malformed hold, or one longer than the time
   * since the collect allows, is refused (a report with `refused`) and the squeeze is spent. A squeeze dealt before the
   * boss went to County is let go (FORFEIT, nothing changes): nobody haggles through the glass.
   */
  finish(s, play, graded, now, ctx) {
    const q = play.sq;
    const secret = takeSecret(s, play.id);
    if (!q || !secret) throw new GameError(SQUEEZE_COPY.refused.gone, 'play_gone');
    if (jailed(s, now)) return neutral('FORFEIT', q);
    if (graded.late) return neutral('EXPIRED', q, { late: true });
    if (!graded.ok) throw new GameError(SQUEEZE_COPY.refused.bad, 'bad_hold');
    const h = graded.holdMs;
    if (h === null) return neutral('FORFEIT', q);
    if (h > now - q.issuedAt + SQUEEZE.futureSlackMs) throw new GameError(SQUEEZE_COPY.refused.bad, 'bad_hold');

    const { grade, frac } = gradeHold(Number.isFinite(secret.L) ? secret.L : null, h, play.params);
    const C = counterpartOf(q.who?.as);
    const vars = { who: C.who, name: C.name, op: opName(q.opId) };
    const effects = [];
    let cash = 0;
    let respect = 0;
    const pct = Math.round(frac * 100);
    if (grade === 'WALKED') {
      // The loss comes out of the stash, clamped to what is there (never spend(), which would throw).
      cash = -Math.min(Math.max(0, s.stash), Math.round(q.base * -frac)) || 0;
      s.stash = Math.max(0, s.stash + cash);
      s.stats.squeezeStreak = 0;
    } else {
      cash = Math.round(q.base * frac);
      if (grade === 'FOLDED') respect += Math.round(q.respect * SQUEEZE.foldRespect);
      s.stats.squeezeStreak = (s.stats.squeezeStreak || 0) + 1;
      s.stats.bestSqueezeStreak = Math.max(s.stats.bestSqueezeStreak || 0, s.stats.squeezeStreak);
      if (s.stats.squeezeStreak >= SQUEEZE.steady && q.respect > 0) respect += Math.max(1, Math.round(q.respect * SQUEEZE.steadyRespect));
      s.stash += cash;
      s.stats.earned += cash;
      s.stats.squeezed += cash;
    }
    let rankUp = null;
    if (respect > 0) {
      const before = s.respect;
      s.respect += respect;
      rankUp = checkRankUp(s, before, now, ctx);
    }
    if (cash) effects.push({ k: 'cash', v: cash });
    if (respect) effects.push({ k: 'respect', v: respect });
    s.plays.seen.hold = (s.plays.seen.hold || 0) + 1;
    const money = formatMoney(Math.abs(cash), { sign: cash > 0 });
    let log = fill(SQUEEZE_COPY.log[grade], { ...vars, money, respect: formatNumber(respect) });
    if (grade === 'SQUEEZED' && respect) log += ` ${fill(SQUEEZE_COPY.log.steady, { respect: formatNumber(respect) })}`;
    addLog(s, 'op', log, now);
    const lines = grade === 'WALKED' ? C.walk : grade === 'FOLDED' ? C.fold : C.paid;
    return {
      grade, stamp: fill(SQUEEZE_COPY.stamp[grade], { pct: String(pct) }), pct, holdMs: h, cash, respect, effects,
      line: lines[h % lines.length], streak: s.stats.squeezeStreak, best: s.stats.bestSqueezeStreak,
      steady: s.stats.squeezeStreak >= SQUEEZE.steady, runId: q.runId, rankUp
    };
  },

  /** Let go without squeezing (the report closed, or another stage): nothing changes. */
  forfeit(s, play) {
    takeSecret(s, play.id);
    return neutral('FORFEIT', play.sq);
  },

  /** Only stage plays expire through here; a squeeze expires in housekeeping. Neutral either way. */
  expire(s, play) {
    takeSecret(s, play.id);
    return neutral('EXPIRED', play.sq, { expired: true });
  },

  /**
   * Every tick, without drawing: a squeeze 5 s past its window goes with no effect (a finish counts until 2 s past
   * it), and a secret nothing points at any more is dropped.
   */
  housekeeping(s, now) {
    const keep = (q) => !mine(q) || (Number.isFinite(q.until) && now <= q.until + PLAY.expireAfterMs && Array.isArray(q.flares));
    if (s.plays.squeeze.some((q) => !keep(q))) s.plays.squeeze = s.plays.squeeze.filter(keep);
    const b = bag(s);
    if (b) {
      for (const id of Object.keys(b)) if (!openSqueezes(s).some((q) => q.id === id)) delete b[id];
      if (!Object.keys(b).length) delete s.hidden.squeeze;
    }
    // A squeeze whose secret is gone (a hand-edited save) cannot be graded: it goes too.
    if (openSqueezes(s).some((q) => !s.hidden.squeeze || !Object.hasOwn(s.hidden.squeeze, q.id))) {
      s.plays.squeeze = s.plays.squeeze.filter((q) => !mine(q) || (s.hidden.squeeze && Object.hasOwn(s.hidden.squeeze, q.id)));
    }
  }
};
