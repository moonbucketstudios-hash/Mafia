// HTTP layer: Express 5 app factory. Static files, the JSON API, auth, CSRF guard, rate limits, the per-player
// mutex + optimistic-lock retry loop, The Wire, The Ledger and the background sweep.
import express from 'express';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GAME, ROLE_ORDER } from '../shared/data.js';
import { rankForRespect, rankTitle, heatLevel, hideoutInfo, empireValue, TIME } from '../shared/formulas.js';
import { createStore, scoreColumns } from './store.js';
import { nameKey, nameSkeleton } from './identity.js';
import {
  SESSION_COOKIE, normalizeName, validateName, validatePassword, validateAvatar, hashPassword, verifyPassword,
  newSessionToken, hashToken, parseCookies, sessionCookie, clearSessionCookie, WindowLimiter, TokenBucket
} from './auth.js';
import * as engine from './game/engine.js';
import { GameError } from './game/engine.js';
import { buildView } from './game/view.js';
import { cryptoRandom } from './game/rng.js';
import { KIND_IDS, DEV_KIND_IDS } from './game/kinds/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = resolve(ROOT, 'public');
const SHARED_DIR = resolve(ROOT, 'shared');
const { MIN, HOUR } = TIME;
const DAY = 24 * HOUR;
/** Accounts with no action at all since sign-up are deleted after this many days (spam and bounced sign-ups). */
export const GHOST_ACCOUNT_DAYS = 7;

export const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'";

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code;
  }
}

/**
 * Express 'trust proxy' setting from TRUST_PROXY. Unset/false: the socket address is the client (direct
 * deployment; X-Forwarded-For is ignored so it cannot be spoofed). A number: that many proxies you control sit in
 * front. Anything else: a comma-separated list of trusted proxy addresses/subnets ('loopback, 10.0.0.0/8').
 */
export function parseTrustProxy(raw) {
  const v = String(raw ?? '').trim();
  if (!v || /^(false|no|off|0)$/i.test(v)) return false;
  if (/^\d+$/.test(v)) return Number(v);
  if (/^(true|yes|on)$/i.test(v)) return true;
  return v.split(',').map((x) => x.trim()).filter(Boolean);
}

// Hosting platforms whose apps are only reachable through the platform's own proxy (one hop). There, an unset
// TRUST_PROXY means 1; anywhere else it means "no proxy". An explicit TRUST_PROXY always wins.
const PROXIED_PLATFORMS = ['RENDER', 'RAILWAY_ENVIRONMENT', 'FLY_APP_NAME'];

/**
 * Runtime switches derived from the environment. Dev cheat endpoints need RL_DEV=1 AND a development NODE_ENV
 * (unset, development, dev or test; compared case-insensitively), and stay off on a public port (80/443) or with
 * a DATABASE_URL, which both mean a real deployment. `devBlocked` says why RL_DEV=1 was ignored.
 */
export function runtimeFlags(env = process.env) {
  const nodeEnv = String(env.NODE_ENV ?? '').trim().toLowerCase();
  const production = nodeEnv === 'production';
  let devBlocked = null;
  if (env.RL_DEV === '1') {
    const port = Number(env.PORT) || 3000;
    if (!['', 'development', 'dev', 'test'].includes(nodeEnv)) devBlocked = `NODE_ENV is "${env.NODE_ENV}"`;
    else if (port === 80 || port === 443) devBlocked = `PORT is ${port}`;
    else if (env.DATABASE_URL) devBlocked = 'DATABASE_URL is set';
  }
  const platform = PROXIED_PLATFORMS.find((k) => env[k]);
  const trustProxy = env.TRUST_PROXY === undefined && platform ? 1 : parseTrustProxy(env.TRUST_PROXY);
  return { production, dev: env.RL_DEV === '1' && !devBlocked, devBlocked, trustProxy };
}

// ───────────── play inputs (docs/plays/README.md) ─────────────
// A finish body's `inputs` is deep-copied through a whitelist before the engine sees it: only these keys (others are
// dropped), only finite numbers and these words as values, arrays of at most 300 items, containers nested at most 3
// deep. Anything else makes the inputs malformed (null), which the play framework grades as the worst grade rather
// than a 400, so a client cannot probe a round for free.
const INPUT_KEYS = new Set(['taps', 'holds', 'calls', 'stops', 'hits', 'pick', 'turns', 'digits', 'path', 'holdMs', 'j', 'd', 'i', 'w', 'n', 'at']);
const INPUT_WORDS = new Set(['in', 'out', 'L', 'U', 'R']);
export const INPUT_LIMITS = Object.freeze({ items: 300, depth: 3 });
const BAD = Symbol('bad');

