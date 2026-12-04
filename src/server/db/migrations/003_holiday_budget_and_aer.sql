-- 003_holiday_budget_and_aer.sql
-- Adds optional per-holiday target budget (integer GBP pence) and opt-in future
-- projected savings interest rate (integer basis points, where 450 = 4.50% AER).

ALTER TABLE holidays ADD COLUMN budget_pence INTEGER NULL;
ALTER TABLE app_settings ADD COLUMN expected_aer_bps INTEGER NOT NULL DEFAULT 0;
