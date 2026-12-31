import express from 'express';
import { addDaysIso, daysBetweenIso } from '../services/dateUtils.js';
import { removeHolidayUploadsDir, resolveUploadsDir } from '../services/holidayFilesStorage.js';
import { loadSystemMetadata } from '../services/metadata.js';
import { attachHolidayFileRoutes } from './holidayFiles.js';
import {
  HttpError,
  optionalString,
  parsePositiveIntId,
  requireIntegerPence,
  requireIsoDate,
  requireNonEmptyString,
  requireOneOf,
} from '../utils/validation.js';

/**
 * Validates holiday payload fields against system metadata and chronological date rules.
 */
function validateHolidayInput(body, metadata) {
  const name = requireNonEmptyString(body?.name, 'Holiday name', 120);
  const destination = optionalString(body?.destination, 120);
  const startDate = requireIsoDate(body?.start_date, 'Start date');
  const endDate = requireIsoDate(body?.end_date, 'End date');

  if (endDate < startDate) {
    throw new HttpError(400, 'End date cannot be earlier than start date');
  }

  const status = requireOneOf(body?.status, metadata.holidayStatuses, 'Status');
  const notes = optionalString(body?.notes, 2000);

  let budgetPence = null;
  if (body?.budget_pence !== null && body?.budget_pence !== undefined && body?.budget_pence !== '') {
    budgetPence = requireIntegerPence(body.budget_pence, 'Target budget', {
      allowNegative: false,
      allowZero: true,
    });
  }

  return { name, destination, startDate, endDate, status, notes, budgetPence };
}

/**
 * Strips booking confirmation refs from cloned expense metadata while keeping FX hints.
 */
function cloneExpenseMetadata(rawJson) {
  if (!rawJson || rawJson === '{}') return '{}';
  try {
    const parsed = JSON.parse(rawJson);
    if (parsed && typeof parsed === 'object' && parsed.fx) {
      return JSON.stringify({ fx: parsed.fx });
    }
  } catch {
    // ignore malformed legacy JSON
  }
  return '{}';
}

/**
 * Creates the `/api/holidays` CRUD, status transition, and holiday clone router.
 */
