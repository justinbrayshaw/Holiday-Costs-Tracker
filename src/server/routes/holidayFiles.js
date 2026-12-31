import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  detectUploadedFileType,
  getMaxBytesForExtension,
  getStoredFilePath,
  moveTempFileToHolidayDir,
  removeStoredFileSafe,
  sanitizeUploadFilename,
  streamRequestToTempFile,
} from '../services/holidayFilesStorage.js';
import { asyncHandler, HttpError, parsePositiveIntId } from '../utils/validation.js';

/**
 * Strips internal disk storage names and appends API view/download URLs.
 */
export function serializeHolidayFile(row) {
  if (!row) return null;
  return {
    id: row.id,
    holiday_id: row.holiday_id,
    kind: row.kind,
    original_name: row.original_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    created_at: row.created_at,
    updated_at: row.updated_at,
    url: `/api/holidays/${row.holiday_id}/files/${row.id}`,
    downloadUrl: `/api/holidays/${row.holiday_id}/files/${row.id}?download=1`,
  };
}

function buildContentDisposition(dispositionType, filename) {
  const asciiFallback = String(filename || 'file')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\;]/g, '_');
  const encoded = encodeURIComponent(String(filename || 'file'));
  return `${dispositionType}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

const VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.mov', '.webm']);

/**
 * Attaches holiday file attachment routes (`GET/POST /:id/files`, `GET/DELETE /:id/files/:fileId`)
 * onto the `/api/holidays` Express router.
 */
export function attachHolidayFileRoutes(
  router,
  {
    db: fallbackDb = null,
    uploadsDir: fallbackUploadsDir = null,
    allowVideoUploads = true,
    uploadQuotaBytes = null,
  } = {}
) {
  const getDb = (req) => req.db || fallbackDb;
  const getUploadsDir = (req) => req.uploadsDir || fallbackUploadsDir;

  // List all files attached to a holiday (overview video first, then alphabetical)
  router.get('/:id/files', (req, res) => {
    const db = getDb(req);
    const holidayId = parsePositiveIntId(req.params.id, 'holiday ID');
    const holiday = db.prepare('SELECT id FROM holidays WHERE id = ?').get(holidayId);
    if (!holiday) throw new HttpError(404, 'Holiday not found');

    const rows = db
      .prepare(`
        SELECT * FROM holiday_files
        WHERE holiday_id = ?
        ORDER BY CASE WHEN kind = 'video' THEN 0 ELSE 1 END, normalized_name ASC, id ASC
      `)
      .all(holidayId);

    res.json({ files: rows.map(serializeHolidayFile) });
  });

  // Upload a video (MP4/WebM/MOV <= 90 MB), PDF (<= 20 MB), or image (JPG/PNG/WebP <= 20 MB).
  // Streams raw bytes directly to `<uploadsDir>/.tmp` without touching `/tmp` or adding deps.
  router.post(
    '/:id/files',
    asyncHandler(async (req, res) => {
      const db = getDb(req);
      const uploadsDir = getUploadsDir(req);
      const holidayId = parsePositiveIntId(req.params.id, 'holiday ID');
      const holiday = db.prepare('SELECT id FROM holidays WHERE id = ?').get(holidayId);
      if (!holiday) throw new HttpError(404, 'Holiday not found');

      let rawFilename = '';
      if (typeof req.query.filename === 'string' && req.query.filename.trim()) {
        rawFilename = req.query.filename;
      } else if (req.get('x-file-name')) {
        try {
          rawFilename = decodeURIComponent(req.get('x-file-name'));
        } catch {
          rawFilename = req.get('x-file-name');
        }
      }

      const { originalName, normalizedName, extLower } = sanitizeUploadFilename(rawFilename);
      if (!allowVideoUploads && VIDEO_EXTENSIONS.has(extLower)) {
        throw new HttpError(
          400,
          'Video uploads are disabled on this instance. Allowed: PDF documents and JPG, PNG, or WebP images.'
        );
      }
      const maxBytes = getMaxBytesForExtension(extLower);

      const contentLengthHeader = req.get('content-length');
      if (contentLengthHeader !== undefined) {
        const declared = Number(contentLengthHeader);
        if (Number.isFinite(declared) && declared > maxBytes) {
          const limitMb = Math.round(maxBytes / (1024 * 1024));
          throw new HttpError(413, `File exceeds the ${limitMb} MB size limit`);
        }
        if (uploadQuotaBytes && uploadQuotaBytes > 0 && Number.isFinite(declared)) {
          const usedRow = db
            .prepare('SELECT COALESCE(SUM(size_bytes), 0) AS total FROM holiday_files')
            .get();
          const replaceableRow = db
            .prepare(
              'SELECT COALESCE(SUM(size_bytes), 0) AS total FROM holiday_files WHERE holiday_id = ? AND normalized_name = ?'
            )
            .get(holidayId, normalizedName);
          const projected = (usedRow?.total ?? 0) - (replaceableRow?.total ?? 0) + declared;
          if (projected > uploadQuotaBytes) {
            const quotaMb = Math.round(uploadQuotaBytes / (1024 * 1024));
            throw new HttpError(413, `Upload exceeds your household's ${quotaMb} MB storage quota`);
          }
        }
      }

      const { tempPath, sizeBytes, headerBuf } = await streamRequestToTempFile(
        req,
        uploadsDir,
        maxBytes
      );

      let movedStoredName = null;
      try {
        if (sizeBytes === 0) {
          throw new HttpError(400, 'Uploaded file is empty');
        }

        const detected = detectUploadedFileType(headerBuf, extLower);
        if (!detected) {
          throw new HttpError(
            400,
            allowVideoUploads
              ? 'File content does not match an allowed video (MP4/WebM/MOV), PDF, or image (JPG/PNG/WebP) format'
              : 'File content does not match an allowed PDF or image (JPG/PNG/WebP) format'
          );
        }

        if (!allowVideoUploads && detected.kind === 'video') {
          throw new HttpError(
            400,
            'Video uploads are disabled on this instance. Allowed: PDF documents and JPG, PNG, or WebP images.'
          );
        }

        if (sizeBytes > detected.maxBytes) {
          const limitMb = Math.round(detected.maxBytes / (1024 * 1024));
          throw new HttpError(413, `File exceeds the ${limitMb} MB size limit`);
        }

        const storedName = `${crypto.randomUUID()}${detected.canonicalExt}`;
        moveTempFileToHolidayDir(tempPath, uploadsDir, holidayId, storedName);
        movedStoredName = storedName;

        // Atomically replace either the single video slot (for videos) or any same-filename doc/image
        const tx = db.transaction(() => {
          const superseded =
            detected.kind === 'video'
              ? db
                  .prepare(
                    `SELECT id, original_name, stored_name, size_bytes FROM holiday_files
                     WHERE holiday_id = ? AND (kind = 'video' OR normalized_name = ?)`
                  )
                  .all(holidayId, normalizedName)
              : db
                  .prepare(
                    `SELECT id, original_name, stored_name, size_bytes FROM holiday_files
                     WHERE holiday_id = ? AND normalized_name = ?`
                  )
                  .all(holidayId, normalizedName);

          if (uploadQuotaBytes && uploadQuotaBytes > 0) {
            const usedRow = db
              .prepare('SELECT COALESCE(SUM(size_bytes), 0) AS total FROM holiday_files')
              .get();
            const supersededBytes = superseded.reduce((sum, r) => sum + (r.size_bytes || 0), 0);
            const projectedTotal = (usedRow?.total ?? 0) - supersededBytes + sizeBytes;
            if (projectedTotal > uploadQuotaBytes) {
              const quotaMb = Math.round(uploadQuotaBytes / (1024 * 1024));
              throw new HttpError(
                413,
                `Upload exceeds your household's ${quotaMb} MB storage quota`
              );
            }
          }

          for (const oldRow of superseded) {
            db.prepare('DELETE FROM holiday_files WHERE id = ?').run(oldRow.id);
          }

          const info = db
            .prepare(`
              INSERT INTO holiday_files (
                holiday_id, kind, original_name, normalized_name, stored_name, mime_type, size_bytes
              ) VALUES (?, ?, ?, ?, ?, ?, ?)
            `)
            .run(
              holidayId,
              detected.kind,
              originalName,
              normalizedName,
              storedName,
              detected.mimeType,
              sizeBytes
            );

          const inserted = db
            .prepare('SELECT * FROM holiday_files WHERE id = ?')
            .get(info.lastInsertRowid);

          return { inserted, superseded };
        });

        const { inserted, superseded } = tx();
        movedStoredName = null; // Ownership committed to DB

        for (const oldRow of superseded) {
          removeStoredFileSafe(uploadsDir, holidayId, oldRow.stored_name);
        }

        res.status(201).json({
          file: serializeHolidayFile(inserted),
          replaced: superseded.length > 0,
          replacedNames: superseded.map((r) => r.original_name),
        });
      } catch (err) {
        try {
          fs.rmSync(tempPath, { force: true });
        } catch {
          // ignore if already moved
        }
        if (movedStoredName) {
          removeStoredFileSafe(uploadsDir, holidayId, movedStoredName);
        }
        throw err;
      }
    })
  );

  // Stream an attached file (supports HTTP Range 206 requests for smooth video seeking)
  router.get('/:id/files/:fileId', (req, res) => {
    const db = getDb(req);
    const uploadsDir = getUploadsDir(req);
    const holidayId = parsePositiveIntId(req.params.id, 'holiday ID');
    const fileId = parsePositiveIntId(req.params.fileId, 'file ID');

    const row = db
      .prepare('SELECT * FROM holiday_files WHERE id = ? AND holiday_id = ?')
      .get(fileId, holidayId);
    if (!row) throw new HttpError(404, 'File not found');

    const filePath = getStoredFilePath(uploadsDir, holidayId, row.stored_name);
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      throw new HttpError(404, 'Uploaded file is missing from storage');
    }

    const totalSize = stat.size;
    const isDownload = req.query.download === '1' || req.query.download === 'true';

    res.setHeader('Content-Type', row.mime_type);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      buildContentDisposition(isDownload ? 'attachment' : 'inline', row.original_name)
    );

    const rangeHeader = req.headers.range;
    if (rangeHeader && !isDownload) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(String(rangeHeader).trim());
      if (!match || (match[1] === '' && match[2] === '')) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.status(416).end();
        return;
      }

      let start;
      let end;
      if (match[1] === '') {
        const suffixLen = Number(match[2]);
        start = Math.max(0, totalSize - suffixLen);
        end = totalSize - 1;
      } else {
        start = Number(match[1]);
        end = match[2] === '' ? totalSize - 1 : Math.min(totalSize - 1, Number(match[2]));
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        start >= totalSize ||
        end < start
      ) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.status(416).end();
        return;
      }

      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));

      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.destroy();
      });
      stream.pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(totalSize));
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    stream.pipe(res);
  });

  // Delete an uploaded file from both SQLite and disk
  router.delete('/:id/files/:fileId', (req, res) => {
    const db = getDb(req);
    const uploadsDir = getUploadsDir(req);
    const holidayId = parsePositiveIntId(req.params.id, 'holiday ID');
    const fileId = parsePositiveIntId(req.params.fileId, 'file ID');

    const row = db
      .prepare('SELECT * FROM holiday_files WHERE id = ? AND holiday_id = ?')
      .get(fileId, holidayId);
    if (!row) throw new HttpError(404, 'File not found');

    db.prepare('DELETE FROM holiday_files WHERE id = ?').run(fileId);
    removeStoredFileSafe(uploadsDir, holidayId, row.stored_name);

    res.json({ deleted: true, id: fileId });
  });
}
