// Sound-effect rules with no browser dependencies (unit-tested in node, used by sfx.js): the saved preference, which
// sound a click makes, what an operation report or a dialogue result plays, the phone's app transitions, and the
// typewriter's rate limit.

// ───────────────────────────── preference ─────────────────────────────
export const SFX_KEY = 'rl.sfx';
/** On by default at a moderate volume (the loudest sound, BUSTED, then peaks around -5.6 dBFS). */
export const SFX_DEFAULT = Object.freeze({ on: true, vol: 0.6 });

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Reads { on, vol } from storage (localStorage or anything with getItem); defaults for anything missing or broken. */
export function loadSfxPrefs(storage) {
  let p = null;
  try { p = JSON.parse(storage?.getItem(SFX_KEY) || 'null'); } catch { p = null; }
  return {
    on: typeof p?.on === 'boolean' ? p.on : SFX_DEFAULT.on,
    vol: typeof p?.vol === 'number' && Number.isFinite(p.vol) ? clamp01(p.vol) : SFX_DEFAULT.vol
  };
}

/** Saves { on, vol } (volume rounded to 1%). Returns false when storage refuses (private mode): keep it for the visit. */
export function saveSfxPrefs(storage, prefs) {
  try {
    storage.setItem(SFX_KEY, JSON.stringify({ on: !!prefs.on, vol: Math.round(clamp01(Number(prefs.vol) || 0) * 100) / 100 }));
    return true;
  } catch {
    return false;
  }
}

// ───────────────────────────── clicks ─────────────────────────────
/** What the click listener looks for: buttons, delegated actions, ARIA buttons and links dressed as buttons. */
export const CLICKABLE = 'button, [data-act], [role="button"], a.btn, a.pill, a.pbtn, [data-sfx]';
/** Actions whose result plays a richer sound of its own (the operation report after a collect). */
const SELF_SOUNDING = new Set(['collect', 'collect-all']);
/** Class names that mark the primary action: btn--primary, pill--primary, btn--accent, btn--danger, nophone__cta… */
const PRIMARY = /(^|--|__)(primary|accent|danger|cta)$/;
const NAMED = new Set(['tap', 'press', 'deny', 'open', 'close']);

/**
 * The sound for a click on control `el` (already found with closest(CLICKABLE)): 'tap', 'press' (the primary, red
 * action), 'deny' (disabled, aria-disabled or busy) or null (silent). On the control, data-sfx="off" silences it,
 * data-sfx="self" says it plays its own sound, and data-sfx="<name>" picks one of tap, press, deny, open, close.
 */
export function clickSound(el) {
  if (!el || typeof el.getAttribute !== 'function') return null;
  const own = el.getAttribute('data-sfx');
  if (own === 'off' || own === 'self') return null;
  if (SELF_SOUNDING.has(el.getAttribute('data-act'))) return null;
  const classes = el.classList ? [...el.classList] : [];
  if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('aria-busy') === 'true' || classes.includes('is-busy')) return 'deny';
  if (own && NAMED.has(own)) return own;
  return classes.some((c) => PRIMARY.test(c)) ? 'press' : 'tap';
}

// ───────────────────────────── results ─────────────────────────────
/** outcome.js lands the rubber stamp this long (s) after a report opens; the report's sound lands with it. */
export const STAMP_AT = 0.23;

/** A payout worth the register: at least $500 and at least a tenth of what you had before it. */
export function bigPayout(payout, cashAfter = 0) {
  const p = Number(payout) || 0;
  const before = Math.max(0, (Number(cashAfter) || 0) - p);
  return p >= 500 && p >= before * 0.1;
}

/**
 * What an operation report plays: [{ name, at }] (at: seconds after it opens). A bust or a raid plays BUSTED and
 * nothing else; a botched job the sting; a clean one the register (or a few coins for a small payout), after a distant
 * shot when the job was violent; a promotion follows the payout.
 */
