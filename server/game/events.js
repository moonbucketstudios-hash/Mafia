// Dialogue events: eligibility, weighted pick, instantiation, the sanitized view, choosing an option, and a
// strict validator for the narrative content in shared/content.js and server/game/story.js (run at server startup and in tests).
import { GAME, ROLES, CATEGORIES, OPS, FRONTS } from '../../shared/data.js';
import { rankForRespect, rankScale, eventRespectScale, crewStatus, crewDisplayName, totalCash, clamp } from '../../shared/formulas.js';
import { formatMoney, formatDuration } from '../../shared/format.js';
import * as SHARED_CONTENT from '../../shared/content.js';
import * as STORY from './story.js';

// Everything the validator checks: client-safe content plus the server-only events and outcome lines.
const CONTENT = { ...SHARED_CONTENT, ...STORY };
import { weightedPick, pick } from './rng.js';
import { imposeJail } from './jail.js';

const MIN = 60_000;

export const EVENT_TOKENS = ['player', 'crew', 'city', 'amount'];
export const OUTCOME_TOKENS = ['op', 'payout', 'crew'];
// OUTCOME_LINES types: the four collect results, and the three ends of a getaway (server/game/kinds/chase.js).
const OUTCOME_TYPES = ['success', 'botched', 'busted', 'raid', 'escaped', 'winged', 'boxed'];
const WHEN_KEYS = ['heatMin', 'heatMax', 'respectMin', 'role', 'minCrew', 'lowLoyalty', 'cashMin', 'front', 'flag', 'noFlag'];
const EFFECT_KEYS = ['cash', 'heat', 'respect', 'loyalty', 'crewLoyalty', 'crewWageMult', 'removeCrew', 'hurtCrew', 'jail', 'layLow', 'buff', 'news', 'flag', 'joinCrew'];
const CREW_TARGET_EFFECTS = ['crewLoyalty', 'crewWageMult', 'removeCrew', 'hurtCrew'];
const OPTION_KEYS = ['id', 'label', 'hint', 'cost', 'requires', 'outcomes', 'boost'];
const EVENT_KEYS = ['id', 'npc', 'weight', 'minRank', 'cooldown', 'when', 'title', 'text', 'options'];
const OUTCOME_KEYS = ['chance', 'text', 'effects'];
const STORY_CREW_KEYS = ['role', 'gender', 'seed', 'skill', 'loyalty', 'walkout', 'fired'];
/** Tokens allowed in STORY_CREW lines (filled by the engine, outside any event). */
export const STORY_CREW_TOKENS = ['player', 'city'];
const BUFF_KEYS = ['kind', 'value', 'cat', 'uses', 'label'];
const TUTORIAL_FOCUS = ['hideout', 'operations', 'street', 'phone', 'crew', 'fronts', 'market', 'ledger', 'wire', 'status-heat', 'status-cash'];
const TIP_WHEN = ['heat', 'jail', 'nocrew', 'nofront', 'richstash', 'nophone', 'any'];
// Phone texts (shared/content.js PHONE_TEXTS): when a text arrives, and the app its button opens.
const TEXT_WHEN = /^(boot|legacy|jail|legend|roxie|crew:\d+|heat:\d+|rank:\d+)$/;
// Where a text's button may lead: a page (ops, crew, fronts, market, ledger) or a phone app (recruits, msgs, wire,
// contacts, settings); 'jobs' is the old name of 'ops'. `cat` (a racket) only goes with ops.
const PHONE_APPS = ['ops', 'jobs', 'crew', 'recruits', 'market', 'msgs', 'fronts', 'contacts', 'ledger', 'wire', 'settings'];
const LOW_LOYALTY = 30;
const RECENT_EVENTS = 4;

const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));
const OP_IDS = new Set(OPS.map((o) => o.id));
const FRONT_IDS = new Set(FRONTS.map((f) => f.id));
const FLAG_RE = /^[a-z][a-z0-9_]{0,39}$/;
/** A flag field (one name or a list of names) as a list, or null if it is malformed. */
function flagList(v) {
  const list = Array.isArray(v) ? v : [v];
  return list.length && list.every((f) => typeof f === 'string' && FLAG_RE.test(f)) ? list : null;
}
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.trim().length > 0;

export function eventsById(events = CONTENT.EVENTS) {
  return Object.fromEntries((events || []).map((e) => [e.id, e]));
}
let ACTIVE = CONTENT.EVENTS || [];
let BY_ID = eventsById(ACTIVE);

/** Swaps the event table (tests use synthetic events). Call with no argument to restore the shipped content. */
export function useEvents(events = CONTENT.EVENTS) {
  ACTIVE = events || [];
  BY_ID = eventsById(ACTIVE);
}
export function activeEvents() {
  return ACTIVE;
}
export function getEventDef(id) {
  return typeof id === 'string' && Object.hasOwn(BY_ID, id) ? BY_ID[id] : null;
}

// ───────────────────────────── validation ─────────────────────────────

