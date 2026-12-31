import express from 'express';
import { addDaysIso, addMonthsClampedIso } from '../services/dateUtils.js';
import { loadEffectiveMetadata } from '../services/metadata.js';
import {
  HttpError,
  optionalString,
  parsePositiveIntId,
  requireIntegerPence,
  requireIsoDate,
  requireNonEmptyString,
  requireOneOf,
  todayIsoDate,
} from '../utils/validation.js';

const MAX_METADATA_JSON_BYTES = 4096;
const CURRENCY_CODE_RE = /^[A-Z]{3}$/;

/**
 * Validates and normalizes optional expense metadata (`fx` and `booking`),
 * enforcing strict `http:` / `https:` URL validation and byte size caps.
 * Always returns a valid JSON string (`'{}'` when empty) matching SQLite's NOT NULL column.
 */
export function sanitizeExpenseMetadata(raw) {
  if (raw === undefined || raw === null || raw === '' || raw === '{}') {
    return '{}';
  }

  let parsed = raw;
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw, 'utf8') > MAX_METADATA_JSON_BYTES) {
      throw new HttpError(400, 'Expense metadata exceeds maximum allowed size');
    }
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new HttpError(400, 'Expense metadata_json must be valid JSON');
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'Expense metadata must be a JSON object');
  }

  const normalized = {};

  if (parsed.fx !== undefined && parsed.fx !== null) {
    if (typeof parsed.fx !== 'object' || Array.isArray(parsed.fx)) {
      throw new HttpError(400, 'metadata.fx must be an object');
    }
    const currency = String(parsed.fx.currency || '')
      .trim()
      .toUpperCase();
    const foreignAmount = Number(parsed.fx.foreignAmount);
    const rate = Number(parsed.fx.rate);

    if (!CURRENCY_CODE_RE.test(currency)) {
      throw new HttpError(400, 'FX currency must be a 3-letter ISO code (e.g. EUR, USD)');
    }
    if (!Number.isFinite(foreignAmount) || foreignAmount <= 0 || foreignAmount > 1_000_000_000) {
      throw new HttpError(400, 'FX foreignAmount must be a positive number');
    }
    if (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000) {
      throw new HttpError(400, 'FX rate must be a positive number');
    }

    normalized.fx = {
      currency,
      foreignAmount: Math.round(foreignAmount * 100) / 100,
      rate: Math.round(rate * 1_000_000) / 1_000_000,
    };
  }

  if (parsed.booking !== undefined && parsed.booking !== null) {
    if (typeof parsed.booking !== 'object' || Array.isArray(parsed.booking)) {
      throw new HttpError(400, 'metadata.booking must be an object');
    }
    const provider = optionalString(parsed.booking.provider, 120);
    const reference = optionalString(parsed.booking.reference, 80);
    const rawUrl = optionalString(parsed.booking.url, 500);

    let safeUrl = '';
    if (rawUrl) {
      let urlObj;
      try {
        urlObj = new URL(rawUrl);
      } catch {
        throw new HttpError(400, 'Booking URL must be a valid http:// or https:// link');
      }
      if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
        throw new HttpError(400, 'Booking URL must use http:// or https://');
      }
      if (urlObj.username || urlObj.password) {
        throw new HttpError(400, 'Booking URL must not contain embedded credentials');
      }
      safeUrl = urlObj.toString();
    }

    if (provider || reference || safeUrl) {
      normalized.booking = {
        ...(provider ? { provider } : {}),
        ...(reference ? { reference } : {}),
        ...(safeUrl ? { url: safeUrl } : {}),
      };
    }
  }

  const serialized = JSON.stringify(normalized);
  if (Buffer.byteLength(serialized, 'utf8') > MAX_METADATA_JSON_BYTES) {
    throw new HttpError(400, 'Expense metadata exceeds maximum allowed size');
  }

  return serialized;
}

/**
 * Validates and normalizes an expense payload.
 * When creating/updating an already-Paid expense without an `estimated_due_date`,
 * `estimated_due_date` defaults to `date_paid` so the schema's NOT NULL constraint is satisfied.
 */
