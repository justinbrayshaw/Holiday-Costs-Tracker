import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api.js';
import {
  daysBetweenIsoClient,
  formatGBP,
  formatGBPCompact,
  getEffectiveIsoDate,
} from '../utils/formatters.js';
import ProgressBar from './ProgressBar.jsx';
import { SkeletonBlock } from './Skeleton.jsx';
import { CategoryIcon } from './Icons.jsx';

const BAR_TONES = ['teal', 'sky', 'indigo', 'amber', 'emerald', 'rose'];

/**
 * Zero-dependency CSP-safe SVG grouped bar chart comparing annual savings inflows
 * against holiday & general spend outflows across the projection timeline.
 */
function AnnualSpendVsSavingsChart({ annualComparison = [] }) {
  const [hoveredYear, setHoveredYear] = useState(null);

  const chart = useMemo(() => {
    if (!annualComparison || annualComparison.length === 0) return null;

    const width = 720;
    const height = 220;
    const padLeft = 64;
    const padRight = 18;
    const padTop = 18;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxRaw = Math.max(
      100000,
      ...annualComparison.map((r) => Math.max(r.savingsInPence + r.interestPence, r.spendOutPence))
    );
    const stepCandidates = [50000, 100000, 200000, 250000, 500000, 1000000, 2500000];
    const step =
      stepCandidates.find((s) => s >= maxRaw / 4) ||
      Math.ceil(maxRaw / 4 / 100000) * 100000;
    const maxVal = Math.ceil(maxRaw / step) * step;
    const yTicks = [];
    for (let v = maxVal; v >= 0; v -= step) yTicks.push(v);

    const yForVal = (v) => padTop + ((maxVal - v) / maxVal) * plotH;
    const groupW = plotW / annualComparison.length;
    const barW = Math.min(28, Math.max(10, groupW * 0.28));
    const gap = Math.min(6, barW * 0.25);

    const bars = annualComparison.map((row, idx) => {
      const cx = padLeft + idx * groupW + groupW / 2;
      const inTotal = row.savingsInPence + row.interestPence;
      const inY = yForVal(inTotal);
      const outY = yForVal(row.spendOutPence);
      const baseY = padTop + plotH;
      return {
        ...row,
        inTotal,
        cx,
        inX: cx - barW - gap / 2,
        inY,
        inH: Math.max(0, baseY - inY),
        outX: cx + gap / 2,
        outY,
        outH: Math.max(0, baseY - outY),
        barW,
        groupX: padLeft + idx * groupW,
        groupW,
      };
    });

    return { width, height, padLeft, padRight, padTop, plotW, plotH, yTicks, yForVal, bars };
  }, [annualComparison]);

  if (!chart) return null;

  const activeRow = chart.bars.find((b) => b.year === hoveredYear) || null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Annual Savings In vs. Spend Out
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Year-by-year comparison of contributions &amp; adjustments in against scheduled spend
          </p>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-400" />
            Savings In
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-500 dark:bg-amber-400" />
            Spend Out
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        role="img"
        aria-label="Annual savings versus spend grouped bar chart"
        className="h-auto w-full select-none"
      >
        {chart.yTicks.map((val) => {
          const y = chart.yForVal(val);
          return (
            <g key={val}>
              <line
                x1={chart.padLeft}
                y1={y}
                x2={chart.width - chart.padRight}
                y2={y}
                className="stroke-slate-100 dark:stroke-slate-800"
                strokeWidth="1"
              />
              <text
                x={chart.padLeft - 8}
                y={y + 3.5}
                textAnchor="end"
                className="fill-slate-400 text-[10px] tabular-nums dark:fill-slate-500"
              >
                {formatGBPCompact(val)}
              </text>
            </g>
          );
        })}

        {chart.bars.map((b) => {
          const isHovered = hoveredYear === b.year;
          return (
            <g
              key={b.year}
              onPointerEnter={() => setHoveredYear(b.year)}
              onPointerLeave={() => setHoveredYear(null)}
              onClick={() => setHoveredYear((cur) => (cur === b.year ? null : b.year))}
              className="cursor-pointer"
            >
              {isHovered && (
                <rect
                  x={b.groupX + 2}
                  y={chart.padTop}
                  width={Math.max(0, b.groupW - 4)}
                  height={chart.plotH}
                  rx="6"
                  className="fill-slate-100/70 dark:fill-slate-800/50"
                />
              )}
              <rect
                x={b.inX}
                y={b.inY}
                width={b.barW}
                height={b.inH}
                rx="3"
                className="fill-teal-600 transition-opacity dark:fill-teal-400"
              >
                <title>{`${b.year} Savings In: ${formatGBP(b.inTotal)}`}</title>
              </rect>
              <rect
                x={b.outX}
                y={b.outY}
                width={b.barW}
                height={b.outH}
                rx="3"
                className="fill-amber-500 transition-opacity dark:fill-amber-400"
              >
                <title>{`${b.year} Spend Out: ${formatGBP(b.spendOutPence)}`}</title>
              </rect>
              <text
                x={b.cx}
                y={chart.height - 9}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-medium tabular-nums dark:fill-slate-400"
              >
                {b.year}
              </text>
            </g>
          );
        })}
      </svg>

      {activeRow && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs tabular-nums dark:bg-slate-800/70">
          <span className="font-semibold text-slate-900 dark:text-slate-100">{activeRow.year}</span>
          <span className="text-emerald-700 dark:text-emerald-400">
            Savings In: +{formatGBP(activeRow.inTotal)}
          </span>
          <span className="text-amber-800 dark:text-amber-300">
            Spend Out: -{formatGBP(activeRow.spendOutPence)}
          </span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Year-End: {formatGBP(activeRow.closingBalancePence)}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * Spending Insights & Analytics panel showing trip efficiency metrics, estimate accuracy,
 * annual Spend vs. Savings SVG chart, and filterable Category Breakdown.
 */
export default function InsightsPanel({ plannedIds = [], refreshKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [scope, setScope] = useState('all'); // 'all' | 'committed'
  const [yearFilter, setYearFilter] = useState('all');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .getInsights(plannedIds, { signal: controller.signal })
      .then((res) => setData(res))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [plannedIds, refreshKey]);

  const analytics = useMemo(() => {
    if (!data) return null;
    const { holidays = [], expenses = [] } = data;
    const holidayById = new Map(holidays.map((h) => [h.id, h]));

    // Active non-cancelled expenses
    const validExpenses = expenses.filter((e) => {
      const h = e.holiday_id != null ? holidayById.get(e.holiday_id) : null;
      if (h?.status === 'Cancelled' && !e.is_paid) return false;
      return true;
    });

    const yearsSet = new Set();
    for (const e of validExpenses) {
      const eff = getEffectiveIsoDate(e);
      if (eff && eff.length >= 4) yearsSet.add(eff.slice(0, 4));
    }
    const availableYears = Array.from(yearsSet).sort();

    // Filter for Category Breakdown
    const catExpenses = validExpenses.filter((e) => {
      const h = e.holiday_id != null ? holidayById.get(e.holiday_id) : null;
      if (scope === 'committed') {
        if (h && h.status !== 'Booked' && h.status !== 'Completed') return false;
      }
      if (yearFilter !== 'all') {
        const eff = getEffectiveIsoDate(e);
        if (!eff || eff.slice(0, 4) !== yearFilter) return false;
      }
      return true;
    });

    const catMap = new Map();
    let catTotalPence = 0;
    for (const e of catExpenses) {
      catTotalPence += e.cost_pence;
      catMap.set(e.category, (catMap.get(e.category) || 0) + e.cost_pence);
    }
    const categoryRows = Array.from(catMap.entries())
      .map(([category, amountPence]) => ({
        category,
        amountPence,
        pct: catTotalPence > 0 ? (amountPence / catTotalPence) * 100 : 0,
      }))
      .sort((a, b) => b.amountPence - a.amountPence);

    // Trip Efficiency (Booked + Completed holidays with >£0 spend)
    const spendByHoliday = new Map();
    for (const e of validExpenses) {
      if (e.holiday_id != null) {
        spendByHoliday.set(e.holiday_id, (spendByHoliday.get(e.holiday_id) || 0) + e.cost_pence);
      }
    }

    let tripCount = 0;
    let totalTripSpendPence = 0;
    let totalTripNights = 0;
    let totalNightSpendPence = 0;

    for (const h of holidays) {
      if (h.status !== 'Booked' && h.status !== 'Completed') continue;
      const spend = spendByHoliday.get(h.id) || 0;
      if (spend <= 0) continue;
      tripCount += 1;
      totalTripSpendPence += spend;
      const nights = daysBetweenIsoClient(h.start_date, h.end_date);
      if (nights && nights > 0) {
        totalTripNights += nights;
        totalNightSpendPence += spend;
      }
    }

    const avgCostPerTripPence = tripCount > 0 ? Math.round(totalTripSpendPence / tripCount) : null;
    const avgCostPerNightPence =
      totalTripNights > 0 ? Math.round(totalNightSpendPence / totalTripNights) : null;

    // Estimate vs. Reality Accuracy
    let estCount = 0;
    let estSumPence = 0;
    let actualForEstSumPence = 0;
    for (const e of validExpenses) {
      if (e.estimated_cost_pence != null) {
        estCount += 1;
        estSumPence += e.estimated_cost_pence;
        actualForEstSumPence += e.cost_pence;
      }
    }
    const estDeltaPence = actualForEstSumPence - estSumPence;
    const estDeltaPct = estSumPence > 0 ? (estDeltaPence / estSumPence) * 100 : 0;

    return {
      availableYears,
      categoryRows,
      catTotalPence,
      tripCount,
      avgCostPerTripPence,
      avgCostPerNightPence,
      totalTripNights,
      estCount,
      estSumPence,
      estDeltaPence,
      estDeltaPct,
    };
  }, [data, scope, yearFilter]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <SkeletonBlock className="h-3 w-28" />
              <SkeletonBlock className="h-7 w-24" />
              <SkeletonBlock className="h-3 w-40" />
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <SkeletonBlock className="h-48 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!data || !analytics) return null;

  return (
    <div className="space-y-6">
      {/* Efficiency & Estimate Accuracy KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Average Cost per Trip
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {analytics.avgCostPerTripPence !== null
              ? formatGBP(analytics.avgCostPerTripPence)
              : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Across {analytics.tripCount} Booked / Completed{' '}
            {analytics.tripCount === 1 ? 'trip' : 'trips'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Average Cost per Night
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
            {analytics.avgCostPerNightPence !== null
              ? formatGBP(analytics.avgCostPerNightPence)
              : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {analytics.totalTripNights > 0
              ? `Based on ${analytics.totalTripNights} total nights away`
              : 'Add trip dates and expenses to calculate'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Estimate vs. Reality
          </div>
          <div
            className={`mt-2 text-2xl font-bold tabular-nums ${
              analytics.estCount === 0
                ? 'text-slate-900 dark:text-slate-100'
                : analytics.estDeltaPence < 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : analytics.estDeltaPence > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {analytics.estCount === 0
              ? '—'
              : analytics.estDeltaPence === 0
                ? 'On target'
                : `${analytics.estDeltaPence > 0 ? '+' : ''}${formatGBP(analytics.estDeltaPence)}`}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {analytics.estCount > 0
              ? `${analytics.estDeltaPct >= 0 ? '+' : ''}${analytics.estDeltaPct.toFixed(1)}% across ${analytics.estCount} estimated item(s)`
              : 'Add estimates on expenses to track accuracy'}
          </div>
        </div>
      </div>

      {/* Annual Spend vs Savings SVG Bar Chart */}
      <AnnualSpendVsSavingsChart annualComparison={data.annualComparison} />

      {/* Category Breakdown Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Spend by Category
            </h3>
            <p className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
              Total in selection: <strong>{formatGBP(analytics.catTotalPence)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  scope === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All Trips
              </button>
              <button
                type="button"
                onClick={() => setScope('committed')}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  scope === 'committed'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Booked &amp; Completed
              </button>
            </div>

            <select
              aria-label="Filter category insights by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">All Years</option>
              {analytics.availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {analytics.categoryRows.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            No expenses match this filter.
          </div>
        ) : (
          <div className="space-y-3">
            {analytics.categoryRows.map((row, idx) => (
              <div key={row.category} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                    <CategoryIcon
                      category={row.category}
                      className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400"
                    />
                    <span>{row.category}</span>
                  </span>
                  <span className="tabular-nums text-slate-700 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-slate-100">
                      {formatGBP(row.amountPence)}
                    </strong>{' '}
                    <span className="text-slate-400 dark:text-slate-500">
                      ({row.pct.toFixed(1)}%)
                    </span>
                  </span>
                </div>
                <ProgressBar
                  percent={row.pct}
                  tone={BAR_TONES[idx % BAR_TONES.length]}
                  heightClass="h-2"
                  label={`${row.category} share of spend`}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
