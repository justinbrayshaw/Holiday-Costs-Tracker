import React from 'react';

/**
 * Animated loading placeholder block matching light and dark mode surfaces.
 */
export function SkeletonBlock({ className = 'h-4 w-full' }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-md bg-slate-200/80 dark:bg-slate-800/80 ${className}`}
    />
  );
}

/**
 * Full-screen branded skeleton while initial session status is checked.
 */
export function AppBootSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading application"
      className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas px-4 dark:bg-[#0b0f14]"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-lg font-bold text-white shadow-xs">
        £
      </div>
      <div className="w-40 space-y-2">
        <SkeletonBlock className="h-3 w-full" />
        <SkeletonBlock className="mx-auto h-2.5 w-24" />
      </div>
    </div>
  );
}

/**
 * Skeleton layout mimicking DashboardPage while data loads.
 */
export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-36" />
          <SkeletonBlock className="h-4 w-56" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock className="h-9 w-28 rounded-lg" />
          <SkeletonBlock className="h-9 w-28 rounded-lg" />
          <SkeletonBlock className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <SkeletonBlock className="h-3 w-28" />
            <SkeletonBlock className="h-7 w-32" />
            <SkeletonBlock className="h-3 w-40" />
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="mb-4 h-5 w-40" />
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="flex items-center justify-between gap-4">
              <SkeletonBlock className="h-4 w-44" />
              <SkeletonBlock className="h-4 w-24" />
              <SkeletonBlock className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton layout mimicking ProjectionsPage while data loads.
 */
export function ProjectionsSkeleton() {
  return (
    <div role="status" aria-label="Loading projections" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-48" />
          <SkeletonBlock className="h-4 w-72" />
        </div>
        <SkeletonBlock className="h-9 w-72 rounded-lg" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="h-4 w-44" />
        <div className="mt-3 flex flex-wrap gap-2">
          <SkeletonBlock className="h-9 w-40 rounded-lg" />
          <SkeletonBlock className="h-9 w-44 rounded-lg" />
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <SkeletonBlock className="mb-3 h-4 w-36" />
        <SkeletonBlock className="h-44 w-full rounded-lg" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="space-y-3">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="flex items-center justify-between gap-4">
              <SkeletonBlock className="h-4 w-28" />
              <SkeletonBlock className="h-4 w-20" />
              <SkeletonBlock className="h-4 w-24" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Skeleton layout for expense table/card rows inside HolidaysExpensesPage.
 */
export function ExpenseListSkeleton({ rows = 5 }) {
  return (
    <div role="status" aria-label="Loading expenses" className="divide-y divide-slate-100 dark:divide-slate-800">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBlock className="h-4 w-48" />
            <SkeletonBlock className="h-3 w-32" />
          </div>
          <SkeletonBlock className="hidden h-4 w-20 sm:block" />
          <SkeletonBlock className="h-5 w-16 rounded-full" />
          <SkeletonBlock className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton layout for contribution / adjustment rows inside SavingsAdjustmentsPage.
 */
export function TableRowsSkeleton({ rows = 3 }) {
  return (
    <div role="status" aria-label="Loading records" className="divide-y divide-slate-100 dark:divide-slate-800">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 px-5 py-3.5">
          <div className="space-y-2">
            <SkeletonBlock className="h-4 w-36" />
            <SkeletonBlock className="h-3 w-24" />
          </div>
          <SkeletonBlock className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

/**
 * Skeleton layout for Settings form fields while loading.
 */
export function SettingsFormSkeleton() {
  return (
    <div role="status" aria-label="Loading settings" className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-28" />
          <SkeletonBlock className="h-9 w-full rounded-lg" />
        </div>
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-9 w-full rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-32" />
          <SkeletonBlock className="h-9 w-full rounded-lg" />
        </div>
        <div className="space-y-2">
          <SkeletonBlock className="h-3.5 w-32" />
          <SkeletonBlock className="h-9 w-full rounded-lg" />
        </div>
      </div>
      <SkeletonBlock className="h-9 w-36 rounded-lg" />
    </div>
  );
}
