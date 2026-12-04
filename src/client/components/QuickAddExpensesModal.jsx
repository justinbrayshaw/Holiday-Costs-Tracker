import React, { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  isoToUk,
  poundsInputToPence,
  ukToIso,
} from '../utils/formatters.js';
import {
  computeSuggestedStarterDueUk,
  resolveStarterTemplates,
} from '../utils/starterExpenseTemplates.js';
import { CategoryPill } from './Icons.jsx';

/**
 * Quick-Add modal letting users tick individual standard holiday expense types
 * (Flights, Hotels, Travel Money, Car Hire, Airport Transfers), optionally enter
 * initial estimates/dates, create them atomically as Unpaid items, and immediately
 * step through reviewing amounts & dates.
 */
export default function QuickAddExpensesModal({
  isOpen,
  onClose,
  holiday,
  categories = [],
  onCreated,
}) {
  const [rows, setRows] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !holiday) return;
    setError('');
    const templates = resolveStarterTemplates(categories);

    const initialRows = templates.map((tpl) => ({
      key: tpl.key,
      checked: false,
      description: tpl.description,
      category: tpl.resolvedCategory,
      dueUk: computeSuggestedStarterDueUk(holiday.start_date, tpl.daysBeforeStart),
      amountInput: '',
    }));
    setRows(initialRows);
  }, [isOpen, holiday, categories]);

  const selectedRows = useMemo(() => rows.filter((r) => r.checked), [rows]);

  if (!holiday) return null;

  const updateRow = (key, patch) => {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const setAllChecked = (checked) => {
    setRows((prev) => prev.map((r) => ({ ...r, checked })));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (selectedRows.length === 0) {
      setError('Tick at least one expense type to add.');
      return;
    }

    try {
      const payloadItems = selectedRows.map((row) => {
        const desc = row.description.trim();
        if (!desc) {
          throw new Error('Each selected expense needs a description.');
        }
        const dueIso = ukToIso(row.dueUk);
        const trimmedAmount = row.amountInput.trim();
        const costPence = trimmedAmount === '' ? 0 : poundsInputToPence(trimmedAmount);
        if (costPence < 0) {
          throw new Error(`Cost for "${desc}" cannot be negative.`);
        }
        return {
          holiday_id: holiday.id,
          category: row.category,
          description: desc,
          estimated_cost_pence: trimmedAmount !== '' && costPence > 0 ? costPence : null,
          cost_pence: costPence,
          is_paid: 0,
          estimated_due_date: dueIso,
          date_paid: null,
          notes: '',
        };
      });

      setSaving(true);
      const res = await api.createExpensesBatch(payloadItems);
      onCreated?.({ holiday, expenses: res.expenses || [] });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Quick-Add Holiday Expenses"
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
          <div>
            Tick the expense types you need for <strong>{holiday.name}</strong> (
            {isoToUk(holiday.start_date)} – {isoToUk(holiday.end_date)}).
          </div>
          <div className="flex items-center gap-2 font-medium">
            <button
              type="button"
              onClick={() => setAllChecked(true)}
              className="text-teal-700 hover:underline dark:text-teal-400"
            >
              Select all 5
            </button>
            <span className="text-slate-300 dark:text-slate-600">·</span>
            <button
              type="button"
              onClick={() => setAllChecked(false)}
              className="text-slate-500 hover:underline dark:text-slate-400"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {rows.map((row) => (
            <div
              key={row.key}
              className={`grid grid-cols-1 items-center gap-2.5 px-3 py-2.5 transition sm:grid-cols-12 ${
                row.checked
                  ? 'bg-white dark:bg-slate-900'
                  : 'bg-slate-50/60 opacity-75 dark:bg-slate-900/40'
              }`}
            >
              <div className="flex items-center gap-2.5 sm:col-span-6">
                <input
                  type="checkbox"
                  id={`quick-add-${row.key}`}
                  checked={row.checked}
                  onChange={(e) => updateRow(row.key, { checked: e.target.checked })}
                  className="h-4 w-4 shrink-0 rounded accent-teal-700"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <input
                    type="text"
                    aria-label={`Description for ${row.category}`}
                    value={row.description}
                    onChange={(e) => updateRow(row.key, { description: e.target.value })}
                    disabled={!row.checked}
                    className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-medium text-slate-900 hover:border-slate-200 focus:border-teal-600 focus:bg-white focus:outline-none disabled:cursor-not-allowed dark:text-slate-100 dark:hover:border-slate-700 dark:focus:bg-slate-800"
                  />
                  <div className="pl-1.5">
                    <CategoryPill category={row.category} />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pl-6 sm:col-span-6 sm:pl-0">
                <div>
                  <label
                    htmlFor={`quick-amt-${row.key}`}
                    className="mb-0.5 block text-[10px] font-medium text-slate-500 uppercase dark:text-slate-400"
                  >
                    Estimate (£)
                  </label>
                  <input
                    id={`quick-amt-${row.key}`}
                    type="text"
                    inputMode="decimal"
                    disabled={!row.checked}
                    placeholder="0.00"
                    value={row.amountInput}
                    onChange={(e) =>
                      updateRow(row.key, { amountInput: cleanCurrencyInput(e.target.value) })
                    }
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`quick-due-${row.key}`}
                    className="mb-0.5 block text-[10px] font-medium text-slate-500 uppercase dark:text-slate-400"
                  >
                    Est. Due (DD/MM/YYYY)
                  </label>
                  <input
                    id={`quick-due-${row.key}`}
                    type="text"
                    disabled={!row.checked}
                    placeholder="DD/MM/YYYY"
                    value={row.dueUk}
                    onChange={(e) => updateRow(row.key, { dueUk: e.target.value })}
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/50"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <p className="rounded-lg border border-teal-200/80 bg-teal-50/60 px-3 py-2 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/30 dark:text-teal-200">
          Leave estimates blank if you are unsure — after adding, you will be prompted to review and
          fill in each item&apos;s exact due date and amount.
        </p>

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
            disabled={saving || selectedRows.length === 0}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {saving
              ? 'Adding...'
              : selectedRows.length === 0
                ? 'Select Expenses to Add'
                : `Add ${selectedRows.length} ${selectedRows.length === 1 ? 'Expense' : 'Expenses'} & Review`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
