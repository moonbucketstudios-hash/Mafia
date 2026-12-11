// The Getaway (docs/plays/chase.md, PLAN §3.4): a bust on a single collect can turn into a chase. The bust is applied
// in full first (engine.js applyBust, which leaves its record on ctx.bust) and the chase can only give some of it back
// (apply, then refund), so nothing else in the game has a pending bust to respect: spending the stash while the sirens
// wail dodges nothing.
//
//   onCollect  a chaseable bust: public s.plays.chase = { id, runId, opId, at, until, tutorial, started: false }, the
//              refund in the hidden bag s.hidden.chase = { id, at, refund, wheel, pen: null }, and outcome.chase =
//              { id, until, tutorial } for the SIRENS panel. 30 s to decide.
//   start      POST /api/play/start { kind: 'chase', ref: <chase id> } (allowed in jail): the committed penalty (jail
//              +25% of the time the bust added, +4 heat) lands now, and the JUNCTION round opens on the stage.
//   finish     three clean corners GOT AWAY, two WINGED, fewer BOXED IN (finish() has the numbers).
//   forfeit    Hands up on the SIRENS panel (POST /api/play/forfeit { id: <chase id> }, reached through take()): today's
//              bust and nothing more. Forfeiting the started round (or starting another play over it): BOXED IN.
//   expire     a started round never finished: BOXED IN, so closing the tab on a crash costs what the crash does.
//   housekeeping  an unstarted chase past its fuse goes quietly (today's bust); a stale bag is dropped.
//
// Every chase is settled within 60 s of the bust: 30 s fuse, at most 3.2 s to GO, 10.8 s of round (the tutorial's),
// then 5 s before housekeeping expires it.
import { GameError } from '../errors.js';
import { prepare, isPractice } from '../play.js';
import { addLog, checkRankUp } from '../engine.js';
import { dayAdd, dayTotal } from '../day.js';
import { OUTCOME_LINES } from '../story.js';
import { isLive } from '../../../shared/play/features.js';
import { crewQuality, crewDisplayName, OPS_BY_ID, rankForRespect } from '../../../shared/formulas.js';
import { formatMoney, formatDuration } from '../../../shared/format.js';

export const CHASE = Object.freeze({
  base: 0.40, // chaseable share of busts…
  perWheelman: 0.15, // … + this × crewQuality for each Wheelman on the job
  perArmored: 0.04, // … + this per Armored Cars level
  cap: 0.85, // … at most
  fuseMs: 30_000, // the SIRENS panel waits this long for Floor it
  penaltyJail: 0.25, // running: the term grows by this share of the time the bust added…
  penaltyHeat: 4, // … and heat by this much, both refunded by WINGED and GOT AWAY
  refundSeized: 0.5, // GOT AWAY: this share of the seizure back
  keepTake: 0.25, // … plus this share of the job's average pay (what fit in your coat)
  getawayHeat: 6, // … and the bust costs this much heat instead of 10
  wireRank: 3, // Associate and up get a Wire line for a getaway…
  wireKey: 'getawayWire' // … at most one per clock hour (s.day counter)
});

/** The result types (report.grade) and what each is called. */
export const CHASE_GRADES = Object.freeze({ GOT_AWAY: 'GOT AWAY', WINGED: 'WINGED', BOXED_IN: 'BOXED IN', HANDS_UP: 'BUSTED' });

/** Wire lines for a getaway at Associate and up ({name}: the boss). */
export const GETAWAY_WIRE = Object.freeze([
  '{name} lost three cruisers on the Carmine bridge.',
  'Dispatch had {name} boxed in at the docks. Dispatch was wrong.',
  'Three cruisers, one black sedan, no arrest. {name} is still out there.',
  'Port Carmine police lost {name} somewhere under the Route 9 overpass.'
]);

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const round2 = (n) => Math.round(n * 100) / 100;
const opName = (opId) => (typeof opId === 'string' && Object.hasOwn(OPS_BY_ID, opId) ? OPS_BY_ID[opId].name : 'the job');
const shortName = (m) => m.nick || String(m.name || '').split(' ')[0] || 'Your driver';
/** A line from a list, picked by the chase's own number: no rng, so expire and forfeit can use it too. */
const pickBy = (id, list) => list[(Number.parseInt(String(id).replace(/\D/g, ''), 10) || 0) % list.length];
const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? vars[k] : m));

