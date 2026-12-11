// RED LEDGER game engine. Pure functions over (state, now, rng): every action clones the state, ticks it,
// validates, mutates the clone and returns { state, result, posts }. Invalid requests throw GameError (HTTP 400).
// `posts` are Wire items ({ kind, text }) for the caller to persist. All numbers come from shared/formulas.js.
import { GAME, ROLES, HIRE_ROLES, UPGRADES, PAYROLL, OPS, VICE_RESPECT } from '../../shared/data.js';
import {
  OPS_BY_ID, FRONTS_BY_ID, clamp, rankForRespect, rankTitle, rankScale, bribeCost, rerollCost,
  crewStatus, crewDisplayName, hireCost, trainCost, bonusCost, xpForNext, hideoutInfo, upgradeCost, frontUpgradeCost,
  empireModifiers, empireValue, buffActive, patternRuns, opPreview, validateOp, totalCash, bailCost, TIME, theHideout, hasProgress, hasPhone,
  isStoryMember, bedsUsed, viceOpen, VICE_FLAG
} from '../../shared/formulas.js';
import { formatMoney, formatDuration, formatNumber, endSentence } from '../../shared/format.js';
import { PHONE_TEXTS } from '../../shared/content.js';
import { OUTCOME_LINES, STORY_CREW } from './story.js';
import { cryptoRandom, randInt, pick, weightedPick } from './rng.js';
import { generateName } from './names.js';
import { spawnEvent, applyChoice, getEventDef, isEligible, activeEvents } from './events.js';
import { imposeJail } from './jail.js';
import { GameError } from './errors.js';
import * as P from './play.js';
import { kinds } from './kinds/index.js';
import { devTip as devStreetTip } from './kinds/tips.js';
import { normalizeDay } from './day.js';
import { planRun, normalizeRun } from './runmods.js';

const { MIN, HOUR } = TIME;
const STEP_MS = 10 * MIN;
const STATE_VERSION = 1;

// The refusal every action throws (HTTP 400). It lives in errors.js so the play kinds can throw it too.
export { GameError };

// ───────────────────────────── small helpers ─────────────────────────────

/** Rounds to cents; huge values (cents are meaningless past 1e15) are only clamped to the finite range. */
const round2 = (n) => (Math.abs(n) < 1e15 ? Math.round(n * 100) / 100 : clamp(n, -Number.MAX_VALUE, Number.MAX_VALUE));
/** Safe lookup in a data table: ignores inherited keys like "constructor". */
const own = (table, key) => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : null);
const firstName = (m) => m.nick || m.name.split(' ')[0];
const roleName = (role) => ROLES[role]?.name || role;
const article = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

export function nextId(s, prefix) {
  const id = `${prefix}${s.seq}`;
  s.seq += 1;
  return id;
}

// addLog, spend, nextId and checkRankUp are exported for the play kinds (server/game/kinds, docs/plays/README.md).

/** Adds a log line, keeping the log newest first even when the line is back-dated (e.g. a jail release). */
export function addLog(s, kind, text, t) {
  const i = s.log.findIndex((l) => !(l.t > t));
  s.log.splice(i < 0 ? s.log.length : i, 0, { t, kind, text });
  if (s.log.length > GAME.maxLog) s.log.length = GAME.maxLog;
}

/** Pays `amount` from the stash first, then clean money. Throws if the player cannot afford it. */
export function spend(s, amount, what = 'that') {
  amount = Math.max(0, Math.round(amount));
  if (totalCash(s) + 1e-6 < amount) throw new GameError(`Not enough cash for ${what}. You need ${formatMoney(amount)}.`, 'cash');
  const fromStash = Math.min(s.stash, amount);
  s.stash = round2(s.stash - fromStash);
  s.clean = round2(Math.max(0, s.clean - (amount - fromStash)));
  return amount;
}

function findMember(s, crewId) {
  const m = typeof crewId === 'string' ? s.crew.find((c) => c.id === crewId) : null;
  if (!m) throw new GameError('No such crew member.');
  return m;
}

function removeMember(s, id) {
  s.crew = s.crew.filter((m) => m.id !== id);
  for (const run of s.active) run.crew = run.crew.filter((c) => c !== id);
}

function fill(text, vars) {
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? vars[k] : m));
}

// ───────────────────────────── state creation & migration ─────────────────────────────

function emptyStats() {
  return {
    opsStarted: 0, opsSuccess: 0, opsBotched: 0, busts: 0, raids: 0, earned: 0, seized: 0, wagesPaid: 0, bribesPaid: 0, eventsSeen: 0, jailSeconds: 0, bestScore: 0,
    // the plays (docs/plays/README.md): Work It rounds, the Squeeze, the Getaway
    rounds: 0, perfects: 0, perfectStreak: 0, bestPerfectStreak: 0, squeezed: 0, squeezeStreak: 0, bestSqueezeStreak: 0, getaways: 0, closeCalls: 0
  };
}

/** Fills in anything missing from an older or partial state (forward compatible with new data ids). Mutates. */
export function normalizeState(s) {
  s.v = s.v || STATE_VERSION;
  s.stash = Number.isFinite(s.stash) ? s.stash : 0;
  s.clean = Number.isFinite(s.clean) ? s.clean : 0;
  s.respect = Number.isFinite(s.respect) ? s.respect : 0;
  s.heat = Number.isFinite(s.heat) ? clamp(s.heat, 0, 100) : 0;
  s.layLowUntil = s.layLowUntil || 0;
  // Part of the lay-low that was imposed by an event (cannot be ended early), and the extra heat shed while
  // laying low by choice (given back if the player ends it early).
  s.layLowLockedUntil = s.layLowLockedUntil || 0;
  s.layLowBonus = Number.isFinite(s.layLowBonus) ? Math.max(0, s.layLowBonus) : 0;
  s.jail = s.jail || null;
  s.hideout = s.hideout || 1;
  s.upgrades = s.upgrades || {};
  for (const id of Object.keys(UPGRADES)) s.upgrades[id] = s.upgrades[id] || 0;
  s.payroll = s.payroll || {};
  for (const id of Object.keys(PAYROLL)) s.payroll[id] = !!s.payroll[id];
  s.crew = s.crew || [];
  for (const m of s.crew) {
    m.xp = m.xp || 0;
    m.runId = m.runId || null;
    m.jailUntil = m.jailUntil || 0;
    m.hurtUntil = m.hurtUntil || 0;
    m.wageMult = m.wageMult || 1;
    m.invested = m.invested || 0;
  }
  s.recruits = s.recruits || { list: [], refreshAt: 0 };
  s.fronts = s.fronts || {};
  s.active = s.active || [];
  // Runs started before the plays get their planned time from their own clock, empty mods and no Work It rounds.
  for (const run of s.active) normalizeRun(run);
  s.pattern = s.pattern || {};
  s.buffs = s.buffs || [];
  s.event = s.event || null;
  s.nextEventAt = s.nextEventAt || 0;
  s.log = s.log || [];
  s.stats = { ...emptyStats(), ...(s.stats || {}) };
  s.flags = { tutorialDone: false, ...(s.flags || {}) };
  // The phone (docs/PHONE.md) opens with the first burner. Bosses who were already in business when it arrived are
  // grandfathered once: they get a burner for free if they had none, and the flag tells the client to give them
  // one "welcome back" text instead of the beginner lessons. phoneChecked is the version marker: a state is looked
  // at once, so a new boss (checked at creation) can never be grandfathered later.
  if (!s.flags.phoneChecked) {
    s.flags.phoneChecked = true;
    if (hasProgress(s)) {
      s.flags.phoneGrandfathered = true;
      if ((s.upgrades.burners || 0) < 1) s.upgrades.burners = 1;
    }
  }
  s.phone = normalizePhone(s.phone);
  s.recentEvents = s.recentEvents || [];
  s.roxieAt = Number.isFinite(s.roxieAt) ? s.roxieAt : 0; // when Roxie can be found on Pell Avenue again (ms)
  s.storyFlags = Array.isArray(s.storyFlags) ? s.storyFlags.filter((f) => typeof f === 'string') : [];
  // When each repeatable event with a cooldown may come back (event id → ms); server-only like recentEvents.
  const cds = s.eventCooldowns && typeof s.eventCooldowns === 'object' && !Array.isArray(s.eventCooldowns) ? s.eventCooldowns : {};
  s.eventCooldowns = Object.fromEntries(Object.entries(cds).filter(([, t]) => Number.isFinite(t)));
  // The Vice racket opens on Roxie's word (story flag vice_open). Bosses who were already in the trade when that rule
  // arrived keep it: looked at once (flags.viceChecked; a new boss is checked at creation), a boss with the respect who
  // had met Roxie or worked a vice job gets her word silently. Everyone else goes through her, and their old meeting
  // (the street encounter she used to be) is forgotten so her offer comes when they are ready. A vice job already
  // running finishes either way: collecting is never gated.
  if (!s.flags.viceChecked) {
    s.flags.viceChecked = true;
    if (!viceOpen(s) && s.respect >= VICE_RESPECT && (s.flags.metRoxie || workedVice(s))) {
      s.storyFlags.push(VICE_FLAG);
      s.flags.viceGrandfathered = true;
    } else if (s.flags.metRoxie && !viceOpen(s)) s.flags.metRoxie = false;
  }
  s.seq = s.seq || 1;
  // The plays (docs/plays/README.md): s.plays (public), s.hidden (server-only: buildView strips it), the rolling 24 h
  // ledger s.day, and Street Tips' public state s.tips (nextAt 0: the first tip comes 90 s after the next present poll).
  P.normalizePlays(s);
  s.day = normalizeDay(s.day);
  const tips = s.tips && typeof s.tips === 'object' && !Array.isArray(s.tips) ? s.tips : {};
  s.tips = {
    ...tips,
    offer: tips.offer && typeof tips.offer === 'object' && !Array.isArray(tips.offer) ? tips.offer : null,
    nextAt: Number.isFinite(tips.nextAt) ? tips.nextAt : 0,
    lastKind: typeof tips.lastKind === 'string' ? tips.lastKind : null,
    n: Number.isSafeInteger(tips.n) && tips.n >= 0 ? tips.n : 0
  };
  // Crew assigned to runs that no longer exist are freed.
  const runIds = new Set(s.active.map((r) => r.runId));
  for (const m of s.crew) if (m.runId && !runIds.has(m.runId)) m.runId = null;
  return s;
}

