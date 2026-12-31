import path from 'node:path';
import { resolveDbPath } from '../db/connection.js';

export const VALID_AUTH_MODES = new Set(['passphrase', 'cloudflare']);

/**
 * Parses `AUTH_MODE` env var (`passphrase` default, or `cloudflare`).
 */
export function resolveAuthMode(rawMode = process.env.AUTH_MODE) {
  if (rawMode === undefined || rawMode === null || String(rawMode).trim() === '') {
    return 'passphrase';
  }
  const normalized = String(rawMode).trim().toLowerCase();
  if (!VALID_AUTH_MODES.has(normalized)) {
    throw new Error(
      `Invalid AUTH_MODE="${rawMode}": expected "passphrase" or "cloudflare"`
    );
  }
  return normalized;
}

/**
 * Parses a boolean env flag with a mode-aware default.
 */
export function parseBooleanEnv(rawValue, defaultValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return defaultValue;
  }
  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }
  throw new Error(`Invalid boolean value "${rawValue}": expected true or false`);
}

/**
 * Parses `HOUSEHOLD_UPLOAD_QUOTA_MB` into bytes (`null` when 0 / unlimited).
 */
export function resolveUploadQuotaBytes(
  rawQuotaMb = process.env.HOUSEHOLD_UPLOAD_QUOTA_MB,
  authMode = 'passphrase'
) {
  if (rawQuotaMb === undefined || rawQuotaMb === null || String(rawQuotaMb).trim() === '') {
    return authMode === 'cloudflare' ? 100 * 1024 * 1024 : null;
  }
  const num = Number(String(rawQuotaMb).trim());
  if (!Number.isFinite(num) || num < 0 || num > 100_000) {
    throw new Error(
      `Invalid HOUSEHOLD_UPLOAD_QUOTA_MB="${rawQuotaMb}": expected a number between 0 and 100000`
    );
  }
  if (num === 0) return null;
  return Math.round(num * 1024 * 1024);
}

/**
 * Resolves `ALLOW_VIDEO_UPLOADS` (default `true` in passphrase mode, `false` in cloudflare mode).
 */
export function resolveAllowVideoUploads(
  rawValue = process.env.ALLOW_VIDEO_UPLOADS,
  authMode = 'passphrase'
) {
  return parseBooleanEnv(rawValue, authMode !== 'cloudflare');
}

/**
 * Resolves the writable root data directory for multi-household mode (`DATA_DIR` or dirname of `DB_PATH`).
 */
export function resolveDataDir(explicitDataDir = null) {
  if (explicitDataDir && String(explicitDataDir).trim()) {
    return path.resolve(String(explicitDataDir).trim());
  }
  if (process.env.DATA_DIR && process.env.DATA_DIR.trim()) {
    return path.resolve(process.env.DATA_DIR.trim());
  }
  const dbPath = resolveDbPath();
  if (dbPath && dbPath !== ':memory:') {
    return path.dirname(dbPath);
  }
  return path.resolve(process.cwd(), 'data');
}

/**
 * Normalizes `CF_ACCESS_TEAM_DOMAIN` (ensuring https:// and stripping trailing slash).
 */
export function normalizeTeamDomain(rawDomain) {
  const trimmed = String(rawDomain || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\//i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

/**
 * Builds the feature capability flags returned by `/api/auth/session`.
 */
export function buildSessionFeatures({
  authMode = 'passphrase',
  isAdmin = false,
  allowVideoUploads = true,
  uploadQuotaBytes = null,
} = {}) {
  return {
    allowVideoUploads: Boolean(allowVideoUploads),
    uploadQuotaBytes: uploadQuotaBytes && uploadQuotaBytes > 0 ? uploadQuotaBytes : null,
    canDownloadDb: authMode === 'passphrase' || Boolean(isAdmin),
    canManageCredentials: authMode === 'passphrase',
    restoreConfirmationMode: authMode === 'cloudflare' ? 'typed' : 'passphrase',
  };
}