/** The chaseable share of a bust on `run`: 40% + 15% × quality per Wheelman on the job + 4% per Armored Cars level, ≤ 85%. */
export function chaseChance(s, run) {
  let p = CHASE.base;
  for (const id of run.crew || []) {
    const m = s.crew.find((c) => c.id === id);
    if (m?.role === 'driver') p += CHASE.perWheelman * crewQuality(m);
  }
  p += CHASE.perArmored * Math.max(0, Number(s.upgrades?.armored) || 0);
  return Math.min(CHASE.cap, p);
}

/** The best Wheelman on the job (by skill) as the engine wants him: { name, skill, face, gender }, or null. */
function wheelmanOf(s, run) {
  let best = null;
  for (const id of run.crew || []) {
    const m = s.crew.find((c) => c.id === id);
    if (m?.role === 'driver' && (!best || m.skill > best.skill)) best = m;
  }
  return best ? { name: shortName(best), skill: best.skill, face: best.seed || 0, gender: best.gender === 'f' ? 'f' : 'm' } : null;
}

// ───────────────────────────── jail ─────────────────────────────

/**
 * lengthenJail(s, now, frac): the running term grows by `frac` of what is left of it, the contract of PLAN §3.5
 * (jail.js will have the shared one; this is The Getaway's local copy until then):
 *   newUntil = now + (until − now) × (1 + frac);  bail = bail × (newUntil − since) / (until − since)
 * so bailCost stays proportional, and stats.jailSeconds grows by the time added. No running term: nothing happens.
 * Mutates s. → { until, added } (added in seconds), or null when there was no running term.
 */
export function lengthenJail(s, now, frac) {
  const j = s.jail;
  if (!j || !(j.until > now) || !(frac > 0)) return null;
  const until = Math.round(now + (j.until - now) * (1 + frac));
  const span = j.until - j.since;
  if (span > 0) j.bail = Math.round(j.bail * ((until - j.since) / span));
  const added = Math.round((until - j.until) / 1000);
  j.until = until;
  s.stats.jailSeconds = (s.stats.jailSeconds || 0) + added;
  return { until, added };
}

/** Takes `ms` off the running term (the boss walks if that ends it); bail and stats.jailSeconds shrink with it. → ms cut. */
function cutJail(s, now, ms) {
  const j = s.jail;
  if (!j || !(j.until > now) || !(ms > 0)) return 0;
  const until = Math.round(j.until - ms);
  const cut = j.until - Math.max(now, until);
  if (until <= now) {
    s.jail = null;
  } else {
    const span = j.until - j.since;
    if (span > 0) j.bail = Math.max(0, Math.round(j.bail * ((until - j.since) / span)));
    j.until = until;
  }
  s.stats.jailSeconds = Math.max(0, (s.stats.jailSeconds || 0) - Math.round(cut / 1000));
  return cut;
}

/**
 * GOT AWAY's jail: the term goes back to what it was before the bust (jailBefore, or free) while it is still exactly
 * the one the chase started from; if another term has merged into it since, it is shortened by the bust's time and the
 * penalty instead. Nothing when there was no term to run from (bail posted before Floor it). → ms off the stay.
 */
function freeFromJail(s, now, refund, pen) {
  if (!pen || pen.until === null) return 0;
  const j = s.jail;
  if (!j || !(j.until > now)) return 0;
  if (pen.intact && j.until === pen.until) {
    const before = isObj(refund.jailBefore) && refund.jailBefore.until > now ? { ...refund.jailBefore } : null;
    const cut = j.until - (before ? before.until : now);
    s.jail = before;
    s.stats.jailSeconds = Math.max(0, (s.stats.jailSeconds || 0) - Math.round(cut / 1000));
    return cut;
  }
  return cutJail(s, now, refund.jailAdded * 1000 + pen.jailMs);
}