function tokensIn(text) {
  return [...String(text).matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]);
}

/** True if the event needs a crew member as its {crew} target. */
export function needsCrewTarget(def) {
  if (def.npc === 'crew' || def.when?.lowLoyalty) return true;
  const texts = [def.title, def.text];
  for (const o of def.options || []) {
    texts.push(o.label, o.hint);
    for (const out of o.outcomes || []) {
      texts.push(out.text, out.effects?.news);
      if (out.effects && CREW_TARGET_EFFECTS.some((k) => k in out.effects)) return true;
    }
  }
  return texts.some((t) => t && tokensIn(t).includes('crew'));
}

/** Every problem found in the content, as human-readable strings. Empty array = valid. */
export function listContentErrors(content = CONTENT) {
  const errors = [];
  const { EVENTS, NPCS, OUTCOME_LINES, TUTORIAL, CONSIGLIERE_TIPS, TITLE_QUOTES, PHONE_TEXTS, PHONE_CONTACTS, STORY_CREW } = content;
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  const checkTokens = (where, text, allowed) => {
    for (const t of tokensIn(text)) if (!allowed.includes(t)) err(where, `unknown token {${t}}`);
  };

  if (!NPCS || typeof NPCS !== 'object') err('NPCS', 'missing');
  else for (const [id, n] of Object.entries(NPCS)) {
    if (!isStr(n?.name)) err(`NPCS.${id}`, 'missing name');
    if (!isStr(n?.title)) err(`NPCS.${id}`, 'missing title');
  }
  const npcIds = new Set(Object.keys(NPCS || {}));

  // Story crew (server/game/story.js STORY_CREW): who a joinCrew effect brings in, and how they leave.
  const storyCrew = STORY_CREW && typeof STORY_CREW === 'object' ? STORY_CREW : {};
  if (STORY_CREW !== undefined && (!STORY_CREW || typeof STORY_CREW !== 'object' || Array.isArray(STORY_CREW))) err('STORY_CREW', 'must be an object');
  else for (const [key, c] of Object.entries(storyCrew)) {
    const at = `STORY_CREW.${key}`;
    if (!c || typeof c !== 'object') { err(at, 'not an object'); continue; }
    for (const k of Object.keys(c)) if (!STORY_CREW_KEYS.includes(k)) err(at, `unknown key "${k}"`);
    if (!npcIds.has(key)) err(at, 'must be keyed by an npc id (the member takes that name and portrait)');
    if (!ROLES[c.role]) err(at, `unknown role "${c.role}"`);
    else if (!ROLES[c.role].story) err(at, `role "${c.role}" is a hiring role; story crew need a story role (ROLES[role].story)`);
    if (!['f', 'm'].includes(c.gender)) err(at, 'gender must be "f" or "m"');
    if (!Number.isInteger(c.seed) || c.seed < 0) err(at, 'seed must be an integer >= 0');
    if (!Number.isInteger(c.skill) || c.skill < 1 || c.skill > 100) err(at, 'skill must be an integer 1..100');
    if (!Number.isInteger(c.loyalty) || c.loyalty < 1 || c.loyalty > 100) err(at, 'loyalty must be an integer 1..100');
    for (const k of ['log', 'wire']) {
      if (!isStr(c.walkout?.[k])) err(at, `walkout.${k} missing`);
      else checkTokens(`${at} walkout.${k}`, c.walkout[k], STORY_CREW_TOKENS);
    }
    if (!isStr(c.fired)) err(at, 'fired line missing');
    else checkTokens(`${at} fired`, c.fired, STORY_CREW_TOKENS);
  }

  if (!Array.isArray(EVENTS)) err('EVENTS', 'must be an array');
  const seen = new Set();
  const flagsRead = []; // [where, 'flag' | 'noFlag', name]: every flag a condition reads must be set by some outcome
  const flagsSet = new Set();
  for (const [i, e] of (Array.isArray(EVENTS) ? EVENTS : []).entries()) {
    const at = `EVENTS[${i}]${e && isStr(e.id) ? ` (${e.id})` : ''}`;
    if (!e || typeof e !== 'object') { err(at, 'not an object'); continue; }
    for (const k of Object.keys(e)) if (!EVENT_KEYS.includes(k)) err(at, `unknown key "${k}"`);
    if (!isStr(e.id)) err(at, 'missing id');
    else if (seen.has(e.id)) err(at, 'duplicate id');
    else seen.add(e.id);
    if (e.npc !== 'crew' && !npcIds.has(e.npc)) err(at, `unknown npc "${e.npc}"`);
    if (!isNum(e.weight) || e.weight <= 0) err(at, 'weight must be a positive number');
    if (!Number.isInteger(e.minRank) || e.minRank < 0) err(at, 'minRank must be an integer >= 0');
    if (e.cooldown !== undefined && (!isNum(e.cooldown) || e.cooldown <= 0)) err(at, 'cooldown must be a positive number of minutes');
    if (!isStr(e.title)) err(at, 'missing title');
    else checkTokens(at + ' title', e.title, EVENT_TOKENS);
    if (!isStr(e.text)) err(at, 'missing text');
    else checkTokens(at + ' text', e.text, EVENT_TOKENS);
    if (e.when !== undefined) {
      if (!e.when || typeof e.when !== 'object') err(at, 'when must be an object');
      else {
        for (const k of Object.keys(e.when)) if (!WHEN_KEYS.includes(k)) err(at, `unknown when-condition "${k}"`);
        const w = e.when;
        for (const k of ['heatMin', 'heatMax']) if (k in w && (!isNum(w[k]) || w[k] < 0 || w[k] > 100)) err(at, `when.${k} must be 0..100`);
        if ('heatMin' in w && 'heatMax' in w && w.heatMin > w.heatMax) err(at, 'when.heatMin > when.heatMax');
        if ('respectMin' in w && (!isNum(w.respectMin) || w.respectMin < 0)) err(at, 'when.respectMin must be a number >= 0');
        if ('role' in w && !ROLES[w.role]) err(at, `unknown role "${w.role}" in when`);
        if ('minCrew' in w && (!Number.isInteger(w.minCrew) || w.minCrew < 0)) err(at, 'when.minCrew must be an integer >= 0');
        if ('lowLoyalty' in w && w.lowLoyalty !== true) err(at, 'when.lowLoyalty must be true');
        if ('cashMin' in w && (!isNum(w.cashMin) || w.cashMin < 0)) err(at, 'when.cashMin must be a number >= 0');
        if ('front' in w && !FRONT_IDS.has(w.front)) err(at, `unknown front "${w.front}" in when`);
        for (const k of ['flag', 'noFlag']) {
          if (!(k in w)) continue;
          const names = flagList(w[k]);
          if (!names) err(at, `when.${k} must be a flag name (a-z, 0-9, _) or a non-empty list of them`);
          else for (const name of names) flagsRead.push([at, k, name]);
        }
        const both = (flagList(w.flag) || []).filter((f) => (flagList(w.noFlag) || []).includes(f));
        if (both.length) err(at, `when.flag and when.noFlag both name "${both[0]}"`);
      }
    }
    if (!Array.isArray(e.options) || e.options.length === 0) { err(at, 'needs at least one option'); continue; }
    if (e.options.length > 5) err(at, 'too many options (max 5)');
    const optIds = new Set();
    for (const [j, o] of e.options.entries()) {
      const oat = `${at} option ${isStr(o?.id) ? o.id : j}`;
      if (!o || typeof o !== 'object') { err(oat, 'not an object'); continue; }
      for (const k of Object.keys(o)) if (!OPTION_KEYS.includes(k)) err(oat, `unknown key "${k}"`);
      if (!isStr(o.id)) err(oat, 'missing id');
      else if (optIds.has(o.id)) err(oat, 'duplicate option id');
      else optIds.add(o.id);
      if (!isStr(o.label)) err(oat, 'missing label');
      else checkTokens(oat + ' label', o.label, EVENT_TOKENS);
      if (o.hint !== undefined) {
        if (typeof o.hint !== 'string') err(oat, 'hint must be a string');
        else checkTokens(oat + ' hint', o.hint, EVENT_TOKENS);
      }
      if (o.cost !== undefined && (!isNum(o.cost) || o.cost < 0)) err(oat, 'cost must be a number >= 0');
      if (o.requires !== undefined) {
        if (!o.requires || typeof o.requires !== 'object') err(oat, 'requires must be an object');
        else {
          for (const k of Object.keys(o.requires)) if (k !== 'role') err(oat, `unknown requirement "${k}"`);
          if (!ROLES[o.requires.role]) err(oat, `unknown role "${o.requires.role}" in requires`);
        }
      }
      if (o.boost !== undefined) {
        if (!o.boost || typeof o.boost !== 'object') err(oat, 'boost must be an object');
        else {
          if (!ROLES[o.boost.role]) err(oat, `unknown role "${o.boost.role}" in boost`);
          if (!isNum(o.boost.per) || o.boost.per <= 0 || o.boost.per > 1) err(oat, 'boost.per must be in (0, 1]');
        }
      }
      if (!Array.isArray(o.outcomes) || o.outcomes.length === 0) { err(oat, 'missing outcomes'); continue; }
      if (o.boost && o.outcomes.length < 2) err(oat, 'boost needs at least two outcomes');
      let sum = 0;
      for (const [k, out] of o.outcomes.entries()) {
        const uat = `${oat} outcome ${k}`;
        if (!out || typeof out !== 'object') { err(uat, 'not an object'); continue; }
        for (const key of Object.keys(out)) if (!OUTCOME_KEYS.includes(key)) err(uat, `unknown key "${key}"`);
        if (!isNum(out.chance) || out.chance <= 0 || out.chance > 1) err(uat, 'chance must be in (0, 1]');
        else sum += out.chance;
        if (!isStr(out.text)) err(uat, 'missing text');
        else checkTokens(uat + ' text', out.text, EVENT_TOKENS);
        if (out.effects !== undefined) validateEffects(out.effects, uat, err, checkTokens, storyCrew);
        for (const f of flagList(out.effects?.flag) || []) flagsSet.add(f);
      }
      if (!(sum > 0)) err(oat, 'outcome chances must add up to more than 0');
    }
  }

  for (const [where, k, name] of flagsRead) if (!flagsSet.has(name)) err(where, `when.${k} reads flag "${name}", which no outcome ever sets`);

  // Outcome flavor lines used by the engine (keys: 'all', a category id, or an op id for lines of its own).
  if (!OUTCOME_LINES || typeof OUTCOME_LINES !== 'object') err('OUTCOME_LINES', 'missing');
  else {
    for (const type of OUTCOME_TYPES) {
      const table = OUTCOME_LINES[type];
      if (!table || typeof table !== 'object') { err('OUTCOME_LINES', `missing "${type}"`); continue; }
      for (const [key, lines] of Object.entries(table)) {
        if (key !== 'all' && !CATEGORY_IDS.has(key) && !OP_IDS.has(key)) err(`OUTCOME_LINES.${type}`, `unknown category "${key}" (not a category or an operation id)`);
        if (!Array.isArray(lines) || !lines.length || !lines.every(isStr)) err(`OUTCOME_LINES.${type}.${key}`, 'must be a non-empty array of strings');
        else for (const l of lines) checkTokens(`OUTCOME_LINES.${type}.${key}`, l, OUTCOME_TOKENS);
      }
      const covered = table.all || CATEGORIES.every((c) => table[c.id]);
      if (!covered) err(`OUTCOME_LINES.${type}`, 'needs an "all" list or one list per category');
    }
    for (const k of Object.keys(OUTCOME_LINES)) if (!OUTCOME_TYPES.includes(k)) err('OUTCOME_LINES', `unknown type "${k}"`);
  }
  if (TUTORIAL !== undefined) {
    if (!Array.isArray(TUTORIAL)) err('TUTORIAL', 'must be an array');
    else for (const [i, t] of TUTORIAL.entries()) {
      if (!npcIds.has(t?.npc)) err(`TUTORIAL[${i}]`, `unknown npc "${t?.npc}"`);
      if (!isStr(t?.text)) err(`TUTORIAL[${i}]`, 'missing text');
      if (t?.focus !== undefined && !TUTORIAL_FOCUS.includes(t.focus)) err(`TUTORIAL[${i}]`, `unknown focus "${t.focus}"`);
    }
  }
  if (CONSIGLIERE_TIPS !== undefined) {
    if (!Array.isArray(CONSIGLIERE_TIPS)) err('CONSIGLIERE_TIPS', 'must be an array');
    else for (const [i, t] of CONSIGLIERE_TIPS.entries()) {
      if (!isStr(t?.text)) err(`CONSIGLIERE_TIPS[${i}]`, 'missing text');
      if (t?.when !== undefined && !TIP_WHEN.includes(t.when)) err(`CONSIGLIERE_TIPS[${i}]`, `unknown when "${t.when}"`);
    }
  }
  if (PHONE_TEXTS !== undefined) {
    const ids = new Set();
    if (!Array.isArray(PHONE_TEXTS)) err('PHONE_TEXTS', 'must be an array');
    else for (const [i, t] of PHONE_TEXTS.entries()) {
      const at = `PHONE_TEXTS[${i}]`;
      if (!isStr(t?.id)) err(at, 'missing id');
      else if (ids.has(t.id)) err(at, `duplicate id "${t.id}"`);
      else ids.add(t.id);
      if (!PHONE_CONTACTS || !Object.hasOwn(PHONE_CONTACTS, String(t?.from))) err(at, `unknown sender "${t?.from}"`);
      else if (!npcIds.has(PHONE_CONTACTS[t.from].npc)) err(at, `sender "${t.from}" is not an npc`);
      if (!isStr(t?.text)) err(at, 'missing text');
      if (!TEXT_WHEN.test(String(t?.when))) err(at, `unknown when "${t?.when}"`);
      if (t?.app !== undefined && !PHONE_APPS.includes(t.app)) err(at, `unknown app "${t.app}"`);
      if (t?.cat !== undefined && (!['ops', 'jobs'].includes(t.app) || !CATEGORY_IDS.has(t.cat))) err(at, `unknown racket "${t.cat}"`);
    }
  }
  if (TITLE_QUOTES !== undefined && (!Array.isArray(TITLE_QUOTES) || !TITLE_QUOTES.every(isStr))) err('TITLE_QUOTES', 'must be an array of strings');
  return errors;
}

