import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import bcrypt from 'bcryptjs';
import { setSessionCookie, signSessionToken } from '../middleware/auth.js';
import { createLoginRateLimiter } from '../middleware/rateLimit.js';
import {
  loadEffectiveMetadata,
  loadSystemMetadata,
  parseSettingsMetadataJson,
} from '../services/metadata.js';
import {
  asyncHandler,
  HttpError,
  requireIntegerPence,
  requireIsoDate,
  requireNonEmptyString,
} from '../utils/validation.js';

/**
 * Strips `password_hash` before returning `app_settings` rows in API responses or exports.
 */
export function sanitizeSettings(row) {
  if (!row) return null;
  const { password_hash: _ignored, ...safe } = row;
  return safe;
}

/**
 * Validates a user-customized dropdown list (expense categories or adjustment types):
 * non-empty trimmed unique labels, max 50 chars, max 40 items, required entries preserved.
 */
function validateCustomList(rawList, fieldName, requiredEntries = ['Other']) {
  if (rawList === null) {
    return null; // Explicitly resets to defaults
  }
  if (!Array.isArray(rawList) || rawList.length === 0 || rawList.length > 40) {
    throw new HttpError(400, `${fieldName} must contain between 1 and 40 items`);
  }

  const seenLower = new Set();
  const normalized = [];

  for (const item of rawList) {
    if (typeof item !== 'string') {
      throw new HttpError(400, `${fieldName} items must be text strings`);
    }
    const trimmed = item.trim();
    if (!trimmed) {
      throw new HttpError(400, `${fieldName} cannot contain blank entries`);
    }
    if (trimmed.length > 50) {
      throw new HttpError(400, `${fieldName} labels must be at most 50 characters`);
    }
    const lower = trimmed.toLowerCase();
    if (seenLower.has(lower)) {
      throw new HttpError(400, `Duplicate label "${trimmed}" in ${fieldName}`);
    }
    seenLower.add(lower);
    normalized.push(trimmed);
  }

  for (const reqLabel of requiredEntries) {
    if (!normalized.includes(reqLabel)) {
      throw new HttpError(400, `${fieldName} must include "${reqLabel}"`);
    }
  }

  return normalized;
}

function resolveBackupDir(db) {
  if (process.env.BACKUP_DIR && process.env.BACKUP_DIR.trim()) {
    return path.resolve(process.env.BACKUP_DIR.trim());
  }
  if (db?.name && db.name !== ':memory:' && db.name !== '') {
    return path.join(path.dirname(path.resolve(db.name)), 'backups');
  }
  return null;
}

