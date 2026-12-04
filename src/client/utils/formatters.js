const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UK_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const POUNDS_RE = /^-?\d{1,12}(?:\.\d{1,2})?$/;

/**
 * Formats integer GBP pence for display (e.g. `-10100` -> `"-£101.00"`).
 * Returns `"—"` if the value is missing or not an integer.
 */
export function formatGBP(pence) {
  if (pence === null || pence === undefined || !Number.isInteger(pence)) {
    return '—';
  }
  const absFormatted = (Math.abs(pence) / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return pence < 0 ? `-£${absFormatted}` : `£${absFormatted}`;
}

/**
 * Formats integer pence as a plain 2-decimal string suitable for form inputs.
 */
export function penceToInputStr(pence) {
  if (pence === null || pence === undefined) return '';
  return (pence / 100).toFixed(2);
}

/**
 * Parses a GBP pounds user input string or number into exact integer pence
 * without floating-point rounding drift.
 */
export function poundsInputToPence(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    throw new Error('Please enter a valid GBP amount');
  }
  let cleaned = String(raw).trim().replace(/[£,\s]/g, '');
  if (cleaned.startsWith('.')) {
    cleaned = `0${cleaned}`;
  } else if (cleaned.startsWith('-.')) {
    cleaned = `-0.${cleaned.slice(2)}`;
  }
  if (!POUNDS_RE.test(cleaned)) {
    throw new Error('Please enter a valid GBP amount (up to 2 decimal places)');
  }
  const negative = cleaned.startsWith('-');
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [whole, frac = ''] = unsigned.split('.');
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  if (!Number.isSafeInteger(pence)) {
    throw new Error('Amount is too large');
  }
  return negative ? -pence : pence;
}

/**
 * Sanitizes user input in currency/cost text boxes.
 * Automatically removes currency symbols (e.g. '£'), commas, extra whitespace,
 * and invalid characters when typing or pasting (e.g. '£123.22' -> '123.22').
 * If `allowNegative` is true, leading minus or accounting parentheses '(100)' are preserved.
 */
export function cleanCurrencyInput(raw, { allowNegative = false } = {}) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  if (str === '') return '';

  // Handle accounting parentheses negative e.g. (£100.50) or (100.50)
  const isAccountingNegative = allowNegative && /^\(.*\)$/.test(str);
  if (isAccountingNegative) {
    str = str.slice(1, -1);
  }

  // Detect negative sign if allowNegative is enabled
  const hasMinus = allowNegative && (isAccountingNegative || str.includes('-'));

  // Strip currency symbols (£, $, €), commas, and whitespace
  str = str.replace(/[£$€,\s]/g, '');

  // Strip anything that is not a digit or dot
  str = str.replace(/[^\d.]/g, '');

  // Handle multiple dots (keep only the first dot)
  const dotIndex = str.indexOf('.');
  if (dotIndex !== -1) {
    const whole = str.slice(0, dotIndex);
    const fraction = str.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2);
    // If user started with '.', prefix with '0'
    str = whole === '' ? `0.${fraction}` : `${whole}.${fraction}`;
  }

  if (hasMinus) {
    return str.length > 0 ? `-${str}` : '-';
  }

  return str;
}

/**
 * Validates a strict calendar date in `YYYY-MM-DD` format using UTC fields.
 */
