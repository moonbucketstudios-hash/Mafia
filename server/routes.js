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
import {
  SESSION_COOKIE, normalizeName, validateName, validatePassword, validateAvatar, hashPassword, verifyPassword,
  newSessionToken, hashToken, parseCookies, sessionCookie, clearSessionCookie, WindowLimiter, TokenBucket
} from './auth.js';
import * as engine from './game/engine.js';
import { GameError } from './game/engine.js';
import { buildView } from './game/view.js';
import { cryptoRandom } from './game/rng.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = resolve(ROOT, 'public');
const SHARED_DIR = resolve(ROOT, 'shared');
const { MIN, HOUR } = TIME;
const DAY = 24 * HOUR;

export const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'";

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    if (code) this.code = code;
  }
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
 * @param {boolean} [opts.dev]        register /api/dev/* (default: RL_DEV=1 and not production)
 * @param {boolean} [opts.production] secure cookies, trust proxy (default: NODE_ENV=production)
 * @param {number} [opts.sessionDays] default SESSION_DAYS or 30
 * @param {boolean} [opts.secureCookies] default: production (override with COOKIE_SECURE=0/1)
 * @param {{ authPerMinute?: number, actionBurst?: number, actionPerSecond?: number }} [opts.limits]
 * @param {Pick<Console,'log'|'error'|'warn'>} [opts.logger]
 */
