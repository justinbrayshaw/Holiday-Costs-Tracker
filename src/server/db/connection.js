import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Resolves the target SQLite database path (or `:memory:` for tests).
 */
export function resolveDbPath(customPath) {
  if (customPath === ':memory:') return ':memory:';
  const rawPath = customPath || process.env.DB_PATH || './data/holiday-tracker.db';
  return path.resolve(process.cwd(), rawPath);
}

/**
 * Opens a `better-sqlite3` connection with foreign-key enforcement,
 * WAL mode for file-backed databases, and a 5s busy timeout.
 */
export function openDatabase(customPath) {
  const dbPath = resolveDbPath(customPath);

  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('busy_timeout = 5000');
  return db;
}