const VICE_OPS = OPS.filter((o) => o.cat === 'vice');
const VICE_OP_IDS = new Set(VICE_OPS.map((o) => o.id));
/**
 * Signs that a boss has worked the Vice racket: a vice job on the clock, one the police still remember (pattern), or
 * one in the Log (op and bust lines name the job). Used once, to grandfather Roxie's word (normalizeState).
 */
function workedVice(s) {
  return s.active.some((r) => VICE_OP_IDS.has(r.opId))
    || Object.keys(s.pattern).some((id) => VICE_OP_IDS.has(id))
    || s.log.some((l) => (l.kind === 'op' || l.kind === 'bust') && VICE_OPS.some((o) => String(l.text).includes(o.name)));
}

// ───────────────────────────── the phone's memory ─────────────────────────────
// The texts themselves are worked out by the client (shared/content.js PHONE_TEXTS); the server only keeps what this
// boss's burner has seen, so a second browser or device does not boot the phone again or bring every text back
// unread: { booted: ms, got: { textId: ms }, read: { textId: 1 } }. Only known text ids are kept.
const PHONE_TEXT_IDS = new Set((PHONE_TEXTS || []).filter((t) => t.when !== 'legend').map((t) => t.id));
const LEGEND_TEXT = (PHONE_TEXTS || []).find((t) => t.when === 'legend')?.id;
const PHONE_MAX_TEXTS = 200;
/** A text id the phone can hold: a PHONE_TEXTS id, or the Legend text of a tier ("legend.3"). */
export function isPhoneTextId(id) {
  if (typeof id !== 'string' || id.length > 40) return false;
  if (PHONE_TEXT_IDS.has(id)) return true;
  if (!LEGEND_TEXT || !id.startsWith(`${LEGEND_TEXT}.`)) return false;
  const n = id.slice(LEGEND_TEXT.length + 1);
  return /^[1-9]\d{0,3}$/.test(n);
}
function normalizePhone(p) {
  const ok = p && typeof p === 'object' && !Array.isArray(p);
  const booted = ok && Number.isFinite(p.booted) && p.booted > 0 ? p.booted : 0;
  const got = {};
  const read = {};
  if (ok && p.got && typeof p.got === 'object') {
    for (const [id, at] of Object.entries(p.got)) if (isPhoneTextId(id) && Number.isFinite(at) && at > 0) got[id] = at;
  }
  if (ok && p.read && typeof p.read === 'object') for (const id of Object.keys(p.read)) if (got[id]) read[id] = 1;
  return { booted, got, read };
}

/**
 * POST /api/phone/sync { booted?, got?, read? }: what the burner has seen on this device, merged into the record
 * (earliest boot and arrival times win; read only ever grows). Unknown text ids are ignored.
 */
export function syncPhone(state, now, rng = cryptoRandom, { booted, got, read } = {}) {
  return mutate(state, now, rng, (s) => {
    if (!hasPhone(s)) throw new GameError('You do not have a phone yet.');
    const p = s.phone;
    const clampAt = (t) => Math.min(now, Math.max(s.createdAt || 0, Math.floor(t)));
    if (Number.isFinite(booted) && booted > 0) {
      const at = clampAt(booted);
      if (!p.booted || at < p.booted) p.booted = at;
    }
    if (got && typeof got === 'object' && !Array.isArray(got)) {
      for (const [id, t] of Object.entries(got).slice(0, PHONE_MAX_TEXTS)) {
        if (!isPhoneTextId(id) || !Number.isFinite(t) || t <= 0) continue;
        if (!Object.hasOwn(p.got, id) && Object.keys(p.got).length >= PHONE_MAX_TEXTS) continue;
        const at = clampAt(t);
        if (!p.got[id] || at < p.got[id]) p.got[id] = at;
      }
    }
    if (Array.isArray(read)) for (const id of read.slice(0, PHONE_MAX_TEXTS)) if (isPhoneTextId(id) && p.got[id]) p.read[id] = 1;
    if (p.got && !p.booted && Object.keys(p.got).length) p.booted = Math.min(...Object.values(p.got));
    return null;
  });
}

const JOIN_LINES = [
  '{name} just stepped off the night bus with a cheap suit and expensive plans.',
  'New face in {city}: {name}. Nobody is watching yet. That is the point.',
  '{name} rented a back room on the waterfront. The neighbors already lock their doors.',
  'The bartenders have a new name to forget: {name}.'
];

/** A brand-new player. Returns { state, posts }. */
export function createPlayerState({ name, avatar, now, rng = cryptoRandom }) {
  const s = normalizeState({
    v: STATE_VERSION,
    name,
    avatar: { seed: avatar?.seed ?? 0, gender: avatar?.gender === 'f' ? 'f' : 'm' },
    createdAt: now,
    lastTick: now,
    lastActive: now,
    stash: GAME.startCash,
    clean: 0,
    respect: 0,
    heat: 0,
    hideout: 1,
    nextEventAt: now + 3 * MIN,
    // Looked at for the phone and Vice migrations already: a new boss buys a burner and earns Roxie's word like
    // everyone else (normalizeState).
    flags: { tutorialDone: false, phoneChecked: true, viceChecked: true }
  });
  s.recruits = { list: generateCandidates(s, now, rng), refreshAt: now + GAME.recruitRefreshMinutes * MIN };
  addLog(s, 'system', `You arrive in ${GAME.city} with ${formatMoney(GAME.startCash)} and a name nobody knows. Yet.`, now);
  s.stats.bestScore = GAME.startCash;
  const posts = [{ kind: 'join', text: fill(pick(rng, JOIN_LINES), { name, city: GAME.city }) }];
  return { state: s, posts };
}

// ───────────────────────────── candidates ─────────────────────────────

/** A fresh list of recruits for the player's current rank and hideout. */
export function generateCandidates(s, now, rng) {
  const rank = rankForRespect(s.respect || 0).index;
  const size = Math.min(8, GAME.recruitPoolSize + Math.floor((s.hideout || 1) / 3));
  const roles = HIRE_ROLES.filter((r) => ROLES[r].rank <= rank);
  const list = [];
  for (let i = 0; i < size; i++) {
    let role;
    if (rank === 0 && i === 0) role = 'lookout';
    else if (rank === 0 && i === 1) role = 'dealer';
    else role = weightedPick(rng, roles, (r) => (1 / ROLES[r].hire) ** 0.45);
    list.push(makeCandidate(s, rng, role, rank));
  }
  return list;
}