/** Undoes the bust's arrests (jail time and the 10 loyalty), for members still serving exactly that arrest. → [{ id, name }]. */
function freeCrew(s, refund) {
  const freed = [];
  for (const a of refund.arrested || []) {
    const m = s.crew.find((c) => c.id === a.id);
    if (!m || m.jailUntil !== a.jailUntilAfter) continue;
    m.jailUntil = Number.isFinite(a.jailUntilBefore) ? a.jailUntilBefore : 0;
    if (Number.isFinite(a.loyaltyBefore) && Number.isFinite(a.loyaltyAfter)) {
      m.loyalty = Math.min(100, Math.max(0, m.loyalty + (a.loyaltyBefore - a.loyaltyAfter)));
    }
    freed.push({ id: m.id, name: crewDisplayName(m) });
  }
  return freed;
}

const coolHeat = (s, n) => {
  const before = s.heat;
  s.heat = Math.max(0, round2(s.heat - Math.max(0, n)));
  return round2(before - s.heat);
};

// ───────────────────────────── state ─────────────────────────────

/** The pending or running chase and its bag when they belong together, else nulls. */
function current(s) {
  const c = isObj(s.plays.chase) ? s.plays.chase : null;
  const bag = isObj(s.hidden.chase) ? s.hidden.chase : null;
  return c && bag && bag.id === c.id && isObj(bag.refund) ? { c, bag } : { c: null, bag: null };
}

function clear(s) {
  s.plays.chase = null;
  delete s.hidden.chase;
}

/** The chase a stage play is for (play.ref), once started; clears it. → { c, bag } or nulls. */
function settle(s, play) {
  const { c, bag } = current(s);
  if (!c || !c.started || c.id !== play.ref) return { c: null, bag: null };
  clear(s);
  return { c, bag };
}

// ───────────────────────────── results ─────────────────────────────

function line(type, c, vars) {
  const lines = OUTCOME_LINES[type]?.all || [];
  return lines.length ? fill(pickBy(c.id, lines), vars) : '';
}

function gotAway(s, c, bag, now, ctx) {
  const r = bag.refund;
  const pen = bag.pen || { jailMs: 0, heat: 0, until: null, intact: false };
  const op = opName(c.opId);
  const jailMs = freeFromJail(s, now, r, pen);
  const freed = freeCrew(s, r);
  const refund = Math.max(0, Math.floor((r.seized || 0) * CHASE.refundSeized));
  const take = Math.max(0, Math.round(CHASE.keepTake * (r.avgPay || 0)));
  s.stash = round2(s.stash + refund + take);
  s.stats.seized = Math.max(0, (s.stats.seized || 0) - refund);
  s.stats.earned = (s.stats.earned || 0) + take;
  const respectBefore = s.respect;
  const respect = Math.max(0, -(r.respectDelta || 0));
  s.respect += respect;
  const heat = coolHeat(s, (r.heatDelta || 0) + pen.heat - CHASE.getawayHeat);
  s.stats.getaways = (s.stats.getaways || 0) + 1;
  const rankUp = checkRankUp(s, respectBefore, now, ctx);
  addLog(s, 'op', `Got away after ${op}. ${formatMoney(refund)} of the seizure back, ${formatMoney(take)} in your coat${jailMs > 0 ? ', and no County' : ''}.`, now);
  if (rankForRespect(s.respect).index >= CHASE.wireRank && dayTotal(s, now, CHASE.wireKey, 1) < 1) {
    dayAdd(s, now, CHASE.wireKey);
    ctx.posts.push({ kind: 'event', text: fill(pickBy(c.id, GETAWAY_WIRE), { name: s.name }) });
  }
  return {
    grade: 'GOT_AWAY', stamp: CHASE_GRADES.GOT_AWAY, refund, take, freed, ...(rankUp ? { rankUp } : {}),
    line: line('escaped', c, { op, payout: formatMoney(take) }),
    effects: [{ k: 'cash', v: refund + take }, { k: 'jail', v: -jailMs }, { k: 'heat', v: -heat }, { k: 'respect', v: respect }]
  };
}

