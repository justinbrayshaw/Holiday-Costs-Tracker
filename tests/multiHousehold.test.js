import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { generateKeyPair, jwtVerify, SignJWT } from 'jose';
import { createApp } from '../src/server/app.js';
import { bootstrapAdminUser, openRegistryDatabase } from '../src/server/db/registry.js';
import { HouseholdDbManager } from '../src/server/db/householdManager.js';
import { runMultiHouseholdBackup } from '../src/server/db/cli-backup.js';

const CSRF = { 'X-Requested-With': 'XMLHttpRequest' };
const TEAM_DOMAIN = 'https://test-team.cloudflareaccess.com';
const AUD = 'test-friends-aud-tag-123';

// Minimal valid PDF and MP4 magic-byte payloads
const SAMPLE_PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n', 'utf8');
const SAMPLE_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ....ftyp
  0x6d, 0x70, 0x34, 0x32, 0x00, 0x00, 0x00, 0x00,
  0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d,
]);

describe('Multi-household Cloudflare Access mode', () => {
  let tempDir;
  let registryDb;
  let householdManager;
  let keyPair;
  let app;

  async function signAccessJwt(email, { aud = AUD, iss = TEAM_DOMAIN, expiresIn = '1h' } = {}) {
    return new SignJWT({ email })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer(iss)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(expiresIn)
      .sign(keyPair.privateKey);
  }

  function createLocalVerifier() {
    return async (token) => {
      const { payload } = await jwtVerify(token, keyPair.publicKey, {
        issuer: TEAM_DOMAIN,
        audience: AUD,
      });
      if (!payload.email || typeof payload.email !== 'string') {
        throw new Error('Missing email');
      }
      return { email: payload.email.trim().toLowerCase(), payload };
    };
  }

  beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-multi-'));
    registryDb = openRegistryDatabase(path.join(tempDir, 'households.db'));
    householdManager = new HouseholdDbManager({ dataDir: tempDir });
    keyPair = await generateKeyPair('RS256');

    const admin = bootstrapAdminUser(registryDb, {
      adminEmail: 'admin@example.com',
      adminName: 'Site Admin',
      sandboxHouseholdName: 'Admin Sandbox',
    });
    householdManager.ensureHouseholdDb(admin.household_slug);

    app = createApp({
      authMode: 'cloudflare',
      registryDb,
      householdManager,
      cfAccessTeamDomain: TEAM_DOMAIN,
      cfAccessAud: AUD,
      verifyCloudflareJwt: createLocalVerifier(),
      allowVideoUploads: false,
      uploadQuotaBytes: 1024, // 1 KB quota for easy quota tests
    });
  });

  afterEach(() => {
    householdManager.closeAll();
    registryDb.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('fails closed in production when CF_ACCESS_TEAM_DOMAIN or CF_ACCESS_AUD is missing', () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() =>
        createApp({
          authMode: 'cloudflare',
          registryDb,
          householdManager,
          cfAccessTeamDomain: '',
          cfAccessAud: AUD,
        })
      ).toThrow(/CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD/);

      expect(() =>
        createApp({
          authMode: 'cloudflare',
          registryDb,
          householdManager,
          cfAccessTeamDomain: TEAM_DOMAIN,
          cfAccessAud: '',
        })
      ).toThrow(/CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD/);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('ignores DEV_USER_EMAIL when NODE_ENV=production', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodApp = createApp({
        authMode: 'cloudflare',
        registryDb,
        householdManager,
        cfAccessTeamDomain: TEAM_DOMAIN,
        cfAccessAud: AUD,
        verifyCloudflareJwt: createLocalVerifier(),
        devUserEmail: 'admin@example.com',
      });

      const res = await request(prodApp).get('/api/holidays');
      expect(res.status).toBe(401);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('verifies JWT signature, audience, expiry, and blocks uninvited/inactive users', async () => {
    // Health remains unauthenticated
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });

    // No JWT -> 401
    expect((await request(app).get('/api/holidays')).status).toBe(401);

    // Wrong audience JWT -> 401
    const wrongAudToken = await signAccessJwt('admin@example.com', { aud: 'other-app-aud' });
    expect(
      (await request(app).get('/api/holidays').set('Cf-Access-Jwt-Assertion', wrongAudToken)).status
    ).toBe(401);

    // Valid JWT for uninvited email -> 403 on API, accessDenied on /api/auth/session
    const strangerToken = await signAccessJwt('stranger@example.com');
    const strangerSession = await request(app)
      .get('/api/auth/session')
      .set('Cf-Access-Jwt-Assertion', strangerToken);
    expect(strangerSession.status).toBe(200);
    expect(strangerSession.body.authenticated).toBe(false);
    expect(strangerSession.body.accessDenied).toBe(true);
    expect(strangerSession.body.reason).toBe('not_assigned');

    const strangerApi = await request(app)
      .get('/api/holidays')
      .set('Cf-Access-Jwt-Assertion', strangerToken);
    expect(strangerApi.status).toBe(403);

    // Valid admin JWT via CF_Authorization cookie works too
    const adminToken = await signAccessJwt('admin@example.com');
    const adminSession = await request(app)
      .get('/api/auth/session')
      .set('Cookie', `CF_Authorization=${encodeURIComponent(adminToken)}`);
    expect(adminSession.status).toBe(200);
    expect(adminSession.body.authenticated).toBe(true);
    expect(adminSession.body.authMode).toBe('cloudflare');
    expect(adminSession.body.user.isAdmin).toBe(true);
    expect(adminSession.body.user.householdName).toBe('Admin Sandbox');
    expect(adminSession.body.features.allowVideoUploads).toBe(false);
    expect(adminSession.body.features.canDownloadDb).toBe(true);
    expect(adminSession.body.features.restoreConfirmationMode).toBe('typed');
  });

  it('isolates households completely, shares ledger within a couple, and enforces admin/upload/backup guardrails', async () => {
    const adminToken = await signAccessJwt('admin@example.com');

    // Admin creates Couple A and Solo B households
    const createA = await request(app)
      .post('/api/admin/households')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ name: 'Sam & Alex' });
    expect(createA.status).toBe(201);
    const householdAId = createA.body.household.id;

    const createB = await request(app)
      .post('/api/admin/households')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ name: 'Jordan' });
    expect(createB.status).toBe(201);
    const householdBId = createB.body.household.id;

    // Add two users to Couple A and one user to Solo B
    const addSam = await request(app)
      .post('/api/admin/users')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ email: 'Sam@Example.com', display_name: 'Sam', household_id: householdAId });
    expect(addSam.status).toBe(201);
    expect(addSam.body.user.email).toBe('sam@example.com');

    const addAlex = await request(app)
      .post('/api/admin/users')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ email: 'alex@example.com', display_name: 'Alex', household_id: householdAId });
    expect(addAlex.status).toBe(201);

    const addJordan = await request(app)
      .post('/api/admin/users')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ email: 'jordan@example.com', display_name: 'Jordan', household_id: householdBId });
    expect(addJordan.status).toBe(201);

    const samToken = await signAccessJwt('sam@example.com');
    const alexToken = await signAccessJwt('alex@example.com');
    const jordanToken = await signAccessJwt('jordan@example.com');

    // Sam creates a holiday -> Alex sees it; Jordan does NOT
    const samHoliday = await request(app)
      .post('/api/holidays')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .send({
        name: 'Italy Roadtrip',
        destination: 'Tuscany',
        start_date: '2026-07-01',
        end_date: '2026-07-10',
        status: 'Booked',
      });
    expect(samHoliday.status).toBe(201);
    const samHolidayId = samHoliday.body.holiday.id;

    const alexHolidays = await request(app)
      .get('/api/holidays')
      .set('Cf-Access-Jwt-Assertion', alexToken);
    expect(alexHolidays.status).toBe(200);
    expect(alexHolidays.body.holidays).toHaveLength(1);
    expect(alexHolidays.body.holidays[0].name).toBe('Italy Roadtrip');

    const jordanHolidays = await request(app)
      .get('/api/holidays')
      .set('Cf-Access-Jwt-Assertion', jordanToken);
    expect(jordanHolidays.status).toBe(200);
    expect(jordanHolidays.body.holidays).toHaveLength(0);

    // Cross-household ID probing returns 404
    const jordanProbe = await request(app)
      .get(`/api/holidays/${samHolidayId}`)
      .set('Cf-Access-Jwt-Assertion', jordanToken);
    expect(jordanProbe.status).toBe(404);

    // Non-admin blocked from /api/admin/* and raw .db download and password rotation
    expect(
      (await request(app).get('/api/admin/overview').set('Cf-Access-Jwt-Assertion', samToken))
        .status
    ).toBe(403);
    expect(
      (await request(app).get('/api/backups/database').set('Cf-Access-Jwt-Assertion', samToken))
        .status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put('/api/settings/credentials')
          .set(CSRF)
          .set('Cf-Access-Jwt-Assertion', samToken)
          .send({ current_password: 'x', new_password: 'new-password-123' })
      ).status
    ).toBe(400);

    // Non-admin /api/settings/status hides host-level DB internals
    const samStatus = await request(app)
      .get('/api/settings/status')
      .set('Cf-Access-Jwt-Assertion', samToken);
    expect(samStatus.status).toBe(200);
    expect(samStatus.body.status.counts.holidays).toBe(1);
    expect(samStatus.body.status.uploads.quotaBytes).toBe(1024);
    expect(samStatus.body.status.dbSizeBytes).toBeUndefined();
    expect(samStatus.body.status.latestBackup).toBeUndefined();

    // Video upload rejected when allowVideoUploads=false
    const videoUpload = await request(app)
      .post(`/api/holidays/${samHolidayId}/files?filename=resort.mp4`)
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_MP4);
    expect(videoUpload.status).toBe(400);
    expect(videoUpload.body.error).toMatch(/Video uploads are disabled/i);

    // PDF upload succeeds within quota
    const pdfUpload = await request(app)
      .post(`/api/holidays/${samHolidayId}/files?filename=booking.pdf`)
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .set('Content-Type', 'application/octet-stream')
      .send(SAMPLE_PDF);
    expect(pdfUpload.status).toBe(201);

    // Second PDF exceeding the 1 KB test quota returns 413
    const hugePdf = Buffer.concat([SAMPLE_PDF, Buffer.alloc(1100, 0x20)]);
    const overQuota = await request(app)
      .post(`/api/holidays/${samHolidayId}/files?filename=big.pdf`)
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .set('Content-Type', 'application/octet-stream')
      .send(hugePdf);
    expect(overQuota.status).toBe(413);
    expect(overQuota.body.error).toMatch(/storage quota/i);

    // Guarded JSON restore requires typed "RESTORE" in cloudflare mode and stays household-scoped
    const exportRes = await request(app)
      .get('/api/backups/export.json')
      .set('Cf-Access-Jwt-Assertion', samToken);
    expect(exportRes.status).toBe(200);
    const exportedJson = JSON.parse(exportRes.text);
    exportedJson.holidays[0].name = 'Restored Italy Trip';

    const badRestore = await request(app)
      .post('/api/backups/restore')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .send({ confirm: true, confirm_text: 'wrong', backup: exportedJson });
    expect(badRestore.status).toBe(400);

    const goodRestore = await request(app)
      .post('/api/backups/restore')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', samToken)
      .send({ confirm: true, confirm_text: 'RESTORE', backup: exportedJson });
    expect(goodRestore.status).toBe(200);
    expect(goodRestore.body.restored).toBe(true);

    // Sam's data restored, Jordan's still empty
    const samAfter = await request(app)
      .get('/api/holidays')
      .set('Cf-Access-Jwt-Assertion', samToken);
    expect(samAfter.body.holidays[0].name).toBe('Restored Italy Trip');
    expect(
      (await request(app).get('/api/holidays').set('Cf-Access-Jwt-Assertion', jordanToken)).body
        .holidays
    ).toHaveLength(0);

    // Admin overview reports operational metadata & disk stats only (no financial keys)
    const overview = await request(app)
      .get('/api/admin/overview')
      .set('Cf-Access-Jwt-Assertion', adminToken);
    expect(overview.status).toBe(200);
    const coupleEntry = overview.body.households.find((h) => h.id === householdAId);
    expect(coupleEntry.members).toHaveLength(2);
    expect(coupleEntry.stats.dbSizeBytes).toBeGreaterThan(0);
    expect(coupleEntry.stats.uploadFileCount).toBe(1);
    expect(coupleEntry.holidays).toBeUndefined();

    // Archiving Jordan's household moves folder to /archived and blocks Jordan
    const archiveB = await request(app)
      .delete(`/api/admin/households/${householdBId}`)
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken);
    expect(archiveB.status).toBe(200);
    expect(archiveB.body.archived).toBe(true);
    expect(fs.readdirSync(path.join(tempDir, 'archived')).length).toBe(1);

    const jordanAfterArchive = await request(app)
      .get('/api/holidays')
      .set('Cf-Access-Jwt-Assertion', jordanToken);
    expect(jordanAfterArchive.status).toBe(403);
  });

  it('creates verified WAL-safe multi-household backups and prunes old dated snapshot folders', async () => {
    const adminToken = await signAccessJwt('admin@example.com');
    const created = await request(app)
      .post('/api/admin/households')
      .set(CSRF)
      .set('Cf-Access-Jwt-Assertion', adminToken)
      .send({ name: 'Backup Test Couple' });
    expect(created.status).toBe(201);
    const coupleSlug = created.body.household.slug;

    const backupRoot = path.join(tempDir, 'backups');
    const staleDir = path.join(backupRoot, '2020-01-01');
    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, 'households.db'), 'stale');

    const result = await runMultiHouseholdBackup({
      dataDir: tempDir,
      backupDir: backupRoot,
      retentionDays: 30,
      now: new Date('2026-12-31T12:00:00Z'),
    });

    expect(result.filesBackedUp).toContain('households.db');
    expect(result.filesBackedUp).toContain(`${coupleSlug}.db`);
    expect(result.pruned).toContain('2020-01-01');
    expect(fs.existsSync(staleDir)).toBe(false);
    expect(fs.existsSync(path.join(result.snapshotDir, 'households.db'))).toBe(true);
    expect(fs.existsSync(path.join(result.snapshotDir, `${coupleSlug}.db`))).toBe(true);
  });
});
