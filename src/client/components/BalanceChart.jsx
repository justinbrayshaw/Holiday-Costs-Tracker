import React, { useId, useMemo, useRef, useState } from 'react';
import { formatGBP, formatGBPCompact } from '../utils/formatters.js';

const NICE_STEP_PENCE = [
  5000, // £50
  10000, // £100
  25000, // £250
  50000, // £500
  100000, // £1,000
  200000, // £2,000
  250000, // £2,500
  500000, // £5,000
  1000000, // £10,000
  2500000, // £25,000
  5000000, // £50,000
  10000000, // £100,000
];

/**
 * Computes clean, rounded GBP Y-axis scale ticks covering `[rawMin, rawMax]`.
 */
function computeNiceScale(rawMin, rawMax, targetIntervals = 4) {
  const safeMin = Math.min(rawMin, 0);
  const safeMax = Math.max(rawMax, 0);
  const span = Math.max(safeMax - safeMin, 10000);
  const approxStep = span / targetIntervals;

  let step = NICE_STEP_PENCE.find((s) => s >= approxStep);
  if (!step) {
    const mag = Math.pow(10, Math.floor(Math.log10(approxStep)));
    step = Math.ceil(approxStep / mag) * mag;
  }

  let minVal = Math.floor(safeMin / step) * step;
  let maxVal = Math.ceil(safeMax / step) * step;
  if (maxVal === minVal) {
    maxVal += step;
  }

  const ticks = [];
  for (let v = maxVal; v >= minVal; v -= step) {
    ticks.push(v);
  }
  return { minVal, maxVal, step, ticks };
}

/**
 * Interactive zero-dependency SVG balance trend chart featuring:
 * - Rounded GBP Y-axis scale intervals
 * - Deep Forest positive and split rose negative fills & curves
 * - Optional holiday start markers along the timeline
 * - Desktop hover & mobile touch crosshair with floating breakdown tooltip
 * - Optional `subHeader` slot (e.g. Planned trips what-if toggles) and click-to-jump
 */
