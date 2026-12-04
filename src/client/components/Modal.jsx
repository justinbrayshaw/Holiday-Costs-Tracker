import React, { useEffect, useId, useRef } from 'react';
import { XIcon } from './Icons.jsx';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

// Track stacked open modals so nested dialogs don't prematurely unlock body scroll.
let openModalCount = 0;

/**
 * Persistent accessible modal dialog with Escape-key dismissal, keyboard focus trap,
 * trigger focus restoration on close, background scroll lock, and motion-safe transition.
 * Backdrop clicks are intentionally ignored so unsaved form input is never lost.
 */
export default function Modal({ isOpen, onClose, title, children, maxWidth = 'max-w-lg' }) {
  const titleId = useId();
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return undefined;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    openModalCount += 1;
    document.body.classList.add('overflow-hidden');

    // Move focus into the dialog on open if not already inside.
    const focusTimer = requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      if (dialog.contains(document.activeElement)) return;
      const focusables = dialog.querySelectorAll(FOCUSABLE_SELECTOR);
      // Prefer first form input/select/textarea inside the body over the close button if present.
      const preferred = Array.from(focusables).find(
        (el) => el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA'
      );
      const target = preferred || focusables[0] || dialog;
      if (target && typeof target.focus === 'function') {
        target.focus();
      }
    });

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;

      const focusables = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el.getClientRects().length > 0
      );
      if (focusables.length === 0) {
        e.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (e.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.classList.remove('overflow-hidden');
      }
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        prev.focus();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-2 backdrop-blur-[1px] sm:items-center sm:p-4 dark:bg-black/70">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`animate-modal-panel w-full ${maxWidth} rounded-xl border border-hairline bg-white shadow-xl focus:outline-none dark:border-slate-800 dark:bg-[#121820]`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="flex items-center justify-between border-b border-hairline px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800">
          <h3 id={titleId} className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus:ring-2 focus:ring-teal-600/30 focus:outline-none dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[82vh] overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
      </div>
    </div>
  );
}
