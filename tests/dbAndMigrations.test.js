import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openDatabase } from '../src/server/db/connection.js';
import { runDatabaseBackup } from '../src/server/db/cli-backup.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { initLiveDatabase, seedDevDatabase } from '../src/server/db/seed.js';
import { loadSystemMetadata } from '../src/server/services/metadata.js';
import { loadAndCalculateFromDb } from '../src/server/services/projectionEngine.js';

describe('SQLite migrations, seeding & metadata', () => {
  it('loads valid system metadata config', () => {
    const metadata = loadSystemMetadata();
    expect(metadata.currency.code).toBe('GBP');
    expect(metadata.dateFormat).toBe('DD/MM/YYYY');
    expect(metadata.expenseCategories).toContain('Flights');
    expect(metadata.holidayStatuses).toEqual(['Planned', 'Booked', 'Completed', 'Cancelled']);
    expect(metadata.adjustmentTypes).toContain('Bank Reconciliation');
  });

  it('runs migrations idempotently and enforces ON DELETE SET NULL on holiday removal', () => {
    const db = openDatabase(':memory:');
    try {
      const first = runMigrations(db);
      expect(first).toEqual([
        '001_initial_schema.sql',
        '002_auth_username.sql',
        '003_holiday_budget_and_aer.sql',
        '004_holiday_files.sql',
      ]);

      const second = runMigrations(db);
      expect(second).toEqual([]);

      // Verify Phase 9 columns exist with expected defaults
      seedDevDatabase(db);
      const settingsRow = db.prepare('SELECT expected_aer_bps FROM app_settings WHERE id = 1').get();
      expect(settingsRow.expected_aer_bps).toBe(0);
      const holRow = db.prepare('SELECT budget_pence FROM holidays LIMIT 1').get();
      expect(holRow).toHaveProperty('budget_pence');

      const beforeDelete = db
        .prepare('SELECT id, holiday_id FROM expenses WHERE holiday_id IS NOT NULL LIMIT 1')
        .get();
      expect(beforeDelete).toBeDefined();

      db.prepare('DELETE FROM holidays WHERE id = ?').run(beforeDelete.holiday_id);

      const afterDelete = db
        .prepare('SELECT id, holiday_id FROM expenses WHERE id = ?')
        .get(beforeDelete.id);
      expect(afterDelete.holiday_id).toBeNull();
    } finally {
      db.close();
    }
  });

  it('calculates projection and dashboard from seeded database and cleanly resets on initLiveDatabase', () => {
    const db = openDatabase(':memory:');
    try {
      runMigrations(db);
      seedDevDatabase(db);

      const calc = loadAndCalculateFromDb(db, { referenceDate: '2026-11-12' });
      expect(calc.holidays).toHaveLength(4);
      expect(calc.expenses).toHaveLength(11);
      expect(calc.projection.currentMonth.monthKey).toBe('2026-11');
      expect(calc.dashboard.generalSummary.expenseCount).toBe(1);

      initLiveDatabase(db, {
        password: 'test-live-password',
        startingBalancePence: 500000,
        startingBalanceDate: '2026-11-01',
      });

      const liveCalc = loadAndCalculateFromDb(db, { referenceDate: '2026-11-12' });
      expect(liveCalc.holidays).toHaveLength(0);
      expect(liveCalc.expenses).toHaveLength(0);
      expect(liveCalc.contributions).toHaveLength(0);
      expect(liveCalc.adjustments).toHaveLength(0);
      expect(liveCalc.settings.starting_balance_pence).toBe(500000);
    } finally {
      db.close();
    }
  });

  it('creates a valid WAL-safe SQLite backup and prunes snapshots older than retentionDays', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-cli-backup-test-'));
    const dbPath = path.join(tempDir, 'holiday-tracker.db');
    const backupDir = path.join(tempDir, 'backups');

    try {
      const db = openDatabase(dbPath);
      try {
        runMigrations(db);
        seedDevDatabase(db);
      } finally {
        db.close();
      }

      fs.mkdirSync(backupDir, { recursive: true });
      const oldBackupPath = path.join(backupDir, 'holiday-tracker-2026-09-01.db');
      const recentBackupPath = path.join(backupDir, 'holiday-tracker-2026-11-10.db');
      const unrelatedFile = path.join(backupDir, 'README.txt');
      fs.writeFileSync(oldBackupPath, 'old-snapshot');
      fs.writeFileSync(recentBackupPath, 'recent-snapshot');
      fs.writeFileSync(unrelatedFile, 'keep-me');

      const result = await runDatabaseBackup({
        dbPath,
        backupDir,
        retentionDays: 30,
        now: new Date(2026, 10, 19, 3, 15, 0),
      });

      expect(result.backupPath).toBe(path.join(backupDir, 'holiday-tracker-2026-11-19.db'));
      expect(result.pruned).toEqual(['holiday-tracker-2026-09-01.db']);
      expect(fs.existsSync(oldBackupPath)).toBe(false);
      expect(fs.existsSync(recentBackupPath)).toBe(true);
      expect(fs.existsSync(unrelatedFile)).toBe(true);

      const restoredDb = openDatabase(result.backupPath);
      try {
        const holidayCount = restoredDb.prepare('SELECT COUNT(*) AS count FROM holidays').get().count;
        expect(holidayCount).toBe(4);
      } finally {
        restoredDb.close();
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('upgrades an existing Phase 5 database cleanly with migration 003 without data loss', () => {
    const db = openDatabase(':memory:');
    try {
      const sql001 = fs.readFileSync(
        path.resolve('src/server/db/migrations/001_initial_schema.sql'),
        'utf8'
      );
      const sql002 = fs.readFileSync(
        path.resolve('src/server/db/migrations/002_auth_username.sql'),
        'utf8'
      );
      db.exec(sql001);
      db.exec(sql002);
      db.prepare("INSERT INTO _schema_migrations (version) VALUES ('001_initial_schema.sql')").run();
      db.prepare("INSERT INTO _schema_migrations (version) VALUES ('002_auth_username.sql')").run();
      db.prepare(
        "INSERT INTO app_settings (id, username, password_hash, starting_balance_pence, starting_balance_date) VALUES (1, 'admin', 'hash', 100000, '2026-08-01')"
      ).run();
      db.prepare(
        "INSERT INTO holidays (name, destination, start_date, end_date, status) VALUES ('Legacy Trip', 'Spain', '2027-06-01', '2027-06-08', 'Booked')"
      ).run();

      const applied = runMigrations(db);
      expect(applied).toEqual(['003_holiday_budget_and_aer.sql', '004_holiday_files.sql']);

      const settings = db.prepare('SELECT * FROM app_settings WHERE id = 1').get();
      expect(settings.starting_balance_pence).toBe(100000);
      expect(settings.expected_aer_bps).toBe(0);

      const holiday = db.prepare("SELECT * FROM holidays WHERE name = 'Legacy Trip'").get();
      expect(holiday).toBeDefined();
      expect(holiday.budget_pence).toBeNull();
    } finally {
      db.close();
    }
  });
});
