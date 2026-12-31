import express from 'express';
import { loadEffectiveMetadata } from '../services/metadata.js';
import {
  calculateReconciliation,
  loadAndCalculateFromDb,
} from '../services/projectionEngine.js';
import {
  HttpError,
  optionalString,
  parsePlannedIdsParam,
  parsePositiveIntId,
  requireIntegerPence,
  requireIsoDate,
  requireNonEmptyString,
  requireOneOf,
  todayIsoDate,
} from '../utils/validation.js';

/**
 * Validates a one-off adjustment payload (non-zero signed integer pence).
 */
function validateAdjustmentInput(body, metadata, { allowedLegacyType = null } = {}) {
  const adjustmentDate = requireIsoDate(body?.adjustment_date, 'Adjustment date');
  const allowedTypes =
    allowedLegacyType && !metadata.adjustmentTypes.includes(allowedLegacyType)
      ? [...metadata.adjustmentTypes, allowedLegacyType]
      : metadata.adjustmentTypes;
  const type = requireOneOf(body?.type, allowedTypes, 'Type');
  const amountPence = requireIntegerPence(body?.amount_pence, 'Amount', {
    allowNegative: true,
    allowZero: false,
  });
  const description = requireNonEmptyString(body?.description, 'Description', 200);
  const notes = optionalString(body?.notes, 2000);
  return { adjustmentDate, type, amountPence, description, notes };
}

/**
 * Normalizes `plannedIds` whether sent as a JSON array or comma-separated string.
 */
function resolvePlannedIds(body) {
  if (Array.isArray(body?.plannedIds)) {
    return body.plannedIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  }
  if (typeof body?.plannedIds === 'string') {
    return parsePlannedIdsParam(body.plannedIds);
  }
  return [];
}

/**
 * Parses reconciliation inputs and computes the projection comparison used by
 * both `/reconcile/preview` and `/reconcile`.
 */
function computeReconciliationPreview(db, body) {
  const targetBalancePence = requireIntegerPence(
    body?.target_balance_pence,
    'Bank balance',
    { allowNegative: true, allowZero: true }
  );
  const targetDate = body?.target_date
    ? requireIsoDate(body.target_date, 'Reconciliation date')
    : todayIsoDate();
  const plannedIds = resolvePlannedIds(body);

  try {
    const { projection } = loadAndCalculateFromDb(db, {
      includedPlannedIds: plannedIds,
      referenceDate: targetDate,
    });
    const preview = calculateReconciliation({ targetBalancePence, targetDate, projection });
    return { targetDate, preview };
  } catch (err) {
    throw new HttpError(400, err.message);
  }
}

/**
 * Creates the `/api/adjustments` CRUD + bank reconciliation router.
 */
export function createAdjustmentsRouter({ db: fallbackDb = null } = {}) {
  const router = express.Router();
  const getDb = (req) => req.db || fallbackDb;

  router.get('/', (req, res) => {
    const db = getDb(req);
    const rows = db
      .prepare('SELECT * FROM adjustments ORDER BY adjustment_date DESC, id DESC')
      .all();
    res.json({ adjustments: rows });
  });

  router.post('/', (req, res) => {
    const db = getDb(req);
    const metadata = loadEffectiveMetadata(db);
    const { adjustmentDate, type, amountPence, description, notes } = validateAdjustmentInput(
      req.body,
      metadata
    );

    const info = db
      .prepare(`
        INSERT INTO adjustments (adjustment_date, type, amount_pence, description, notes)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(adjustmentDate, type, amountPence, description, notes);

    const adjustment = db
      .prepare('SELECT * FROM adjustments WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json({ adjustment });
  });

  router.put('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'adjustment ID');
    const existing = db.prepare('SELECT id, type FROM adjustments WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Adjustment not found');

    const metadata = loadEffectiveMetadata(db);
    const { adjustmentDate, type, amountPence, description, notes } = validateAdjustmentInput(
      req.body,
      metadata,
      { allowedLegacyType: existing.type }
    );

    db.prepare(`
      UPDATE adjustments
      SET adjustment_date = ?, type = ?, amount_pence = ?, description = ?, notes = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(adjustmentDate, type, amountPence, description, notes, id);

    const adjustment = db.prepare('SELECT * FROM adjustments WHERE id = ?').get(id);
    res.json({ adjustment });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'adjustment ID');
    const info = db.prepare('DELETE FROM adjustments WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Adjustment not found');
    res.json({ deleted: true, id });
  });

  router.post('/reconcile/preview', (req, res) => {
    const db = getDb(req);
    const { preview } = computeReconciliationPreview(db, req.body);
    res.json({ preview });
  });

  router.post('/reconcile', (req, res) => {
    const db = getDb(req);
    const description = optionalString(req.body?.description, 200) || 'Bank balance reconciliation';
    const notes = optionalString(req.body?.notes, 2000);
    const { targetDate, preview } = computeReconciliationPreview(db, req.body);

    if (preview.differencePence === 0) {
      throw new HttpError(400, 'Projected balance already matches the bank balance');
    }

    const info = db
      .prepare(`
        INSERT INTO adjustments (adjustment_date, type, amount_pence, description, notes)
        VALUES (?, 'Bank Reconciliation', ?, ?, ?)
      `)
      .run(targetDate, preview.differencePence, description, notes);

    const adjustment = db
      .prepare('SELECT * FROM adjustments WHERE id = ?')
      .get(info.lastInsertRowid);

    res.status(201).json({ adjustment, preview });
  });

  return router;
}
