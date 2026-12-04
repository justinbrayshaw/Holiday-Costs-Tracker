import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { openDatabase } from '../src/server/db/connection.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { seedDevDatabase } from '../src/server/db/seed.js';
import {
  detectUploadedFileType,
  sanitizeUploadFilename,
} from '../src/server/services/holidayFilesStorage.js';

const TEST_SECRET = 'test-session-secret-0123456789abcdef';
const TEST_USERNAME = 'test-admin';
const TEST_PASSWORD = 'test-password-123';

// Minimal valid magic-byte payloads for unit & integration tests
const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);
const VALID_MP4 = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftypisom', 'ascii'),
  Buffer.from([0x00, 0x00, 0x02, 0x00]),
  Buffer.from('isomiso2mp41', 'ascii'),
]);
const VALID_WEBM = Buffer.from([
  0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81,
  0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81,
]);

function createApiAgent(app) {
  const agent = request.agent(app);
  for (const method of ['post', 'put', 'patch', 'delete']) {
    const orig = agent[method].bind(agent);
    agent[method] = (...args) => orig(...args).set('X-Requested-With', 'XMLHttpRequest');
  }
  return agent;
}

describe('holidayFilesStorage validation helpers', () => {
  it('sanitizes filenames safely and blocks disallowed extensions', () => {
    expect(sanitizeUploadFilename('../../Secret\\Hotel Booking.PDF')).toEqual({
      originalName: 'Hotel Booking.pdf',
      normalizedName: 'hotel booking.pdf',
      extLower: '.pdf',
    });

    expect(() => sanitizeUploadFilename('script.exe')).toThrow(/Unsupported file type/);
    expect(() => sanitizeUploadFilename('page.html')).toThrow(/Unsupported file type/);
    expect(() => sanitizeUploadFilename('')).toThrow(/filename is required/i);
  });

  it('verifies magic bytes against declared extensions and rejects spoofed files', () => {
    expect(detectUploadedFileType(VALID_PDF, '.pdf')?.kind).toBe('pdf');
    expect(detectUploadedFileType(VALID_PNG, '.png')?.kind).toBe('image');
    expect(detectUploadedFileType(VALID_MP4, '.mp4')?.kind).toBe('video');
    expect(detectUploadedFileType(VALID_WEBM, '.webm')?.kind).toBe('video');

    // Spoofed extension mismatch must fail
    expect(detectUploadedFileType(Buffer.from('<html>not a video</html>'), '.mp4')).toBeNull();
    expect(detectUploadedFileType(VALID_PDF, '.mp4')).toBeNull();
    expect(detectUploadedFileType(VALID_PNG, '.pdf')).toBeNull();
  });
});

