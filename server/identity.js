// Player-name identity rules: the case-insensitive login key, a look-alike "skeleton" used to stop impersonation,
// single-script checks and names reserved for the city's NPCs. Pure functions, shared by auth, store and db.
import { NPCS } from '../shared/content.js';

/** Case-insensitive uniqueness/login key for player names (unchanged since launch: stored in players.name_lower). */
export function nameKey(name) {
  return String(name).normalize('NFKC').toLowerCase();
}

// Letters that render (almost) identically to a Latin letter. Applied before lower-casing so that both
// "Н" (looks like H) and "н" (does not look like h) are handled correctly. A practical subset of Unicode TR39.
const UPPER_CONFUSABLES = {
  // Cyrillic
  'А': 'A', 'В': 'B', 'Е': 'E', 'Ѕ': 'S', 'І': 'l', 'Ӏ': 'l', 'Ј': 'J', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O',
  'Р': 'P', 'С': 'C', 'Т': 'T', 'Х': 'X', 'У': 'Y', 'Ү': 'Y', 'Ԛ': 'Q', 'Ԝ': 'W', 'Ԁ': 'd',
  // Greek
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'l', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P',
  'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  // Latin and digits that share a glyph in most sans-serif fonts
  'I': 'l', '1': 'l', '0': 'O'
};
const LOWER_CONFUSABLES = {
  // Cyrillic
  'а': 'a', 'е': 'e', 'о': 'o', 'р': 'p', 'с': 'c', 'у': 'y', 'х': 'x', 'ѕ': 's', 'і': 'i', 'ј': 'j', 'һ': 'h',
  'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ӏ': 'l', 'ү': 'y', 'в': 'b', 'к': 'k', 'м': 'm', 'н': 'h', 'т': 't',
  // Greek
  'α': 'a', 'ο': 'o', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ρ': 'p', 'υ': 'u', 'ε': 'e', 'η': 'n', 'χ': 'x'
};
const mapChars = (s, table) => Array.from(s, (c) => (Object.hasOwn(table, c) ? table[c] : c)).join('');

/**
 * Look-alike key: two names with the same skeleton look the same on screen ("Alice" / "Аlice" with a Cyrillic А,
 * "AIice" with a capital I, "Vic 0" / "Vic O"). Registration refuses a name whose skeleton is already in use.
 */
export function nameSkeleton(name) {
  let s = String(name).normalize('NFKC');
  s = mapChars(s, UPPER_CONFUSABLES).toLowerCase();
  s = mapChars(s, LOWER_CONFUSABLES);
  return s.replace(/rn/g, 'm').replace(/vv/g, 'w');
}

// Each name must be written in one writing system. Han, kana and Hangul are one group (Japanese and Korean
// names mix them). Scripts outside this list (cuneiform, symbols styled as letters…) are refused.
const SCRIPT_GROUPS = [
  /^\p{Script=Latin}+$/u,
  /^\p{Script=Cyrillic}+$/u,
  /^\p{Script=Greek}+$/u,
  /^\p{Script=Armenian}+$/u,
  /^\p{Script=Georgian}+$/u,
  /^\p{Script=Hebrew}+$/u,
  /^\p{Script=Arabic}+$/u,
  /^\p{Script=Thai}+$/u,
  /^\p{Script=Devanagari}+$/u,
  /^\p{Script=Bengali}+$/u,
  /^\p{Script=Ethiopic}+$/u,
  /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー]+$/u
];

/** True if every letter in the name belongs to one supported writing system. */
export function singleScript(name) {
  const letters = String(name).match(/\p{L}/gu) || [];
  if (!letters.length) return false;
  const joined = letters.join('');
  return SCRIPT_GROUPS.some((re) => re.test(joined));
}

// Honorifics used in front of NPC names, with the spellings players are likely to copy.
const HONORIFICS = {
  'det.': ['Det.', 'Detective'], 'capt.': ['Capt.', 'Captain'], officer: ['Officer'], special: ['Special Agent', 'Agent'],
  agent: ['Agent'], don: ['Don'], mayor: ['Mayor'], senator: ['Senator'], judge: ['Judge'], doc: ['Doc', 'Doctor'],
  cousin: ['Cousin']
};
const reservedKey = (name) => nameSkeleton(name).replace(/[\s.'_"-]+/g, '');

function npcNameForms(full) {
  const forms = new Set([full]);
  const nick = /"([^"]+)"/.exec(full);
  if (nick) forms.add(nick[1]);
  const words = full.replace(/"[^"]*"/g, ' ').split(/\s+/).filter(Boolean);
  const titles = [];
  while (words.length > 1 && Object.hasOwn(HONORIFICS, words[0].toLowerCase())) {
    titles.push(words.shift().toLowerCase());
    if (titles.at(-1) === 'special' && words[0]?.toLowerCase() === 'agent') words.shift();
  }
  const last = words.at(-1);
  // A bare first or last name ("Tony", "Hale") stays available: only full names and "Title Surname" are reserved.
  if (words.length > 1) {
    forms.add(words.join(' '));
    forms.add(`${words[0]} ${last}`);
  }
  for (const t of titles) for (const h of HONORIFICS[t]) {
    forms.add(`${h} ${last}`);
    forms.add(`${h} ${words.join(' ')}`);
  }
  return [...forms].filter((f) => f.trim().length >= 3);
}

/** Keys of every name players may not take: the city's recurring characters, in their common spellings. */
export const RESERVED_NAME_KEYS = new Set(
  Object.values(NPCS || {}).flatMap((n) => (typeof n?.name === 'string' ? npcNameForms(n.name) : [])).map(reservedKey)
);

/** True if the name copies an NPC (ignoring case, spacing, punctuation and look-alike letters). */
export function isReservedName(name) {
  return RESERVED_NAME_KEYS.has(reservedKey(name));
}
