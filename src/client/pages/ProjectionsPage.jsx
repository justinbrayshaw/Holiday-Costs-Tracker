import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  formatGBP,
  formatGBPCompact,
  isoToUk,
  penceToInputStr,
  poundsInputToPence,
} from '../utils/formatters.js';
import { buildExpenseGoogleCalendarUrl } from '../utils/calendarLinks.js';
import { ExpensePaidBadge, HolidayStatusBadge } from '../components/StatusBadge.jsx';
import { HolidayBadge, HolidayColorDot } from '../components/HolidayBadge.jsx';
import BalanceChart from '../components/BalanceChart.jsx';
import { ProjectionsSkeleton } from '../components/Skeleton.jsx';
import {
  AlertTriangleIcon,
  CalendarIcon,
  CategoryPill,
  ChevronDownIcon,
  ChevronRightIcon,
  EditIcon,
  PlusIcon,
  RefreshIcon,
  SlidersIcon,
  SparklesIcon,
} from '../components/Icons.jsx';

const BASE_HORIZONS = [
  { label: '12 Months', months: 12 },
  { label: '24 Months', months: 24 },
  { label: '36 Months', months: 36 },
  { label: '5 Years (60m)', months: 60 },
];

const SIM_PRESETS = [
  { label: '+£50/mo', pence: 5000 },
  { label: '+£100/mo', pence: 10000 },
  { label: '+£250/mo', pence: 25000 },
];