function makeCandidate(s, rng, role, rank) {
  const gender = rng() < 0.35 ? 'f' : 'm';
  const { name, nick } = generateName(rng, gender, role);
  const r = rng();
  const level = 1 + Math.floor(r * r * (1 + Math.floor(rank / 2)));
  const skill = rng() < 0.05 ? randInt(rng, 85, 99) : randInt(rng, 25, 85);
  return {
    id: nextId(s, 'm'),
    name, nick, gender,
    seed: Math.floor(rng() * 2147483647),
    role, level, skill,
    loyalty: randInt(rng, GAME.startLoyaltyMin, GAME.startLoyaltyMax)
  };
}

// ───────────────────────────── tick ─────────────────────────────

/**
 * Advances passive income, wages, laundering, heat decay, timers and recruits from state.lastTick to now.
 * Mutates `s`. Pushes Wire posts to ctx.posts.
 */
function tickInPlace(s, now, rng, ctx) {
  const start = s.lastTick || now;
  if (now <= start) {
    s.lastTick = Math.max(start, now);
    housekeeping(s, now, rng, ctx);
    return;
  }
  const capEnd = Math.min(now, (s.lastActive || start) + GAME.offlineCapHours * HOUR);
  let t = start;
  let unpaidTotal = 0;
  let payrollDropped = false;
  while (t < now) {
    // Past the offline cap only heat changes: stop once it is cold, and take bigger steps meanwhile.
    if (t >= capEnd && s.heat <= 0) break;
    let end = Math.min(now, t + (t >= capEnd ? 6 * STEP_MS : STEP_MS));
    // Break steps where the rules change: the offline cap, the end of laying low and the end of a forced lay-low.
    if (t < capEnd && end > capEnd) end = capEnd;
    if (s.layLowUntil > t && s.layLowUntil < end) end = s.layLowUntil;
    if (s.layLowLockedUntil > t && s.layLowLockedUntil < end) end = s.layLowLockedUntil;
    // Laying low only speeds up decay once every job is home (formulas.empireModifiers): split at each return.
    if (s.layLowUntil > t) for (const r of s.active) if (r.endsAt > t && r.endsAt < end) end = r.endsAt;
    const h = (end - t) / HOUR;
    const mods = empireModifiers(s, t);
    if (t < capEnd) {
      s.stash += mods.dirtyPerHour * h;
      s.clean += mods.cleanPerHour * h;
      const wages = mods.wagesPerHour * h;
      const upkeep = mods.upkeepPerHour * h;
      const avail = s.stash + s.clean;
      let paid = 0;
      if (avail >= wages + upkeep) {
        paid = wages + upkeep;
      } else {
        if (Object.values(s.payroll).some(Boolean)) {
          for (const id of Object.keys(s.payroll)) s.payroll[id] = false;
          payrollDropped = true;
        }
        if (avail >= wages) paid = wages;
        else {
          paid = avail;
          const unpaidShare = wages > 0 ? (wages - avail) / wages : 0;
          unpaidTotal += wages - avail;
          const loss = GAME.wageMissedLoyaltyPerHour * unpaidShare * h;
          // Missed pay alone never empties the crew while you are away: it drags loyalty down to 1, and the
          // walkout / rat dialogues (and the next bust) decide who actually leaves once you are back.
          for (const m of s.crew) m.loyalty = Math.max(Math.min(m.loyalty, 1), m.loyalty - loss);
        }
      }
      const fromStash = Math.min(s.stash, paid);
      s.stash -= fromStash;
      s.clean = Math.max(0, s.clean - (paid - fromStash));
      s.stats.wagesPaid += paid;
      const wash = Math.min(s.stash, mods.launderPerHour * h);
      s.stash -= wash;
      s.clean += wash;
    }
    const minutes = (end - t) / MIN;
    const heatBefore = s.heat;
    s.heat = Math.max(0, s.heat - mods.heatDecayPerMin * minutes);
    // Laying low by choice: remember the heat shed beyond the normal rate (refunded if it is ended early).
    if (s.layLowUntil > t && t >= s.layLowLockedUntil) {
      const normal = Math.max(0, heatBefore - (mods.heatDecayPerMin / mods.layLowMult) * minutes);
      s.layLowBonus += Math.max(0, normal - s.heat);
    }
    t = end;
  }
  s.stash = round2(Math.max(0, s.stash));
  s.clean = round2(Math.max(0, s.clean));
  s.heat = Math.round(s.heat * 100) / 100;
  s.layLowBonus = round2(s.layLowBonus);
  s.stats.wagesPaid = round2(s.stats.wagesPaid);
  for (const m of s.crew) m.loyalty = Math.round(m.loyalty * 100) / 100;
  if (payrollDropped) {
    addLog(s, 'wage', 'The envelopes stopped coming, so the badges stopped looking away. Your payroll is empty.', now);
  }
  if (unpaidTotal >= 1) {
    addLog(s, 'wage', `Payday came up ${formatMoney(unpaidTotal)} short. The crew is counting what you owe them.`, now);
  }
  s.lastTick = now;
  housekeeping(s, now, rng, ctx);
}

function housekeeping(s, now, rng, ctx) {
  // A pending event whose definition was removed from the content would block events forever.
  if (s.event && !getEventDef(s.event.id)) s.event = null;
  // Forgotten patterns are dropped so the state stays small.
  for (const opId of Object.keys(s.pattern)) if (patternRuns(s, opId, now) <= 0) delete s.pattern[opId];
  // Buffs past their expiresAt are gone (older saves have none and keep theirs).
  s.buffs = s.buffs.filter((b) => buffActive(b, now));
  for (const [id, until] of Object.entries(s.eventCooldowns || {})) if (until <= now) delete s.eventCooldowns[id];
  if (s.jail && s.jail.until <= now) {
    addLog(s, 'jail', 'Released from County. Time served, debt paid, lesson noted.', s.jail.until);
    s.jail = null;
  }
  if (s.layLowLockedUntil && s.layLowLockedUntil <= now) s.layLowLockedUntil = 0;
  if (!(s.layLowUntil > now)) {
    s.layLowUntil = 0;
    s.layLowLockedUntil = 0;
    s.layLowBonus = 0;
  }
  walkouts(s, now, ctx);
  if (now >= (s.recruits.refreshAt || 0)) {
    s.recruits = { list: generateCandidates(s, now, rng), refreshAt: now + GAME.recruitRefreshMinutes * MIN };
  }
  // The plays last, so any draw they make comes after every existing one: expiry, the 24 h ledger, and each kind's
  // housekeeping (which may only draw from rng while ctx.present).
  P.playHousekeeping(s, now, rng, ctx);
}

/** The STORY_CREW entry behind a story member (see server/game/story.js), or null for everyone else. */
function storyCrewOf(m) {
  return m?.npc && Object.hasOwn(STORY_CREW, m.npc) ? STORY_CREW[m.npc] : null;
}

function walkouts(s, now, ctx) {
  const gone = s.crew.filter((m) => m.loyalty <= 0);
  for (const m of gone) {
    removeMember(s, m.id);
    const story = storyCrewOf(m);
    if (story) {
      // A story member leaves on her own terms, with her own lines (never the generic empty-chair ones).
      const vars = { player: s.name, city: GAME.city };
      addLog(s, 'crew', fill(story.walkout.log, vars), now);
      ctx.posts.push({ kind: 'crew', text: fill(story.walkout.wire, vars) });
      continue;
    }
    addLog(s, 'crew', `${crewDisplayName(m)} walked out. No goodbye, just an empty chair and your spare keys.`, now);
    ctx.posts.push({ kind: 'crew', text: `${crewDisplayName(m)} walked out on ${s.name}. In ${GAME.city}, unhappy crews talk.` });
  }
}

/**
 * Run any action: clone, tick, apply. Actions count as activity (lastActive, which keeps passive income flowing
 * for GAME.offlineCapHours) unless `active` is false or the action sets ctx.passive = true because it changed
 * nothing that matters (so free no-op requests cannot keep the offline cap open forever). ctx.present is true only
 * for the GET /api/state poll (tick with { present: true }): the player has the game open in front of them.
 */
