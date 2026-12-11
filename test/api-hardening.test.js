// Regression tests for the security/scaling review of the HTTP layer: proxy trust, login and sign-up limits,
// look-alike names, Wire spam, session caps, client-error logging, public read limits/caches, the board index and
// the dev-endpoint gate, and the play routes (the inputs whitelist, the dev-only drill and the shared action limit).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { openDb } from '../server/db.js';
import { createApp, runtimeFlags, parseTrustProxy, GHOST_ACCOUNT_DAYS, sanitizePlayInputs, INPUT_LIMITS } from '../server/routes.js';
import { createStore } from '../server/store.js';
import { nameSkeleton, isReservedName, singleScript } from '../server/identity.js';
import { validateName } from '../server/auth.js';
import { seededRandom } from '../server/game/rng.js';
import { GAME } from '../shared/data.js';
import { tempDir, T0, MIN, HOUR } from './helpers.js';
import { boot, client } from './http-helpers.js';

const avatar = { seed: 7, gender: 'f' };
const DAY = 24 * HOUR;
const register = (c, name, password = 'secret123') => c.post('/api/auth/register', { name, password, avatar });
const errorsLogged = (ctx) => ctx.logged.filter((l) => l[0] === 'error');

describe('runtime flags (SEC-3, SEC-11)', () => {
  test('TRUST_PROXY is off unless set; hop counts and subnet lists are understood', () => {
    assert.equal(parseTrustProxy(undefined), false);
    assert.equal(parseTrustProxy(''), false);
    assert.equal(parseTrustProxy('false'), false);
    assert.equal(parseTrustProxy('0'), false);
    assert.equal(parseTrustProxy('1'), 1);
    assert.equal(parseTrustProxy('2'), 2);
    assert.equal(parseTrustProxy('true'), true);
    assert.deepEqual(parseTrustProxy('loopback, 10.0.0.0/8'), ['loopback', '10.0.0.0/8']);
    assert.equal(runtimeFlags({ NODE_ENV: 'production' }).trustProxy, false, 'production alone trusts no proxy');
    for (const k of ['RENDER', 'RAILWAY_ENVIRONMENT', 'FLY_APP_NAME']) {
      assert.equal(runtimeFlags({ NODE_ENV: 'production', [k]: 'x' }).trustProxy, 1, `${k}: the platform proxy is one hop`);
    }
    assert.equal(runtimeFlags({ FLY_APP_NAME: 'x', TRUST_PROXY: '0' }).trustProxy, false, 'explicit setting wins');
    assert.equal(runtimeFlags({ RENDER: 'true', TRUST_PROXY: '2' }).trustProxy, 2);
  });

  test('dev endpoints need RL_DEV=1 and a development environment', () => {
    assert.equal(runtimeFlags({ RL_DEV: '1' }).dev, true);
    assert.equal(runtimeFlags({ RL_DEV: '1', NODE_ENV: 'development' }).dev, true);
    assert.equal(runtimeFlags({ RL_DEV: '1', NODE_ENV: 'test' }).dev, true);
    for (const env of [
      { RL_DEV: '1', NODE_ENV: 'production' },
      { RL_DEV: '1', NODE_ENV: 'Production' },
      { RL_DEV: '1', NODE_ENV: ' PRODUCTION ' },
      { RL_DEV: '1', NODE_ENV: 'staging' },
      { RL_DEV: '1', PORT: '80' },
      { RL_DEV: '1', PORT: '443' },
      { RL_DEV: '1', DATABASE_URL: 'postgres://x' },
      { RL_DEV: 'true' },
      {}
    ]) {
      assert.equal(runtimeFlags(env).dev, false, JSON.stringify(env));
    }
    assert.match(runtimeFlags({ RL_DEV: '1', NODE_ENV: 'Production' }).devBlocked, /NODE_ENV/);
    assert.equal(runtimeFlags({ NODE_ENV: 'Production' }).production, true, 'any letter case counts as production');
    assert.equal(runtimeFlags({ NODE_ENV: 'development' }).production, false);
  });
});

