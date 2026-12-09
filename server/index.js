// RED LEDGER server entry point: validates content, opens the database, serves the app, runs the sweep.
import { pathToFileURL } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './routes.js';
import { validateContent } from './game/events.js';

export { createApp } from './routes.js';

const SWEEP_MS = 5 * 60_000;

export async function main() {
  // Fail fast on broken narrative content: better a crash at boot than a 500 in the middle of a dialogue.
  validateContent();

  const db = await openDb();
  const app = createApp({ db });
  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => {
    const where = process.env.DATABASE_URL ? 'Postgres' : `SQLite (${process.env.DB_PATH || 'data/redledger.db'})`;
    console.log(`[red-ledger] listening on http://localhost:${port} · ${where}${process.env.RL_DEV === '1' && process.env.NODE_ENV !== 'production' ? ' · dev endpoints ON' : ''}`);
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let sweeping = false;
  const runSweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      const { ticked } = await app.locals.sweep();
      if (ticked) console.log(`[sweep] ticked ${ticked} player(s)`);
    } catch (e) {
      console.error('[sweep] failed:', e);
    } finally {
      sweeping = false;
    }
  };
  const sweepTimer = setInterval(runSweep, SWEEP_MS);
  sweepTimer.unref();
  setTimeout(runSweep, 15_000).unref(); // catch up soon after a restart

  let stopping = false;
  const shutdown = async (signal) => {
    if (stopping) return;
    stopping = true;
    console.log(`[red-ledger] ${signal}: shutting down`);
    clearInterval(sweepTimer);
    const force = setTimeout(() => {
      console.error('[red-ledger] forced exit after timeout');
      process.exit(1);
    }, 10_000);
    force.unref();
    const closed = new Promise((r) => server.close(r));
    server.closeIdleConnections?.();
    try {
      await closed; // in-flight requests finish first
      await app.locals.idle();
      await db.close();
    } catch (e) {
      console.error('[red-ledger] error during shutdown:', e);
    }
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return { app, server, db };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e?.message || e);
    process.exit(1);
  });
}