function mutate(state, now, rng, fn, { active = true, present = false } = {}) {
  const s = normalizeState(structuredClone(state));
  const ctx = { now, rng, posts: [], passive: !active, present: present === true };
  tickInPlace(s, now, rng, ctx);
  const result = fn(s, ctx) ?? null;
  if (!ctx.passive) s.lastActive = Math.max(s.lastActive || 0, now);
  walkouts(s, now, ctx);
  s.stash = round2(Math.max(0, s.stash));
  s.clean = round2(Math.max(0, s.clean));
  const score = empireValue(s).total;
  if (score > (s.stats.bestScore || 0)) s.stats.bestScore = score;
  return { state: s, result, posts: ctx.posts };
}

/**
 * Read/sweep tick: brings state up to date without counting as player activity. Returns { state, result:null, posts }.
 * Only the GET /api/state poll passes { present: true } (the background sweep and every action pass nothing): the
 * play kinds' housekeeping spawns offers such as street tips only then.
 */
export function tick(state, now, rng = cryptoRandom, { present = false } = {}) {
  return mutate(state, now, rng, () => null, { active: false, present });
}

// ───────────────────────────── ranks ─────────────────────────────

/** Logs + posts a promotion if respect moved the player up a rank. Returns the rankUp object or null. */
export function checkRankUp(s, beforeRespect, now, ctx) {
  const from = rankForRespect(beforeRespect);
  const to = rankForRespect(s.respect);
  if (to.index <= from.index) return null;
  addLog(s, 'rank', `Promoted to ${to.title}. People lower their voices when you walk in.`, now);
  if (to.index >= 3) {
    ctx.posts.push({ kind: 'rank', text: pick(ctx.rng, [
      `${s.name} has made ${to.title}. Somebody upstairs just moved a chair closer to the table.`,
      `Word on the docks: ${s.name} is ${article(to.title)} ${to.title} now. Adjust your tribute accordingly.`,
      `${s.name} climbs to ${to.title}. The old families pretend not to notice.`
    ]) });
  }
  return { from: { index: from.index, title: from.title }, to: { index: to.index, title: to.title } };
}

// ───────────────────────────── operations ─────────────────────────────

function outcomeLine(type, op, vars, rng) {
  const table = OUTCOME_LINES?.[type] || {};
  // A job can have lines of its own (keyed by op id) on top of its category's and the shared ones.
  const lines = [...((op && own(table, op.id)) || []), ...(table[op?.cat] || []), ...(table.all || [])];
  if (!lines.length) return '';
  return fill(pick(rng, lines), vars);
}

function bailFor(avgPay, rankIndex) {
  return Math.max(100, Math.round(0.25 * avgPay + 50 * rankScale(rankIndex) ** 0.85));
}

// Share of CLEAN money a federal raid freezes (asset forfeiture, GAME.raidCleanSeize). Fronts are the bulk of a big
// empire's income, so without this a raid only ever touched pocket change.
const RAID_CLEAN_SEIZE = GAME.raidCleanSeize;

function raid(s, op, now, ctx) {
  const mods = empireModifiers(s, now);
  const rank = rankForRespect(s.respect);
  const frac = Math.min(0.9, GAME.raidSeize * mods.seizeMult);
  const fromStash = Math.round(s.stash * (1 - mods.protect) * frac);
  s.stash -= fromStash;
  const frozen = Math.min(s.clean, Math.round(s.clean * RAID_CLEAN_SEIZE * (1 - mods.protect)));
  s.clean -= frozen;
  const seized = fromStash + frozen;
  const jailSeconds = Math.round(GAME.raidJailSeconds * mods.jailMult);
  imposeJail(s, now, jailSeconds, bailFor((op.pay[0] + op.pay[1]) / 2, rank.index), 'Federal raid');
  const before = s.heat;
  s.heat = Math.max(0, s.heat - 30);
  s.stats.raids += 1;
  s.stats.seized += seized;
  const accounts = frozen > 0 ? ` and ${formatMoney(frozen)} frozen in your accounts` : '';
  addLog(s, 'raid', `Federal raid at dawn. ${formatMoney(fromStash)} carried out in evidence boxes${accounts}; ${formatDuration(jailSeconds)} in a federal holding cell.`, now);
  ctx.posts.push({ kind: 'raid', text: pick(ctx.rng, [
    `FBI agents raided ${s.name}'s operation at dawn. Evidence boxes, no comment.`,
    `Windbreakers with yellow letters swarmed ${s.name}'s hideout this morning. The Feds are smiling for once.`,
    `A federal task force kicked in ${s.name}'s door. The neighbors say they saw it coming.`
  ]) });
  return {
    type: 'raid', opId: op.id, runId: null, title: 'RAIDED',
    line: outcomeLine('raid', op, { op: op.name, payout: formatMoney(0), crew: 'your crew' }, ctx.rng),
    payout: 0, respect: 0, heatDelta: Math.round(s.heat - before), seized, jailSeconds,
    crewArrested: [], crewLevelUps: [], rankUp: null, event: false
  };
}

/** POST /api/ops/start { opId, crewIds } */
export function startOp(state, now, rng = cryptoRandom, { opId, crewIds } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    crewIds = crewIds ?? [];
    if (!Array.isArray(crewIds) || crewIds.some((id) => typeof id !== 'string')) throw new GameError('Bad crew list.');
    const op = own(OPS_BY_ID, opId);
    const err = validateOp(s, op, crewIds, now);
    if (err) throw new GameError(err);
    if (s.heat >= GAME.raidHeat && rng() < GAME.raidChance) {
      return { outcome: raid(s, op, now, ctx) };
    }
    spend(s, op.cost, op.name);
    const p = opPreview(s, op, crewIds, now);
    const run = {
      runId: nextId(s, 'r'), opId: op.id, startedAt: now, endsAt: now + p.time * 1000, crew: [...crewIds], cost: op.cost,
      risk: p.risk, botch: p.botch, payMin: p.payMin, payMax: p.payMax, respect: p.respect, heat: op.heat,
      jailSeconds: p.jailSeconds, seizeFrac: p.seizeFrac, arrestChance: p.arrestChance
    };
    planRun(run, p.time * 1000); // planned, mods, work (server/game/runmods.js)
    for (const id of p.buffIds) {
      const b = s.buffs.find((x) => x.id === id);
      if (b) b.uses -= 1;
    }
    s.buffs = s.buffs.filter((b) => b.uses > 0);
    s.heat = Math.min(100, s.heat + op.heat);
    s.pattern[op.id] = { n: patternRuns(s, op.id, now) + 1, t: now };
    for (const id of crewIds) s.crew.find((m) => m.id === id).runId = run.runId;
    s.stats.opsStarted += 1;
    s.active.push(run);
    return { run };
  });
}

const HEIST_HEADLINES = {
  jewelry: '{name}\'s crew emptied a jeweler\'s window on Carmine Avenue in ninety seconds flat.',
  armored_truck: 'An armored truck lost its cargo on the Tuesday route. The street says {name} sends regards.',
  bank_vault: 'First National\'s vault is empty this morning. Detectives won\'t say the name {name} out loud.',
  casino_job: 'The Golden Mile counting room got counted out on fight night. Every finger points at {name}.',
  federal_reserve: 'The job nobody could pull: {name} just walked out of the Federal Reserve.',
  contract_hit: 'A grand-jury witness checked out of a Route 9 motel feet first. The marshals have no comment. The street says {name}.'
};

// Wire headlines for the violent and vice jobs that make the papers (posted on a clean job, like heists).
export const CRIME_HEADLINES = {
  pimp_war: 'A Southside brute who beat the women on his corner was found in an alley, jaw wired shut, cash box gone. Thanks to {name}.',
  cement_shoes: 'A harbor patrol diver says the bottom off Pier Eleven is "getting crowded." Nobody has asked {name}.',
  corner_war: 'Shots on Ferris Street, blood on the curb, a new crew on the corner by morning. It answers to {name}.',
  blackmail_photos: 'A city councilman switched his vote on the harbor contract overnight. His colleagues are baffled. {name} is not.',
  grand_party: 'Three judges and a police commissioner deny attending a penthouse party at the Carmine Grand. {name} has photographs.',
  ivory_book: 'A senator\'s aide booked an evening with a number that does not exist. The book that lists it belongs to {name}.'
};

