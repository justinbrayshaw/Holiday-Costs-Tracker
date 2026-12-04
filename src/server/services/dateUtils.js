const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UK_DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const MONTH_KEY_RE = /^(\d{4})-(\d{2})$/;

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/**
 * Validates that `value` is a real calendar date in strict `YYYY-MM-DD` format.
 * Uses UTC date components to avoid timezone or DST rollover false positives.
 */
export function isValidIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

/**
 * Returns today's calendar date in local timezone (`YYYY-MM-DD`).
 * Using local calendar components rather than `toISOString()` keeps the server
 * aligned with UK browser dates during the 00:00–00:59 BST hour.
 */
export function localTodayIsoDate(now = new Date()) {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Returns `true` when `value` is a valid ISO date falling on the 1st of a month.
 */
export function isFirstOfMonthIso(value) {
  return isValidIsoDate(value) && value.trim().endsWith('-01');
}

/**
 * Parses a UK `DD/MM/YYYY` date string into an ISO `YYYY-MM-DD` string.
 * Throws if the format or calendar date (e.g. `31/02/2026`) is invalid.
 */
export function parseUkDateToIso(ukDate) {
  if (typeof ukDate !== 'string') {
    throw new Error('Date must be a string in DD/MM/YYYY format');
  }
  const match = UK_DATE_RE.exec(ukDate.trim());
  if (!match) {
    throw new Error(`Invalid UK date format "${ukDate}". Expected DD/MM/YYYY`);
  }
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  if (!isValidIsoDate(iso)) {
    throw new Error(`Invalid calendar date "${ukDate}"`);
  }
  return iso;
}

/**
 * Formats an ISO `YYYY-MM-DD` date string into UK `DD/MM/YYYY` format.
 */
export function formatIsoToUkDate(isoDate) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Invalid ISO date "${isoDate}"`);
  }
  const [y, m, d] = isoDate.trim().split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Extracts the `YYYY-MM` month key from a valid ISO date.
 */
export function toMonthKey(isoDate) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Invalid ISO date "${isoDate}"`);
  }
  return isoDate.trim().slice(0, 7);
}

/**
 * Checks whether `monthKey` is a valid `YYYY-MM` string with month `01`–`12`.
 */
export function isValidMonthKey(monthKey) {
  if (typeof monthKey !== 'string') return false;
  const match = MONTH_KEY_RE.exec(monthKey.trim());
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/**
 * Shifts a `YYYY-MM` month key forward or backward by `offset` calendar months.
 */
export function addMonths(monthKey, offset) {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Invalid month key "${monthKey}"`);
  }
  const [yStr, mStr] = monthKey.split('-');
  const totalMonths = Number(yStr) * 12 + (Number(mStr) - 1) + offset;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

/**
 * Returns the signed number of whole months from `startMonthKey` to `endMonthKey`.
 */
export function monthsBetween(startMonthKey, endMonthKey) {
  if (!isValidMonthKey(startMonthKey) || !isValidMonthKey(endMonthKey)) {
    throw new Error('Invalid month key');
  }
  const [sy, sm] = startMonthKey.split('-').map(Number);
  const [ey, em] = endMonthKey.split('-').map(Number);
  return (ey - sy) * 12 + (em - sm);
}

/**
 * Formats a `YYYY-MM` month key as a concise display label (e.g. `"Nov 2026"`).
 */
export function formatMonthLabel(monthKey) {
  if (!isValidMonthKey(monthKey)) {
    throw new Error(`Invalid month key "${monthKey}"`);
  }
  const [y, m] = monthKey.split('-');
  return `${SHORT_MONTHS[Number(m) - 1]} ${y}`;
}

/**
 * Shifts a valid ISO `YYYY-MM-DD` date by a signed integer number of calendar days.
 */
export function addDaysIso(isoDate, days) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Invalid ISO date "${isoDate}"`);
  }
  if (!Number.isInteger(days)) {
    throw new Error('days must be an integer');
  }
  const [y, m, d] = isoDate.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const ny = String(dt.getUTCFullYear()).padStart(4, '0');
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

/**
 * Returns the signed number of calendar days from `startIso` to `endIso`.
 */
export function daysBetweenIso(startIso, endIso) {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) {
    throw new Error('Invalid ISO date');
  }
  const [sy, sm, sd] = startIso.trim().split('-').map(Number);
  const [ey, em, ed] = endIso.trim().split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((endUtc - startUtc) / 86_400_000);
}

/**
 * Shifts a valid ISO `YYYY-MM-DD` date by `months` calendar months, clamping the day
 * to the target month's last day (e.g. `2024-02-29` + 12m -> `2025-02-28`, `2026-01-31` + 1m -> `2026-02-28`).
 */
export function addMonthsClampedIso(isoDate, months) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Invalid ISO date "${isoDate}"`);
  }
  if (!Number.isInteger(months)) {
    throw new Error('months must be an integer');
  }
  const [y, m, d] = isoDate.trim().split('-').map(Number);
  const targetMonthKey = addMonths(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`, months);
  const [ty, tm] = targetMonthKey.split('-').map(Number);
  const lastDayOfTargetMonth = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDayOfTargetMonth);
  return `${String(ty).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}