describe('proxy trust and sign-in limits (SEC-3)', () => {
  test('without TRUST_PROXY a forged X-Forwarded-For does not get a fresh rate-limit bucket', async () => {
    const ctx = await boot({ production: true, dev: false, limits: { authPerMinute: 3 } });
    try {
      const codes = [];
      for (let i = 0; i < 5; i++) {
        const r = await client(ctx.base).post('/api/auth/login', { name: 'Who Ever', password: 'guess' + i }, { headers: { 'X-Forwarded-For': `10.9.${i}.${i}` } });
        codes.push(r.status);
      }
      assert.deepEqual(codes, [401, 401, 401, 429, 429]);
      assert.equal(ctx.logged.filter((l) => l[0] === 'warn' && /TRUST_PROXY/.test(l[1])).length, 1, 'one hint for the operator');
    } finally {
      await ctx.close();
    }
  });

  test('with TRUST_PROXY=1 the proxy-reported address is used', async () => {
    const ctx = await boot({ trustProxy: 1, limits: { authPerMinute: 1 } });
    try {
      const a = await client(ctx.base).post('/api/auth/login', { name: 'Who Ever', password: 'x1x1x1' }, { headers: { 'X-Forwarded-For': '203.0.113.1' } });
      const b = await client(ctx.base).post('/api/auth/login', { name: 'Who Ever2', password: 'x1x1x1' }, { headers: { 'X-Forwarded-For': '203.0.113.2' } });
      const c = await client(ctx.base).post('/api/auth/login', { name: 'Who Ever3', password: 'x1x1x1' }, { headers: { 'X-Forwarded-For': '203.0.113.2' } });
      assert.deepEqual([a.status, b.status, c.status], [401, 401, 429]);
    } finally {
      await ctx.close();
    }
  });

  test('wrong passwords are limited per account name, whatever IP they come from', async () => {
    const ctx = await boot({ trustProxy: 1 });
    try {
      assert.equal((await register(client(ctx.base), 'Bob Brass', 'right-one')).status, 200);
      const from = (i) => ({ headers: { 'X-Forwarded-For': `198.51.100.${i}` } });
      for (let i = 0; i < 5; i++) {
        assert.equal((await client(ctx.base).post('/api/auth/login', { name: 'bob  BRASS', password: `nope${i}` }, from(i))).status, 401);
      }
      const locked = await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'right-one' }, from(9));
      assert.equal(locked.status, 429);
      assert.match(locked.body.error, /Too many wrong passwords for that name\. Try again in 15 minutes\./);
      // Unknown names get the same treatment (nothing to learn from the answer), other names are unaffected.
      for (let i = 0; i < 6; i++) await client(ctx.base).post('/api/auth/login', { name: 'Ghost Name', password: 'x' }, from(i));
      assert.equal((await client(ctx.base).post('/api/auth/login', { name: 'Ghost Name', password: 'x' }, from(1))).status, 429);
      ctx.clock.now += 15 * MIN;
      assert.equal((await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'right-one' }, from(9))).status, 200);
      // A successful sign-in clears the count.
      for (let i = 0; i < 4; i++) await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'bad' }, from(i));
      assert.equal((await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'right-one' }, from(9))).status, 200);
      for (let i = 0; i < 4; i++) await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'bad' }, from(i));
      assert.equal((await client(ctx.base).post('/api/auth/login', { name: 'Bob Brass', password: 'right-one' }, from(9))).status, 200);
    } finally {
      await ctx.close();
    }
  });

  test('sign-ups have their own hourly budget per IP (SEC-6)', async () => {
    const ctx = await boot({ dev: false, limits: { registerPerHour: 2 } });
    try {
      const codes = [];
      for (const n of ['Reg One', 'Reg One', 'Agent Hale', 'Reg Two', 'Reg Three']) codes.push((await register(client(ctx.base), n)).status);
      assert.deepEqual(codes, [200, 409, 400, 200, 429], 'only accounts actually created count');
      ctx.clock.now += HOUR;
      assert.equal((await register(client(ctx.base), 'Reg Three')).status, 200);
    } finally {
      await ctx.close();
    }
  });
});