const BUST_HEADLINES = [
  'The 5th Precinct booked {name} tonight. The charge sheet reads "{op}".',
  '{name} took a ride downtown in the back of a cruiser. "{op}" went bad.',
  'Flashbulbs outside County: {name}, cuffed, after "{op}" went wrong.'
];

/** The job a run is for (a job removed from the data since counts as old street business). */
function opOf(run) {
  return own(OPS_BY_ID, run.opId) || { id: run.opId, name: 'Old business', cat: 'street', rank: 0, pay: [run.payMin, run.payMax] };
}

/**
 * The bust branch of resolveRun: seizure, jail, bust heat, lost face and crew arrests (CONTRACT §5 "Collect"). Mutates
 * s, `members` and `out`; returns the xp each member gains. Records ctx.bust = { runId, seized, jailBefore (a copy of
 * s.jail before this term, or null), jailUntil, jailAdded (seconds the stay grew by), arrested: [{ id,
 * jailUntilBefore, loyaltyBefore }], respectDelta, heatDelta, avgPay }, everything The Getaway (docs/plays/chase.md)
 * needs to give a bust back.
 */
function applyBust(s, run, members, out, now, ctx) {
  const { rng } = ctx;
  const op = opOf(run);
  const rankBefore = rankForRespect(s.respect);
  out.type = 'busted';
  out.title = 'BUSTED';
  const mods = empireModifiers(s, now);
  out.seized = Math.round(s.stash * (1 - mods.protect) * run.seizeFrac);
  s.stash -= out.seized;
  out.jailSeconds = run.jailSeconds;
  const jailBefore = s.jail ? { ...s.jail } : null;
  const avgPay = (run.payMin + run.payMax) / 2;
  const term = imposeJail(s, now, run.jailSeconds, bailFor(avgPay, rankBefore.index), op.name);
  const heatBefore = s.heat;
  s.heat = Math.min(100, s.heat + GAME.bustHeat);
  // Getting cuffed costs face (a quarter of the job's respect), but never a rank: the floor is the current rank.
  const floor = Math.min(s.respect, rankBefore.min);
  out.respect = Math.max(floor, s.respect - Math.round(run.respect * 0.25)) - s.respect;
  const xpGain = Math.round(run.respect * 0.25);
  const arrested = [];
  for (const m of members) {
    if (rng() < run.arrestChance) {
      arrested.push({ id: m.id, jailUntilBefore: m.jailUntil, loyaltyBefore: m.loyalty });
      m.jailUntil = now + 2 * run.jailSeconds * 1000;
      m.loyalty = Math.max(0, m.loyalty - 10);
      out.crewArrested.push({ id: m.id, name: crewDisplayName(m) });
    } else {
      m.loyalty = Math.max(0, m.loyalty - 3);
    }
  }
  s.stats.busts += 1;
  s.stats.seized += out.seized;
  ctx.bust = {
    runId: run.runId, seized: out.seized, jailBefore, jailUntil: term.until, jailAdded: term.added, arrested,
    respectDelta: out.respect, heatDelta: Math.round((s.heat - heatBefore) * 100) / 100, avgPay
  };
  return xpGain;
}

/** Resolves one finished run. Mutates s; returns the outcome. */
function resolveRun(s, run, now, ctx) {
  const { rng } = ctx;
  const op = opOf(run);
  s.active = s.active.filter((r) => r.runId !== run.runId);
  const members = run.crew.map((id) => s.crew.find((m) => m.id === id)).filter(Boolean);
  const respectBefore = s.respect;
  const heatBefore = s.heat;
  const out = {
    type: 'success', opId: run.opId, runId: run.runId, title: 'CLEAN JOB', line: '',
    payout: 0, respect: 0, heatDelta: 0, seized: 0, jailSeconds: 0,
    crewArrested: [], crewLevelUps: [], rankUp: null, event: false
  };
  const busted = rng() < run.risk;
  const botched = !busted && rng() < run.botch;
  let xpGain = 0;
  if (!busted && !botched) {
    out.payout = randInt(rng, run.payMin, run.payMax);
    out.respect = run.respect;
    xpGain = run.respect;
    for (const m of members) m.loyalty = Math.min(100, m.loyalty + 1);
    s.stats.opsSuccess += 1;
  } else if (botched) {
    out.type = 'botched';
    out.title = 'SIDEWAYS';
    out.payout = Math.round(randInt(rng, run.payMin, run.payMax) * (0.3 + rng() * 0.2));
    out.respect = Math.round(run.respect / 2);
    xpGain = Math.round(run.respect / 2);
    s.heat = Math.min(100, s.heat + 3);
    s.stats.opsBotched += 1;
  } else {
    xpGain = applyBust(s, run, members, out, now, ctx);
  }
  s.stash += out.payout;
  s.stats.earned += out.payout;
  s.respect = Math.max(0, s.respect + out.respect);
  out.heatDelta = Math.round((s.heat - heatBefore) * 100) / 100;

  for (const m of members) {
    m.runId = null;
    m.xp += xpGain;
    let leveled = false;
    while (m.xp >= xpForNext(m.level)) {
      m.xp -= xpForNext(m.level);
      m.level += 1;
      m.skill = Math.min(100, m.skill + randInt(rng, 2, 6));
      leveled = true;
    }
    if (leveled) {
      out.crewLevelUps.push({ id: m.id, name: crewDisplayName(m), level: m.level });
      addLog(s, 'crew', `${crewDisplayName(m)} is level ${m.level} now. Sharper, and the wages will say so.`, now);
    }
  }

  const crewName = members.length ? firstName(pick(rng, members)) : 'you';
  out.line = outcomeLine(out.type, op, { op: op.name, payout: formatMoney(out.payout), crew: crewName }, rng);

  if (out.type === 'success') {
    addLog(s, 'op', `${op.name}: clean job. ${formatMoney(out.payout, { sign: true })}, respect +${out.respect}.`, now);
    if (op.cat === 'heists') {
      ctx.posts.push({ kind: 'heist', text: fill(HEIST_HEADLINES[op.id] || '{name} pulled off a heist and walked away clean: "{op}".', { name: s.name, op: op.name }) });
    } else if (own(CRIME_HEADLINES, op.id)) {
      ctx.posts.push({ kind: op.cat === 'vice' ? 'vice' : 'blood', text: fill(CRIME_HEADLINES[op.id], { name: s.name, op: op.name }) });
    }
  } else if (out.type === 'botched') {
    addLog(s, 'op', `${op.name} went sideways. Salvaged ${formatMoney(out.payout)}.`, now);
  } else {
    const arrested = out.crewArrested.length ? ` Arrested: ${out.crewArrested.map((c) => c.name).join(', ')}.` : '';
    addLog(s, 'bust', `Busted on ${op.name}. ${formatMoney(out.seized)} seized, ${formatDuration(out.jailSeconds)} in County.${arrested}`, now);
    if ((op.rank || 0) >= 3) ctx.posts.push({ kind: 'bust', text: fill(pick(rng, BUST_HEADLINES), { name: s.name, op: op.name }) });
  }
  out.rankUp = checkRankUp(s, respectBefore, now, ctx);
  return out;
}

// Roxie (Pell Avenue) is the way into the Vice racket (server/game/story.js). Her offer comes on the first collect once
// a boss has the respect (VICE_RESPECT) and the racket is not open; flags.metRoxie remembers that she made it. A boss
// with the respect can also go and find her (the Street's Pell Avenue card, visitRoxie): her offer until they take it,
// then one of her visits. She is back on the avenue ROXIE_VISIT_MINUTES after each time she turns up, however it came
// about. Taking the offer (story flag vice_open) opens the racket (openVice).
const ROXIE_OFFER = 'roxie_offer';
export const ROXIE_VISIT_MINUTES = 30;
function firstMeeting(s, now) {
  if (s.flags.metRoxie || viceOpen(s)) return null;
  const def = getEventDef(ROXIE_OFFER);
  return def && isEligible(def, s, now) ? ROXIE_OFFER : null;
}

