import bcrypt from 'bcryptjs';
import { loadLocalEnv } from '../utils/env.js';
import { openDatabase, resolveDbPath } from './connection.js';
import { runMigrations } from './migrate.js';

loadLocalEnv();

/**
 * Sets (or resets) the Access ID and passphrase on a single-ledger SQLite database.
 * Useful when a household moves their standalone `tracker.db` from a Cloudflare-managed
 * multi-household instance onto their own self-hosted passphrase instance.
 */
const [, , argUsername, argPassword] = process.argv;
const username = (argUsername || process.env.APP_USERNAME || '').trim();
const password = argPassword || process.env.APP_PASSWORD || '';

if (!username || username.length < 4 || !password || password.length < 8) {
  console.error(
    'Usage: node src/server/db/cli-set-credentials.js <access-id (min 4 chars)> <passphrase (min 8 chars)>'
  );
  console.error('Or set APP_USERNAME and APP_PASSWORD in .env / environment.');
  process.exit(1);
}

const dbPath = resolveDbPath();
const db = openDatabase(dbPath);
try {
  runMigrations(db);
  const existing = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (!existing) {
    throw new Error('Database has no app_settings row. Run `npm run db:init-live` first.');
  }
  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare(`
    UPDATE app_settings
    SET username = ?, password_hash = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(username, passwordHash);
  console.log(`Updated Access ID ("${username}") and passphrase in ${dbPath}`);
} finally {
  db.close();
}