function validateEffects(fx, at, err, checkTokens, storyCrew = {}) {
  if (!fx || typeof fx !== 'object') return err(at, 'effects must be an object');
  if ('joinCrew' in fx && !(typeof fx.joinCrew === 'string' && Object.hasOwn(storyCrew, fx.joinCrew))) {
    err(at, `effect joinCrew must name a STORY_CREW entry (got ${JSON.stringify(fx.joinCrew)})`);
  }
  for (const k of Object.keys(fx)) if (!EFFECT_KEYS.includes(k)) err(at, `unknown effect "${k}"`);
  for (const k of ['cash', 'heat', 'respect', 'loyalty', 'crewLoyalty']) if (k in fx && !isNum(fx[k])) err(at, `effect ${k} must be a number`);
  if ('crewWageMult' in fx && (!isNum(fx.crewWageMult) || fx.crewWageMult <= 0)) err(at, 'effect crewWageMult must be a positive number');
  if ('removeCrew' in fx && fx.removeCrew !== true) err(at, 'effect removeCrew must be true');
  for (const k of ['hurtCrew', 'jail', 'layLow']) if (k in fx && (!isNum(fx[k]) || fx[k] <= 0)) err(at, `effect ${k} must be a positive number`);
  if ('flag' in fx && !flagList(fx.flag)) err(at, 'effect flag must be a flag name (a-z, 0-9, _) or a non-empty list of them');
  if ('news' in fx) {
    if (!isStr(fx.news)) err(at, 'effect news must be a string');
    else checkTokens(at + ' news', fx.news, EVENT_TOKENS);
  }
  if ('buff' in fx) {
    const b = fx.buff;
    if (!b || typeof b !== 'object') return err(at, 'effect buff must be an object');
    for (const k of Object.keys(b)) if (!BUFF_KEYS.includes(k)) err(at, `unknown buff key "${k}"`);
    if (b.kind !== 'payout') err(at, `unknown buff kind "${b.kind}"`);
    if (!isNum(b.value) || b.value <= 0 || b.value > 5) err(at, 'buff.value must be in (0, 5]');
    if (b.cat !== undefined && b.cat !== null && !CATEGORY_IDS.has(b.cat)) err(at, `unknown buff category "${b.cat}"`);
    if (!Number.isInteger(b.uses) || b.uses < 1) err(at, 'buff.uses must be an integer >= 1');
    if (!isStr(b.label)) err(at, 'buff.label missing');
  }
}