/** Roxie turned up: she has made her offer (if it was the offer), and she is back on the avenue in half an hour. */
function sawRoxie(s, inst, now) {
  if (inst.id === ROXIE_OFFER) s.flags.metRoxie = true;
  s.roxieAt = now + ROXIE_VISIT_MINUTES * MIN;
}

/** One of Roxie's visits (every Roxie event but the offer) for a boss on the avenue: never the same one twice running. */
function roxieVisit(s, now, rng) {
  const pool = activeEvents().filter((d) => d.npc === 'roxie' && d.id !== ROXIE_OFFER && isEligible(d, s, now, { cooldown: false }));
  const last = s.recentEvents.find((id) => pool.some((d) => d.id === id));
  const fresh = pool.filter((d) => d.id !== last);
  const def = weightedPick(rng, fresh.length ? fresh : pool, (d) => d.weight);
  return def ? def.id : null;
}

function maybeTriggerEvent(s, now, rng) {
  if (s.event || now < (s.nextEventAt || 0)) return false;
  const first = firstMeeting(s, now);
  if (!first && rng() >= GAME.eventChanceOnCollect) return false;
  const inst = spawnEvent(s, now, rng, first);
  if (!inst) return false;
  if (inst.npc === 'roxie') sawRoxie(s, inst, now);
  s.nextEventAt = now + GAME.eventCooldownMinutes * MIN;
  return true;
}

/**
 * POST /api/roxie/visit: go and find Roxie on Pell Avenue instead of waiting for her to turn up. She talks business
 * with a boss who has VICE_RESPECT (her offer), and once the Vice racket is open she is its contact (a visit).
 */
export function visitRoxie(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    const open = viceOpen(s);
    if (!open && s.respect < VICE_RESPECT) {
      throw new GameError(`Roxie does not talk business with a nobody. Come back with ${formatNumber(VICE_RESPECT)} respect.`, 'respect');
    }
    if (s.jail && s.jail.until > now) throw new GameError('Roxie does not do visiting hours at County.');
    if (s.event) throw new GameError('Somebody is already waiting on you. Deal with them first.');
    if (now < s.roxieAt) throw new GameError(`Roxie is off the avenue. Back in ${formatDuration((s.roxieAt - now) / 1000)}.`);
    const id = open ? roxieVisit(s, now, rng) : ROXIE_OFFER;
    const inst = id ? spawnEvent(s, now, rng, id) : null;
    if (!inst) throw new GameError('Roxie is nowhere on Pell Avenue tonight.');
    sawRoxie(s, inst, now);
    return { visit: 'roxie' };
  });
}

// Wire lines for the night Roxie gives a boss her word (openVice).
const VICE_OPEN_LINES = [
  'Pell Avenue has a new name to say when a man gets rough: {name}. Roxie shook on it under the Hotel Marlowe sign.',
  'The women of Pell Avenue picked who keeps the creeps and the morals squad off their corners. Roxie says it is {name}.',
  '{name} is the new name on Pell Avenue. Roxie said so on the corner of Fourth, and on the avenue her word settles it.'
];

/**
 * Roxie gave her word (a choice set vice_open): the Vice racket opens, and it lands like a promotion. The result
 * carries `unlock: 'vice'` (the dialogue shows the promotion card), the Log and The Wire hear about it.
 */
function openVice(s, now, ctx, result) {
  result.effects.push('Nightlife racket open', 'Made The Wire');
  result.unlock = 'vice';
  addLog(s, 'rank', 'Roxie gave you her word. Pell Avenue says your name now, and the Nightlife racket is open.', now);
  ctx.posts.push({ kind: 'vice', text: fill(pick(ctx.rng, VICE_OPEN_LINES), { name: s.name }) });
}

/** POST /api/ops/collect { runId } */
export function collectOp(state, now, rng = cryptoRandom, { runId } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const run = typeof runId === 'string' ? s.active.find((r) => r.runId === runId) : null;
    if (!run) throw new GameError('That job is not on your books.');
    if (run.endsAt > now + 1000) throw new GameError(`Not finished yet. ${formatDuration((run.endsAt - now) / 1000)} to go.`);
    // Collecting a job forfeits its open Work It round (docs/plays/work.md).
    P.forfeitOpenIf(s, now, ctx, (play) => play.kind === 'work' && play.ref === run.runId);
    ctx.bust = null;
    const outcome = resolveRun(s, run, now, ctx);
    outcome.event = maybeTriggerEvent(s, now, rng);
    // The collect hook (docs/plays/README.md): after maybeTriggerEvent, so every draw a kind makes comes after all the
    // existing ones. Single collects only: Collect all gets no hook. A kind that throws is logged and skipped: the
    // collect itself always goes through.
    for (const K of kinds()) {
      if (typeof K.onCollect === 'function') P.guarded(K, 'onCollect', () => K.onCollect(s, run, outcome, now, ctx));
    }
    return { outcome };
  });
}

/**
 * POST /api/ops/collect-all { cats? }. With `cats` (category ids) only ready runs of those rackets are collected: the
 * Street collects its own runs, the phone's Jobs app the rest; without it (the Hideout, the phone's Jobs widget)
 * every ready run. A run whose job no longer exists counts as street work.
 */
export function collectAll(state, now, rng = cryptoRandom, { cats } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const only = Array.isArray(cats) && cats.length ? new Set(cats) : null;
    const inScope = (r) => !only || only.has(OPS_BY_ID[r.opId]?.cat || 'street');
    const ready = s.active.filter((r) => r.endsAt <= now + 1000 && inScope(r)).sort((a, b) => a.endsAt - b.endsAt);
    if (!ready.length) throw new GameError('Nothing is ready to collect.');
    const readyIds = new Set(ready.map((r) => r.runId));
    P.forfeitOpenIf(s, now, ctx, (play) => play.kind === 'work' && readyIds.has(play.ref));
    const outcomes = ready.map((run) => resolveRun(s, run, now, ctx));
    const ev = maybeTriggerEvent(s, now, rng);
    if (ev) outcomes[outcomes.length - 1].event = true;
    return { outcomes };
  });
}

// ───────────────────────────── crew ─────────────────────────────

/** POST /api/crew/hire { candidateId } */
export function hireCrew(state, now, rng = cryptoRandom, { candidateId } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const c = typeof candidateId === 'string' ? s.recruits.list.find((x) => x.id === candidateId) : null;
    if (!c) throw new GameError('That recruit has moved on. Ask around again.');
    const cap = hideoutInfo(s.hideout).crewCap;
    // Story members keep their own rooms: they take no bed and do not raise signing fees.
    const beds = bedsUsed(s);
    if (beds >= cap) throw new GameError(`Your ${hideoutInfo(s.hideout).name} only sleeps ${cap}. Upgrade the hideout first.`);
    const price = hireCost(c, beds);
    spend(s, price, `${c.name}'s signing fee`);
    const member = {
      id: c.id, name: c.name, nick: c.nick, gender: c.gender, seed: c.seed, role: c.role,
      level: c.level, xp: 0, skill: c.skill, loyalty: c.loyalty, invested: price, hiredAt: now,
      runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1
    };
    s.crew.push(member);
    s.recruits.list = s.recruits.list.filter((x) => x.id !== c.id);
    addLog(s, 'crew', `${crewDisplayName(member)} joins as your ${roleName(member.role)} for ${formatMoney(price)}.`, now);
    if (ROLES[member.role].rank >= 5) {
      ctx.posts.push({ kind: 'crew', text: `${s.name} just signed ${article(roleName(member.role))} ${roleName(member.role).toLowerCase()}. Somebody in ${GAME.city} is planning something big.` });
    }
    return { member };
  });
}

/** POST /api/crew/reroll */
export function rerollRecruits(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    const cost = rerollCost(rankForRespect(s.respect).index);
    spend(s, cost, 'asking around');
    s.recruits = { list: generateCandidates(s, now, rng), refreshAt: now + GAME.recruitRefreshMinutes * MIN };
    addLog(s, 'crew', `You bought a round and asked around. ${s.recruits.list.length} new faces want work.`, now);
    return null;
  });
}

