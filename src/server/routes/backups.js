import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import express from 'express';
import { createLoginRateLimiter } from '../middleware/rateLimit.js';
import { clearTransactionalData } from '../db/seed.js';
import { formatIsoToUkDate, isValidIsoDate } from '../services/dateUtils.js';
import { buildIcsCalendar } from '../services/icsBuilder.js';
import { loadEffectiveMetadata, loadSystemMetadata } from '../services/metadata.js';
import {
  isExpenseIncludedInProjection,
  loadAndCalculateFromDb,
} from '../services/projectionEngine.js';
import {
  asyncHandler,
  HttpError,
  optionalString,
  parsePlannedIdsParam,
  parsePositiveIntId,
  requireFirstOfMonthIso,
  requireIntegerPence,
  requireIsoDate,
  requireNonEmptyString,
  requireOneOf,
  todayIsoDate,
} from '../utils/validation.js';
import { sanitizeExpenseMetadata } from './expenses.js';
import { resolveProjectionQuery } from './projections.js';
import { sanitizeSettings } from './settings.js';

const NUMERIC_STR_RE = /^-?\d+(?:\.\d+)?$/;

/**
 * Escapes a single CSV cell for Excel compatibility:
 * - Neutralizes spreadsheet formula triggers (`=`, `+`, `-`, `@`, tab, CR) on
 *   non-numeric text values with a leading single quote.
 * - Quotes cells containing commas, double quotes, or line breaks.
 */