export default function BalanceChart({
  months = [],
  lowThresholdPence = 0,
  lowestMonthKey = null,
  holidayMarkers = [],
  onSelectMonth = null,
  compact = false,
  title = 'Projected balance trend',
  headerAction = null,
  subHeader = null,
}) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef(null);
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const markersByMonth = useMemo(() => {
    const map = new Map();
    for (const h of holidayMarkers || []) {
      if (!h?.monthKey) continue;
      if (!map.has(h.monthKey)) {
        map.set(h.monthKey, []);
      }
      map.get(h.monthKey).push(h);
    }
    return map;
  }, [holidayMarkers]);

  const chart = useMemo(() => {
    if (!months || months.length < 2) return null;

    const width = 760;
    const height = compact ? 205 : 240;
    const padLeft = 64;
    const padRight = 18;
    const padTop = 18;
    const padBottom = compact ? 28 : 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const values = months.map((m) => m.closingBalancePence);
    const rawMin = Math.min(...values, 0);
    const rawMax = Math.max(...values, lowThresholdPence || 0, 0);
    const { minVal, maxVal, ticks: yTicks } = computeNiceScale(rawMin, rawMax, compact ? 4 : 4);
    const span = maxVal - minVal;

    const xForIndex = (idx) =>
      padLeft + (months.length === 1 ? plotW / 2 : (idx / (months.length - 1)) * plotW);
    const yForValue = (val) => padTop + ((maxVal - val) / span) * plotH;

    const points = months.map((m, i) => ({
      idx: i,
      x: xForIndex(i),
      y: yForValue(m.closingBalancePence),
      monthKey: m.monthKey,
      monthLabel: m.monthLabel,
      value: m.closingBalancePence,
      contributionPence: m.contributionPence ?? 0,
      adjustmentsPence: m.adjustmentsPence ?? 0,
      expensesPence: m.expensesPence ?? 0,
      projectedInterestPence: m.projectedInterestPence ?? 0,
      isLowest: m.monthKey === lowestMonthKey,
      holidays: markersByMonth.get(m.monthKey) || [],
    }));

    const linePath = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ');

    const baselineY = yForValue(0);
    const clampedBaseY = Math.min(padTop + plotH, Math.max(padTop, baselineY));
    const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${clampedBaseY.toFixed(1)} L${points[0].x.toFixed(1)},${clampedBaseY.toFixed(1)} Z`;

    // Pick 4-5 nicely spaced X-axis ticks
    const tickCount = compact ? 4 : 5;
    const xTickIndices = new Set([0, points.length - 1]);
    if (points.length > 3) {
      for (let t = 1; t < tickCount - 1; t += 1) {
        xTickIndices.add(Math.round((t / (tickCount - 1)) * (points.length - 1)));
      }
    }
    const xTicks = Array.from(xTickIndices)
      .sort((a, b) => a - b)
      .map((i) => points[i]);

    const hasNegative = values.some((v) => v < 0);
    const lowestPoint = points.find((p) => p.isLowest) || null;
    const warningY =
      lowThresholdPence > 0 && lowThresholdPence >= minVal && lowThresholdPence <= maxVal
        ? yForValue(lowThresholdPence)
        : null;

    const holidayPoints = points.filter((p) => p.holidays.length > 0);

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      plotW,
      plotH,
      points,
      linePath,
      areaPath,
      zeroY: baselineY >= padTop && baselineY <= padTop + plotH ? baselineY : null,
      clampedBaseY,
      warningY,
      xTicks,
      yTicks,
      hasNegative,
      lowestPoint,
      holidayPoints,
      yForValue,
    };
  }, [months, lowThresholdPence, lowestMonthKey, markersByMonth, compact]);

  if (!chart) return null;

  const activePoint =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < chart.points.length
      ? chart.points[hoveredIdx]
      : null;

  const resolveIndexFromPointer = (clientX) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return null;
    const svgX = ((clientX - rect.left) / rect.width) * chart.width;
    const ratio = (svgX - chart.padLeft) / chart.plotW;
    const clamped = Math.max(0, Math.min(1, ratio));
    return Math.round(clamped * (chart.points.length - 1));
  };

  const handlePointer = (e) => {
    const idx = resolveIndexFromPointer(e.clientX);
    if (idx !== null) {
      setHoveredIdx(idx);
    }
  };

  const handleClick = (e) => {
    const idx = resolveIndexFromPointer(e.clientX);
    if (idx !== null) {
      setHoveredIdx(idx);
      if (onSelectMonth) {
        onSelectMonth(chart.points[idx].monthKey);
      }
    }
  };

  const posClipId = `pos-clip-${uid}`;
  const negClipId = `neg-clip-${uid}`;
  const posGradId = `pos-grad-${uid}`;
  const negGradId = `neg-grad-${uid}`;

  // Place tooltip on the opposite horizontal side of the hovered point (CSP-safe: zero inline style).
  const tooltipOnLeft = activePoint ? activePoint.idx >= chart.points.length / 2 : false;

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-hairline bg-white dark:border-slate-800 dark:bg-[#121820]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-4 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <h2 className="text-[15px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          {!compact && onSelectMonth && (
            <span className="hidden text-xs text-slate-400 sm:inline dark:text-slate-500">
              Hover to inspect · Click to jump
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          {!compact && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal-700 dark:bg-teal-400" />
                Closing balance
              </span>
              {lowThresholdPence > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3 bg-amber-500" />
                  Warning ({formatGBPCompact(lowThresholdPence)})
                </span>
              )}
              {chart.holidayPoints.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rotate-45 bg-sky-500 dark:bg-sky-400" />
                  Holiday start
                </span>
              )}
              {chart.lowestPoint && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      chart.lowestPoint.value < 0 ? 'bg-rose-600' : 'bg-amber-600'
                    }`}
                  />
                  Low: {formatGBPCompact(chart.lowestPoint.value)} ({chart.lowestPoint.monthLabel})
                </span>
              )}
            </>
          )}
          {headerAction}
        </div>
      </div>

      {subHeader && (
        <div className="border-b border-hairline bg-surface-subtle px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/50">
          {subHeader}
        </div>
      )}

      <div className="relative flex flex-1 items-center p-4 sm:px-5 sm:py-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          role="img"
          aria-label="Projected monthly closing balance trend"
          className={`h-auto w-full touch-pan-y select-none ${onSelectMonth ? 'cursor-pointer' : 'cursor-crosshair'}`}
        >
          <defs>
            <linearGradient id={posGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f4c3a" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#0f4c3a" stopOpacity="0.01" />
            </linearGradient>
            <linearGradient id={negGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#e11d48" stopOpacity="0.04" />
              <stop offset="100%" stopColor="#e11d48" stopOpacity="0.28" />
            </linearGradient>
            <clipPath id={posClipId}>
              <rect
                x={chart.padLeft}
                y={0}
                width={chart.plotW + 2}
                height={Math.max(0, chart.clampedBaseY)}
              />
            </clipPath>
            <clipPath id={negClipId}>
              <rect
                x={chart.padLeft}
                y={chart.clampedBaseY}
                width={chart.plotW + 2}
                height={Math.max(0, chart.height - chart.clampedBaseY)}
              />
            </clipPath>
          </defs>

          {/* Horizontal grid & rounded GBP Y labels */}
          {chart.yTicks.map((val) => {
            const y = chart.yForValue(val);
            return (
              <g key={val}>
                <line
                  x1={chart.padLeft}
                  y1={y}
                  x2={chart.width - chart.padRight}
                  y2={y}
                  className="stroke-hairline dark:stroke-slate-800"
                  strokeWidth="1"
                />
                <text
                  x={chart.padLeft - 10}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-slate-400 text-[10.5px] tabular-nums dark:fill-slate-500"
                >
                  {formatGBPCompact(val)}
                </text>
              </g>
            );
          })}

          {/* Subtle vertical holiday marker hairlines */}
          {chart.holidayPoints.map((p) => (
            <line
              key={`hol-line-${p.monthKey}`}
              x1={p.x}
              y1={chart.padTop}
              x2={p.x}
              y2={chart.padTop + chart.plotH}
              className="stroke-sky-200/80 dark:stroke-sky-900/60"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
          ))}

          {/* Zero balance reference line */}
          {chart.zeroY !== null && (
            <line
              x1={chart.padLeft}
              y1={chart.zeroY}
              x2={chart.width - chart.padRight}
              y2={chart.zeroY}
              className={
                chart.hasNegative
                  ? 'stroke-rose-400 dark:stroke-rose-500/80'
                  : 'stroke-slate-300 dark:stroke-slate-700'
              }
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />
          )}

          {/* Low balance warning line */}
          {chart.warningY !== null && (
            <line
              x1={chart.padLeft}
              y1={chart.warningY}
              x2={chart.width - chart.padRight}
              y2={chart.warningY}
              className="stroke-amber-500/80 dark:stroke-amber-400/70"
              strokeWidth="1.25"
              strokeDasharray="3 3"
            />
          )}

          {/* Positive clipped area & line */}
          <g clipPath={`url(#${posClipId})`}>
            <path d={chart.areaPath} fill={`url(#${posGradId})`} />
            <path
              d={chart.linePath}
              fill="none"
              className="stroke-teal-700 dark:stroke-teal-400"
              strokeWidth="2.25"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </g>

          {/* Negative clipped area & line */}
          {chart.hasNegative && (
            <g clipPath={`url(#${negClipId})`}>
              <path d={chart.areaPath} fill={`url(#${negGradId})`} />
              <path
                d={chart.linePath}
                fill="none"
                className="stroke-rose-600 dark:stroke-rose-400"
                strokeWidth="2.25"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          )}

          {/* Holiday start diamond markers along curve */}
          {chart.holidayPoints.map((p) => {
            const isPlannedOnly = p.holidays.every((h) => h.status === 'Planned');
            return (
              <rect
                key={`hol-dot-${p.monthKey}`}
                x={p.x - 3.2}
                y={p.y - 3.2}
                width="6.4"
                height="6.4"
                transform={`rotate(45 ${p.x.toFixed(1)} ${p.y.toFixed(1)})`}
                className={
                  isPlannedOnly
                    ? 'fill-violet-500 stroke-white dark:stroke-[#121820]'
                    : 'fill-sky-500 stroke-white dark:stroke-[#121820]'
                }
                strokeWidth="1.25"
              />
            );
          })}

          {/* Lowest point indicator */}
          {chart.lowestPoint && (
            <circle
              cx={chart.lowestPoint.x}
              cy={chart.lowestPoint.y}
              r="4.5"
              className={
                chart.lowestPoint.value < 0
                  ? 'fill-rose-600 stroke-white dark:stroke-[#121820]'
                  : 'fill-amber-500 stroke-white dark:stroke-[#121820]'
              }
              strokeWidth="1.75"
            />
          )}

          {/* Active hover/touch crosshair + focus ring */}
          {activePoint && (
            <g>
              <line
                x1={activePoint.x}
                y1={chart.padTop}
                x2={activePoint.x}
                y2={chart.padTop + chart.plotH}
                className="stroke-slate-400 dark:stroke-slate-500"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="6.5"
                className={
                  activePoint.value < 0
                    ? 'fill-rose-500/20'
                    : 'fill-teal-700/20 dark:fill-teal-400/20'
                }
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="4"
                className={
                  activePoint.value < 0
                    ? 'fill-rose-600 stroke-white dark:stroke-[#121820]'
                    : 'fill-teal-700 stroke-white dark:fill-teal-400 dark:stroke-[#121820]'
                }
                strokeWidth="1.75"
              />
            </g>
          )}

          {/* X-axis month labels */}
          {chart.xTicks.map((tick, idx) => (
            <text
              key={tick.monthKey}
              x={tick.x}
              y={chart.height - 7}
              textAnchor={
                idx === 0 ? 'start' : idx === chart.xTicks.length - 1 ? 'end' : 'middle'
              }
              className="fill-slate-400 text-[10.5px] dark:fill-slate-500"
            >
              {tick.monthLabel}
            </text>
          ))}

          {/* Full-plot interactive hit area */}
          <rect
            x={chart.padLeft}
            y={chart.padTop}
            width={chart.plotW}
            height={chart.plotH}
            fill="transparent"
            onPointerDown={handlePointer}
            onPointerMove={handlePointer}
            onPointerLeave={() => setHoveredIdx(null)}
            onClick={handleClick}
          />
        </svg>

        {/* Floating Tooltip Card (CSP-safe: Tailwind alignment only, no inline style) */}
        {activePoint && (
          <div
            className={`pointer-events-none absolute top-4 z-10 w-56 rounded-xl border border-hairline bg-white/95 p-3 text-xs shadow-lg backdrop-blur-xs dark:border-slate-700 dark:bg-slate-900/95 ${
              tooltipOnLeft ? 'left-5 sm:left-16' : 'right-5'
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2 dark:border-slate-800">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {activePoint.monthLabel}
              </span>
              <span
                className={`font-bold tabular-nums ${
                  activePoint.value < 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : lowThresholdPence > 0 && activePoint.value < lowThresholdPence
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-teal-800 dark:text-teal-300'
                }`}
              >
                {formatGBP(activePoint.value)}
              </span>
            </div>

            <div className="mt-2 space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Contributions</span>
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  +{formatGBP(activePoint.contributionPence)}
                </span>
              </div>
              {activePoint.adjustmentsPence !== 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Adjustments</span>
                  <span
                    className={
                      activePoint.adjustmentsPence > 0
                        ? 'font-medium text-emerald-700 dark:text-emerald-400'
                        : 'font-medium text-rose-700 dark:text-rose-400'
                    }
                  >
                    {activePoint.adjustmentsPence > 0 ? '+' : ''}
                    {formatGBP(activePoint.adjustmentsPence)}
                  </span>
                </div>
              )}
              {activePoint.projectedInterestPence > 0 && (
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Est. interest</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    +{formatGBP(activePoint.projectedInterestPence)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Expenses due</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {activePoint.expensesPence > 0 ? `-${formatGBP(activePoint.expensesPence)}` : '—'}
                </span>
              </div>
            </div>

            {activePoint.holidays.length > 0 && (
              <div className="mt-2 space-y-1 border-t border-hairline pt-2 dark:border-slate-800">
                {activePoint.holidays.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center gap-1.5 truncate text-xs font-medium text-sky-700 dark:text-sky-300"
                  >
                    <span className="h-1.5 w-1.5 shrink-0 rotate-45 bg-current" />
                    <span className="truncate">{h.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
