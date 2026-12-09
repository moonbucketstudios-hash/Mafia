// Repository: every SQL statement the app runs, on top of the async adapter from db.js.
import { empireValue, totalCash, rankForRespect } from '../shared/formulas.js';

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
        `INSERT INTO players (id, name, name_lower, pass_hash, created_at, last_active, last_tick, score, cash, crew_count, rank_index, avatar, state, version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [id, name, nameKey(name), passHash, now, c.lastActive, c.lastTick, c.score, c.cash, c.crewCount, c.rankIndex, JSON.stringify(avatar), JSON.stringify(state)]
      );
    },
    async getPlayer(id) {
      return db.get('SELECT * FROM players WHERE id = ?', [id]);
    },
    async getPlayerByName(name) {
      return db.get('SELECT * FROM players WHERE name_lower = ?', [nameKey(name)]);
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
    /** Players who still have passive income to accrue and were not ticked recently. */
    async stalePlayers(now, capMs, minAgeMs, limit) {
      return db.all(
        'SELECT id FROM players WHERE last_tick < last_active + ? AND last_tick < ? ORDER BY last_tick ASC LIMIT ?',
        [capMs, now - minAgeMs, limit]
      );
    },

    // ── sessions ──
    async createSession(tokenHash, playerId, now, expiresAt) {
      await db.run('INSERT INTO sessions (token_hash, player_id, created_at, expires_at) VALUES (?, ?, ?, ?)', [tokenHash, playerId, now, expiresAt]);
    },
    async getSession(tokenHash, now) {
      return db.get('SELECT token_hash, player_id, created_at, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?', [tokenHash, now]);
    },
    async extendSession(tokenHash, expiresAt) {
      await db.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', [expiresAt, tokenHash]);
    },
    async deleteSession(tokenHash) {
      await db.run('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
    },
    async deleteExpiredSessions(now) {
      const r = await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now]);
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

/** Case-insensitive uniqueness key for player names. */
export function nameKey(name) {
  return String(name).normalize('NFKC').toLowerCase();
}