function validateExpenseInput(body, db, metadata, { allowedLegacyCategory = null } = {}) {
  let holidayId = null;
  if (body?.holiday_id !== null && body?.holiday_id !== undefined && body?.holiday_id !== '') {
    holidayId = parsePositiveIntId(body.holiday_id, 'holiday_id');
    const holidayExists = db.prepare('SELECT id FROM holidays WHERE id = ?').get(holidayId);
    if (!holidayExists) {
      throw new HttpError(400, 'Selected holiday does not exist');
    }
  }

  const allowedCategories =
    allowedLegacyCategory && !metadata.expenseCategories.includes(allowedLegacyCategory)
      ? [...metadata.expenseCategories, allowedLegacyCategory]
      : metadata.expenseCategories;
  const category = requireOneOf(body?.category, allowedCategories, 'Category');
  const description = requireNonEmptyString(body?.description, 'Description', 200);

  let estimatedCostPence = null;
  if (body?.estimated_cost_pence !== null && body?.estimated_cost_pence !== undefined) {
    estimatedCostPence = requireIntegerPence(body.estimated_cost_pence, 'Estimated cost');
  }

  const costPence = requireIntegerPence(body?.cost_pence, 'Cost');
  const isPaid = body?.is_paid === true || body?.is_paid === 1 ? 1 : 0;

  let datePaid = null;
  if (isPaid === 1) {
    datePaid = body?.date_paid ? requireIsoDate(body.date_paid, 'Date paid') : todayIsoDate();
  }

  const estimatedDueDate =
    isPaid === 1 && !body?.estimated_due_date
      ? datePaid
      : requireIsoDate(body?.estimated_due_date, 'Estimated due date');

  const notes = optionalString(body?.notes, 2000);
  const metadataJson = sanitizeExpenseMetadata(
    body?.metadata !== undefined ? body.metadata : body?.metadata_json
  );

  return {
    holidayId,
    category,
    description,
    estimatedCostPence,
    costPence,
    isPaid,
    estimatedDueDate,
    datePaid,
    notes,
    metadataJson,
  };
}

/**
 * Fetches a single expense joined with its parent holiday's name and status.
 */
function fetchExpenseById(db, id) {
  return db
    .prepare(`
      SELECT e.*, h.name AS holiday_name, h.status AS holiday_status
      FROM expenses e
      LEFT JOIN holidays h ON h.id = e.holiday_id
      WHERE e.id = ?
    `)
    .get(id);
}

/**
 * Creates the `/api/expenses` CRUD, batch insert, bulk operations, and payment-toggle router.
 */