export function isValidIso(iso) {
  if (typeof iso !== 'string') return false;
  const match = ISO_RE.exec(iso.trim());
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Converts an ISO `YYYY-MM-DD` date string to UK `DD/MM/YYYY` for display.
 */
export function isoToUk(iso) {
  if (!iso) return '';
  if (!isValidIso(iso)) return iso;
  const [y, m, d] = iso.trim().split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Converts a UK `DD/MM/YYYY` input string into ISO `YYYY-MM-DD`, throwing a
 * user-friendly validation error on invalid formats or calendar dates.
 */
export function ukToIso(uk) {
  if (typeof uk !== 'string') {
    throw new Error('Date must be in DD/MM/YYYY format');
  }
  const match = UK_RE.exec(uk.trim());
  if (!match) {
    throw new Error('Please enter date as DD/MM/YYYY');
  }
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  if (!isValidIso(iso)) {
    throw new Error(`"${uk}" is not a valid calendar date`);
  }
  return iso;
}

/**
 * Progressively formats typed digits into `DD/MM/YYYY` form.
 */
export function applyUkDateMask(raw) {
  const digits = String(raw).replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Sanitizes and formats UK DD/MM/YYYY date inputs when typing or pasting.
 * Handles pasted Excel UK dates (e.g. '01/09/2026', '1/9/2026') and ISO dates ('2026-09-01'),
 * stripping extra whitespace or newlines.
 */
export function cleanUkDateInput(raw) {
  if (raw === null || raw === undefined) return '';
  const trimmed = String(raw).trim();
  if (trimmed === '') return '';

  // If ISO YYYY-MM-DD or YYYY/MM/DD was pasted
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${d}/${m}/${y}`;
  }

  // If UK D/M/YYYY or DD/MM/YYYY with slashes or dashes was pasted
  const ukSlashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (ukSlashMatch) {
    const d = ukSlashMatch[1].padStart(2, '0');
    const m = ukSlashMatch[2].padStart(2, '0');
    const y = ukSlashMatch[3];
    return `${d}/${m}/${y}`;
  }

  return applyUkDateMask(trimmed);
}

/**
 * Returns today's local calendar date in `YYYY-MM-DD` format.
 */
export function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's local calendar date in UK `DD/MM/YYYY` format.
 */
export function todayUk() {
  return isoToUk(todayIso());
}

/**
 * Formats integer GBP pence concisely, omitting `.00` when exact whole pounds
 * (e.g. `205000` -> `"£2,050"`, `205050` -> `"£2,050.50"`).
 */
export function formatGBPCompact(pence) {
  if (pence === null || pence === undefined || !Number.isInteger(pence)) {
    return '—';
  }
  const hasPence = Math.abs(pence) % 100 !== 0;
  const absFormatted = (Math.abs(pence) / 100).toLocaleString('en-GB', {
    minimumFractionDigits: hasPence ? 2 : 0,
    maximumFractionDigits: hasPence ? 2 : 0,
  });
  return pence < 0 ? `-£${absFormatted}` : `£${absFormatted}`;
}

/**
 * Signed whole calendar days between two valid ISO `YYYY-MM-DD` strings (`endIso - startIso`).
 */
export function daysBetweenIsoClient(startIso, endIso) {
  if (!isValidIso(startIso) || !isValidIso(endIso)) return null;
  const [sy, sm, sd] = startIso.trim().split('-').map(Number);
  const [ey, em, ed] = endIso.trim().split('-').map(Number);
  return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000);
}

/**
 * Computes human-readable trip duration (`7 nights`, `1 night`, `Day trip`).
 */
export function formatTripNights(startIso, endIso) {
  const nights = daysBetweenIsoClient(startIso, endIso);
  if (nights === null || nights < 0) return null;
  if (nights === 0) return 'Day trip';
  return nights === 1 ? '1 night' : `${nights} nights`;
}

/**
 * Returns a concise countdown string for upcoming/in-progress trips relative to `refIso`.
 */
export function formatTripCountdown(startIso, endIso, refIso = todayIso()) {
  const daysToStart = daysBetweenIsoClient(refIso, startIso);
  const daysToEnd = daysBetweenIsoClient(refIso, endIso);
  if (daysToStart === null || daysToEnd === null) return null;
  if (daysToEnd < 0) return null;
  if (daysToStart <= 0 && daysToEnd >= 0) return 'In progress';
  if (daysToStart === 1) return 'Tomorrow';
  if (daysToStart < 45) return `In ${daysToStart} days`;
  const months = Math.round(daysToStart / 30.44);
  if (months < 12) return `In ${months} ${months === 1 ? 'month' : 'months'}`;
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  return remMonths === 0
    ? `In ${years} ${years === 1 ? 'year' : 'years'}`
    : `In ${years}y ${remMonths}m`;
}

/**
 * Returns a human-readable reconciliation recency label and staleness flag (>30 days or never).
 */
export function formatReconciledStatus(lastReconciledDate, refIso = todayIso()) {
  if (!lastReconciledDate || !isValidIso(lastReconciledDate)) {
    return { label: 'Never reconciled', daysAgo: null, isStale: true };
  }
  const daysAgo = daysBetweenIsoClient(lastReconciledDate, refIso);
  if (daysAgo === null) {
    return { label: 'Never reconciled', daysAgo: null, isStale: true };
  }
  if (daysAgo <= 0) {
    return { label: 'Reconciled today', daysAgo: 0, isStale: false };
  }
  if (daysAgo === 1) {
    return { label: 'Last reconciled 1 day ago', daysAgo: 1, isStale: false };
  }
  return {
    label: `Last reconciled ${daysAgo} days ago`,
    daysAgo,
    isStale: daysAgo > 30,
  };
}

/**
 * Shifts a valid ISO `YYYY-MM-DD` date by a signed integer number of days.
 */
export function addDaysIsoClient(iso, days) {
  if (!isValidIso(iso) || !Number.isInteger(days)) return '';
  const [y, m, d] = iso.trim().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Shifts a valid ISO `YYYY-MM-DD` date by `years`, clamping Feb 29 to Feb 28 in non-leap years.
 */
export function addYearsClampedIsoClient(iso, years) {
  if (!isValidIso(iso) || !Number.isInteger(years)) return '';
  const [y, m, d] = iso.trim().split('-').map(Number);
  const targetYear = y + years;
  const lastDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate();
  const clampedDay = Math.min(d, lastDay);
  return `${String(targetYear).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

const CURRENCY_SYMBOLS = {
  EUR: '€',
  USD: '$',
  CHF: 'CHF ',
  AUD: 'A$',
  JPY: '¥',
  CAD: 'C$',
  NZD: 'NZ$',
};

/**
 * Safely parses `expense.metadata_json` into `{ fx, booking }`.
 */
export function parseExpenseMetadata(raw) {
  if (!raw || raw === '{}') return { fx: null, booking: null };
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return { fx: null, booking: null };
    return {
      fx: obj.fx && typeof obj.fx === 'object' ? obj.fx : null,
      booking: obj.booking && typeof obj.booking === 'object' ? obj.booking : null,
    };
  } catch {
    return { fx: null, booking: null };
  }
}

/**
 * Formats FX metadata cleanly for row badges (e.g. `€850 @ 0.85`).
 */
export function formatFxBadge(fx) {
  if (!fx || !fx.currency || !Number.isFinite(Number(fx.foreignAmount))) return null;
  const sym = CURRENCY_SYMBOLS[fx.currency] || `${fx.currency} `;
  const amt = Number(fx.foreignAmount).toLocaleString('en-GB', {
    maximumFractionDigits: 2,
  });
  const rate = Number.isFinite(Number(fx.rate))
    ? Number(fx.rate).toFixed(4).replace(/\.?0+$/, '')
    : null;
  return rate ? `${sym}${amt} @ ${rate}` : `${sym}${amt}`;
}

/**
 * Resolves the effective ISO date of an expense (`date_paid` when Paid,
 * otherwise `estimated_due_date`).
 */
export function getEffectiveIsoDate(expense) {
  return expense.is_paid && expense.date_paid
    ? expense.date_paid
    : expense.estimated_due_date;
}