export function createHolidaysRouter({
  db: fallbackDb = null,
  uploadsDir = null,
  allowVideoUploads = true,
  uploadQuotaBytes = null,
} = {}) {
  const router = express.Router();
  const fallbackUploadsDir = fallbackDb ? resolveUploadsDir(fallbackDb, uploadsDir) : uploadsDir;
  const getDb = (req) => req.db || fallbackDb;
  const getUploadsDir = (req) => req.uploadsDir || fallbackUploadsDir;

  router.get('/', (req, res) => {
    const db = getDb(req);
    const rows = db
      .prepare(`
        SELECT
          h.*,
          COALESCE(f.file_count, 0) AS file_count,
          COALESCE(f.has_video, 0) AS has_video
        FROM holidays h
        LEFT JOIN (
          SELECT
            holiday_id,
            COUNT(*) AS file_count,
            MAX(CASE WHEN kind = 'video' THEN 1 ELSE 0 END) AS has_video
          FROM holiday_files
          GROUP BY holiday_id
        ) f ON f.holiday_id = h.id
        ORDER BY h.start_date ASC, h.id ASC
      `)
      .all();
    res.json({ holidays: rows });
  });

  attachHolidayFileRoutes(router, {
    db: fallbackDb,
    uploadsDir: fallbackUploadsDir,
    allowVideoUploads,
    uploadQuotaBytes,
  });

  router.get('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'holiday ID');
    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(id);
    if (!holiday) throw new HttpError(404, 'Holiday not found');

    const expenses = db
      .prepare('SELECT * FROM expenses WHERE holiday_id = ? ORDER BY estimated_due_date ASC, id ASC')
      .all(id);
    res.json({ holiday, expenses });
  });

  router.post('/', (req, res) => {
    const db = getDb(req);
    const metadata = loadSystemMetadata();
    const { name, destination, startDate, endDate, status, notes, budgetPence } =
      validateHolidayInput(req.body, metadata);

    const info = db
      .prepare(`
        INSERT INTO holidays (name, destination, start_date, end_date, status, notes, budget_pence)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(name, destination, startDate, endDate, status, notes, budgetPence);

    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ holiday });
  });

  router.put('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'holiday ID');
    const existing = db.prepare('SELECT * FROM holidays WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Holiday not found');

    const metadata = loadSystemMetadata();
    const bodyWithFallbackBudget =
      req.body?.budget_pence === undefined
        ? { ...req.body, budget_pence: existing.budget_pence }
        : req.body;
    const { name, destination, startDate, endDate, status, notes, budgetPence } =
      validateHolidayInput(bodyWithFallbackBudget, metadata);

    db.prepare(`
      UPDATE holidays
      SET name = ?, destination = ?, start_date = ?, end_date = ?, status = ?, notes = ?,
          budget_pence = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, destination, startDate, endDate, status, notes, budgetPence, id);

    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(id);
    res.json({ holiday });
  });

  router.patch('/:id/status', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'holiday ID');
    const existing = db.prepare('SELECT id FROM holidays WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Holiday not found');

    const metadata = loadSystemMetadata();
    const status = requireOneOf(req.body?.status, metadata.holidayStatuses, 'Status');

    db.prepare(`
      UPDATE holidays
      SET status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(status, id);

    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(id);
    res.json({ holiday });
  });

  // Clones a holiday as a new template, optionally copying expenses as Unpaid estimates
  // with due dates shifted by the exact day offset between old and new start dates.
  router.post('/:id/clone', (req, res) => {
    const db = getDb(req);
    const sourceId = parsePositiveIntId(req.params.id, 'holiday ID');
    const source = db.prepare('SELECT * FROM holidays WHERE id = ?').get(sourceId);
    if (!source) throw new HttpError(404, 'Holiday not found');

    const metadata = loadSystemMetadata();
    const name = requireNonEmptyString(req.body?.name, 'Holiday name', 120);
    const startDate = requireIsoDate(req.body?.start_date, 'Start date');
    const sourceTripDays = daysBetweenIso(source.start_date, source.end_date);
    const endDate = req.body?.end_date
      ? requireIsoDate(req.body.end_date, 'End date')
      : addDaysIso(startDate, sourceTripDays);

    if (endDate < startDate) {
      throw new HttpError(400, 'End date cannot be earlier than start date');
    }

    const status = req.body?.status
      ? requireOneOf(req.body.status, metadata.holidayStatuses, 'Status')
      : 'Planned';
    const destination =
      req.body?.destination !== undefined
        ? optionalString(req.body.destination, 120)
        : source.destination;
    const notes =
      req.body?.notes !== undefined ? optionalString(req.body.notes, 2000) : source.notes;
    const copyExpenses = req.body?.copy_expenses !== false;

    const dayOffset = daysBetweenIso(source.start_date, startDate);
    const sourceExpenses = copyExpenses
      ? db
          .prepare(
            'SELECT * FROM expenses WHERE holiday_id = ? ORDER BY estimated_due_date ASC, id ASC'
          )
          .all(sourceId)
      : [];

    const insertHolidayStmt = db.prepare(`
      INSERT INTO holidays (name, destination, start_date, end_date, status, notes, budget_pence)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertExpenseStmt = db.prepare(`
      INSERT INTO expenses (
        holiday_id, category, description, estimated_cost_pence, cost_pence,
        is_paid, estimated_due_date, date_paid, notes, metadata_json
      ) VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)
    `);

    const tx = db.transaction(() => {
      const hInfo = insertHolidayStmt.run(
        name,
        destination,
        startDate,
        endDate,
        status,
        notes,
        source.budget_pence ?? null
      );
      const newHolidayId = hInfo.lastInsertRowid;

      for (const exp of sourceExpenses) {
        const shiftedDueDate = addDaysIso(exp.estimated_due_date, dayOffset);
        insertExpenseStmt.run(
          newHolidayId,
          exp.category,
          exp.description,
          exp.cost_pence,
          exp.cost_pence,
          shiftedDueDate,
          exp.notes,
          cloneExpenseMetadata(exp.metadata_json)
        );
      }

      return newHolidayId;
    });

    const newHolidayId = tx();
    const holiday = db.prepare('SELECT * FROM holidays WHERE id = ?').get(newHolidayId);
    const expenses = db
      .prepare(
        `SELECT e.*, h.name AS holiday_name, h.status AS holiday_status
         FROM expenses e
         LEFT JOIN holidays h ON h.id = e.holiday_id
         WHERE e.holiday_id = ?
         ORDER BY e.estimated_due_date ASC, e.id ASC`
      )
      .all(newHolidayId);

    res.status(201).json({ holiday, expenses, copiedCount: expenses.length });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'holiday ID');
    const existing = db.prepare('SELECT id FROM holidays WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Holiday not found');

    // When `deleteExpenses` is false, `ON DELETE SET NULL` moves expenses to General / Non-Holiday.
    const deleteExpenses = req.query.deleteExpenses === 'true' || req.query.deleteExpenses === '1';

    const tx = db.transaction(() => {
      if (deleteExpenses) {
        db.prepare('DELETE FROM expenses WHERE holiday_id = ?').run(id);
      }
      db.prepare('DELETE FROM holidays WHERE id = ?').run(id);
    });
    tx();

    // Remove any uploaded video/PDF/image files stored on disk for this holiday
    removeHolidayUploadsDir(getUploadsDir(req), id);

    res.json({ deleted: true, id });
  });

  return router;
}