function inspectLatestBackup(backupDir) {
  if (!backupDir) return null;
  try {
    if (!fs.existsSync(backupDir)) return null;
    const files = fs
      .readdirSync(backupDir)
      .filter((name) => name.endsWith('.db'))
      .map((name) => {
        const fullPath = path.join(backupDir, name);
        const st = fs.statSync(fullPath);
        return {
          filename: name,
          sizeBytes: st.size,
          modifiedAt: st.mtime.toISOString(),
          mtimeMs: st.mtimeMs,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    if (files.length === 0) return null;
    const { mtimeMs: _ignored, ...latest } = files[0];
    return { ...latest, totalBackups: files.length };
  } catch {
    return null;
  }
}

/**
 * Creates the `/api/settings` router for account anchor configuration, custom dropdown lists,
 * system health status, and credential rotation.
 */
export function createSettingsRouter({
  db: fallbackDb = null,
  sessionSecret,
  cookieSecure,
  loginRateLimitOptions = {},
  authMode = 'passphrase',
  uploadQuotaBytes = null,
} = {}) {
  const router = express.Router();
  const credentialsLimiter = createLoginRateLimiter(loginRateLimitOptions);
  const getDb = (req) => req.db || fallbackDb;

  router.get('/', (req, res) => {
    const db = getDb(req);
    const row = db.prepare('SELECT * FROM app_settings WHERE id = 1').get();
    res.json({ settings: sanitizeSettings(row) });
  });

  router.get('/status', (req, res) => {
    const db = getDb(req);
    const counts = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM holidays) AS holidays,
          (SELECT COUNT(*) FROM expenses) AS expenses,
          (SELECT COUNT(*) FROM savings_contributions) AS contributions,
          (SELECT COUNT(*) FROM adjustments) AS adjustments
      `)
      .get();

    const reconRow = db
      .prepare(
        "SELECT MAX(adjustment_date) AS last_date FROM adjustments WHERE type = 'Bank Reconciliation'"
      )
      .get();

    const uploadsRow = db
      .prepare(
        'SELECT COUNT(*) AS fileCount, COALESCE(SUM(size_bytes), 0) AS totalSizeBytes FROM holiday_files'
      )
      .get();

    const uploads = {
      fileCount: uploadsRow?.fileCount ?? 0,
      totalSizeBytes: uploadsRow?.totalSizeBytes ?? 0,
      ...(uploadQuotaBytes && uploadQuotaBytes > 0 ? { quotaBytes: uploadQuotaBytes } : {}),
    };

    const isRestrictedCloudflareUser = authMode === 'cloudflare' && !req.user?.isAdmin;
    if (isRestrictedCloudflareUser) {
      return res.json({
        status: {
          counts,
          uploads,
          lastReconciledDate: reconRow?.last_date || null,
        },
      });
    }

    let dbSizeBytes = null;
    let walSizeBytes = 0;
    const isFileDb = Boolean(db?.name && db.name !== ':memory:' && db.name !== '');
    if (isFileDb) {
      try {
        dbSizeBytes = fs.statSync(db.name).size;
      } catch {
        dbSizeBytes = null;
      }
      try {
        const walPath = `${db.name}-wal`;
        if (fs.existsSync(walPath)) {
          walSizeBytes = fs.statSync(walPath).size;
        }
      } catch {
        walSizeBytes = 0;
      }
    }

    const migrationRow = db
      .prepare(
        'SELECT version, applied_at FROM _schema_migrations ORDER BY version DESC LIMIT 1'
      )
      .get();
    const migrationCount = db
      .prepare('SELECT COUNT(*) AS count FROM _schema_migrations')
      .get().count;

    const backupDir = resolveBackupDir(db);
    const latestBackup = inspectLatestBackup(backupDir);

    return res.json({
      status: {
        dbSizeBytes,
        walSizeBytes,
        counts,
        uploads,
        schemaVersion: migrationRow?.version || null,
        migrationsApplied: migrationCount,
        lastReconciledDate: reconRow?.last_date || null,
        latestBackup,
      },
    });
  });

  router.put('/', (req, res) => {
    const db = getDb(req);
    const metadata = loadSystemMetadata();
    const { minHorizonMonths, maxHorizonMonths } = metadata.projection;

    const startingBalancePence = requireIntegerPence(
      req.body?.starting_balance_pence,
      'Starting balance',
      { allowNegative: true, allowZero: true }
    );
    const startingBalanceDate = requireIsoDate(
      req.body?.starting_balance_date,
      'Starting balance date'
    );
    const lowBalanceWarningPence = requireIntegerPence(
      req.body?.low_balance_warning_pence ?? 0,
      'Low balance warning threshold',
      { allowNegative: false, allowZero: true }
    );

    const horizon = req.body?.default_horizon_months ?? metadata.projection.defaultHorizonMonths;
    if (!Number.isInteger(horizon) || horizon < minHorizonMonths || horizon > maxHorizonMonths) {
      throw new HttpError(
        400,
        `Default horizon must be an integer between ${minHorizonMonths} and ${maxHorizonMonths} months`
      );
    }

    const existing = db.prepare('SELECT expected_aer_bps FROM app_settings WHERE id = 1').get();
    let expectedAerBps = existing?.expected_aer_bps ?? 0;
    if (req.body?.expected_aer_bps !== undefined && req.body?.expected_aer_bps !== null) {
      const parsedAer = Number(req.body.expected_aer_bps);
      if (!Number.isInteger(parsedAer) || parsedAer < 0 || parsedAer > 2500) {
        throw new HttpError(
          400,
          'Expected AER must be an integer in basis points between 0 (0.00%) and 2500 (25.00%)'
        );
      }
      expectedAerBps = parsedAer;
    }

    db.prepare(`
      UPDATE app_settings
      SET starting_balance_pence = ?,
          starting_balance_date = ?,
          low_balance_warning_pence = ?,
          default_horizon_months = ?,
          expected_aer_bps = ?,
          updated_at = datetime('now')
      WHERE id = 1
    `).run(
      startingBalancePence,
      startingBalanceDate,
      lowBalanceWarningPence,
      horizon,
      expectedAerBps
    );

    const row = db.prepare('SELECT * FROM app_settings WHERE id = 1').get();
    res.json({ settings: sanitizeSettings(row) });
  });

  // In-app customization of Expense Categories and Adjustment Types stored in SQLite
  // (read-only container safe: config/system-metadata.json is never modified at runtime).
  router.put('/lists', (req, res) => {
    const db = getDb(req);
    const row = db.prepare('SELECT metadata_json FROM app_settings WHERE id = 1').get();
    const nextMeta = parseSettingsMetadataJson(row?.metadata_json);

    if (req.body?.expenseCategories !== undefined) {
      const validated = validateCustomList(req.body.expenseCategories, 'Expense categories', [
        'Other',
      ]);
      if (validated === null) {
        delete nextMeta.customExpenseCategories;
      } else {
        nextMeta.customExpenseCategories = validated;
      }
    }

    if (req.body?.adjustmentTypes !== undefined) {
      const validated = validateCustomList(req.body.adjustmentTypes, 'Adjustment types', [
        'Bank Reconciliation',
        'Other',
      ]);
      if (validated === null) {
        delete nextMeta.customAdjustmentTypes;
      } else {
        nextMeta.customAdjustmentTypes = validated;
      }
    }

    db.prepare(`
      UPDATE app_settings
      SET metadata_json = ?, updated_at = datetime('now')
      WHERE id = 1
    `).run(JSON.stringify(nextMeta));

    res.json({ metadata: loadEffectiveMetadata(db) });
  });

  /**
   * Updates the shared Access ID and/or passphrase after verifying the current passphrase.
   * Re-signs the caller's session cookie so the active browser stays logged in while
   * older cookies across other devices become invalid via the rotated fingerprint.
   */
  const updateCredentials = asyncHandler(async (req, res) => {
    if (authMode === 'cloudflare') {
      throw new HttpError(400, 'Sign-in credentials are managed by Cloudflare Access');
    }
    const db = getDb(req);
    const {
      current_password: currentPassword,
      new_username: newUsernameRaw,
      new_password: newPassword,
    } = req.body || {};

    if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
      throw new HttpError(400, 'Current passphrase is required');
    }

    const row = db.prepare('SELECT username, password_hash FROM app_settings WHERE id = 1').get();
    const currentMatches = row && (await bcrypt.compare(currentPassword, row.password_hash));
    if (!currentMatches) {
      req.loginRateLimit?.recordFailure();
      throw new HttpError(401, 'Current passphrase is incorrect');
    }

    req.loginRateLimit?.reset();

    const nextUsername =
      newUsernameRaw !== undefined
        ? requireNonEmptyString(newUsernameRaw, 'Access ID', 80)
        : row.username;

    if (nextUsername.length < 4) {
      throw new HttpError(400, 'Access ID must be at least 4 characters');
    }

    let nextHash = row.password_hash;
    if (newPassword !== undefined && newPassword !== '') {
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        throw new HttpError(400, 'New passphrase must be at least 8 characters');
      }
      nextHash = await bcrypt.hash(newPassword, 10);
    }

    db.prepare(`
      UPDATE app_settings
      SET username = ?, password_hash = ?, updated_at = datetime('now')
      WHERE id = 1
    `).run(nextUsername, nextHash);

    const token = signSessionToken({
      username: nextUsername,
      passwordHash: nextHash,
      secret: sessionSecret,
    });
    setSessionCookie(res, token, { secure: cookieSecure });

    res.json({ updated: true, username: nextUsername });
  });

  router.put('/password', credentialsLimiter, updateCredentials);
  router.put('/credentials', credentialsLimiter, updateCredentials);

  return router;
}
