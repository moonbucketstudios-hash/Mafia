// Repository: every SQL statement the app runs, on top of the async adapter from db.js.
import { empireValue, totalCash, rankForRespect } from '../shared/formulas.js';
import { nameKey, nameSkeleton } from './identity.js';

export { nameKey } from './identity.js';

/** Denormalized leaderboard columns derived from a player state. */
export function scoreColumns(state) {
  return {
    score: empireValue(state).total,
    cash: Math.round(totalCash(state)),
    crewCount: (state.crew || []).length,
    rankIndex: rankForRespect(state.respect || 0).index,
    lastActive: state.lastActive || 0,
    lastTick: state.lastTick || 0
  };
}

const ORDER = 'score DESC, created_at ASC, id ASC';

export function createStore(db) {
  return {
    db,

    // ── players ──
    async createPlayer({ id, name, passHash, avatar, state, now }) {
      const c = scoreColumns(state);
      await db.run(
        `INSERT INTO players (id, name, name_lower, name_skel, pass_hash, created_at, last_active, last_tick, score, cash, crew_count, rank_index, avatar, state, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, name, nameKey(name), nameSkeleton(name), passHash, now, c.lastActive, c.lastTick, c.score, c.cash, c.crewCount, c.rankIndex, JSON.stringify(avatar), JSON.stringify(state)]
      );
    },
    /** A player whose name looks the same as `name` on screen (look-alike letters), if any. */
    async getPlayerBySkeleton(name) {
      return db.get('SELECT id, name FROM players WHERE name_skel = ? LIMIT 1', [nameSkeleton(name)]);
    },
    async getPlayer(id) {
      return db.get('SELECT * FROM players WHERE id = ?', [id]);
    },
    async getPlayerByName(name) {
      return db.get('SELECT * FROM players WHERE name_lower = ?', [nameKey(name)]);
    },
    /** Replaces a player's password hash (operator password reset). */
    async setPassword(id, passHash) {
      const r = await db.run('UPDATE players SET pass_hash = ? WHERE id = ?', [passHash, id]);
      return r.changes;
    },
    /** Optimistic write. Returns false if someone else saved first (version moved). */
    async savePlayer(id, version, state) {
      const c = scoreColumns(state);
      const r = await db.run(
        `UPDATE players SET state = ?, score = ?, cash = ?, crew_count = ?, rank_index = ?, last_active = ?, last_tick = ?, version = version + 1
         WHERE id = ? AND version = ?`,
        [JSON.stringify(state), c.score, c.cash, c.crewCount, c.rankIndex, c.lastActive, c.lastTick, id, version]
      );
      return r.changes === 1;
    },
    async countPlayers() {
      const r = await db.get('SELECT COUNT(*) AS n FROM players');
      return Number(r?.n || 0);
    },
    /** 1-based leaderboard position of a player row (same ordering as the board). */
    async positionOf(row) {
      if (!row) return null;
      const r = await db.get(
        `SELECT COUNT(*) AS n FROM players
         WHERE score > ? OR (score = ? AND (created_at < ? OR (created_at = ? AND id < ?)))`,
        [row.score, row.score, row.created_at, row.created_at, row.id]
      );
      return Number(r?.n || 0) + 1;
    },
    async leaderboard(limit) {
      return db.all(`SELECT id, name, rank_index, score, cash, crew_count, avatar, created_at FROM players ORDER BY ${ORDER} LIMIT ?`, [limit]);
    },
    async topPlayer() {
      return db.get(`SELECT id, name, score FROM players ORDER BY ${ORDER} LIMIT 1`);
    },
    /**
     * Players who still have passive income to accrue and were not ticked recently. Only players active within
     * the offline cap (+ a day of slack for downtime) can still accrue, so the last_active index bounds the scan
     * to recently active players instead of the whole table. Anyone older is brought up to date on their next read.
     */
    async stalePlayers(now, capMs, minAgeMs, limit) {
      return db.all(
        'SELECT id FROM players WHERE last_active > ? AND last_tick < last_active + ? AND last_tick < ? ORDER BY last_tick ASC LIMIT ?',
        [now - capMs - 24 * 3_600_000, capMs, now - minAgeMs, limit]
      );
    },
    /**
     * Deletes accounts that never did anything (no action since sign-up, nothing earned or spent, no crew) and are
     * older than `olderThan`: spam and bounced sign-ups. Their sessions and Wire lines go with them.
     * Returns the number of players removed.
     */
    async pruneGhosts(olderThan, startCash, limit = 500) {
      const rows = await db.all(
        'SELECT id FROM players WHERE created_at < ? AND last_active <= created_at AND crew_count = 0 AND score <= ? LIMIT ?',
        [olderThan, startCash, limit]
      );
      let removed = 0;
      for (const { id } of rows) {
        await db.transaction(async (tx) => {
          // Re-checked in the DELETE itself: the player may have acted since the SELECT.
          const d = await tx.run('DELETE FROM players WHERE id = ? AND last_active <= created_at AND crew_count = 0 AND score <= ?', [id, startCash]);
          if (!d.changes) return;
          removed += 1;
          await tx.run('DELETE FROM sessions WHERE player_id = ?', [id]);
          await tx.run('DELETE FROM wire WHERE player_id = ?', [id]);
        });
      }
      return removed;
    },

    // ── sessions ──
    async createSession(tokenHash, playerId, now, expiresAt) {
      await db.run('INSERT INTO sessions (token_hash, player_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [tokenHash, playerId, now, expiresAt]);
    },
    /** A live session: not expired and created after `createdAfter` (the absolute lifetime limit). */
    async getSession(tokenHash, now, createdAfter = -Infinity) {
      return db.get(
        'SELECT token_hash, player_id, created_at, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ? AND created_at > ?',
        [tokenHash, now, Number.isFinite(createdAfter) ? Math.floor(createdAfter) : -1]
      );
    },
    async extendSession(tokenHash, expiresAt) {
      await db.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', [expiresAt, tokenHash]);
    },
    async deleteSession(tokenHash) {
      await db.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
    },
    /** Signs a player out everywhere. Returns the number of sessions removed. */
    async deletePlayerSessions(playerId) {
      const r = await db.run('DELETE FROM sessions WHERE player_id = ?', [playerId]);
      return r.changes;
    },
    /** Keeps `keepToken` plus the newest `keep - 1` other sessions of a player; older sign-ins are revoked. */
    async trimSessions(playerId, keepToken, keep) {
      const r = await db.run(
        `DELETE FROM sessions WHERE player_id = ? AND token_hash <> ? AND token_hash NOT IN (
           SELECT token_hash FROM sessions WHERE player_id = ? AND token_hash <> ? ORDER BY created_at DESC, token_hash DESC LIMIT ?
         )`,
        [playerId, keepToken, playerId, keepToken, Math.max(0, keep - 1)]
      );
      return r.changes;
    },
    async deleteExpiredSessions(now, createdBefore = -Infinity) {
      const r = await db.run('DELETE FROM sessions WHERE expires_at <= ? OR created_at <= ?', [now, Number.isFinite(createdBefore) ? Math.floor(createdBefore) : -1]);
      return r.changes;
    },

    // ── the wire ──
    async addWire(items, playerId, playerName, now) {
      for (const it of items) {
        await db.run('INSERT INTO wire (created_at, player_id, player_name, kind, text) VALUES (?, ?, ?, ?, ?)', [now, playerId, playerName, it.kind, it.text]);
      }
    },
    async listWire(limit) {
      return db.all('SELECT id, created_at, player_id, player_name, kind, text FROM wire ORDER BY id DESC LIMIT ?', [limit]);
    },
    async pruneWire(keep) {
      const r = await db.get('SELECT id FROM wire ORDER BY id DESC LIMIT 1 OFFSET ?', [keep]);
      if (!r) return 0;
      const d = await db.run('DELETE FROM wire WHERE id <= ?', [r.id]);
      return d.changes;
    }
  };
}
