import { describe, expect, it } from 'vitest';
import {
  buildExpenseGoogleCalendarUrl,
  buildGoogleCalendarUrl,
  buildHolidayGoogleCalendarUrl,
} from '../src/client/utils/calendarLinks.js';

describe('Google Calendar URL builder', () => {
  it('builds a valid all-day TEMPLATE URL with exclusive end date across leap years', () => {
    const url = buildGoogleCalendarUrl({
      title: 'Leap Trip & Spa',
      startIso: '2028-02-28',
      endIsoInclusive: '2028-02-29',
      location: 'Chamonix, France',
      details: 'Line 1\nLine 2',
    });

    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe('Leap Trip & Spa');
    // Exclusive end date after 2028-02-29 is 2028-03-01
    expect(parsed.searchParams.get('dates')).toBe('20280228/20280301');
    expect(parsed.searchParams.get('location')).toBe('Chamonix, France');
    expect(parsed.searchParams.get('details')).toBe('Line 1\nLine 2');
  });

  it('builds a holiday Google Calendar link with destination, budget, and notes', () => {
    const url = buildHolidayGoogleCalendarUrl({
      name: '2027 Alpine Lakes',
      destination: 'Lake Bled, Slovenia',
      start_date: '2027-05-20',
      end_date: '2027-05-27',
      status: 'Booked',
      budget_pence: 250000,
      notes: 'Spring hiking trip',
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.get('text')).toBe('2027 Alpine Lakes');
    expect(parsed.searchParams.get('dates')).toBe('20270520/20270528');
    expect(parsed.searchParams.get('location')).toBe('Lake Bled, Slovenia');
    expect(parsed.searchParams.get('details')).toContain('Target Budget: £2,500.00');
    expect(parsed.searchParams.get('details')).toContain('Spring hiking trip');
  });

  it('builds an unpaid expense payment reminder link with booking ref and General fallback', () => {
    const url = buildExpenseGoogleCalendarUrl({
      description: 'Hotel remaining balance',
      category: 'Hotels',
      holiday_name: null,
      cost_pence: 75000,
      estimated_due_date: '2027-05-01',
      notes: 'Pay on arrival',
      metadata_json: JSON.stringify({
        booking: {
          provider: 'Alpine Stays',
          reference: 'BA7X2K',
          url: 'https://example.com/booking/BA7X2K',
        },
      }),
    });

    const parsed = new URL(url);
    expect(parsed.searchParams.get('text')).toBe('Pay Hotel remaining balance (£750.00)');
    expect(parsed.searchParams.get('dates')).toBe('20270501/20270502');
    const details = parsed.searchParams.get('details');
    expect(details).toContain('Holiday: General / Non-Holiday');
    expect(details).toContain('Category: Hotels');
    expect(details).toContain('Provider: Alpine Stays');
    expect(details).toContain('Booking Ref: BA7X2K');
    expect(details).toContain('Pay on arrival');
  });
});
