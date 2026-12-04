import { describe, expect, it } from 'vitest';
import {
  addMonths,
  formatIsoToUkDate,
  formatMonthLabel,
  isFirstOfMonthIso,
  isValidIsoDate,
  isValidMonthKey,
  monthsBetween,
  parseUkDateToIso,
  toMonthKey,
} from '../src/server/services/dateUtils.js';
import {
  formatGBP,
  penceToPounds,
  poundsToPence,
} from '../src/server/services/moneyUtils.js';

describe('dateUtils', () => {
  it('validates ISO dates strictly including leap years', () => {
    expect(isValidIsoDate('2026-11-12')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
    expect(isValidIsoDate('12/11/2026')).toBe(false);
    expect(isValidIsoDate(null)).toBe(false);
  });

  it('converts between UK DD/MM/YYYY and ISO YYYY-MM-DD', () => {
    expect(parseUkDateToIso('23/11/2026')).toBe('2026-11-23');
    expect(parseUkDateToIso('01/12/2026')).toBe('2026-12-01');
    expect(formatIsoToUkDate('2026-11-23')).toBe('23/11/2026');
    expect(() => parseUkDateToIso('2026-11-23')).toThrow();
    expect(() => parseUkDateToIso('31/02/2026')).toThrow();
  });

  it('checks 1st of month and month arithmetic', () => {
    expect(isFirstOfMonthIso('2026-12-01')).toBe(true);
    expect(isFirstOfMonthIso('2026-12-02')).toBe(false);
    expect(toMonthKey('2026-11-23')).toBe('2026-11');
    expect(isValidMonthKey('2026-12')).toBe(true);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2026-08', 60)).toBe('2031-08');
    expect(monthsBetween('2026-08', '2026-11')).toBe(3);
    expect(formatMonthLabel('2026-11')).toBe('Nov 2026');
  });
});

describe('moneyUtils', () => {
  it('converts GBP strings and numbers to exact integer pence without float drift', () => {
    expect(poundsToPence('202.18')).toBe(20218);
    expect(poundsToPence('£1,234.50')).toBe(123450);
    expect(poundsToPence('-101')).toBe(-10100);
    expect(poundsToPence('0.01')).toBe(1);
    expect(poundsToPence(4.8100000000000005)).toBe(481);
    expect(poundsToPence(3738.7799999999997)).toBe(373878);
    expect(() => poundsToPence('12.345')).toThrow();
    expect(() => poundsToPence('abc')).toThrow();
  });

  it('formats integer pence as GBP currency strings', () => {
    expect(formatGBP(397693)).toBe('£3,976.93');
    expect(formatGBP(-10100)).toBe('-£101.00');
    expect(formatGBP(0)).toBe('£0.00');
    expect(penceToPounds(20218)).toBe(202.18);
  });
});