/** POST /api/crew/fire { crewId } */
export function fireCrew(state, now, rng = cryptoRandom, { crewId } = {}) {
  return mutate(state, now, rng, (s) => {
    const m = findMember(s, crewId);
    if (crewStatus(m, now) === 'busy') throw new GameError(`${firstName(m)} is out on a job. Wait until it is done.`);
    removeMember(s, m.id);
    for (const o of s.crew) o.loyalty = Math.max(0, o.loyalty - 2);
    const story = storyCrewOf(m);
    addLog(s, 'crew', story ? fill(story.fired, { player: s.name, city: GAME.city }) : `You cut ${crewDisplayName(m)} loose. The rest of the crew noticed.`, now);
    return null;
  });
}

/** POST /api/crew/train { crewId } */
export function trainCrew(state, now, rng = cryptoRandom, { crewId } = {}) {
  return mutate(state, now, rng, (s) => {
    const m = findMember(s, crewId);
    if (isStoryMember(m)) throw new GameError(`${firstName(m)} works for ${m.gender === 'f' ? 'herself' : 'himself'} and sets the rates. There is nothing to train.`);
    if (crewStatus(m, now) === 'busy') throw new GameError(`${firstName(m)} is out on a job. Train them when they are back.`);
    const cost = trainCost(m);
    spend(s, cost, 'training');
    m.level += 1;
    m.skill = Math.min(100, m.skill + randInt(rng, 2, 5));
    m.invested += cost;
    addLog(s, 'crew', `${crewDisplayName(m)} trained up to level ${m.level} for ${formatMoney(cost)}.`, now);
    return { member: m };
  });
}

/** POST /api/crew/bonus { crewId } */
export function bonusCrew(state, now, rng = cryptoRandom, { crewId } = {}) {
  return mutate(state, now, rng, (s) => {
    const m = findMember(s, crewId);
    if (m.loyalty >= 100) throw new GameError(`${firstName(m)} is already as loyal as they come.`);
    const cost = bonusCost(m);
    spend(s, cost, 'a bonus');
    m.loyalty = Math.min(100, m.loyalty + GAME.bonusLoyalty);
    addLog(s, 'crew', `You pressed ${formatMoney(cost)} into ${firstName(m)}'s hand. Loyalty is bought one envelope at a time.`, now);
    return null;
  });
}

// ───────────────────────────── fronts, hideout, equipment, payroll ─────────────────────────────

function requireRank(s, rank) {
  const r = rankForRespect(s.respect).index;
  if (r < rank) throw new GameError(`Requires rank ${rankTitle(rank)}.`, 'rank');
}

/** POST /api/fronts/buy { frontId } */
export function buyFront(state, now, rng = cryptoRandom, { frontId } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const def = own(FRONTS_BY_ID, frontId);
    if (!def) throw new GameError('No such business.');
    if (s.fronts[def.id]?.level) throw new GameError(`You already own ${endSentence(`the ${def.name}`)}`);
    requireRank(s, def.rank);
    spend(s, def.cost, `the ${def.name}`);
    s.fronts[def.id] = { level: 1, invested: def.cost };
    addLog(s, 'front', `You bought the ${def.name} for ${formatMoney(def.cost)}. Clean books, dirty back room.`, now);
    if (def.news) {
      ctx.posts.push({ kind: 'front', text: fill(def.news, { name: s.name, city: GAME.city }) });
    } else if (def.rank >= 5) {
      ctx.posts.push({ kind: 'front', text: `${s.name} cut the ribbon on a new ${endSentence(def.name)} Smiles for the cameras, cash in the back.` });
    }
    return null;
  });
}

/** POST /api/fronts/upgrade { frontId } */
export function upgradeFront(state, now, rng = cryptoRandom, { frontId } = {}) {
  return mutate(state, now, rng, (s) => {
    const def = own(FRONTS_BY_ID, frontId);
    const f = def ? s.fronts[def.id] : null;
    if (!def || !f?.level) throw new GameError('You do not own that business.');
    const cost = frontUpgradeCost(def, f.level);
    spend(s, cost, 'the renovation');
    f.level += 1;
    f.invested += cost;
    addLog(s, 'front', `The ${def.name} is now level ${f.level}. More customers, more paperwork, more places to hide money.`, now);
    return null;
  });
}

/**
 * POST /api/hideout/upgrade { level? }. `level` is the hideout the client is moving out of: a tab that missed a
 * move made on another device is refused instead of paying for a place its player never saw.
 */
export function upgradeHideout(state, now, rng = cryptoRandom, { level } = {}) {
  return mutate(state, now, rng, (s) => {
    if (level !== undefined && level !== s.hideout) throw new GameError('You already moved. Check the new price.', 'stale');
    const cost = hideoutInfo(s.hideout).nextCost;
    spend(s, cost, 'the move');
    s.hideout += 1;
    const info = hideoutInfo(s.hideout);
    addLog(s, 'upgrade', `You moved into ${theHideout(info.name)}. Room for ${info.crewCap} crew and ${info.opSlots} job${info.opSlots > 1 ? 's' : ''} at once.`, now);
    return null;
  });
}

/**
 * POST /api/upgrades/buy { upgradeId, level? }. `level` is the level the client is buying from: a tab that missed a
 * purchase made elsewhere (the "No phone" screen of a second tab, say) is refused instead of silently buying the
 * next level up.
 */
export function buyUpgrade(state, now, rng = cryptoRandom, { upgradeId, level: from } = {}) {
  return mutate(state, now, rng, (s) => {
    const def = own(UPGRADES, upgradeId);
    if (!def) throw new GameError('No such equipment.');
    requireRank(s, def.rank);
    const level = s.upgrades[upgradeId] || 0;
    if (from !== undefined && from !== level) {
      throw new GameError(upgradeId === 'burners' && from === 0 ? 'You already have a burner.' : `${def.name} are at level ${level} now. Check the new price.`, 'stale');
    }
    const cost = upgradeCost(upgradeId, level);
    if (cost === null) throw new GameError(`${def.name} are already maxed out.`);
    spend(s, cost, def.name);
    s.upgrades[upgradeId] = level + 1;
    // When the first burner was bought: the client boots the phone for a purchase it knows the time of (an older
    // phone without one booted before the server kept the phone's memory, phonebook.js).
    if (upgradeId === 'burners' && level === 0) s.flags.burnerAt = now;
    addLog(s, 'upgrade', `${def.name} upgraded to level ${level + 1} for ${formatMoney(cost)}.`, now);
    return null;
  });
}

/** POST /api/payroll/hire { payrollId } */
export function hirePayroll(state, now, rng = cryptoRandom, { payrollId } = {}) {
  return mutate(state, now, rng, (s) => {
    const def = own(PAYROLL, payrollId);
    if (!def) throw new GameError('Nobody by that title takes envelopes.');
    if (s.payroll[payrollId]) throw new GameError(`The ${def.name} is already on your payroll.`);
    requireRank(s, def.rank);
    spend(s, def.upfront, 'the first envelope');
    s.payroll[payrollId] = true;
    s.stats.bribesPaid += def.upfront;
    addLog(s, 'upgrade', `The ${def.name} is on the payroll: ${formatMoney(def.upfront)} up front, ${formatMoney(def.upkeep)} an hour to stay friendly.`, now);
    return null;
  });
}

/** POST /api/payroll/drop { payrollId } */
export function dropPayroll(state, now, rng = cryptoRandom, { payrollId } = {}) {
  return mutate(state, now, rng, (s) => {
    const def = own(PAYROLL, payrollId);
    if (!def || !s.payroll[payrollId]) throw new GameError('They are not on your payroll.');
    s.payroll[payrollId] = false;
    addLog(s, 'upgrade', `You stopped paying the ${def.name}. Expect them to remember your name for the wrong reasons.`, now);
    return null;
  });
}

// ───────────────────────────── heat & jail ─────────────────────────────

/**
 * POST /api/heat/laylow { on }
 * on: lay low for GAME.layLowMinutes (never shortens a longer lay-low already running).
 * off: end it early. A lay-low imposed by a dialogue choice cannot be ended before it runs out; ending a chosen
 * one early gives back the extra heat it shed (state.layLowBonus), so it only pays off if you sit it out.
 */