export function outcomeSounds(o, { violent = false, cash = 0, stamp = STAMP_AT } = {}) {
  if (!o) return [];
  const type = o.type || 'success';
  if (type === 'busted' || type === 'raid') return [{ name: 'busted', at: 0 }];
  const out = [];
  if (type === 'botched') {
    out.push({ name: 'sting', at: stamp });
  } else {
    let at = stamp;
    if (violent) {
      out.push({ name: 'shot', at: 0 });
      at = Math.max(stamp, 0.35);
    }
    out.push({ name: bigPayout(o.payout, cash) ? 'cash' : 'coins', at });
  }
  if (o.rankUp) out.push({ name: 'rankup', at: stamp + 0.8 });
  return out;
}

/** "+$1,234" → 1234, "+$1.2M" → 1200000 (shared/format.js formatMoney); null when the text is not a gain. */
export function moneyGain(text) {
  const m = /^\+\$([\d,]+(?:\.\d+)?)([KMBT]?)/.exec(String(text));
  if (!m) return null;
  const mult = { '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2]];
  return Number(m[1].replace(/,/g, '')) * mult;
}

/**
 * What a dialogue result plays when its effect chips appear (the effects of server/game/events.js): jail is BUSTED,
 * then a promotion, money coming in, and bad news (heat up, a crew member hurt or gone) the sting. One sound.
 */
export function effectsSound(effects, { cash = 0 } = {}) {
  const list = Array.isArray(effects) ? effects.map(String) : [];
  if (list.some((t) => /^Jail\b/.test(t))) return 'busted';
  if (list.some((t) => /^Promoted\b| racket open$/.test(t))) return 'rankup'; // a promotion, or Roxie's word (Vice)
  const gain = list.map(moneyGain).filter((n) => n > 0).reduce((s, n) => s + n, 0);
  if (gain) return bigPayout(gain, cash) ? 'cash' : 'coins';
  if (list.some((t) => /^Heat \+|is gone|laid up| left [A-Z]/.test(t))) return 'sting'; // … left Port Carmine
  return null;
}

// ───────────────────────────── the phone ─────────────────────────────
/** The phone app in a URL's hash: '' for the home screen, 'msgs' for #/phone/msgs/…, null off the phone. */
export function phoneApp(url) {
  const hash = String(url ?? '').split('#')[1] ?? '';
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] !== 'phone') return null;
  return parts[1] || '';
}

/** Moving inside the phone: 'open' into an app (or to another one), 'close' back to the home screen, else null. */
export function phoneTransition(fromUrl, toUrl) {
  const a = phoneApp(fromUrl);
  const b = phoneApp(toUrl);
  if (a === null || b === null || a === b) return null;
  return b ? 'open' : 'close';
}

/** A text lands: a ping while the phone is on screen, the vibration anywhere else. */
export const textSound = (hash) => (phoneApp(hash) !== null ? 'text' : 'buzz');

// ───────────────────────────── the typewriter ─────────────────────────────
/**
 * The typewriter's rate limit. A key sound every 2 or 3 characters at most and never closer than ~45-65 ms, so a line
 * typed at 75 characters a second clacks 15-20 times a second, not 75. feed(shown, text, now) is called as the text
 * grows (`now` in seconds) and returns null or { variant }: 0-3 a letter (never the same one twice running), 4-5
 * the space bar.
 */
export class TypingGate {
  constructor(rand = Math.random, { minGap = 0.045, jitter = 0.02 } = {}) {
    this.rand = rand;
    this.minGap = minGap;
    this.jitter = jitter;
    this.n = 0; // characters shown at the last key
    this.at = -Infinity; // time of the last key
    this.every = 2;
    this.gap = minGap;
    this.prev = -1;
    this.count = 0;
  }

  feed(shown, text, now) {
    if (shown - this.n < this.every || now - this.at < this.gap) return null;
    const ch = String(text ?? '')[shown - 1] ?? '';
    let variant;
    if (/\s/.test(ch)) {
      variant = this.rand() < 0.5 ? 4 : 5;
    } else {
      variant = Math.floor(this.rand() * 4) % 4;
      if (variant === this.prev) variant = (variant + 1) % 4;
    }
    this.prev = variant;
    this.n = shown;
    this.at = now;
    this.every = this.rand() < 0.5 ? 2 : 3;
    this.gap = this.minGap + this.rand() * this.jitter;
    this.count += 1;
    return { variant };
  }
}
