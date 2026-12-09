// Database adapter with one async API for both backends:
//   SQLite (default) via the built-in node:sqlite, file from DB_PATH or data/redledger.db, WAL mode.
//   Postgres via `pg` when DATABASE_URL is set.
// SQL is written with `?` placeholders; they are translated to $1..$n for Postgres.
//
//   db.get(sql, params)  → first row or undefined
//   db.all(sql, params)  → rows
//   db.run(sql, params)  → { changes, lastId }
//   db.transaction(async (tx) => …) → tx has get/all/run; commits on success, rolls back on throw
//   db.close()
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { fileURLToPath } from 'node:url';
import { nameSkeleton } from './identity.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Translates `?` placeholders to `$1..$n`, leaving quoted strings alone. */
export function toPgPlaceholders(sql) {
  let out = '';
  let n = 0;
  let quote = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (quote) {
      out += ch;
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
    } else if (ch === '?') {
      out += `$${++n}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function schema(dialect) {
  const serial = dialect === 'pg' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  return [
    `CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_lower TEXT NOT NULL UNIQUE,
      pass_hash TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      last_active BIGINT NOT NULL,
      last_tick BIGINT NOT NULL,
      score DOUBLE PRECISION NOT NULL DEFAULT 0,
      cash DOUBLE PRECISION NOT NULL DEFAULT 0,
      crew_count INTEGER NOT NULL DEFAULT 0,
      rank_index INTEGER NOT NULL DEFAULT 0,
      avatar TEXT NOT NULL,
      state TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    )`,
    'CREATE INDEX IF NOT EXISTS players_score_idx ON players (score)',
    // The Ledger order (leaderboard, #1 lookup, positions): an index walk instead of a full scan + sort.
    'CREATE INDEX IF NOT EXISTS players_board_idx ON players (score DESC, created_at ASC, id ASC)',
    'CREATE INDEX IF NOT EXISTS players_last_active_idx ON players (last_active)',
    `CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      player_id TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS sessions_player_idx ON sessions (player_id)',
    'CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at)',
    `CREATE TABLE IF NOT EXISTS wire (
      id ${serial},
      created_at BIGINT NOT NULL,
      player_id TEXT,
      player_name TEXT,
      kind TEXT NOT NULL,
      text TEXT NOT NULL
    )`,
    'CREATE INDEX IF NOT EXISTS wire_created_idx ON wire (created_at)',
    'CREATE INDEX IF NOT EXISTS wire_player_idx ON wire (player_id)'
  ];
}

/**
 * Upgrades an existing database in place. Runs after schema() on every start; every step is idempotent.
 *   1. players.name_skel: look-alike key of the name (see identity.js), filled in for rows that predate it.
 */
async function migrate(api, { hasColumn }) {
  if (api.dialect === 'pg') await api.exec('ALTER TABLE players ADD COLUMN IF NOT EXISTS name_skel TEXT');
  else if (!(await hasColumn('players', 'name_skel'))) await api.exec('ALTER TABLE players ADD COLUMN name_skel TEXT');
  await api.exec('CREATE INDEX IF NOT EXISTS players_skel_idx ON players (name_skel)');
  const rows = await api.all('SELECT id, name FROM players WHERE name_skel IS NULL');
  if (rows.length) {
    await api.transaction(async (tx) => {
      for (const r of rows) await tx.run('UPDATE players SET name_skel = ? WHERE id = ?', [nameSkeleton(r.name), r.id]);
    });
  }
}

// ───────────────────────────── SQLite ─────────────────────────────

async function loadSqlite() {
  // node:sqlite prints an ExperimentalWarning on load in Node 22; it is expected here, so keep logs clean.
  const original = process.emitWarning;
  process.emitWarning = function (warning, ...rest) {
    const msg = typeof warning === 'string' ? warning : warning?.message;
    if (msg && /SQLite/i.test(msg)) return;
    return original.call(process, warning, ...rest);
  };
  try {
    return await import('node:sqlite');
  } finally {
    process.emitWarning = original;
  }
}