describe('names (SEC-5)', () => {
  test('look-alike skeletons, single script, reserved NPC names', () => {
    assert.equal(nameSkeleton('Alice Test'), nameSkeleton('Аlice Test')); // Cyrillic А
    assert.equal(nameSkeleton('Alice'), nameSkeleton('Аӏісе')); // all Cyrillic
    assert.equal(nameSkeleton('Alice'), nameSkeleton('AIice')); // capital I
    assert.equal(nameSkeleton('Vic O'), nameSkeleton('Vic 0'));
    assert.equal(nameSkeleton('Amie'), nameSkeleton('Arnie'));
    assert.notEqual(nameSkeleton('Alice'), nameSkeleton('Alicia'));
    assert.equal(singleScript('Аlice'), false);
    assert.equal(singleScript('山田たろう'), true);
    assert.equal(singleScript('\u{12219}\u{12219}\u{12219}'), false);
    for (const n of ['Agent Hale', 'agent-hale', 'Special Agent Hale', 'Det. Calloway', 'Detective Calloway', 'Ruth Calloway', 'Don Vescari', 'Two-Tone', 'Judge Pike', 'Cousin Tony', 'Matteo Ferro']) {
      assert.equal(isReservedName(n), true, n);
    }
    for (const n of ['Tony', 'Hale', 'Marcus', 'Calloway Jr', 'Vic Moreau']) assert.equal(isReservedName(n), false, n);
    assert.match(validateName('Alice Testㅤ'), /only use/);
    assert.match(validateName('ㅤㅤㅤ'), /only use/);
    assert.match(validateName('Mr. \u{1242B}\u{1242B}\u{1242B}'), /only use|alphabet/);
    assert.match(validateName('Vic ²'), /only use/);
  });

  test('registration refuses invisible, mixed-script, look-alike and NPC names', async () => {
    const ctx = await boot();
    try {
      assert.equal((await register(client(ctx.base), 'Alice Test')).status, 200);
      const cases = [
        ['Аlice Test', 400, /one alphabet/],
        ['Аӏісе Теѕт', 409, /looks just like/],
        ['AIice Test', 409, /looks just like/],
        ['Alice Testㅤ', 400, /only use/],
        ['AliceㅤTest', 400, /only use/],
        ['ㅤㅤㅤ', 400, /only use/],
        ['\u{12219}\u{12219}\u{12219}', 400, /one alphabet/],
        ['Agent Hale', 400, /regulars/],
        ['Det. Ruth Calloway', 400, /regulars/]
      ];
      for (const [name, status, re] of cases) {
        const r = await register(client(ctx.base), name);
        assert.equal(r.status, status, JSON.stringify(name));
        assert.match(r.body.error, re, JSON.stringify(name));
      }
      for (const name of ['山田太郎', 'Иван Петров', "O'Hara-Test_x.", 'Søren Ødegård', 'Hale Storm']) {
        assert.equal((await register(client(ctx.base), name)).status, 200, name);
      }
    } finally {
      await ctx.close();
    }
  });

  test('existing databases get the look-alike key filled in on start', async () => {
    const tmp = tempDir();
    try {
      const file = join(tmp.dir, 'legacy.db');
      let db = await openDb({ path: file });
      await db.run(
        `INSERT INTO players (id, name, name_lower, pass_hash, created_at, last_active, last_tick, score, cash, crew_count, rank_index, avatar, state, version)
         VALUES ('old1', 'Big Al', 'big al', 'x', 1, 1, 1, 300, 300, 0, 0, '{}', '{}', 1)`
      );
      assert.equal((await db.get("SELECT name_skel FROM players WHERE id = 'old1'")).name_skel, null);
      await db.close();
      db = await openDb({ path: file });
      assert.equal((await db.get("SELECT name_skel FROM players WHERE id = 'old1'")).name_skel, nameSkeleton('Big Al'));
      assert.equal((await createStore(db).getPlayerBySkeleton('Big AI'))?.id, 'old1');
      await db.close();
    } finally {
      tmp.cleanup();
    }
  });
});