/** Throws with every problem listed if the shipped content is invalid. Call at startup. */
export function validateContent(content = CONTENT) {
  const errors = listContentErrors(content);
  if (errors.length) {
    const e = new Error(`Invalid game content (${errors.length} problem${errors.length > 1 ? 's' : ''}):\n  - ${errors.join('\n  - ')}`);
    e.errors = errors;
    throw e;
  }
  return true;
}

// ───────────────────────────── eligibility & spawning ─────────────────────────────

function idleOfRole(state, role, now) {
  return (state.crew || []).filter((m) => m.role === role && crewStatus(m, now) === 'idle');
}

/**
 * Idle members of `role` who can act on an option of the pending event. The event's {crew} target never counts
 * (they cannot "deal with" themselves), unless the event picked them *because* of that role (when.role), in which
 * case they are the one doing the work (e.g. the hacker who found the file).
 */
function helpersOfRole(state, role, now, def) {
  const targetId = state.event?.crewId;
  const list = idleOfRole(state, role, now);
  if (!targetId || def?.when?.role === role) return list;
  return list.filter((m) => m.id !== targetId);
}

/**
 * Crew an event may single out as its {crew} target. Story members (ROLES[role].story, e.g. Delia) only ever star
 * in events written for their role (when.role); every generic crew event (walkouts, rats, Ferry Street …) passes
 * them by. An event with when.role only looks at members of that role.
 */
