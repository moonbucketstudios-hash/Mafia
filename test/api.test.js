import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

import { openDb } from '../server/db.js';
import { createApp } from '../server/routes.js';
import { seededRandom } from '../server/game/rng.js';
import { GAME } from '../shared/data.js';
import { tempDir, T0, MIN, HOUR } from './helpers.js';

/**
 * Boots an app on an ephemeral port with a temp SQLite file and a controllable clock.
 * Set TEST_DATABASE_URL to run the same suite against an (empty, disposable) Postgres database instead.
 */
async function boot(opts = {}) {
  const tmp = tempDir();
  const pgUrl = process.env.TEST_DATABASE_URL || '';
  const db = await openDb({ url: pgUrl, path: join(tmp.dir, 'test.db') });
  if (pgUrl) await db.run('TRUNCATE players, sessions, wire RESTART IDENTITY');
  const clock = { now: T0 };
  const app = createApp({ db, clock: () => clock.now, rng: seededRandom(42), dev: true, logger: { error() {}, log() {}, warn() {} }, limits: { authPerMinute: 1000 }, ...opts });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    app, db, clock, base,
    async close() {
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      await db.close();
      tmp.cleanup();
    }
  };
}

/** Minimal client with a cookie jar. */
function client(base) {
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

const avatar = { seed: 1234, gender: 'm' };

describe('API', () => {
  let ctx, vic, ada;
  before(async () => {
    ctx = await boot();
    vic = client(ctx.base);
    ada = client(ctx.base);
  });
  after(() => ctx.close());

  test('health', async () => {
    const r = await vic.get('/api/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { ok: true });
    assert.equal(r.headers.get('content-security-policy'), "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'");
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'same-origin');
  });

  test('register sets an HttpOnly session cookie', async () => {
    const res = await fetch(ctx.base + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'RedLedger' },
      body: JSON.stringify({ name: '  Vic   Moreau ', password: 'hunter22', avatar })
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.me.name, 'Vic Moreau');
    assert.match(body.me.playerId, /^[A-Za-z0-9_-]{8,}$/);
    const sc = res.headers.getSetCookie()[0];
    assert.match(sc, /^rl_session=[A-Za-z0-9_-]{43}; /);
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);
    assert.doesNotMatch(sc, /Secure/);
    vic.cookie = sc.split(';')[0];
    const me = await vic.get('/api/me');
    assert.deepEqual(me.body, { ok: true, me: body.me });
  });

  test('validation and duplicate names', async () => {
    const anon = client(ctx.base);
    const dup = await anon.post('/api/auth/register', { name: 'vic moreau', password: 'abcdef', avatar });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.ok, false);
    assert.equal(dup.body.code, 'name_taken');
    for (const [name, password, av, re] of [
      ['ab', 'abcdef', avatar, /at least 3/],
      ['x'.repeat(21), 'abcdef', avatar, /at most 20/],
      ['Bad<b>', 'abcdef', avatar, /only use/],
      ['1234', 'abcdef', avatar, /letter/],
      ['Good Name', '123', avatar, /at least 6/],
      ['Good Name', 'abcdef', { seed: -1, gender: 'm' }, /portrait/],
      ['Good Name', 'abcdef', { seed: 1, gender: 'x' }, /portrait/]
    ]) {
      const r = await anon.post('/api/auth/register', { name, password, avatar: av });
      assert.equal(r.status, 400, name);
      assert.match(r.body.error, re);
    }
    const ok = await ada.post('/api/auth/register', { name: "Ada O'Neil-Lane", password: 'pw-secret', avatar: { seed: 99, gender: 'f' } });
    assert.equal(ok.status, 200);
  });

  test('CSRF header is required for every non-GET', async () => {
    const r = await vic.post('/api/ops/start', { opId: 'pickpocket' }, { csrf: false });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'csrf');
    const r2 = await client(ctx.base).post('/api/auth/login', { name: 'Vic Moreau', password: 'hunter22' }, { csrf: false });
    assert.equal(r2.status, 403);
  });

  test('protected endpoints need a session', async () => {
    const anon = client(ctx.base);
    for (const [m, p] of [['GET', '/api/state'], ['GET', '/api/me'], ['POST', '/api/ops/start'], ['POST', '/api/crew/hire']]) {
      const r = await anon.req(m, p, m === 'POST' ? {} : undefined);
      assert.equal(r.status, 401, p);
      assert.deepEqual(r.body, { ok: false, error: 'Not signed in.', code: 'auth' });
    }
    const forged = client(ctx.base);
    forged.cookie = 'rl_session=' + 'A'.repeat(43);
    assert.equal((await forged.get('/api/state')).status, 401);
  });

  test('state returns the view', async () => {
    const r = await vic.get('/api/state');
    assert.equal(r.status, 200);
    const v = r.body.view;
    assert.equal(v.now, ctx.clock.now);
    assert.equal(v.state.name, 'Vic Moreau');
    assert.equal(v.state.stash, GAME.startCash);
    assert.equal(v.state.event, undefined);
    assert.equal(v.event, null);
    for (const k of ['rank', 'heat', 'mods', 'hideout', 'empire', 'bail', 'bribeCost', 'rerollCost', 'position']) assert.ok(k in v.derived, k);
    assert.equal(v.derived.rank.title, 'Street Rat');
    assert.equal(v.derived.heat.level.id, 'cold');
    assert.ok(v.derived.position >= 1 && v.derived.position <= 2);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });

  test('start → advance clock → collect', async () => {
    const early = await vic.post('/api/ops/start', { opId: 'boost_car' });
    assert.equal(early.status, 400);
    assert.equal(early.body.ok, false);
    assert.match(early.body.error, /Requires rank/);

    const start = await vic.post('/api/ops/start', { opId: 'pickpocket', crewIds: [] });
    assert.equal(start.status, 200);
    const run = start.body.result.run;
    assert.equal(run.opId, 'pickpocket');
    assert.equal(start.body.view.state.active.length, 1);

    const tooSoon = await vic.post('/api/ops/collect', { runId: run.runId });
    assert.equal(tooSoon.status, 400);
    assert.match(tooSoon.body.error, /Not finished/);

    ctx.clock.now = run.endsAt;
    const col = await vic.post('/api/ops/collect', { runId: run.runId });
    assert.equal(col.status, 200);
    const o = col.body.result.outcome;
    assert.ok(['success', 'botched', 'busted'].includes(o.type));
    assert.equal(col.body.view.state.active.length, 0);
    assert.equal(col.body.view.state.lastActive, run.endsAt);
    const again = await vic.post('/api/ops/collect', { runId: run.runId });
    assert.equal(again.status, 400);
  });

  test('economy round trip with dev tools: grant, hire, front, event', async () => {
    const g = await vic.post('/api/dev/grant', { cash: 50_000, respect: 100, heat: 30 });
    assert.equal(g.status, 200);
    assert.equal(g.body.view.state.heat, 30);
    assert.equal(g.body.view.derived.rank.title, 'Runner');
    const cand = g.body.view.state.recruits.list[0];
    const h = await vic.post('/api/crew/hire', { candidateId: cand.id });
    assert.equal(h.status, 200);
    assert.equal(h.body.result.member.id, cand.id);
    assert.equal(h.body.view.state.crew.length, 1);
    const f = await vic.post('/api/fronts/buy', { frontId: 'laundromat' });
    assert.equal(f.status, 200);
    assert.equal(f.body.view.state.fronts.laundromat.level, 1);
    assert.equal(f.body.result, undefined);
    const ev = await vic.post('/api/dev/event', {});
    assert.equal(ev.status, 200);
    const event = ev.body.view.event;
    assert.ok(event && event.options.length >= 1);
    const opt = event.options.find((o) => !o.disabled);
    const ch = await vic.post('/api/events/choose', { optionId: opt.id });
    assert.equal(ch.status, 200);
    assert.equal(typeof ch.body.result.title, 'string');
    assert.ok(Array.isArray(ch.body.result.effects));
    assert.equal(ch.body.view.event, null);
    const bad = await vic.post('/api/events/choose', { optionId: opt.id });
    assert.equal(bad.status, 400);
    const ll = await vic.post('/api/heat/laylow', { on: true });
    assert.ok(ll.body.view.state.layLowUntil > ctx.clock.now);
    await vic.post('/api/heat/laylow', { on: false });
    const t = await vic.post('/api/tutorial/done');
    assert.equal(t.body.view.state.flags.tutorialDone, true);
  });

  test('concurrent actions are serialized per player (no lost updates)', async () => {
    const before = (await vic.get('/api/state')).body.view.state;
    const results = await Promise.all(Array.from({ length: 6 }, () => vic.post('/api/upgrades/buy', { upgradeId: 'burners' })));
    const ok = results.filter((r) => r.status === 200).length;
    const after = (await vic.get('/api/state')).body.view.state;
    assert.equal(after.upgrades.burners, before.upgrades.burners + ok);
    assert.equal(ok, 5, 'five levels, then maxed');
    assert.ok(results.some((r) => r.status === 400 && /maxed/.test(r.body.error)));
  });

  test('passive income + sweep keep The Ledger current', async () => {
    const st = (await vic.get('/api/state')).body.view;
    ctx.clock.now += 2 * HOUR;
    const { ticked } = await ctx.app.locals.sweep();
    assert.ok(ticked >= 1);
    const lb = await vic.get('/api/leaderboard');
    const mine = lb.body.rows.find((r) => r.isYou);
    assert.ok(mine.score > st.derived.empire.total, 'fronts earned while away');
    const st2 = (await vic.get('/api/state')).body.view;
    assert.equal(st2.state.lastActive, st.state.lastActive, 'sweep and reads are not activity');
    assert.ok(st2.state.clean > st.state.clean);
  });

  test('leaderboard rows, you, total; leader change posts to The Wire', async () => {
    const lb = await ada.get('/api/leaderboard?limit=10');
    assert.equal(lb.status, 200);
    assert.equal(lb.body.total, 2);
    assert.equal(lb.body.rows.length, 2);
    const [first, second] = lb.body.rows;
    assert.equal(first.position, 1);
    assert.equal(second.position, 2);
    assert.ok(first.score >= second.score);
    for (const k of ['playerId', 'name', 'rankIndex', 'rankTitle', 'score', 'cash', 'crew', 'avatar', 'isYou']) assert.ok(k in first, k);
    assert.equal(second.name, "Ada O'Neil-Lane");
    assert.equal(second.isYou, true);
    assert.deepEqual(lb.body.you, { position: 2, score: second.score });
    assert.deepEqual(second.avatar, { seed: 99, gender: 'f' });
    const anon = await client(ctx.base).get('/api/leaderboard');
    assert.equal(anon.body.you, null);
    // Ada overtakes Vic.
    await ada.post('/api/dev/grant', { cash: 1e9 });
    const lb2 = await ada.get('/api/leaderboard');
    assert.equal(lb2.body.rows[0].name, "Ada O'Neil-Lane");
    const wire = await ada.get('/api/wire');
    assert.ok(wire.body.items.some((i) => i.kind === 'leader' && i.playerName === "Ada O'Neil-Lane"));
  });

  test('wire lists news newest first', async () => {
    const r = await client(ctx.base).get('/api/wire?limit=40');
    assert.equal(r.status, 200);
    const items = r.body.items;
    assert.ok(items.length >= 3);
    assert.ok(items.filter((i) => i.kind === 'join').length === 2);
    for (let i = 1; i < items.length; i++) assert.ok(items[i - 1].id > items[i].id);
    for (const k of ['id', 't', 'kind', 'text', 'playerId', 'playerName']) assert.ok(k in items[0], k);
  });

  test('public profile hides private data', async () => {
    const me = (await vic.get('/api/me')).body.me;
    const r = await ada.get(`/api/players/${me.playerId}`);
    assert.equal(r.status, 200);
    const p = r.body.profile;
    for (const k of ['playerId', 'name', 'avatar', 'rankIndex', 'rankTitle', 'score', 'breakdown', 'crewCount', 'crewByRole', 'fronts', 'hideout', 'heatLevel', 'stats', 'joinedAt', 'lastActive', 'position']) assert.ok(k in p, k);
    assert.deepEqual(Object.keys(p.breakdown).sort(), ['cash', 'crew', 'fronts', 'property']);
    assert.deepEqual(Object.keys(p.stats).sort(), ['busts', 'earned', 'opsSuccess', 'raids']);
    assert.deepEqual(p.fronts, [{ id: 'laundromat', level: 1 }]);
    assert.equal(p.crewCount, 1);
    const text = r.text;
    for (const secret of ['stash', 'clean"', 'log', 'pass', 'scrypt', 'event', 'recruits', 'payroll', 'seq']) {
      assert.ok(!text.includes(secret), `profile leaks ${secret}`);
    }
    assert.equal((await ada.get('/api/players/nope')).status, 404);
  });

  test('logout, then login with right and wrong passwords', async () => {
    const out = await vic.post('/api/auth/logout');
    assert.equal(out.status, 200);
    assert.equal(vic.cookie, '');
    assert.equal((await vic.get('/api/me')).status, 401);
    const wrong = await vic.post('/api/auth/login', { name: 'Vic Moreau', password: 'nope-nope' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.ok, false);
    const nobody = await vic.post('/api/auth/login', { name: 'Nobody Here', password: 'whatever' });
    assert.equal(nobody.status, 401);
    const ok = await vic.post('/api/auth/login', { name: 'VIC moreau', password: 'hunter22' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.me.name, 'Vic Moreau');
    assert.equal((await vic.get('/api/state')).status, 200);
  });

  test('sessions expire', async () => {
    const saved = ctx.clock.now;
    ctx.clock.now += 31 * 24 * HOUR;
    assert.equal((await vic.get('/api/me')).status, 401);
    ctx.clock.now = saved;
  });

  test('malformed and oversized bodies, unknown api routes', async () => {
    const bad = await vic.req('POST', '/api/ops/start', undefined, { raw: '{not json', headers: { 'content-type': 'application/json' } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.ok, false);
    const big = await vic.post('/api/ops/start', { opId: 'x'.repeat(20_000) });
    assert.equal(big.status, 413);
    const nf = await vic.get('/api/nope');
    assert.equal(nf.status, 404);
    assert.equal(nf.body.ok, false);
  });

  test('static files: shared modules with a JS MIME type, assets, no index fallback for files', async () => {
    const js = await fetch(ctx.base + '/shared/formulas.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.equal(js.headers.get('cache-control'), 'no-cache');
    const icons = await fetch(ctx.base + '/assets/icons.json');
    assert.equal(icons.status, 200);
    const font = await fetch(ctx.base + '/assets/fonts/oswald-latin-400-normal.woff2');
    assert.equal(font.status, 200);
    assert.match(font.headers.get('cache-control'), /max-age=31536000/);
    const missing = await fetch(ctx.base + '/assets/missing.png');
    assert.equal(missing.status, 404);
  });
});

describe('API: rate limits and dev endpoints off', () => {
  let ctx;
  before(async () => { ctx = await boot({ dev: false, limits: { authPerMinute: 3, actionBurst: 3, actionPerSecond: 0.001 } }); });
  after(() => ctx.close());

  test('auth endpoints are rate limited per IP', async () => {
    const c = client(ctx.base);
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await c.post('/api/auth/login', { name: 'Who Ever', password: 'abcdef' })).status);
    assert.deepEqual(codes, [401, 401, 401, 429, 429]);
    ctx.clock.now += MIN;
    const r = await c.post('/api/auth/register', { name: 'Late Comer', password: 'abcdef', avatar });
    assert.equal(r.status, 200);
  });

  test('action burst limit and no dev endpoints', async () => {
    const c = client(ctx.base);
    ctx.clock.now += MIN;
    await c.post('/api/auth/register', { name: 'Fast Hands', password: 'abcdef', avatar });
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await c.post('/api/tutorial/done')).status);
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    const r = await c.post('/api/dev/grant', { cash: 1 });
    assert.equal(r.status, 404);
  });
});

describe('API: production mode', () => {
  let ctx;
  before(async () => { ctx = await boot({ production: true, dev: false }); });
  after(() => ctx.close());

  test('production: Secure cookie and HSTS', async () => {
    const r = await fetch(ctx.base + '/api/auth/register', {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Requested-With': 'RedLedger' },
      body: JSON.stringify({ name: 'Prod Boss', password: 'abcdef', avatar })
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.getSetCookie()[0], /; Secure/);
    assert.match(r.headers.get('strict-transport-security'), /max-age=/);
  });
});