describe('The Wire: sign-up news and ghost accounts (SEC-6)', () => {
  test('one named join line per two minutes, the rest summed up without names; ghosts are pruned', async () => {
    const ctx = await boot({ limits: { joinPostGapMs: 2 * MIN } });
    try {
      const ghost = client(ctx.base);
      const ghostId = (await register(ghost, 'Ghost Writer')).body.me.playerId;
      const player = client(ctx.base);
      assert.equal((await register(player, 'Real Player')).status, 200);
      for (const n of ['Spam One', 'Spam Two']) assert.equal((await register(client(ctx.base), n)).status, 200);
      let wire = (await client(ctx.base).get('/api/wire')).body.items;
      assert.deepEqual(wire.filter((i) => i.kind === 'join').map((i) => i.playerName), ['Ghost Writer']);
      ctx.clock.now += MIN;
      await ctx.app.locals.sweep();
      assert.equal((await client(ctx.base).get('/api/wire')).body.items.filter((i) => i.kind === 'join').length, 1, 'too soon');
      ctx.clock.now += MIN;
      await ctx.app.locals.sweep();
      wire = (await client(ctx.base).get('/api/wire')).body.items;
      const summary = wire.find((i) => i.kind === 'join' && i.playerId === null);
      assert.ok(summary, 'summary line');
      assert.match(summary.text, /^3 more new faces/);
      assert.ok(!/Spam|Real/.test(summary.text));

      // Real Player plays; everybody else never does anything.
      assert.equal((await player.post('/api/ops/start', { opId: 'pickpocket' })).status, 200);
      ctx.clock.now += (GHOST_ACCOUNT_DAYS - 1) * DAY;
      assert.equal((await ctx.app.locals.sweep()).ghosts, 0, 'not old enough yet');
      ctx.clock.now += 2 * DAY;
      assert.equal((await ctx.app.locals.sweep()).ghosts, 3);
      assert.equal((await ghost.get('/api/me')).status, 401);
      assert.equal((await client(ctx.base).get(`/api/players/${ghostId}`)).status, 404);
      const lb = (await client(ctx.base).get('/api/leaderboard')).body;
      assert.deepEqual(lb.rows.map((r) => r.name), ['Real Player']);
      assert.equal(lb.total, 1);
      wire = (await client(ctx.base).get('/api/wire')).body.items;
      assert.ok(!wire.some((i) => i.playerId === ghostId), 'their Wire lines are gone');
      assert.ok(wire.some((i) => i.playerId === null && i.kind === 'join'), 'the nameless summary stays');
      assert.equal((await register(client(ctx.base), 'Ghost Writer')).status, 200, 'the name is free again');
    } finally {
      await ctx.close();
    }
  });
});