function targetable(state, def) {
  const role = def?.when?.role;
  return (state.crew || []).filter((m) => (role && def.when.lowLoyalty ? m.role === role : !ROLES[m.role]?.story || m.role === role));
}

/** Disloyal members an event can single out: never someone in jail; idle ones first, then the most disloyal. */
function lowLoyaltyPool(state, now, def) {
  return targetable(state, def)
    .filter((m) => m.loyalty < LOW_LOYALTY && crewStatus(m, now) !== 'jailed')
    .sort((a, b) => (crewStatus(a, now) === 'idle' ? 0 : 1) - (crewStatus(b, now) === 'idle' ? 0 : 1) || a.loyalty - b.loyalty);
}

/** Picks the {crew} target for an event, or null if the event cannot find one. */
function pickTarget(def, state, now, rng) {
  const crew = targetable(state, def);
  if (def.when?.lowLoyalty) return lowLoyaltyPool(state, now, def)[0] || null;
  if (def.when?.role) {
    const list = idleOfRole(state, def.when.role, now);
    return list.length ? pick(rng, list) : null;
  }
  const free = crew.filter((m) => crewStatus(m, now) !== 'jailed');
  const idle = free.filter((m) => crewStatus(m, now) === 'idle');
  const pool = idle.length ? idle : free;
  return pool.length ? pick(rng, pool) : null;
}