async function openSqlite(file) {
  const { DatabaseSync } = await loadSqlite();
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const conn = new DatabaseSync(file);
  if (file !== ':memory:') conn.exec('PRAGMA journal_mode = WAL');
  conn.exec('PRAGMA synchronous = NORMAL');
  conn.exec('PRAGMA busy_timeout = 5000');
  conn.exec('PRAGMA foreign_keys = ON');

  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = conn.prepare(sql);
      cache.set(sql, s);
      if (cache.size > 200) cache.delete(cache.keys().next().value);
    }
    return s;
  };
  const norm = (params) => (params || []).map((p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p));
  const plain = (row) => (row ? { ...row } : row);

  // One connection: while a transaction is open, other callers wait so their statements don't land inside it.
  const txContext = new AsyncLocalStorage();
  let txTail = Promise.resolve();
  const gate = async () => {
    if (txContext.getStore()) return;
    // Wait until no transaction is pending (loop: another may start while we wait).
    let tail;
    do {
      tail = txTail;
      await tail;
    } while (tail !== txTail);
  };

  const api = {
    dialect: 'sqlite',
    async get(sql, params) {
      await gate();
      return plain(stmt(sql).get(...norm(params)));
    },
    async all(sql, params) {
      await gate();
      return stmt(sql).all(...norm(params)).map(plain);
    },
    async run(sql, params) {
      await gate();
      const r = stmt(sql).run(...norm(params));
      return { changes: Number(r.changes), lastId: r.lastInsertRowid != null ? Number(r.lastInsertRowid) : null };
    },
    async exec(sql) {
      await gate();
      conn.exec(sql);
    },
    async transaction(fn) {
      if (txContext.getStore()) return fn(api); // nested: join the outer transaction
      const prev = txTail;
      let release;
      txTail = new Promise((r) => { release = r; });
      await prev;
      try {
        return await txContext.run(true, async () => {
          conn.exec('BEGIN IMMEDIATE');
          try {
            const out = await fn(api);
            conn.exec('COMMIT');
            return out;
          } catch (e) {
            try { conn.exec('ROLLBACK'); } catch { /* already rolled back */ }
            throw e;
          }
        });
      } finally {
        release();
      }
    },
    async close() {
      await gate();
      conn.close();
    }
  };
  for (const sql of schema('sqlite')) conn.exec(sql);
  await migrate(api, {
    hasColumn: async (table, col) => conn.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)
  });
  return api;
}

// ───────────────────────────── Postgres ─────────────────────────────

async function openPg(url) {
  const pg = (await import('pg')).default;
  const types = {
    getTypeParser(oid, format) {
      if (oid === 20) return (v) => (v === null ? null : Number(v)); // BIGINT / COUNT(*) → number
      return pg.types.getTypeParser(oid, format);
    }
  };
  const ssl = /sslmode=(require|verify)/.test(url) ? { rejectUnauthorized: !/sslmode=require/.test(url) } : undefined;
  const pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_MAX) || 10, types, ssl });
  pool.on('error', (e) => console.error('[db] idle client error:', e.message));

  const wrap = (q) => ({
    dialect: 'pg',
    async get(sql, params) {
      const r = await q(toPgPlaceholders(sql), params || []);
      return r.rows[0];
    },
    async all(sql, params) {
      const r = await q(toPgPlaceholders(sql), params || []);
      return r.rows;
    },
    async run(sql, params) {
      let text = toPgPlaceholders(sql);
      const isInsert = /^\s*insert\s/i.test(text) && !/\breturning\b/i.test(text);
      if (isInsert && /^\s*insert\s+into\s+wire\b/i.test(text)) text += ' RETURNING id';
      const r = await q(text, params || []);
      return { changes: r.rowCount ?? 0, lastId: r.rows?.[0]?.id ?? null };
    },
    async exec(sql) {
      await q(sql, []);
    }
  });

  const api = {
    ...wrap((text, params) => pool.query(text, params)),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const tx = { ...wrap((text, params) => client.query(text, params)), transaction: (f) => f(tx) };
        const out = await fn(tx);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        try { await client.query('ROLLBACK'); } catch { /* connection may be gone */ }
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    }
  };
  for (const sql of schema('pg')) await pool.query(sql);
  await migrate(api, { hasColumn: async () => true });
  return api;
}

/**
 * Opens the database and creates the schema.
 * @param {{ url?: string, path?: string }} [opts] url = Postgres connection string; path = SQLite file
 */
export async function openDb({ url = process.env.DATABASE_URL, path = process.env.DB_PATH } = {}) {
  if (url) return openPg(url);
  const file = path === ':memory:' ? path : resolve(ROOT, path || 'data/redledger.db');
  return openSqlite(file);
}
