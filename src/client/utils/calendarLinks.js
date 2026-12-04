import { addDaysIsoClient, formatGBP, isValidIso, parseExpenseMetadata } from './formatters.js';

const GOOGLE_CALENDAR_BASE = 'https://calendar.google.com/calendar/render';

function isoToCompactDate(iso) {
  return String(iso).trim().replace(/-/g, '');
}

/**
 * Builds a pre-filled Google Calendar "Add event" URL (`action=TEMPLATE`) for an all-day event.
 * Uses RFC 5545 exclusive end dates (`endIsoInclusive + 1 day`).
 */
export function buildGoogleCalendarUrl({
  title,
  startIso,
  endIsoInclusive = null,
  location = '',
  details = '',
}) {
  if (!isValidIso(startIso)) {
    return null;
  }

  const effectiveEndInclusive =
    endIsoInclusive && isValidIso(endIsoInclusive) && endIsoInclusive >= startIso
      ? endIsoInclusive
      : startIso;
  const exclusiveEndIso = addDaysIsoClient(effectiveEndInclusive, 1);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title || 'Holiday Reminder',
    dates: `${isoToCompactDate(startIso)}/${isoToCompactDate(exclusiveEndIso)}`,
  });

  if (location && location.trim()) {
    params.set('location', location.trim());
  }
  if (details && details.trim()) {
    params.set('details', details.trim());
  }

  return `${GOOGLE_CALENDAR_BASE}?${params.toString()}`;
}

/**
 * Builds a 1-click Google Calendar link for a holiday date range.
 */
export function buildHolidayGoogleCalendarUrl(holiday) {
  if (!holiday?.start_date) return null;
  const title =
    holiday.status === 'Planned' ? `${holiday.name} (Planned)` : holiday.name;

  const detailLines = [`Status: ${holiday.status}`];
  if (holiday.budget_pence != null && holiday.budget_pence > 0) {
    detailLines.push(`Target Budget: ${formatGBP(holiday.budget_pence)}`);
  }
  if (holiday.notes && holiday.notes.trim()) {
    detailLines.push('', holiday.notes.trim());
  }

  return buildGoogleCalendarUrl({
    title,
    startIso: holiday.start_date,
    endIsoInclusive: holiday.end_date,
    location: holiday.destination || '',
    details: detailLines.join('\n'),
  });
}

/**
 * Builds a 1-click Google Calendar all-day reminder link for an unpaid expense due date.
 */
export function buildExpenseGoogleCalendarUrl(expense) {
  if (!expense?.estimated_due_date) return null;
  const amountStr = formatGBP(expense.cost_pence);
  const title = `Pay ${expense.description} (${amountStr})`;

  const detailLines = [
    `Holiday: ${expense.holiday_name || 'General / Non-Holiday'}`,
    `Category: ${expense.category}`,
    `Amount: ${amountStr}`,
  ];

  const { booking } = parseExpenseMetadata(expense.metadata_json);
  if (booking?.provider) detailLines.push(`Provider: ${booking.provider}`);
  if (booking?.reference) detailLines.push(`Booking Ref: ${booking.reference}`);
  if (booking?.url) detailLines.push(`Booking Link: ${booking.url}`);
  if (expense.notes && expense.notes.trim()) {
    detailLines.push('', expense.notes.trim());
  }

  return buildGoogleCalendarUrl({
    title,
    startIso: expense.estimated_due_date,
    endIsoInclusive: expense.estimated_due_date,
    details: detailLines.join('\n'),
  });
}