export function createExpensesRouter({ db: fallbackDb = null } = {}) {
  const router = express.Router();
  const getDb = (req) => req.db || fallbackDb;

  router.get('/', (req, res) => {
    const db = getDb(req);
    const conditions = [];
    const params = [];

    if (req.query.holidayId === 'null' || req.query.holidayId === 'general') {
      conditions.push('e.holiday_id IS NULL');
    } else if (req.query.holidayId) {
      conditions.push('e.holiday_id = ?');
      params.push(parsePositiveIntId(req.query.holidayId, 'holidayId'));
    }

    if (req.query.isPaid === '0' || req.query.isPaid === '1') {
      conditions.push('e.is_paid = ?');
      params.push(Number(req.query.isPaid));
    }

    if (req.query.category) {
      conditions.push('e.category = ?');
      params.push(String(req.query.category));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(`
        SELECT e.*, h.name AS holiday_name, h.status AS holiday_status
        FROM expenses e
        LEFT JOIN holidays h ON h.id = e.holiday_id
        ${whereClause}
        ORDER BY COALESCE(CASE WHEN e.is_paid = 1 THEN e.date_paid END, e.estimated_due_date) ASC, e.id ASC
      `)
      .all(...params);

    res.json({ expenses: rows });
  });

  // Batch create 2–24 expenses atomically (Deposit + Balance splits, Repeat Annually).
  router.post('/batch', (req, res) => {
    const db = getDb(req);
    const rawItems = req.body?.expenses;
    if (!Array.isArray(rawItems) || rawItems.length < 2 || rawItems.length > 24) {
      throw new HttpError(400, 'expenses must be an array containing between 2 and 24 items');
    }

    const metadata = loadEffectiveMetadata(db);
    const validatedItems = rawItems.map((item) => validateExpenseInput(item, db, metadata));

    const insertStmt = db.prepare(`
      INSERT INTO expenses (
        holiday_id, category, description, estimated_cost_pence, cost_pence,
        is_paid, estimated_due_date, date_paid, notes, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertBatch = db.transaction((items) => {
      const ids = [];
      for (const data of items) {
        const info = insertStmt.run(
          data.holidayId,
          data.category,
          data.description,
          data.estimatedCostPence,
          data.costPence,
          data.isPaid,
          data.estimatedDueDate,
          data.datePaid,
          data.notes,
          data.metadataJson
        );
        ids.push(info.lastInsertRowid);
      }
      return ids;
    });

    const insertedIds = insertBatch(validatedItems);
    const expenses = insertedIds.map((id) => fetchExpenseById(db, id));
    res.status(201).json({ expenses });
  });

  // Bulk operations on selected expense rows: mark_paid, move, shift_dates, delete.
  router.post('/bulk', (req, res) => {
    const db = getDb(req);
    const action = requireOneOf(
      req.body?.action,
      ['mark_paid', 'move', 'shift_dates', 'delete'],
      'Bulk action'
    );

    const rawIds = req.body?.ids;
    if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 200) {
      throw new HttpError(400, 'ids must be a non-empty array of up to 200 expense IDs');
    }
    const uniqueIds = Array.from(new Set(rawIds.map((raw) => parsePositiveIntId(raw, 'expense ID'))));

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const existingRows = db
      .prepare(`SELECT * FROM expenses WHERE id IN (${placeholders})`)
      .all(...uniqueIds);

    if (existingRows.length === 0) {
      throw new HttpError(404, 'No matching expenses found');
    }

    if (action === 'mark_paid') {
      const datePaid = req.body?.date_paid
        ? requireIsoDate(req.body.date_paid, 'Date paid')
        : todayIsoDate();

      const tx = db.transaction(() => {
        const info = db
          .prepare(
            `UPDATE expenses SET is_paid = 1, date_paid = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`
          )
          .run(datePaid, ...uniqueIds);
        return info.changes;
      });

      const updatedCount = tx();
      return res.json({ action, updatedCount, date_paid: datePaid });
    }

    if (action === 'move') {
      let targetHolidayId = null;
      if (
        req.body?.holiday_id !== null &&
        req.body?.holiday_id !== undefined &&
        req.body?.holiday_id !== ''
      ) {
        targetHolidayId = parsePositiveIntId(req.body.holiday_id, 'holiday_id');
        const exists = db.prepare('SELECT id FROM holidays WHERE id = ?').get(targetHolidayId);
        if (!exists) {
          throw new HttpError(400, 'Target holiday does not exist');
        }
      }

      const tx = db.transaction(() => {
        const info = db
          .prepare(
            `UPDATE expenses SET holiday_id = ?, updated_at = datetime('now') WHERE id IN (${placeholders})`
          )
          .run(targetHolidayId, ...uniqueIds);
        return info.changes;
      });

      const updatedCount = tx();
      return res.json({ action, updatedCount, holiday_id: targetHolidayId });
    }

    if (action === 'shift_dates') {
      const unit = requireOneOf(req.body?.unit, ['days', 'weeks', 'months'], 'Shift unit');
      const amount = Number(req.body?.amount);
      const maxAbs = unit === 'months' ? 120 : unit === 'weeks' ? 520 : 3650;
      if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > maxAbs) {
        throw new HttpError(
          400,
          `Shift amount must be a non-zero integer between -${maxAbs} and ${maxAbs}`
        );
      }

      const unpaidRows = existingRows.filter((row) => !row.is_paid);
      const skippedPaidCount = existingRows.length - unpaidRows.length;

      const updateDueStmt = db.prepare(
        `UPDATE expenses SET estimated_due_date = ?, updated_at = datetime('now') WHERE id = ?`
      );

      const tx = db.transaction((rows) => {
        for (const row of rows) {
          const nextDate =
            unit === 'months'
              ? addMonthsClampedIso(row.estimated_due_date, amount)
              : addDaysIso(row.estimated_due_date, unit === 'weeks' ? amount * 7 : amount);
          updateDueStmt.run(nextDate, row.id);
        }
      });
      tx(unpaidRows);

      return res.json({
        action,
        updatedCount: unpaidRows.length,
        skippedPaidCount,
        amount,
        unit,
      });
    }

    // action === 'delete'
    const tx = db.transaction(() => {
      const info = db.prepare(`DELETE FROM expenses WHERE id IN (${placeholders})`).run(...uniqueIds);
      return info.changes;
    });
    const deletedCount = tx();
    return res.json({ action, deletedCount, ids: uniqueIds });
  });

  router.post('/', (req, res) => {
    const db = getDb(req);
    const metadata = loadEffectiveMetadata(db);
    const data = validateExpenseInput(req.body, db, metadata);

    const info = db
      .prepare(`
        INSERT INTO expenses (
          holiday_id, category, description, estimated_cost_pence, cost_pence,
          is_paid, estimated_due_date, date_paid, notes, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        data.holidayId,
        data.category,
        data.description,
        data.estimatedCostPence,
        data.costPence,
        data.isPaid,
        data.estimatedDueDate,
        data.datePaid,
        data.notes,
        data.metadataJson
      );

    res.status(201).json({ expense: fetchExpenseById(db, info.lastInsertRowid) });
  });

  router.put('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'expense ID');
    const existing = db
      .prepare('SELECT id, category, metadata_json FROM expenses WHERE id = ?')
      .get(id);
    if (!existing) throw new HttpError(404, 'Expense not found');

    const metadata = loadEffectiveMetadata(db);
    const bodyWithFallbackMeta =
      req.body?.metadata === undefined && req.body?.metadata_json === undefined
        ? { ...req.body, metadata_json: existing.metadata_json }
        : req.body;
    const data = validateExpenseInput(bodyWithFallbackMeta, db, metadata, {
      allowedLegacyCategory: existing.category,
    });

    db.prepare(`
      UPDATE expenses
      SET holiday_id = ?, category = ?, description = ?, estimated_cost_pence = ?,
          cost_pence = ?, is_paid = ?, estimated_due_date = ?, date_paid = ?, notes = ?,
          metadata_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      data.holidayId,
      data.category,
      data.description,
      data.estimatedCostPence,
      data.costPence,
      data.isPaid,
      data.estimatedDueDate,
      data.datePaid,
      data.notes,
      data.metadataJson,
      id
    );

    res.json({ expense: fetchExpenseById(db, id) });
  });

  router.patch('/:id/toggle-paid', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'expense ID');
    const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Expense not found');

    const nextIsPaid =
      req.body?.is_paid !== undefined
        ? req.body.is_paid === true || req.body.is_paid === 1
          ? 1
          : 0
        : existing.is_paid === 1
          ? 0
          : 1;

    const nextCostPence =
      req.body?.cost_pence !== undefined
        ? requireIntegerPence(req.body.cost_pence, 'Cost')
        : existing.cost_pence;

    const nextDatePaid =
      nextIsPaid === 1
        ? req.body?.date_paid
          ? requireIsoDate(req.body.date_paid, 'Date paid')
          : existing.date_paid || todayIsoDate()
        : null;

    db.prepare(`
      UPDATE expenses
      SET is_paid = ?, cost_pence = ?, date_paid = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextIsPaid, nextCostPence, nextDatePaid, id);

    res.json({ expense: fetchExpenseById(db, id) });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'expense ID');
    const info = db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Expense not found');
    res.json({ deleted: true, id });
  });

  return router;
}