describe('sessions (SEC-7)', () => {
  test('only the newest 5 sign-ins stay valid; logout-all ends every one', async () => {
    const ctx = await boot();
    try {
      const first = client(ctx.base);
      await register(first, 'Sess Tester');
      const jars = [first];
      for (let i = 0; i < 6; i++) {
        ctx.clock.now += 1000;
        const c = client(ctx.base);
        assert.equal((await c.post('/api/auth/login', { name: 'Sess Tester', password: 'secret123' })).status, 200);
        jars.push(c);
      }
      const codes = [];
      for (const c of jars) codes.push((await c.get('/api/me')).status);
      assert.deepEqual(codes, [401, 401, 200, 200, 200, 200, 200]);
      const out = await jars[6].post('/api/auth/logout-all');
      assert.equal(out.status, 200);
      assert.equal(jars[6].cookie, '', 'cookie cleared');
      for (const c of jars.slice(2, 6)) assert.equal((await c.get('/api/me')).status, 401);
      assert.equal((await client(ctx.base).post('/api/auth/logout-all')).status, 401);
    } finally {
      await ctx.close();
    }
  });

  test('a session in daily use still ends at the absolute limit', async () => {
    const ctx = await boot({ sessionDays: 30, sessionMaxDays: 90 });
    try {
      const c = client(ctx.base);
      await register(c, 'Long Haul');
      for (let day = 20; day <= 80; day += 20) {
        ctx.clock.now = T0 + day * DAY;
        assert.equal((await c.get('/api/me')).status, 200, `day ${day}`);
      }
      ctx.clock.now = T0 + 89 * DAY;
      const late = await c.get('/api/me');
      assert.equal(late.status, 200);
      ctx.clock.now = T0 + 90 * DAY + 1000;
      assert.equal((await c.get('/api/me')).status, 401);
      await ctx.app.locals.sweep();
      assert.equal((await ctx.db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0, 'swept');
    } finally {
      await ctx.close();
    }
  });
});

describe('client errors and public reads (SEC-8, SEC-10)', () => {
  test('bad URL encoding and compressed bodies are 4xx answers, not logged errors', async () => {
    const ctx = await boot();
    try {
      const r = await fetch(ctx.base + '/api/players/%E0%A4%A');
      assert.equal(r.status, 400);
      assert.deepEqual(await r.json(), { ok: false, error: 'Malformed request.', code: 'bad_request' });
      const c = client(ctx.base);
      await register(c, 'Zip Zap');
      const gz = await c.req('POST', '/api/ops/start', undefined, {
        raw: gzipSync(JSON.stringify({ opId: 'pickpocket' })),
        headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' }
      });
      assert.equal(gz.status, 415);
      assert.equal(gz.body.code, 'bad_request');
      const junk = await c.req('POST', '/api/ops/start', undefined, { raw: 'not gzip', headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' } });
      assert.equal(junk.status, 415);
      const page = await fetch(ctx.base + '/%E0%A4%A.js');
      assert.ok(page.status >= 400 && page.status < 500);
      assert.deepEqual(errorsLogged(ctx), []);
    } finally {
      await ctx.close();
    }
  });

  test('public reads are rate limited per IP (or per player)', async () => {
    const ctx = await boot({ limits: { publicBurst: 5, publicPerSecond: 0.001 } });
    try {
      const anon = client(ctx.base);
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await anon.get(i % 2 ? '/api/wire' : '/api/leaderboard')).status);
      assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
      // A signed-in player has their own bucket, and /api/state is budgeted separately.
      const p = client(ctx.base);
      await register(p, 'Reader Rae');
      for (let i = 0; i < 5; i++) assert.equal((await p.get('/api/wire')).status, 200);
      assert.equal((await p.get('/api/wire')).status, 429);
      assert.equal((await p.get('/api/state')).status, 200);
    } finally {
      await ctx.close();
    }
  });

  test('The Ledger is served from a short cache; your own line is always fresh', async () => {
    const ctx = await boot({ limits: { boardCacheMs: 5000 } });
    try {
      const a = client(ctx.base);
      await register(a, 'Cache Kid');
      await a.post('/api/tutorial/done'); // first save: Cache Kid becomes the known #1
      const one = (await a.get('/api/leaderboard')).body;
      assert.equal(one.rows[0].score, GAME.startCash);
      await a.post('/api/dev/grant', { cash: 1000 });
      const two = (await a.get('/api/leaderboard')).body;
      assert.equal(two.rows[0].score, GAME.startCash, 'cached rows');
      assert.equal(two.rows[0].isYou, true);
      assert.equal(two.you.score, GAME.startCash + 1000, 'your own score is read fresh');
      ctx.clock.now += 5000;
      assert.equal((await a.get('/api/leaderboard')).body.rows[0].score, GAME.startCash + 1000);
    } finally {
      await ctx.close();
    }
  });
});

describe('The Ledger index and #1 watch (SEC-1)', () => {
  test('board queries walk the board index instead of scanning and sorting', async (t) => {
    if (process.env.TEST_DATABASE_URL) return t.skip('SQLite query plans only');
    const tmp = tempDir();
    const db = await openDb({ path: join(tmp.dir, 'plan.db') });
    try {
      const plan = async (sql, params = []) => (await db.all(`EXPLAIN QUERY PLAN ${sql}`, params)).map((r) => r.detail).join(' | ');
      const top = await plan('SELECT id, name, score FROM players ORDER BY score DESC, created_at ASC, id ASC LIMIT 1');
      assert.match(top, /players_board_idx/);
      assert.doesNotMatch(top, /TEMP B-TREE/);
      const board = await plan('SELECT id, name, rank_index, score, cash, crew_count, avatar, created_at FROM players ORDER BY score DESC, created_at ASC, id ASC LIMIT ?', [100]);
      assert.match(board, /players_board_idx/);
      const stale = await plan('SELECT id FROM players WHERE last_active > ? AND last_tick < last_active + ? AND last_tick < ? ORDER BY last_tick ASC LIMIT ?', [0, 1, 2, 3]);
      assert.match(stale, /USING INDEX/);
    } finally {
      await db.close();
      tmp.cleanup();
    }
  });

  test('actions by players below #1 do not re-read the top of the board', async () => {
    const tmp = tempDir();
    const db = await openDb({ path: join(tmp.dir, 'leader.db') });
    let topReads = 0;
    const counted = {
      ...db,
      get: (sql, params) => {
        if (/ORDER BY score DESC/.test(sql) && /LIMIT 1/.test(sql)) topReads += 1;
        return db.get(sql, params);
      }
    };
    const clock = { now: T0 };
    const app = createApp({ db: counted, clock: () => clock.now, rng: seededRandom(1), dev: true, logger: { error() {}, warn() {}, log() {} }, limits: { authPerMinute: 1000 } });
    const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const boss = client(base);
      const small = client(base);
      await register(boss, 'Top Dog');
      await register(small, 'Small Fry');
      await boss.post('/api/dev/grant', { cash: 1e6 });
      const before = topReads;
      for (let i = 0; i < 5; i++) await small.post('/api/tutorial/done');
      await small.get('/api/state');
      assert.equal(topReads, before, 'no top-of-board query for players who cannot be #1');
      await boss.post('/api/tutorial/done');
      assert.equal(topReads, before + 1, 'the leader\'s own saves re-check');
      // Overtaking still makes the news.
      await small.post('/api/dev/grant', { cash: 1e8 });
      const wire = (await small.get('/api/wire')).body.items;
      assert.ok(wire.some((i) => i.kind === 'leader' && i.playerName === 'Small Fry'));
    } finally {
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await db.close();
      tmp.cleanup();
    }
  });
});

