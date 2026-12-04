import React, { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import { api } from '../utils/api.js';
import { cleanCurrencyInput, penceToInputStr, poundsInputToPence } from '../utils/formatters.js';

const MONTH_OPTIONS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

/**
 * Modal form for creating or editing a 1st-of-month recurring savings contribution rule.
 */
export default function ContributionModal({ isOpen, onClose, contribution, onSaved }) {
  const isEdit = Boolean(contribution);
  const [month, setMonth] = useState('01');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (contribution) {
      const [y, m] = contribution.effective_from.split('-');
      setYear(y);
      setMonth(m);
      setAmount(penceToInputStr(contribution.monthly_amount_pence));
      setNotes(contribution.notes || '');
    } else {
      const now = new Date();
      setMonth(String(now.getMonth() + 1).padStart(2, '0'));
      setYear(String(now.getFullYear()));
      setAmount('');
      setNotes('');
    }
  }, [isOpen, contribution]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const yearNum = Number(year);
      if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
        throw new Error('Please enter a valid 4-digit year');
      }
      const amountPence = poundsInputToPence(amount);
      if (amountPence < 0) {
        throw new Error('Monthly amount cannot be negative (use £0.00 to pause)');
      }

      const payload = {
        effective_from: `${year}-${month}-01`,
        monthly_amount_pence: amountPence,
        notes: notes.trim(),
      };

      setSaving(true);
      if (isEdit) {
        await api.updateContribution(contribution.id, payload);
      } else {
        await api.createContribution(payload);
      }
      onSaved();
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
      title={isEdit ? 'Edit Contribution Rule' : 'Add Contribution Rule'}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="contrib-month"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Effective From (1st of Month)
          </label>
          <div className="grid grid-cols-2 gap-3">
            <select
              id="contrib-month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>
                  1st {m.label}
                </option>
              ))}
            </select>
            <input
              id="contrib-year"
              aria-label="Effective year"
              type="number"
              min="2000"
              max="2100"
              required
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="contrib-amount"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Monthly Contribution (£) <span className="text-rose-500">*</span>
          </label>
          <input
            id="contrib-amount"
            type="text"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(cleanCurrencyInput(e.target.value))}
            placeholder="e.g. 1300.00"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Enter 0.00 to pause contributions.
          </p>
        </div>

        <div>
          <label
            htmlFor="contrib-notes"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Notes
          </label>
          <input
            id="contrib-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional note..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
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
            {saving ? 'Saving...' : 'Save Rule'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