/** The sanitized copy of a play's inputs: undefined when absent, null when malformed, else a clean object. */
export function sanitizePlayInputs(value) {
  if (value === undefined) return undefined;
  const copy = (v, depth) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : BAD;
    if (typeof v === 'string') return INPUT_WORDS.has(v) ? v : BAD;
    if (!v || typeof v !== 'object' || depth >= INPUT_LIMITS.depth) return BAD;
    if (Array.isArray(v)) {
      if (v.length > INPUT_LIMITS.items) return BAD;
      const out = [];
      for (const x of v) {
        const c = copy(x, depth + 1);
        if (c === BAD) return BAD;
        out.push(c);
      }
      return out;
    }
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (!INPUT_KEYS.has(k)) continue;
      const c = copy(x, depth + 1);
      if (c === BAD) return BAD;
      out[k] = c;
    }
    return out;
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const clean = copy(value, 0);
  return clean === BAD ? null : clean;
}

function clampInt(v, lo, hi, dflt) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
}

const LEADER_LINES = [
  '{name} now sits at the top of The Ledger. Every family in town just got quieter.',
  'New name at the head of the table: {name}. The old money is making phone calls.',
  '{name} takes the top line of The Ledger. Long may it last. It rarely does.'
];

/**
 * @param {object} opts
 * @param {object} opts.db            adapter from openDb()
 * @param {() => number} [opts.clock] ms clock (injectable for tests)
 * @param {() => number} [opts.rng]   [0,1) random source
 * @param {boolean} [opts.dev]        register /api/dev/* (default: runtimeFlags().dev)
 * @param {boolean} [opts.production] secure cookies + HSTS (default: NODE_ENV=production, any letter case)
 * @param {false|true|number|string[]} [opts.trustProxy] Express 'trust proxy' (default: TRUST_PROXY, else off)
 * @param {number} [opts.sessionDays] sliding session lifetime, default SESSION_DAYS or 30
 * @param {number} [opts.sessionMaxDays] absolute session lifetime however active, default SESSION_MAX_DAYS or 90
 * @param {number} [opts.maxSessions] sign-ins kept per player (older ones are revoked), default 5
 * @param {boolean} [opts.secureCookies] default: production (override with COOKIE_SECURE=0/1)
 * @param {object} [opts.limits] rate limits and caches: authPerMinute, registerPerHour, loginFailuresPerName,
 *   actionBurst, actionPerSecond, readBurst, readPerSecond, publicBurst, publicPerSecond, boardCacheMs,
 *   wireCacheMs, positionCacheMs, joinPostGapMs
 * @param {Pick<Console,'log'|'error'|'warn'>} [opts.logger]
 */
