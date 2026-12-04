import { describe, expect, it } from 'vitest';
import { buildIcsCalendar, escapeIcsText, foldIcsLine } from '../src/server/services/icsBuilder.js';

describe('RFC 5545 icsBuilder', () => {
  it('escapes commas, semicolons, backslashes, and newlines', () => {
    expect(escapeIcsText('Hotel, Flights; Notes\\Ref\nLine 2')).toBe(
      'Hotel\\, Flights\\; Notes\\\\Ref\\nLine 2'
    );
  });

  it('folds lines longer than 75 UTF-8 octets with CRLF + leading space', () => {
    const longLine = `SUMMARY:${'A'.repeat(120)}`;
    const folded = foldIcsLine(longLine);
    expect(folded).toContain('\r\n ');
    for (const part of folded.split('\r\n')) {
      expect(Buffer.byteLength(part, 'utf8')).toBeLessThanOrEqual(75);
    }
  });

  it('builds a valid CRLF VCALENDAR with exclusive DTEND for all-day events', () => {
    const ics = buildIcsCalendar({
      calName: 'Holiday Payments',
      now: new Date(Date.UTC(2026, 10, 12, 9, 30, 0)),
      events: [
        {
          uid: 'expense-1',
          startIso: '2027-05-01',
          summary: 'Pay Hotel, Balance (£750.00)',
          description: 'Holiday: Alpine Lakes\nCategory: Hotels; Deposit',
        },
        {
          uid: 'holiday-2',
          startIso: '2028-02-28',
          endIsoInclusive: '2028-02-29',
          summary: 'Leap Trip (Booked)',
          location: 'Chamonix, France',
        },
      ],
    });

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    // Ensure strictly CRLF (no bare LF)
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270501\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20270502\r\n');
    // Inclusive end 2028-02-29 (leap day) -> exclusive DTEND 2028-03-01
    expect(ics).toContain('DTSTART;VALUE=DATE:20280228\r\n');
    expect(ics).toContain('DTEND;VALUE=DATE:20280301\r\n');
    expect(ics).toContain('SUMMARY:Pay Hotel\\, Balance (£750.00)\r\n');
    expect(ics).toContain('LOCATION:Chamonix\\, France\r\n');
  });
});