export function layLow(state, now, rng = cryptoRandom, { on } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    if (typeof on !== 'boolean') throw new GameError('Lay low: on or off?');
    if (on) {
      s.layLowUntil = Math.max(s.layLowUntil > now ? s.layLowUntil : 0, now + GAME.layLowMinutes * MIN);
      addLog(s, 'system', `Lights off, phones off. You lay low for ${GAME.layLowMinutes} minutes.`, now);
      return null;
    }
    if (!(s.layLowUntil > now)) {
      ctx.passive = true; // nothing to end
      return null;
    }
    if (s.layLowLockedUntil > now) {
      throw new GameError(`You promised to stay dark. ${formatDuration((s.layLowLockedUntil - now) / 1000)} to go.`, 'laylow_locked');
    }
    const giveBack = Math.round(s.layLowBonus * 100) / 100;
    s.heat = Math.min(100, s.heat + giveBack);
    s.layLowUntil = 0;
    s.layLowLockedUntil = 0;
    s.layLowBonus = 0;
    addLog(s, 'system', giveBack >= 1
      ? `Back on the street early. The heat you were shaking off is still there: heat +${Math.round(giveBack)}.`
      : 'Back on the street.', now);
    return null;
  });
}

/** POST /api/heat/bribe */
export function bribe(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    if (s.heat < 5) throw new GameError('Nobody downtown is looking at you. Save your money.');
    const cost = bribeCost(s.heat, rankForRespect(s.respect).index);
    spend(s, cost, 'the bribe');
    const before = s.heat;
    s.heat = Math.max(0, s.heat - GAME.bribeHeatDrop);
    s.stats.bribesPaid += cost;
    addLog(s, 'system', `${formatMoney(cost)} in a folded newspaper at the precinct. Heat ${Math.round(before)} → ${Math.round(s.heat)}.`, now);
    return null;
  });
}

/** POST /api/jail/bail */
export function postBail(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    if (!s.jail || s.jail.until <= now) throw new GameError('You are not in jail.');
    const cost = bailCost(s.jail, now);
    spend(s, cost, 'bail');
    s.jail = null;
    addLog(s, 'jail', `Bail posted: ${formatMoney(cost)}. Your lawyer is already complaining about the paperwork.`, now);
    return null;
  });
}

/** POST /api/tutorial/done (a UI flag, not player activity: it does not extend the offline cap) */
export function tutorialDone(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    s.flags.tutorialDone = true;
    return null;
  }, { active: false });
}

// ───────────────────────────── events ─────────────────────────────

/** POST /api/events/choose { optionId } */
export function chooseEvent(state, now, rng = cryptoRandom, { optionId } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const wasOpen = viceOpen(s);
    const result = applyChoice(s, now, rng, optionId, {
      gameError: (msg) => new GameError(msg),
      spend: (amount) => spend(s, amount, 'that'),
      addLog: (kind, text) => addLog(s, kind, text, now),
      post: (kind, text) => ctx.posts.push({ kind, text }),
      nextId: (prefix) => nextId(s, prefix),
      removeMember: (id) => removeMember(s, id),
      onRespectChange: (before, effects) => {
        const up = checkRankUp(s, before, now, ctx);
        if (up) effects.push(`Promoted to ${up.to.title}`);
      }
    });
    if (!wasOpen && viceOpen(s)) openVice(s, now, ctx, result);
    return result;
  });
}

// ───────────────────────────── plays ─────────────────────────────
// Hands-on rounds (docs/plays/README.md): the framework is server/game/play.js, the kinds server/game/kinds, the
// engines shared/play. `dev` is set by the route (true only with RL_DEV=1); the dev-only drill kind needs it.

/** POST /api/play/start { kind, ref, reduced? } → { play, forfeited? } */
export function startPlay(state, now, rng = cryptoRandom, { kind, ref, dev = false, reduced = false } = {}) {
  return mutate(state, now, rng, (s, ctx) => P.startPlay(s, now, rng, ctx, { kind, ref, dev, reduced }));
}

/** POST /api/play/finish { id, inputs } → { report } */
export function finishPlay(state, now, rng = cryptoRandom, { id, inputs } = {}) {
  return mutate(state, now, rng, (s, ctx) => P.finishPlay(s, now, rng, ctx, { id, inputs }));
}

/** POST /api/play/forfeit { id } → { report } */
export function forfeitPlay(state, now, rng = cryptoRandom, { id } = {}) {
  return mutate(state, now, rng, (s, ctx) => P.forfeitPlay(s, now, rng, ctx, { id }));
}

/** POST /api/play/next { id, choice } → { report } or { play } */
export function nextPlay(state, now, rng = cryptoRandom, { id, choice } = {}) {
  return mutate(state, now, rng, (s, ctx) => P.nextPlay(s, now, rng, ctx, { id, choice }));
}

/** POST /api/play/pass { kind, ref } → {} */
export function passPlay(state, now, rng = cryptoRandom, { kind, ref, dev = false } = {}) {
  return mutate(state, now, rng, (s, ctx) => P.passPlay(s, now, rng, ctx, { kind, ref, dev }));
}

// ───────────────────────────── dev tools (RL_DEV only) ─────────────────────────────

export function devGrant(state, now, rng = cryptoRandom, { cash, clean, respect, heat } = {}) {
  return mutate(state, now, rng, (s, ctx) => {
    const num = (v) => (Number.isFinite(v) ? v : 0);
    s.stash = Math.max(0, s.stash + num(cash));
    s.clean = Math.max(0, s.clean + num(clean));
    const before = s.respect;
    s.respect = Math.max(0, s.respect + num(respect));
    if (Number.isFinite(heat)) s.heat = clamp(heat, 0, 100);
    checkRankUp(s, before, now, ctx);
    return null;
  });
}

/**
 * Dev only: a run ready now. The whole run moves back in time (its start with its end), so its clock still accounts for
 * its planned time: normalizeRun cuts a planned time the run's own span cannot cover, and a 20 s job ended early would
 * read as a short one on its collect (no squeeze).
 */
function devReady(r, now) {
  const early = r.endsAt - now;
  if (!(early > 0)) return;
  r.startedAt -= early;
  r.endsAt = now;
}

export function devFinish(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    for (const r of s.active) devReady(r, now);
    s.jail = null;
    s.roxieAt = Math.min(s.roxieAt, now); // Roxie is back on the avenue
    return null;
  });
}

/** Dev only: puts the boss in County for `seconds` (as a bust would: a term that merges into a running one). */
export function devJail(state, now, rng = cryptoRandom, { seconds } = {}) {
  return mutate(state, now, rng, (s) => {
    const secs = Number.isFinite(seconds) ? Math.min(3600, Math.max(10, Math.round(seconds))) : 120;
    imposeJail(s, now, secs, 100 + 2 * secs, 'Dev');
    return null;
  });
}

/** Dev only (RL_DEV=1): every job on the clock is ready and goes wrong on collect (a bust), so QA can reach The Getaway. */
export function devBust(state, now, rng = cryptoRandom) {
  return mutate(state, now, rng, (s) => {
    if (!s.active.length) throw new GameError('No job on the clock to bust.');
    for (const r of s.active) {
      devReady(r, now);
      r.risk = 1;
      r.botch = 0;
    }
    return null;
  });
}

export function devEvent(state, now, rng = cryptoRandom, { eventId } = {}) {
  return mutate(state, now, rng, (s) => {
    const prev = s.event;
    s.event = null;
    const inst = spawnEvent(s, now, rng, typeof eventId === 'string' && eventId ? eventId : null);
    if (!inst) {
      s.event = prev;
      throw new GameError(eventId ? 'That event cannot happen right now (unknown id or no crew to involve).' : 'No event is eligible right now.');
    }
    return null;
  });
}

/** Dev only: a street tip of `kind` now (`fuseS` shortens its fuse), or without a kind the next tip due now. */
export function devTip(state, now, rng = cryptoRandom, { kind, fuseS } = {}) {
  return mutate(state, now, rng, (s) => {
    devStreetTip(s, now, rng, { kind, fuseS });
    return null;
  });
}

// ───────────────────────────── registry ─────────────────────────────

export const ACTIONS = {
  startOp, collectOp, collectAll, hireCrew, rerollRecruits, fireCrew, trainCrew, bonusCrew,
  buyFront, upgradeFront, upgradeHideout, buyUpgrade, hirePayroll, dropPayroll, layLow, bribe, postBail,
  tutorialDone, chooseEvent, visitRoxie, startPlay, finishPlay, forfeitPlay, nextPlay, passPlay, devGrant, devFinish, devEvent, devJail,
  devBust, devTip
};