function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (typeof value === 'string' && !NUMERIC_STR_RE.test(str) && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Builds an RFC-4180 CRLF-delimited CSV string from header and data rows.
 */
function buildCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

function penceToDecimalString(pence) {
  if (pence === null || pence === undefined) return '';
  return (pence / 100).toFixed(2);
}

function safeUkDate(iso) {
  if (!iso || !isValidIsoDate(iso)) return iso || '';
  return formatIsoToUkDate(iso);
}

function sanitizeSettingsMetaJson(raw) {
  if (raw === undefined || raw === null || raw === '') return '{}';
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (Buffer.byteLength(str, 'utf8') > 8192) {
    throw new HttpError(400, 'Backup settings.metadata_json exceeds maximum allowed size');
  }
  let parsed;
  try {
    parsed = JSON.parse(str);
  } catch {
    throw new HttpError(400, 'Backup settings.metadata_json must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Backup settings.metadata_json must be a JSON object');
  }
  return JSON.stringify(parsed);
}

/**
 * Strictly validates an incoming JSON backup payload before previewing or restoring.
 * Checks schema structure, ISO dates, integer GBP pence, foreign-key references, and bounds.
 */
function validateBackupPayload(rawBackup, db) {
  if (!rawBackup || typeof rawBackup !== 'object' || Array.isArray(rawBackup)) {
    throw new HttpError(400, 'Backup payload must be a JSON object');
  }

  const baseMeta = loadSystemMetadata();
  const effectiveMeta = loadEffectiveMetadata(db);
  const { minHorizonMonths, maxHorizonMonths } = baseMeta.projection;
  const warnings = [];

  if (!rawBackup.exported_at) {
    warnings.push('Backup file does not contain an exported_at timestamp.');
  }

  const rawSettings = rawBackup.settings;
  if (!rawSettings || typeof rawSettings !== 'object' || Array.isArray(rawSettings)) {
    throw new HttpError(400, 'Backup is missing required "settings" object');
  }

  const settings = {
    starting_balance_pence: requireIntegerPence(
      rawSettings.starting_balance_pence,
      'settings.starting_balance_pence',
      { allowNegative: true, allowZero: true }
    ),
    starting_balance_date: requireIsoDate(
      rawSettings.starting_balance_date,
      'settings.starting_balance_date'
    ),
    low_balance_warning_pence: requireIntegerPence(
      rawSettings.low_balance_warning_pence ?? 0,
      'settings.low_balance_warning_pence',
      { allowNegative: false, allowZero: true }
    ),
    default_horizon_months:
      rawSettings.default_horizon_months ?? baseMeta.projection.defaultHorizonMonths,
    expected_aer_bps: rawSettings.expected_aer_bps ?? 0,
    metadata_json: sanitizeSettingsMetaJson(rawSettings.metadata_json),
  };

  if (
    !Number.isInteger(settings.default_horizon_months) ||
    settings.default_horizon_months < minHorizonMonths ||
    settings.default_horizon_months > maxHorizonMonths
  ) {
    throw new HttpError(
      400,
      `settings.default_horizon_months must be between ${minHorizonMonths} and ${maxHorizonMonths}`
    );
  }
  if (
    !Number.isInteger(settings.expected_aer_bps) ||
    settings.expected_aer_bps < 0 ||
    settings.expected_aer_bps > 2500
  ) {
    throw new HttpError(400, 'settings.expected_aer_bps must be between 0 and 2500');
  }

  if (!Array.isArray(rawBackup.holidays) || rawBackup.holidays.length > 5000) {
    throw new HttpError(400, 'Backup "holidays" must be an array (max 5,000 rows)');
  }
  if (!Array.isArray(rawBackup.expenses) || rawBackup.expenses.length > 50000) {
    throw new HttpError(400, 'Backup "expenses" must be an array (max 50,000 rows)');
  }
  if (
    !Array.isArray(rawBackup.savings_contributions) ||
    rawBackup.savings_contributions.length > 5000
  ) {
    throw new HttpError(400, 'Backup "savings_contributions" must be an array (max 5,000 rows)');
  }
  if (!Array.isArray(rawBackup.adjustments) || rawBackup.adjustments.length > 50000) {
    throw new HttpError(400, 'Backup "adjustments" must be an array (max 50,000 rows)');
  }

  const holidayIdSet = new Set();
  let nextSynthId = 1;
  const holidays = rawBackup.holidays.map((h, idx) => {
    if (!h || typeof h !== 'object') {
      throw new HttpError(400, `holidays[${idx}] must be an object`);
    }
    const id =
      h.id !== undefined && h.id !== null
        ? parsePositiveIntId(h.id, `holidays[${idx}].id`)
        : nextSynthId++;
    if (holidayIdSet.has(id)) {
      throw new HttpError(400, `Duplicate holiday ID ${id} in backup`);
    }
    holidayIdSet.add(id);
    if (id >= nextSynthId) nextSynthId = id + 1;

    const name = requireNonEmptyString(h.name, `holidays[${idx}].name`, 120);
    const destination = optionalString(h.destination, 120);
    const start_date = requireIsoDate(h.start_date, `holidays[${idx}].start_date`);
    const end_date = requireIsoDate(h.end_date, `holidays[${idx}].end_date`);
    if (end_date < start_date) {
      throw new HttpError(400, `holidays[${idx}] end_date cannot be earlier than start_date`);
    }
    const status = requireOneOf(h.status, baseMeta.holidayStatuses, `holidays[${idx}].status`);
    const budget_pence =
      h.budget_pence !== null && h.budget_pence !== undefined && h.budget_pence !== ''
        ? requireIntegerPence(h.budget_pence, `holidays[${idx}].budget_pence`, {
            allowNegative: false,
            allowZero: true,
          })
        : null;
    const notes = optionalString(h.notes, 2000);
    return { id, name, destination, start_date, end_date, status, budget_pence, notes };
  });

  const legacyCategories = new Set();
  const expenses = rawBackup.expenses.map((e, idx) => {
    if (!e || typeof e !== 'object') {
      throw new HttpError(400, `expenses[${idx}] must be an object`);
    }
    let holiday_id = null;
    if (e.holiday_id !== null && e.holiday_id !== undefined && e.holiday_id !== '') {
      holiday_id = parsePositiveIntId(e.holiday_id, `expenses[${idx}].holiday_id`);
      if (!holidayIdSet.has(holiday_id)) {
        throw new HttpError(
          400,
          `expenses[${idx}] references unknown holiday_id ${holiday_id}`
        );
      }
    }
    const category = requireNonEmptyString(e.category, `expenses[${idx}].category`, 80);
    if (!effectiveMeta.expenseCategories.includes(category)) {
      legacyCategories.add(category);
    }
    const description = requireNonEmptyString(e.description, `expenses[${idx}].description`, 200);
    const estimated_cost_pence =
      e.estimated_cost_pence !== null && e.estimated_cost_pence !== undefined
        ? requireIntegerPence(e.estimated_cost_pence, `expenses[${idx}].estimated_cost_pence`)
        : null;
    const cost_pence = requireIntegerPence(e.cost_pence, `expenses[${idx}].cost_pence`);
    const is_paid = e.is_paid === true || e.is_paid === 1 ? 1 : 0;
    const date_paid =
      is_paid === 1 && e.date_paid
        ? requireIsoDate(e.date_paid, `expenses[${idx}].date_paid`)
        : null;
    const estimated_due_date = requireIsoDate(
      e.estimated_due_date,
      `expenses[${idx}].estimated_due_date`
    );
    const notes = optionalString(e.notes, 2000);
    const metadata_json = sanitizeExpenseMetadata(e.metadata_json ?? e.metadata);
    return {
      holiday_id,
      category,
      description,
      estimated_cost_pence,
      cost_pence,
      is_paid,
      estimated_due_date,
      date_paid,
      notes,
      metadata_json,
    };
  });

  if (legacyCategories.size > 0) {
    warnings.push(
      `Backup includes non-default expense categories (${Array.from(legacyCategories).join(', ')}); they will be preserved on restored rows.`
    );
  }

  const seenContribDates = new Set();
  const savings_contributions = rawBackup.savings_contributions.map((c, idx) => {
    if (!c || typeof c !== 'object') {
      throw new HttpError(400, `savings_contributions[${idx}] must be an object`);
    }
    const effective_from = requireFirstOfMonthIso(
      c.effective_from,
      `savings_contributions[${idx}].effective_from`
    );
    if (seenContribDates.has(effective_from)) {
      throw new HttpError(
        400,
        `Duplicate contribution effective_from date "${effective_from}" in backup`
      );
    }
    seenContribDates.add(effective_from);
    const monthly_amount_pence = requireIntegerPence(
      c.monthly_amount_pence,
      `savings_contributions[${idx}].monthly_amount_pence`,
      { allowNegative: false, allowZero: true }
    );
    const notes = optionalString(c.notes, 2000);
    return { effective_from, monthly_amount_pence, notes };
  });

  const adjustments = rawBackup.adjustments.map((a, idx) => {
    if (!a || typeof a !== 'object') {
      throw new HttpError(400, `adjustments[${idx}] must be an object`);
    }
    const adjustment_date = requireIsoDate(
      a.adjustment_date,
      `adjustments[${idx}].adjustment_date`
    );
    const type = requireNonEmptyString(a.type, `adjustments[${idx}].type`, 80);
    const amount_pence = requireIntegerPence(a.amount_pence, `adjustments[${idx}].amount_pence`, {
      allowNegative: true,
      allowZero: false,
    });
    const description = requireNonEmptyString(a.description, `adjustments[${idx}].description`, 200);
    const notes = optionalString(a.notes, 2000);
    return { adjustment_date, type, amount_pence, description, notes };
  });

  const currentCounts = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM holidays) AS holidays,
        (SELECT COUNT(*) FROM expenses) AS expenses,
        (SELECT COUNT(*) FROM savings_contributions) AS contributions,
        (SELECT COUNT(*) FROM adjustments) AS adjustments
    `)
    .get();

  const incomingCounts = {
    holidays: holidays.length,
    expenses: expenses.length,
    contributions: savings_contributions.length,
    adjustments: adjustments.length,
  };

  return {
    settings,
    holidays,
    expenses,
    savings_contributions,
    adjustments,
    currentCounts,
    incomingCounts,
    exportedAt: typeof rawBackup.exported_at === 'string' ? rawBackup.exported_at : null,
    warnings,
  };
}

async function tryCreatePreRestoreSnapshot(db) {
  const isFileDb = Boolean(db?.name && db.name !== ':memory:' && db.name !== '');
  const backupDir = process.env.BACKUP_DIR?.trim()
    ? path.resolve(process.env.BACKUP_DIR.trim())
    : isFileDb
      ? path.join(path.dirname(path.resolve(db.name)), 'backups')
      : null;

  if (!backupDir) return null;

  try {
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const snapshotPath = path.join(backupDir, `pre-restore-${stamp}.db`);
    await db.backup(snapshotPath);
    return path.basename(snapshotPath);
  } catch {
    // Gracefully skip if directory is read-only or unavailable
    return null;
  }
}

/**
 * Creates the `/api/backups` router for SQLite `.db` snapshots, JSON exports,
 * guarded two-step JSON restore, UK-date CSVs, and RFC 5545 `.ics` calendar exports.
 */
export function createBackupsRouter({
  db: fallbackDb = null,
  loginRateLimitOptions = {},
  authMode = 'passphrase',
} = {}) {
  const router = express.Router();
  const restoreLimiter = createLoginRateLimiter(loginRateLimitOptions);
  const getDb = (req) => req.db || fallbackDb;

  router.get(
    '/database',
    asyncHandler(async (req, res) => {
      if (authMode === 'cloudflare' && !req.user?.isAdmin) {
        throw new HttpError(403, 'Raw database downloads are restricted to administrators');
      }
      const db = getDb(req);
      const today = todayIsoDate();
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-backup-'));
      const tempFile = path.join(tempDir, `${crypto.randomUUID()}.db`);

      try {
        // Use SQLite's online backup API so WAL transactions flush cleanly into a self-contained `.db`.
        await db.backup(tempFile);
        const buffer = fs.readFileSync(tempFile);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="holiday-tracker-backup-${today}.db"`
        );
        res.send(buffer);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    })
  );

  router.get('/export.json', (req, res) => {
    const db = getDb(req);
    const today = todayIsoDate();
    const settings = sanitizeSettings(db.prepare('SELECT * FROM app_settings WHERE id = 1').get());
    const holidays = db.prepare('SELECT * FROM holidays ORDER BY start_date ASC, id ASC').all();
    const expenses = db
      .prepare('SELECT * FROM expenses ORDER BY estimated_due_date ASC, id ASC')
      .all();
    const savings_contributions = db
      .prepare('SELECT * FROM savings_contributions ORDER BY effective_from ASC')
      .all();
    const adjustments = db
      .prepare('SELECT * FROM adjustments ORDER BY adjustment_date ASC, id ASC')
      .all();

    const payload = {
      exported_at: new Date().toISOString(),
      settings,
      holidays,
      expenses,
      savings_contributions,
      adjustments,
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="holiday-tracker-export-${today}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  });

  // Step 1 of Guarded JSON Restore: validate payload & return side-by-side summary
  router.post('/restore/preview', (req, res) => {
    const db = getDb(req);
    const rawBackup =
      req.body && typeof req.body === 'object' && 'backup' in req.body ? req.body.backup : req.body;
    const validated = validateBackupPayload(rawBackup, db);

    res.json({
      valid: true,
      exportedAt: validated.exportedAt,
      currentCounts: validated.currentCounts,
      incomingCounts: validated.incomingCounts,
      incomingAnchor: {
        starting_balance_pence: validated.settings.starting_balance_pence,
        starting_balance_date: validated.settings.starting_balance_date,
        low_balance_warning_pence: validated.settings.low_balance_warning_pence,
        default_horizon_months: validated.settings.default_horizon_months,
        expected_aer_bps: validated.settings.expected_aer_bps,
      },
      warnings: validated.warnings,
    });
  });

  // Step 2 of Guarded JSON Restore: verify confirm + current passphrase, create WAL-safe snapshot,
  // and atomically replace financial data while preserving login credentials.
  router.post(
    '/restore',
    restoreLimiter,
    asyncHandler(async (req, res) => {
      const db = getDb(req);
      if (req.body?.confirm !== true) {
        throw new HttpError(400, 'Explicit confirmation (confirm: true) is required to restore');
      }

      if (authMode === 'cloudflare') {
        const confirmText =
          typeof req.body?.confirm_text === 'string' ? req.body.confirm_text.trim().toUpperCase() : '';
        if (confirmText !== 'RESTORE') {
          throw new HttpError(400, 'Type RESTORE to confirm replacing your household data');
        }
      } else {
        const currentPassword = req.body?.current_password;
        if (typeof currentPassword !== 'string' || currentPassword.length === 0) {
          throw new HttpError(400, 'Current passphrase is required to restore a backup');
        }

        const authRow = db
          .prepare('SELECT username, password_hash FROM app_settings WHERE id = 1')
          .get();
        const matches = authRow && (await bcrypt.compare(currentPassword, authRow.password_hash));
        if (!matches) {
          req.loginRateLimit?.recordFailure();
          throw new HttpError(401, 'Current passphrase is incorrect');
        }
        req.loginRateLimit?.reset();
      }

      const validated = validateBackupPayload(req.body?.backup, db);
      const preRestoreSnapshot = await tryCreatePreRestoreSnapshot(db);

      const insertHoliday = db.prepare(`
        INSERT INTO holidays (id, name, destination, start_date, end_date, status, budget_pence, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertExpense = db.prepare(`
        INSERT INTO expenses (
          holiday_id, category, description, estimated_cost_pence, cost_pence,
          is_paid, estimated_due_date, date_paid, notes, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertContrib = db.prepare(`
        INSERT INTO savings_contributions (effective_from, monthly_amount_pence, notes)
        VALUES (?, ?, ?)
      `);
      const insertAdjustment = db.prepare(`
        INSERT INTO adjustments (adjustment_date, type, amount_pence, description, notes)
        VALUES (?, ?, ?, ?, ?)
      `);

      const insertHolidayFile = db.prepare(`
        INSERT INTO holiday_files (
          id, holiday_id, kind, original_name, normalized_name,
          stored_name, mime_type, size_bytes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const applyRestore = db.transaction(() => {
        // Snapshot existing local holiday file metadata so attachments survive a ledger restore
        // whenever their parent holiday ID is still present in the restored backup.
        const existingFiles = db.prepare('SELECT * FROM holiday_files').all();
        const restoredHolidayIds = new Set(validated.holidays.map((h) => h.id));

        clearTransactionalData(db);

        // Preserve existing username and password_hash so restore never locks users out.
        db.prepare(`
          UPDATE app_settings
          SET starting_balance_pence = ?,
              starting_balance_date = ?,
              low_balance_warning_pence = ?,
              default_horizon_months = ?,
              expected_aer_bps = ?,
              metadata_json = ?,
              updated_at = datetime('now')
          WHERE id = 1
        `).run(
          validated.settings.starting_balance_pence,
          validated.settings.starting_balance_date,
          validated.settings.low_balance_warning_pence,
          validated.settings.default_horizon_months,
          validated.settings.expected_aer_bps,
          validated.settings.metadata_json
        );

        for (const h of validated.holidays) {
          insertHoliday.run(
            h.id,
            h.name,
            h.destination,
            h.start_date,
            h.end_date,
            h.status,
            h.budget_pence,
            h.notes
          );
        }

        for (const f of existingFiles) {
          if (restoredHolidayIds.has(f.holiday_id)) {
            insertHolidayFile.run(
              f.id,
              f.holiday_id,
              f.kind,
              f.original_name,
              f.normalized_name,
              f.stored_name,
              f.mime_type,
              f.size_bytes,
              f.created_at,
              f.updated_at
            );
          }
        }

        for (const e of validated.expenses) {
          insertExpense.run(
            e.holiday_id,
            e.category,
            e.description,
            e.estimated_cost_pence,
            e.cost_pence,
            e.is_paid,
            e.estimated_due_date,
            e.date_paid,
            e.notes,
            e.metadata_json
          );
        }

        for (const c of validated.savings_contributions) {
          insertContrib.run(c.effective_from, c.monthly_amount_pence, c.notes);
        }

        for (const a of validated.adjustments) {
          insertAdjustment.run(
            a.adjustment_date,
            a.type,
            a.amount_pence,
            a.description,
            a.notes
          );
        }
      });

      applyRestore();

      res.json({
        restored: true,
        counts: validated.incomingCounts,
        preRestoreSnapshot,
      });
    })
  );

  router.get('/csv/:table', (req, res) => {
    const db = getDb(req);
    const { table } = req.params;
    const today = todayIsoDate();
    let csvContent = '';

    if (table === 'holidays') {
      const rows = db.prepare('SELECT * FROM holidays ORDER BY start_date ASC, id ASC').all();
      csvContent = buildCsv(
        ['ID', 'Name', 'Destination', 'Start Date', 'End Date', 'Status', 'Budget (GBP)', 'Notes'],
        rows.map((r) => [
          r.id,
          r.name,
          r.destination,
          safeUkDate(r.start_date),
          safeUkDate(r.end_date),
          r.status,
          penceToDecimalString(r.budget_pence),
          r.notes,
        ])
      );
    } else if (table === 'expenses') {
      const rows = db
        .prepare(`
          SELECT e.*, h.name AS holiday_name
          FROM expenses e
          LEFT JOIN holidays h ON h.id = e.holiday_id
          ORDER BY COALESCE(CASE WHEN e.is_paid = 1 THEN e.date_paid END, e.estimated_due_date) ASC, e.id ASC
        `)
        .all();
      csvContent = buildCsv(
        [
          'ID',
          'Holiday',
          'Category',
          'Description',
          'Estimated Cost (GBP)',
          'Cost (GBP)',
          'Status',
          'Estimated Due Date',
          'Date Paid',
          'Notes',
        ],
        rows.map((r) => [
          r.id,
          r.holiday_name || 'General / Non-Holiday',
          r.category,
          r.description,
          penceToDecimalString(r.estimated_cost_pence),
          penceToDecimalString(r.cost_pence),
          r.is_paid ? 'Paid' : 'Unpaid',
          safeUkDate(r.estimated_due_date),
          safeUkDate(r.date_paid),
          r.notes,
        ])
      );
    } else if (table === 'contributions') {
      const rows = db
        .prepare('SELECT * FROM savings_contributions ORDER BY effective_from ASC')
        .all();
      csvContent = buildCsv(
        ['ID', 'Effective From', 'Monthly Amount (GBP)', 'Notes'],
        rows.map((r) => [
          r.id,
          safeUkDate(r.effective_from),
          penceToDecimalString(r.monthly_amount_pence),
          r.notes,
        ])
      );
    } else if (table === 'adjustments') {
      const rows = db
        .prepare('SELECT * FROM adjustments ORDER BY adjustment_date ASC, id ASC')
        .all();
      csvContent = buildCsv(
        ['ID', 'Date', 'Type', 'Amount (GBP)', 'Description', 'Notes'],
        rows.map((r) => [
          r.id,
          safeUkDate(r.adjustment_date),
          r.type,
          penceToDecimalString(r.amount_pence),
          r.description,
          r.notes,
        ])
      );
    } else if (table === 'projections') {
      const metadata = loadSystemMetadata();
      const { plannedIds, referenceDate, horizonMonths } = resolveProjectionQuery(req, metadata);
      const { projection } = loadAndCalculateFromDb(db, {
        horizonMonths,
        includedPlannedIds: plannedIds,
        referenceDate,
      });
      csvContent = buildCsv(
        [
          'Month',
          'Opening Balance (GBP)',
          'Monthly Contribution (GBP)',
          'One-off Adjustments (GBP)',
          'Projected Interest (GBP)',
          'Expenses Due (GBP)',
          'Closing Balance (GBP)',
        ],
        projection.months.map((m) => [
          m.monthLabel,
          penceToDecimalString(m.openingBalancePence),
          penceToDecimalString(m.contributionPence),
          penceToDecimalString(m.adjustmentsPence),
          penceToDecimalString(m.projectedInterestPence || 0),
          penceToDecimalString(m.expensesPence),
          penceToDecimalString(m.closingBalancePence),
        ])
      );
    } else {
      throw new HttpError(
        400,
        'Unsupported CSV export table. Use holidays, expenses, contributions, adjustments, or projections'
      );
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="holiday-tracker-${table}-${today}.csv"`
    );
    res.send(csvContent);
  });

  // RFC 5545 Calendar Exports (.ics)
  router.get('/calendar/payments.ics', (req, res) => {
    const db = getDb(req);
    const today = todayIsoDate();
    const plannedIds = parsePlannedIdsParam(req.query.plannedIds);
    const includedPlannedSet = new Set(plannedIds);
    const holidays = db.prepare('SELECT * FROM holidays').all();
    const holidayById = new Map(holidays.map((h) => [h.id, h]));
    const expenses = db
      .prepare('SELECT * FROM expenses WHERE is_paid = 0 ORDER BY estimated_due_date ASC, id ASC')
      .all();

    const events = expenses
      .filter((e) => isExpenseIncludedInProjection(e, holidayById, includedPlannedSet))
      .map((e) => {
        const hol = e.holiday_id != null ? holidayById.get(e.holiday_id) : null;
        const holLabel = hol ? hol.name : 'General / Non-Holiday';
        const descLines = [`Holiday: ${holLabel}`, `Category: ${e.category}`];
        if (e.notes) descLines.push(`Notes: ${e.notes}`);
        return {
          uid: `expense-${e.id}`,
          startIso: e.estimated_due_date,
          summary: `Pay ${e.description} (£${penceToDecimalString(e.cost_pence)})`,
          description: descLines.join('\n'),
        };
      });

    const ics = buildIcsCalendar({
      calName: 'Holiday Payment Reminders',
      events,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="holiday-payments-${today}.ics"`
    );
    res.send(ics);
  });

  router.get('/calendar/holidays.ics', (req, res) => {
    const db = getDb(req);
    const today = todayIsoDate();
    const plannedIds = parsePlannedIdsParam(req.query.plannedIds);
    const includedPlannedSet = new Set(plannedIds);
    const includeAllPlanned = req.query.includePlanned === 'true' || req.query.includePlanned === '1';

    const holidays = db.prepare('SELECT * FROM holidays ORDER BY start_date ASC, id ASC').all();

    const events = holidays
      .filter(
        (h) =>
          h.status === 'Booked' ||
          (h.status === 'Planned' && (includeAllPlanned || includedPlannedSet.has(h.id)))
      )
      .map((h) => ({
        uid: `holiday-${h.id}`,
        startIso: h.start_date,
        endIsoInclusive: h.end_date,
        summary: `${h.name} (${h.status})`,
        location: h.destination || undefined,
        description: h.notes || undefined,
      }));

    const ics = buildIcsCalendar({
      calName: 'Upcoming Holidays',
      events,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="holidays-${today}.ics"`);
    res.send(ics);
  });

  router.get('/calendar/holiday/:id.ics', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'holiday ID');
    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(id);
    if (!holiday) throw new HttpError(404, 'Holiday not found');

    const unpaidExpenses = db
      .prepare(
        'SELECT * FROM expenses WHERE holiday_id = ? AND is_paid = 0 ORDER BY estimated_due_date ASC, id ASC'
      )
      .all(id);

    const events = [
      {
        uid: `holiday-${holiday.id}`,
        startIso: holiday.start_date,
        endIsoInclusive: holiday.end_date,
        summary: `${holiday.name} (${holiday.status})`,
        location: holiday.destination || undefined,
        description: holiday.notes || undefined,
      },
      ...unpaidExpenses.map((e) => {
        const descLines = [`Holiday: ${holiday.name}`, `Category: ${e.category}`];
        if (e.notes) descLines.push(`Notes: ${e.notes}`);
        return {
          uid: `expense-${e.id}`,
          startIso: e.estimated_due_date,
          summary: `Pay ${e.description} (£${penceToDecimalString(e.cost_pence)})`,
          description: descLines.join('\n'),
        };
      }),
    ];

    const safeSlug =
      holiday.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || `holiday-${holiday.id}`;

    const ics = buildIcsCalendar({
      calName: holiday.name,
      events,
    });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}.ics"`);
    res.send(ics);
  });

  return router;
}