function winged(s, c, bag, now) {
  const r = bag.refund;
  const pen = bag.pen || { jailMs: 0, heat: 0, until: null };
  const op = opName(c.opId);
  const jailMs = pen.until === null ? 0 : cutJail(s, now, pen.jailMs + r.jailAdded * 500);
  const freed = freeCrew(s, r);
  const heat = coolHeat(s, pen.heat);
  s.stats.closeCalls = (s.stats.closeCalls || 0) + 1;
  const crew = freed.length ? ` ${freed.map((f) => f.name).join(', ')} walk${freed.length === 1 ? 's' : ''}.` : '';
  addLog(s, 'op', `Winged after ${op}: shook most of the cruisers.${jailMs > 0 ? ` ${formatDuration(jailMs / 1000)} off your time.` : ''}${crew}`, now);
  return {
    grade: 'WINGED', stamp: CHASE_GRADES.WINGED, freed,
    line: line('winged', c, { op, payout: formatMoney(0) }),
    effects: [{ k: 'jail', v: -jailMs }, { k: 'heat', v: -heat }]
  };
}

function boxedIn(s, c, bag, now) {
  const pen = bag?.pen || { jailMs: 0, heat: 0 };
  const op = opName(c.opId);
  const cost = [pen.jailMs > 0 ? `${formatDuration(pen.jailMs / 1000)} more in County` : '', pen.heat > 0 ? `${Math.round(pen.heat)} heat` : ''].filter(Boolean);
  addLog(s, 'bust', `Boxed in after ${op}.${cost.length ? ` Running cost you ${cost.join(' and ')}.` : ''}`, now);
  return {
    grade: 'BOXED_IN', stamp: CHASE_GRADES.BOXED_IN,
    line: line('boxed', c, { op, payout: formatMoney(0) }),
    effects: [{ k: 'jail', v: pen.jailMs }, { k: 'heat', v: pen.heat }]
  };
}

// ───────────────────────────── the kind ─────────────────────────────

