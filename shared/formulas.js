// RED LEDGER — pure game formulas shared by server (authoritative) and browser (previews, smooth counters).
// No I/O, no randomness, no Date.now(): every function takes what it needs as arguments.
// "state" is the persisted player state described in docs/CONTRACT.md §State.
import {
  GAME, RANKS, LEGEND, HEAT_LEVELS, ROLES, OPS, FRONTS, FRONT_SCALING, HIDEOUT, UPGRADES, PAYROLL, CATEGORIES, VICE_RESPECT
} from './data.js';

export const OPS_BY_ID = Object.fromEntries(OPS.map((o) => [o.id, o]));
export const FRONTS_BY_ID = Object.fromEntries(FRONTS.map((f) => [f.id, f]));
export const CATEGORIES_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const MIN = 60_000;
const HOUR = 3_600_000;

export function roman(n) {
  if (n <= 0) return '';
  const map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let out = '';
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

// ───────────────────────────── ranks ─────────────────────────────
// Rank index is 0-based and unbounded: indexes past the last RANKS entry are Legend tiers.
export function rankThreshold(index) {
  if (index < RANKS.length) return RANKS[index].respect;
  const last = RANKS[RANKS.length - 1].respect;
  return last * LEGEND.growth ** (index - (RANKS.length - 1));
}
export function rankTitle(index) {
  if (index < RANKS.length) return RANKS[index].title;
  return `${LEGEND.title} ${roman(index - (RANKS.length - 1))}`;
}
export function rankIcon(index) {
  return index < RANKS.length ? RANKS[index].icon : LEGEND.icon;
}
/**
 * Rank for a respect total. Constant time at any respect (Legend tiers are solved with a logarithm), and safe for
 * NaN (rank 0) and Infinity (treated as the largest finite number).
 * @returns {{index:number,title:string,icon:string,min:number,next:number,progress:number}}
 */
export function rankForRespect(respect) {
  respect = Number(respect);
  if (Number.isNaN(respect)) respect = 0;
  else if (respect > Number.MAX_VALUE) respect = Number.MAX_VALUE;
  const lastIndex = RANKS.length - 1;
  let index = 0;
  if (respect >= RANKS[lastIndex].respect) {
    index = lastIndex + Math.max(0, Math.floor(Math.log(respect / RANKS[lastIndex].respect) / Math.log(LEGEND.growth)));
    // Correct the floating-point estimate so that threshold(index) <= respect < threshold(index + 1).
    while (index > lastIndex && rankThreshold(index) > respect) index--;
    while (respect >= rankThreshold(index + 1)) index++;
  } else {
    while (respect >= rankThreshold(index + 1)) index++;
  }
  const min = rankThreshold(index);
  const next = rankThreshold(index + 1);
  const progress = Number.isFinite(next - min) ? clamp((respect - min) / (next - min), 0, 1) : 0;
  return { index, title: rankTitle(index), icon: rankIcon(index), min, next, progress };
}
/**
 * Multiplier used to scale event amounts, bribes, bail and fees to the player's level: 2^rankIndex, capped at the
 * last named rank (Kingpin, ×2048). Legend tiers do not keep doubling: their income grows, the fees do not.
 */
export function rankScale(index) {
  return 2 ** clamp(Math.floor(index) || 0, 0, RANKS.length - 1);
}
/**
 * Multiplier for the respect a dialogue outcome grants or costs: base × max(1, rankScale × GAME.eventRespectMult).
 * Full base value for the first ranks, then a quarter of rankScale, so events season the climb instead of
 * carrying it (operations stay the main source of respect).
 */
export function eventRespectScale(index) {
  return Math.max(1, rankScale(index) * GAME.eventRespectMult);
}
/** Operation payout multiplier from rank alone: (1 + GAME.rankPayoutBonus)^rankIndex (compounding). */
export function rankPayoutMult(index) {
  return (1 + GAME.rankPayoutBonus) ** Math.max(0, index || 0);
}

// ───────────────────────────── heat ─────────────────────────────
export function heatLevel(heat) {
  let lvl = HEAT_LEVELS[0];
  for (const h of HEAT_LEVELS) if (heat >= h.min) lvl = h;
  return lvl;
}
export function bribeCost(heat, rankIndex) {
  return Math.round((150 + heat * 25) * rankScale(rankIndex) ** 0.85);
}
export function rerollCost(rankIndex) {
  return Math.round(GAME.recruitRerollBase * rankScale(rankIndex) ** 0.8);
}

// ───────────────────────────── crew ─────────────────────────────
export function crewStatus(m, now) {
  if (m.jailUntil && m.jailUntil > now) return 'jailed';
  if (m.runId) return 'busy';
  if (m.hurtUntil && m.hurtUntil > now) return 'hurt';
  return 'idle';
}
/** Effect strength of a crew member: ~0.6–1.0 at level 1, +15% per level beyond. */
export function crewQuality(m) {
  return (0.6 + 0.4 * (m.skill / 100)) * (1 + 0.15 * (m.level - 1));
}
export function crewWage(m) {
  const r = ROLES[m.role];
  return r.wage * 1.3 ** (m.level - 1) * (0.85 + 0.3 * (m.skill / 100)) * (m.wageMult || 1);
}
function passiveScale(m) {
  return 1.45 ** (m.level - 1) * (0.75 + 0.5 * (m.skill / 100));
}
/** Per-hour passive output of one member (only counts while idle). heatDecay is per minute. */
export function crewPassive(m) {
  const p = ROLES[m.role].passive || {};
  const s = passiveScale(m);
  const q = crewQuality(m);
  return {
    dirty: (p.dirty || 0) * s,
    launder: (p.launder || 0) * s,
    heatDecay: (p.heatDecay || 0) * q,
    // multiplicative factors (1 = no effect)
    jail: p.jail ? Math.max(0.5, 1 + p.jail * q) : 1,
    seize: p.seize ? Math.max(0.5, 1 + p.seize * q) : 1,
    arrest: p.arrest ? Math.max(0.5, 1 + p.arrest * q) : 1
  };
}
export function hireCost(candidate, crewCount) {
  const r = ROLES[candidate.role];
  return Math.round(r.hire * (0.75 + 0.5 * (candidate.skill / 100)) * 1.55 ** (candidate.level - 1) * (1 + GAME.hireCrewScale * crewCount));
}
export function trainCost(m) {
  const r = ROLES[m.role];
  return Math.round(r.hire * 0.9 * 1.7 ** (m.level - 1) * (0.75 + 0.5 * (m.skill / 100)));
}
export function bonusCost(m) {
  return Math.max(10, Math.round(crewWage(m) * GAME.bonusWageHours));
}
export function xpForNext(level) {
  return Math.round(40 * 1.75 ** (level - 1));
}
/** "3 Wheelmen", "2 Muscle", "1 Lookout": role names with their irregular plurals. */
export function roleCount(roleId, n) {
  const r = ROLES[roleId];
  const name = r ? r.name : String(roleId);
  return n === 1 ? name : (r?.plural || `${name}s`);
}
export function crewDisplayName(m) {
  return m.nick ? `${m.name.split(' ')[0]} "${m.nick}" ${m.name.split(' ').slice(1).join(' ')}`.trim() : m.name;
}
/** True for a story-only member (ROLES[role].story): joined through a dialogue arc, never hired, trained or sent on jobs. */
export function isStoryMember(m) {
  return !!ROLES[m?.role]?.story;
}
/** True if a member can be put on a job: not on retainer (Lawyers) and not a story-only member. */
export function worksJobs(m) {
  const r = ROLES[m?.role];
  return !!r && !r.onRetainer && !r.story;
}
/** Beds in use in the hideout: every member except story-only ones, who keep their own rooms. */
export function bedsUsed(state) {
  return (state?.crew || []).filter((m) => !isStoryMember(m)).length;
}

// ───────────────────────────── hideout, upgrades, payroll, fronts ─────────────────────────────
export function hideoutInfo(level) {
  const n = HIDEOUT.names.length;
  return {
    level,
    name: level <= n ? HIDEOUT.names[level - 1] : `Fortress ${roman(level - n)}`,
    icon: HIDEOUT.icons[Math.min(level, n) - 1],
    crewCap: HIDEOUT.baseCrew + HIDEOUT.crewPerLevel * (level - 1),
    opSlots: 1 + Math.floor(level / 2),
    nextCost: Math.round(HIDEOUT.baseCost * HIDEOUT.costGrowth ** (level - 1))
  };
}
/** A hideout as a sentence names it: "the Warehouse", but plain "Fortress III" for the numbered towers. */
export function theHideout(name) {
  return /^Fortress\b/.test(String(name)) ? String(name) : `the ${name}`;
}
export function hideoutInvested(level) {
  let sum = 0;
  for (let l = 1; l < level; l++) sum += hideoutInfo(l).nextCost;
  return sum;
}
// ───────────────────────────── the phone ─────────────────────────────
// The phone is the game's hub (docs/PHONE.md). It switches on with the first burner (Burner Phones level 1); before
// that a new boss works the street by hand. The gate is the client's: the server stays permissive.
/** True once the player owns a burner (Burner Phones level 1 or more). */
export const hasPhone = (state) => (Number(state?.upgrades?.burners) || 0) >= 1;
/** The racket worked by hand (the Street tab); every other category is work arranged by phone (the Jobs app). */
export const STREET_CATS = ['street'];
export const JOB_CATS = CATEGORIES.map((c) => c.id).filter((id) => !STREET_CATS.includes(id));
const lowestRank = (list) => (list.length ? Math.min(...list.map((x) => x.rank || 0)) : 0);
/**
 * The rank at which a phone app opens: the lowest rank of anything it holds, derived from the data so it can never
 * drift (Jobs: the first non-street job, Fronts: the first front, Contacts: the first payroll contact). Other apps: 0.
 */
export function phoneAppRank(appId) {
  if (appId === 'jobs') return lowestRank(OPS.filter((o) => !STREET_CATS.includes(o.cat)));
  if (appId === 'fronts') return lowestRank(FRONTS);
  if (appId === 'contacts') return lowestRank(Object.values(PAYROLL));
  return 0;
}
// ───────────────────────────── Roxie's word (the Nightlife racket, id 'vice') ─────────────────────────────
/** The story flag Roxie's offer sets when the boss takes it (server/game/story.js roxie_offer): the Nightlife racket is open. */
export const VICE_FLAG = 'vice_open';
/**
 * True once Roxie has given her word and the Nightlife racket is open. The server reads its story flags; the browser's state
 * (the view, which never carries story flags) has the answer as flags.viceOpen (server/game/view.js).
 */
export function viceOpen(state) {
  if (Array.isArray(state?.storyFlags)) return state.storyFlags.includes(VICE_FLAG);
  return state?.flags?.viceOpen === true;
}
/** Roxie will talk business: enough respect (VICE_RESPECT) and the racket not open yet. */
export const roxieReady = (state) => !viceOpen(state) && (state?.respect || 0) >= VICE_RESPECT;
/** Why a Nightlife job is refused before Roxie's word (validateOp; the client shows the same lock). */
export const VICE_LOCKED = `The Nightlife racket runs on Roxie's word. Find her on Pell Avenue once you have ${VICE_RESPECT.toLocaleString('en-US')} respect.`;

/**
 * A boss who was already in business before the phone existed: any crew, a front, someone on the payroll, or rank 1+.
 * The server grandfathers them once (engine.normalizeState) so nobody who had the whole game is locked out of it.
 */
export function hasProgress(state) {
  return (state?.crew?.length || 0) > 0
    || Object.values(state?.fronts || {}).some((f) => (f?.level || 0) > 0)
    || Object.values(state?.payroll || {}).some(Boolean)
    || rankForRespect(state?.respect || 0).index >= 1;
}

/** Cost to go from `level` to `level + 1`, or null when maxed. */
export function upgradeCost(id, level) {
  const u = UPGRADES[id];
  if (!u || level >= u.max) return null;
  return Math.round(u.cost * u.growth ** level);
}
export function upgradeInvested(id, level) {
  let sum = 0;
  for (let l = 0; l < level; l++) sum += upgradeCost(id, l) || 0;
  return sum;
}
export function frontIncome(def, level) {
  return def.income * FRONT_SCALING.incomeGrowth ** (level - 1);
}
export function frontLaunder(def, level) {
  return def.launder * FRONT_SCALING.incomeGrowth ** (level - 1);
}
/** Cost to upgrade a front from `level` to `level + 1`. */
export function frontUpgradeCost(def, level) {
  return Math.round(def.cost * FRONT_SCALING.upgradeBase * FRONT_SCALING.upgradeGrowth ** (level - 1));
}

// ───────────────────────────── empire-wide modifiers & rates ─────────────────────────────
/** True while at least one operation is still in progress at `now` (finished, uncollected jobs do not count). */
export function jobsRunning(state, now) {
  return (state.active || []).some((r) => r.endsAt > now);
}
/**
 * Aggregates every passive modifier from upgrades, payroll, fronts and IDLE crew.
 * Multipliers are 1 when nothing applies. Rates are per hour except heatDecayPerMin.
 * layLowMult is the factor laying low applied to heatDecayPerMin right now (1 when it does not apply).
 */
export function empireModifiers(state, now) {
  const up = state.upgrades || {};
  const lvl = (id) => up[id] || 0;
  const mods = {
    riskMult: 1, patternMult: 1, jailMult: 1, seizeMult: 1, arrestMult: 1, timeMult: 1, protect: 0,
    heatDecayPerMin: GAME.baseHeatDecayPerMin,
    dirtyPerHour: 0, cleanPerHour: 0, launderPerHour: 0, wagesPerHour: 0, upkeepPerHour: 0
  };
  // equipment
  mods.patternMult *= Math.max(0, 1 + UPGRADES.burners.effect.pattern * lvl('burners'));
  mods.riskMult *= 1 + UPGRADES.scanner.effect.risk * lvl('scanner');
  mods.jailMult *= 1 + UPGRADES.fake_ids.effect.jail * lvl('fake_ids');
  mods.protect += UPGRADES.vault.effect.protect * lvl('vault');
  mods.arrestMult *= 1 + UPGRADES.armored.effect.arrest * lvl('armored');
  mods.timeMult *= 1 + UPGRADES.armored.effect.time * lvl('armored');
  // payroll
  for (const [id, def] of Object.entries(PAYROLL)) {
    if (!state.payroll?.[id]) continue;
    const e = def.effect;
    if (e.risk) mods.riskMult *= 1 + e.risk;
    if (e.heatDecay) mods.heatDecayPerMin += e.heatDecay;
    if (e.seize) mods.seizeMult *= 1 + e.seize;
    if (e.jail) mods.jailMult *= 1 + e.jail;
    if (e.arrest) mods.arrestMult *= 1 + e.arrest;
    mods.upkeepPerHour += def.upkeep;
  }
  // fronts
  for (const [id, f] of Object.entries(state.fronts || {})) {
    const def = FRONTS_BY_ID[id];
    if (!def || !f.level) continue;
    mods.cleanPerHour += frontIncome(def, f.level);
    mods.launderPerHour += frontLaunder(def, f.level);
    if (def.heatDecay) mods.heatDecayPerMin += def.heatDecay;
  }
  // crew
  for (const m of state.crew || []) {
    mods.wagesPerHour += crewWage(m);
    if (crewStatus(m, now) !== 'idle') continue;
    const p = crewPassive(m);
    mods.dirtyPerHour += p.dirty;
    mods.launderPerHour += p.launder;
    mods.heatDecayPerMin += p.heatDecay;
    mods.jailMult *= p.jail;
    mods.seizeMult *= p.seize;
    mods.arrestMult *= p.arrest;
  }
  mods.jailMult = Math.max(0.1, mods.jailMult);
  mods.seizeMult = Math.max(0.1, mods.seizeMult);
  mods.arrestMult = Math.max(0.05, mods.arrestMult);
  mods.riskMult = Math.max(0.3, mods.riskMult);
  mods.timeMult = Math.max(0.5, mods.timeMult);
  mods.protect = clamp(mods.protect, 0, 0.9);
  // Laying low only works once the crew is home: while any job is still running (endsAt > now) the extra decay
  // waits, so lay low cannot be switched on for free while every slot is busy anyway.
  mods.layLowMult = 1;
  if (state.layLowUntil && state.layLowUntil > now && !jobsRunning(state, now)) mods.layLowMult = GAME.layLowDecayMult;
  mods.heatDecayPerMin *= mods.layLowMult;
  mods.netPerHour = mods.dirtyPerHour + mods.cleanPerHour - mods.wagesPerHour - mods.upkeepPerHour;
  return mods;
}

// ───────────────────────────── operations ─────────────────────────────
export function patternRuns(state, opId, now) {
  const p = state.pattern?.[opId];
  if (!p) return 0;
  // A clock that reads earlier than the last run (NTP step, instance skew, client offset) forgets nothing.
  const forgotten = Math.floor(Math.max(0, now - p.t) / (GAME.patternDecayMinutes * MIN));
  return Math.max(0, p.n - forgotten);
}
// Best average payout among the operations unlocked at each rank index (index ≥ the last op rank: all ops).
const BEST_PAY_BY_RANK = (() => {
  const top = Math.max(...OPS.map((o) => o.rank));
  const out = [];
  for (let r = 0; r <= top; r++) out.push(Math.max(0, ...OPS.filter((o) => o.rank <= r).map((o) => (o.pay[0] + o.pay[1]) / 2)));
  return out;
})();
export function bestUnlockedPay(rankIndex) {
  return BEST_PAY_BY_RANK[clamp(Math.floor(rankIndex) || 0, 0, BEST_PAY_BY_RANK.length - 1)];
}

// ───────────────────────────── play money units (docs/plays/README.md) ─────────────────────────────
// Rewards the plays pay in cash are counted in units that depend on rank only, so a bigger hideout cannot inflate them.

/** Job slots a typical boss keeps busy at each rank index (Legend tiers keep the last value). */
export const TYPICAL_SLOTS = Object.freeze([1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5, 5.5, 6, 6.5, 7]);
export function typicalSlots(rankIndex) {
  return TYPICAL_SLOTS[clamp(Math.floor(rankIndex) || 0, 0, TYPICAL_SLOTS.length - 1)];
}

/**
 * The best net $/min of one job slot at a rank: over every job unlocked by rank alone, (average pay × rankPayoutMult
 * − cost) / minutes. Street Rat $420, Runner $697, Hustler $1,276, Capo $14,601.
 */
export function slotRate(rankIndex) {
  const r = Math.max(0, Math.floor(rankIndex) || 0);
  const mult = rankPayoutMult(r);
  let best = 0;
  for (const o of OPS) {
    if (o.rank > r) continue;
    best = Math.max(best, (((o.pay[0] + o.pay[1]) / 2) * mult - o.cost) / (o.time / 60));
  }
  return best;
}

/**
 * A "street minute": what a street tip pays per minute of its worth. slotRate × (1 + 0.25 × (typicalSlots − 1)).
 * Street Rat $420, Runner $784, Hustler $1,594, Capo $27,378 (from the unrounded slotRate).
 */
export function streetMinute(rankIndex) {
  return slotRate(rankIndex) * (1 + 0.25 * (typicalSlots(rankIndex) - 1));
}
/** A buff is live until its expiresAt (buffs saved before expiry existed never expire). */
export function buffActive(b, now) {
  return !(b.expiresAt && b.expiresAt <= now);
}
/**
 * Payout buffs a start of `op` would use, and their total bonus. Category buffs are used first (they fit nothing
 * else), then general ones, oldest first; the total is capped at GAME.maxBuffBonus and buffs past the cap are
 * left for later (only `ids` are consumed). General buffs skip trivial jobs: average pay under
 * GAME.buffMinPayShare of the best job the player's rank has unlocked.
 * @returns {{bonus:number, ids:string[]}}
 */
export function payoutBuffs(state, op, now) {
  const rank = rankForRespect(state.respect || 0).index;
  const trivial = (op.pay[0] + op.pay[1]) / 2 < GAME.buffMinPayShare * bestUnlockedPay(rank);
  const fits = (b) => b && b.kind === 'payout' && b.value > 0 && buffActive(b, now) && (b.cat ? b.cat === op.cat : !trivial);
  const list = (state.buffs || []).filter(fits);
  const ordered = [...list.filter((b) => b.cat), ...list.filter((b) => !b.cat)];
  let bonus = 0;
  const ids = [];
  for (const b of ordered) {
    if (bonus >= GAME.maxBuffBonus) break;
    bonus = Math.min(GAME.maxBuffBonus, bonus + b.value);
    ids.push(b.id);
  }
  return { bonus, ids };
}
/** Bust-risk multiplier from heat: ×0.5 at heat 0, ×1 at 20, ×3 at 100 (the ops heat banner quotes it). */
export function heatRiskMult(heat) {
  return 0.5 + (heat || 0) / 40;
}
function effectFor(table, cat) {
  if (!table) return 0;
  return (table[cat] || 0) + (table.all || 0);
}
/**
 * Everything the player needs to know before (and the server needs to resolve) an operation.
 * crewIds: the members the player assigned. Unknown ids are ignored here (validateOp rejects them).
 */
export function opPreview(state, op, crewIds, now) {
  const mods = empireModifiers(state, now);
  const members = (crewIds || []).map((id) => (state.crew || []).find((m) => m.id === id)).filter(Boolean);
  const rank = rankForRespect(state.respect || 0);
  let crewRisk = 1, crewTime = 1, crewBotch = 1, payBonus = 0, respectBonus = 0;
  for (const m of members) {
    const e = ROLES[m.role].effects || {};
    const q = crewQuality(m);
    crewRisk *= Math.max(0.5, 1 + effectFor(e.risk, op.cat) * q);
    crewTime *= Math.max(0.5, 1 + effectFor(e.time, op.cat) * q);
    crewBotch *= Math.max(0.5, 1 + effectFor(e.botch, op.cat) * q);
    payBonus += effectFor(e.payout, op.cat) * q;
    respectBonus += effectFor(e.respect, op.cat) * q;
  }
  // crew drivers' arrest protection
  let crewArrest = 1;
  for (const m of members) {
    const a = effectFor(ROLES[m.role].effects?.arrest, op.cat);
    if (a) crewArrest *= Math.max(0.5, 1 + a * crewQuality(m));
  }
  const { bonus: buffBonus, ids: buffIds } = payoutBuffs(state, op, now);
  const heat = state.heat || 0;
  const heatMult = heatRiskMult(heat);
  const runs = patternRuns(state, op.id, now);
  const patternMult = 1 + GAME.patternStep * Math.max(0, runs - GAME.patternGraceRuns) * mods.patternMult;
  const riskRaw = op.risk * heatMult * patternMult * crewRisk * mods.riskMult;
  const risk = clamp(riskRaw, Math.max(GAME.riskFloor, op.risk * GAME.riskFloorOfBase), GAME.riskCap);
  const botch = clamp(GAME.baseBotch * crewBotch, GAME.botchFloor, 0.5);
  // Rank compounds; crew and buff bonuses add up and scale the rank's pay, so a "+12%" stays +12% at every rank.
  const payMult = rankPayoutMult(rank.index) * (1 + payBonus + buffBonus);
  const time = Math.max(Math.round(op.time * 0.4), Math.round(op.time * crewTime * mods.timeMult));
  const jailSeconds = Math.round(clamp(GAME.jailBaseSeconds + op.time * GAME.jailPerOpSecond, GAME.jailBaseSeconds, GAME.jailMaxSeconds) * (1 + heat / 200) * mods.jailMult);
  const seizeFrac = clamp((GAME.baseSeize + GAME.heatSeize * (heat / 100)) * mods.seizeMult, 0, 0.9);
  const arrestChance = clamp(GAME.crewArrestChance * mods.arrestMult * crewArrest, 0, 0.95);
  return {
    opId: op.id,
    risk, botch, time, jailSeconds, seizeFrac, protect: mods.protect, arrestChance,
    payMult, payMin: Math.round(op.pay[0] * payMult), payMax: Math.round(op.pay[1] * payMult),
    respect: Math.round(op.respect * (1 + respectBonus)), heat: op.heat,
    patternRuns: runs, predictable: runs >= GAME.patternGraceRuns,
    buffBonus, buffIds
  };
}
/** Required + optional crew slots for an operation. */
export function opCrewSlots(op) {
  const required = Object.values(op.crew).reduce((a, b) => a + b, 0);
  return { required, support: op.support || 0, max: required + (op.support || 0) };
}
export function totalCash(state) {
  return (state.stash || 0) + (state.clean || 0);
}
/**
 * Returns null if the player may start `op` with `crewIds` right now, otherwise a short human-readable reason.
 * Server must call this before starting; the browser uses it to enable/disable buttons.
 */
export function validateOp(state, op, crewIds, now) {
  if (!op) return 'Unknown operation.';
  const rank = rankForRespect(state.respect || 0);
  if (rank.index < op.rank) return `Requires rank ${rankTitle(op.rank)}.`;
  if (op.cat === 'vice' && !viceOpen(state)) return VICE_LOCKED;
  if (state.jail && state.jail.until > now) return 'You are in jail.';
  if (state.layLowUntil && state.layLowUntil > now) return 'You are laying low.';
  const slots = hideoutInfo(state.hideout || 1).opSlots;
  if ((state.active || []).length >= slots) return 'All operation slots are busy. Upgrade your hideout for more.';
  if (totalCash(state) < op.cost) return 'Not enough cash.';
  const ids = crewIds || [];
  if (new Set(ids).size !== ids.length) return 'Crew member assigned twice.';
  const { max } = opCrewSlots(op);
  if (ids.length > max) return `At most ${max} crew on this job.`;
  const need = { ...op.crew };
  for (const id of ids) {
    const m = (state.crew || []).find((c) => c.id === id);
    if (!m) return 'Unknown crew member.';
    if (ROLES[m.role].onRetainer) return `${ROLES[m.role].name}s stay on retainer and never work jobs.`;
    if (ROLES[m.role].story) return `${m.name.split(' ')[0]} ${ROLES[m.role].offJobs || 'never works jobs'}.`;
    if (crewStatus(m, now) !== 'idle') return `${m.name} is not available.`;
    if (need[m.role] > 0) need[m.role]--;
  }
  const missing = Object.entries(need).filter(([, n]) => n > 0);
  if (missing.length) return 'Missing crew: ' + missing.map(([r, n]) => `${n} ${ROLES[r].name}`).join(', ') + '.';
  return null;
}

// ───────────────────────────── empire value (leaderboard score) ─────────────────────────────
/** Score multiplier for the crew on the books: 1 + GAME.crewScoreBonus per member (the brief: cash + employees). */
export function crewScoreMult(crewCount) {
  return 1 + GAME.crewScoreBonus * Math.max(0, crewCount || 0);
}
/**
 * The Ledger score: (cash + crew + fronts + property) × crewMult. The four parts are what the player holds or
 * paid; crewMult = crewScoreMult(crew members), so every employee makes the whole empire count for more.
 */
export function empireValue(state) {
  const cash = totalCash(state);
  const crew = (state.crew || []).reduce((s, m) => s + (m.invested || 0), 0);
  const fronts = Object.values(state.fronts || {}).reduce((s, f) => s + (f.invested || 0), 0);
  let property = hideoutInvested(state.hideout || 1);
  for (const [id, lvl] of Object.entries(state.upgrades || {})) property += upgradeInvested(id, lvl);
  const crewMult = crewScoreMult((state.crew || []).length);
  const total = Math.round(Math.min(Number.MAX_VALUE, (cash + crew + fronts + property) * crewMult));
  return { total, cash, crew, fronts, property, crewMult };
}

export function bailCost(jail, now) {
  if (!jail || jail.until <= now) return 0;
  // Never more than the full bail, even if the clock reads earlier than `since`.
  const remaining = clamp((jail.until - now) / Math.max(1, jail.until - jail.since), 0, 1);
  return Math.max(10, Math.ceil(jail.bail * remaining));
}

export const TIME = { MIN, HOUR };
