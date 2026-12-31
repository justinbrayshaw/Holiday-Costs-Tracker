import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api.js';
import {
  formatGBP,
  formatGBPCompact,
  formatReconciledStatus,
  formatTripCountdown,
  formatTripNights,
  isoToUk,
  todayIso,
} from '../utils/formatters.js';
import { buildExpenseGoogleCalendarUrl } from '../utils/calendarLinks.js';
import { HolidayStatusBadge } from '../components/StatusBadge.jsx';
import { HolidayBadge, HolidayColorDot } from '../components/HolidayBadge.jsx';
import { DashboardSkeleton } from '../components/Skeleton.jsx';
import BalanceChart from '../components/BalanceChart.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import InsightsPanel from '../components/InsightsPanel.jsx';
import WhatsNewModal from '../components/WhatsNewModal.jsx';
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BarChartIcon,
  CalendarIcon,
  CategoryPill,
  CheckCircleIcon,
  ClockIcon,
  LuggageIcon,
  PlusIcon,
  ScaleIcon,
  SparklesIcon,
} from '../components/Icons.jsx';

const WHATS_NEW_STORAGE_KEY = 'hct_whats_new_seen_v3';

/**
 * Keyboard handler allowing clickable cards/rows to activate on Enter or Space.
 */
function activateOnKey(e, fn) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fn();
  }
}

/**
 * Primary Private Ledger overview page displaying a unified hairline KPI strip with drill-down,
 * interactive balance trend chart with embedded Planned trip toggles, upcoming/overdue bills
 * with one-click Mark Paid & Google Calendar links, all 4 quick actions, and holiday summaries.
 */