const TOPUP_PRESETS = [
  { label: '+£250', pence: 25000 },
  { label: '+£500', pence: 50000 },
  { label: '+£1,000', pence: 100000 },
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function addMonthsClient(monthKey, offset) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [yStr, mStr] = monthKey.split('-');
  const totalMonths = Number(yStr) * 12 + (Number(mStr) - 1) + offset;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

function formatMonthKeyShort(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return '';
  const [yStr, mStr] = monthKey.split('-');
  const idx = Number(mStr) - 1;
  return idx >= 0 && idx < 12 ? `${SHORT_MONTHS[idx]} ${yStr}` : monthKey;
}

/**
 * Compact "When" selector for the What-If Savings Simulator supporting:
 * Now (this month), Next payment (1st of next month), or a specific Month & Year.
 */
function SimTimingPicker({
  idPrefix,
  label,
  mode,
  onChangeMode,
  customMonth,
  onChangeCustomMonth,
  customYear,
  onChangeCustomYear,
  nowMonthKey,
  nextMonthKey,
  yearOptions,
}) {
  const nowShort = formatMonthKeyShort(nowMonthKey);
  const nextShort = formatMonthKeyShort(nextMonthKey);

  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">{label}</div>
      <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
        {[
          { id: 'now', text: 'Now', title: nowShort ? `Current month (${nowShort})` : 'This month' },
          {
            id: 'next',
            text: 'Next payment',
            title: nextShort ? `Next contribution (${nextShort})` : 'Next month',
          },
          { id: 'custom', text: 'Month & year', title: 'Choose a specific month and year' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            title={opt.title}
            onClick={() => onChangeMode(opt.id)}
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
              mode === opt.id
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {opt.text}
          </button>
        ))}
      </div>

      {mode === 'custom' && (
        <div className="flex items-center gap-1.5">
          <select
            id={`${idPrefix}-month`}
            aria-label={`${label} month`}
            value={customMonth}
            onChange={(e) => onChangeCustomMonth(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {SHORT_MONTHS.map((mName, idx) => {
              const val = String(idx + 1).padStart(2, '0');
              return (
                <option key={val} value={val}>
                  {mName}
                </option>
              );
            })}
          </select>
          <select
            id={`${idPrefix}-year`}
            aria-label={`${label} year`}
            value={customYear}
            onChange={(e) => onChangeCustomYear(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 tabular-nums focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {yearOptions.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/**
 * Chronological cashflow timeline rendered when expanding the Current month row.
 * Separates settled items up to today (with a live "Today" bank balance checkpoint)
 * from upcoming unpaid bills and simulated items leading to the Month-End balance.
 */
function CurrentMonthTimelineDetails({
  row,
  cashBalanceToday,
  nextMonthLabel,
  onOpenMarkPaid,
  onOpenEditExpense,
  onOpenAddExpenseForMonth,
}) {
  const refDate = cashBalanceToday.asOfDate;
  const unpaidPriorPence = cashBalanceToday.unpaidPriorPence || 0;
  const unpaidPriorCount = cashBalanceToday.unpaidPriorCount || 0;
  const simulatedInThisMonthPence =
    (row.simulatedExtraContributionPence || 0) + (row.simulatedTopUpPence || 0);
  const simulatedPriorPence =
    (cashBalanceToday.simulatedThroughCurrentMonthPence || 0) - simulatedInThisMonthPence;

  // Starting real cash basis at the beginning of the month so settled items land exactly on cashBalanceToday.
  let runningPence = row.openingBalancePence + unpaidPriorPence - simulatedPriorPence;

  const settledEvents = [];
  if (row.baseContributionPence > 0) {
    settledEvents.push({
      key: `contrib-${row.monthKey}`,
      sortDate: `${row.monthKey}-01`,
      sortOrder: 0,
      dateUk: isoToUk(`${row.monthKey}-01`),
      kind: 'contribution',
      label: 'Monthly Contribution',
      meta: row.contributionRule
        ? `Rule: ${formatGBP(row.contributionRule.monthly_amount_pence)}/mo (from ${isoToUk(row.contributionRule.effective_from)})`
        : 'Monthly savings contribution',
      deltaPence: row.baseContributionPence,
    });
  }

  for (const adj of row.adjustments) {
    if (adj.adjustment_date <= refDate) {
      settledEvents.push({
        key: `adj-${adj.id}`,
        sortDate: adj.adjustment_date,
        sortOrder: 1,
        dateUk: isoToUk(adj.adjustment_date),
        kind: 'adjustment',
        label: adj.description,
        meta: adj.type,
        deltaPence: adj.amount_pence,
      });
    }
  }

  for (const exp of row.expenses) {
    if (exp.is_paid && exp.effective_date <= refDate) {
      settledEvents.push({
        key: `exp-${exp.id}`,
        sortDate: exp.effective_date,
        sortOrder: 2,
        dateUk: isoToUk(exp.effective_date),
        kind: 'expense',
        expense: exp,
        deltaPence: -exp.cost_pence,
      });
    }
  }

  settledEvents.sort(
    (a, b) => a.sortDate.localeCompare(b.sortDate) || a.sortOrder - b.sortOrder
  );

  const settledWithRunning = settledEvents.map((ev) => {
    runningPence += ev.deltaPence;
    return { ...ev, runningPence };
  });

  // Upcoming / remaining items after today leading to projected month-end closingBalancePence.
  const upcomingEvents = [];

  if (unpaidPriorPence > 0) {
    upcomingEvents.push({
      key: 'prior-unpaid',
      sortDate: '0000-00-00',
      sortOrder: 0,
      dateUk: 'Prior mo',
      kind: 'prior_unpaid',
      label: `Overdue unpaid bill${unpaidPriorCount === 1 ? '' : 's'} from earlier month${unpaidPriorCount === 1 ? '' : 's'}`,
      meta: 'Still in bank until marked paid',
      deltaPence: -unpaidPriorPence,
    });
  }

  for (const adj of row.adjustments) {
    if (adj.adjustment_date > refDate) {
      upcomingEvents.push({
        key: `adj-future-${adj.id}`,
        sortDate: adj.adjustment_date,
        sortOrder: 1,
        dateUk: isoToUk(adj.adjustment_date),
        kind: 'adjustment',
        label: adj.description,
        meta: adj.type,
        deltaPence: adj.amount_pence,
      });
    }
  }

  for (const exp of row.expenses) {
    if (!exp.is_paid || exp.effective_date > refDate) {
      upcomingEvents.push({
        key: `exp-upcoming-${exp.id}`,
        sortDate: exp.effective_date || `${row.monthKey}-28`,
        sortOrder: 2,
        dateUk: isoToUk(exp.effective_date),
        kind: 'expense',
        expense: exp,
        deltaPence: -exp.cost_pence,
      });
    }
  }

  if (simulatedPriorPence > 0) {
    upcomingEvents.push({
      key: 'sim-prior',
      sortDate: '9999-99-97',
      sortOrder: 3,
      dateUk: 'Simulated',
      kind: 'simulated',
      label: 'Simulated savings from earlier months',
      meta: 'Unsaved What-If preview',
      deltaPence: simulatedPriorPence,
    });
  }
  if ((row.simulatedExtraContributionPence || 0) > 0) {
    upcomingEvents.push({
      key: 'sim-extra',
      sortDate: '9999-99-98',
      sortOrder: 4,
      dateUk: 'Simulated',
      kind: 'simulated',
      label: 'Simulated extra monthly saving',
      meta: 'Unsaved What-If preview',
      deltaPence: row.simulatedExtraContributionPence,
    });
  }
  if ((row.simulatedTopUpPence || 0) > 0) {
    upcomingEvents.push({
      key: 'sim-topup',
      sortDate: '9999-99-99',
      sortOrder: 5,
      dateUk: 'Simulated',
      kind: 'simulated',
      label: 'Simulated one-off top-up',
      meta: 'Unsaved What-If preview',
      deltaPence: row.simulatedTopUpPence,
    });
  }

  upcomingEvents.sort(
    (a, b) => a.sortDate.localeCompare(b.sortDate) || a.sortOrder - b.sortOrder
  );

  let upcomingRunning = cashBalanceToday.balancePence;
  const upcomingWithRunning = upcomingEvents.map((ev) => {
    upcomingRunning += ev.deltaPence;
    return { ...ev, runningPence: upcomingRunning };
  });

  const isTodayNegative = cashBalanceToday.balancePence < 0;
  const isClosingNegative = row.closingBalancePence < 0;

  const renderExpenseRow = (ev, isUpcoming) => {
    const exp = ev.expense;
    return (
      <div
        key={ev.key}
        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-[74px] shrink-0 text-slate-400 tabular-nums dark:text-slate-500">
            {ev.dateUk}
          </span>
          <span
            aria-hidden="true"
            className={`h-2 w-2 shrink-0 rounded-full ${
              isUpcoming
                ? 'border-2 border-amber-500 bg-transparent dark:border-amber-400'
                : 'bg-teal-600 dark:bg-teal-400'
            }`}
          />
          <ExpensePaidBadge isPaid={exp.is_paid} />
          <span className="font-medium text-slate-800 dark:text-slate-100">{exp.description}</span>
          <HolidayBadge holidayId={exp.holiday_id} name={exp.holiday_name} compact />
          <CategoryPill category={exp.category} />
          {exp.holiday_status === 'Planned' && <HolidayStatusBadge status="Planned" />}
          {exp.is_overdue_pre_anchor && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              Overdue
            </span>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            {!exp.is_paid && buildExpenseGoogleCalendarUrl(exp) && (
              <a
                href={buildExpenseGoogleCalendarUrl(exp)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                title="Add payment reminder to Google Calendar"
                aria-label={`Add ${exp.description} to Google Calendar`}
                className="inline-flex items-center justify-center rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-teal-300"
              >
                <CalendarIcon className="h-3 w-3" />
              </a>
            )}
            {!exp.is_paid && onOpenMarkPaid && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMarkPaid(exp);
                }}
                className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/70 dark:text-emerald-300 dark:hover:bg-emerald-900/70"
              >
                Mark Paid
              </button>
            )}
            {onOpenEditExpense && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenEditExpense(exp);
                }}
                title="Edit expense"
                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <EditIcon className="h-3 w-3" />
                <span>Edit</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-4 tabular-nums">
            <div className="text-right">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                -{formatGBP(exp.cost_pence)}
              </span>
              {exp.estimated_cost_pence != null && (
                <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                  (Est: {formatGBP(exp.estimated_cost_pence)})
                </span>
              )}
            </div>
            <span className="hidden w-24 text-right text-slate-500 sm:inline-block dark:text-slate-400">
              {formatGBP(ev.runningPence)}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderNonExpenseRow = (ev, isUpcoming) => (
    <div key={ev.key} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="w-[74px] shrink-0 text-slate-400 tabular-nums dark:text-slate-500">
          {ev.dateUk}
        </span>
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${
            ev.kind === 'simulated'
              ? 'bg-indigo-500 dark:bg-indigo-400'
              : isUpcoming
                ? 'border-2 border-amber-500 bg-transparent dark:border-amber-400'
                : 'bg-teal-600 dark:bg-teal-400'
          }`}
        />
        {ev.kind === 'simulated' && (
          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
            Simulated
          </span>
        )}
        <span className="font-medium text-slate-800 dark:text-slate-100">{ev.label}</span>
        {ev.meta && <span className="text-slate-500 dark:text-slate-400">{ev.meta}</span>}
      </div>

      <div className="ml-auto flex items-center gap-4 tabular-nums">
        <span
          className={`font-semibold ${
            ev.deltaPence >= 0
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {ev.deltaPence >= 0 ? '+' : ''}
          {formatGBP(ev.deltaPence)}
        </span>
        <span className="hidden w-24 text-right text-slate-500 sm:inline-block dark:text-slate-400">
          {formatGBP(ev.runningPence)}
        </span>
      </div>
    </div>
  );

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
          <span>
            <strong>Opening:</strong>{' '}
            <span className="tabular-nums">{formatGBP(row.openingBalancePence)}</span>
          </span>
          <span>
            <strong>Monthly Contribution Rule:</strong>{' '}
            {row.contributionRule
              ? `${formatGBP(row.contributionRule.monthly_amount_pence)}/mo (from ${isoToUk(row.contributionRule.effective_from)})`
              : 'None active (£0.00)'}
          </span>
        </div>

        {onOpenAddExpenseForMonth && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenAddExpenseForMonth(row.monthKey);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-teal-700/40 bg-white px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:border-teal-500/40 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/50"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Expense in {row.monthLabel}</span>
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Timeline Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/90 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-800/60">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {row.monthLabel} Cashflow Timeline
          </span>
          <div className="flex items-center gap-4 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            <span>
              Opening cash:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {formatGBP(row.openingBalancePence + unpaidPriorPence - simulatedPriorPence)}
              </strong>
            </span>
            <span className="hidden w-24 text-right font-medium sm:inline-block">Running bal.</span>
          </div>
        </div>

        {/* Settled / Past Events up to Today */}
        {settledWithRunning.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {settledWithRunning.map((ev) =>
              ev.kind === 'expense'
                ? renderExpenseRow(ev, false)
                : renderNonExpenseRow(ev, false)
            )}
          </div>
        )}

        {/* Live TODAY Checkpoint Divider */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-y px-3.5 py-2.5 ${
            isTodayNegative
              ? 'border-rose-200 bg-rose-50/75 dark:border-rose-900/60 dark:bg-rose-950/40'
              : 'border-teal-200 bg-teal-50/75 dark:border-teal-900/60 dark:bg-teal-950/40'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                isTodayNegative
                  ? 'bg-rose-600 dark:bg-rose-400'
                  : 'bg-teal-600 dark:bg-teal-400'
              }`}
            />
            <span
              className={`font-bold tracking-wide uppercase ${
                isTodayNegative
                  ? 'text-rose-800 dark:text-rose-300'
                  : 'text-teal-800 dark:text-teal-300'
              }`}
            >
              Today · {isoToUk(refDate)}
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Estimated bank balance right now
            </span>
          </div>
          <div
            className={`text-sm font-bold tabular-nums ${
              isTodayNegative
                ? 'text-rose-700 dark:text-rose-300'
                : 'text-teal-900 dark:text-teal-200'
            }`}
          >
            {formatGBP(cashBalanceToday.balancePence)}
          </div>
        </div>

        {/* Upcoming / Unpaid Items in Current Month */}
        {upcomingWithRunning.length > 0 ? (
          <>
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {upcomingWithRunning.map((ev) =>
                ev.kind === 'expense'
                  ? renderExpenseRow(ev, true)
                  : renderNonExpenseRow(ev, true)
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-3.5 py-2 tabular-nums dark:border-slate-800 dark:bg-slate-800/60">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                Projected Month-End ({row.monthLabel})
                {nextMonthLabel ? ` → carries into ${nextMonthLabel}` : ''}
              </span>
              <span
                className={`text-sm font-bold ${
                  isClosingNegative
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {formatGBP(row.closingBalancePence)}
              </span>
            </div>
          </>
        ) : (
          <div className="px-3.5 py-2.5 text-center text-slate-500 dark:text-slate-400">
            No remaining unpaid items scheduled for {row.monthLabel} — Month-End stays{' '}
            <strong className="text-slate-800 tabular-nums dark:text-slate-200">
              {formatGBP(row.closingBalancePence)}
            </strong>
            .
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Shared expandable detail breakdown rendered inside both the mobile card list
 * and desktop table rows for a single projection month.
 */
function MonthBreakdownDetails({
  row,
  onOpenMarkPaid,
  onOpenEditExpense,
  onOpenAddExpenseForMonth,
}) {
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-400">
          <span>
            <strong>Opening:</strong> {formatGBP(row.openingBalancePence)}
          </span>
          <span>
            <strong>Monthly Contribution Rule:</strong>{' '}
            {row.contributionRule
              ? `${formatGBP(row.contributionRule.monthly_amount_pence)}/mo (from ${isoToUk(row.contributionRule.effective_from)})`
              : 'None active (£0.00)'}
          </span>
          {row.simulatedExtraContributionPence > 0 && (
            <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-medium text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
              +{formatGBP(row.simulatedExtraContributionPence)}/mo simulated
            </span>
          )}
          {row.simulatedTopUpPence > 0 && (
            <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-medium text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
              +{formatGBP(row.simulatedTopUpPence)} one-off simulated
            </span>
          )}
          {(row.projectedInterestPence || 0) > 0 && (
            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-800 tabular-nums dark:bg-emerald-950/70 dark:text-emerald-300">
              +{formatGBP(row.projectedInterestPence)} Est. interest
            </span>
          )}
        </div>

        {onOpenAddExpenseForMonth && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenAddExpenseForMonth(row.monthKey);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-teal-700/40 bg-white px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:border-teal-500/40 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/50"
          >
            <PlusIcon className="h-3.5 w-3.5" />
            <span>Add Expense in {row.monthLabel}</span>
          </button>
        )}
      </div>

      {row.adjustments.length > 0 && (
        <div>
          <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
            One-Off Adjustments ({row.adjustments.length})
          </div>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {row.adjustments.map((adj) => (
              <div key={adj.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div>
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {adj.description}
                  </span>
                  <span className="ml-2 text-slate-500 dark:text-slate-400">
                    {adj.type} · {isoToUk(adj.adjustment_date)}
                  </span>
                </div>
                <div
                  className={`shrink-0 font-semibold tabular-nums ${
                    adj.amount_pence >= 0
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  {adj.amount_pence >= 0 ? '+' : ''}
                  {formatGBP(adj.amount_pence)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {row.expenses.length > 0 && (
        <div>
          <div className="mb-1 font-semibold text-slate-700 dark:text-slate-300">
            Expenses in {row.monthLabel} ({row.expenses.length})
          </div>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {row.expenses.map((exp) => (
              <div
                key={exp.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <ExpensePaidBadge isPaid={exp.is_paid} />
                  <span className="font-medium text-slate-800 dark:text-slate-100">
                    {exp.description}
                  </span>
                  <HolidayBadge holidayId={exp.holiday_id} name={exp.holiday_name} compact />
                  <CategoryPill category={exp.category} />
                  {exp.holiday_status === 'Planned' && <HolidayStatusBadge status="Planned" />}
                  {exp.is_overdue_pre_anchor && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      Overdue
                    </span>
                  )}
                  <span className="text-slate-400 tabular-nums dark:text-slate-500">
                    Effective: {isoToUk(exp.effective_date)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="text-right tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      -{formatGBP(exp.cost_pence)}
                    </span>
                    {exp.estimated_cost_pence != null && (
                      <span className="ml-1.5 text-slate-400 dark:text-slate-500">
                        (Est: {formatGBP(exp.estimated_cost_pence)})
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {!exp.is_paid && buildExpenseGoogleCalendarUrl(exp) && (
                      <a
                        href={buildExpenseGoogleCalendarUrl(exp)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title="Add payment reminder to Google Calendar"
                        aria-label={`Add ${exp.description} to Google Calendar`}
                        className="inline-flex items-center justify-center rounded border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-teal-300"
                      >
                        <CalendarIcon className="h-3 w-3" />
                      </a>
                    )}
                    {!exp.is_paid && onOpenMarkPaid && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenMarkPaid(exp);
                        }}
                        className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/70 dark:text-emerald-300 dark:hover:bg-emerald-900/70"
                      >
                        Mark Paid
                      </button>
                    )}
                    {onOpenEditExpense && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenEditExpense(exp);
                        }}
                        title="Edit expense"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <EditIcon className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {row.adjustments.length === 0 && row.expenses.length === 0 && (
        <div className="text-slate-500 dark:text-slate-400">
          No expenses or adjustments scheduled for this month.
        </div>
      )}
    </div>
  );
}

/**
 * Groups sequential projection rows by calendar year (`YYYY`) with annual totals.
 */
function groupRowsByYear(rows) {
  const groups = [];
  let current = null;
  for (const row of rows) {
    const year = row.monthKey.slice(0, 4);
    if (!current || current.year !== year) {
      current = {
        year,
        rows: [],
        totalContributionsPence: 0,
        totalAdjustmentsPence: 0,
        totalExpensesPence: 0,
        openingBalancePence: row.openingBalancePence,
        closingBalancePence: row.closingBalancePence,
      };
      groups.push(current);
    }
    current.rows.push(row);
    current.totalContributionsPence += row.contributionPence;
    current.totalAdjustmentsPence += row.adjustmentsPence;
    current.totalExpensesPence += row.expensesPence;
    current.closingBalancePence = row.closingBalancePence;
  }
  return groups;
}

/**
 * Multi-year month-by-month savings projection ledger with horizon selector,
 * Planned trip what-if toggles + price tags, What-If Savings Simulator,
 * interactive chart, collapsible past months, year dividers, sticky header,
 * and inline expense actions.
 */
export default function ProjectionsPage({
  defaultHorizonMonths = null,
  plannedIds,
  onTogglePlannedId,
  onSetAllPlanned,
  focusMonthKey = null,
  onClearFocusMonth = null,
  onOpenMarkPaid = null,
  onOpenEditExpense = null,
  onOpenAddExpenseForMonth = null,
  refreshKey,
}) {
  const [horizonMonths, setHorizonMonths] = useState(defaultHorizonMonths ?? null);
  const userSelectedHorizon = useRef(false);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [expandedMonth, setExpandedMonth] = useState(null);
  const [showPastMonths, setShowPastMonths] = useState(false);

  // What-If Savings Simulator & AER preview state (non-persistent)
  const [simOpen, setSimOpen] = useState(false);
  const [extraMonthlyPence, setExtraMonthlyPence] = useState(0);
  const [oneOffTopUpPence, setOneOffTopUpPence] = useState(0);
  const [extraMonthlyInput, setExtraMonthlyInput] = useState('');
  const [oneOffTopUpInput, setOneOffTopUpInput] = useState('');
  const [extraTimingMode, setExtraTimingMode] = useState('now'); // 'now' | 'next' | 'custom'
  const [extraCustomMonth, setExtraCustomMonth] = useState('01');
  const [extraCustomYear, setExtraCustomYear] = useState(() => String(new Date().getFullYear()));
  const [topUpTimingMode, setTopUpTimingMode] = useState('now'); // 'now' | 'next' | 'custom'
  const [topUpCustomMonth, setTopUpCustomMonth] = useState('01');
  const [topUpCustomYear, setTopUpCustomYear] = useState(() => String(new Date().getFullYear()));
  const [includeInterest, setIncludeInterest] = useState(true);

  const mobileRowRefs = useRef(new Map());
  const desktopRowRefs = useRef(new Map());
  const pendingScrollMonth = useRef(null);

  // Sync with the saved Settings default horizon until the user manually clicks a pill.
  useEffect(() => {
    if (defaultHorizonMonths != null && !userSelectedHorizon.current) {
      setHorizonMonths(defaultHorizonMonths);
    }
  }, [defaultHorizonMonths]);

  const baseSimMonthKey = useMemo(() => {
    if (!data?.projection) return null;
    const { anchorMonth, referenceMonth } = data.projection;
    return referenceMonth > anchorMonth ? referenceMonth : anchorMonth;
  }, [data]);

  const nextPaymentMonthKey = useMemo(
    () => (baseSimMonthKey ? addMonthsClient(baseSimMonthKey, 1) : null),
    [baseSimMonthKey]
  );

  const resolvedExtraStartMonth = useMemo(() => {
    if (extraMonthlyPence <= 0 || extraTimingMode === 'now') return null;
    if (extraTimingMode === 'next') return nextPaymentMonthKey;
    return `${extraCustomYear}-${extraCustomMonth}`;
  }, [extraMonthlyPence, extraTimingMode, nextPaymentMonthKey, extraCustomYear, extraCustomMonth]);

  const resolvedTopUpMonth = useMemo(() => {
    if (oneOffTopUpPence <= 0 || topUpTimingMode === 'now') return null;
    if (topUpTimingMode === 'next') return nextPaymentMonthKey;
    return `${topUpCustomYear}-${topUpCustomMonth}`;
  }, [oneOffTopUpPence, topUpTimingMode, nextPaymentMonthKey, topUpCustomYear, topUpCustomMonth]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    api
      .getProjections({
        horizonMonths,
        plannedIds,
        extraMonthlyPence,
        oneOffTopUpPence,
        extraMonthlyStartMonth: resolvedExtraStartMonth,
        oneOffTopUpMonth: resolvedTopUpMonth,
        includeInterest,
        signal: controller.signal,
      })
      .then((res) => {
        setData(res);
        if (horizonMonths == null && res.settings?.default_horizon_months) {
          setHorizonMonths(res.settings.default_horizon_months);
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [
    horizonMonths,
    plannedIds,
    extraMonthlyPence,
    oneOffTopUpPence,
    resolvedExtraStartMonth,
    resolvedTopUpMonth,
    includeInterest,
    refreshKey,
  ]);

  const savedDefault = data?.settings?.default_horizon_months ?? defaultHorizonMonths;
  const horizonOptions = useMemo(() => {
    if (!savedDefault || BASE_HORIZONS.some((h) => h.months === savedDefault)) {
      return BASE_HORIZONS;
    }
    return [...BASE_HORIZONS, { label: `Default (${savedDefault}m)`, months: savedDefault }].sort(
      (a, b) => a.months - b.months
    );
  }, [savedDefault]);

  const jumpToMonth = useCallback(
    (monthKey) => {
      if (!monthKey || !data?.projection) return;
      const isPast =
        !data.projection.isAnchorInFuture && monthKey < data.projection.referenceMonth;
      if (isPast) {
        setShowPastMonths(true);
      }
      setExpandedMonth(monthKey);
      pendingScrollMonth.current = monthKey;
    },
    [data]
  );

  // Consume external drill-down focus month (e.g. from Dashboard KPI click).
  useEffect(() => {
    if (!focusMonthKey || !data?.projection) return;
    jumpToMonth(focusMonthKey);
    onClearFocusMonth?.();
  }, [focusMonthKey, data, jumpToMonth, onClearFocusMonth]);

  // Perform smooth scroll after render ensures the row is mounted (e.g. after expanding past months).
  useEffect(() => {
    const targetKey = pendingScrollMonth.current;
    if (!targetKey) return;
    pendingScrollMonth.current = null;
    requestAnimationFrame(() => {
      const desktopEl = desktopRowRefs.current.get(targetKey);
      const mobileEl = mobileRowRefs.current.get(targetKey);
      const el =
        desktopEl && desktopEl.offsetParent !== null
          ? desktopEl
          : mobileEl && mobileEl.offsetParent !== null
            ? mobileEl
            : desktopEl || mobileEl;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }, [expandedMonth, showPastMonths, data]);

  const { pastMonths, yearGroups } = useMemo(() => {
    const allMonths = data?.projection?.months || [];
    const isAnchorInFuture = data?.projection?.isAnchorInFuture;
    const refMonth = data?.projection?.referenceMonth;
    const past = isAnchorInFuture
      ? []
      : allMonths.filter((m) => m.monthKey < refMonth);
    const currentAndFuture = isAnchorInFuture
      ? allMonths
      : allMonths.filter((m) => m.monthKey >= refMonth);
    const shown = showPastMonths ? allMonths : currentAndFuture;
    return {
      pastMonths: past,
      yearGroups: groupRowsByYear(shown),
    };
  }, [data, showPastMonths]);

  const applyExtraMonthlyInput = (raw) => {
    const cleaned = cleanCurrencyInput(raw);
    setExtraMonthlyInput(cleaned);
    if (!cleaned) {
      setExtraMonthlyPence(0);
      return;
    }
    try {
      const pence = poundsInputToPence(cleaned);
      if (pence >= 0 && pence <= 100_000_000) {
        setExtraMonthlyPence(pence);
      }
    } catch {
      // Wait until user finishes typing a valid decimal
    }
  };

  const applyOneOffTopUpInput = (raw) => {
    const cleaned = cleanCurrencyInput(raw);
    setOneOffTopUpInput(cleaned);
    if (!cleaned) {
      setOneOffTopUpPence(0);
      return;
    }
    try {
      const pence = poundsInputToPence(cleaned);
      if (pence >= 0 && pence <= 100_000_000) {
        setOneOffTopUpPence(pence);
      }
    } catch {
      // Wait until user finishes typing a valid decimal
    }
  };

  const setSimExtraMonthlyPence = (pence, { resetTiming = false } = {}) => {
    setExtraMonthlyPence(pence);
    setExtraMonthlyInput(pence > 0 ? penceToInputStr(pence) : '');
    if (resetTiming) setExtraTimingMode('now');
    setSimOpen(true);
  };

  const setSimTopUpPence = (pence, { resetTiming = false } = {}) => {
    setOneOffTopUpPence(pence);
    setOneOffTopUpInput(pence > 0 ? penceToInputStr(pence) : '');
    if (resetTiming) setTopUpTimingMode('now');
    setSimOpen(true);
  };

  const handleExtraTimingModeChange = (mode) => {
    if (mode === 'custom' && extraTimingMode !== 'custom') {
      const seedKey = nextPaymentMonthKey || baseSimMonthKey;
      if (seedKey) {
        const [y, m] = seedKey.split('-');
        setExtraCustomYear(y);
        setExtraCustomMonth(m);
      }
    }
    setExtraTimingMode(mode);
  };

  const handleTopUpTimingModeChange = (mode) => {
    if (mode === 'custom' && topUpTimingMode !== 'custom') {
      const seedKey = nextPaymentMonthKey || baseSimMonthKey;
      if (seedKey) {
        const [y, m] = seedKey.split('-');
        setTopUpCustomYear(y);
        setTopUpCustomMonth(m);
      }
    }
    setTopUpTimingMode(mode);
  };

  const resetSimulation = () => {
    setExtraMonthlyPence(0);
    setOneOffTopUpPence(0);
    setExtraMonthlyInput('');
    setOneOffTopUpInput('');
    setExtraTimingMode('now');
    setTopUpTimingMode('now');
  };

  if (loading && !data) {
    return <ProjectionsSkeleton />;
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const {
    settings,
    plannedHolidays,
    holidayMilestones = [],
    projection,
    baselineRecommendation,
    currentRecommendation,
  } = data;

  const lowThreshold = settings.low_balance_warning_pence || 0;
  const activeHorizon = horizonMonths ?? settings.default_horizon_months ?? 60;
  const isSimulated = extraMonthlyPence > 0 || oneOffTopUpPence > 0;
  const currentJumpKey = projection.isAnchorInFuture
    ? projection.months[0]?.monthKey
    : projection.referenceMonth;
  const lowestJumpKey = projection.lowestOverall?.monthKey || null;

  const simYearOptions = (() => {
    const startYear = Number((baseSimMonthKey || '2026-01').slice(0, 4));
    const lastRowKey = projection.months[projection.months.length - 1]?.monthKey;
    const endYear = Math.max(startYear + 5, Number((lastRowKey || `${startYear + 5}-01`).slice(0, 4)));
    const years = [];
    for (let y = startYear; y <= endYear; y += 1) {
      years.push(y);
    }
    return years;
  })();

  const activeExtraStartLabel = formatMonthKeyShort(
    projection.simulation?.extraMonthlyStartMonth || resolvedExtraStartMonth || baseSimMonthKey
  );
  const activeTopUpMonthLabel = formatMonthKeyShort(
    projection.simulation?.oneOffTopUpMonth || resolvedTopUpMonth || baseSimMonthKey
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
            Savings projections
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Click any chart point or month row to inspect contributions, adjustments, and expenses.
          </p>
        </div>

        {/* Horizon Selector */}
        <div className="grid w-full grid-cols-2 gap-1 rounded-[9px] bg-[#eaedf2] p-0.5 sm:inline-flex sm:w-auto dark:bg-slate-800">
          {horizonOptions.map((h) => (
            <button
              key={h.months}
              type="button"
              onClick={() => {
                userSelectedHorizon.current = true;
                setHorizonMonths(h.months);
              }}
              className={`rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors ${
                activeHorizon === h.months
                  ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              {h.label}
            </button>
          ))}
        </div>
      </div>

      {/* Active Simulation Banner */}
      {isSimulated && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-3 text-xs text-indigo-950 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200">
          <div className="flex flex-wrap items-center gap-2">
            <SparklesIcon className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
            <span className="font-semibold">Simulation Active (unsaved preview):</span>
            {extraMonthlyPence > 0 && (
              <span className="rounded bg-white px-2 py-0.5 font-semibold tabular-nums dark:bg-slate-900">
                +{formatGBP(extraMonthlyPence)}/mo
                {activeExtraStartLabel ? ` from ${activeExtraStartLabel}` : ''}
              </span>
            )}
            {oneOffTopUpPence > 0 && (
              <span className="rounded bg-white px-2 py-0.5 font-semibold tabular-nums dark:bg-slate-900">
                +{formatGBP(oneOffTopUpPence)} one-off
                {activeTopUpMonthLabel ? ` in ${activeTopUpMonthLabel}` : ''}
              </span>
            )}
            {currentRecommendation && !currentRecommendation.isBelowTarget && (
              <span className="font-medium text-emerald-700 dark:text-emerald-300">
                — Clears your {formatGBPCompact(currentRecommendation.targetFloorPence)} floor!
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={resetSimulation}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-200 dark:hover:bg-indigo-900/50"
          >
            <RefreshIcon className="h-3.5 w-3.5" />
            Reset simulation
          </button>
        </div>
      )}

      {/* What-If Planned Holidays Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              What-If Planned Holidays
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Toggle individual Planned trips on or off to test affordability without editing saved
              data.
            </p>
          </div>
          {plannedHolidays.length > 0 && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onSetAllPlanned(plannedHolidays.map((h) => h.id))}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Include All
              </button>
              <button
                type="button"
                onClick={() => onSetAllPlanned([])}
                className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Exclude All
              </button>
            </div>
          )}
        </div>

        {plannedHolidays.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            No holidays currently have status <strong>Planned</strong>. Booked &amp; Completed
            holidays are always included.
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2.5">
            {plannedHolidays.map((ph) => {
              const checked = plannedIds.includes(ph.id);
              return (
                <label
                  key={ph.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                    checked
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-950 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onTogglePlannedId(ph.id)}
                    className="h-4 w-4 rounded accent-indigo-600"
                  />
                  <HolidayColorDot holidayId={ph.id} className="h-2.5 w-2.5" />
                  <span className="font-medium">{ph.name}</span>
                  <span className="text-xs font-semibold tabular-nums opacity-90">
                    · {formatGBPCompact(ph.outstandingPence ?? 0)}
                  </span>
                  <span className="text-xs tabular-nums opacity-70">
                    · {isoToUk(ph.start_date)}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        {/* Horizon Alerts */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
          <div className="flex flex-wrap gap-4">
            <div>
              <span className="text-slate-500 dark:text-slate-400">Lowest over window: </span>
              <span
                className={`font-semibold tabular-nums ${
                  (projection.lowestOverall?.closingBalancePence ?? 0) < 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : lowThreshold > 0 &&
                        (projection.lowestOverall?.closingBalancePence ?? 0) < lowThreshold
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {projection.lowestOverall
                  ? `${formatGBP(projection.lowestOverall.closingBalancePence)} (${projection.lowestOverall.monthLabel})`
                  : '—'}
              </span>
            </div>
            {projection.negativeMonths.length > 0 && (
              <div className="font-medium text-rose-700 dark:text-rose-400">
                Warning: Balance goes negative in {projection.negativeMonths.length} month(s) (first:{' '}
                {projection.negativeMonths[0].monthLabel})
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(settings.expected_aer_bps || 0) > 0 && (
              <button
                type="button"
                onClick={() => setIncludeInterest((v) => !v)}
                aria-pressed={includeInterest}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  includeInterest
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                }`}
              >
                <span>
                  {includeInterest ? 'With' : 'Without'} est. interest (
                  {((settings.expected_aer_bps || 0) / 100).toFixed(2)}% AER)
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSimOpen((v) => !v)}
              aria-expanded={simOpen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <SlidersIcon className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>What-If Savings Simulator</span>
              {simOpen ? (
                <ChevronDownIcon className="h-3.5 w-3.5" />
              ) : (
                <ChevronRightIcon className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Recommendation Callout (shown when baseline dips below buffer even if simulator is collapsed) */}
        {baselineRecommendation?.isBelowTarget && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <p>
                With current trips, balance dips{' '}
                <strong className="tabular-nums">
                  {formatGBP(baselineRecommendation.shortfallPence)}
                </strong>{' '}
                below your{' '}
                <strong className="tabular-nums">
                  {formatGBP(baselineRecommendation.targetFloorPence)}
                </strong>{' '}
                {baselineRecommendation.targetFloorPence > 0 ? 'buffer' : 'zero line'} in{' '}
                <strong>{baselineRecommendation.lowestMonth?.monthLabel}</strong>. Saving an extra{' '}
                <strong className="tabular-nums">
                  {formatGBP(baselineRecommendation.requiredExtraMonthlyPence)}/mo
                </strong>{' '}
                (or a{' '}
                <strong className="tabular-nums">
                  {formatGBP(baselineRecommendation.requiredOneOffTopUpPence)}
                </strong>{' '}
                top-up) keeps you above{' '}
                {baselineRecommendation.targetFloorPence > 0 ? 'buffer' : '£0'}.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setSimExtraMonthlyPence(baselineRecommendation.requiredExtraMonthlyPence, {
                    resetTiming: true,
                  })
                }
                className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                Try +{formatGBPCompact(baselineRecommendation.requiredExtraMonthlyPence)}/mo
              </button>
              <button
                type="button"
                onClick={() =>
                  setSimTopUpPence(baselineRecommendation.requiredOneOffTopUpPence, {
                    resetTiming: true,
                  })
                }
                className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
              >
                Try +{formatGBPCompact(baselineRecommendation.requiredOneOffTopUpPence)} top-up
              </button>
            </div>
          </div>
        )}

        {/* Collapsible What-If Savings Simulator Controls */}
        {simOpen && (
          <div className="mt-3 space-y-3 rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-3.5 dark:border-indigo-900/60 dark:bg-indigo-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                Simulate Extra Savings (does not modify saved rules)
              </div>
              {isSimulated && (
                <button
                  type="button"
                  onClick={resetSimulation}
                  className="text-xs font-medium text-indigo-700 hover:underline dark:text-indigo-300"
                >
                  Reset to £0
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Extra Monthly Savings Card */}
              <div className="space-y-2.5 rounded-lg border border-indigo-200/70 bg-white/80 p-3 dark:border-indigo-900/50 dark:bg-slate-900/70">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      Extra Monthly Savings
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SIM_PRESETS.map((preset) => (
                        <button
                          key={preset.pence}
                          type="button"
                          onClick={() => setSimExtraMonthlyPence(preset.pence)}
                          className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                            extraMonthlyPence === preset.pence
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="w-28">
                    <label
                      htmlFor="sim-extra-monthly"
                      className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Amount (£/mo)
                    </label>
                    <input
                      id="sim-extra-monthly"
                      type="text"
                      inputMode="decimal"
                      value={extraMonthlyInput}
                      onChange={(e) => applyExtraMonthlyInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 tabular-nums focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <SimTimingPicker
                  idPrefix="sim-extra-start"
                  label="Starts"
                  mode={extraTimingMode}
                  onChangeMode={handleExtraTimingModeChange}
                  customMonth={extraCustomMonth}
                  onChangeCustomMonth={setExtraCustomMonth}
                  customYear={extraCustomYear}
                  onChangeCustomYear={setExtraCustomYear}
                  nowMonthKey={baseSimMonthKey}
                  nextMonthKey={nextPaymentMonthKey}
                  yearOptions={simYearOptions}
                />
              </div>

              {/* One-Off Top-Up Card */}
              <div className="space-y-2.5 rounded-lg border border-indigo-200/70 bg-white/80 p-3 dark:border-indigo-900/50 dark:bg-slate-900/70">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      One-Off Top-Up
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {TOPUP_PRESETS.map((preset) => (
                        <button
                          key={preset.pence}
                          type="button"
                          onClick={() => setSimTopUpPence(preset.pence)}
                          className={`rounded-md border px-2 py-1 text-xs font-medium transition ${
                            oneOffTopUpPence === preset.pence
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="w-28">
                    <label
                      htmlFor="sim-one-off"
                      className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Amount (£)
                    </label>
                    <input
                      id="sim-one-off"
                      type="text"
                      inputMode="decimal"
                      value={oneOffTopUpInput}
                      onChange={(e) => applyOneOffTopUpInput(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 tabular-nums focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <SimTimingPicker
                  idPrefix="sim-topup-when"
                  label="Applied in"
                  mode={topUpTimingMode}
                  onChangeMode={handleTopUpTimingModeChange}
                  customMonth={topUpCustomMonth}
                  onChangeCustomMonth={setTopUpCustomMonth}
                  customYear={topUpCustomYear}
                  onChangeCustomYear={setTopUpCustomYear}
                  nowMonthKey={baseSimMonthKey}
                  nextMonthKey={nextPaymentMonthKey}
                  yearOptions={simYearOptions}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Balance Trend Chart */}
      <BalanceChart
        months={projection.months}
        lowThresholdPence={lowThreshold}
        lowestMonthKey={projection.lowestOverall?.monthKey}
        holidayMarkers={holidayMilestones}
        onSelectMonth={jumpToMonth}
      />

      {/* Ledger Toolbar: Collapsible Past Months & Quick Jumps */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {pastMonths.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPastMonths((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {showPastMonths ? (
                <ChevronDownIcon className="h-3.5 w-3.5" />
              ) : (
                <ChevronRightIcon className="h-3.5 w-3.5" />
              )}
              <span>
                {showPastMonths ? 'Hide' : 'Show'} {pastMonths.length} past month
                {pastMonths.length === 1 ? '' : 's'} (from {isoToUk(settings.starting_balance_date)}
                )
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {currentJumpKey && (
            <button
              type="button"
              onClick={() => jumpToMonth(currentJumpKey)}
              className="rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-900/60 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-950"
            >
              Jump to Current
            </button>
          )}
          {lowestJumpKey && (
            <button
              type="button"
              onClick={() => jumpToMonth(lowestJumpKey)}
              className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950"
            >
              Jump to Lowest ({projection.lowestOverall.monthLabel})
            </button>
          )}
        </div>
      </div>

      {/* Monthly Ledger: Mobile Cards + Desktop Table with Year Dividers & Sticky Header */}
      <div className="rounded-xl border border-hairline bg-white dark:border-slate-800 dark:bg-[#121820]">
        {/* Mobile Ledger */}
        <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
          {yearGroups.map((group) => {
            const yearNet = group.closingBalancePence - group.openingBalancePence;
            return (
              <React.Fragment key={`m-year-${group.year}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/90 px-4 py-2 text-xs dark:bg-slate-800/80">
                  <span className="font-bold text-slate-800 dark:text-slate-100">{group.year}</span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      +{formatGBPCompact(group.totalContributionsPence)}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">
                      -{formatGBPCompact(group.totalExpensesPence)}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      ({yearNet >= 0 ? '+' : ''}
                      {formatGBPCompact(yearNet)})
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      End: {formatGBPCompact(group.closingBalancePence)}
                    </span>
                  </div>
                </div>

                {group.rows.map((row) => {
                  const isCurrent =
                    !projection.isAnchorInFuture && row.monthKey === projection.referenceMonth;
                  const currentCashToday =
                    isCurrent && projection.cashBalanceToday ? projection.cashBalanceToday : null;
                  const hasTodayDiff =
                    currentCashToday !== null &&
                    currentCashToday.balancePence !== row.closingBalancePence;
                  const isExpanded = expandedMonth === row.monthKey;
                  const isNegative = row.closingBalancePence < 0;
                  const isLow = !isNegative && row.closingBalancePence < lowThreshold;
                  const paidPence = row.paidExpensesPence ?? 0;
                  const unpaidPence = row.unpaidExpensesPence ?? 0;

                  return (
                    <div
                      key={row.monthKey}
                      ref={(el) => {
                        if (el) mobileRowRefs.current.set(row.monthKey, el);
                        else mobileRowRefs.current.delete(row.monthKey);
                      }}
                      className={
                        isNegative
                          ? 'bg-rose-50/50 dark:bg-rose-950/25'
                          : isCurrent
                            ? 'bg-teal-50/50 dark:bg-teal-950/25'
                            : ''
                      }
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedMonth(isExpanded ? null : row.monthKey)}
                        className="w-full px-4 py-3 text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 pt-0.5">
                            <span className="text-slate-400 dark:text-slate-500">
                              {isExpanded ? (
                                <ChevronDownIcon className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRightIcon className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {row.monthLabel}
                            </span>
                            {isCurrent && (
                              <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                                Current
                              </span>
                            )}
                          </div>
                          {currentCashToday && hasTodayDiff ? (
                            <div className="flex flex-col items-end gap-0.5 tabular-nums">
                              <span
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-bold ${
                                  currentCashToday.balancePence < 0
                                    ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300'
                                    : 'border-teal-200 bg-teal-50 text-teal-900 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-200'
                                }`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    currentCashToday.balancePence < 0
                                      ? 'bg-rose-600 dark:bg-rose-400'
                                      : 'bg-teal-600 dark:bg-teal-400'
                                  }`}
                                />
                                <span className="font-medium opacity-80">Today</span>
                                <span>{formatGBP(currentCashToday.balancePence)}</span>
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
                                End{' '}
                                <strong
                                  className={
                                    isNegative
                                      ? 'text-rose-700 dark:text-rose-400'
                                      : isLow
                                        ? 'text-amber-800 dark:text-amber-300'
                                        : 'text-slate-900 dark:text-slate-100'
                                  }
                                >
                                  {formatGBP(row.closingBalancePence)}
                                </strong>
                              </span>
                            </div>
                          ) : (
                            <div className="text-right tabular-nums">
                              <span
                                className={`text-base font-bold ${
                                  isNegative
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : isLow
                                      ? 'text-amber-800 dark:text-amber-300'
                                      : 'text-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {formatGBP(row.closingBalancePence)}
                              </span>
                              {currentCashToday && (
                                <div className="text-[11px] font-medium text-teal-700 dark:text-teal-400">
                                  Matches bank today
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 pl-5 text-xs text-slate-600 tabular-nums dark:text-slate-400">
                          {row.contributionPence > 0 && (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              +{formatGBP(row.contributionPence)} saved
                            </span>
                          )}
                          {row.adjustmentsPence !== 0 && (
                            <span
                              className={
                                row.adjustmentsPence > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }
                            >
                              {row.adjustmentsPence > 0 ? '+' : ''}
                              {formatGBP(row.adjustmentsPence)} adj
                            </span>
                          )}
                          {(row.projectedInterestPence || 0) > 0 && (
                            <span className="text-emerald-700 dark:text-emerald-400">
                              +{formatGBP(row.projectedInterestPence)} est. int
                            </span>
                          )}
                          {row.expensesPence > 0 && (
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              -{formatGBP(row.expensesPence)}{' '}
                              {isCurrent && unpaidPence > 0 && paidPence > 0
                                ? `(${formatGBPCompact(unpaidPence)} unpaid)`
                                : isCurrent && unpaidPence > 0
                                  ? 'unpaid'
                                  : isCurrent && paidPence > 0
                                    ? 'paid'
                                    : 'due'}
                            </span>
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
                          {currentCashToday ? (
                            <CurrentMonthTimelineDetails
                              row={row}
                              cashBalanceToday={currentCashToday}
                              nextMonthLabel={projection.nextMonth?.monthLabel || null}
                              onOpenMarkPaid={onOpenMarkPaid}
                              onOpenEditExpense={onOpenEditExpense}
                              onOpenAddExpenseForMonth={onOpenAddExpenseForMonth}
                            />
                          ) : (
                            <MonthBreakdownDetails
                              row={row}
                              onOpenMarkPaid={onOpenMarkPaid}
                              onOpenEditExpense={onOpenEditExpense}
                              onOpenAddExpenseForMonth={onOpenAddExpenseForMonth}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
        </div>

        {/* Desktop Ledger with Sticky Header */}
        <div className="hidden md:block">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-[57px] z-20 border-b border-hairline bg-surface-subtle/95 text-[13px] font-semibold text-slate-600 backdrop-blur-xs lg:top-0 dark:border-slate-800 dark:bg-[#121820]/95 dark:text-slate-400">
              <tr>
                <th className="rounded-tl-xl px-5 py-3">Month</th>
                <th className="px-4 py-3 text-right">Opening</th>
                <th className="px-4 py-3 text-right">Contribution</th>
                <th className="px-4 py-3 text-right">Adjustments</th>
                <th className="px-4 py-3 text-right">Expenses Due</th>
                <th className="rounded-tr-xl px-5 py-3 text-right">Closing Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {yearGroups.map((group) => {
                const yearNet = group.closingBalancePence - group.openingBalancePence;
                return (
                  <React.Fragment key={`d-year-${group.year}`}>
                    <tr className="bg-slate-100/85 text-xs dark:bg-slate-800/75">
                      <td
                        colSpan={2}
                        className="px-5 py-2 font-bold tracking-wide text-slate-800 dark:text-slate-100"
                      >
                        {group.year}{' '}
                        <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400">
                          ({group.rows.length} mo)
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                        +{formatGBPCompact(group.totalContributionsPence)}
                      </td>
                      <td className="px-4 py-2 text-right font-medium text-slate-600 tabular-nums dark:text-slate-300">
                        Net: {yearNet >= 0 ? '+' : ''}
                        {formatGBPCompact(yearNet)}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                        -{formatGBPCompact(group.totalExpensesPence)}
                      </td>
                      <td className="px-5 py-2 text-right font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatGBP(group.closingBalancePence)}
                      </td>
                    </tr>

                    {group.rows.map((row) => {
                      const isCurrent =
                        !projection.isAnchorInFuture && row.monthKey === projection.referenceMonth;
                      const currentCashToday =
                        isCurrent && projection.cashBalanceToday
                          ? projection.cashBalanceToday
                          : null;
                      const hasTodayDiff =
                        currentCashToday !== null &&
                        currentCashToday.balancePence !== row.closingBalancePence;
                      const isExpanded = expandedMonth === row.monthKey;
                      const isNegative = row.closingBalancePence < 0;
                      const isLow = !isNegative && row.closingBalancePence < lowThreshold;
                      const hasActivity = row.expenses.length > 0 || row.adjustments.length > 0;
                      const paidPence = row.paidExpensesPence ?? 0;
                      const unpaidPence = row.unpaidExpensesPence ?? 0;
                      const currentExpenseSublabel =
                        isCurrent && paidPence > 0 && unpaidPence > 0
                          ? `${formatGBPCompact(paidPence)} paid · ${formatGBPCompact(unpaidPence)} unpaid`
                          : isCurrent && unpaidPence > 0
                            ? `${formatGBPCompact(unpaidPence)} unpaid`
                            : isCurrent && paidPence > 0
                              ? 'All paid'
                              : '';
                      const toggleRow = () => setExpandedMonth(isExpanded ? null : row.monthKey);

                      return (
                        <React.Fragment key={row.monthKey}>
                          <tr
                            ref={(el) => {
                              if (el) desktopRowRefs.current.set(row.monthKey, el);
                              else desktopRowRefs.current.delete(row.monthKey);
                            }}
                            role="button"
                            tabIndex={0}
                            aria-expanded={isExpanded}
                            onClick={toggleRow}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleRow();
                              }
                            }}
                            className={`cursor-pointer transition focus:outline-none ${
                              isNegative
                                ? 'bg-rose-50/60 hover:bg-rose-50 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                                : isCurrent
                                  ? 'bg-teal-50/60 hover:bg-teal-50 dark:bg-teal-950/25 dark:hover:bg-teal-950/40'
                                  : 'hover:bg-slate-50 focus:bg-slate-50 dark:hover:bg-slate-800/50 dark:focus:bg-slate-800/50'
                            }`}
                          >
                            <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                              <div className="flex items-center gap-2">
                                <span className="text-slate-400 dark:text-slate-500">
                                  {isExpanded ? (
                                    <ChevronDownIcon className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRightIcon className="h-3.5 w-3.5" />
                                  )}
                                </span>
                                <span>{row.monthLabel}</span>
                                {isCurrent && (
                                  <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                                    Current
                                  </span>
                                )}
                                {hasActivity && (
                                  <span className="text-xs font-normal text-slate-400 dark:text-slate-500">
                                    ({row.expenses.length + row.adjustments.length})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right text-slate-600 tabular-nums dark:text-slate-400">
                              {formatGBP(row.openingBalancePence)}
                            </td>
                            <td className="px-4 py-3 text-right text-emerald-700 tabular-nums dark:text-emerald-400">
                              {row.contributionPence > 0
                                ? `+${formatGBP(row.contributionPence)}`
                                : '—'}
                            </td>
                            <td
                              className={`px-4 py-3 text-right tabular-nums ${
                                row.adjustmentsPence > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : row.adjustmentsPence < 0
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-slate-400 dark:text-slate-600'
                              }`}
                            >
                              <div>
                                {row.adjustmentsPence !== 0
                                  ? `${row.adjustmentsPence > 0 ? '+' : ''}${formatGBP(row.adjustmentsPence)}`
                                  : (row.projectedInterestPence || 0) > 0
                                    ? ''
                                    : '—'}
                              </div>
                              {(row.projectedInterestPence || 0) > 0 && (
                                <div className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                                  +{formatGBP(row.projectedInterestPence)} est. int
                                </div>
                              )}
                            </td>
                            <td
                              className={`px-4 py-3 text-right tabular-nums ${
                                row.expensesPence > 0
                                  ? 'font-medium text-slate-900 dark:text-slate-100'
                                  : 'text-slate-400 dark:text-slate-600'
                              }`}
                            >
                              <div>
                                {row.expensesPence > 0 ? `-${formatGBP(row.expensesPence)}` : '—'}
                              </div>
                              {currentExpenseSublabel && (
                                <div
                                  className={`mt-0.5 text-[11px] font-medium ${
                                    unpaidPence > 0
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-teal-700 dark:text-teal-400'
                                  }`}
                                >
                                  {currentExpenseSublabel}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right tabular-nums">
                              {currentCashToday && hasTodayDiff ? (
                                <div className="inline-flex flex-col items-end gap-1">
                                  <div
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs ${
                                      currentCashToday.balancePence < 0
                                        ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300'
                                        : 'border-teal-200 bg-teal-50/90 text-teal-900 dark:border-teal-800/70 dark:bg-teal-950/60 dark:text-teal-200'
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        currentCashToday.balancePence < 0
                                          ? 'bg-rose-600 dark:bg-rose-400'
                                          : 'bg-teal-600 dark:bg-teal-400'
                                      }`}
                                    />
                                    <span className="font-medium opacity-80">Today</span>
                                    <span className="font-bold">
                                      {formatGBP(currentCashToday.balancePence)}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5 pr-0.5">
                                    <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                      Month-end
                                    </span>
                                    <span
                                      className={`font-semibold ${
                                        isNegative
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : isLow
                                            ? 'text-amber-800 dark:text-amber-300'
                                            : 'text-slate-900 dark:text-slate-100'
                                      }`}
                                    >
                                      {formatGBP(row.closingBalancePence)}
                                    </span>
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div
                                    className={`font-semibold ${
                                      isNegative
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : isLow
                                          ? 'text-amber-800 dark:text-amber-300'
                                          : 'text-slate-900 dark:text-slate-100'
                                    }`}
                                  >
                                    {formatGBP(row.closingBalancePence)}
                                  </div>
                                  {currentCashToday && (
                                    <div className="mt-0.5 text-[11px] font-medium text-teal-700 dark:text-teal-400">
                                      Matches bank today
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/90 dark:bg-slate-800/40">
                              <td colSpan={6} className="px-8 py-4">
                                {currentCashToday ? (
                                  <CurrentMonthTimelineDetails
                                    row={row}
                                    cashBalanceToday={currentCashToday}
                                    nextMonthLabel={projection.nextMonth?.monthLabel || null}
                                    onOpenMarkPaid={onOpenMarkPaid}
                                    onOpenEditExpense={onOpenEditExpense}
                                    onOpenAddExpenseForMonth={onOpenAddExpenseForMonth}
                                  />
                                ) : (
                                  <MonthBreakdownDetails
                                    row={row}
                                    onOpenMarkPaid={onOpenMarkPaid}
                                    onOpenEditExpense={onOpenEditExpense}
                                    onOpenAddExpenseForMonth={onOpenAddExpenseForMonth}
                                  />
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
