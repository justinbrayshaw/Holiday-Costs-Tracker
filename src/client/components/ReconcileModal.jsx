import React, { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  formatGBP,
  poundsInputToPence,
  todayUk,
  ukToIso,
} from '../utils/formatters.js';

/**
 * Interactive bank reconciliation assistant.
 * Compares the actual bank balance against the projected cash balance as of `targetDate`
 * (excluding unpaid bills and later-dated items so mid-month checks stay accurate).
 */
export default function ReconcileModal({ isOpen, onClose, plannedIds = [], onSaved }) {
  const [targetBalance, setTargetBalance] = useState('');
  const [targetDate, setTargetDate] = useState(todayUk());
  const [description, setDescription] = useState('Bank balance reconciliation');
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTargetBalance('');
    setTargetDate(todayUk());
    setDescription('Bank balance reconciliation');
    setPreview(null);
    setError('');
  }, [isOpen]);

  const handlePreview = async (e) => {
    e.preventDefault();
    setError('');
    setPreview(null);
    try {
      const balancePence = poundsInputToPence(targetBalance);
      const dateIso = ukToIso(targetDate);
      setLoadingPreview(true);
      const res = await api.previewReconcile({
        target_balance_pence: balancePence,
        target_date: dateIso,
        plannedIds,
      });
      setPreview(res.preview);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    setError('');
    try {
      const balancePence = poundsInputToPence(targetBalance);
      const dateIso = ukToIso(targetDate);
      setCommitting(true);
      await api.commitReconcile({
        target_balance_pence: balancePence,
        target_date: dateIso,
        description: description.trim() || 'Bank balance reconciliation',
        plannedIds,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Reconcile with Bank Balance">
      <div className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Enter your actual holiday savings bank balance to check the difference against your
          projected balance as of that date (excluding unpaid bills and later-dated items) and
          create a reconciliation adjustment if needed.
        </p>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handlePreview} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="reconcile-balance"
                className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Actual Bank Balance (£) <span className="text-rose-500">*</span>
              </label>
              <input
                id="reconcile-balance"
                type="text"
                inputMode="decimal"
                required
                value={targetBalance}
                onChange={(e) => {
                  setTargetBalance(cleanCurrencyInput(e.target.value, { allowNegative: true }));
                  setPreview(null);
                }}
                placeholder="e.g. 3740.00"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>

            <UkDateInput
              id="reconcile-date"
              label="As of Date"
              value={targetDate}
              onChange={(val) => {
                setTargetDate(val);
                setPreview(null);
              }}
              required
            />
          </div>

          <div>
            <label
              htmlFor="reconcile-description"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Description
            </label>
            <input
              id="reconcile-description"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loadingPreview}
              className="rounded-lg border border-teal-700 px-4 py-2 text-sm font-medium text-teal-700 hover:bg-teal-50 disabled:opacity-50 dark:border-teal-500 dark:text-teal-400 dark:hover:bg-teal-950/50"
            >
              {loadingPreview ? 'Calculating...' : 'Calculate Difference'}
            </button>
          </div>
        </form>

        {preview && (
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div className="text-slate-600 dark:text-slate-400">
                Projected Balance (As of {targetDate}):
              </div>
              <div className="text-right font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {formatGBP(preview.projectedBalanceAsOfDatePence)}
              </div>
              {(preview.unpaidThroughMonthCount > 0 ||
                preview.futurePaidInMonthCount > 0 ||
                preview.futureAdjustmentsInMonthCount > 0) && (
                <>
                  <div className="text-slate-600 dark:text-slate-400">
                    {preview.monthLabel} Projected Closing (After Unpaid/Later Items):
                  </div>
                  <div className="text-right font-medium text-slate-900 tabular-nums dark:text-slate-100">
                    {formatGBP(preview.projectedClosingBalancePence)}
                  </div>
                </>
              )}
              <div className="text-slate-600 dark:text-slate-400">Actual Bank Balance:</div>
              <div className="text-right font-medium text-slate-900 tabular-nums dark:text-slate-100">
                {formatGBP(preview.targetBalancePence)}
              </div>
              <div className="border-t border-slate-200 pt-2 font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-200">
                Reconciliation Adjustment:
              </div>
              <div
                className={`border-t border-slate-200 pt-2 text-right font-semibold tabular-nums dark:border-slate-700 ${
                  preview.differencePence > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : preview.differencePence < 0
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {preview.differencePence > 0 ? '+' : ''}
                {formatGBP(preview.differencePence)}
              </div>
            </div>

            {(preview.unpaidThroughMonthCount > 0 ||
              preview.futurePaidInMonthCount > 0 ||
              preview.futureAdjustmentsInMonthCount > 0) && (
              <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/50 dark:text-sky-200">
                {preview.unpaidThroughMonthCount > 0 && (
                  <span>
                    <strong>{preview.unpaidThroughMonthCount} unpaid</strong> expense(s) totalling{' '}
                    <strong>{formatGBP(preview.unpaidThroughMonthPence)}</strong>
                    {preview.unpaidPriorCount > 0
                      ? ` (${preview.unpaidPriorCount} overdue from earlier months, ${preview.unpaidInMonthCount} in ${preview.monthLabel})`
                      : ` due in ${preview.monthLabel}`}{' '}
                    are excluded from the as-of-date comparison because they haven&apos;t left your
                    bank account yet.{' '}
                  </span>
                )}
                {preview.futurePaidInMonthCount > 0 && (
                  <span>
                    <strong>{preview.futurePaidInMonthCount} paid</strong> expense(s) dated after{' '}
                    {targetDate} ({formatGBP(preview.futurePaidInMonthPence)}) are also excluded.{' '}
                  </span>
                )}
                {preview.futureAdjustmentsInMonthCount > 0 && (
                  <span>
                    <strong>{preview.futureAdjustmentsInMonthCount} adjustment(s)</strong> dated
                    after {targetDate} ({preview.futureAdjustmentsInMonthPence > 0 ? '+' : ''}
                    {formatGBP(preview.futureAdjustmentsInMonthPence)}) are also excluded.{' '}
                  </span>
                )}
                <span>
                  Your {preview.monthLabel} end-of-month closing projection will be{' '}
                  <strong className="tabular-nums">
                    {formatGBP(preview.projectedClosingBalancePence + preview.differencePence)}
                  </strong>
                  .
                </span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                disabled={committing || preview.differencePence === 0}
                onClick={handleCommit}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {committing
                  ? 'Saving...'
                  : preview.differencePence === 0
                    ? 'Already Reconciled'
                    : 'Create Reconciliation Adjustment'}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
