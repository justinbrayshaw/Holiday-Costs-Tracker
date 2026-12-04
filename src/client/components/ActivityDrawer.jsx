import React, { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { formatGBP } from '../utils/formatters.js';
import { SkeletonBlock } from './Skeleton.jsx';
import {
  ActivityIcon,
  LuggageIcon,
  PiggyBankIcon,
  ReceiptIcon,
  ScaleIcon,
  XIcon,
} from './Icons.jsx';

function formatActivityTime(sqliteUtc) {
  if (!sqliteUtc) return '';
  // SQLite `datetime('now')` produces `YYYY-MM-DD HH:MM:SS` in UTC
  const iso = sqliteUtc.includes('T') ? sqliteUtc : `${sqliteUtc.replace(' ', 'T')}Z`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return sqliteUtc;

  const diffMs = Date.now() - dt.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function EntityIcon({ type }) {
  if (type === 'holiday') {
    return <LuggageIcon className="h-4 w-4 text-sky-600 dark:text-sky-400" />;
  }
  if (type === 'expense') {
    return <ReceiptIcon className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
  }
  if (type === 'contribution') {
    return <PiggyBankIcon className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />;
  }
  return <ScaleIcon className="h-4 w-4 text-teal-600 dark:text-teal-400" />;
}

/**
 * Slide-over Recent Activity drawer giving two-user visibility into the 15 latest
 * created or updated holidays, expenses, contribution rules, and adjustments.
 */
export default function ActivityDrawer({
  isOpen,
  onClose,
  onSelectItem,
  refreshKey,
}) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    const controller = new AbortController();
    setLoading(true);
    setError('');
    api
      .getActivity({ signal: controller.signal })
      .then((res) => setItems(res.items || []))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, refreshKey, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px] dark:bg-black/60"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Recent Activity"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-sm flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ActivityIcon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recent activity"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {loading && items.length === 0 ? (
            <div className="space-y-3 p-4">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-44" />
                  <SkeletonBlock className="h-3 w-32" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="p-4 text-xs text-rose-700 dark:text-rose-400">{error}</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No recent activity yet.
            </div>
          ) : (
            items.map((item) => (
              <button
                key={`${item.entityType}-${item.entityId}-${item.timestamp}`}
                type="button"
                onClick={() => {
                  onSelectItem?.(item);
                  onClose();
                }}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800">
                  <EntityIcon type={item.entityType} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.title}
                    </span>
                    {item.amountPence !== null && item.amountPence !== undefined && (
                      <span
                        className={`shrink-0 text-xs font-semibold tabular-nums ${
                          item.amountPence >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {item.amountPence > 0 ? '+' : ''}
                        {formatGBP(item.amountPence)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {item.subtitle}
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400 dark:text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {item.action}
                    </span>
                    <span>{formatActivityTime(item.timestamp)}</span>
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
