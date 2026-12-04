import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { localTodayIsoDate } from '../services/dateUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DEV_SEED_PATH = path.resolve(__dirname, '../../../data/seeds/dev-seed.json');

/**
 * Deletes all transactional rows (`expenses`, `holidays`, `savings_contributions`,
 * `adjustments`) and resets their autoincrement counters.
 */
export function clearTransactionalData(db) {
  db.exec(`
    DELETE FROM expenses;
    DELETE FROM holidays;
    DELETE FROM savings_contributions;
    DELETE FROM adjustments;
    DELETE FROM sqlite_sequence WHERE name IN ('expenses', 'holidays', 'savings_contributions', 'adjustments');
  `);
}

/**
 * Checks whether the database already contains an `app_settings` row or any
 * transactional records so destructive resets require explicit confirmation.
 */
export function hasExistingData(db) {
  const settings = db.prepare('SELECT id FROM app_settings WHERE id = 1').get();
  if (settings) return true;
  const counts = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM holidays) +
        (SELECT COUNT(*) FROM expenses) +
        (SELECT COUNT(*) FROM savings_contributions) +
        (SELECT COUNT(*) FROM adjustments) AS total
    `)
    .get();
  return (counts?.total || 0) > 0;
}

/**
 * Initializes a clean live database with an `app_settings` singleton row and
 * clears any leftover transactional rows.
 */
export function initLiveDatabase(
  db,
  {
    username = process.env.APP_USERNAME || 'holiday-admin',
    password = process.env.APP_PASSWORD || 'holiday-setup-change-me',
    startingBalancePence = 0,
    startingBalanceDate = localTodayIsoDate(),
    lowBalanceWarningPence = 0,
    defaultHorizonMonths = 60,
  } = {}
) {
  const passwordHash = bcrypt.hashSync(password, 10);

  const tx = db.transaction(() => {
    clearTransactionalData(db);
    db.prepare(`
      INSERT INTO app_settings (
        id, username, password_hash, starting_balance_pence, starting_balance_date,
        low_balance_warning_pence, default_horizon_months, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        username = excluded.username,
        password_hash = excluded.password_hash,
        starting_balance_pence = excluded.starting_balance_pence,
        starting_balance_date = excluded.starting_balance_date,
        low_balance_warning_pence = excluded.low_balance_warning_pence,
        default_horizon_months = excluded.default_horizon_months,
        updated_at = datetime('now')
    `).run(
      username,
      passwordHash,
      startingBalancePence,
      startingBalanceDate,
      lowBalanceWarningPence,
      defaultHorizonMonths
    );
  });

  tx();
}

/**
 * Populates the database with synthetic demo data from `data/seeds/dev-seed.json`.
 * Replaces any existing transactional rows so repeated runs are deterministic.
 */
export function seedDevDatabase(
  db,
  {
    seedPath = DEFAULT_DEV_SEED_PATH,
    username = process.env.APP_USERNAME || 'holiday-admin',
    password = process.env.APP_PASSWORD || 'dev-password',
  } = {}
) {
  const seedData = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const passwordHash = bcrypt.hashSync(password, 10);

  const tx = db.transaction(() => {
    clearTransactionalData(db);

    const s = seedData.settings;
    db.prepare(`
      INSERT INTO app_settings (
        id, username, password_hash, starting_balance_pence, starting_balance_date,
        low_balance_warning_pence, default_horizon_months, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        username = excluded.username,
        password_hash = excluded.password_hash,
        starting_balance_pence = excluded.starting_balance_pence,
        starting_balance_date = excluded.starting_balance_date,
        low_balance_warning_pence = excluded.low_balance_warning_pence,
        default_horizon_months = excluded.default_horizon_months,
        updated_at = datetime('now')
    `).run(
      username,
      passwordHash,
      s.starting_balance_pence,
      s.starting_balance_date,
      s.low_balance_warning_pence ?? 0,
      s.default_horizon_months ?? 60
    );

    const insertHoliday = db.prepare(`
      INSERT INTO holidays (name, destination, start_date, end_date, status, notes, budget_pence)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const holidayIdByName = new Map();
    for (const h of seedData.holidays) {
      const info = insertHoliday.run(
        h.name,
        h.destination ?? '',
        h.start_date,
        h.end_date,
        h.status,
        h.notes ?? '',
        h.budget_pence ?? null
      );
      holidayIdByName.set(h.name, info.lastInsertRowid);
    }

    const insertExpense = db.prepare(`
      INSERT INTO expenses (
        holiday_id, category, description, estimated_cost_pence, cost_pence,
        is_paid, estimated_due_date, date_paid, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const e of seedData.expenses) {
      const holidayId = e.holiday_name ? holidayIdByName.get(e.holiday_name) ?? null : null;
      if (e.holiday_name && holidayId === null) {
        throw new Error(`Unknown holiday_name in dev seed: ${e.holiday_name}`);
      }
      insertExpense.run(
        holidayId,
        e.category,
        e.description,
        e.estimated_cost_pence ?? null,
        e.cost_pence,
        e.is_paid ? 1 : 0,
        e.estimated_due_date,
        e.date_paid ?? null,
        e.notes ?? ''
      );
    }

    const insertContribution = db.prepare(`
      INSERT INTO savings_contributions (effective_from, monthly_amount_pence, notes)
      VALUES (?, ?, ?)
    `);
    for (const c of seedData.savings_contributions) {
      insertContribution.run(c.effective_from, c.monthly_amount_pence, c.notes ?? '');
    }

    const insertAdjustment = db.prepare(`
      INSERT INTO adjustments (adjustment_date, type, amount_pence, description, notes)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const a of seedData.adjustments) {
      insertAdjustment.run(
        a.adjustment_date,
        a.type,
        a.amount_pence,
        a.description,
        a.notes ?? ''
      );
    }
  });

  tx();
}