export default function DashboardPage({
  householdId = null,
  plannedIds,
  onTogglePlannedId,
  onNavigate,
  onOpenProjectionMonth,
  onOpenHolidayFocus,
  onOpenAddExpense,
  onOpenAddHoliday,
  onOpenAddAdjustment,
  onOpenReconcile,
  onOpenMarkPaid,
  refreshKey,
}) {
  const onboardingStorageKey = householdId
    ? `hct_onboarding_dismissed_${householdId}`
    : 'hct_onboarding_dismissed';
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try {
      return localStorage.getItem(onboardingStorageKey) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      setOnboardingDismissed(localStorage.getItem(onboardingStorageKey) === '1');
    } catch {
      setOnboardingDismissed(false);
    }
  }, [onboardingStorageKey]);

  const handleDismissOnboarding = () => {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem(onboardingStorageKey, '1');
    } catch {
      // ignore storage errors
    }
  };
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showPastAndCancelled, setShowPastAndCancelled] = useState(false);
  const [viewMode, setViewMode] = useState('overview'); // 'overview' | 'insights'
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [whatsNewSeen, setWhatsNewSeen] = useState(() => {
    try {
      return localStorage.getItem(WHATS_NEW_STORAGE_KEY) === '1';
    } catch {
      return true;
    }
  });

  const handleOpenWhatsNew = () => {
    setWhatsNewOpen(true);
    if (!whatsNewSeen) {
      setWhatsNewSeen(true);
      try {
        localStorage.setItem(WHATS_NEW_STORAGE_KEY, '1');
      } catch {
        // ignore storage errors
      }
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    api
      .getDashboard(plannedIds, { signal: controller.signal })
      .then((res) => setData(res))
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
  }, [plannedIds, refreshKey]);

  const holidaySummaries = data?.dashboard?.holidaySummaries || [];
  const { visibleHolidays, hiddenCount } = useMemo(() => {
    const active = holidaySummaries.filter(
      (item) => item.holiday.status !== 'Completed' && item.holiday.status !== 'Cancelled'
    );
    const hidden = holidaySummaries.length - active.length;
    if (showPastAndCancelled || active.length === 0) {
      return { visibleHolidays: holidaySummaries, hiddenCount: hidden };
    }
    return { visibleHolidays: active, hiddenCount: hidden };
  }, [holidaySummaries, showPastAndCancelled]);

  if (loading && !data) {
    return <DashboardSkeleton />;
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
    projectionSummary,
    dashboard,
    balanceSeries = [],
    upcomingExpenses = [],
    holidayMilestones = [],
    lastReconciledDate = null,
    activeMonthlyContributionPence = 0,
    referenceDate = todayIso(),
  } = data;

  const currentMonth = projectionSummary.currentMonth;
  const nextMonth = projectionSummary.nextMonth;
  const lowest24m = projectionSummary.lowestNext24m;
  const lowThreshold = settings.low_balance_warning_pence || 0;

  const lowestIsNegative = lowest24m && lowest24m.closingBalancePence < 0;
  const lowestIsLow = lowest24m && !lowestIsNegative && lowest24m.closingBalancePence < lowThreshold;

  const reconStatus = formatReconciledStatus(lastReconciledDate, referenceDate);

  const onboardingSteps = [
    {
      id: 'anchor',
      label: 'Set your opening savings balance & anchor date',
      done: settings.starting_balance_pence !== 0 || lastReconciledDate !== null,
      actionLabel: 'Open Settings',
      onAction: () => onNavigate('settings'),
    },
    {
      id: 'contribution',
      label: 'Add your monthly savings contribution',
      done: activeMonthlyContributionPence > 0,
      actionLabel: 'Add Saving Rule',
      onAction: () => onNavigate('savings'),
    },
    {
      id: 'holiday',
      label: 'Add your first holiday to track costs',
      done: holidaySummaries.length > 0,
      actionLabel: 'Add Holiday',
      onAction: () => onOpenAddHoliday(),
    },
  ];
  const onboardingComplete =
    onboardingSteps.every((s) => s.done) ||
    (holidaySummaries.length > 0 && activeMonthlyContributionPence > 0);
  const showOnboardingCard = !onboardingDismissed && !onboardingComplete;

  const handleJumpMonth = (monthKey) => {
    if (onOpenProjectionMonth) {
      onOpenProjectionMonth(monthKey);
    } else {
      onNavigate('projections');
    }
  };

  const plannedTogglesStrip =
    plannedHolidays.length > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <span className="font-medium text-slate-600 dark:text-slate-400">
          Include planned trips in projection
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {plannedHolidays.map((ph) => {
            const checked = plannedIds.includes(ph.id);
            return (
              <label
                key={ph.id}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 font-medium transition-colors select-none ${
                  checked
                    ? 'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700 dark:bg-teal-950/70 dark:text-teal-200'
                    : 'border-hairline-strong bg-white text-slate-700 hover:bg-canvas dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onTogglePlannedId(ph.id)}
                  className="h-3.5 w-3.5 rounded accent-teal-700"
                />
                <span>{ph.name}</span>
                {ph.outstandingPence > 0 && (
                  <span className="text-slate-500 tabular-nums dark:text-slate-400">
                    ({formatGBPCompact(ph.outstandingPence)})
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <div className="space-y-6">
      {/* Header & All Quick Actions */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
                Holiday savings overview
              </h1>
              <div className="inline-flex rounded-[9px] bg-[#eaedf2] p-0.5 text-xs dark:bg-slate-800/90">
                <button
                  type="button"
                  onClick={() => setViewMode('overview')}
                  className={`rounded-[7px] px-3 py-1 font-medium transition-colors ${
                    viewMode === 'overview'
                      ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('insights')}
                  className={`inline-flex items-center gap-1 rounded-[7px] px-3 py-1 font-medium transition-colors ${
                    viewMode === 'insights'
                      ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <BarChartIcon className="h-3.5 w-3.5" />
                  <span>Insights</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleOpenWhatsNew}
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white px-2.5 py-1 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-slate-800"
              >
                <SparklesIcon className="h-3.5 w-3.5" />
                <span>What&apos;s New</span>
                {!whatsNewSeen && (
                  <span
                    aria-label="New updates available"
                    className="h-2 w-2 rounded-full bg-teal-700 dark:bg-teal-400"
                  />
                )}
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-500 tabular-nums dark:text-slate-400">
              <span>
                Anchored at {formatGBP(settings.starting_balance_pence)} on{' '}
                {isoToUk(settings.starting_balance_date)}
              </span>
              {activeMonthlyContributionPence > 0 && (
                <span>· Saving {formatGBPCompact(activeMonthlyContributionPence)}/mo</span>
              )}
              <span
                className={`inline-flex items-center gap-1 text-xs font-medium ${
                  reconStatus.isStale
                    ? 'rounded-full bg-amber-50 px-2 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {!reconStatus.isStale && <span>·</span>}
                <ClockIcon className="h-3 w-3" />
                {reconStatus.label}
              </span>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => onOpenAddExpense(null)}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
            >
              <PlusIcon className="h-4 w-4 shrink-0" />
              <span>Add Expense</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddHoliday}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-hairline-strong bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <LuggageIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Add Holiday</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddAdjustment}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-hairline-strong bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PlusIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Adjustment</span>
            </button>
            <button
              type="button"
              onClick={onOpenReconcile}
              title={reconStatus.label}
              className={`inline-flex items-center justify-center gap-1.5 rounded-[9px] border bg-white px-3.5 py-2 text-sm font-medium transition-colors dark:bg-[#121820] ${
                reconStatus.isStale
                  ? 'border-amber-400 text-amber-800 hover:bg-amber-50 dark:border-amber-500/80 dark:text-amber-300 dark:hover:bg-amber-950/40'
                  : 'border-hairline-strong text-slate-700 hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <ScaleIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Reconcile Bank</span>
            </button>
          </div>
        </div>
      </div>

      {/* Conditional View: Insights vs Overview */}
      {viewMode === 'insights' ? (
        <InsightsPanel plannedIds={plannedIds} refreshKey={refreshKey} />
      ) : (
        <>
          {/* Lightweight, dismissible first-run onboarding checklist for new ledgers */}
          {showOnboardingCard && (
            <section
              aria-label="Getting started checklist"
              className="rounded-xl border border-teal-200/90 bg-teal-50/50 p-4 sm:p-5 dark:border-teal-900/70 dark:bg-teal-950/25"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-teal-950 dark:text-teal-200">
                    Welcome — get your holiday ledger set up in 3 quick steps
                  </h2>
                  <p className="mt-0.5 text-xs text-teal-900/75 dark:text-teal-300/80">
                    Complete these basics so your 5-year balance projection reflects your real pot.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDismissOnboarding}
                  className="rounded-md px-2 py-1 text-xs font-medium text-teal-800/80 hover:bg-teal-100/80 hover:text-teal-950 dark:text-teal-300/80 dark:hover:bg-teal-900/50"
                >
                  Dismiss
                </button>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {onboardingSteps.map((step, idx) => (
                  <div
                    key={step.id}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                      step.done
                        ? 'border-emerald-200 bg-white/80 text-slate-500 line-through dark:border-emerald-900/60 dark:bg-[#121820]/70 dark:text-slate-400'
                        : 'border-teal-200/80 bg-white text-slate-800 dark:border-slate-800 dark:bg-[#121820] dark:text-slate-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {step.done ? (
                        <CheckCircleIcon className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-teal-100 text-[10px] font-bold text-teal-900 dark:bg-teal-950 dark:text-teal-300">
                          {idx + 1}
                        </span>
                      )}
                      <span className="truncate font-medium">{step.label}</span>
                    </div>
                    {!step.done && (
                      <button
                        type="button"
                        onClick={step.onAction}
                        className="shrink-0 font-semibold text-teal-700 hover:text-teal-900 dark:text-teal-400 dark:hover:text-teal-200"
                      >
                        {step.actionLabel}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Architectural Unified KPI Strip */}
          <section
            aria-label="Key balance metrics"
            className="grid grid-cols-1 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline bg-white sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-[1.3fr_1fr_1fr_1fr] xl:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-[#121820]"
          >
            <div className="flex flex-col justify-between gap-2 p-5 sm:border-r sm:border-b sm:border-hairline xl:border-r-0 xl:border-b-0 xl:px-6 xl:py-5 dark:sm:border-slate-800">
              <div className="text-[13px] font-medium text-slate-600 dark:text-slate-400">
                {currentMonth
                  ? `${currentMonth.monthLabel} projected`
                  : projectionSummary.isAnchorInFuture
                    ? 'Anchor starts later'
                    : 'Current balance'}
              </div>
              <div className="text-[32px] leading-tight font-bold tracking-[-0.03em] text-teal-900 tabular-nums dark:text-teal-300">
                {currentMonth
                  ? formatGBP(currentMonth.closingBalancePence)
                  : formatGBP(settings.starting_balance_pence)}
              </div>
              <div className="text-[13px] text-slate-500 tabular-nums dark:text-slate-400">
                {currentMonth ? (
                  <>
                    End of month
                    {activeMonthlyContributionPence > 0 && (
                      <>
                        {' '}
                        ·{' '}
                        <strong className="font-semibold text-slate-700 dark:text-slate-300">
                          +{formatGBPCompact(activeMonthlyContributionPence)}/mo
                        </strong>
                      </>
                    )}
                  </>
                ) : (
                  `Opening balance begins ${isoToUk(settings.starting_balance_date)}`
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => nextMonth && handleJumpMonth(nextMonth.monthKey)}
              disabled={!nextMonth}
              className="group flex flex-col justify-between gap-2 p-5 text-left transition-colors hover:bg-surface-subtle disabled:cursor-default sm:border-b sm:border-hairline xl:border-b-0 xl:px-6 xl:py-5 dark:hover:bg-slate-800/40 dark:sm:border-slate-800"
            >
              <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-600 dark:text-slate-400">
                <span>{nextMonth ? `${nextMonth.monthLabel} projected` : 'Next month'}</span>
                {nextMonth && (
                  <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-700 dark:group-hover:text-teal-300" />
                )}
              </div>
              <div className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 tabular-nums dark:text-slate-100">
                {nextMonth ? formatGBP(nextMonth.closingBalancePence) : '—'}
              </div>
              <div className="text-[13px] text-slate-500 tabular-nums dark:text-slate-400">
                {nextMonth
                  ? `Contrib ${formatGBPCompact(nextMonth.contributionPence)} · Costs ${formatGBPCompact(nextMonth.expensesPence)}`
                  : '—'}
              </div>
            </button>

            <button
              type="button"
              onClick={() => lowest24m && handleJumpMonth(lowest24m.monthKey)}
              disabled={!lowest24m}
              className={`group flex flex-col justify-between gap-2 p-5 text-left transition-colors disabled:cursor-default sm:border-r sm:border-hairline xl:border-r-0 xl:px-6 xl:py-5 dark:sm:border-slate-800 ${
                lowestIsNegative
                  ? 'bg-rose-50/50 hover:bg-rose-50/80 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                  : lowestIsLow
                    ? 'bg-amber-50/50 hover:bg-amber-50/80 dark:bg-amber-950/25 dark:hover:bg-amber-950/40'
                    : 'hover:bg-surface-subtle dark:hover:bg-slate-800/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[13px] font-medium text-slate-600 dark:text-slate-400">
                <span>Lowest point (next 24m)</span>
                {lowestIsNegative || lowestIsLow ? (
                  <AlertTriangleIcon
                    className={`h-4 w-4 shrink-0 ${
                      lowestIsNegative
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                ) : (
                  lowest24m && (
                    <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-700 dark:group-hover:text-teal-300" />
                  )
                )}
              </div>
              <div
                className={`text-[26px] leading-tight font-bold tracking-[-0.03em] tabular-nums ${
                  lowestIsNegative
                    ? 'text-rose-700 dark:text-rose-400'
                    : lowestIsLow
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {lowest24m ? formatGBP(lowest24m.closingBalancePence) : '—'}
              </div>
              <div className="text-[13px] text-slate-500 dark:text-slate-400">
                {lowest24m ? (
                  <>
                    Occurs in{' '}
                    <strong className="font-semibold text-slate-700 dark:text-slate-300">
                      {lowest24m.monthLabel}
                    </strong>
                  </>
                ) : (
                  '—'
                )}
              </div>
            </button>

            <div className="flex flex-col justify-between gap-2 p-5 xl:px-6 xl:py-5">
              <div className="text-[13px] font-medium text-slate-600 dark:text-slate-400">
                Committed unpaid
              </div>
              <div className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 tabular-nums dark:text-slate-100">
                {formatGBP(dashboard.totals.committedOutstandingPence)}
              </div>
              <div className="text-[13px] text-slate-500 tabular-nums dark:text-slate-400">
                Paid: {formatGBPCompact(dashboard.totals.committedPaidPence)}
                {dashboard.totals.plannedTotalPence > 0 && (
                  <> · Planned: {formatGBPCompact(dashboard.totals.plannedTotalPence)}</>
                )}
              </div>
            </div>
          </section>

          {/* Compact Balance Trend + Upcoming / Overdue Bills */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="xl:col-span-7">
              {balanceSeries.length >= 2 && (
                <BalanceChart
                  compact
                  title="Next 24 months balance trend"
                  months={balanceSeries}
                  lowThresholdPence={lowThreshold}
                  lowestMonthKey={lowest24m?.monthKey || null}
                  holidayMarkers={holidayMilestones}
                  onSelectMonth={handleJumpMonth}
                  subHeader={plannedTogglesStrip}
                  headerAction={
                    <button
                      type="button"
                      onClick={() => onNavigate('projections')}
                      className="text-[13px] font-semibold text-teal-700 hover:underline dark:text-teal-300"
                    >
                      Open 5-year view →
                    </button>
                  }
                />
              )}
            </div>

            <div className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-white xl:col-span-5 dark:border-slate-800 dark:bg-[#121820]">
              <div className="flex items-center justify-between border-b border-hairline px-5 py-4 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                    Upcoming &amp; overdue bills
                  </h2>
                  {upcomingExpenses.length > 0 && (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                      {upcomingExpenses.length}
                    </span>
                  )}
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">Next 60 days</span>
              </div>

              <div className="max-h-[340px] flex-1 divide-y divide-hairline overflow-y-auto dark:divide-slate-800">
                {upcomingExpenses.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-1.5 px-5 py-10 text-center">
                    <CheckCircleIcon className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                      All clear for the next 60 days
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      No overdue or upcoming unpaid bills due soon.
                    </div>
                  </div>
                ) : (
                  upcomingExpenses.map((exp) => {
                    const dueLabel = exp.isOverdue
                      ? `Overdue ${Math.abs(exp.daysUntilDue)}d`
                      : exp.daysUntilDue === 0
                        ? 'Due today'
                        : exp.daysUntilDue === 1
                          ? 'Due tomorrow'
                          : `Due in ${exp.daysUntilDue}d`;

                    return (
                      <div
                        key={exp.id}
                        className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface-subtle dark:hover:bg-slate-800/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {exp.description}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            <span
                              className={
                                exp.isOverdue
                                  ? 'font-semibold text-rose-700 dark:text-rose-400'
                                  : exp.daysUntilDue <= 14
                                    ? 'font-semibold text-amber-800 dark:text-amber-300'
                                    : ''
                              }
                            >
                              {dueLabel}
                            </span>
                            <span>· {isoToUk(exp.estimated_due_date)}</span>
                            <HolidayBadge
                              holidayId={exp.holiday_id}
                              name={exp.holiday_name}
                              compact
                            />
                            <CategoryPill category={exp.category} />
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            {formatGBP(exp.cost_pence)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {buildExpenseGoogleCalendarUrl(exp) && (
                              <a
                                href={buildExpenseGoogleCalendarUrl(exp)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Add payment reminder to Google Calendar"
                                aria-label={`Add ${exp.description} to Google Calendar`}
                                className="inline-flex items-center justify-center rounded-lg border border-hairline p-1 text-slate-500 transition-colors hover:bg-canvas hover:text-teal-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-teal-300"
                              >
                                <CalendarIcon className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {onOpenMarkPaid && (
                              <button
                                type="button"
                                onClick={() => onOpenMarkPaid(exp)}
                                className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-teal-900 transition-colors hover:border-teal-700 hover:bg-teal-700 hover:text-white dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200 dark:hover:bg-teal-700 dark:hover:text-white"
                              >
                                Mark paid
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Holidays Summary Table */}
          <div className="overflow-hidden rounded-xl border border-hairline bg-white dark:border-slate-800 dark:bg-[#121820]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 py-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Holidays summary
                </h2>
                {hiddenCount > 0 && (
                  <div className="inline-flex rounded-[9px] bg-[#eaedf2] p-0.5 text-xs dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowPastAndCancelled(false)}
                      className={`rounded-[7px] px-2.5 py-1 font-medium transition-colors ${
                        !showPastAndCancelled
                          ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      Active
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPastAndCancelled(true)}
                      className={`rounded-[7px] px-2.5 py-1 font-medium transition-colors ${
                        showPastAndCancelled
                          ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      All ({holidaySummaries.length})
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('holidays')}
                className="text-[13px] font-semibold text-teal-700 hover:underline dark:text-teal-300"
              >
                Manage holidays &amp; expenses →
              </button>
            </div>

            {/* Mobile Holiday Cards */}
            <div className="divide-y divide-hairline md:hidden dark:divide-slate-800">
              {visibleHolidays.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No holidays added yet. Tap <strong>Add Holiday</strong> to get started.
                </div>
              ) : (
                visibleHolidays.map((item) => {
                  const openHoliday = () => onOpenHolidayFocus(String(item.holiday.id));
                  const nights = formatTripNights(item.holiday.start_date, item.holiday.end_date);
                  const countdown =
                    item.holiday.status === 'Booked' || item.holiday.status === 'Planned'
                      ? formatTripCountdown(
                          item.holiday.start_date,
                          item.holiday.end_date,
                          referenceDate
                        )
                      : null;
                  const paidPct =
                    item.totalCostPence > 0
                      ? Math.round((item.paidPence / item.totalCostPence) * 100)
                      : 0;

                  return (
                    <div
                      key={item.holiday.id}
                      role="button"
                      tabIndex={0}
                      onClick={openHoliday}
                      onKeyDown={(e) => activateOnKey(e, openHoliday)}
                      className="cursor-pointer space-y-2.5 px-4 py-3.5 active:bg-surface-subtle dark:active:bg-slate-800/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                            <HolidayColorDot holidayId={item.holiday.id} className="h-2.5 w-2.5" />
                            <span>{item.holiday.name}</span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            <span>
                              {isoToUk(item.holiday.start_date)} to {isoToUk(item.holiday.end_date)}
                            </span>
                            {nights && <span>· {nights}</span>}
                            {countdown && (
                              <span className="font-medium text-teal-700 dark:text-teal-300">
                                · {countdown}
                              </span>
                            )}
                          </div>
                        </div>
                        <HolidayStatusBadge status={item.holiday.status} />
                      </div>

                      {item.totalCostPence > 0 && (
                        <div className="space-y-1">
                          <ProgressBar
                            percent={paidPct}
                            tone={paidPct >= 100 ? 'emerald' : 'teal'}
                            label={`${item.holiday.name} payment progress`}
                          />
                          <div className="flex justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            <span>{paidPct}% paid</span>
                            <span>{item.expenseCount} items</span>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface-subtle px-3 py-2 text-xs tabular-nums dark:bg-slate-800/60">
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Total</div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatGBP(item.totalCostPence)}
                          </div>
                          {item.holiday.budget_pence > 0 && (
                            <div
                              className={`text-[11px] font-medium ${
                                item.totalCostPence > item.holiday.budget_pence
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : item.totalCostPence >= item.holiday.budget_pence * 0.9
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              / {formatGBPCompact(item.holiday.budget_pence)} bgt
                            </div>
                          )}
                        </div>
                        <div>
                          <div className="text-slate-500 dark:text-slate-400">Paid</div>
                          <div className="font-medium text-emerald-700 dark:text-emerald-400">
                            {formatGBP(item.paidPence)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500 dark:text-slate-400">Outstanding</div>
                          <div className="font-medium text-amber-800 dark:text-amber-300">
                            {formatGBP(item.outstandingPence)}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Holidays Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-hairline bg-surface-subtle text-[13px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Holiday</th>
                    <th className="px-4 py-3">Dates &amp; countdown</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Paid progress</th>
                    <th className="px-4 py-3 text-right">Total cost</th>
                    <th className="px-4 py-3 text-right">Paid</th>
                    <th className="px-5 py-3 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline dark:divide-slate-800">
                  {visibleHolidays.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-5 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        No holidays added yet. Click <strong>Add Holiday</strong> to get started.
                      </td>
                    </tr>
                  ) : (
                    visibleHolidays.map((item) => {
                      const openHoliday = () => onOpenHolidayFocus(String(item.holiday.id));
                      const nights = formatTripNights(
                        item.holiday.start_date,
                        item.holiday.end_date
                      );
                      const countdown =
                        item.holiday.status === 'Booked' || item.holiday.status === 'Planned'
                          ? formatTripCountdown(
                              item.holiday.start_date,
                              item.holiday.end_date,
                              referenceDate
                            )
                          : null;
                      const paidPct =
                        item.totalCostPence > 0
                          ? Math.round((item.paidPence / item.totalCostPence) * 100)
                          : 0;

                      return (
                        <tr
                          key={item.holiday.id}
                          role="button"
                          tabIndex={0}
                          onClick={openHoliday}
                          onKeyDown={(e) => activateOnKey(e, openHoliday)}
                          className="cursor-pointer transition-colors hover:bg-surface-subtle focus:bg-surface-subtle focus:outline-none dark:hover:bg-slate-800/40 dark:focus:bg-slate-800/40"
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2.5 font-semibold text-slate-900 dark:text-slate-100">
                              <HolidayColorDot
                                holidayId={item.holiday.id}
                                className="h-2.5 w-2.5"
                              />
                              <span>{item.holiday.name}</span>
                            </div>
                            {item.holiday.destination && (
                              <div className="pl-5 text-xs text-slate-500 dark:text-slate-400">
                                {item.holiday.destination}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-slate-700 tabular-nums dark:text-slate-300">
                            <div>
                              {isoToUk(item.holiday.start_date)} to {isoToUk(item.holiday.end_date)}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {nights}
                              {countdown && (
                                <span className="font-medium text-teal-700 dark:text-teal-300">
                                  {nights ? ' · ' : ''}
                                  {countdown}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <HolidayStatusBadge status={item.holiday.status} />
                          </td>
                          <td className="w-36 px-4 py-3.5">
                            {item.totalCostPence > 0 ? (
                              <div className="space-y-1">
                                <ProgressBar
                                  percent={paidPct}
                                  tone={paidPct >= 100 ? 'emerald' : 'teal'}
                                  label={`${item.holiday.name} payment progress`}
                                />
                                <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                                  {paidPct}% paid
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                No items
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            <div>{formatGBP(item.totalCostPence)}</div>
                            {item.holiday.budget_pence > 0 && (
                              <div
                                className={`text-xs font-normal ${
                                  item.totalCostPence > item.holiday.budget_pence
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : item.totalCostPence >= item.holiday.budget_pence * 0.9
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                of {formatGBPCompact(item.holiday.budget_pence)} budget
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right text-emerald-700 tabular-nums dark:text-emerald-400">
                            {formatGBP(item.paidPence)}
                          </td>
                          <td className="px-5 py-3.5 text-right font-semibold text-amber-800 tabular-nums dark:text-amber-300">
                            {item.outstandingPence > 0 ? (
                              formatGBP(item.outstandingPence)
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                Paid in full
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* General / Non-Holiday Summary Card */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hairline bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#121820]">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  General / non-holiday expenses
                </h2>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {dashboard.generalSummary.expenseCount} item
                  {dashboard.generalSummary.expenseCount === 1 ? '' : 's'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                One-off items funded from your holiday account (e.g. classes, short stays)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-sm tabular-nums">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Total</div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {formatGBP(dashboard.generalSummary.totalCostPence)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Paid</div>
                <div className="font-medium text-emerald-700 dark:text-emerald-400">
                  {formatGBP(dashboard.generalSummary.paidPence)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Outstanding</div>
                <div className="font-medium text-amber-800 dark:text-amber-300">
                  {formatGBP(dashboard.generalSummary.outstandingPence)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenHolidayFocus('general')}
                className="rounded-lg border border-hairline-strong bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                View items →
              </button>
            </div>
          </div>
        </>
      )}

      <WhatsNewModal isOpen={whatsNewOpen} onClose={() => setWhatsNewOpen(false)} />
    </div>
  );
}
