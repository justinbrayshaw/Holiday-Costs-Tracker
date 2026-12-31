import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';
import { isValidHouseholdSlug } from './registry.js';
import { localTodayIsoDate } from '../services/dateUtils.js';

/**
 * Initializes a brand-new Cloudflare-managed household ledger database with an empty
 * ledger starting today at £0.00 and an unusable placeholder password hash.
 */
export function initHouseholdLedgerDb(db, { startingBalanceDate = localTodayIsoDate() } = {}) {
  const existing = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (existing) {
    return;
  }

  // Never matches bcrypt.compare() — ensures a raw household DB copied out to a
  // passphrase-mode host cannot be logged into with any guessable password until
  // credentials are explicitly set via cli-set-credentials.js.
  const unusablePlaceholder = `!cloudflare-managed:${crypto.randomBytes(24).toString('hex')}`;

  db.prepare(`
    INSERT INTO app_settings (
      id, username, password_hash, starting_balance_pence, starting_balance_date,
      low_balance_warning_pence, default_horizon_months, updated_at
    ) VALUES (1, ?, ?, 0, ?, 0, 60, datetime('now'))
  `).run('cloudflare-managed', unusablePlaceholder, startingBalanceDate);
}

/**
 * Manages isolated per-household SQLite ledger databases and upload directories under
 * `<dataDir>/households/<slug>/` with lazy opening, caching, safe archiving, and clean shutdown.
 */
export class HouseholdDbManager {
  constructor({ dataDir }) {
    if (!dataDir || typeof dataDir !== 'string') {
      throw new Error('HouseholdDbManager requires a writable dataDir path');
    }
    this.dataDir = path.resolve(dataDir);
    this.householdsRoot = path.join(this.dataDir, 'households');
    this.archivedRoot = path.join(this.dataDir, 'archived');
    this.cache = new Map(); // slug -> { db, dbPath, uploadsDir, householdDir }

    fs.mkdirSync(this.householdsRoot, { recursive: true });
  }

  getHouseholdPaths(slug) {
    if (!isValidHouseholdSlug(slug)) {
      throw new Error(`Invalid household slug: "${slug}"`);
    }
    const householdDir = path.resolve(this.householdsRoot, slug);
    if (!householdDir.startsWith(`${this.householdsRoot}${path.sep}`)) {
      throw new Error('Resolved household path escapes households root');
    }
    return {
      householdDir,
      dbPath: path.join(householdDir, 'tracker.db'),
      uploadsDir: path.join(householdDir, 'uploads'),
      backupsDir: path.join(householdDir, 'backups'),
    };
  }

  /**
   * Opens (or returns cached) SQLite handle and upload directory for an active household slug.
   * Automatically creates directories, runs ledger migrations, and initializes `app_settings`.
   */
  getHouseholdContext(slug) {
    if (this.cache.has(slug)) {
      return this.cache.get(slug);
    }

    const paths = this.getHouseholdPaths(slug);
    fs.mkdirSync(paths.householdDir, { recursive: true });
    fs.mkdirSync(paths.uploadsDir, { recursive: true });

    const db = openDatabase(paths.dbPath);
    try {
      runMigrations(db);
      initHouseholdLedgerDb(db);
    } catch (err) {
      db.close();
      throw err;
    }

    const context = {
      slug,
      db,
      dbPath: paths.dbPath,
      uploadsDir: paths.uploadsDir,
      backupsDir: paths.backupsDir,
      householdDir: paths.householdDir,
    };
    this.cache.set(slug, context);
    return context;
  }

  /**
   * Ensures a newly created household's SQLite file and uploads folder exist on disk.
   */
  ensureHouseholdDb(slug) {
    return this.getHouseholdContext(slug);
  }

  /**
   * Closes a cached SQLite connection (if currently open) to flush WAL cleanly.
   */
  closeHousehold(slug) {
    const entry = this.cache.get(slug);
    if (!entry) return;
    this.cache.delete(slug);
    try {
      entry.db.close();
    } catch (err) {
      console.error(`Error closing SQLite database for household ${slug}:`, err);
    }
  }

  /**
   * Closes the household DB handle and moves `<dataDir>/households/<slug>` into
   * `<dataDir>/archived/<slug>-<timestamp>` so no data is permanently lost on accidental delete.
   */
  archiveHouseholdDir(slug) {
    this.closeHousehold(slug);
    const { householdDir } = this.getHouseholdPaths(slug);
    if (!fs.existsSync(householdDir)) {
      return null;
    }

    fs.mkdirSync(this.archivedRoot, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const destDir = path.join(this.archivedRoot, `${slug}-${stamp}`);
    fs.renameSync(householdDir, destDir);
    return destDir;
  }

  /**
   * Collects non-financial operational disk metrics for Admin overview (DB size, WAL size,
   * and uploaded attachment count/bytes). Avoids opening inactive DBs unless already cached.
   */
  getHouseholdDiskStats(slug) {
    const { dbPath, uploadsDir } = this.getHouseholdPaths(slug);
    let dbSizeBytes = 0;
    let walSizeBytes = 0;

    try {
      if (fs.existsSync(dbPath)) {
        dbSizeBytes = fs.statSync(dbPath).size;
      }
    } catch {
      dbSizeBytes = 0;
    }

    try {
      const walPath = `${dbPath}-wal`;
      if (fs.existsSync(walPath)) {
        walSizeBytes = fs.statSync(walPath).size;
      }
    } catch {
      walSizeBytes = 0;
    }

    let uploadFileCount = 0;
    let uploadTotalBytes = 0;

    const cached = this.cache.get(slug);
    if (cached) {
      try {
        const row = cached.db
          .prepare(
            'SELECT COUNT(*) AS fileCount, COALESCE(SUM(size_bytes), 0) AS totalBytes FROM holiday_files'
          )
          .get();
        uploadFileCount = row?.fileCount ?? 0;
        uploadTotalBytes = row?.totalBytes ?? 0;
      } catch {
        // Fallback to disk scan below if table missing
      }
    } else if (fs.existsSync(uploadsDir)) {
      const holidaysDir = path.join(uploadsDir, 'holidays');
      if (fs.existsSync(holidaysDir)) {
        try {
          for (const holidayEntry of fs.readdirSync(holidaysDir, { withFileTypes: true })) {
            if (!holidayEntry.isDirectory()) continue;
            const subDir = path.join(holidaysDir, holidayEntry.name);
            for (const fileEntry of fs.readdirSync(subDir, { withFileTypes: true })) {
              if (!fileEntry.isFile()) continue;
              const st = fs.statSync(path.join(subDir, fileEntry.name));
              uploadFileCount += 1;
              uploadTotalBytes += st.size;
            }
          }
        } catch {
          // Ignore transient read errors
        }
      }
    }

    return {
      dbSizeBytes,
      walSizeBytes,
      uploadFileCount,
      uploadTotalBytes,
    };
  }

  /**
   * Closes every cached household SQLite handle cleanly during server shutdown.
   */
  closeAll() {
    for (const slug of Array.from(this.cache.keys())) {
      this.closeHousehold(slug);
    }
  }
}
