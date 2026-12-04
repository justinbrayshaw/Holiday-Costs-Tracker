const POUNDS_STR_RE = /^-?\d{1,12}(?:\.\d{1,2})?$/;

/**
 * Converts a GBP pounds number or formatted string (e.g. `"£1,234.50"`, `4.81`)
 * into exact integer pence. String inputs are split on the decimal point instead
 * of multiplying floats to guarantee zero IEEE-754 rounding drift.
 */
export function poundsToPence(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Amount must be a finite number');
    }
    const pence = Math.round(value * 100);
    if (!Number.isSafeInteger(pence)) {
      throw new Error('Amount exceeds safe integer range');
    }
    return pence;
  }

  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/[£,\s]/g, '');
    if (!POUNDS_STR_RE.test(cleaned)) {
      throw new Error(`Invalid GBP amount "${value}"`);
    }
    const negative = cleaned.startsWith('-');
    const unsigned = negative ? cleaned.slice(1) : cleaned;
    const [wholePart, fracPart = ''] = unsigned.split('.');
    const pence = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
    if (!Number.isSafeInteger(pence)) {
      throw new Error('Amount exceeds safe integer range');
    }
    return negative ? -pence : pence;
  }

  throw new Error('Amount must be a number or GBP string');
}

/**
 * Converts an integer pence amount to decimal pounds (for JSON/display use).
 */
export function penceToPounds(pence) {
  if (!Number.isInteger(pence)) {
    throw new Error('Pence value must be an integer');
  }
  return pence / 100;
}

/**
 * Formats integer pence as a UK GBP currency string (e.g. `-£101.00`, `£3,976.93`).
 */
export function formatGBP(pence) {
  if (!Number.isInteger(pence)) {
    throw new Error('Pence value must be an integer');
  }
  const absFormatted = (Math.abs(pence) / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return pence < 0 ? `-£${absFormatted}` : `£${absFormatted}`;
}
