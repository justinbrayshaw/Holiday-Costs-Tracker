import React, { useState } from 'react';
import Modal from './Modal.jsx';
import ConfirmModal from './ConfirmModal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import { todayUk, ukToIso } from '../utils/formatters.js';
import { CalendarIcon, CheckIcon, LuggageIcon, TrashIcon, XIcon } from './Icons.jsx';

/**
 * Sticky floating bulk-action bar shown when 1+ expenses are selected on HolidaysExpensesPage.
 * Supports Mark Paid, Move to Holiday/General, Shift Due Dates (unpaid only), and Delete.
 */
export default function BulkActionBar({
  selectedIds = [],
  unpaidSelectedCount = 0,
  holidays = [],
  onClearSelection,
  onCompleted,
}) {
  const [activeDialog, setActiveDialog] = useState(null); // 'mark_paid' | 'move' | 'shift_dates' | 'delete'
  const [datePaid, setDatePaid] = useState(todayUk());
  const [targetHolidayId, setTargetHolidayId] = useState('');
  const [shiftAmount, setShiftAmount] = useState('7');
  const [shiftUnit, setShiftUnit] = useState('days');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (selectedIds.length === 0) return null;

  const openDialog = (kind) => {
    setError('');
    if (kind === 'mark_paid') setDatePaid(todayUk());
    if (kind === 'move') setTargetHolidayId('');
    if (kind === 'shift_dates') {
      setShiftAmount('7');
      setShiftUnit('days');
    }
    setActiveDialog(kind);
  };

  const closeDialog = () => {
    if (busy) return;
    setActiveDialog(null);
    setError('');
  };

  const runBulk = async (payload, successMsgBuilder) => {
    setBusy(true);
    setError('');
    try {
      const res = await api.bulkExpenses({ ids: selectedIds, ...payload });
      setActiveDialog(null);
      onClearSelection();
      onCompleted?.(successMsgBuilder(res));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleMarkPaid = (e) => {
    e.preventDefault();
    try {
      const iso = ukToIso(datePaid);
      runBulk(
        { action: 'mark_paid', date_paid: iso },
        (res) => `Marked ${res.updatedCount} expense(s) as paid`
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleMove = (e) => {
    e.preventDefault();
    runBulk(
      {
        action: 'move',
        holiday_id: targetHolidayId === '' ? null : Number(targetHolidayId),
      },
      (res) => `Moved ${res.updatedCount} expense(s)`
    );
  };

  const handleShiftDates = (e) => {
    e.preventDefault();
    const parsedAmount = Number(shiftAmount);
    if (!Number.isInteger(parsedAmount) || parsedAmount === 0) {
      setError('Enter a non-zero whole number (use negative to move earlier)');
      return;
    }
    runBulk(
      { action: 'shift_dates', amount: parsedAmount, unit: shiftUnit },
      (res) =>
        res.skippedPaidCount > 0
          ? `Shifted ${res.updatedCount} unpaid expense(s) (${res.skippedPaidCount} paid unchanged)`
          : `Shifted ${res.updatedCount} unpaid expense(s) by ${parsedAmount > 0 ? '+' : ''}${parsedAmount} ${shiftUnit}`
    );
  };

  const handleDelete = () => {
    runBulk({ action: 'delete' }, (res) => `Deleted ${res.deletedCount} expense(s)`);
  };

  return (
    <>
      <div
        role="region"
        aria-label="Bulk expense actions"
        className="fixed inset-x-3 bottom-20 z-30 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200 bg-white/95 px-3.5 py-2.5 text-slate-900 shadow-lg ring-1 ring-slate-900/5 backdrop-blur-sm md:bottom-5 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 dark:ring-white/10"
      >
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-teal-700 px-2.5 py-0.5 text-xs font-bold tabular-nums text-white dark:bg-teal-600">
            {selectedIds.length}
          </span>
          <span className="text-xs font-medium text-slate-700 dark:text-slate-200">selected</span>
          <button
            type="button"
            onClick={onClearSelection}
            aria-label="Clear selection"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <XIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => openDialog('mark_paid')}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-2xs hover:bg-emerald-700"
          >
            <CheckIcon className="h-3.5 w-3.5" />
            <span>Mark Paid</span>
          </button>
          <button
            type="button"
            onClick={() => openDialog('move')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <LuggageIcon className="h-3.5 w-3.5" />
            <span>Move</span>
          </button>
          <button
            type="button"
            onClick={() => openDialog('shift_dates')}
            disabled={unpaidSelectedCount === 0}
            title={
              unpaidSelectedCount === 0
                ? 'Only unpaid expenses can have due dates shifted'
                : 'Shift due dates on unpaid selected expenses'
            }
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <CalendarIcon className="h-3.5 w-3.5" />
            <span>Shift Dates</span>
          </button>
          <button
            type="button"
            onClick={() => openDialog('delete')}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
          >
            <TrashIcon className="h-3.5 w-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>

      {/* Bulk Mark Paid Dialog */}
      <Modal
        isOpen={activeDialog === 'mark_paid'}
        onClose={closeDialog}
        title={`Mark ${selectedIds.length} Expenses as Paid`}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleMarkPaid} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}
          <UkDateInput
            id="bulk-date-paid"
            label="Date Paid"
            value={datePaid}
            onChange={setDatePaid}
            required
            helperText="Applied to all selected expenses."
          />
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={closeDialog}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Confirm Paid'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Move Dialog */}
      <Modal
        isOpen={activeDialog === 'move'}
        onClose={closeDialog}
        title={`Move ${selectedIds.length} Expenses`}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleMove} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}
          <div>
            <label
              htmlFor="bulk-move-holiday"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Destination Bucket
            </label>
            <select
              id="bulk-move-holiday"
              value={targetHolidayId}
              onChange={(e) => setTargetHolidayId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">General / Non-Holiday</option>
              {holidays.map((h) => (
                <option key={h.id} value={String(h.id)}>
                  {h.name} ({h.status})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={closeDialog}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? 'Moving...' : 'Move Selected'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Shift Due Dates Dialog */}
      <Modal
        isOpen={activeDialog === 'shift_dates'}
        onClose={closeDialog}
        title="Shift Due Dates"
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleShiftDates} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Shifts <strong>estimated due dates</strong> on{' '}
            <strong>{unpaidSelectedCount} unpaid</strong> selected expense(s). Already-paid expenses
            are left untouched. Use negative numbers to shift earlier.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="bulk-shift-amount"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Shift By (±)
              </label>
              <input
                id="bulk-shift-amount"
                type="number"
                required
                value={shiftAmount}
                onChange={(e) => setShiftAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="bulk-shift-unit"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Unit
              </label>
              <select
                id="bulk-shift-unit"
                value={shiftUnit}
                onChange={(e) => setShiftUnit(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
                <option value="months">Months</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="button"
              onClick={closeDialog}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {busy ? 'Shifting...' : 'Apply Shift'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Bulk Delete Confirm */}
      <ConfirmModal
        isOpen={activeDialog === 'delete'}
        onClose={closeDialog}
        onConfirm={handleDelete}
        title={`Delete ${selectedIds.length} Expenses`}
        message={`Permanently delete ${selectedIds.length} selected expense(s)? This cannot be undone.`}
        confirmLabel={`Delete ${selectedIds.length}`}
        busy={busy}
      />
    </>
  );
}
