import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const SLUG_RE = /^hh-[a-f0-9]{8,16}$/;

/**
 * Generates an immutable, filesystem-safe household directory slug (`hh-<8 hex>`).
 */
export function generateHouseholdSlug() {
  return `hh-${crypto.randomBytes(4).toString('hex')}`;
}

export function isValidHouseholdSlug(slug) {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

/**
 * Normalizes an email address for case-insensitive lookup and storage.
 */
export function normalizeEmail(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

/**
 * Opens (or creates) the multi-household registry SQLite database (`households.db`)
 * and initializes its tables and indexes idempotently.
 */
export function openRegistryDatabase(dbPath) {
  if (!dbPath) {
    throw new Error('openRegistryDatabase requires a dbPath (or ":memory:")');
  }
  const resolvedPath = dbPath === ':memory:' ? ':memory:' : path.resolve(dbPath);

  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new Database(resolvedPath);
  db.pragma('foreign_keys = ON');
  if (resolvedPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }
  db.pragma('busy_timeout = 5000');

  db.exec(`
    CREATE TABLE IF NOT EXISTS households (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      slug        TEXT NOT NULL UNIQUE,
      name        TEXT NOT NULL,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      archived_at TEXT NULL,
      created_at  TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      email        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      household_id INTEGER NULL REFERENCES households(id) ON DELETE SET NULL,
      is_admin     INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
      is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      last_seen_at TEXT NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_users_household_id ON users(household_id);
  `);

  return db;
}

/**
 * Ensures at least one active admin user (with a sandbox household) exists on first boot
 * when `adminEmail` is provided. Idempotent across restarts.
 */
export function bootstrapAdminUser(
  registryDb,
  {
    adminEmail,
    adminName = 'Admin',
    sandboxHouseholdName = 'Admin Sandbox',
  } = {}
) {
  const normalized = normalizeEmail(adminEmail);
  if (!normalized) {
    return null;
  }

  const existing = registryDb
    .prepare('SELECT * FROM users WHERE lower(email) = ?')
    .get(normalized);

  if (existing) {
    if (!existing.is_admin || !existing.is_active) {
      registryDb
        .prepare(
          "UPDATE users SET is_admin = 1, is_active = 1, updated_at = datetime('now') WHERE id = ?"
        )
        .run(existing.id);
    }
    if (!existing.household_id) {
      const household = createHouseholdRecord(registryDb, { name: sandboxHouseholdName });
      registryDb
        .prepare(
          "UPDATE users SET household_id = ?, updated_at = datetime('now') WHERE id = ?"
        )
        .run(household.id, existing.id);
    }
    return findUserWithHouseholdByEmail(registryDb, normalized);
  }

  const tx = registryDb.transaction(() => {
    const household = createHouseholdRecord(registryDb, { name: sandboxHouseholdName });
    registryDb
      .prepare(`
        INSERT INTO users (email, display_name, household_id, is_admin, is_active)
        VALUES (?, ?, ?, 1, 1)
      `)
      .run(normalized, String(adminName || 'Admin').trim() || 'Admin', household.id);
  });
  tx();

  return findUserWithHouseholdByEmail(registryDb, normalized);
}

/**
 * Creates a new household record with a unique immutable slug.
 */
export function createHouseholdRecord(registryDb, { name }) {
  const trimmedName = String(name || '').trim();
  if (!trimmedName) {
    throw new Error('Household name is required');
  }

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const slug = generateHouseholdSlug();
    try {
      const info = registryDb
        .prepare('INSERT INTO households (slug, name) VALUES (?, ?)')
        .run(slug, trimmedName);
      return registryDb
        .prepare('SELECT * FROM households WHERE id = ?')
        .get(info.lastInsertRowid);
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed: households.slug')) {
        continue;
      }
      throw err;
    }
  }
  throw new Error('Failed to generate unique household slug');
}

/**
 * Looks up a user by email together with their assigned household details.
 */
export function findUserWithHouseholdByEmail(registryDb, rawEmail) {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;

  return (
    registryDb
      .prepare(`
        SELECT
          u.id,
          u.email,
          u.display_name,
          u.household_id,
          u.is_admin,
          u.is_active,
          u.last_seen_at,
          u.created_at,
          u.updated_at,
          h.slug AS household_slug,
          h.name AS household_name,
          h.is_archived AS household_is_archived
        FROM users u
        LEFT JOIN households h ON h.id = u.household_id
        WHERE lower(u.email) = ?
      `)
      .get(email) || null
  );
}

/**
 * Lists households (active by default, or including archived when requested).
 */
export function listHouseholds(registryDb, { includeArchived = false } = {}) {
  const whereClause = includeArchived ? '' : 'WHERE is_archived = 0';
  return registryDb
    .prepare(`SELECT * FROM households ${whereClause} ORDER BY is_archived ASC, name COLLATE NOCASE ASC, id ASC`)
    .all();
}

/**
 * Lists all users ordered by admin status and display name.
 */
export function listUsers(registryDb) {
  return registryDb
    .prepare(`
      SELECT
        u.*,
        h.name AS household_name,
        h.slug AS household_slug,
        h.is_archived AS household_is_archived
      FROM users u
      LEFT JOIN households h ON h.id = u.household_id
      ORDER BY u.is_admin DESC, u.is_active DESC, u.display_name COLLATE NOCASE ASC, u.id ASC
    `)
    .all();
}

/**
 * Records a user's last-seen timestamp (UTC ISO string).
 */
export function touchUserLastSeen(registryDb, userId) {
  registryDb
    .prepare("UPDATE users SET last_seen_at = datetime('now') WHERE id = ?")
    .run(userId);
}