/** Story flags (state.storyFlags) remember choices across events, e.g. a partnership that a later event follows up. */
export function hasFlag(state, name) {
  return Array.isArray(state.storyFlags) && state.storyFlags.includes(name);
}

/**
 * Whether `def` can happen to this boss now. `cooldown: false` ignores the event's chance cooldown (a scene the player
 * went looking for, like a visit to Roxie, is not a chance meeting).
 */
export function isEligible(def, state, now, { cooldown = true } = {}) {
  const rank = rankForRespect(state.respect || 0).index;
  if (rank < (def.minRank || 0)) return false;
  if (cooldown && def.cooldown && (state.eventCooldowns?.[def.id] || 0) > now) return false;
  const w = def.when || {};
  const heat = state.heat || 0;
  const crew = targetable(state, def);
  if (w.heatMin !== undefined && heat < w.heatMin) return false;
  if (w.heatMax !== undefined && heat > w.heatMax) return false;
  if (w.respectMin !== undefined && (state.respect || 0) < w.respectMin) return false;
  if (w.role && !idleOfRole(state, w.role, now).length) return false;
  if (w.minCrew !== undefined && crew.length < w.minCrew) return false;
  if (w.lowLoyalty && !lowLoyaltyPool(state, now, def).length) return false;
  if (w.cashMin !== undefined && totalCash(state) < w.cashMin * rankScale(rank)) return false;
  if (w.front !== undefined && !(state.fronts?.[w.front]?.level > 0)) return false;
  if (w.flag !== undefined && !(flagList(w.flag) || []).every((f) => hasFlag(state, f))) return false;
  if (w.noFlag !== undefined && (flagList(w.noFlag) || []).some((f) => hasFlag(state, f))) return false;
  if (needsCrewTarget(def) && !crew.some((m) => crewStatus(m, now) !== 'jailed')) return false;
  return true;
}

export function eligibleEvents(state, now, events = ACTIVE) {
  return (events || []).filter((def) => isEligible(def, state, now));
}

/** Weighted pick among eligible events; recently seen events are much less likely. */
export function pickEvent(state, now, rng, events = ACTIVE) {
  const recent = state.recentEvents || [];
  const list = eligibleEvents(state, now, events);
  return weightedPick(rng, list, (d) => d.weight * (recent.includes(d.id) ? 0.1 : 1));
}

/** Creates the stored EventInstance for `def`. Returns null if a needed crew target is missing. */
export function instantiateEvent(def, state, now, rng) {
  const rankIndex = rankForRespect(state.respect || 0).index;
  const scale = rankScale(rankIndex);
  let target = null;
  if (needsCrewTarget(def)) {
    target = pickTarget(def, state, now, rng);
    if (!target) return null;
  }
  return {
    id: def.id,
    npc: def.npc,
    crewId: target ? target.id : null,
    crewName: target ? crewDisplayName(target) : null,
    rankIndex,
    createdAt: now,
    options: def.options.map((o) => ({ id: o.id, cost: Math.round((o.cost || 0) * scale) }))
  };
}

/** Spawns an event into state.event (mutates). Returns the instance or null. */
export function spawnEvent(state, now, rng, eventId = null) {
  let def;
  if (eventId) {
    def = getEventDef(eventId);
    if (!def) return null;
  } else {
    def = pickEvent(state, now, rng);
    if (!def) return null;
  }
  const inst = instantiateEvent(def, state, now, rng);
  if (!inst) return null;
  state.event = inst;
  state.recentEvents = [def.id, ...(state.recentEvents || []).filter((id) => id !== def.id)].slice(0, RECENT_EVENTS);
  // A repeatable event with a cooldown cannot come back (by chance) until it has passed.
  if (def.cooldown) state.eventCooldowns = { ...(state.eventCooldowns || {}), [def.id]: now + def.cooldown * MIN };
  state.stats.eventsSeen = (state.stats.eventsSeen || 0) + 1;
  return inst;
}

// ───────────────────────────── view & text ─────────────────────────────

function targetOf(state, inst) {
  return inst?.crewId ? (state.crew || []).find((m) => m.id === inst.crewId) || null : null;
}

function amountFor(def, inst) {
  const firstCost = inst.options.find((o) => o.cost > 0)?.cost;
  if (firstCost) return firstCost;
  const scale = rankScale(inst.rankIndex || 0);
  for (const o of def.options) for (const out of o.outcomes) if (out.effects?.cash) return Math.abs(Math.round(out.effects.cash * scale));
  return 0;
}

export function fillTokens(text, state, inst, def) {
  if (!text) return text || '';
  const target = targetOf(state, inst);
  const crewName = target ? crewDisplayName(target) : inst?.crewName || 'your guy';
  const values = {
    player: state.name || 'Boss',
    crew: crewName,
    city: GAME.city,
    amount: def && inst ? formatMoney(amountFor(def, inst)) : ''
  };
  return text.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(values, k) ? values[k] : m));
}

