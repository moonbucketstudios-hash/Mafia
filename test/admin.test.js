import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';

import { openDb } from '../server/db.js';
import { createStore } from '../server/store.js';
import { resetPassword } from '../server/admin.js';
import { hashPassword, verifyPassword } from '../server/auth.js';
import { createPlayerState } from '../server/game/engine.js';
import { seededRandom } from '../server/game/rng.js';
import { tempDir, T0 } from './helpers.js';

test('RESET_PASSWORD sets a new password and ends every session', async () => {
  const tmp = tempDir();
  const db = await openDb({ url: '', path: join(tmp.dir, 'a.db') });
  try {
    const store = createStore(db);
    const { state } = createPlayerState({ name: 'Vito Marrone', avatar: { seed: 1, gender: 'm' }, now: T0, rng: seededRandom(1) });
    await store.createPlayer({ id: 'p1', name: 'Vito Marrone', passHash: await hashPassword('old-secret'), avatar: state.avatar, state, now: T0 });
    await store.createSession('tok-a', 'p1', T0, T0 + 1e9);
    await store.createSession('tok-b', 'p1', T0, T0 + 1e9);

    const r = await resetPassword(store, 'vito marrone:new: pass word');
    assert.deepEqual(r, { ok: true, name: 'Vito Marrone', sessions: 2 });
    const row = await store.getPlayer('p1');
    assert.equal(await verifyPassword('new: pass word', row.pass_hash), true, 'everything after the first colon is the password');
    assert.equal(await verifyPassword('old-secret', row.pass_hash), false);
    assert.equal(await store.getSession('tok-a', T0), undefined);

    assert.equal((await resetPassword(store, 'Nobody Here:longenough')).ok, false);
    assert.equal((await resetPassword(store, 'Vito Marrone:short')).ok, false);
    assert.equal((await resetPassword(store, 'no colon at all')).ok, false);
    assert.equal(await verifyPassword('new: pass word', (await store.getPlayer('p1')).pass_hash), true, 'failed resets change nothing');
  } finally {
    await db.close();
    tmp.cleanup();
  }
});
