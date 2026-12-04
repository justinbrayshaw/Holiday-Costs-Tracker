import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpError } from '../utils/validation.js';

export const MAX_VIDEO_BYTES = 90 * 1024 * 1024; // 90 MB (safely under Cloudflare Tunnel's 100 MB cap)
export const MAX_DOC_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB for PDFs and images

const ALLOWED_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mov',
  '.webm',
  '.pdf',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
]);

/**
 * Resolves the writable uploads root directory outside Git:
 * 1. Explicit `uploadsDir` option (used in tests)
 * 2. `UPLOADS_DIR` environment variable
 * 3. `<dbDir>/uploads` when backed by a file SQLite DB (e.g. `/data/uploads` in Docker)
 * 4. Process-scoped temp directory for in-memory SQLite instances
 */
export function resolveUploadsDir(db, explicitUploadsDir = null) {
  if (explicitUploadsDir && String(explicitUploadsDir).trim()) {
    return path.resolve(String(explicitUploadsDir).trim());
  }
  if (process.env.UPLOADS_DIR && process.env.UPLOADS_DIR.trim()) {
    return path.resolve(process.env.UPLOADS_DIR.trim());
  }
  if (db?.name && db.name !== ':memory:' && db.name !== '') {
    return path.join(path.dirname(path.resolve(db.name)), 'uploads');
  }
  return path.join(os.tmpdir(), `hct-uploads-${process.pid}`);
}

/**
 * Sanitizes a user-supplied filename to a safe single-segment display name plus
 * lowercase `normalizedName` for case-insensitive overwrite matching and `extLower`.
 */
export function sanitizeUploadFilename(rawName) {
  if (typeof rawName !== 'string' || !rawName.trim()) {
    throw new HttpError(400, 'A filename is required');
  }

  // Strip directory segments from both POSIX and Windows paths and remove control chars
  const base = rawName
    .replace(/\\/g, '/')
    .split('/')
    .pop()
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const stripped = base.replace(/^\.+/, '').trim();
  if (!stripped) {
    throw new HttpError(400, 'Filename is invalid');
  }

  const extLower = path.extname(stripped).toLowerCase();
  if (!extLower || !ALLOWED_EXTENSIONS.has(extLower)) {
    throw new HttpError(
      400,
      'Unsupported file type. Allowed: MP4, WebM, MOV videos; PDF documents; JPG, PNG, WebP images.'
    );
  }

  const stemRaw = stripped.slice(0, stripped.length - extLower.length).trim();
  const safeStem = (stemRaw || 'file').slice(0, Math.max(1, 120 - extLower.length)).trim();
  const originalName = `${safeStem}${extLower}`;

  return {
    originalName,
    normalizedName: originalName.toLowerCase(),
    extLower,
  };
}

/**
 * Inspects file magic bytes alongside the file extension to prevent spoofed file types.
 * Returns `{ kind, mimeType, canonicalExt, maxBytes }` or `null` if invalid/mismatched.
 */
export function detectUploadedFileType(headerBuf, extLower) {
  if (!Buffer.isBuffer(headerBuf) || headerBuf.length < 4) {
    return null;
  }

  // PDF: %PDF-
  if (
    extLower === '.pdf' &&
    headerBuf.length >= 5 &&
    headerBuf[0] === 0x25 &&
    headerBuf[1] === 0x50 &&
    headerBuf[2] === 0x44 &&
    headerBuf[3] === 0x46 &&
    headerBuf[4] === 0x2d
  ) {
    return {
      kind: 'pdf',
      mimeType: 'application/pdf',
      canonicalExt: '.pdf',
      maxBytes: MAX_DOC_IMAGE_BYTES,
    };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    extLower === '.png' &&
    headerBuf.length >= 8 &&
    headerBuf[0] === 0x89 &&
    headerBuf[1] === 0x50 &&
    headerBuf[2] === 0x4e &&
    headerBuf[3] === 0x47 &&
    headerBuf[4] === 0x0d &&
    headerBuf[5] === 0x0a &&
    headerBuf[6] === 0x1a &&
    headerBuf[7] === 0x0a
  ) {
    return {
      kind: 'image',
      mimeType: 'image/png',
      canonicalExt: '.png',
      maxBytes: MAX_DOC_IMAGE_BYTES,
    };
  }

  // JPEG: FF D8 FF
  if (
    (extLower === '.jpg' || extLower === '.jpeg') &&
    headerBuf[0] === 0xff &&
    headerBuf[1] === 0xd8 &&
    headerBuf[2] === 0xff
  ) {
    return {
      kind: 'image',
      mimeType: 'image/jpeg',
      canonicalExt: '.jpg',
      maxBytes: MAX_DOC_IMAGE_BYTES,
    };
  }

  // WebP: RIFF....WEBP
  if (
    extLower === '.webp' &&
    headerBuf.length >= 12 &&
    headerBuf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    headerBuf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {
      kind: 'image',
      mimeType: 'image/webp',
      canonicalExt: '.webp',
      maxBytes: MAX_DOC_IMAGE_BYTES,
    };
  }

  // WebM: EBML header 1A 45 DF A3
  if (
    extLower === '.webm' &&
    headerBuf[0] === 0x1a &&
    headerBuf[1] === 0x45 &&
    headerBuf[2] === 0xdf &&
    headerBuf[3] === 0xa3
  ) {
    return {
      kind: 'video',
      mimeType: 'video/webm',
      canonicalExt: '.webm',
      maxBytes: MAX_VIDEO_BYTES,
    };
  }

  // MP4 / M4V / MOV: ISO Base Media File Format (`ftyp` box at offset 4)
  if (
    (extLower === '.mp4' || extLower === '.m4v' || extLower === '.mov') &&
    headerBuf.length >= 12 &&
    headerBuf.subarray(4, 8).toString('ascii') === 'ftyp'
  ) {
    const isMov = extLower === '.mov';
    return {
      kind: 'video',
      mimeType: isMov ? 'video/quicktime' : 'video/mp4',
      canonicalExt: isMov ? '.mov' : '.mp4',
      maxBytes: MAX_VIDEO_BYTES,
    };
  }

  return null;
}

