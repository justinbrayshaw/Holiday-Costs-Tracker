import { loadLocalEnv } from './utils/env.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { initLiveDatabase } from './db/seed.js';
import { createApp } from './app.js';

loadLocalEnv();

const INSECURE_DEFAULT_PASSWORDS = new Set([
  'holiday-setup-change-me',
  'change-me-please',
]);

function parsePortEnv(value, fallback = 3001) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return fallback;
  }
  const trimmed = String(value).trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid PORT="${value}": expected a positive integer`);
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT="${value}": expected an integer between 1 and 65535`);
  }
  return parsed;
}

const port = parsePortEnv(process.env.PORT, 3001);
const db = openDatabase();

runMigrations(db);
const existingSettings = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
if (!existingSettings) {
  // Never silently initialize a fresh production database with a documented placeholder passphrase.
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.APP_PASSWORD || INSECURE_DEFAULT_PASSWORDS.has(process.env.APP_PASSWORD))
  ) {
    db.close();
    throw new Error(
      'APP_PASSWORD must be set to a strong passphrase before booting a fresh production database'
    );
  }
  initLiveDatabase(db);
  console.log('Initialized default app_settings row for fresh database.');
}

const app = createApp({ db });
const server = app.listen(port, () => {
  console.log(`Holiday Costs Tracker listening on http://localhost:${port}`);
});

/**
 * Gracefully drains HTTP connections and closes the SQLite handle on SIGINT/SIGTERM.
 * Closes idle keep-alive sockets immediately and forces exit after 5s so Docker restarts
 * checkpoint the SQLite WAL cleanly instead of hitting SIGKILL.
 */
let shuttingDown = false;
let dbClosed = false;
function closeDbSafely() {
  if (dbClosed) return;
  dbClosed = true;
  try {
    db.close();
  } catch (err) {
    console.error('Error closing SQLite database during shutdown:', err);
  }
}

function shutdown() {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  const forceTimer = setTimeout(() => {
    closeDbSafely();
    process.exit(0);
  }, 5_000);
  forceTimer.unref();

  server.close(() => {
    clearTimeout(forceTimer);
    closeDbSafely();
    process.exit(0);
  });
  server.closeIdleConnections?.();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