/** Why an option cannot be chosen right now, or null. */
export function optionBlocker(state, now, def, opt, instOpt) {
  if (opt.requires?.role && !helpersOfRole(state, opt.requires.role, now, def).length) {
    const name = ROLES[opt.requires.role].name;
    const target = targetOf(state, state.event);
    return target?.role === opt.requires.role && def?.when?.role !== opt.requires.role
      ? `Needs another idle ${name}.`
      : `Needs an idle ${name}.`;
  }
  if ((instOpt?.cost || 0) > totalCash(state)) return 'Not enough cash.';
  return null;
}

/** The sanitized event the browser sees (view.event), or null. */
export function eventView(state, now) {
  const inst = state.event;
  if (!inst) return null;
  const def = getEventDef(inst.id);
  if (!def) return null;
  const target = targetOf(state, inst);
  return {
    id: inst.id,
    npc: inst.npc,
    crew: target ? { id: target.id, name: target.name, nick: target.nick, gender: target.gender, seed: target.seed, role: target.role, ...(target.npc ? { npc: target.npc } : {}) } : null,
    title: fillTokens(def.title, state, inst, def),
    text: fillTokens(def.text, state, inst, def),
    options: def.options.map((o) => {
      const io = inst.options.find((x) => x.id === o.id) || { id: o.id, cost: 0 };
      const reason = optionBlocker(state, now, def, o, io);
      return { id: o.id, label: fillTokens(o.label, state, inst, def), hint: o.hint ? fillTokens(o.hint, state, inst, def) : '', cost: io.cost, disabled: !!reason, reason };
    })
  };
}

// ───────────────────────────── choosing ─────────────────────────────

/** Normalized outcome probabilities after the role boost (the event's own target never boosts it, see helpersOfRole). */
export function outcomeChances(state, now, opt, def = getEventDef(state.event?.id)) {
  const raw = opt.outcomes.map((o) => Math.max(0, o.chance || 0));
  const total = raw.reduce((a, b) => a + b, 0) || 1;
  const p = raw.map((c) => c / total);
  if (opt.boost && p.length > 1) {
    const n = helpersOfRole(state, opt.boost.role, now, def).length;
    const first = Math.min(0.95, p[0] + opt.boost.per * n);
    if (first > p[0]) {
      const rest = 1 - p[0];
      const scaleRest = rest > 0 ? (1 - first) / rest : 0;
      for (let i = 1; i < p.length; i++) p[i] *= scaleRest;
      p[0] = first;
    }
  }
  return p;
}

const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);

/**
 * The crew member a joinCrew effect creates for STORY_CREW[key], or null if the key is unknown or that person is
 * already on the crew. She takes the NPC's name and keeps `npc` (the client draws the NPC portrait); level 1, no
 * signing fee (invested 0), so she adds nothing to empire value beyond the crew-size multiplier.
 */
export function storyMember(state, key, now, nextId) {
  const c = Object.hasOwn(CONTENT.STORY_CREW || {}, key) ? CONTENT.STORY_CREW[key] : null;
  const npc = CONTENT.NPCS?.[key];
  if (!c || !npc || (state.crew || []).some((m) => m.npc === key)) return null;
  return {
    id: nextId('m'), name: npc.name, nick: null, gender: c.gender, seed: c.seed, role: c.role, npc: key,
    level: 1, xp: 0, skill: c.skill, loyalty: c.loyalty, invested: 0, hiredAt: now,
    runId: null, jailUntil: 0, hurtUntil: 0, wageMult: 1
  };
}

/**
 * Applies an option to a (cloned, ticked) state. `hooks` lets the engine reuse its own helpers:
 *   spend(amount) → pays stash first then clean (throws if unaffordable)
 *   gameError(message) → Error to throw for 400s
 *   addLog(kind, text), post(kind, text), nextId(prefix), onRespectChange(before)
 *   removeMember(id) → removes a crew member from the crew and any run
 * Returns { title, text, effects }.
 */
