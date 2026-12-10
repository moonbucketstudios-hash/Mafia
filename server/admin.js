// Operator tools that run at server start, driven by environment variables (no HTTP surface).
import { normalizeName, validatePassword, hashPassword } from './auth.js';

/**
 * Password reset for a forgotten password: RESET_PASSWORD="Player Name:new password".
 * Player names cannot contain ':', so everything after the first ':' is the password.
 * Sets the new password and signs that player out everywhere. Never logs the password.
 * @returns {Promise<{ok: true, name: string, sessions: number} | {ok: false, error: string}>}
 */
export async function resetPassword(store, spec) {
  const raw = String(spec ?? '');
  const at = raw.indexOf(':');
  if (at < 1) return { ok: false, error: 'RESET_PASSWORD must look like "Player Name:new password".' };
  const name = normalizeName(raw.slice(0, at));
  const password = raw.slice(at + 1);
  const bad = validatePassword(password);
  if (bad) return { ok: false, error: bad };
  const row = await store.getPlayerByName(name);
  if (!row) return { ok: false, error: `No player named "${name}".` };
  await store.setPassword(row.id, await hashPassword(password));
  const sessions = await store.deletePlayerSessions(row.id);
  return { ok: true, name: row.name, sessions };
}
