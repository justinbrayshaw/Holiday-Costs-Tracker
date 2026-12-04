import {
  isFirstOfMonthIso,
  isValidIsoDate,
  localTodayIsoDate,
} from '../services/dateUtils.js';

/**
 * HTTP error carrying a status code and optional structured details
 * for centralized handling in the Express error middleware.
 */
export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/**
 * Wraps an async Express route handler so rejected promises forward to `next(err)`
 * cleanly (Express 4 does not catch async rejections automatically).
 */
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

/**
 * Parses a route or query parameter as a positive integer ID, or throws 400.
 */
export function parsePositiveIntId(rawId, label = 'ID') {
  const num = Number(rawId);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new HttpError(400, `Invalid ${label}`);
  }
  return num;
}

/**
 * Validates and trims a required string field up to `maxLength` characters.
 */
export function requireNonEmptyString(value, fieldName, maxLength = 200) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new HttpError(400, `${fieldName} is required`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new HttpError(400, `${fieldName} must be at most ${maxLength} characters`);
  }
  return trimmed;
}

/**
 * Validates and trims an optional string field, defaulting `null`/`undefined` to `""`.
 */
export function optionalString(value, maxLength = 1000) {
  if (value == null) return '';
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Expected a text value');
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new HttpError(400, `Text must be at most ${maxLength} characters`);
  }
  return trimmed;
}

/**
 * Validates that `value` is a real calendar date in `YYYY-MM-DD` format.
 */
export function requireIsoDate(value, fieldName) {
  if (typeof value !== 'string' || !isValidIsoDate(value.trim())) {
    throw new HttpError(400, `${fieldName} must be a valid YYYY-MM-DD date`);
  }
  return value.trim();
}

/**
 * Validates that `value` is the 1st of a calendar month (`YYYY-MM-01`),
 * matching the rule that monthly savings contributions apply on the 1st.
 */
export function requireFirstOfMonthIso(value, fieldName) {
  const iso = requireIsoDate(value, fieldName);
  if (!isFirstOfMonthIso(iso)) {
    throw new HttpError(400, `${fieldName} must be the 1st of a month (YYYY-MM-01)`);
  }
  return iso;
}

/**
 * Validates an integer pence amount within JavaScript's safe-integer bounds.
 */
export function requireIntegerPence(
  value,
  fieldName,
  { allowNegative = false, allowZero = true } = {}
) {
  if (!Number.isSafeInteger(value)) {
    throw new HttpError(400, `${fieldName} must be a safe integer in pence`);
  }
  if (!allowNegative && value < 0) {
    throw new HttpError(400, `${fieldName} cannot be negative`);
  }
  if (!allowZero && value === 0) {
    throw new HttpError(400, `${fieldName} cannot be zero`);
  }
  return value;
}

/**
 * Validates that `value` matches one of the configured enum strings.
 */
export function requireOneOf(value, allowedValues, fieldName) {
  if (typeof value !== 'string' || !allowedValues.includes(value)) {
    throw new HttpError(400, `${fieldName} must be one of: ${allowedValues.join(', ')}`);
  }
  return value;
}

/**
 * Parses a comma-separated `plannedIds` query string into positive integer IDs.
 */
export function parsePlannedIdsParam(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

/**
 * Returns today's date in `YYYY-MM-DD` (local timezone).
 */
export function todayIsoDate() {
  return localTodayIsoDate();
}