describe('position on /api/state polls (SEC-1)', () => {
  test('polls reuse a recent position; actions and the Ledger refresh it', async () => {
    const ctx = await boot({ limits: { positionCacheMs: 30_000 } });
    try {
      const b = client(ctx.base);
      await register(b, 'Polly Poll');
      assert.equal((await b.post('/api/dev/grant', { cash: 5000 })).body.view.derived.position, 1);
      const c = client(ctx.base);
      await register(c, 'Rich Rival');
      await c.post('/api/dev/grant', { cash: 1e6 });
      assert.equal((await b.get('/api/state')).body.view.derived.position, 1, 'cached for a poll');
      ctx.clock.now += 30_000;
      assert.equal((await b.get('/api/state')).body.view.derived.position, 2, 'refreshed after positionCacheMs');
      await c.post('/api/dev/grant', { cash: -1e6 });
      const lb = (await b.get('/api/leaderboard')).body;
      assert.equal(lb.you.position, 1);
      assert.equal((await b.get('/api/state')).body.view.derived.position, 1, 'the Ledger refreshed it too');
      assert.equal((await b.post('/api/tutorial/done')).body.view.derived.position, 1, 'actions are exact');
    } finally {
      await ctx.close();
    }
  });
});

describe('activity (BAL-10)', () => {
  test('marking the tutorial done is not activity', async () => {
    const ctx = await boot();
    try {
      const c = client(ctx.base);
      await register(c, 'Lazy Lou');
      ctx.clock.now += 11 * HOUR;
      const r = await c.post('/api/tutorial/done');
      assert.equal(r.status, 200);
      assert.equal(r.body.view.state.flags.tutorialDone, true);
      assert.equal(r.body.view.state.lastActive, T0);
      const off = await c.post('/api/heat/laylow', { on: false });
      assert.equal(off.body.view.state.lastActive, T0, 'ending a lay-low that is not running changes nothing');
    } finally {
      await ctx.close();
    }
  });
});