describe('Holiday file attachments API', () => {
  let db;
  let uploadsDir;
  let app;

  beforeEach(() => {
    db = openDatabase(':memory:');
    runMigrations(db);
    seedDevDatabase(db, { username: TEST_USERNAME, password: TEST_PASSWORD });
    uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hct-files-test-'));
    app = createApp({
      db,
      sessionSecret: TEST_SECRET,
      cookieSecure: false,
      uploadsDir,
    });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(uploadsDir, { recursive: true, force: true });
  });

  it('supports streaming upload, Range video playback, single-video replacement, same-name overwrite, status metrics, clone isolation, JSON restore preservation, and disk cleanup', async () => {
    const holidays = db.prepare('SELECT id FROM holidays ORDER BY id ASC').all();
    const holidayId = holidays[0].id;

    // Unauthenticated access blocked
    const unauth = await request(app).get(`/api/holidays/${holidayId}/files`);
    expect(unauth.status).toBe(401);

    const agent = createApiAgent(app);
    await agent.post('/api/auth/login').send({ username: TEST_USERNAME, password: TEST_PASSWORD });

    // 1. Upload a PDF document
    const pdfUpload = await agent
      .post(`/api/holidays/${holidayId}/files?filename=${encodeURIComponent('Flight Confirmation.pdf')}`)
      .set('Content-Type', 'application/octet-stream')
      .send(VALID_PDF);
    expect(pdfUpload.status).toBe(201);
    expect(pdfUpload.body.replaced).toBe(false);
    expect(pdfUpload.body.file.kind).toBe('pdf');
    expect(pdfUpload.body.file.original_name).toBe('Flight Confirmation.pdf');

    const holidayDir = path.join(uploadsDir, 'holidays', String(holidayId));
    expect(fs.readdirSync(holidayDir)).toHaveLength(1);

    // Inline view & forced download headers
    const pdfView = await agent.get(pdfUpload.body.file.url);
    expect(pdfView.status).toBe(200);
    expect(pdfView.headers['content-type']).toContain('application/pdf');
    expect(pdfView.headers['content-disposition']).toContain('inline;');
    expect(pdfView.headers['cache-control']).toBe('no-store');

    const pdfDownload = await agent.get(pdfUpload.body.file.downloadUrl);
    expect(pdfDownload.status).toBe(200);
    expect(pdfDownload.headers['content-disposition']).toContain('attachment;');

    // 2. Overwrite same filename case-insensitively (old file deleted from disk)
    const updatedPdf = Buffer.concat([VALID_PDF, Buffer.from('% updated\n', 'utf8')]);
    const pdfOverwrite = await agent
      .post(`/api/holidays/${holidayId}/files?filename=${encodeURIComponent('flight confirmation.PDF')}`)
      .set('Content-Type', 'application/octet-stream')
      .send(updatedPdf);
    expect(pdfOverwrite.status).toBe(201);
    expect(pdfOverwrite.body.replaced).toBe(true);
    expect(pdfOverwrite.body.file.size_bytes).toBe(updatedPdf.length);
    expect(fs.readdirSync(holidayDir)).toHaveLength(1);

    // 3. Upload a PNG image
    const pngUpload = await agent
      .post(`/api/holidays/${holidayId}/files?filename=boarding-pass.png`)
      .set('Content-Type', 'application/octet-stream')
      .send(VALID_PNG);
    expect(pngUpload.status).toBe(201);
    expect(pngUpload.body.file.kind).toBe('image');

    // 4. Upload an MP4 overview video & test HTTP Range (206 Partial Content) streaming
    const mp4Upload = await agent
      .post(`/api/holidays/${holidayId}/files?filename=trip-overview.mp4`)
      .set('Content-Type', 'application/octet-stream')
      .send(VALID_MP4);
    expect(mp4Upload.status).toBe(201);
    expect(mp4Upload.body.file.kind).toBe('video');
    expect(fs.readdirSync(holidayDir)).toHaveLength(3);

    const rangeRes = await agent
      .get(mp4Upload.body.file.url)
      .set('Range', 'bytes=0-7');
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['content-range']).toBe(`bytes 0-7/${VALID_MP4.length}`);
    expect(rangeRes.headers['content-length']).toBe('8');
    expect(Buffer.from(rangeRes.body)).toEqual(VALID_MP4.subarray(0, 8));

    const badRangeRes = await agent
      .get(mp4Upload.body.file.url)
      .set('Range', 'bytes=99999-100000');
    expect(badRangeRes.status).toBe(416);

    // 5. Single video slot: uploading a differently-named WebM replaces the MP4 & cleans disk
    const webmUpload = await agent
      .post(`/api/holidays/${holidayId}/files?filename=final-cut-v2.webm`)
      .set('Content-Type', 'application/octet-stream')
      .send(VALID_WEBM);
    expect(webmUpload.status).toBe(201);
    expect(webmUpload.body.replaced).toBe(true);
    expect(webmUpload.body.replacedNames).toEqual(['trip-overview.mp4']);
    expect(webmUpload.body.file.kind).toBe('video');
    expect(fs.readdirSync(holidayDir)).toHaveLength(3); // 1 PDF + 1 PNG + 1 WebM

    // 6. Reject spoofed video content and leave no leftover files
    const spoofRes = await agent
      .post(`/api/holidays/${holidayId}/files?filename=fake.mp4`)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('not actually an mp4 file'));
    expect(spoofRes.status).toBe(400);
    expect(fs.readdirSync(holidayDir)).toHaveLength(3);

    // 7. Holidays list reports file_count & has_video; Settings status reports upload totals
    const listRes = await agent.get('/api/holidays');
    const targetHoliday = listRes.body.holidays.find((h) => h.id === holidayId);
    expect(targetHoliday.file_count).toBe(3);
    expect(targetHoliday.has_video).toBe(1);

    const statusRes = await agent.get('/api/settings/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.status.uploads.fileCount).toBe(3);
    expect(statusRes.body.status.uploads.totalSizeBytes).toBe(
      updatedPdf.length + VALID_PNG.length + VALID_WEBM.length
    );

    // 8. Cloning the holiday does NOT copy uploaded files
    const cloneRes = await agent.post(`/api/holidays/${holidayId}/clone`).send({
      name: 'Cloned Holiday',
      start_date: '2028-06-01',
      end_date: '2028-06-08',
      copy_expenses: false,
    });
    expect(cloneRes.status).toBe(201);
    const clonedFilesRes = await agent.get(`/api/holidays/${cloneRes.body.holiday.id}/files`);
    expect(clonedFilesRes.status).toBe(200);
    expect(clonedFilesRes.body.files).toEqual([]);

    // 9. Guarded JSON backup restore preserves holiday_files for matching holiday IDs
    const exportJson = JSON.parse((await agent.get('/api/backups/export.json')).text);
    const restoreRes = await agent.post('/api/backups/restore').send({
      backup: exportJson,
      confirm: true,
      current_password: TEST_PASSWORD,
    });
    expect(restoreRes.status).toBe(200);
    const afterRestoreFiles = await agent.get(`/api/holidays/${holidayId}/files`);
    expect(afterRestoreFiles.body.files).toHaveLength(3);

    // 10. Deleting a single file removes it from DB & disk
    const delFileRes = await agent.delete(
      `/api/holidays/${holidayId}/files/${pngUpload.body.file.id}`
    );
    expect(delFileRes.status).toBe(200);
    expect(fs.readdirSync(holidayDir)).toHaveLength(2);

    // 11. Deleting the holiday removes its entire uploads folder from disk
    const delHolRes = await agent.delete(`/api/holidays/${holidayId}`);
    expect(delHolRes.status).toBe(200);
    expect(fs.existsSync(holidayDir)).toBe(false);
  });
});
