import React, { useEffect, useMemo, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  cleanCurrencyInput,
  isoToUk,
  penceToInputStr,
  poundsInputToPence,
  todayUk,
  ukToIso,
} from '../utils/formatters.js';

/**
 * Modal form for creating or editing a one-off adjustment (interest, bonus, refund, etc.).
 */
export default function AdjustmentModal({
  isOpen,
  onClose,
  adjustment,
  adjustmentTypes,
  onSaved,
}) {
  const isEdit = Boolean(adjustment);
  const [adjustmentDate, setAdjustmentDate] = useState(todayUk());
  const [type, setType] = useState('Interest');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const typeOptions = useMemo(() => {
    if (type && !adjustmentTypes.includes(type)) {
      return [type, ...adjustmentTypes];
    }
    return adjustmentTypes;
  }, [adjustmentTypes, type]);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (adjustment) {
      setAdjustmentDate(isoToUk(adjustment.adjustment_date));
      setType(adjustment.type || adjustmentTypes[0] || 'Interest');
      setAmount(penceToInputStr(adjustment.amount_pence));
      setDescription(adjustment.description || '');
      setNotes(adjustment.notes || '');
    } else {
      setAdjustmentDate(todayUk());
      setType(adjustmentTypes[0] || 'Interest');
      setAmount('');
      setDescription('');
      setNotes('');
    }
  }, [isOpen, adjustment, adjustmentTypes]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const dateIso = ukToIso(adjustmentDate);
      const amountPence = poundsInputToPence(amount);
      if (amountPence === 0) {
        throw new Error('Adjustment amount cannot be zero');
      }

      setSaving(true);
      const payload = {
        adjustment_date: dateIso,
        type,
        amount_pence: amountPence,
        description: description.trim(),
        notes: notes.trim(),
      };

      if (isEdit) {
        await api.updateAdjustment(adjustment.id, payload);
      } else {
        await api.createAdjustment(payload);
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
      title={isEdit ? 'Edit Adjustment' : 'Add One-Off Adjustment'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <UkDateInput
            id="adjustment-date"
            label="Date"
            value={adjustmentDate}
            onChange={setAdjustmentDate}
            required
          />

          <div>
            <label
              htmlFor="adjustment-type"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Type
            </label>
            <select
              id="adjustment-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {typeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="adjustment-amount"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Amount (£) <span className="text-rose-500">*</span>
          </label>
          <input
            id="adjustment-amount"
            type="text"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(cleanCurrencyInput(e.target.value, { allowNegative: true }))}
            placeholder="Positive adds money (e.g. 12.50), negative subtracts (e.g. -25.00)"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Positive = money in (interest, bonus, refund). Negative = money out / correction.
          </p>
        </div>

        <div>
          <label
            htmlFor="adjustment-description"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Description <span className="text-rose-500">*</span>
          </label>
          <input
            id="adjustment-description"
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Monthly interest, Refund, Bonus top-up"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        <div>
          <label
            htmlFor="adjustment-notes"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Notes
          </label>
          <textarea
            id="adjustment-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
            {saving ? 'Saving...' : isEdit ? 'Save Changes' : 'Add Adjustment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
