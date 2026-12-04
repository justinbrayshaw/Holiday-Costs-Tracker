import React, { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  formatGBP,
  isoToUk,
  penceToInputStr,
  poundsInputToPence,
  todayUk,
  ukToIso,
} from '../utils/formatters.js';

/**
 * Quick-action modal to mark an expense Paid with its actual settlement date and final cost.
 */
export default function MarkPaidModal({ isOpen, onClose, expense, onSaved }) {
  const [datePaid, setDatePaid] = useState(todayUk());
  const [finalCost, setFinalCost] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen || !expense) return;
    setError('');
    setDatePaid(expense.date_paid ? isoToUk(expense.date_paid) : todayUk());
    setFinalCost(penceToInputStr(expense.cost_pence));
  }, [isOpen, expense]);

  if (!expense) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const costPence = poundsInputToPence(finalCost);
      if (costPence < 0) throw new Error('Cost cannot be negative');
      const datePaidIso = ukToIso(datePaid);

      setSaving(true);
      const res = await api.toggleExpensePaid(expense.id, {
        is_paid: 1,
        date_paid: datePaidIso,
        cost_pence: costPence,
      });
      onSaved?.({ previousExpense: expense, updatedExpense: res.expense });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Mark Expense as Paid" maxWidth="max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/70">
          <div className="font-medium text-slate-900 dark:text-slate-100">{expense.description}</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Placeholder Due Date: {isoToUk(expense.estimated_due_date)}
            {expense.estimated_cost_pence != null && (
              <> · Original Estimate: {formatGBP(expense.estimated_cost_pence)}</>
            )}
          </div>
        </div>

        <UkDateInput
          id="mark-paid-date"
          label="Actual Date Paid"
          value={datePaid}
          onChange={setDatePaid}
          required
          helperText="Projection will shift to this month instead of the placeholder due date."
        />

        <div>
          <label
            htmlFor="mark-paid-cost"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Final Actual Cost (£) <span className="text-rose-500">*</span>
          </label>
          <input
            id="mark-paid-cost"
            type="text"
            inputMode="decimal"
            required
            value={finalCost}
            onChange={(e) => setFinalCost(cleanCurrencyInput(e.target.value))}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
          {expense.estimated_cost_pence != null && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Original estimate ({formatGBP(expense.estimated_cost_pence)}) stays saved for
              comparison.
            </p>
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
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Confirm Paid'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
