import React from 'react';

const HOLIDAY_STYLES = {
  Planned:
    'bg-violet-50 text-violet-800 dark:bg-violet-950/60 dark:text-violet-300',
  Booked:
    'bg-teal-50 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300',
  Completed:
    'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  Cancelled:
    'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
};

/**
 * Pill badge rendering a holiday's workflow status (`Planned`, `Booked`, `Completed`, `Cancelled`).
 */
export function HolidayStatusBadge({ status }) {
  const style =
    HOLIDAY_STYLES[status] ||
    'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}
    >
      {status}
    </span>
  );
}

/**
 * Pill badge indicating whether an expense is `Paid` or `Unpaid`.
 */
export function ExpensePaidBadge({ isPaid }) {
  return isPaid ? (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
      Paid
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
      Unpaid
    </span>
  );
}
