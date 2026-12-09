// Authentication helpers: password hashing (scrypt), session tokens, cookies, input validation, rate limits.
import { scrypt as scryptCb, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { singleScript, isReservedName } from './identity.js';

const scrypt = promisify(scryptCb);

export const SESSION_COOKIE = 'rl_session';
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

// ───────────────────────────── validation ─────────────────────────────

/** Trims, collapses inner whitespace and NFC-normalizes a display name. */
export function normalizeName(raw) {
  return String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
}

/** null when valid, else a human-readable reason. Expects an already normalized name. */
export function validateName(name) {
  if (typeof name !== 'string' || !name) return 'Pick a name.';
  const len = [...name].length;
  if (len < 3) return 'Names need at least 3 characters.';
  if (len > 20) return 'Names can be at most 20 characters.';
  // Invisible "letters" (Hangul fillers and other default-ignorable code points) render as blank space.
  if (/\p{Default_Ignorable_Code_Point}/u.test(name)) return "Names may only use letters, digits, spaces and . ' _ -";
  if (!/^[\p{L}\p{Nd} .'_-]+$/u.test(name)) return "Names may only use letters, digits, spaces and . ' _ -";
  if (!/\p{L}/u.test(name)) return 'Names need at least one letter.';
  if (!singleScript(name)) return 'Write your name in one alphabet (no mixing, no symbols dressed up as letters).';
  if (isReservedName(name)) return 'That name belongs to one of the city\'s regulars. Pick your own.';
  return null;
}

export function validatePassword(pw) {
  if (typeof pw !== 'string') return 'Pick a password.';
  if (pw.length < 6) return 'Passwords need at least 6 characters.';
  if (pw.length > 100) return 'Passwords can be at most 100 characters.';
  return null;
}

export function validateAvatar(a) {
  if (!a || typeof a !== 'object') return 'Pick a face.';
  if (!Number.isInteger(a.seed) || a.seed < 0 || a.seed > 2147483647) return 'Invalid portrait.';
  if (a.gender !== 'm' && a.gender !== 'f') return 'Invalid portrait.';
  return null;
}

// ───────────────────────────── passwords ─────────────────────────────

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const { N, r, p, keylen } = SCRYPT;
  const hash = await scrypt(password.normalize('NFC'), salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    // Burn comparable time so unknown names are not distinguishable by timing.
    await hashPassword(String(password || 'x'));
    return false;
  }
  const [, N, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = await scrypt(String(password).normalize('NFC'), Buffer.from(saltB64, 'base64url'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ───────────────────────────── sessions & cookies ─────────────────────────────

export function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

/** 32 random bytes, base64url. Only the SHA-256 hash is stored server-side. */
export function newSessionToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || Object.hasOwn(out, k)) continue;
    let v = part.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

export function sessionCookie(token, { maxAgeSeconds, secure }) {
  const parts = [`${SESSION_COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.floor(maxAgeSeconds)}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie({ secure }) {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

// ───────────────────────────── rate limiting (in memory) ─────────────────────────────

/** Fixed-window counter: at most `limit` hits per `windowMs` per key. */
export class WindowLimiter {
  constructor({ limit, windowMs, clock = Date.now }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.clock = clock;
    this.hits = new Map();
  }
  /** Records a hit; returns true if allowed. */
  hit(key) {
    const now = this.clock();
    let e = this.hits.get(key);
    if (!e || now - e.start >= this.windowMs) {
      e = { start: now, n: 0 };
      this.hits.set(key, e);
    }
    e.n += 1;
    return e.n <= this.limit;
  }
  /** Hits recorded for `key` in the current window (does not record one). */
  count(key) {
    const e = this.hits.get(key);
    return e && this.clock() - e.start < this.windowMs ? e.n : 0;
  }
  /** Milliseconds until the window for `key` resets (0 if it is not limited). */
  retryAfter(key) {
    const e = this.hits.get(key);
    return e && e.n >= this.limit ? Math.max(0, e.start + this.windowMs - this.clock()) : 0;
  }
  clear(key) {
    this.hits.delete(key);
  }
  prune() {
    const now = this.clock();
    for (const [k, e] of this.hits) if (now - e.start >= this.windowMs) this.hits.delete(k);
  }
}

/** Token bucket: bursts of `capacity`, refilled at `perSecond`. */
export class TokenBucket {
  constructor({ capacity, perSecond, clock = Date.now }) {
    this.capacity = capacity;
    this.perSecond = perSecond;
    this.clock = clock;
    this.buckets = new Map();
  }
  take(key) {
    const now = this.clock();
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, t: now };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + (Math.max(0, now - b.t) / 1000) * this.perSecond);
    b.t = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
  prune() {
    const now = this.clock();
    for (const [k, b] of this.buckets) {
      if (b.tokens + ((now - b.t) / 1000) * this.perSecond >= this.capacity) this.buckets.delete(k);
    }
  }
}