export function getMaxBytesForExtension(extLower) {
  if (extLower === '.mp4' || extLower === '.m4v' || extLower === '.mov' || extLower === '.webm') {
    return MAX_VIDEO_BYTES;
  }
  return MAX_DOC_IMAGE_BYTES;
}

export function getHolidayUploadDir(uploadsDir, holidayId) {
  const safeId = String(Number(holidayId));
  const root = path.resolve(uploadsDir);
  const target = path.resolve(root, 'holidays', safeId);
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new HttpError(400, 'Invalid holiday upload directory');
  }
  return target;
}

export function getStoredFilePath(uploadsDir, holidayId, storedName) {
  if (typeof storedName !== 'string' || !/^[a-f0-9-]+\.[a-z0-9]+$/i.test(storedName)) {
    throw new HttpError(400, 'Invalid stored file reference');
  }
  const holidayDir = getHolidayUploadDir(uploadsDir, holidayId);
  const fullPath = path.resolve(holidayDir, storedName);
  if (!fullPath.startsWith(`${holidayDir}${path.sep}`)) {
    throw new HttpError(400, 'Invalid file path');
  }
  return fullPath;
}

export function removeStoredFileSafe(uploadsDir, holidayId, storedName) {
  try {
    const fullPath = getStoredFilePath(uploadsDir, holidayId, storedName);
    fs.rmSync(fullPath, { force: true });
  } catch {
    // Ignore missing files or invalid legacy paths on cleanup
  }
}

export function removeHolidayUploadsDir(uploadsDir, holidayId) {
  try {
    const holidayDir = getHolidayUploadDir(uploadsDir, holidayId);
    fs.rmSync(holidayDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors if directory does not exist
  }
}

/**
 * Streams an incoming HTTP request body directly to a temporary `.part` file inside
 * `<uploadsDir>/.tmp` (avoiding Docker's 64 MB `/tmp` tmpfs), enforcing `maxBytes`
 * on the fly and capturing the leading 32 bytes for magic-byte verification.
 */
export function streamRequestToTempFile(req, uploadsDir, maxBytes) {
  return new Promise((resolve, reject) => {
    const tmpDir = path.join(path.resolve(uploadsDir), '.tmp');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
    } catch (err) {
      reject(err);
      return;
    }

    const tempPath = path.join(tmpDir, `${crypto.randomUUID()}.part`);
    const writeStream = fs.createWriteStream(tempPath, { flags: 'wx' });

    const headerChunks = [];
    let headerLen = 0;
    let totalBytes = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('aborted', onAborted);
      req.removeListener('error', onReqError);
      writeStream.destroy();
      try {
        fs.rmSync(tempPath, { force: true });
      } catch {
        // ignore cleanup failure
      }
      reject(err);
    };

    const onData = (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        const limitMb = Math.round(maxBytes / (1024 * 1024));
        fail(new HttpError(413, `File exceeds the ${limitMb} MB size limit`));
        return;
      }

      if (headerLen < 32) {
        const needed = Math.min(chunk.length, 32 - headerLen);
        headerChunks.push(chunk.subarray(0, needed));
        headerLen += needed;
      }

      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => {
          if (!settled) req.resume();
        });
      }
    };

    const onEnd = () => {
      if (settled) return;
      writeStream.end();
    };

    const onAborted = () => {
      fail(new HttpError(400, 'Upload was interrupted before completion'));
    };

    const onReqError = (err) => {
      fail(err);
    };

    writeStream.on('error', (err) => {
      fail(err);
    });

    writeStream.on('finish', () => {
      if (settled) return;
      settled = true;
      resolve({
        tempPath,
        sizeBytes: totalBytes,
        headerBuf: Buffer.concat(headerChunks),
      });
    });

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('aborted', onAborted);
    req.on('error', onReqError);
  });
}

/**
 * Moves a validated temp file into `<uploadsDir>/holidays/<holidayId>/<storedName>`
 * atomically (with copy+unlink fallback if across filesystems).
 */
export function moveTempFileToHolidayDir(tempPath, uploadsDir, holidayId, storedName) {
  const holidayDir = getHolidayUploadDir(uploadsDir, holidayId);
  fs.mkdirSync(holidayDir, { recursive: true });
  const destPath = getStoredFilePath(uploadsDir, holidayId, storedName);
  try {
    fs.renameSync(tempPath, destPath);
  } catch (err) {
    if (err?.code === 'EXDEV') {
      fs.copyFileSync(tempPath, destPath);
      fs.rmSync(tempPath, { force: true });
    } else {
      throw err;
    }
  }
  return destPath;
}
