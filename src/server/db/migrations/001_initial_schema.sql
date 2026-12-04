-- 001_initial_schema.sql
-- Baseline schema for Holiday Costs & Savings Tracker (v1.0.0)
-- All money values are stored as integer pence (GBP) to prevent floating-point drift.
-- All dates are stored as ISO YYYY-MM-DD (displayed/entered as UK DD/MM/YYYY in UI).

CREATE TABLE IF NOT EXISTS _schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  password_hash TEXT NOT NULL,
  starting_balance_pence INTEGER NOT NULL DEFAULT 0,
  starting_balance_date TEXT NOT NULL,
  low_balance_warning_pence INTEGER NOT NULL DEFAULT 0,
  default_horizon_months INTEGER NOT NULL DEFAULT 60,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Planned',
  notes TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  holiday_id INTEGER NULL REFERENCES holidays(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  estimated_cost_pence INTEGER NULL,
  cost_pence INTEGER NOT NULL,
  is_paid INTEGER NOT NULL DEFAULT 0 CHECK (is_paid IN (0, 1)),
  estimated_due_date TEXT NOT NULL,
  date_paid TEXT NULL,
  notes TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS savings_contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  effective_from TEXT NOT NULL UNIQUE,
  monthly_amount_pence INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  adjustment_date TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_pence INTEGER NOT NULL,
  description TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_holidays_start_date ON holidays(start_date);
CREATE INDEX IF NOT EXISTS idx_holidays_status ON holidays(status);
CREATE INDEX IF NOT EXISTS idx_expenses_holiday_id ON expenses(holiday_id);
CREATE INDEX IF NOT EXISTS idx_expenses_effective ON expenses(is_paid, date_paid, estimated_due_date);
CREATE INDEX IF NOT EXISTS idx_contributions_effective_from ON savings_contributions(effective_from);
CREATE INDEX IF NOT EXISTS idx_adjustments_date ON adjustments(adjustment_date);
