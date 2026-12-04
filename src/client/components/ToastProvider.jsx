import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangleIcon, CheckCircleIcon, UndoIcon, XIcon } from './Icons.jsx';

const ToastContext = createContext(null);

let nextToastId = 1;

/**
 * Global toast notification provider supporting auto-dismiss, manual close,
 * dark mode styling, and optional action buttons (such as Undo on Mark Paid/Unpaid).
 */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    ({ type = 'success', message, actionLabel = null, onAction = null, duration } = {}) => {
      if (!message) return null;
      const id = nextToastId++;
      const ms = duration ?? (actionLabel ? 6500 : 4000);

      setToasts((prev) => {
        // Keep at most 4 stacked toasts visible at once.
        const next = [...prev, { id, type, message, actionLabel, onAction }];
        if (next.length > 4) {
          const removed = next.shift();
          const oldTimer = timersRef.current.get(removed.id);
          if (oldTimer) {
            clearTimeout(oldTimer);
            timersRef.current.delete(removed.id);
          }
        }
        return next;
      });

      if (ms > 0) {
        const timer = setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, ms);
        timersRef.current.set(id, timer);
      }

      return id;
    },
    []
  );

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current.values()) {
        clearTimeout(timer);
      }
      timersRef.current.clear();
    };
  }, []);

  const api = useMemo(
    () => ({
      showToast,
      dismissToast,
      success: (message, opts = {}) => showToast({ type: 'success', message, ...opts }),
      error: (message, opts = {}) => showToast({ type: 'error', message, ...opts }),
      info: (message, opts = {}) => showToast({ type: 'info', message, ...opts }),
    }),
    [showToast, dismissToast]
  );

  const handleAction = async (toast) => {
    dismissToast(toast.id);
    if (!toast.onAction) return;
    try {
      await toast.onAction();
    } catch (err) {
      showToast({
        type: 'error',
        message: err?.message || 'Action failed',
      });
    }
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed inset-x-3 bottom-20 z-50 flex flex-col gap-2 sm:right-5 sm:left-auto sm:w-96 md:bottom-5"
      >
        {toasts.map((toast) => {
          const toneClasses =
            toast.type === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-100'
              : toast.type === 'info'
                ? 'border-slate-300 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
                : 'border-emerald-300 bg-white text-slate-900 dark:border-emerald-800/80 dark:bg-slate-900 dark:text-slate-100';

          const iconColor =
            toast.type === 'error'
              ? 'text-rose-600 dark:text-rose-400'
              : toast.type === 'info'
                ? 'text-teal-600 dark:text-teal-400'
                : 'text-emerald-600 dark:text-emerald-400';

          return (
            <div
              key={toast.id}
              role="status"
              className={`animate-toast-in pointer-events-auto flex items-center gap-3 rounded-xl border px-3.5 py-3 text-sm shadow-lg backdrop-blur-xs ${toneClasses}`}
            >
              <span className={`shrink-0 ${iconColor}`}>
                {toast.type === 'error' ? (
                  <AlertTriangleIcon className="h-4 w-4" />
                ) : (
                  <CheckCircleIcon className="h-4 w-4" />
                )}
              </span>

              <span className="min-w-0 flex-1 text-xs font-medium leading-snug sm:text-sm">
                {toast.message}
              </span>

              {toast.actionLabel && toast.onAction && (
                <button
                  type="button"
                  onClick={() => handleAction(toast)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-800 focus:ring-2 focus:ring-teal-500/40 focus:outline-none"
                >
                  <UndoIcon className="h-3.5 w-3.5" />
                  {toast.actionLabel}
                </button>
              )}

              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <XIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST = {
  showToast: () => null,
  dismissToast: () => {},
  success: () => null,
  error: () => null,
  info: () => null,
};

/**
 * Access global toast notifications (`toast.success`, `toast.error`, `toast.info`).
 */
export function useToast() {
  return useContext(ToastContext) || NOOP_TOAST;
}
