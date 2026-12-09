import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

import { openDb, toPgPlaceholders } from '../server/db.js';
import { createStore } from '../server/store.js';
import { createPlayerState } from '../server/game/engine.js';
import { seededRandom } from '../server/game/rng.js';
import { tempDir, T0 } from './helpers.js';

test('placeholder translation skips quoted strings', () => {
  assert.equal(toPgPlaceholders('SELECT * FROM t WHERE a = ? AND b = \'?\' AND c = ?'), 'SELECT * FROM t WHERE a = $1 AND b = \'?\' AND c = $2');
});

const targets = [['sqlite', null]];
if (process.env.TEST_DATABASE_URL) targets.push(['postgres', process.env.TEST_DATABASE_URL]);

for (const [label, url] of targets) {
  describe(`db adapter (${label})`, () => {
    async function open() {
      const tmp = tempDir();
      const db = await openDb({ url: url || '', path: join(tmp.dir, 'a.db') });
      if (url) await db.run('TRUNCATE players, sessions, wire RESTART IDENTITY');
      return { db, close: async () => { await db.close(); tmp.cleanup(); } };
    }

    test('schema, get/all/run, BIGINT round trip, optimistic locking', async () => {
      const { db, close } = await open();
      try {
        const store = createStore(db);
        const { state } = createPlayerState({ name: 'Lock Smith', avatar: { seed: 1, gender: 'm' }, now: T0, rng: seededRandom(1) });
        await store.createPlayer({ id: 'p1', name: 'Lock Smith', passHash: 'x', avatar: state.avatar, state, now: T0 });
        const row = await store.getPlayer('p1');
        assert.equal(row.created_at, T0);
        assert.equal(typeof row.created_at, 'number');
        assert.equal(row.version, 1);
        assert.equal(row.score, 300);
        assert.equal((await store.getPlayerByName('LOCK SMITH')).id, 'p1');
        assert.equal(await store.savePlayer('p1', 1, { ...state, stash: 500 }), true);
        assert.equal(await store.savePlayer('p1', 1, { ...state, stash: 900 }), false, 'stale version loses');
        const after = await store.getPlayer('p1');
        assert.equal(after.version, 2);
        assert.equal(after.cash, 500);
        assert.equal(await store.positionOf(after), 1);
        assert.equal(await store.countPlayers(), 1);
        await store.addWire([{ kind: 'join', text: 'a' }, { kind: 'rank', text: 'b' }], 'p1', 'Lock Smith', T0);
        const items = await store.listWire(10);
        assert.deepEqual(items.map((i) => i.text), ['b', 'a']);
        assert.equal(await store.pruneWire(1), 1);
        await store.createSession('h', 'p1', T0, T0 + 1000);
        assert.ok(await store.getSession('h', T0));
        assert.equal(await store.getSession('h', T0 + 1000), undefined);
        assert.equal(await store.deleteExpiredSessions(T0 + 2000), 1);
      } finally {
        await close();
      }
    });

    test('transactions commit, roll back, and keep other statements out', async () => {
      const { db, close } = await open();
      try {
        await db.transaction(async (tx) => {
          await tx.run('INSERT INTO wire (created_at, player_id, player_name, kind, text) VALUES (?, ?, ?, ?, ?)', [1, null, null, 'join', 'kept']);
        });
        await assert.rejects(db.transaction(async (tx) => {
          await tx.run('INSERT INTO wire (created_at, player_id, player_name, kind, text) VALUES (?, ?, ?, ?, ?)', [2, null, null, 'join', 'gone']);
          throw new Error('boom');
        }), /boom/);
        const rows = await db.all('SELECT text FROM wire ORDER BY id');
        assert.deepEqual(rows.map((r) => r.text), ['kept']);
        // A statement issued while a transaction is open is not swallowed by its rollback.
        let release;
        const gate = new Promise((r) => { release = r; });
        const tx = db.transaction(async (t) => {
          await t.run('INSERT INTO wire (created_at, player_id, player_name, kind, text) VALUES (?, ?, ?, ?, ?)', [3, null, null, 'join', 'tx']);
          await gate;
          throw new Error('rollback');
        });
        const outside = db.run('INSERT INTO wire (created_at, player_id, player_name, kind, text) VALUES (?, ?, ?, ?, ?)', [4, null, null, 'join', 'outside']);
        release();
        await assert.rejects(tx, /rollback/);
        await outside;
        const after = await db.all('SELECT text FROM wire ORDER BY id');
        assert.deepEqual(after.map((r) => r.text), ['kept', 'outside']);
      } finally {
        await close();
      }
    });
  });
}
