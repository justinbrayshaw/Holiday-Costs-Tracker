import express from 'express';
import {
  HttpError,
  optionalString,
  parsePositiveIntId,
  requireFirstOfMonthIso,
  requireIntegerPence,
} from '../utils/validation.js';

/**
 * Validates a monthly contribution rule (must start on the 1st of a month; £0.00 allowed to pause).
 */
function validateContributionInput(body) {
  const effectiveFrom = requireFirstOfMonthIso(body?.effective_from, 'Effective from date');
  const monthlyAmountPence = requireIntegerPence(
    body?.monthly_amount_pence,
    'Monthly amount'
  );
  const notes = optionalString(body?.notes, 500);
  return { effectiveFrom, monthlyAmountPence, notes };
}

/**
 * Creates the `/api/contributions` CRUD router.
 */
export function createContributionsRouter({ db: fallbackDb = null } = {}) {
  const router = express.Router();
  const getDb = (req) => req.db || fallbackDb;

  router.get('/', (req, res) => {
    const db = getDb(req);
    const rows = db
      .prepare('SELECT * FROM savings_contributions ORDER BY effective_from ASC, id ASC')
      .all();
    res.json({ contributions: rows });
  });

  router.post('/', (req, res) => {
    const db = getDb(req);
    const { effectiveFrom, monthlyAmountPence, notes } = validateContributionInput(req.body);

    try {
      const info = db
        .prepare(`
          INSERT INTO savings_contributions (effective_from, monthly_amount_pence, notes)
          VALUES (?, ?, ?)
        `)
        .run(effectiveFrom, monthlyAmountPence, notes);

      const contribution = db
        .prepare('SELECT * FROM savings_contributions WHERE id = ?')
        .get(info.lastInsertRowid);
      res.status(201).json({ contribution });
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed')) {
        throw new HttpError(
          409,
          `A contribution rule already exists for ${effectiveFrom}. Edit the existing rule instead.`
        );
      }
      throw err;
    }
  });

  router.put('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'contribution ID');
    const existing = db.prepare('SELECT id FROM savings_contributions WHERE id = ?').get(id);
    if (!existing) throw new HttpError(404, 'Contribution rule not found');

    const { effectiveFrom, monthlyAmountPence, notes } = validateContributionInput(req.body);

    try {
      db.prepare(`
        UPDATE savings_contributions
        SET effective_from = ?, monthly_amount_pence = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(effectiveFrom, monthlyAmountPence, notes, id);
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed')) {
        throw new HttpError(409, `A contribution rule already exists for ${effectiveFrom}.`);
      }
      throw err;
    }

    const contribution = db.prepare('SELECT * FROM savings_contributions WHERE id = ?').get(id);
    res.json({ contribution });
  });

  router.delete('/:id', (req, res) => {
    const db = getDb(req);
    const id = parsePositiveIntId(req.params.id, 'contribution ID');
    const info = db.prepare('DELETE FROM savings_contributions WHERE id = ?').run(id);
    if (info.changes === 0) throw new HttpError(404, 'Contribution rule not found');
    res.json({ deleted: true, id });
  });

  return router;
}
