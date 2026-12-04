import { addDaysIso, isValidIsoDate } from './dateUtils.js';

/**
 * Escapes RFC 5545 TEXT property characters (`\`, `;`, `,`, and newlines).
 */
export function escapeIcsText(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a single iCalendar content line to at most 75 UTF-8 octets per RFC 5545 Section 3.1,
 * separating continuation lines with CRLF + single space (`\r\n `).
 */
export function foldIcsLine(line) {
  const str = String(line);
  if (Buffer.byteLength(str, 'utf8') <= 75) {
    return str;
  }

  const chunks = [];
  let current = '';
  let maxBytes = 75;

  for (const ch of str) {
    const next = current + ch;
    if (Buffer.byteLength(next, 'utf8') > maxBytes) {
      chunks.push(current);
      current = ch;
      maxBytes = 74; // Account for leading folding space on continuation lines
    } else {
      current = next;
    }
  }
  if (current) {
    chunks.push(current);
  }

  return chunks.join('\r\n ');
}

/**
 * Converts a valid ISO `YYYY-MM-DD` date string to RFC 5545 `YYYYMMDD`.
 */
export function isoToIcsDate(isoDate) {
  if (!isValidIsoDate(isoDate)) {
    throw new Error(`Invalid ISO date for ICS: "${isoDate}"`);
  }
  return isoDate.trim().replace(/-/g, '');
}

/**
 * Formats a JS `Date` as an RFC 5545 UTC `DTSTAMP` (`YYYYMMDDTHHMMSSZ`).
 */
export function formatIcsDtstamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Builds a complete RFC 5545 VCALENDAR document with CRLF line endings.
 * Each event has `{ uid, startIso, endIsoInclusive?, summary, description?, location? }`.
 * All-day `DTEND;VALUE=DATE` is automatically computed as the exclusive day after
 * `endIsoInclusive || startIso`.
 */
export function buildIcsCalendar({
  calName = 'Holiday Costs Tracker',
  events = [],
  now = new Date(),
} = {}) {
  const dtstamp = formatIcsDtstamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Holiday Costs Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
  ];

  for (const ev of events) {
    if (!ev?.startIso || !isValidIsoDate(ev.startIso)) continue;
    const inclusiveEnd =
      ev.endIsoInclusive && isValidIsoDate(ev.endIsoInclusive) && ev.endIsoInclusive >= ev.startIso
        ? ev.endIsoInclusive
        : ev.startIso;
    const exclusiveEnd = addDaysIso(inclusiveEnd, 1);

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.uid}@holiday-costs-tracker.local`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART;VALUE=DATE:${isoToIcsDate(ev.startIso)}`);
    lines.push(`DTEND;VALUE=DATE:${isoToIcsDate(exclusiveEnd)}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.summary || 'Reminder')}`);
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
