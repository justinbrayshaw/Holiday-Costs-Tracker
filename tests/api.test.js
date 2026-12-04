import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/server/db/connection.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { seedDevDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';

const TEST_USERNAME = 'x7k-family-access';
const TEST_PASSWORD = 'test-family-password';
const TEST_SECRET = 'test-session-secret-123456';

function setupTestServer(options = {}) {
  const db = openDatabase(':memory:');
  runMigrations(db);
  seedDevDatabase(db, { username: TEST_USERNAME, password: TEST_PASSWORD });
  const app = createApp({
    db,
    sessionSecret: TEST_SECRET,
    cookieSecure: false,
    ...options,
  });
  return { db, app };
}

function createApiAgent(app) {
  return request.agent(app).set('X-Requested-With', 'XMLHttpRequest');
}

describe('REST API integration tests', () => {
  let db;
  let app;

  beforeEach(() => {
    ({ db, app } = setupTestServer());
  });

  afterEach(() => {
    db.close();
  });

  it('enforces two-part authentication, noindex headers, and credential rotation', async () => {
    const robots = await request(app).get('/robots.txt');
    expect(robots.status).toBe(200);
    expect(robots.text).toContain('Disallow: /');
    expect(robots.headers['x-robots-tag']).toContain('noindex');

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const unauthDash = await request(app).get('/api/dashboard');
    expect(unauthDash.status).toBe(401);

    const unauthBackup = await request(app).get('/api/backups/database');
    expect(unauthBackup.status).toBe(401);

    const missingUser = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ password: TEST_PASSWORD });
    expect(missingUser.status).toBe(400);

    const wrongUser = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username: 'wrong-user', password: TEST_PASSWORD });
    expect(wrongUser.status).toBe(401);
    expect(wrongUser.body.error).toBe('Invalid credentials');

    const badLogin = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username: TEST_USERNAME, password: 'wrong-password' });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error).toBe('Invalid credentials');

    const agent = createApiAgent(app);
    const sessionBefore = await agent.get('/api/auth/session');
    expect(sessionBefore.body.authenticated).toBe(false);

    const loginRes = await agent
      .post('/api/auth/login')
      .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.authenticated).toBe(true);

    const sessionAfter = await agent.get('/api/auth/session');
    expect(sessionAfter.body.authenticated).toBe(true);

    // Settings never leak password_hash
    const settingsRes = await agent.get('/api/settings');
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.settings.password_hash).toBeUndefined();
    expect(settingsRes.body.settings.username).toBe(TEST_USERNAME);
    expect(settingsRes.body.settings.starting_balance_pence).toBe(250000);

    // Change credentials invalidates old tokens but keeps current agent authenticated
    const oldCookie = loginRes.headers['set-cookie'];
    const badCredChange = await agent
      .put('/api/settings/credentials')
      .send({ current_password: 'nope', new_password: 'new-password-123' });
    expect(badCredChange.status).toBe(401);

    const credChange = await agent
      .put('/api/settings/credentials')
      .send({
        current_password: TEST_PASSWORD,
        new_username: 'z9m-updated-id',
        new_password: 'new-password-123',
      });
    expect(credChange.status).toBe(200);
    expect(credChange.body.username).toBe('z9m-updated-id');

    // Old cookie is rejected after credential change
    const staleRes = await request(app).get('/api/settings').set('Cookie', oldCookie);
    expect(staleRes.status).toBe(401);

    // Current agent still works with rotated cookie
    const stillOk = await agent.get('/api/settings');
    expect(stillOk.status).toBe(200);
    expect(stillOk.body.settings.username).toBe('z9m-updated-id');

    // Logout clears cookie
    await agent.post('/api/auth/logout');
    const afterLogout = await agent.get('/api/settings');
    expect(afterLogout.status).toBe(401);
  });

  it('rate-limits repeated failed login attempts with 429', async () => {
    const { db: rlDb, app: rlApp } = setupTestServer({
      loginRateLimitOptions: { maxFailures: 3, windowMs: 60_000 },
    });

    try {
      for (let i = 0; i < 3; i += 1) {
        const fail = await request(rlApp)
          .post('/api/auth/login')
          .set('X-Requested-With', 'XMLHttpRequest')
          .send({ username: TEST_USERNAME, password: 'bad-password' });
        expect(fail.status).toBe(401);
      }

      const locked = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      expect(locked.status).toBe(429);
      expect(locked.headers['retry-after']).toBeDefined();
    } finally {
      rlDb.close();
    }
  });

  it('validates and performs full Holidays CRUD including deleteExpenses option', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const invalidDateOrder = await agent.post('/api/holidays').send({
      name: 'Invalid Trip',
      start_date: '2027-06-10',
      end_date: '2027-06-05',
      status: 'Planned',
    });
    expect(invalidDateOrder.status).toBe(400);

    const created = await agent.post('/api/holidays').send({
      name: '2027 Rome',
      destination: 'Rome, Italy',
      start_date: '2027-06-05',
      end_date: '2027-06-10',
      status: 'Planned',
      notes: 'City break',
    });
    expect(created.status).toBe(201);
    const holidayId = created.body.holiday.id;

    await agent.post('/api/expenses').send({
      holiday_id: holidayId,
      category: 'Flights',
      description: 'Flights to Rome',
      cost_pence: 22000,
      is_paid: 0,
      estimated_due_date: '2027-03-01',
    });

    const updated = await agent.put(`/api/holidays/${holidayId}`).send({
      name: '2027 Rome Updated',
      destination: 'Rome, Italy',
      start_date: '2027-06-05',
      end_date: '2027-06-11',
      status: 'Booked',
      notes: 'Flights booked',
    });
    expect(updated.status).toBe(200);
    expect(updated.body.holiday.status).toBe('Booked');

    const del = await agent.delete(`/api/holidays/${holidayId}?deleteExpenses=true`);
    expect(del.status).toBe(200);

    const checkExp = await agent.get(`/api/expenses?holidayId=${holidayId}`);
    expect(checkExp.body.expenses).toHaveLength(0);
  });

  it('handles General expenses, toggling Paid with cost update, and shifting projection months', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const created = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Classes / Tuition',
      description: 'Spanish term 2',
      estimated_cost_pence: 30000,
      cost_pence: 30000,
      is_paid: 0,
      estimated_due_date: '2026-12-01',
      notes: 'Credit card placeholder',
    });
    expect(created.status).toBe(201);
    const expenseId = created.body.expense.id;

    const projBefore = await agent.get('/api/projections?referenceDate=2026-11-12');
    const novBefore = projBefore.body.projection.months.find((m) => m.monthKey === '2026-11');
    const decBefore = projBefore.body.projection.months.find((m) => m.monthKey === '2026-12');
    expect(novBefore.expenses.some((e) => e.id === expenseId)).toBe(false);
    expect(decBefore.expenses.some((e) => e.id === expenseId)).toBe(true);

    // Paid early on 23/11/2026 and actual cost turned out to be £275.00
    const toggled = await agent
      .patch(`/api/expenses/${expenseId}/toggle-paid`)
      .send({
        is_paid: 1,
        date_paid: '2026-11-23',
        cost_pence: 27500,
      });
    expect(toggled.status).toBe(200);
    expect(toggled.body.expense.is_paid).toBe(1);
    expect(toggled.body.expense.cost_pence).toBe(27500);
    expect(toggled.body.expense.estimated_cost_pence).toBe(30000);

    const projAfter = await agent.get('/api/projections?referenceDate=2026-11-12');
    const novAfter = projAfter.body.projection.months.find((m) => m.monthKey === '2026-11');
    const decAfter = projAfter.body.projection.months.find((m) => m.monthKey === '2026-12');
    expect(novAfter.expenses.some((e) => e.id === expenseId)).toBe(true);
    expect(decAfter.expenses.some((e) => e.id === expenseId)).toBe(false);

    // Creating an already-Paid expense without estimated_due_date defaults estimated_due_date = date_paid
    const paidDirect = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Other',
      description: 'Paid immediately',
      cost_pence: 4500,
      is_paid: 1,
      date_paid: '2026-11-12',
    });
    expect(paidDirect.status).toBe(201);
    expect(paidDirect.body.expense.estimated_due_date).toBe('2026-11-12');
    expect(paidDirect.body.expense.date_paid).toBe('2026-11-12');
  });

  it('validates savings contributions and handles duplicate effective_from with 409', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const notFirst = await agent.post('/api/contributions').send({
      effective_from: '2027-01-15',
      monthly_amount_pence: 100000,
    });
    expect(notFirst.status).toBe(400);

    const duplicate = await agent.post('/api/contributions').send({
      effective_from: '2026-12-01',
      monthly_amount_pence: 95000,
    });
    expect(duplicate.status).toBe(409);

    const valid = await agent.post('/api/contributions').send({
      effective_from: '2027-06-01',
      monthly_amount_pence: 110000,
      notes: 'Pay rise',
    });
    expect(valid.status).toBe(201);
  });

  it('supports individual Planned holiday toggles, reconciliation preview & commit, and backups/CSVs', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const dashWithoutPlanned = await agent.get('/api/dashboard?referenceDate=2026-11-12');
    expect(dashWithoutPlanned.body.plannedHolidays).toHaveLength(1);
    const plannedId = dashWithoutPlanned.body.plannedHolidays[0].id;

    const projWithout = await agent.get('/api/projections?referenceDate=2026-11-12');
    const projWith = await agent.get(
      `/api/projections?referenceDate=2026-11-12&plannedIds=${plannedId}`
    );

    const oct27Without = projWithout.body.projection.months.find((m) => m.monthKey === '2027-10');
    const oct27With = projWith.body.projection.months.find((m) => m.monthKey === '2027-10');
    // Planned Island Escape costs £450 + £1,600 = £2,050 (205000 pence)
    expect(oct27Without.closingBalancePence - oct27With.closingBalancePence).toBe(205000);

    // Reconciliation preview & commit (mid-month cash-to-date comparison)
    const targetBalancePence = 400000;
    const previewRes = await agent
      .post('/api/adjustments/reconcile/preview')
      .send({ target_balance_pence: targetBalancePence, target_date: '2026-11-12' });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.preview.monthKey).toBe('2026-11');
    const expectedAdjustmentPence = previewRes.body.preview.differencePence;

    const commitRes = await agent
      .post('/api/adjustments/reconcile')
      .send({ target_balance_pence: targetBalancePence, target_date: '2026-11-12' });
    expect(commitRes.status).toBe(201);
    expect(commitRes.body.adjustment.type).toBe('Bank Reconciliation');
    expect(commitRes.body.adjustment.amount_pence).toBe(expectedAdjustmentPence);

    const projAfterRecon = await agent.get('/api/projections?referenceDate=2026-11-12');
    const novRecon = projAfterRecon.body.projection.months.find((m) => m.monthKey === '2026-11');
    expect(novRecon.closingBalancePence).toBe(
      previewRes.body.preview.projectedClosingBalancePence + expectedAdjustmentPence
    );

    // SQLite binary backup
    const dbBackup = await agent.get('/api/backups/database');
    expect(dbBackup.status).toBe(200);
    expect(dbBackup.headers['content-disposition']).toContain('.db');
    expect(Buffer.from(dbBackup.body).subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

    // JSON export (no password_hash)
    const jsonExport = await agent.get('/api/backups/export.json');
    expect(jsonExport.status).toBe(200);
    const parsedExport = JSON.parse(jsonExport.text);
    expect(parsedExport.settings.password_hash).toBeUndefined();
    expect(parsedExport.holidays).toHaveLength(4);

    // CSV exports with UK dates
    const expensesCsv = await agent.get('/api/backups/csv/expenses');
    expect(expensesCsv.status).toBe(200);
    expect(expensesCsv.text).toContain('Estimated Due Date');
    expect(expensesCsv.text).toContain('01/09/2026');

    const projCsv = await agent.get('/api/backups/csv/projections?horizonMonths=12');
    expect(projCsv.status).toBe(200);
    expect(projCsv.text).toContain('Closing Balance (GBP)');
    // Header + 12 months (or anchor-to-ref + 12)
    expect(projCsv.text.trim().split('\r\n').length).toBeGreaterThanOrEqual(13);
    expect(projCsv.text.trim().split('\r\n').length).toBeLessThan(25);
  });

  it('rejects CSRF requests lacking X-Requested-With or using form content types, neutralizes CSV formulas, and rate-limits credential updates', async () => {
    const { db: rlDb, app: rlApp } = setupTestServer({
      loginRateLimitOptions: { maxFailures: 2, windowMs: 60_000 },
    });

    try {
      // Mutating requests without X-Requested-With: XMLHttpRequest must be rejected with 403
      const missingCsrfHeader = await request(rlApp)
        .post('/api/auth/login')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      expect(missingCsrfHeader.status).toBe(403);

      const wrongCsrfHeader = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'evil-client')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      expect(wrongCsrfHeader.status).toBe(403);

      const agent = createApiAgent(rlApp);
      await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

      // Authenticated mutating JSON request without X-Requested-With must also be rejected
      const rawAgent = request.agent(rlApp);
      await rawAgent
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      const noHeaderMutation = await rawAgent.post('/api/holidays').send({
        name: 'No Header Trip',
        start_date: '2027-06-01',
        end_date: '2027-06-05',
        status: 'Planned',
      });
      expect(noHeaderMutation.status).toBe(403);

      // Cross-origin HTML form content-types must be blocked on mutating endpoints
      const formPost = await agent
        .post('/api/holidays')
        .set('Content-Type', 'application/x-www-form-urlencoded')
        .send('name=CSRF+Trip');
      expect(formPost.status).toBe(415);

      // Formula-prefixed text in expenses is neutralized with leading quote on CSV export,
      // while negative GBP numbers remain unquoted numeric values
      await agent.post('/api/expenses').send({
        holiday_id: null,
        category: 'Other',
        description: '=CMD("calc")',
        cost_pence: 1000,
        is_paid: 0,
        estimated_due_date: '2026-12-01',
      });
      await agent.post('/api/adjustments').send({
        adjustment_date: '2026-11-10',
        type: 'Other',
        amount_pence: -5000,
        description: 'Correction',
      });

      const expCsv = await agent.get('/api/backups/csv/expenses');
      expect(expCsv.text).toContain("'=CMD");

      const adjCsv = await agent.get('/api/backups/csv/adjustments');
      expect(adjCsv.text).toContain(',-50.00,');

      // Credential endpoint enforces rate limiting on repeated wrong current_password
      for (let i = 0; i < 2; i += 1) {
        const bad = await agent
          .put('/api/settings/credentials')
          .send({ current_password: 'wrong', new_password: 'new-password-123' });
        expect(bad.status).toBe(401);
      }
      const locked = await agent
        .put('/api/settings/credentials')
        .send({ current_password: TEST_PASSWORD, new_password: 'new-password-123' });
      expect(locked.status).toBe(429);
    } finally {
      rlDb.close();
    }
  });

  it('does not overstate balance after mid-month reconciliation when an unpaid bill is later paid', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // Add an unpaid £200 bill due later in Nov 2026 (25/11/2026)
    const billRes = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Other',
      description: 'Late-Nov bill',
      cost_pence: 20000,
      is_paid: 0,
      estimated_due_date: '2026-11-25',
    });
    expect(billRes.status).toBe(201);
    const billId = billRes.body.expense.id;

    // Check Nov projection before reconciliation
    const projBefore = await agent.get('/api/projections?referenceDate=2026-11-12');
    const novBefore = projBefore.body.projection.months.find((m) => m.monthKey === '2026-11');
    const expectedCashOnNov12 = novBefore.closingBalancePence + 20000;

    // Reconcile on 12/11/2026 when actual bank matches cash-to-date (before the £200 bill)
    const matchingPreview = await agent
      .post('/api/adjustments/reconcile/preview')
      .send({ target_balance_pence: expectedCashOnNov12, target_date: '2026-11-12' });
    expect(matchingPreview.status).toBe(200);
    expect(matchingPreview.body.preview.unpaidInMonthCount).toBe(1);
    expect(matchingPreview.body.preview.unpaidInMonthPence).toBe(20000);
    expect(matchingPreview.body.preview.differencePence).toBe(0);

    // Committing when already reconciled returns 400 rather than creating a bogus +£200 adjustment
    const noOpCommit = await agent
      .post('/api/adjustments/reconcile')
      .send({ target_balance_pence: expectedCashOnNov12, target_date: '2026-11-12' });
    expect(noOpCommit.status).toBe(400);

    // Now suppose actual bank has +£15.00 extra (unlogged interest) on 12/11/2026
    const reconCommit = await agent
      .post('/api/adjustments/reconcile')
      .send({ target_balance_pence: expectedCashOnNov12 + 1500, target_date: '2026-11-12' });
    expect(reconCommit.status).toBe(201);
    expect(reconCommit.body.adjustment.amount_pence).toBe(1500);

    // Mark the £200 bill as Paid on 25/11/2026
    const paidRes = await agent.patch(`/api/expenses/${billId}/toggle-paid`).send({
      is_paid: 1,
      date_paid: '2026-11-25',
    });
    expect(paidRes.status).toBe(200);

    // End-of-Nov projected closing balance must equal (Nov12 actual bank) - £200 bill = expectedCashOnNov12 + 1500 - 20000
    const projAfterPay = await agent.get('/api/projections?referenceDate=2026-11-25');
    const novAfterPay = projAfterPay.body.projection.months.find((m) => m.monthKey === '2026-11');
    expect(novAfterPay.closingBalancePence).toBe(novBefore.closingBalancePence + 1500);
  });

  it('sets strict security headers, no-store on API responses, validates projection/reconcile bounds, and exposes optional PORTAL_URL', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const dash = await agent.get('/api/dashboard?referenceDate=2026-11-12');
    expect(dash.status).toBe(200);
    expect(dash.headers['content-security-policy']).toContain("script-src 'self'");
    expect(dash.headers['content-security-policy']).not.toContain('unsafe-inline');
    expect(dash.headers['permissions-policy']).toContain('geolocation=()');
    expect(dash.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(dash.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(dash.headers['cache-control']).toBe('no-store');

    const backupRes = await agent.get('/api/backups/database');
    expect(backupRes.status).toBe(200);
    expect(backupRes.headers['cache-control']).toBe('no-store');

    const jsonRes = await agent.get('/api/backups/export.json');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers['cache-control']).toBe('no-store');

    const csvRes = await agent.get('/api/backups/csv/expenses');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['cache-control']).toBe('no-store');

    // Extreme referenceDate must return 400 instead of allocating huge month arrays
    const extremeProj = await agent.get('/api/projections?referenceDate=9999-12-31');
    expect(extremeProj.status).toBe(400);

    // Mid-month anchor rejects reconciliation before the anchor date in the same month
    await agent.put('/api/settings').send({
      starting_balance_pence: 250000,
      starting_balance_date: '2026-11-15',
      low_balance_warning_pence: null,
    });
    const preAnchorRecon = await agent
      .post('/api/adjustments/reconcile/preview')
      .send({ target_balance_pence: 250000, target_date: '2026-11-10' });
    expect(preAnchorRecon.status).toBe(400);

    // Optional PORTAL_URL validation in /api/metadata
    const prevPortalUrl = process.env.PORTAL_URL;
    try {
      process.env.PORTAL_URL = 'https://portal.example.com';
      const metaWithPortal = await agent.get('/api/metadata');
      expect(metaWithPortal.status).toBe(200);
      expect(metaWithPortal.body.metadata.portalUrl).toBe('https://portal.example.com/');

      process.env.PORTAL_URL = 'javascript:alert(1)';
      const metaWithBadPortal = await agent.get('/api/metadata');
      expect(metaWithBadPortal.status).toBe(200);
      expect(metaWithBadPortal.body.metadata.portalUrl).toBeUndefined();
    } finally {
      if (prevPortalUrl === undefined) {
        delete process.env.PORTAL_URL;
      } else {
        process.env.PORTAL_URL = prevPortalUrl;
      }
    }
  });

  it('rejects weak or placeholder SESSION_SECRET in production and caps rate-limit tracking by CF-Connecting-IP', async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      expect(() =>
        createApp({
          db,
          sessionSecret: 'replace-with-a-long-random-secret-string',
        })
      ).toThrow(/SESSION_SECRET/i);
      expect(() =>
        createApp({
          db,
          sessionSecret: 'short-secret',
        })
      ).toThrow(/at least 32 characters/i);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
    }

    const { db: rlDb, app: rlApp } = setupTestServer({
      loginRateLimitOptions: { maxFailures: 2, windowMs: 60_000, maxTrackedIps: 2 },
    });
    try {
      // Two failures for IP A lock IP A, while IP B can still attempt login
      for (let i = 0; i < 2; i += 1) {
        const res = await request(rlApp)
          .post('/api/auth/login')
          .set('X-Requested-With', 'XMLHttpRequest')
          .set('X-Forwarded-For', '198.51.100.10')
          .set('CF-Connecting-IP', '198.51.100.10')
          .send({ username: TEST_USERNAME, password: 'wrong' });
        expect(res.status).toBe(401);
      }
      const lockedA = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-Forwarded-For', '198.51.100.10')
        .set('CF-Connecting-IP', '198.51.100.10')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      expect(lockedA.status).toBe(429);

      const allowedB = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-Forwarded-For', '198.51.100.11')
        .set('CF-Connecting-IP', '198.51.100.11')
        .send({ username: TEST_USERNAME, password: 'wrong' });
      expect(allowedB.status).toBe(401);

      // Adding a 3rd distinct IP evicts the oldest tracked bucket when maxTrackedIps=2
      const ipC = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-Forwarded-For', '198.51.100.12')
        .set('CF-Connecting-IP', '198.51.100.12')
        .send({ username: TEST_USERNAME, password: 'wrong' });
      expect(ipC.status).toBe(401);

      // IP A was evicted as the oldest bucket, so it is no longer locked out
      const unlockedA = await request(rlApp)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .set('X-Forwarded-For', '198.51.100.10')
        .set('CF-Connecting-IP', '198.51.100.10')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
      expect(unlockedA.status).toBe(200);
    } finally {
      rlDb.close();
    }
  });

  it('serves index with no-store, immutable assets, and 404 on unknown non-API paths', async () => {
    const tempDist = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-dist-test-'));
    try {
      fs.mkdirSync(path.join(tempDist, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(tempDist, 'index.html'), '<!doctype html><html><body>OK</body></html>');
      fs.writeFileSync(path.join(tempDist, 'assets', 'app-abc123.js'), 'console.log("ok");');

      const { db: staticDb, app: staticApp } = setupTestServer({ distDir: tempDist });
      try {
        const root = await request(staticApp).get('/');
        expect(root.status).toBe(200);
        expect(root.headers['cache-control']).toBe('no-store');

        const asset = await request(staticApp).get('/assets/app-abc123.js');
        expect(asset.status).toBe(200);
        expect(asset.headers['cache-control']).toContain('immutable');

        const missingAsset = await request(staticApp).get('/assets/missing.js');
        expect(missingAsset.status).toBe(404);

        const unknownRoute = await request(staticApp).get('/wp-admin');
        expect(unknownRoute.status).toBe(404);
      } finally {
        staticDb.close();
      }
    } finally {
      fs.rmSync(tempDist, { recursive: true, force: true });
    }
  });

  it('returns enriched Phase 7 dashboard fields and validates projection simulator queries', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // Add a Bank Reconciliation adjustment so lastReconciledDate is populated
    const reconAdj = await agent.post('/api/adjustments').send({
      adjustment_date: '2026-11-02',
      type: 'Bank Reconciliation',
      amount_pence: 500,
      description: 'Monthly check',
    });
    expect(reconAdj.status).toBe(201);

    // Add an overdue unpaid expense and an upcoming unpaid expense within 60 days
    await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Insurance',
      description: 'Overdue insurance bill',
      cost_pence: 12000,
      is_paid: 0,
      estimated_due_date: '2026-11-05',
    });
    await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Other',
      description: 'Far future bill (>60d)',
      cost_pence: 9000,
      is_paid: 0,
      estimated_due_date: '2027-06-01',
    });

    const dash = await agent.get('/api/dashboard?referenceDate=2026-11-12');
    expect(dash.status).toBe(200);
    expect(Array.isArray(dash.body.balanceSeries)).toBe(true);
    expect(dash.body.balanceSeries).toHaveLength(24);
    expect(dash.body.balanceSeries[0].monthKey).toBe('2026-11');
    expect(dash.body.lastReconciledDate).toBe('2026-11-02');
    expect(dash.body.daysSinceReconciled).toBe(10);
    expect(dash.body.activeMonthlyContributionPence).toBe(80000);
    expect(Array.isArray(dash.body.holidayMilestones)).toBe(true);
    expect(dash.body.plannedHolidays[0].outstandingPence).toBe(205000);

    // Upcoming expenses includes overdue + <=60 days, excludes >60 days & cancelled/unselected planned
    const upcomingDescs = dash.body.upcomingExpenses.map((e) => e.description);
    expect(upcomingDescs).toContain('Overdue insurance bill');
    expect(upcomingDescs).not.toContain('Far future bill (>60d)');
    const overdueRow = dash.body.upcomingExpenses.find((e) => e.description === 'Overdue insurance bill');
    expect(overdueRow.isOverdue).toBe(true);
    expect(overdueRow.daysUntilDue).toBe(-7);

    // Projection simulator query params
    const badExtra = await agent.get('/api/projections?extraMonthlyPence=-500');
    expect(badExtra.status).toBe(400);
    const badTopUp = await agent.get('/api/projections?oneOffTopUpPence=abc');
    expect(badTopUp.status).toBe(400);

    const baseProj = await agent.get('/api/projections?referenceDate=2026-11-12&horizonMonths=12');
    const simProj = await agent.get(
      '/api/projections?referenceDate=2026-11-12&horizonMonths=12&extraMonthlyPence=10000&oneOffTopUpPence=50000'
    );
    expect(simProj.status).toBe(200);
    expect(simProj.body.projection.simulation.active).toBe(true);
    const baseNov = baseProj.body.projection.months.find((m) => m.monthKey === '2026-11');
    const simNov = simProj.body.projection.months.find((m) => m.monthKey === '2026-11');
    expect(simNov.closingBalancePence - baseNov.closingBalancePence).toBe(60000);
    expect(simProj.body.baselineRecommendation).toBeDefined();
    expect(simProj.body.currentRecommendation).toBeDefined();
  });

  it('supports atomic batch expenses, bulk actions, holiday cloning, status transitions, and strict metadata_json validation', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // 1. Metadata validation: valid FX + https booking link accepted; unsafe URL & oversized rejected
    const badJsUrl = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Flights',
      description: 'Unsafe link test',
      cost_pence: 25000,
      is_paid: 0,
      estimated_due_date: '2027-02-01',
      metadata: {
        booking: { provider: 'BadAir', reference: 'XSS123', url: 'javascript:alert(1)' },
      },
    });
    expect(badJsUrl.status).toBe(400);

    const badDataUrl = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Flights',
      description: 'Data link test',
      cost_pence: 25000,
      is_paid: 0,
      estimated_due_date: '2027-02-01',
      metadata: {
        booking: { url: 'data:text/html,<script>alert(1)</script>' },
      },
    });
    expect(badDataUrl.status).toBe(400);

    const oversizedMeta = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Flights',
      description: 'Huge meta',
      cost_pence: 25000,
      is_paid: 0,
      estimated_due_date: '2027-02-01',
      metadata_json: JSON.stringify({ booking: { provider: 'A'.repeat(5000) } }),
    });
    expect(oversizedMeta.status).toBe(400);

    const goodMetaRes = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Hotels',
      description: 'Euro hotel with ref',
      cost_pence: 85000,
      is_paid: 0,
      estimated_due_date: '2027-03-15',
      metadata: {
        fx: { currency: 'eur', foreignAmount: 1000, rate: 0.85 },
        booking: {
          provider: 'Alpine Stays',
          reference: 'BA7X2K',
          url: 'https://example.com/booking/BA7X2K',
        },
      },
    });
    expect(goodMetaRes.status).toBe(201);
    const savedMeta = JSON.parse(goodMetaRes.body.expense.metadata_json);
    expect(savedMeta.fx).toEqual({ currency: 'EUR', foreignAmount: 1000, rate: 0.85 });
    expect(savedMeta.booking.reference).toBe('BA7X2K');

    // 2. Batch endpoint rolls back completely if any item fails validation
    const beforeCount = (await agent.get('/api/expenses')).body.expenses.length;
    const badBatch = await agent.post('/api/expenses/batch').send({
      expenses: [
        {
          holiday_id: null,
          category: 'Hotels',
          description: 'Deposit',
          cost_pence: 20000,
          is_paid: 1,
          date_paid: '2026-11-12',
        },
        {
          holiday_id: null,
          category: 'INVALID_CATEGORY',
          description: 'Balance',
          cost_pence: 80000,
          is_paid: 0,
          estimated_due_date: '2027-04-01',
        },
      ],
    });
    expect(badBatch.status).toBe(400);
    expect((await agent.get('/api/expenses')).body.expenses.length).toBe(beforeCount);

    // Valid Deposit + Balance split batch
    const goodBatch = await agent.post('/api/expenses/batch').send({
      expenses: [
        {
          holiday_id: null,
          category: 'Hotels',
          description: 'Villa — Deposit',
          cost_pence: 30000,
          is_paid: 1,
          date_paid: '2026-11-12',
        },
        {
          holiday_id: null,
          category: 'Hotels',
          description: 'Villa — Balance',
          cost_pence: 90000,
          is_paid: 0,
          estimated_due_date: '2027-01-31',
        },
      ],
    });
    expect(goodBatch.status).toBe(201);
    expect(goodBatch.body.expenses).toHaveLength(2);
    const [depExp, balExp] = goodBatch.body.expenses;

    // 3. Bulk shift_dates (months clamping: 2027-01-31 + 1 month -> 2027-02-28) skips Paid items
    const shiftRes = await agent.post('/api/expenses/bulk').send({
      action: 'shift_dates',
      ids: [depExp.id, balExp.id],
      amount: 1,
      unit: 'months',
    });
    expect(shiftRes.status).toBe(200);
    expect(shiftRes.body.updatedCount).toBe(1);
    expect(shiftRes.body.skippedPaidCount).toBe(1);

    const allAfterShift = (await agent.get('/api/expenses')).body.expenses;
    const shiftedBal = allAfterShift.find((e) => e.id === balExp.id);
    expect(shiftedBal.estimated_due_date).toBe('2027-02-28');

    // Bulk mark_paid + move + delete
    const holidaysList = (await agent.get('/api/holidays')).body.holidays;
    const targetHoliday = holidaysList.find((h) => h.status === 'Booked');
    const moveRes = await agent.post('/api/expenses/bulk').send({
      action: 'move',
      ids: [balExp.id],
      holiday_id: targetHoliday.id,
    });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.updatedCount).toBe(1);

    const markPaidBulk = await agent.post('/api/expenses/bulk').send({
      action: 'mark_paid',
      ids: [balExp.id],
      date_paid: '2026-11-15',
    });
    expect(markPaidBulk.status).toBe(200);
    expect(markPaidBulk.body.updatedCount).toBe(1);

    const delBulk = await agent.post('/api/expenses/bulk').send({
      action: 'delete',
      ids: [depExp.id, balExp.id],
    });
    expect(delBulk.status).toBe(200);
    expect(delBulk.body.deletedCount).toBe(2);

    // 4. Holiday status patch & clone (including leap-year day-offset math)
    const leapHoliday = await agent.post('/api/holidays').send({
      name: '2028 Leap Ski Trip',
      destination: 'Chamonix',
      start_date: '2028-02-29',
      end_date: '2028-03-07',
      status: 'Planned',
    });
    expect(leapHoliday.status).toBe(201);
    const leapId = leapHoliday.body.holiday.id;

    await agent.post('/api/expenses').send({
      holiday_id: leapId,
      category: 'Flights',
      description: 'Geneva flights',
      cost_pence: 42000,
      is_paid: 1,
      estimated_due_date: '2028-01-15',
      date_paid: '2028-01-10',
      metadata: {
        fx: { currency: 'CHF', foreignAmount: 500, rate: 0.84 },
        booking: { provider: 'EasyJet', reference: 'OLDREF', url: 'https://example.com' },
      },
    });

    const promoted = await agent.patch(`/api/holidays/${leapId}/status`).send({ status: 'Booked' });
    expect(promoted.status).toBe(200);
    expect(promoted.body.holiday.status).toBe('Booked');

    const cloned = await agent.post(`/api/holidays/${leapId}/clone`).send({
      name: '2029 Ski Trip',
      start_date: '2029-02-28',
      copy_expenses: true,
    });
    expect(cloned.status).toBe(201);
    // Original trip was 7 days (2028-02-29 -> 2028-03-07); cloned 2029-02-28 + 7d = 2029-03-07
    expect(cloned.body.holiday.end_date).toBe('2029-03-07');
    expect(cloned.body.holiday.status).toBe('Planned');
    expect(cloned.body.copiedCount).toBe(1);
    const clonedExp = cloned.body.expenses[0];
    expect(clonedExp.is_paid).toBe(0);
    expect(clonedExp.date_paid).toBeNull();
    expect(clonedExp.estimated_cost_pence).toBe(42000);
    expect(clonedExp.cost_pence).toBe(42000);
    // 2028-02-29 -> 2029-02-28 is +365 days; 2028-01-15 + 365 days (2028 is leap) = 2029-01-14
    expect(clonedExp.estimated_due_date).toBe('2029-01-14');
    // Cloned expense keeps FX hint but strips stale booking ref
    const clonedMeta = JSON.parse(clonedExp.metadata_json);
    expect(clonedMeta.fx.currency).toBe('CHF');
    expect(clonedMeta.booking).toBeUndefined();
  });

  it('supports target holiday budgets, projected AER settings, spending insights, and .ics calendar exports', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // Create holiday with target budget
    const withBudget = await agent.post('/api/holidays').send({
      name: '2027 Budgeted Trip',
      destination: 'Lisbon, Portugal',
      start_date: '2027-07-01',
      end_date: '2027-07-08',
      status: 'Booked',
      budget_pence: 250000,
    });
    expect(withBudget.status).toBe(201);
    expect(withBudget.body.holiday.budget_pence).toBe(250000);
    const holId = withBudget.body.holiday.id;

    await agent.post('/api/expenses').send({
      holiday_id: holId,
      category: 'Flights',
      description: 'Lisbon flights',
      cost_pence: 40000,
      is_paid: 0,
      estimated_due_date: '2027-04-01',
    });

    // CSV includes Budget (GBP)
    const holCsv = await agent.get('/api/backups/csv/holidays');
    expect(holCsv.status).toBe(200);
    expect(holCsv.text).toContain('Budget (GBP)');
    expect(holCsv.text).toContain('2500.00');

    // Settings expected_aer_bps validation + projections toggle
    const badAer = await agent.put('/api/settings').send({
      starting_balance_pence: 250000,
      starting_balance_date: '2026-08-01',
      low_balance_warning_pence: 50000,
      default_horizon_months: 60,
      expected_aer_bps: 3000,
    });
    expect(badAer.status).toBe(400);

    const saveAer = await agent.put('/api/settings').send({
      starting_balance_pence: 250000,
      starting_balance_date: '2026-08-01',
      low_balance_warning_pence: 50000,
      default_horizon_months: 60,
      expected_aer_bps: 450,
    });
    expect(saveAer.status).toBe(200);
    expect(saveAer.body.settings.expected_aer_bps).toBe(450);

    const projWithAer = await agent.get('/api/projections?referenceDate=2026-11-12&horizonMonths=12');
    const projWithoutAer = await agent.get(
      '/api/projections?referenceDate=2026-11-12&horizonMonths=12&includeInterest=0'
    );
    const decWithAer = projWithAer.body.projection.months.find((m) => m.monthKey === '2026-12');
    const decWithoutAer = projWithoutAer.body.projection.months.find((m) => m.monthKey === '2026-12');
    expect(decWithAer.projectedInterestPence).toBeGreaterThan(0);
    expect(decWithoutAer.projectedInterestPence).toBe(0);
    expect(decWithAer.closingBalancePence).toBeGreaterThan(decWithoutAer.closingBalancePence);

    // Insights endpoint
    const insights = await agent.get('/api/insights?referenceDate=2026-11-12');
    expect(insights.status).toBe(200);
    expect(insights.body.annualComparison.length).toBeGreaterThanOrEqual(5);

    // Calendar (.ics) exports
    const payIcs = await agent.get('/api/backups/calendar/payments.ics');
    expect(payIcs.status).toBe(200);
    expect(payIcs.headers['content-type']).toContain('text/calendar');
    expect(payIcs.text).toContain('BEGIN:VCALENDAR\r\n');
    expect(payIcs.text).toContain('Pay Lisbon flights (£400.00)');
    expect(payIcs.text).toContain('END:VCALENDAR\r\n');

    const holsIcs = await agent.get('/api/backups/calendar/holidays.ics');
    expect(holsIcs.status).toBe(200);
    expect(holsIcs.text).toContain('2027 Budgeted Trip (Booked)');
    expect(holsIcs.text).toContain('DTSTART;VALUE=DATE:20270701\r\n');
    expect(holsIcs.text).toContain('DTEND;VALUE=DATE:20270709\r\n');

    const singleIcs = await agent.get(`/api/backups/calendar/holiday/${holId}.ics`);
    expect(singleIcs.status).toBe(200);
    expect(singleIcs.text).toContain('2027 Budgeted Trip (Booked)');
    expect(singleIcs.text).toContain('Pay Lisbon flights (£400.00)');
  });

  it('supports Phase 10 custom category lists, guarded JSON backup restore, system health status, and recent activity', async () => {
    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // 1. Custom categories & adjustment types validation + persistence
    const missingOther = await agent
      .put('/api/settings/lists')
      .send({ expenseCategories: ['Flights', 'Ski Pass'] });
    expect(missingOther.status).toBe(400);

    const dupLabel = await agent
      .put('/api/settings/lists')
      .send({ expenseCategories: ['Flights', 'flights', 'Other'] });
    expect(dupLabel.status).toBe(400);

    const savedLists = await agent.put('/api/settings/lists').send({
      expenseCategories: ['Flights', 'Hotels', 'Ski Pass', 'Other'],
      adjustmentTypes: ['Interest', 'Cashback', 'Bank Reconciliation', 'Other'],
    });
    expect(savedLists.status).toBe(200);
    expect(savedLists.body.metadata.expenseCategories).toContain('Ski Pass');
    expect(savedLists.body.metadata.hasCustomExpenseCategories).toBe(true);

    // Expense creation now accepts custom category 'Ski Pass'
    const customCatExp = await agent.post('/api/expenses').send({
      holiday_id: null,
      category: 'Ski Pass',
      description: '6-day lift pass',
      cost_pence: 32000,
      is_paid: 0,
      estimated_due_date: '2027-02-01',
    });
    expect(customCatExp.status).toBe(201);
    const customExpId = customCatExp.body.expense.id;

    // Resetting lists back to defaults works AND legacy rows can still be edited cleanly
    const resetLists = await agent.put('/api/settings/lists').send({
      expenseCategories: null,
      adjustmentTypes: null,
    });
    expect(resetLists.status).toBe(200);
    expect(resetLists.body.metadata.hasCustomExpenseCategories).toBe(false);
    expect(resetLists.body.metadata.expenseCategories).not.toContain('Ski Pass');

    const editLegacy = await agent.put(`/api/expenses/${customExpId}`).send({
      holiday_id: null,
      category: 'Ski Pass',
      description: '6-day lift pass (updated)',
      cost_pence: 33000,
      is_paid: 0,
      estimated_due_date: '2027-02-01',
    });
    expect(editLegacy.status).toBe(200);
    expect(editLegacy.body.expense.cost_pence).toBe(33000);

    // 2. System status & Recent Activity
    const statusRes = await agent.get('/api/settings/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status.schemaVersion).toBe('004_holiday_files.sql');
    expect(statusRes.body.status.counts.holidays).toBe(4);

    const activityRes = await agent.get('/api/activity');
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.items.length).toBeGreaterThan(0);
    expect(activityRes.body.items.length).toBeLessThanOrEqual(15);
    expect(activityRes.body.items[0].title).toBe('6-day lift pass (updated)');

    // 3. Guarded two-step JSON backup restore (export -> modify -> preview -> restore)
    const exportedRes = await agent.get('/api/backups/export.json');
    expect(exportedRes.status).toBe(200);
    const snapshotJson = JSON.parse(exportedRes.text);

    // Invalid backup rejected cleanly without touching existing DB
    const badPreview = await agent.post('/api/backups/restore/preview').send({
      backup: {
        ...snapshotJson,
        expenses: [
          {
            holiday_id: 999999,
            category: 'Flights',
            description: 'Broken FK',
            cost_pence: 1000,
            is_paid: 0,
            estimated_due_date: '2027-01-01',
          },
        ],
      },
    });
    expect(badPreview.status).toBe(400);

    // Mutate DB: delete the custom expense & change starting balance
    await agent.delete(`/api/expenses/${customExpId}`);
    await agent.put('/api/settings').send({
      starting_balance_pence: 999999,
      starting_balance_date: '2026-08-01',
      low_balance_warning_pence: 0,
      default_horizon_months: 60,
    });

    const previewOk = await agent
      .post('/api/backups/restore/preview')
      .send({ backup: snapshotJson });
    expect(previewOk.status).toBe(200);
    expect(previewOk.body.valid).toBe(true);
    expect(previewOk.body.incomingCounts.expenses).toBe(snapshotJson.expenses.length);
    expect(previewOk.body.currentCounts.expenses).toBe(snapshotJson.expenses.length - 1);

    // Restore rejects missing confirmation or wrong passphrase
    const noConfirm = await agent.post('/api/backups/restore').send({
      backup: snapshotJson,
      confirm: false,
      current_password: TEST_PASSWORD,
    });
    expect(noConfirm.status).toBe(400);

    const wrongPass = await agent.post('/api/backups/restore').send({
      backup: snapshotJson,
      confirm: true,
      current_password: 'wrong-password',
    });
    expect(wrongPass.status).toBe(401);

    // Valid restore restores exact pence/dates/links while preserving login credentials
    const restored = await agent.post('/api/backups/restore').send({
      backup: snapshotJson,
      confirm: true,
      current_password: TEST_PASSWORD,
    });
    expect(restored.status).toBe(200);
    expect(restored.body.restored).toBe(true);

    const afterSettings = await agent.get('/api/settings');
    expect(afterSettings.body.settings.starting_balance_pence).toBe(250000);
    expect(afterSettings.body.settings.username).toBe(TEST_USERNAME);

    const afterExpenses = await agent.get('/api/expenses');
    expect(afterExpenses.body.expenses).toHaveLength(snapshotJson.expenses.length);
    expect(
      afterExpenses.body.expenses.some((e) => e.description === '6-day lift pass (updated)')
    ).toBe(true);

    // Credentials remain valid after restore
    const relogin = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ username: TEST_USERNAME, password: TEST_PASSWORD });
    expect(relogin.status).toBe(200);

    // Verify on-disk SQLite DB writes a pre-restore safety snapshot and reports it in /api/settings/status
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-restore-snap-'));
    const diskDbPath = path.join(tempDir, 'tracker.db');
    const diskDb = openDatabase(diskDbPath);
    try {
      runMigrations(diskDb);
      seedDevDatabase(diskDb, { username: TEST_USERNAME, password: TEST_PASSWORD });
      const diskApp = createApp({ db: diskDb, sessionSecret: TEST_SECRET, cookieSecure: false });
      const diskAgent = createApiAgent(diskApp);
      await diskAgent
        .post('/api/auth/login')
        .send({ username: TEST_USERNAME, password: TEST_PASSWORD });

      const diskExport = JSON.parse((await diskAgent.get('/api/backups/export.json')).text);
      const diskRestore = await diskAgent.post('/api/backups/restore').send({
        backup: diskExport,
        confirm: true,
        current_password: TEST_PASSWORD,
      });
      expect(diskRestore.status).toBe(200);
      expect(diskRestore.body.preRestoreSnapshot).toMatch(/^pre-restore-.*\.db$/);

      const snapshotFullPath = path.join(tempDir, 'backups', diskRestore.body.preRestoreSnapshot);
      expect(fs.existsSync(snapshotFullPath)).toBe(true);

      const diskStatus = await diskAgent.get('/api/settings/status');
      expect(diskStatus.status).toBe(200);
      expect(diskStatus.body.status.dbSizeBytes).toBeGreaterThan(0);
      expect(diskStatus.body.status.latestBackup.filename).toBe(diskRestore.body.preRestoreSnapshot);
    } finally {
      diskDb.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('serves authenticated FX reference rates and supports custom simulator timing months on /api/projections', async () => {
    const unauthFx = await request(app).get('/api/fx/rates');
    expect(unauthFx.status).toBe(401);

    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    const fxRes = await agent.get('/api/fx/rates');
    expect(fxRes.status).toBe(200);
    expect(fxRes.body.base).toBe('GBP');
    expect(fxRes.body.rates.EUR.gbpPerUnit).toBeGreaterThan(0.5);
    expect(fxRes.body.rates.EUR.gbpPerUnit).toBeLessThan(1.2);
    expect(fxRes.body.rates.USD.foreignPerGbp).toBeGreaterThan(1.0);
    expect(Array.isArray(fxRes.body.currencies)).toBe(true);

    // Simulator with custom start month and one-off top-up month
    const simRes = await agent.get(
      '/api/projections?referenceDate=2026-11-15&extraMonthlyPence=15000&extraMonthlyStartMonth=2027-02&oneOffTopUpPence=50000&oneOffTopUpMonth=2027-03'
    );
    expect(simRes.status).toBe(200);
    expect(simRes.body.projection.simulation.extraMonthlyStartMonth).toBe('2027-02');
    expect(simRes.body.projection.simulation.oneOffTopUpMonth).toBe('2027-03');

    const jan = simRes.body.projection.months.find((m) => m.monthKey === '2027-01');
    const feb = simRes.body.projection.months.find((m) => m.monthKey === '2027-02');
    const mar = simRes.body.projection.months.find((m) => m.monthKey === '2027-03');
    expect(jan.simulatedExtraContributionPence).toBe(0);
    expect(feb.simulatedExtraContributionPence).toBe(15000);
    expect(feb.simulatedTopUpPence).toBe(0);
    expect(mar.simulatedExtraContributionPence).toBe(15000);
    expect(mar.simulatedTopUpPence).toBe(50000);

    // Invalid YYYY-MM format must return 400
    const badMonth = await agent.get(
      '/api/projections?extraMonthlyPence=10000&extraMonthlyStartMonth=2027-13'
    );
    expect(badMonth.status).toBe(400);
  });
});
