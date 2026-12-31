import { describe, expect, it } from 'vitest';
import { formatHashRoute, parseHashRoute } from '../src/client/hooks/useHashRoute.js';

describe('useHashRoute pure URL hash parsing & formatting', () => {
  it('parses canonical tabs and falls back to dashboard on empty or unknown hashes', () => {
    expect(parseHashRoute('')).toEqual({ tab: 'dashboard', bucket: 'all' });
    expect(parseHashRoute('#')).toEqual({ tab: 'dashboard', bucket: 'all' });
    expect(parseHashRoute('#/')).toEqual({ tab: 'dashboard', bucket: 'all' });
    expect(parseHashRoute('#/dashboard')).toEqual({ tab: 'dashboard', bucket: 'all' });
    expect(parseHashRoute('#/projections')).toEqual({ tab: 'projections', bucket: 'all' });
    expect(parseHashRoute('#/savings')).toEqual({ tab: 'savings', bucket: 'all' });
    expect(parseHashRoute('#/settings')).toEqual({ tab: 'settings', bucket: 'all' });
    expect(parseHashRoute('#/admin')).toEqual({ tab: 'admin', bucket: 'all' });
    expect(parseHashRoute('#/unknown/path')).toEqual({ tab: 'dashboard', bucket: 'all' });
    expect(parseHashRoute('#/SETTINGS/')).toEqual({ tab: 'settings', bucket: 'all' });
  });

  it('parses holiday buckets including all, general, and positive numeric IDs', () => {
    expect(parseHashRoute('#/holidays')).toEqual({ tab: 'holidays', bucket: 'all' });
    expect(parseHashRoute('#/holidays/')).toEqual({ tab: 'holidays', bucket: 'all' });
    expect(parseHashRoute('#/holidays/general')).toEqual({ tab: 'holidays', bucket: 'general' });
    expect(parseHashRoute('#/holidays/GENERAL')).toEqual({ tab: 'holidays', bucket: 'general' });
    expect(parseHashRoute('#/holidays/42')).toEqual({ tab: 'holidays', bucket: '42' });
    // Invalid bucket segments fall back cleanly to 'all'
    expect(parseHashRoute('#/holidays/0')).toEqual({ tab: 'holidays', bucket: 'all' });
    expect(parseHashRoute('#/holidays/-5')).toEqual({ tab: 'holidays', bucket: 'all' });
    expect(parseHashRoute('#/holidays/abc')).toEqual({ tab: 'holidays', bucket: 'all' });
  });

  it('formats canonical hash routes for tabs and holiday buckets', () => {
    expect(formatHashRoute('dashboard')).toBe('#/dashboard');
    expect(formatHashRoute('projections')).toBe('#/projections');
    expect(formatHashRoute('holidays', 'all')).toBe('#/holidays');
    expect(formatHashRoute('holidays', 'general')).toBe('#/holidays/general');
    expect(formatHashRoute('holidays', '7')).toBe('#/holidays/7');
    expect(formatHashRoute('holidays', 15)).toBe('#/holidays/15');
    expect(formatHashRoute('holidays', 'invalid')).toBe('#/holidays');
    expect(formatHashRoute('savings')).toBe('#/savings');
    expect(formatHashRoute('settings')).toBe('#/settings');
    expect(formatHashRoute('admin')).toBe('#/admin');
    expect(formatHashRoute('bogus')).toBe('#/dashboard');
  });

  it('round-trips formatted routes cleanly through parseHashRoute', () => {
    const cases = [
      { tab: 'dashboard', bucket: 'all' },
      { tab: 'projections', bucket: 'all' },
      { tab: 'holidays', bucket: 'all' },
      { tab: 'holidays', bucket: 'general' },
      { tab: 'holidays', bucket: '12' },
      { tab: 'savings', bucket: 'all' },
      { tab: 'settings', bucket: 'all' },
    ];
    for (const c of cases) {
      expect(parseHashRoute(formatHashRoute(c.tab, c.bucket))).toEqual(c);
    }
  });
});
