import React, { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  addDaysIsoClient,
  addYearsClampedIsoClient,
  daysBetweenIsoClient,
  formatGBP,
  isoToUk,
  ukToIso,
} from '../utils/formatters.js';
import { CategoryPill } from './Icons.jsx';

/**
 * Modal for cloning an existing holiday as a template (auto-preserving trip length,
 * previewing shifted expense dates, and guiding the user straight into reviewing
 * and updating each copied expense's date and amount).
 */
export default function CloneHolidayModal({
  isOpen,
  onClose,
  holiday,
  sourceExpenses = [],
  expenseCount = 0,
  statuses = ['Planned', 'Booked', 'Completed', 'Cancelled'],
  onCloned,
}) {
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState('Planned');
  const [copyExpenses, setCopyExpenses] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const originalTripDays = holiday
    ? Math.max(0, daysBetweenIsoClient(holiday.start_date, holiday.end_date) ?? 0)
    : 0;

  const effectiveExpenseCount = sourceExpenses.length || expenseCount;

  useEffect(() => {
    if (!isOpen || !holiday) return;
    setError('');
    const nextStartIso = addYearsClampedIsoClient(holiday.start_date, 1);
    const nextEndIso = addDaysIsoClient(nextStartIso, originalTripDays);
    setName(`${holiday.name} (Copy)`);
    setStartDate(isoToUk(nextStartIso));
    setEndDate(isoToUk(nextEndIso));
    setStatus('Planned');
    setCopyExpenses(true);
  }, [isOpen, holiday, originalTripDays]);

  const shiftedExpensePreview = useMemo(() => {
    if (!holiday || !copyExpenses || sourceExpenses.length === 0) return [];
    let dayOffset = 0;
    try {
      const nextStartIso = ukToIso(startDate);
      dayOffset = daysBetweenIsoClient(holiday.start_date, nextStartIso) ?? 0;
    } catch {
      return sourceExpenses.map((exp) => ({
        ...exp,
        shiftedDueIso: exp.estimated_due_date,
      }));
    }
    return sourceExpenses.map((exp) => ({
      ...exp,
      shiftedDueIso: addDaysIsoClient(exp.estimated_due_date, dayOffset) || exp.estimated_due_date,
    }));
  }, [holiday, copyExpenses, sourceExpenses, startDate]);

  if (!holiday) return null;

  const handleStartDateChange = (nextUk) => {
    setStartDate(nextUk);
    try {
      const nextStartIso = ukToIso(nextUk);
      const nextEndIso = addDaysIsoClient(nextStartIso, originalTripDays);
      if (nextEndIso) {
        setEndDate(isoToUk(nextEndIso));
      }
    } catch {
      // Wait until valid UK date is entered before auto-updating end date
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const startIso = ukToIso(startDate);
      const endIso = ukToIso(endDate);
      if (endIso < startIso) {
        throw new Error('End date cannot be earlier than start date');
      }

      setSaving(true);
      const res = await api.cloneHoliday(holiday.id, {
        name: name.trim(),
        start_date: startIso,
        end_date: endIso,
        status,
        copy_expenses: copyExpenses,
      });
      onCloned?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const willCopyExpenses = copyExpenses && effectiveExpenseCount > 0;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Clone Holiday as Template" maxWidth="max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
          Cloning <strong>{holiday.name}</strong> ({isoToUk(holiday.start_date)} –{' '}
          {isoToUk(holiday.end_date)} · {originalTripDays}{' '}
          {originalTripDays === 1 ? 'night' : 'nights'}).
        </div>

        <div>
          <label
            htmlFor="clone-holiday-name"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            New Holiday Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="clone-holiday-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UkDateInput
            id="clone-start-date"
            label="New Start Date"
            value={startDate}
            onChange={handleStartDateChange}
            required
          />
          <UkDateInput
            id="clone-end-date"
            label="New End Date"
            value={endDate}
            onChange={setEndDate}
            required
            helperText="Auto-preserves trip length"
          />
        </div>

        <div>
          <label
            htmlFor="clone-status"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Status
          </label>
          <select
            id="clone-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={copyExpenses}
              onChange={(e) => setCopyExpenses(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-teal-700"
            />
            <span>
              <strong className="block text-slate-900 dark:text-slate-100">
                Copy {effectiveExpenseCount} expense {effectiveExpenseCount === 1 ? 'item' : 'items'}{' '}
                as Unpaid estimates
              </strong>
              Shifts each due date to match your new trip dates, resets Paid status, and saves prior
              costs as baseline estimates.
            </span>
          </label>

          {willCopyExpenses && shiftedExpensePreview.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-200 pt-2.5 dark:border-slate-700">
              <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Shifted expenses preview
              </div>
              <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
                {shiftedExpensePreview.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {exp.description}
                      </span>
                      <CategoryPill category={exp.category} />
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isoToUk(exp.shiftedDueIso)}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatGBP(exp.cost_pence)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-teal-800 dark:text-teal-300">
                After cloning, we&apos;ll open the new trip and prompt you to review &amp; update
                each expense&apos;s exact due date and cost.
              </p>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving
              ? 'Cloning...'
              : willCopyExpenses
                ? 'Clone & Review Expenses'
                : 'Clone Holiday'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
