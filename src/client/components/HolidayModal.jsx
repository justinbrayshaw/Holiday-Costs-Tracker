import React, { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  isoToUk,
  penceToInputStr,
  poundsInputToPence,
  ukToIso,
} from '../utils/formatters.js';
import {
  computeSuggestedStarterDueIso,
  resolveStarterTemplates,
} from '../utils/starterExpenseTemplates.js';
import { CategoryIcon } from './Icons.jsx';

/**
 * Modal form for adding or editing a Holiday bucket, including optional Target Budget (£)
 * and per-category Quick-Add starter expense checkboxes when creating a new trip.
 */
export default function HolidayModal({
  isOpen,
  onClose,
  holiday,
  statuses,
  categories = [],
  onSaved,
}) {
  const isEdit = Boolean(holiday);
  const [name, setName] = useState('');
  const [destination, setDestination] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState('Planned');
  const [budget, setBudget] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedStarterKeys, setSelectedStarterKeys] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const starterTemplates = useMemo(() => resolveStarterTemplates(categories), [categories]);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSelectedStarterKeys([]);
    if (holiday) {
      setName(holiday.name || '');
      setDestination(holiday.destination || '');
      setStartDate(isoToUk(holiday.start_date));
      setEndDate(isoToUk(holiday.end_date));
      setStatus(holiday.status || 'Planned');
      setBudget(holiday.budget_pence != null ? penceToInputStr(holiday.budget_pence) : '');
      setNotes(holiday.notes || '');
    } else {
      setName('');
      setDestination('');
      setStartDate('');
      setEndDate('');
      setStatus(statuses[0] || 'Planned');
      setBudget('');
      setNotes('');
    }
  }, [isOpen, holiday, statuses]);

  const toggleStarterKey = (key) => {
    setSelectedStarterKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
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

      const budgetPence = budget.trim() === '' ? null : poundsInputToPence(budget);
      if (budgetPence !== null && budgetPence < 0) {
        throw new Error('Target budget cannot be negative');
      }

      setSaving(true);
      const payload = {
        name: name.trim(),
        destination: destination.trim(),
        start_date: startIso,
        end_date: endIso,
        status,
        budget_pence: budgetPence,
        notes: notes.trim(),
      };

      if (isEdit) {
        const res = await api.updateHoliday(holiday.id, payload);
        onSaved?.({ holiday: res?.holiday || holiday, createdStarterExpenses: [] });
      } else {
        const res = await api.createHoliday(payload);
        const createdHoliday = res?.holiday || null;
        let createdStarterExpenses = [];

        if (createdHoliday && selectedStarterKeys.length > 0) {
          const chosen = starterTemplates.filter((tpl) => selectedStarterKeys.includes(tpl.key));
          const batchPayload = chosen.map((tpl) => ({
            holiday_id: createdHoliday.id,
            category: tpl.resolvedCategory,
            description: tpl.description,
            estimated_cost_pence: null,
            cost_pence: 0,
            is_paid: 0,
            estimated_due_date: computeSuggestedStarterDueIso(startIso, tpl.daysBeforeStart),
            date_paid: null,
            notes: '',
          }));
          const batchRes = await api.createExpensesBatch(batchPayload);
          createdStarterExpenses = batchRes?.expenses || [];
        }

        onSaved?.({ holiday: createdHoliday, createdStarterExpenses });
      }
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const starterCount = selectedStarterKeys.length;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Edit Holiday' : 'Add Holiday'}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="holiday-name"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Holiday Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="holiday-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. 2027 October Spain"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="holiday-destination"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Destination
            </label>
            <input
              id="holiday-destination"
              type="text"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="e.g. Valencia, Spain"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
          <div>
            <label
              htmlFor="holiday-status"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Status
            </label>
            <select
              id="holiday-status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UkDateInput
            id="holiday-start-date"
            label="Start Date"
            value={startDate}
            onChange={setStartDate}
            required
          />
          <UkDateInput
            id="holiday-end-date"
            label="End Date"
            value={endDate}
            onChange={setEndDate}
            required
          />
        </div>

        <div>
          <label
            htmlFor="holiday-budget"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Target Budget (£)
          </label>
          <input
            id="holiday-budget"
            type="text"
            inputMode="decimal"
            value={budget}
            onChange={(e) => setBudget(cleanCurrencyInput(e.target.value))}
            placeholder="Optional spending ceiling (e.g. 2500.00)"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Informational goal ceiling only — actual expenses drive balance projections.
          </p>
        </div>

        <div>
          <label
            htmlFor="holiday-notes"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Notes
          </label>
          <textarea
            id="holiday-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional trip notes..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        {status === 'Cancelled' && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300">
            Cancelled holidays keep any <strong>Paid</strong> sunk costs in your projections and
            exclude remaining <strong>Unpaid</strong> items.
          </p>
        )}

        {!isEdit && (
          <div className="space-y-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Quick-Add Starter Expenses (optional)
              </span>
              <div className="flex items-center gap-2 font-medium">
                <button
                  type="button"
                  onClick={() => setSelectedStarterKeys(starterTemplates.map((t) => t.key))}
                  className="text-teal-700 hover:underline dark:text-teal-400"
                >
                  Select all
                </button>
                {starterCount > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStarterKeys([])}
                      className="text-slate-500 hover:underline dark:text-slate-400"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {starterTemplates.map((tpl) => {
                const checked = selectedStarterKeys.includes(tpl.key);
                return (
                  <label
                    key={tpl.key}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-medium transition ${
                      checked
                        ? 'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700 dark:bg-teal-950/60 dark:text-teal-200'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleStarterKey(tpl.key)}
                      className="h-3.5 w-3.5 rounded accent-teal-700"
                    />
                    <CategoryIcon category={tpl.resolvedCategory} className="h-3.5 w-3.5 opacity-80" />
                    <span>{tpl.label}</span>
                  </label>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tick only the expense types relevant to this trip (e.g. Hotels &amp; Travel Money for
              a staycation). After saving, you&apos;ll be prompted to fill in their dates and
              amounts.
            </p>
          </div>
        )}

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
              ? 'Saving...'
              : isEdit
                ? 'Save Changes'
                : starterCount > 0
                  ? `Add Holiday & ${starterCount} ${starterCount === 1 ? 'Expense' : 'Expenses'}`
                  : 'Add Holiday'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
