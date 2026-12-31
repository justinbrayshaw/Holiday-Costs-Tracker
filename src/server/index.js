import path from 'node:path';
import { loadLocalEnv } from './utils/env.js';
import { openDatabase } from './db/connection.js';
import { runMigrations } from './db/migrate.js';
import { initLiveDatabase } from './db/seed.js';
import { bootstrapAdminUser, openRegistryDatabase } from './db/registry.js';
import { HouseholdDbManager } from './db/householdManager.js';
import {
  normalizeTeamDomain,
  resolveAllowVideoUploads,
  resolveAuthMode,
  resolveDataDir,
  resolveUploadQuotaBytes,
} from './utils/config.js';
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
const authMode = resolveAuthMode();
const allowVideoUploads = resolveAllowVideoUploads(process.env.ALLOW_VIDEO_UPLOADS, authMode);
const uploadQuotaBytes = resolveUploadQuotaBytes(process.env.HOUSEHOLD_UPLOAD_QUOTA_MB, authMode);

let db = null;
let registryDb = null;
let householdManager = null;

if (authMode === 'cloudflare') {
  const isProd = process.env.NODE_ENV === 'production';
  const teamDomain = normalizeTeamDomain(process.env.CF_ACCESS_TEAM_DOMAIN);
  const audience = (process.env.CF_ACCESS_AUD || '').trim();

  if (isProd && (!teamDomain || !audience)) {
    throw new Error(
      'FATAL: CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD must be set in production when AUTH_MODE=cloudflare'
    );
  }

  const dataDir = resolveDataDir();
  registryDb = openRegistryDatabase(path.join(dataDir, 'households.db'));
  householdManager = new HouseholdDbManager({ dataDir });

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_EMAIL.trim()) {
    const adminUser = bootstrapAdminUser(registryDb, {
      adminEmail: process.env.ADMIN_EMAIL,
      adminName: process.env.ADMIN_NAME || 'Admin',
      sandboxHouseholdName: process.env.ADMIN_SANDBOX_HOUSEHOLD_NAME || 'Admin Sandbox',
    });
    if (adminUser?.household_slug) {
      householdManager.ensureHouseholdDb(adminUser.household_slug);
      console.log(
        `Cloudflare Access mode ready — admin "${adminUser.email}" assigned to "${adminUser.household_name}" (${adminUser.household_slug}).`
      );
    }
  } else {
    const adminCount = registryDb
      .prepare('SELECT COUNT(*) AS count FROM users WHERE is_admin = 1 AND is_active = 1')
      .get().count;
    if (adminCount === 0) {
      console.warn(
        'WARNING: No active admin user exists in households.db yet. Set ADMIN_EMAIL or run cli-households.js to add one.'
      );
    }
  }
} else {
  db = openDatabase();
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
}

const app = createApp({
  db,
  authMode,
  registryDb,
  householdManager,
  allowVideoUploads,
  uploadQuotaBytes,
});
const server = app.listen(port, () => {
  console.log(
    `Holiday Costs Tracker (${authMode} mode) listening on http://localhost:${port}`
  );
});

/**
 * Gracefully drains HTTP connections and closes all SQLite handles on SIGINT/SIGTERM.
 * Closes idle keep-alive sockets immediately and forces exit after 5s so Docker restarts
 * checkpoint SQLite WAL cleanly instead of hitting SIGKILL.
 */
let shuttingDown = false;
let dbClosed = false;
function closeDbSafely() {
  if (dbClosed) return;
  dbClosed = true;
  try {
    householdManager?.closeAll();
  } catch (err) {
    console.error('Error closing household SQLite databases during shutdown:', err);
  }
  try {
    registryDb?.close();
  } catch (err) {
    console.error('Error closing registry SQLite database during shutdown:', err);
  }
  try {
    db?.close();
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
