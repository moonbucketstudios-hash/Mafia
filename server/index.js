// RED LEDGER server entry point: validates content, opens the database, serves the app, runs the sweep.
import { pathToFileURL } from 'node:url';
import { openDb } from './db.js';
import { createApp, runtimeFlags } from './routes.js';
import { validateContent } from './game/events.js';
import { createStore } from './store.js';
import { resetPassword } from './admin.js';

export { createApp } from './routes.js';

const SWEEP_MS = 5 * 60_000;

export async function main() {
  // Fail fast on broken narrative content: better a crash at boot than a 500 in the middle of a dialogue.
  validateContent();

  const flags = runtimeFlags();
  if (flags.devBlocked) {
    console.warn(`[red-ledger] !!! RL_DEV=1 IGNORED: ${flags.devBlocked}. Cheat endpoints stay OFF; RL_DEV is for local testing only. !!!`);
  }
  const secureCookies = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE !== '0' : flags.production;
  if (flags.production && secureCookies && !flags.trustProxy) {
    console.warn('[red-ledger] Production cookies are Secure, and browsers only keep them over HTTPS. Serve the game through a TLS reverse proxy (and set TRUST_PROXY=1), or nobody can stay signed in.');
  }
  if (flags.trustProxy === true) {
    console.warn('[red-ledger] TRUST_PROXY=true trusts every X-Forwarded-For hop, so clients can pick their own IP. Prefer a hop count (e.g. 1).');
  }
  const db = await openDb();
  if (process.env.RESET_PASSWORD) {
    const r = await resetPassword(createStore(db), process.env.RESET_PASSWORD);
    if (r.ok) console.warn(`[red-ledger] RESET_PASSWORD: new password set for "${r.name}" (${r.sessions} sign-in(s) ended). Remove RESET_PASSWORD from the environment now, or every restart resets it again.`);
    else console.error(`[red-ledger] RESET_PASSWORD ignored: ${r.error}`);
  }
  const app = createApp({ db, ...flags });
  const port = Number(process.env.PORT) || 3000;
  const server = app.listen(port, () => {
    const where = process.env.DATABASE_URL ? 'Postgres' : `SQLite (${process.env.DB_PATH || 'data/redledger.db'})`;
    const proxy = flags.trustProxy ? ` · trust proxy ${JSON.stringify(flags.trustProxy)}` : '';
    console.log(`[red-ledger] listening on http://localhost:${port} · ${where}${proxy}${app.locals.dev ? ' · dev endpoints ON (cheats enabled)' : ''}`);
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