export function createApp({
  db,
  clock = Date.now,
  rng = cryptoRandom,
  production = process.env.NODE_ENV === 'production',
  dev = process.env.RL_DEV === '1' && process.env.NODE_ENV !== 'production',
  sessionDays = Number(process.env.SESSION_DAYS) || 30,
  // Secure cookies follow production; COOKIE_SECURE=0 allows plain-HTTP testing of a production build.
  secureCookies = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE !== '0' : production,
  limits = {},
  logger = console
} = {}) {
  if (!db) throw new Error('createApp needs a db');
  const store = createStore(db);
  const sessionMs = sessionDays * DAY;
  const authLimiter = new WindowLimiter({ limit: limits.authPerMinute ?? 10, windowMs: MIN, clock });
  const actionLimiter = new TokenBucket({ capacity: limits.actionBurst ?? 20, perSecond: limits.actionPerSecond ?? 10, clock });
  // GET /api/state ticks and saves, so it gets its own (generous) bucket.
  const readLimiter = new TokenBucket({ capacity: limits.readBurst ?? 40, perSecond: limits.readPerSecond ?? 10, clock });

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'weak');
  if (production) app.set('trust proxy', 1);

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

  // ───────────── The Ledger #1 watch ─────────────
  let leaderId;
  const leaderPostedAt = new Map();
  const leaderReady = store.topPlayer().then((t) => { leaderId = t ? t.id : null; }, () => { leaderId = null; });
  async function checkLeader(now) {
    await leaderReady;
    const top = await store.topPlayer();
    if (!top || top.id === leaderId) return;
    const hadLeader = leaderId !== null && leaderId !== undefined;
    leaderId = top.id;
    if (!hadLeader || top.score <= GAME.startCash) return;
    if (now - (leaderPostedAt.get(top.id) || -Infinity) < 30 * MIN) return;
    leaderPostedAt.set(top.id, now);
    const text = LEADER_LINES[Math.floor(rng() * LEADER_LINES.length) % LEADER_LINES.length].replace('{name}', top.name);
    await store.addWire([{ kind: 'leader', text }], top.id, top.name, now);
  }

  /**
   * Loads a player, applies fn(state, now) → { state, result, posts }, saves with optimistic locking (retrying
   * on version conflicts), persists Wire posts, and returns { view, result }.
   */
  async function mutatePlayer(playerId, fn, { view = true, leader = true } = {}) {
    return withLock(playerId, async () => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await store.getPlayer(playerId);
        if (!row) throw new HttpError(401, 'Not signed in.', 'auth');
        const now = clock();
        const out = fn(JSON.parse(row.state), now);
        const saved = await store.savePlayer(row.id, row.version, out.state);
        if (!saved) continue;
        if (out.posts?.length) await store.addWire(out.posts, row.id, row.name, now);
        if (leader) await checkLeader(now);
        if (!view) return { state: out.state, result: out.result };
        const cols = scoreColumns(out.state);
        const position = await store.positionOf({ id: row.id, created_at: row.created_at, score: cols.score });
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
  api.use(express.json({ limit: '10kb' }));

  // Session lookup (optional auth for public endpoints, required for game endpoints).
  api.use(async (req, res, next) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token || token.length > 200) return next();
    const now = clock();
    const tokenHash = hashToken(token);
    const sess = await store.getSession(tokenHash, now);
    if (!sess) return next();
    req.playerId = sess.player_id;
    req.sessionHash = tokenHash;
    // Sliding expiry: renew when less than half of the lifetime is left.
    if (sess.expires_at - now < sessionMs / 2) {
      await store.extendSession(tokenHash, now + sessionMs);
      res.append('Set-Cookie', sessionCookie(token, { maxAgeSeconds: sessionMs / 1000, secure: secureCookies }));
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
  const actionRateLimit = (req, res, next) => {
    if (!actionLimiter.take(req.playerId)) return res.status(429).json({ ok: false, error: 'Slow down.', code: 'rate' });
    next();
  };
  const body = (req) => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});

  async function startSession(res, playerId) {
    const now = clock();
    const { token, hash } = newSessionToken();
    await store.createSession(hash, playerId, now, now + sessionMs);
    res.append('Set-Cookie', sessionCookie(token, { maxAgeSeconds: sessionMs / 1000, secure: secureCookies }));
  }

  api.get('/health', async (req, res) => {
    await db.get('SELECT 1 AS ok');
    res.json({ ok: true });
  });

  api.post('/auth/register', authRateLimit, async (req, res) => {
    const b = body(req);
    const name = normalizeName(b.name);
    const problem = validateName(name) || validatePassword(b.password) || validateAvatar(b.avatar);
    if (problem) throw new HttpError(400, problem, 'invalid');
    if (await store.getPlayerByName(name)) throw new HttpError(409, 'That name is already taken in Port Carmine.', 'name_taken');
    const passHash = await hashPassword(b.password);
    const now = clock();
    const id = randomBytes(9).toString('base64url');
    const avatar = { seed: b.avatar.seed, gender: b.avatar.gender };
    const { state, posts } = engine.createPlayerState({ name, avatar, now, rng });
    try {
      await store.createPlayer({ id, name, passHash, avatar, state, now });
    } catch (e) {
      if (/unique|23505/i.test(`${e.code} ${e.message}`)) throw new HttpError(409, 'That name is already taken in Port Carmine.', 'name_taken');
      throw e;
    }
    await store.addWire(posts, id, name, now);
    await startSession(res, id);
    res.json({ ok: true, me: { playerId: id, name } });
  });

  api.post('/auth/login', authRateLimit, async (req, res) => {
    const b = body(req);
    const name = normalizeName(b.name);
    const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
    const row = name ? await store.getPlayerByName(name) : null;
    const ok = await verifyPassword(password, row?.pass_hash);
    if (!row || !ok) throw new HttpError(401, 'Wrong name or password.', 'credentials');
    await startSession(res, row.id);
    res.json({ ok: true, me: { playerId: row.id, name: row.name } });
  });

  api.post('/auth/logout', async (req, res) => {
    if (req.sessionHash) await store.deleteSession(req.sessionHash);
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

  api.get('/state', requireAuth, readRateLimit, async (req, res) => {
    const { view } = await mutatePlayer(req.playerId, (state, now) => engine.tick(state, now, rng));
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
  action('/ops/collect-all', engine.collectAll);
  action('/crew/hire', engine.hireCrew, (b) => ({ candidateId: str(b.candidateId) }));
  action('/crew/reroll', engine.rerollRecruits);
  action('/crew/fire', engine.fireCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/crew/train', engine.trainCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/crew/bonus', engine.bonusCrew, (b) => ({ crewId: str(b.crewId) }));
  action('/fronts/buy', engine.buyFront, (b) => ({ frontId: str(b.frontId) }));
  action('/fronts/upgrade', engine.upgradeFront, (b) => ({ frontId: str(b.frontId) }));
  action('/hideout/upgrade', engine.upgradeHideout);
  action('/upgrades/buy', engine.buyUpgrade, (b) => ({ upgradeId: str(b.upgradeId) }));
  action('/payroll/hire', engine.hirePayroll, (b) => ({ payrollId: str(b.payrollId) }));
  action('/payroll/drop', engine.dropPayroll, (b) => ({ payrollId: str(b.payrollId) }));
  action('/heat/laylow', engine.layLow, (b) => ({ on: b.on }));
  action('/heat/bribe', engine.bribe);
  action('/jail/bail', engine.postBail);
  action('/events/choose', engine.chooseEvent, (b) => ({ optionId: str(b.optionId) }));
  action('/tutorial/done', engine.tutorialDone);

  if (dev) {
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    action('/dev/grant', engine.devGrant, (b) => ({ cash: num(b.cash), clean: num(b.clean), respect: num(b.respect), heat: num(b.heat) }));
    action('/dev/finish', engine.devFinish);
    action('/dev/event', engine.devEvent, (b) => ({ eventId: str(b.eventId) }));
  }

  api.get('/leaderboard', async (req, res) => {
    const limit = clampInt(req.query.limit, 1, 200, 100);
    const [rows, total] = await Promise.all([store.leaderboard(limit), store.countPlayers()]);
    let you = null;
    if (req.playerId) {
      const me = await store.getPlayer(req.playerId);
      if (me) you = { position: await store.positionOf(me), score: me.score };
    }
    res.json({
      ok: true,
      rows: rows.map((r, i) => ({
        position: i + 1,
        playerId: r.id,
        name: r.name,
        rankIndex: r.rank_index,
        rankTitle: rankTitle(r.rank_index),
        score: r.score,
        cash: r.cash,
        crew: r.crew_count,
        avatar: safeJson(r.avatar, { seed: 0, gender: 'm' }),
        isYou: r.id === req.playerId
      })),
      you,
      total
    });
  });

  api.get('/wire', async (req, res) => {
    const limit = clampInt(req.query.limit, 1, 100, 40);
    const rows = await store.listWire(limit);
    res.json({
      ok: true,
      items: rows.map((r) => ({ id: r.id, t: r.created_at, kind: r.kind, text: r.text, playerId: r.player_id, playerName: r.player_name }))
    });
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
        breakdown: { cash: Math.round(ev.cash), crew: ev.crew, fronts: ev.fronts, property: ev.property },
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
    else res.set('Cache-Control', 'no-cache');
  };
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
    logger.error('[api] unhandled error:', err);
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    if (req.path.startsWith('/api')) return res.status(status).json({ ok: false, error: 'Something went wrong on our end.', code: 'server' });
    res.status(status).type('text/plain').send('Server error');
  });

  // ───────────── background sweep ─────────────
  /** Ticks players with unaccrued passive income so The Ledger stays current; cleans old sessions & wire. */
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
    if (ticked) await checkLeader(now);
    await store.deleteExpiredSessions(now);
    await store.pruneWire(1000);
    authLimiter.prune();
    actionLimiter.prune();
    readLimiter.prune();
    return { ticked };
  }

  app.locals.sweep = sweep;
  app.locals.store = store;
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
