import React from 'react';

/**
 * Deterministic, accessible Tailwind palette for distinguishing holidays visually across
 * Holidays & Expenses, Projections breakdowns, and Dashboard cards (strictly CSP-safe:
 * zero inline style attributes).
 */
const HOLIDAY_COLOR_PALETTE = [
  {
    name: 'teal',
    dot: 'bg-teal-500 dark:bg-teal-400',
    pill: 'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-800/80 dark:bg-teal-950/60 dark:text-teal-300',
    leftBorder: 'border-l-teal-500 dark:border-l-teal-400',
  },
  {
    name: 'sky',
    dot: 'bg-sky-500 dark:bg-sky-400',
    pill: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/80 dark:bg-sky-950/60 dark:text-sky-300',
    leftBorder: 'border-l-sky-500 dark:border-l-sky-400',
  },
  {
    name: 'indigo',
    dot: 'bg-indigo-500 dark:bg-indigo-400',
    pill: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300',
    leftBorder: 'border-l-indigo-500 dark:border-l-indigo-400',
  },
  {
    name: 'violet',
    dot: 'bg-violet-500 dark:bg-violet-400',
    pill: 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800/80 dark:bg-violet-950/60 dark:text-violet-300',
    leftBorder: 'border-l-violet-500 dark:border-l-violet-400',
  },
  {
    name: 'rose',
    dot: 'bg-rose-500 dark:bg-rose-400',
    pill: 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/80 dark:bg-rose-950/60 dark:text-rose-300',
    leftBorder: 'border-l-rose-500 dark:border-l-rose-400',
  },
  {
    name: 'amber',
    dot: 'bg-amber-500 dark:bg-amber-400',
    pill: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300',
    leftBorder: 'border-l-amber-500 dark:border-l-amber-400',
  },
  {
    name: 'emerald',
    dot: 'bg-emerald-500 dark:bg-emerald-400',
    pill: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300',
    leftBorder: 'border-l-emerald-500 dark:border-l-emerald-400',
  },
  {
    name: 'fuchsia',
    dot: 'bg-fuchsia-500 dark:bg-fuchsia-400',
    pill: 'border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800 dark:border-fuchsia-800/80 dark:bg-fuchsia-950/60 dark:text-fuchsia-300',
    leftBorder: 'border-l-fuchsia-500 dark:border-l-fuchsia-400',
  },
  {
    name: 'cyan',
    dot: 'bg-cyan-500 dark:bg-cyan-400',
    pill: 'border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800/80 dark:bg-cyan-950/60 dark:text-cyan-300',
    leftBorder: 'border-l-cyan-500 dark:border-l-cyan-400',
  },
  {
    name: 'orange',
    dot: 'bg-orange-500 dark:bg-orange-400',
    pill: 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-800/80 dark:bg-orange-950/60 dark:text-orange-300',
    leftBorder: 'border-l-orange-500 dark:border-l-orange-400',
  },
];

const GENERAL_COLOR = {
  name: 'slate',
  dot: 'bg-slate-400 dark:bg-slate-500',
  pill: 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  leftBorder: 'border-l-slate-300 dark:border-l-slate-600',
};

/**
 * Maps a holiday ID to a consistent color token set (or neutral slate for General / Non-Holiday).
 */
export function getHolidayColor(holidayId) {
  if (holidayId === null || holidayId === undefined || holidayId === '') {
    return GENERAL_COLOR;
  }
  const num = Number(holidayId);
  if (!Number.isFinite(num)) {
    return GENERAL_COLOR;
  }
  const idx = ((Math.abs(Math.trunc(num)) % HOLIDAY_COLOR_PALETTE.length) + HOLIDAY_COLOR_PALETTE.length) % HOLIDAY_COLOR_PALETTE.length;
  return HOLIDAY_COLOR_PALETTE[idx];
}

/**
 * Compact colored dot matching a holiday's assigned palette color.
 */
export function HolidayColorDot({ holidayId, className = 'h-2.5 w-2.5' }) {
  const color = getHolidayColor(holidayId);
  return <span aria-hidden="true" className={`inline-block shrink-0 rounded-full ${color.dot} ${className}`} />;
}

/**
 * Color-coded holiday pill showing which trip (or General / Non-Holiday) an expense belongs to.
 */
export function HolidayBadge({ holidayId, name, compact = false }) {
  const color = getHolidayColor(holidayId);
  const label = name || 'General / Non-Holiday';

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-md border font-medium ${color.pill} ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      }`}
    >
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${color.dot}`} />
      <span className="truncate">{label}</span>
    </span>
  );
}
