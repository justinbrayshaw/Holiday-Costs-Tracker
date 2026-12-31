import React, { useEffect, useState } from 'react';
import Modal from './Modal.jsx';
import PasswordInput from './PasswordInput.jsx';
import { api } from '../utils/api.js';
import { formatGBP, isoToUk } from '../utils/formatters.js';
import { AlertTriangleIcon } from './Icons.jsx';

/**
 * Guarded Step-2 confirmation dialog for JSON backup restore.
 * Displays side-by-side record counts, anchor comparison, warnings,
 * explicit overwrite confirmation checkbox, and current passphrase verification.
 */
export default function RestoreBackupModal({
  isOpen,
  onClose,
  backupPayload,
  preview,
  confirmationMode = 'passphrase',
  onRestored,
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');

  const isTypedMode = confirmationMode === 'typed';

  useEffect(() => {
    if (!isOpen) return;
    setConfirmed(false);
    setCurrentPassword('');
    setConfirmText('');
    setError('');
  }, [isOpen, preview]);

  if (!preview || !backupPayload) return null;

  const rows = [
    { label: 'Holidays', current: preview.currentCounts.holidays, incoming: preview.incomingCounts.holidays },
    { label: 'Expenses', current: preview.currentCounts.expenses, incoming: preview.incomingCounts.expenses },
    {
      label: 'Contribution Rules',
      current: preview.currentCounts.contributions,
      incoming: preview.incomingCounts.contributions,
    },
    {
      label: 'One-Off Adjustments',
      current: preview.currentCounts.adjustments,
      incoming: preview.incomingCounts.adjustments,
    },
  ];

  const isConfirmInputValid = isTypedMode
    ? confirmText.trim().toUpperCase() === 'RESTORE'
    : currentPassword.length > 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!confirmed) {
      setError('Please tick the confirmation box before restoring');
      return;
    }
    if (isTypedMode && confirmText.trim().toUpperCase() !== 'RESTORE') {
      setError('Please type RESTORE to confirm');
      return;
    }
    setRestoring(true);
    try {
      const payload = isTypedMode
        ? { backup: backupPayload, confirm: true, confirm_text: confirmText.trim() }
        : { backup: backupPayload, confirm: true, current_password: currentPassword };
      const res = await api.restoreBackup(payload);
      onRestored?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Confirm JSON Backup Restore" maxWidth="max-w-lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <strong>Destructive replacement:</strong> All current holidays, expenses, contribution
            rules, and adjustments will be replaced with this backup inside an atomic transaction.
            {isTypedMode ? (
              <>
                {' '}
                Only your household&apos;s ledger is affected, and a safety backup snapshot is saved
                automatically before restoring.
              </>
            ) : (
              <>
                {' '}
                Your current Access ID &amp; passphrase will be preserved, and a safety{' '}
                <code>.db</code> snapshot will be written automatically if backup storage is
                writable.
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Incoming Anchor Summary */}
        <div className="rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
          <div className="flex flex-wrap justify-between gap-2">
            <span>
              <strong>Backup Anchor:</strong>{' '}
              <span className="tabular-nums">
                {formatGBP(preview.incomingAnchor.starting_balance_pence)}
              </span>{' '}
              on <span className="tabular-nums">{isoToUk(preview.incomingAnchor.starting_balance_date)}</span>
            </span>
            {preview.exportedAt && (
              <span className="text-slate-500 dark:text-slate-400">
                Exported: {new Date(preview.exportedAt).toLocaleString('en-GB')}
              </span>
            )}
          </div>
        </div>

        {/* Side-by-Side Comparison Table */}
        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Table</th>
                <th className="px-3 py-2 text-right">Current DB</th>
                <th className="px-3 py-2 text-right">Incoming Backup</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">
                    {r.label}
                  </td>
                  <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400">
                    {r.current}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-teal-700 dark:text-teal-300">
                    {r.incoming}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {preview.warnings?.length > 0 && (
          <div className="space-y-1 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
            <div className="font-semibold">Notes:</div>
            {preview.warnings.map((w, i) => (
              <div key={i}>• {w}</div>
            ))}
          </div>
        )}

        {isTypedMode ? (
          <div>
            <label
              htmlFor="restore-confirm-text"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Type <code>RESTORE</code> to confirm <span className="text-rose-500">*</span>
            </label>
            <input
              id="restore-confirm-text"
              type="text"
              required
              autoComplete="off"
              placeholder="RESTORE"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        ) : (
          <div>
            <label
              htmlFor="restore-current-password"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Current Passphrase <span className="text-rose-500">*</span>
            </label>
            <PasswordInput
              id="restore-current-password"
              required
              autoComplete="current-password"
              placeholder="Verify passphrase to proceed"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
        )}

        <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-rose-600"
          />
          <span>
            I understand this will replace all current financial records with the backup file above.
          </span>
        </label>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            disabled={restoring}
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={restoring || !confirmed || !isConfirmInputValid}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {restoring ? 'Restoring...' : 'Restore Backup'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
