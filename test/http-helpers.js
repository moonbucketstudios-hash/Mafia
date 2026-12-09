// HTTP test harness shared by the API test files (not a test file itself).
import { join } from 'node:path';

import { openDb } from '../server/db.js';
import { createApp } from '../server/routes.js';
import { seededRandom } from '../server/game/rng.js';
import { tempDir, T0 } from './helpers.js';

/**
 * Boots an app on an ephemeral port with a temp SQLite file and a controllable clock.
 * Set TEST_DATABASE_URL to run the same suite against an (empty, disposable) Postgres database instead.
 */
export async function boot(opts = {}) {
  const tmp = tempDir();
  const pgUrl = process.env.TEST_DATABASE_URL || '';
  const db = await openDb({ url: pgUrl, path: join(tmp.dir, 'test.db') });
  if (pgUrl) await db.run('TRUNCATE players, sessions, wire RESTART IDENTITY');
  const clock = { now: T0 };
  const logged = [];
  const logger = { error: (...a) => logged.push(['error', ...a]), log() {}, warn: (...a) => logged.push(['warn', ...a]) };
  const app = createApp({
    db, clock: () => clock.now, rng: seededRandom(42), dev: true, trustProxy: false, logger, ...opts,
    limits: { authPerMinute: 1000, joinPostGapMs: 0, boardCacheMs: 0, wireCacheMs: 0, positionCacheMs: 0, ...opts.limits }
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    app, db, clock, base, logged,
    async close() {
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await db.close();
      tmp.cleanup();
    }
  };
}

/** Minimal client with a cookie jar. */
export function client(base) {
  let cookie = '';
  const c = {
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    async req(method, path, body, { csrf = true, headers = {}, raw } = {}) {
      const h = { ...headers };
      if (cookie) h.cookie = cookie;
      if (csrf && method !== 'GET') h['X-Requested-With'] = 'RedLedger';
      if (body !== undefined) h['content-type'] = 'application/json';
      const res = await fetch(base + path, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
      for (const sc of res.headers.getSetCookie()) {
        const [pair] = sc.split(';');
        const [k, v] = pair.split('=');
        if (k === 'rl_session') cookie = v ? `rl_session=${v}` : '';
      }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* not json */ }
      return { status: res.status, body: json, text, headers: res.headers };
    },
    get: (p, o) => c.req('GET', p, undefined, o),
    post: (p, b = {}, o) => c.req('POST', p, b, o)
  };
  return c;
}