describe('developer pages (SEC-12)', () => {
  test('/dev/* is only served in dev mode', async () => {
    const live = await boot({ dev: false });
    try {
      const r = await fetch(live.base + '/dev/portraits.html');
      assert.equal(r.status, 404);
      assert.equal((await fetch(live.base + '/dev/portraits.js')).status, 404);
      assert.equal((await fetch(live.base + '/')).status, 200, 'the game itself is still served');
    } finally {
      await live.close();
    }
    const devCtx = await boot({ dev: true });
    try {
      const r = await fetch(devCtx.base + '/dev/portraits.html');
      assert.equal(r.status, 200);
      assert.match(await r.text(), /portraits\.js/);
    } finally {
      await devCtx.close();
    }
  });
});

describe('play routes (docs/plays/README.md)', () => {
  test('finish inputs go through a whitelist: known keys, finite numbers and a few words, bounded size and depth', () => {
    assert.equal(sanitizePlayInputs(undefined), undefined, 'no inputs at all is "no input", not malformed');
    for (const bad of [null, 5, 'taps', true, [], [1, 2]]) assert.equal(sanitizePlayInputs(bad), null, JSON.stringify(bad));
    assert.deepEqual(sanitizePlayInputs({ taps: [1, 2.5, 3], junk: 'x', nested: { taps: [9] } }), { taps: [1, 2.5, 3] }, 'unknown keys are dropped');
    assert.deepEqual(sanitizePlayInputs({}), {});
    for (const bad of [
      { taps: [1, NaN] }, { taps: [1, Infinity] }, { taps: [true] }, { taps: ['1'] }, { taps: [null] }, { pick: 'IN' },
      { taps: 'x' }, { holdMs: '5' }, { path: [{ d: 'left' }] }
    ]) {
      assert.equal(sanitizePlayInputs(bad), null, JSON.stringify(bad));
    }
    assert.deepEqual(sanitizePlayInputs({ path: ['in', 'out', 'L', 'U', 'R'], pick: 'L', n: 2 }), { path: ['in', 'out', 'L', 'U', 'R'], pick: 'L', n: 2 });
    assert.equal(INPUT_LIMITS.items, 300);
    assert.deepEqual(sanitizePlayInputs({ taps: new Array(300).fill(1) }).taps.length, 300);
    assert.equal(sanitizePlayInputs({ taps: new Array(301).fill(1) }), null, 'too many items');
    assert.deepEqual(sanitizePlayInputs({ holds: [[1, 2], [3, 4]] }), { holds: [[1, 2], [3, 4]] });
    assert.deepEqual(sanitizePlayInputs({ path: [{ d: 'L', at: 5 }] }), { path: [{ d: 'L', at: 5 }] });
    assert.equal(sanitizePlayInputs({ holds: [[[1]]] }), null, 'too deep');
    assert.equal(sanitizePlayInputs({ path: [{ d: [1] }] }), null, 'too deep');
    const proto = sanitizePlayInputs(JSON.parse('{"__proto__": {"taps": [1]}, "constructor": {"n": 1}, "taps": [2]}'));
    assert.deepEqual(proto, { taps: [2] });
    assert.equal(Object.getPrototypeOf(proto), Object.prototype);
    const input = { taps: [1, 2] };
    const copy = sanitizePlayInputs(input);
    input.taps.push(3);
    assert.deepEqual(copy, { taps: [1, 2] }, 'a deep copy');
  });

  test('oversize, deep or junk inputs are graded as the worst grade, not refused', async () => {
    const ctx = await boot();
    try {
      const c = client(ctx.base);
      await register(c, 'Junk Hands');
      const cases = [
        { taps: new Array(301).fill(1) },
        { holds: [[[1, 2]]] },
        { taps: [1, 'x'] },
        { taps: [true] },
        'taps',
        [100, 800],
        null
      ];
      for (const inputs of cases) {
        const st = await c.post('/api/play/start', { kind: 'drill', ref: 'needle' });
        assert.equal(st.status, 200);
        const { play } = st.body.result;
        ctx.clock.now = play.goAt + 5000;
        const fin = await c.post('/api/play/finish', { id: play.id, inputs });
        assert.equal(fin.status, 200, JSON.stringify(inputs));
        assert.equal(fin.body.result.report.grade, 'MISS');
        assert.equal(fin.body.result.report.fault, 'malformed', JSON.stringify(inputs));
        ctx.clock.now += 1000;
      }
      // Ids and refs are short strings; anything else is simply not a play.
      const longId = await c.post('/api/play/finish', { id: 'p'.repeat(41), inputs: {} });
      assert.equal(longId.status, 400);
      assert.equal(longId.body.code, 'play_gone');
      const objKind = await c.post('/api/play/start', { kind: { toString: 'drill' }, ref: 'needle' });
      assert.equal(objKind.status, 400);
      assert.equal(objKind.body.error, 'No such play.');
      const noCsrf = await c.post('/api/play/start', { kind: 'drill', ref: 'needle' }, { csrf: false });
      assert.equal(noCsrf.status, 403);
    } finally {
      await ctx.close();
    }
  });

  test('the drill exists only in dev mode', async () => {
    const live = await boot({ dev: false });
    try {
      const c = client(live.base);
      await register(c, 'Plain Jane');
      const r = await c.post('/api/play/start', { kind: 'drill', ref: 'needle' });
      assert.equal(r.status, 400);
      assert.equal(r.body.error, 'No such play.');
      assert.equal(r.body.view, undefined);
      const real = await c.post('/api/play/start', { kind: 'work', ref: 'r1' });
      assert.equal(real.body.error, 'That job is not on your books.', 'the real kinds are there');
    } finally {
      await live.close();
    }
  });

  test('the play routes share the action rate limit', async () => {
    const ctx = await boot({ limits: { actionBurst: 4, actionPerSecond: 1 } });
    try {
      const c = client(ctx.base);
      await register(c, 'Quick Draw');
      const codes = [];
      for (const [path, body] of [
        ['/api/play/start', { kind: 'drill', ref: 'needle' }],
        ['/api/play/forfeit', { id: 'p1' }],
        ['/api/play/next', { id: 'p1', choice: 'walk' }],
        ['/api/play/pass', { kind: 'tip' }],
        ['/api/play/finish', { id: 'p1', inputs: {} }],
        ['/api/play/start', { kind: 'drill', ref: 'pour' }]
      ]) {
        const r = await c.post(path, body);
        codes.push(r.status === 429 ? r.body.code : r.status);
      }
      assert.deepEqual(codes, [200, 400, 400, 400, 'rate', 'rate']);
      ctx.clock.now += 2000;
      assert.equal((await c.post('/api/play/start', { kind: 'drill', ref: 'pour' })).status, 200, 'the bucket refills');
    } finally {
      await ctx.close();
    }
  });
});
