import React from 'react';

const TONE_FILLS = {
  teal: 'fill-teal-700 dark:fill-teal-400',
  emerald: 'fill-emerald-600 dark:fill-emerald-400',
  sky: 'fill-sky-600 dark:fill-sky-400',
  amber: 'fill-amber-500 dark:fill-amber-400',
  rose: 'fill-rose-600 dark:fill-rose-400',
  indigo: 'fill-indigo-600 dark:fill-indigo-400',
};

/**
 * CSP-safe horizontal progress bar built with SVG geometry attributes (zero inline `style`).
 */
export default function ProgressBar({
  percent = 0,
  tone = 'teal',
  heightClass = 'h-1.5',
  label = 'Progress',
}) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const fillClass = TONE_FILLS[tone] || TONE_FILLS.teal;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`w-full overflow-hidden rounded-full bg-[#eaedf2] dark:bg-slate-800 ${heightClass}`}
    >
      <svg
        viewBox="0 0 100 6"
        preserveAspectRatio="none"
        className="block h-full w-full"
        aria-hidden="true"
      >
        {clamped > 0 && (
          <rect x="0" y="0" width={clamped} height="6" rx="3" className={fillClass} />
        )}
      </svg>
    </div>
  );
}