export default {
  kind: 'chase',

  /** A bust on a single collect: maybe a chase. The draw comes after every existing one (docs/plays/README.md §10). */
  onCollect(s, run, outcome, now, ctx) {
    if (!isLive('chase') || outcome?.type !== 'busted') return;
    const bust = ctx.bust;
    if (!isObj(bust) || bust.runId !== run.runId || s.plays.chase) return;
    // The first chase is the tutorial: always on offer until it has been run once.
    const tutorial = isPractice(s, 'junction');
    if (!tutorial && !(ctx.rng() < chaseChance(s, run))) return;
    const id = `c-${run.runId}`; // one chase per run; no s.seq draw, so an ignored chase leaves today's state
    const until = now + CHASE.fuseMs;
    const arrested = (bust.arrested || []).map((a) => {
      const m = s.crew.find((c) => c.id === a.id);
      return { ...a, jailUntilAfter: m ? m.jailUntil : null, loyaltyAfter: m ? m.loyalty : null };
    });
    s.plays.chase = { id, runId: run.runId, opId: run.opId, at: now, until, tutorial, started: false };
    s.hidden.chase = {
      id, at: now, wheel: wheelmanOf(s, run), pen: null,
      refund: { ...bust, jailBefore: isObj(bust.jailBefore) ? { ...bust.jailBefore } : null, arrested }
    };
    outcome.chase = { id, until, tutorial };
  },

  /** Floor it: the committed penalty now, then the JUNCTION round. */
  start(s, now, rng, ctx, { ref, reduced } = {}) {
    if (!isLive('chase')) throw new GameError('Not open yet.', 'not_open');
    const { c, bag } = current(s);
    if (!c || c.id !== ref || c.started) throw new GameError('The sirens have moved on.', 'play_gone');
    if (now > c.until) throw new GameError('Too late to run. They have you.', 'play_gone');
    const practice = !!c.tutorial && isPractice(s, 'junction');
    const spec = prepare(s, now, rng, 'junction', {
      practice, reduced, opts: { wheel: bag.wheel, scanner: Math.max(0, Number(s.upgrades?.scanner) || 0) }
    });
    // The committed penalty: running costs this whatever happens next, and only a good run gives it back.
    const running = s.jail && s.jail.until > now ? s.jail : null;
    const intact = !!running && running.until === bag.refund.jailUntil;
    let jailMs = 0;
    if (running) {
      const before = running.until;
      const add = CHASE.penaltyJail * Math.max(0, bag.refund.jailAdded || 0) * 1000;
      if (add > 0) lengthenJail(s, now, add / (before - now));
      jailMs = s.jail.until - before;
    }
    const heatBefore = s.heat;
    s.heat = Math.min(100, round2(s.heat + CHASE.penaltyHeat));
    bag.pen = { jailMs, heat: round2(s.heat - heatBefore), until: running ? s.jail.until : null, intact };
    c.started = true;
    return { ...spec, meta: { tutorial: practice, op: opName(c.opId) } };
  },

  finish(s, play, graded, now, ctx) {
    const { c, bag } = settle(s, play);
    if (!c) throw new GameError('That chase is over.', 'play_gone');
    if (graded.late) return { ...boxedIn(s, c, bag, now), clean: 0 };
    const clean = Array.isArray(graded.parts) ? graded.parts.reduce((a, b) => a + (b > 0 ? 1 : 0), 0) : 0;
    const out = graded.grade === 'PERFECT' ? gotAway(s, c, bag, now, ctx)
      : graded.grade === 'GOOD' ? winged(s, c, bag, now)
        : boxedIn(s, c, bag, now);
    return { ...out, clean, marks: graded.marks || [] };
  },

  forfeit(s, play, now) {
    // Hands up on the SIRENS panel (the pending chase, handed over by take): today's bust, nothing more.
    if (play.pending) return { grade: 'HANDS_UP', stamp: CHASE_GRADES.HANDS_UP, effects: [] };
    const { c, bag } = settle(s, play);
    return c ? { ...boxedIn(s, c, bag, now), clean: 0 } : { grade: 'BOXED_IN', stamp: CHASE_GRADES.BOXED_IN, effects: [] };
  },

  expire(s, play, now) {
    const { c, bag } = settle(s, play);
    return c ? { ...boxedIn(s, c, bag, now), clean: 0, expired: true } : null;
  },

  /** POST /api/play/forfeit { id: <chase id> } on the SIRENS panel reaches the pending chase here (Hands up). */
  take(s, id, now, action) {
    if (action !== 'forfeit') return null;
    const c = isObj(s.plays.chase) ? s.plays.chase : null;
    if (!c || c.id !== id || c.started) return null;
    clear(s);
    return { id, ref: id, engine: 'junction', params: {}, goAt: c.at, deadline: c.until, issuedAt: c.at, meta: null, pending: true };
  },

  /** No rng: the fuse runs out (today's bust), and anything left over from a chase that is gone is dropped. */
  housekeeping(s, now) {
    const c = s.plays.chase;
    // Only a chase this kind dealt ({ runId, started, … }) is ours to drop; s.plays.chase is also the framework's
    // side-play slot (docs/plays/README.md §6), and a side play some other kind keeps there is left alone.
    if (!isObj(c) || typeof c.runId !== 'string' || typeof c.started !== 'boolean') {
      if (s.hidden.chase !== undefined) delete s.hidden.chase;
      return;
    }
    const { c: ok } = current(s);
    const open = s.plays.open;
    const running = ok && ok.started && open?.kind === 'chase' && open.ref === ok.id;
    if (!ok || !isLive('chase') || (!ok.started && now > ok.until) || (ok.started && !running)) clear(s);
  }
};
