import { describe, expect, it } from 'vitest';
import {
  addDaysIsoClient,
  addYearsClampedIsoClient,
  applyUkDateMask,
  cleanCurrencyInput,
  cleanUkDateInput,
  formatFxBadge,
  formatGBP,
  formatGBPCompact,
  formatReconciledStatus,
  formatTripCountdown,
  formatTripNights,
  getEffectiveIsoDate,
  isoToUk,
  parseExpenseMetadata,
  penceToInputStr,
  poundsInputToPence,
  ukToIso,
} from '../src/client/utils/formatters.js';

describe('client formatters & UK date mask', () => {
  it('applies UK DD/MM/YYYY input mask progressively as digits are typed', () => {
    expect(applyUkDateMask('2')).toBe('2');
    expect(applyUkDateMask('2311')).toBe('23/11');
    expect(applyUkDateMask('23112026')).toBe('23/11/2026');
    expect(applyUkDateMask('01/12/202699')).toBe('01/12/2026');
  });

  it('cleans and formats pasted UK and ISO dates cleanly', () => {
    expect(cleanUkDateInput('01/09/2026')).toBe('01/09/2026');
    expect(cleanUkDateInput(' 01/09/2026 \r\n')).toBe('01/09/2026');
    expect(cleanUkDateInput('1/9/2026')).toBe('01/09/2026');
    expect(cleanUkDateInput('2026-09-01')).toBe('01/09/2026');
    expect(cleanUkDateInput('01092026')).toBe('01/09/2026');
    expect(cleanUkDateInput('')).toBe('');
    expect(cleanUkDateInput(null)).toBe('');
  });

  it('sanitizes pasted currency inputs, automatically removing £ symbols, commas, and whitespace', () => {
    expect(cleanCurrencyInput('£123.22')).toBe('123.22');
    expect(cleanCurrencyInput('£ 1,234.56')).toBe('1234.56');
    expect(cleanCurrencyInput('£123')).toBe('123');
    expect(cleanCurrencyInput('£123.22\r\n')).toBe('123.22');
    expect(cleanCurrencyInput('123.')).toBe('123.');
    expect(cleanCurrencyInput('123.4')).toBe('123.4');
    expect(cleanCurrencyInput('123.456')).toBe('123.45');
    expect(cleanCurrencyInput('.')).toBe('0.');
    expect(cleanCurrencyInput('.5')).toBe('0.5');
    expect(cleanCurrencyInput('abc')).toBe('');
    expect(cleanCurrencyInput('')).toBe('');
    expect(cleanCurrencyInput(null)).toBe('');

    // When allowNegative is false (default)
    expect(cleanCurrencyInput('-£123.22')).toBe('123.22');

    // When allowNegative is true
    expect(cleanCurrencyInput('-£50.25', { allowNegative: true })).toBe('-50.25');
    expect(cleanCurrencyInput('(£50.25)', { allowNegative: true })).toBe('-50.25');
    expect(cleanCurrencyInput('-', { allowNegative: true })).toBe('-');
  });

  it('converts UK DD/MM/YYYY to ISO and rejects invalid calendar dates', () => {
    expect(ukToIso('23/11/2026')).toBe('2026-11-23');
    expect(isoToUk('2026-11-23')).toBe('23/11/2026');
    expect(() => ukToIso('31/02/2026')).toThrow();
    expect(() => ukToIso('2026-11-23')).toThrow();
  });

  it('parses and formats GBP amounts cleanly', () => {
    expect(poundsInputToPence('£1,250.50')).toBe(125050);
    expect(poundsInputToPence('-101')).toBe(-10100);
    expect(penceToInputStr(20218)).toBe('202.18');
    expect(formatGBP(-10100)).toBe('-£101.00');
  });

  it('resolves effective ISO date for paid vs unpaid expenses', () => {
    expect(
      getEffectiveIsoDate({
        is_paid: 0,
        estimated_due_date: '2026-12-01',
        date_paid: null,
      })
    ).toBe('2026-12-01');

    expect(
      getEffectiveIsoDate({
        is_paid: 1,
        estimated_due_date: '2026-12-01',
        date_paid: '2026-11-23',
      })
    ).toBe('2026-11-23');
  });

  it('formats compact GBP, trip durations, countdowns, and reconciliation freshness', () => {
    expect(formatGBPCompact(205000)).toBe('£2,050');
    expect(formatGBPCompact(205050)).toBe('£2,050.50');
    expect(formatGBPCompact(-50000)).toBe('-£500');

    expect(formatTripNights('2027-07-01', '2027-07-08')).toBe('7 nights');
    expect(formatTripNights('2027-07-01', '2027-07-02')).toBe('1 night');
    expect(formatTripNights('2027-07-01', '2027-07-01')).toBe('Day trip');

    expect(formatTripCountdown('2026-12-06', '2026-12-10', '2026-11-12')).toBe('In 24 days');
    expect(formatTripCountdown('2026-11-10', '2026-11-15', '2026-11-12')).toBe('In progress');
    expect(formatTripCountdown('2026-10-01', '2026-10-08', '2026-11-12')).toBeNull();

    expect(formatReconciledStatus(null, '2026-11-12')).toEqual({
      label: 'Never reconciled',
      daysAgo: null,
      isStale: true,
    });
    expect(formatReconciledStatus('2026-11-12', '2026-11-12').isStale).toBe(false);
    expect(formatReconciledStatus('2026-10-01', '2026-11-12')).toEqual({
      label: 'Last reconciled 42 days ago',
      daysAgo: 42,
      isStale: true,
    });
  });

  it('parses expense metadata safely and shifts ISO dates with leap-year clamping', () => {
    expect(parseExpenseMetadata('{}')).toEqual({ fx: null, booking: null });
    expect(parseExpenseMetadata('not-json')).toEqual({ fx: null, booking: null });
    const parsed = parseExpenseMetadata(
      JSON.stringify({
        fx: { currency: 'EUR', foreignAmount: 850, rate: 0.85 },
        booking: { provider: 'Air', reference: 'BA7X2K' },
      })
    );
    expect(parsed.fx.currency).toBe('EUR');
    expect(formatFxBadge(parsed.fx)).toBe('€850 @ 0.85');
    expect(addDaysIsoClient('2028-02-28', 1)).toBe('2028-02-29');
    expect(addYearsClampedIsoClient('2028-02-29', 1)).toBe('2029-02-28');
  });
});