export function applyChoice(state, now, rng, optionId, hooks) {
  const inst = state.event;
  if (!inst) throw hooks.gameError('Nothing needs your answer right now.');
  const def = getEventDef(inst.id);
  if (!def) {
    state.event = null;
    throw hooks.gameError('That moment has passed.');
  }
  const opt = def.options.find((o) => o.id === optionId);
  const io = inst.options.find((o) => o.id === optionId);
  if (!opt || !io) throw hooks.gameError('That is not one of your choices.');
  const blocker = optionBlocker(state, now, def, opt, io);
  if (blocker) throw hooks.gameError(blocker);

  const effects = [];
  const title = fillTokens(def.title, state, inst, def);
  if (io.cost > 0) {
    hooks.spend(io.cost);
    effects.push(formatMoney(-io.cost));
  }
  const chances = outcomeChances(state, now, opt, def);
  let r = rng();
  let idx = chances.length - 1;
  for (let i = 0; i < chances.length; i++) {
    r -= chances[i];
    if (r < 0) { idx = i; break; }
  }
  const outcome = opt.outcomes[idx];
  // Text is filled before effects so a departing crew member is still named.
  const text = fillTokens(outcome.text, state, inst, def);
  const target = targetOf(state, inst);
  const targetName = target ? (target.nick || target.name.split(' ')[0]) : null;
  const fx = outcome.effects || {};
  const scale = rankScale(inst.rankIndex ?? rankForRespect(state.respect || 0).index);

  if (fx.cash) {
    const amt = Math.round(fx.cash * scale);
    if (amt > 0) {
      state.stash += amt;
      effects.push(formatMoney(amt, { sign: true }));
    } else if (amt < 0) {
      let due = -amt;
      const fromStash = Math.min(state.stash, due);
      state.stash -= fromStash;
      due -= fromStash;
      const fromClean = Math.min(state.clean, due);
      state.clean -= fromClean;
      const taken = fromStash + fromClean;
      if (taken > 0) effects.push(formatMoney(-taken));
    }
  }
  if (fx.heat) {
    const before = state.heat;
    state.heat = clamp(state.heat + fx.heat, 0, 100);
    const d = Math.round(state.heat - before);
    if (d !== 0) effects.push(`Heat ${signed(d)}`);
  }
  if (fx.respect) {
    const amt = Math.round(fx.respect * eventRespectScale(inst.rankIndex ?? rankForRespect(state.respect || 0).index));
    const before = state.respect;
    state.respect = Math.max(0, state.respect + amt);
    const d = state.respect - before;
    if (d !== 0) effects.push(`Respect ${signed(d)}`);
    hooks.onRespectChange(before, effects);
  }
  if (fx.loyalty && state.crew.length) {
    for (const m of state.crew) m.loyalty = clamp(m.loyalty + fx.loyalty, 0, 100);
    effects.push(`Crew loyalty ${signed(fx.loyalty)}`);
  }
  if (target) {
    if (fx.crewLoyalty) {
      target.loyalty = clamp(target.loyalty + fx.crewLoyalty, 0, 100);
      effects.push(`${targetName} loyalty ${signed(fx.crewLoyalty)}`);
    }
    if (fx.crewWageMult && fx.crewWageMult !== 1) {
      target.wageMult = Math.round((target.wageMult || 1) * fx.crewWageMult * 1000) / 1000;
      const pct = Math.round((fx.crewWageMult - 1) * 100);
      effects.push(`${targetName} wage ${pct >= 0 ? '+' : ''}${pct}%`);
    }
    if (fx.hurtCrew) {
      target.hurtUntil = Math.max(target.hurtUntil || 0, now + fx.hurtCrew * MIN);
      effects.push(`${targetName} laid up ${formatDuration(fx.hurtCrew * 60)}`);
    }
    if (fx.removeCrew) {
      hooks.removeMember(target.id);
      effects.push(ROLES[target.role]?.story ? `${targetName} left ${GAME.city}` : `${targetName} is gone`);
    }
  }
  if (fx.jail) {
    const secs = Math.round(fx.jail);
    // Overlapping terms stack their bail and keep the later release (see jail.js).
    imposeJail(state, now, secs, Math.max(100, Math.round((100 + 2 * secs) * scale ** 0.85)), title);
    effects.push(`Jail ${formatDuration(secs)}`);
  }
  if (fx.layLow) {
    // A promise made in a dialogue: this lay-low cannot be ended early (layLowLockedUntil).
    const until = now + fx.layLow * MIN;
    state.layLowUntil = Math.max(state.layLowUntil > now ? state.layLowUntil : 0, until);
    state.layLowLockedUntil = Math.max(state.layLowLockedUntil > now ? state.layLowLockedUntil : 0, until);
    effects.push(`Laying low ${formatDuration(fx.layLow * 60)}`);
  }
  if (fx.buff) {
    const b = fx.buff;
    state.buffs.push({ id: hooks.nextId('b'), kind: b.kind, value: b.value, cat: b.cat || null, uses: b.uses || 1, label: b.label, expiresAt: now + GAME.buffHours * 60 * MIN });
    effects.push(`${b.label}: +${Math.round(b.value * 100)}% payout`);
  }
  if (fx.joinCrew) {
    // A story member joins (STORY_CREW[key]): never through the recruit pool, never twice at once, no bed needed.
    const member = storyMember(state, fx.joinCrew, now, hooks.nextId);
    if (member) {
      state.crew.push(member);
      effects.push(`${member.name.split(' ')[0]} joins your crew`);
    }
  }
  if (fx.flag) {
    // Silent: a flag only changes which conversations come later, so the player is not told.
    const fresh = (flagList(fx.flag) || []).filter((f) => !hasFlag(state, f));
    if (fresh.length) state.storyFlags = [...(Array.isArray(state.storyFlags) ? state.storyFlags : []), ...fresh];
  }
  if (fx.news) {
    hooks.post('event', fillTokens(fx.news, state, inst, def));
    effects.push('Made The Wire');
  }

  state.event = null;
  hooks.addLog('event', `${title}: ${text}`);
  return { title, text, effects };
}