export function createApp({
  db,
  clock = Date.now,
  rng = cryptoRandom,
  production = runtimeFlags().production,
  dev = runtimeFlags().dev,
  trustProxy = runtimeFlags().trustProxy,
  sessionDays = Number(process.env.SESSION_DAYS) || 30,
  sessionMaxDays = Number(process.env.SESSION_MAX_DAYS) || 90,
  maxSessions = 5,
  // Secure cookies follow production; COOKIE_SECURE=0 allows plain-HTTP testing of a production build.
  secureCookies = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE !== '0' : production,
  limits = {},
  logger = console
} = {}) {
  if (!db) throw new Error('createApp needs a db');
  const store = createStore(db);
  const sessionMs = Math.round(sessionDays * DAY);
  const sessionMaxMs = Math.max(sessionMs, Math.round(sessionMaxDays * DAY));
  const authLimiter = new WindowLimiter({ limit: limits.authPerMinute ?? 10, windowMs: MIN, clock });
  // Sign-ups get their own, stricter budget: each new account (and its Wire line) counts; failed attempts only
  // count toward the per-minute auth limit, so a few taken names do not lock a household out for an hour.
  const registerLimiter = new WindowLimiter({ limit: limits.registerPerHour ?? (dev ? 200 : 8), windowMs: HOUR, clock });
  // Failed sign-ins per account name, whatever IP they come from (stops distributed password guessing).
  const loginFailLimiter = new WindowLimiter({ limit: limits.loginFailuresPerName ?? 5, windowMs: 15 * MIN, clock });
  const actionLimiter = new TokenBucket({ capacity: limits.actionBurst ?? 20, perSecond: limits.actionPerSecond ?? 10, clock });
  // GET /api/state ticks and saves, so it gets its own (generous) bucket.
  const readLimiter = new TokenBucket({ capacity: limits.readBurst ?? 40, perSecond: limits.readPerSecond ?? 10, clock });
  // Every other GET under /api (Ledger, Wire, dossiers, health), per player or per IP when signed out.
  const publicLimiter = new TokenBucket({ capacity: limits.publicBurst ?? 30, perSecond: limits.publicPerSecond ?? 5, clock });

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'weak');
  if (trustProxy) app.set('trust proxy', trustProxy);

  // ───────────── security headers ─────────────
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
    });
    if (production) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  });

  // Behind a proxy without TRUST_PROXY every visitor shares the proxy's address (and one rate-limit bucket).
  let warnedForwarded = !!trustProxy;
  app.use((req, res, next) => {
    if (!warnedForwarded && req.headers['x-forwarded-for']) {
      warnedForwarded = true;
      logger.warn('[red-ledger] requests carry X-Forwarded-For but TRUST_PROXY is not set, so rate limits see the proxy\'s address. If every request reaches the game through a proxy you control, set TRUST_PROXY (e.g. 1).');
    }
    next();
  });

  // ───────────── per-player mutex ─────────────
  const locks = new Map();
  function withLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    const run = prev.then(() => fn());
    const tail = run.then(() => {}, () => {});
    locks.set(key, tail);
    tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
    return run;
  }

  // ───────────── The Wire (with a short read cache) ─────────────
  const wireCacheMs = limits.wireCacheMs ?? 5000;
  let wireCache = null; // { at, rows } newest 100 items, already in API shape
  let wirePending = null;
  async function postWire(items, playerId, playerName, now) {
    if (!items?.length) return;
    await store.addWire(items, playerId, playerName, now);
    wireCache = null;
  }
  async function wireSnapshot(now) {
    if (wireCache && now - wireCache.at < wireCacheMs) return wireCache.rows;
    if (!wirePending) {
      wirePending = store.listWire(100).then((rows) => {
        const shaped = rows.map((r) => ({ id: r.id, t: r.created_at, kind: r.kind, text: r.text, playerId: r.player_id, playerName: r.player_name }));
        if (wireCacheMs > 0) wireCache = { at: now, rows: shaped };
        return shaped;
      }).finally(() => { wirePending = null; });
    }
    return wirePending;
  }

  // Sign-up news: at most one named "new face" line per joinPostGapMs; the rest are summed up later, nameless.
  const joinGapMs = limits.joinPostGapMs ?? 2 * MIN;
  let lastJoinPostAt = -Infinity;
  let quietJoins = 0;
  function throttleJoins(posts, now) {
    return posts.filter((p) => {
      if (p.kind !== 'join') return true;
      if (now - lastJoinPostAt >= joinGapMs) {
        lastJoinPostAt = now;
        return true;
      }
      quietJoins += 1;
      return false;
    });
  }
  async function flushQuietJoins(now) {
    if (!quietJoins || now - lastJoinPostAt < joinGapMs) return;
    const n = quietJoins;
    quietJoins = 0;
    lastJoinPostAt = now;
    const text = n === 1
      ? `One more new face stepped off the night bus into ${GAME.city}. Nobody caught the name.`
      : `${n} more new faces stepped off the night bus into ${GAME.city}. Nobody caught their names.`;
    await postWire([{ kind: 'join', text }], null, null, now);
  }

  // ───────────── The Ledger (with a short read cache) ─────────────
  const boardCacheMs = limits.boardCacheMs ?? 5000;
  let boardCache = null; // { at, rows: top 200 in API shape (without isYou), total }
  let boardPending = null;
  async function boardSnapshot(now) {
    if (boardCache && now - boardCache.at < boardCacheMs) return boardCache;
    if (!boardPending) {
      boardPending = Promise.all([store.leaderboard(200), store.countPlayers()]).then(([rows, total]) => {
        const snap = {
          at: now,
          total,
          rows: rows.map((r, i) => ({
            position: i + 1,
            playerId: r.id,
            name: r.name,
            rankIndex: r.rank_index,
            rankTitle: rankTitle(r.rank_index),
            score: r.score,
            cash: r.cash,
            crew: r.crew_count,
            avatar: safeJson(r.avatar, { seed: 0, gender: 'm' })
          }))
        };
        if (boardCacheMs > 0) boardCache = snap;
        return snap;
      }).finally(() => { boardPending = null; });
    }
    return boardPending;
  }

  // ───────────── The Ledger #1 watch ─────────────
  // The current #1 is kept in memory: a save can only change who leads if it belongs to the leader or reaches the
  // leader's score, so most actions skip the query. The sweep re-reads it unconditionally (other instances).
  let leader; // undefined until loaded; null when nobody has registered yet; else { id, score }
  const leaderPostedAt = new Map();
  const leaderReady = store.topPlayer().then((t) => { leader = t ? { id: t.id, score: t.score } : null; }, () => { leader = null; });
  async function checkLeader(now, saved = null) {
    await leaderReady;
    if (saved && leader && saved.id !== leader.id && saved.score < leader.score) return;
    const top = await store.topPlayer();
    if (!top) return;
    const prev = leader;
    leader = { id: top.id, score: top.score };
    if (prev && top.id === prev.id) return;
    boardCache = null;
    if (!prev || top.score <= GAME.startCash) return;
    if (now - (leaderPostedAt.get(top.id) || -Infinity) < 30 * MIN) return;
    leaderPostedAt.set(top.id, now);
    const text = LEADER_LINES[Math.floor(rng() * LEADER_LINES.length) % LEADER_LINES.length].replace('{name}', top.name);
    await postWire([{ kind: 'leader', text }], top.id, top.name, now);
  }

  // Leaderboard position per player. Actions always compute it exactly (and store it); /api/state polls (every
  // ~10 s per open tab) reuse it for positionCacheMs, since an exact rank is a COUNT over everyone above you.
  const positionCacheMs = limits.positionCacheMs ?? 30_000;
  const positions = new Map(); // playerId → { at, position }
  async function positionFor(row, score, now, maxAgeMs = 0) {
    const hit = positions.get(row.id);
    if (hit && maxAgeMs > 0 && now - hit.at < maxAgeMs) return hit.position;
    const position = await store.positionOf({ id: row.id, created_at: row.created_at, score });
    positions.set(row.id, { at: now, position });
    return position;
  }

  /**
   * Loads a player, applies fn(state, now) → { state, result, posts }, saves with optimistic locking (retrying
   * on version conflicts), persists Wire posts, and returns { view, result }. positionMaxAgeMs > 0 lets a read
   * reuse a recent leaderboard position.
   */
  async function mutatePlayer(playerId, fn, { view = true, leader: watchLeader = true, positionMaxAgeMs = 0 } = {}) {
    return withLock(playerId, async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await store.getPlayer(playerId);
        if (!row) throw new HttpError(401, 'Not signed in.', 'auth');
        const now = clock();
        const out = fn(JSON.parse(row.state), now);
        const saved = await store.savePlayer(row.id, row.version, out.state);
        if (!saved) continue;
        if (out.posts?.length) await postWire(out.posts, row.id, row.name, now);
        const cols = scoreColumns(out.state);
        if (watchLeader) await checkLeader(now, { id: row.id, score: cols.score });
        if (!view) return { state: out.state, result: out.result };
        const position = await positionFor(row, cols.score, now, positionMaxAgeMs);
        return { view: buildView(out.state, now, { position }), result: out.result };
      }
      throw new HttpError(503, 'The city is busy right now. Try again.', 'busy');
    });
  }

  // ───────────── API ─────────────
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // CSRF guard: every state-changing request must carry the custom header (cannot be sent cross-site without CORS).
  api.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.get('X-Requested-With') !== 'RedLedger') {
      return res.status(403).json({ ok: false, error: 'Request blocked. Reload the page and try again.', code: 'csrf' });
    }
    next();
  });
  // The client never compresses request bodies: refusing Content-Encoding also rules out decompression bombs.
  api.use(express.json({ limit: '10kb', inflate: false }));

  // Session lookup (optional auth for public endpoints, required for game endpoints).
  api.use(async (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token || token.length > 200) return next();
    const now = clock();
    const tokenHash = hashToken(token);
    const sess = await store.getSession(tokenHash, now, now - sessionMaxMs);
    if (!sess) return next();
    req.playerId = sess.player_id;
    req.sessionHash = tokenHash;
    // Sliding expiry: renew when less than half of the lifetime is left, but never past the absolute limit.
    if (sess.expires_at - now < sessionMs / 2) {
      const expires = Math.min(now + sessionMs, Number(sess.created_at) + sessionMaxMs);
      if (expires > sess.expires_at) {
        await store.extendSession(tokenHash, expires);
        res.append('Set-Cookie', sessionCookie(token, { maxAgeSeconds: (expires - now) / 1000, secure: secureCookies }));
      }
    }
    next();
  });

  // Public reads (everything but /state, which has its own bucket) are throttled per player, or per IP.
  api.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path === '/state') return next();
    if (!publicLimiter.take(req.playerId ? `p:${req.playerId}` : `ip:${req.ip || 'unknown'}`)) {
      return res.status(429).json({ ok: false, error: 'Slow down.', code: 'rate' });
    }
    next();
  });

  const requireAuth = (req, res, next) => {
    if (!req.playerId) return res.status(401).json({ ok: false, error: 'Not signed in.', code: 'auth' });
    next();
  };
  const authRateLimit = (req, res, next) => {
    if (!authLimiter.hit(req.ip || 'unknown')) return res.status(429).json({ ok: false, error: 'Slow down.', code: 'rate' });
    next();
  };
  const registerRateLimit = (req, res, next) => {
    if (registerLimiter.count(req.ip || 'unknown') >= registerLimiter.limit) {
      return res.status(429).json({ ok: false, error: 'Too many new names from here. Try again later.', code: 'rate' });
    }
    next();
  };
  const actionRateLimit = (req, res, next) => {
    if (!actionLimiter.take(req.playerId)) return res.status(429).json({ ok: false, error: 'Slow down.', code: 'rate' });
    next();
  };
  const body = (req) => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

  /** New sign-in. Only the newest `maxSessions` sign-ins of a player stay valid; older ones are revoked. */
  async function startSession(res, playerId) {
    const now = clock();
    const { token, hash } = newSessionToken();
    await store.createSession(hash, playerId, now, now + sessionMs);
    await store.trimSessions(playerId, hash, maxSessions);
    res.append('Set-Cookie', sessionCookie(token, { maxAgeSeconds: sessionMs / 1000, secure: secureCookies }));
  }

  api.get('/health', async (req, res) => {
    await db.get('SELECT 1 AS ok');
    res.json({ ok: true });
  });

  const NAME_TAKEN = 'That name is already taken in Port Carmine.';
  api.post('/auth/register', authRateLimit, registerRateLimit, async (req, res) => {
    const b = body(req);
    const name = normalizeName(b.name);
    const problem = validateName(name) || validatePassword(b.password) || validateAvatar(b.avatar);
    if (problem) throw new HttpError(400, problem, 'invalid');
    const nameInUse = async () => {
      if (await store.getPlayerByName(name)) throw new HttpError(409, NAME_TAKEN, 'name_taken');
      if (await store.getPlayerBySkeleton(name)) {
        throw new HttpError(409, 'Somebody in Port Carmine already goes by a name that looks just like that.', 'name_taken');
      }
    };
    await nameInUse(); // cheap answer before the expensive hash
    const passHash = await hashPassword(b.password);
    // Serialized per look-alike key so two sign-ups of "Alice" and "Аlice" cannot both pass the check.
    const { id, now, posts } = await withLock(`register:${nameSkeleton(name)}`, async () => {
      await nameInUse();
      const now = clock();
      const id = randomBytes(9).toString('base64url');
      const avatar = { seed: b.avatar.seed, gender: b.avatar.gender };
      const { state, posts } = engine.createPlayerState({ name, avatar, now, rng });
      try {
        await store.createPlayer({ id, name, passHash, avatar, state, now });
      } catch (e) {
        if (/unique|23505/i.test(`${e.code} ${e.message}`)) throw new HttpError(409, NAME_TAKEN, 'name_taken');
        throw e;
      }
      return { id, now, posts };
    });
    registerLimiter.hit(req.ip || 'unknown');
    boardCache = null;
    await postWire(throttleJoins(posts, now), id, name, now);
    await startSession(res, id);
    res.json({ ok: true, me: { playerId: id, name } });
  });

  api.post('/auth/login', authRateLimit, async (req, res) => {
    const b = body(req);
    const name = normalizeName(b.name);
    const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
    // Per-name failure budget (same answer whether or not the name exists, so it reveals nothing).
    const failKey = name ? nameKey(name).slice(0, 64) : '';
    if (failKey && loginFailLimiter.count(failKey) >= loginFailLimiter.limit) {
      const mins = Math.max(1, Math.ceil(loginFailLimiter.retryAfter(failKey) / MIN));
      throw new HttpError(429, `Too many wrong passwords for that name. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`, 'rate');
    }
    const row = name ? await store.getPlayerByName(name) : null;
    const ok = await verifyPassword(password, row?.pass_hash);
    if (!row || !ok) {
      if (failKey) loginFailLimiter.hit(failKey);
      throw new HttpError(401, 'Wrong name or password.', 'credentials');
    }
    loginFailLimiter.clear(failKey);
    await startSession(res, row.id);
    res.json({ ok: true, me: { playerId: row.id, name: row.name } });
  });

  api.post('/auth/logout', async (req, res) => {
    if (req.sessionHash) await store.deleteSession(req.sessionHash);
    res.append('Set-Cookie', clearSessionCookie({ secure: secureCookies }));
    res.json({ ok: true });
  });

  /** Signs the player out on every device (e.g. after using a shared computer). */
  api.post('/auth/logout-all', requireAuth, async (req, res) => {
    await store.deletePlayerSessions(req.playerId);
    res.append('Set-Cookie', clearSessionCookie({ secure: secureCookies }));
    res.json({ ok: true });
  });

  api.get('/me', requireAuth, async (req, res) => {
    const row = await store.getPlayer(req.playerId);
    if (!row) throw new HttpError(401, 'Not signed in.', 'auth');
    res.json({ ok: true, me: { playerId: row.id, name: row.name } });
  });

  const readRateLimit = (req, res, next) => {
    if (!readLimiter.take(req.playerId)) return res.status(429).json({ ok: false, error: 'Slow down.', code: 'rate' });
    next();
  };

  // The poll is the only request that says the player is here (present: true): play kinds spawn offers, such as street
  // tips, only then. The sweep and every action tick without it.
  api.get('/state', requireAuth, readRateLimit, async (req, res) => {
    const { view } = await mutatePlayer(req.playerId, (state, now) => engine.tick(state, now, rng, { present: true }), { positionMaxAgeMs: positionCacheMs });
    res.json({ ok: true, view });
  });

  /** Registers a POST game action that maps the JSON body to engine params. */
  function action(path, fn, params = () => ({})) {
    api.post(path, requireAuth, actionRateLimit, async (req, res) => {
      const p = params(body(req));
      const { view, result } = await mutatePlayer(req.playerId, (state, now) => fn(state, now, rng, p));
      res.json(result ? { ok: true, view, result } : { ok: true, view });
    });
  }
  const str = (v) => (typeof v === 'string' ? v : undefined);
  action('/ops/start', engine.startOp, (b) => ({ opId: str(b.opId), crewIds: b.crewIds ?? [] }));
  action('/ops/collect', engine.collectOp, (b) => ({ runId: str(b.runId) }));
  // Optional racket filter: the Street and the phone's Jobs app each collect only their own runs.
  action('/ops/collect-all', engine.collectAll, (b) => ({
    cats: Array.isArray(b.cats) ? b.cats.filter((c) => typeof c === 'string').slice(0, 6) : undefined
  }));
  action('/crew/hire', engine.hireCrew, (b) => ({ candidateId: str(b.candidateId) }));
  action('/crew/reroll', engine.rerollRecruits);
  action('/crew/fire', engine.fireCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/crew/train', engine.trainCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/crew/bonus', engine.bonusCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/fronts/buy', engine.buyFront, (b) => ({ frontId: str(b.frontId) }));
  action('/fronts/upgrade', engine.upgradeFront, (b) => ({ frontId: str(b.frontId) }));
  action('/hideout/upgrade', engine.upgradeHideout, (b) => ({ level: Number.isSafeInteger(b.level) ? b.level : undefined }));
  action('/upgrades/buy', engine.buyUpgrade, (b) => ({ upgradeId: str(b.upgradeId), level: Number.isSafeInteger(b.level) ? b.level : undefined }));
  action('/payroll/hire', engine.hirePayroll, (b) => ({ payrollId: str(b.payrollId) }));
  action('/payroll/drop', engine.dropPayroll, (b) => ({ payrollId: str(b.payrollId) }));
  action('/heat/laylow', engine.layLow, (b) => ({ on: b.on }));
  action('/heat/bribe', engine.bribe);
  action('/jail/bail', engine.postBail);
  action('/events/choose', engine.chooseEvent, (b) => ({ optionId: str(b.optionId) }));
  action('/roxie/visit', engine.visitRoxie);
  action('/tutorial/done', engine.tutorialDone);
  // The burner's memory (booted, which texts arrived and which were read), shared by every device of this boss.
  action('/phone/sync', engine.syncPhone, (b) => ({
    booted: Number.isSafeInteger(b.booted) ? b.booted : undefined,
    got: b.got && typeof b.got === 'object' && !Array.isArray(b.got) ? b.got : undefined,
    read: Array.isArray(b.read) ? b.read.filter((id) => typeof id === 'string') : undefined
  }));
  // Plays (docs/plays/README.md). The kind comes from an enum (the dev-only drill only in dev mode, where the engine is
  // told so too); ids and refs are short strings; reduced (the reduced-motion pace) is true or nothing; inputs go
  // through the whitelist above. Same rate limit as every action.
  const playKinds = new Set(dev ? [...KIND_IDS, ...DEV_KIND_IDS] : KIND_IDS);
  const playKind = (v) => (typeof v === 'string' && playKinds.has(v) ? v : undefined);
  const shortStr = (v) => (typeof v === 'string' && v.length <= 40 ? v : undefined);
  action('/play/start', engine.startPlay, (b) => ({ kind: playKind(b.kind), ref: shortStr(b.ref), reduced: b.reduced === true, dev }));
  action('/play/finish', engine.finishPlay, (b) => ({ id: shortStr(b.id), inputs: sanitizePlayInputs(b.inputs) }));
  action('/play/forfeit', engine.forfeitPlay, (b) => ({ id: shortStr(b.id) }));
  action('/play/next', engine.nextPlay, (b) => ({ id: shortStr(b.id), choice: b.choice === 'walk' || b.choice === 'again' ? b.choice : undefined }));
  action('/play/pass', engine.passPlay, (b) => ({ kind: playKind(b.kind), ref: shortStr(b.ref), dev }));

  if (dev) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    action('/dev/grant', engine.devGrant, (b) => ({ cash: num(b.cash), clean: num(b.clean), respect: num(b.respect), heat: num(b.heat) }));
    action('/dev/finish', engine.devFinish);
    action('/dev/event', engine.devEvent, (b) => ({ eventId: str(b.eventId) }));
    action('/dev/jail', engine.devJail, (b) => ({ seconds: num(b.seconds) }));
    action('/dev/bust', engine.devBust); // The Getaway's QA (docs/plays/chase.md): the next collect is a bust
    action('/dev/tip', engine.devTip, (b) => ({ kind: str(b.kind), fuseS: num(b.fuseS) }));
  }

  api.get('/leaderboard', async (req, res) => {
    const limit = clampInt(req.query.limit, 1, 200, 100);
    const board = await boardSnapshot(clock());
    let you = null;
    if (req.playerId) {
      const me = await store.getPlayer(req.playerId);
      if (me) you = { position: await positionFor(me, me.score, clock()), score: me.score };
    }
    res.json({
      ok: true,
      rows: board.rows.slice(0, limit).map((r) => ({ ...r, isYou: r.playerId === req.playerId })),
      you,
      total: board.total
    });
  });

  api.get('/wire', async (req, res) => {
    const limit = clampInt(req.query.limit, 1, 100, 40);
    const items = await wireSnapshot(clock());
    res.json({ ok: true, items: items.slice(0, limit) });
  });

  api.get('/players/:id', async (req, res) => {
    const id = String(req.params.id || '');
    const row = id.length <= 64 ? await store.getPlayer(id) : null;
    if (!row) throw new HttpError(404, 'Nobody by that name in this city.', 'not_found');
    const state = JSON.parse(row.state);
    const ev = empireValue(state);
    const rank = rankForRespect(state.respect || 0);
    const crewByRole = {};
    for (const role of ROLE_ORDER) {
      const n = (state.crew || []).filter((m) => m.role === role).length;
      if (n) crewByRole[role] = n;
    }
    const h = hideoutInfo(state.hideout || 1);
    res.json({
      ok: true,
      profile: {
        playerId: row.id,
        name: row.name,
        avatar: safeJson(row.avatar, state.avatar),
        rankIndex: rank.index,
        rankTitle: rank.title,
        score: ev.total,
        breakdown: { cash: Math.round(ev.cash), crew: ev.crew, fronts: ev.fronts, property: ev.property, crewMult: ev.crewMult },
        crewCount: (state.crew || []).length,
        crewByRole,
        fronts: Object.entries(state.fronts || {}).filter(([, f]) => f.level > 0).map(([fid, f]) => ({ id: fid, level: f.level })),
        hideout: { level: h.level, name: h.name, icon: h.icon, crewCap: h.crewCap, opSlots: h.opSlots },
        heatLevel: heatLevel(state.heat || 0),
        stats: {
          opsSuccess: state.stats?.opsSuccess || 0,
          busts: state.stats?.busts || 0,
          earned: state.stats?.earned || 0,
          raids: state.stats?.raids || 0
        },
        joinedAt: row.created_at,
        lastActive: row.last_active,
        position: await store.positionOf(row)
      }
    });
  });

  api.use((req, res) => res.status(404).json({ ok: false, error: 'Not found.', code: 'not_found' }));
  app.use('/api', api);

  // ───────────── static files ─────────────
  const staticHeaders = (res, filePath) => {
    const ext = extname(filePath).toLowerCase();
    if (ext === '.woff2' || ext === '.woff') res.set('Cache-Control', 'public, max-age=31536000, immutable');
    else if (['.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico'].includes(ext)) res.set('Cache-Control', 'public, max-age=86400');
    // The background music (3 MB): cached for a week. express.static answers Range requests (206) for streaming.
    else if (ext === '.mp3') res.set('Cache-Control', 'public, max-age=604800');
    else res.set('Cache-Control', 'no-cache');
  };
  // Developer preview pages (public/dev) exist only for local work: outside dev mode they are not served.
  if (!dev) app.use('/dev', (req, res) => res.status(404).type('text/plain').send('Not found'));
  app.use('/shared', express.static(SHARED_DIR, { index: false, setHeaders: staticHeaders }));
  app.use(express.static(PUBLIC_DIR, { index: 'index.html', setHeaders: staticHeaders }));

  // SPA fallback: extension-less GETs outside /api get the app shell (routing is hash based anyway).
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || extname(req.path)) return next();
    const index = resolve(PUBLIC_DIR, 'index.html');
    if (!existsSync(index)) return next();
    res.set('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
  app.use((req, res) => res.status(404).type('text/plain').send('Not found'));

  // ───────────── errors ─────────────
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return;
    if (err instanceof GameError || err instanceof HttpError) {
      return res.status(err.status).json({ ok: false, error: err.message, ...(err.code ? { code: err.code } : {}) });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Malformed request.', code: 'bad_json' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'Request too large.', code: 'too_large' });
    if (err?.status === 404 || err?.statusCode === 404) return res.status(404).type('text/plain').send('Not found');
    // Anything else the client caused (bad URL encoding, unsupported Content-Encoding or charset, aborted upload…)
    // is answered plainly and not logged: those are not our bugs, and logging them would let anyone flood the logs.
    const clientStatus = Number(err?.status ?? err?.statusCode);
    if (clientStatus >= 400 && clientStatus < 500) {
      const message = clientStatus === 415 ? 'Unsupported request format.' : 'Malformed request.';
      if (req.path.startsWith('/api')) return res.status(clientStatus).json({ ok: false, error: message, code: 'bad_request' });
      return res.status(clientStatus).type('text/plain').send(message);
    }
    logger.error('[api] unhandled error:', err);
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    if (req.path.startsWith('/api')) return res.status(status).json({ ok: false, error: 'Something went wrong on our end.', code: 'server' });
    res.status(status).type('text/plain').send('Server error');
  });

  // ───────────── background sweep ─────────────
  /**
   * Ticks players with unaccrued passive income so The Ledger stays current; re-reads the #1 spot; posts the
   * summed-up sign-up line; cleans old sessions, Wire items and (hourly) accounts that never played.
   */
  let lastGhostPrune = -Infinity;
  async function sweep({ batch = 200 } = {}) {
    const now = clock();
    const rows = await store.stalePlayers(now, GAME.offlineCapHours * HOUR, 4 * MIN, batch);
    let ticked = 0;
    for (const { id } of rows) {
      try {
        await mutatePlayer(id, (state, n) => engine.tick(state, n, rng), { view: false, leader: false });
        ticked += 1;
      } catch (e) {
        logger.error(`[sweep] player ${id}:`, e?.message || e);
      }
    }
    await checkLeader(now);
    await flushQuietJoins(now);
    let ghosts = 0;
    if (now - lastGhostPrune >= HOUR) {
      lastGhostPrune = now;
      ghosts = await store.pruneGhosts(now - GHOST_ACCOUNT_DAYS * DAY, GAME.startCash);
      if (ghosts) {
        boardCache = null;
        wireCache = null;
      }
    }
    await store.deleteExpiredSessions(now, now - sessionMaxMs);
    await store.pruneWire(1000);
    authLimiter.prune();
    registerLimiter.prune();
    loginFailLimiter.prune();
    actionLimiter.prune();
    readLimiter.prune();
    publicLimiter.prune();
    for (const [id, p] of positions) if (now - p.at >= positionCacheMs) positions.delete(id);
    return { ticked, ghosts };
  }

  app.locals.sweep = sweep;
  app.locals.store = store;
  app.locals.dev = dev;
  app.locals.idle = async () => {
    await Promise.all([...locks.values()]);
  };
  return app;
}

function safeJson(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}
