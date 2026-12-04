import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api.js';
import {
  formatGBP,
  formatReconciledStatus,
  isoToUk,
  todayIso,
} from '../utils/formatters.js';
import ContributionModal from '../components/ContributionModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import { TableRowsSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import { ClockIcon, PlusIcon, ScaleIcon } from '../components/Icons.jsx';

const RULE_STATUS_BADGE = {
  Active:
    'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-400/30',
  Upcoming:
    'bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-400/30',
  Past:
    'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-600/40',
};

function ContributionStatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${RULE_STATUS_BADGE[status] || RULE_STATUS_BADGE.Past}`}
    >
      {status}
    </span>
  );
}

/**
 * Savings Contribution schedule and One-Off Adjustments ledger page.
 */
export default function SavingsAdjustmentsPage({
  startingBalanceDate = null,
  onOpenAddAdjustment,
  onOpenEditAdjustment,
  onOpenReconcile,
  onDataChanged,
  refreshKey,
}) {
  const toast = useToast();
  const [contributions, setContributions] = useState([]);
  const [adjustments, setAdjustments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [contribModal, setContribModal] = useState({ open: false, contribution: null });
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    Promise.all([
      api.getContributions({ signal: controller.signal }),
      api.getAdjustments({ signal: controller.signal }),
    ])
      .then(([cRes, aRes]) => {
        setContributions(cRes.contributions);
        setAdjustments(aRes.adjustments);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [refreshKey]);

  const { ruleStatusById, reconStatus } = useMemo(() => {
    const today = todayIso();
    const currentMonthStart = `${today.slice(0, 7)}-01`;
    const sorted = [...contributions].sort((a, b) =>
      a.effective_from.localeCompare(b.effective_from)
    );
    let activeId = null;
    for (const rule of sorted) {
      if (rule.effective_from <= currentMonthStart) {
        activeId = rule.id;
      }
    }
    const statusMap = new Map();
    for (const rule of contributions) {
      if (rule.effective_from > currentMonthStart) {
        statusMap.set(rule.id, 'Upcoming');
      } else if (rule.id === activeId) {
        statusMap.set(rule.id, 'Active');
      } else {
        statusMap.set(rule.id, 'Past');
      }
    }

    let latestRecon = null;
    for (const adj of adjustments) {
      if (adj.type === 'Bank Reconciliation' && adj.adjustment_date) {
        if (!latestRecon || adj.adjustment_date > latestRecon) {
          latestRecon = adj.adjustment_date;
        }
      }
    }

    return {
      ruleStatusById: statusMap,
      reconStatus: formatReconciledStatus(latestRecon, today),
    };
  }, [contributions, adjustments]);

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    const isContribution = confirmTarget.kind === 'contribution';
    setDeleting(true);
    setError('');
    try {
      if (isContribution) {
        await api.deleteContribution(confirmTarget.item.id);
      } else {
        await api.deleteAdjustment(confirmTarget.item.id);
      }
      setConfirmTarget(null);
      onDataChanged();
      toast.success(isContribution ? 'Contribution rule deleted' : 'Adjustment deleted');
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
            Savings &amp; adjustments
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage recurring 1st-of-month savings changes, interest, bonuses, refunds, and bank
            reconciliations.
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap">
            <button
              type="button"
              onClick={() => setContribModal({ open: true, contribution: null })}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-hairline-strong bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PlusIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Contribution Change</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddAdjustment}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] border border-hairline-strong bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <PlusIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              <span>Add Adjustment</span>
            </button>
            <button
              type="button"
              onClick={onOpenReconcile}
              className="inline-flex items-center justify-center gap-1.5 rounded-[9px] bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
            >
              <ScaleIcon className="h-4 w-4 shrink-0" />
              <span>Reconcile Bank Balance</span>
            </button>
          </div>
          {!loading && (
            <span
              className={`inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                reconStatus.isStale
                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-600/20 ring-inset dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-400/30'
                  : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 ring-inset dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-400/30'
              }`}
            >
              <ClockIcon className="h-3 w-3" />
              {reconStatus.label}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Monthly Contribution Schedule */}
      <div className="overflow-hidden rounded-xl border border-hairline bg-white dark:border-slate-800 dark:bg-[#121820]">
        <div className="flex items-center justify-between border-b border-hairline px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Monthly Savings Contribution Schedule
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Each rule applies on the 1st of every month until superseded by a newer rule.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setContribModal({ open: true, contribution: null })}
            className="text-sm font-medium text-teal-700 hover:text-teal-900 dark:text-teal-400 dark:hover:text-teal-300"
          >
            + Add Rule
          </button>
        </div>

        <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
          {loading && contributions.length === 0 ? (
            <TableRowsSkeleton rows={2} />
          ) : contributions.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No monthly contribution rules defined yet.
            </div>
          ) : (
            contributions.map((rule) => (
              <div key={rule.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatGBP(rule.monthly_amount_pence)}/mo
                    </span>
                    <ContributionStatusBadge status={ruleStatusById.get(rule.id)} />
                  </div>
                  <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    From {isoToUk(rule.effective_from)}
                    {rule.notes && <> · {rule.notes}</>}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setContribModal({ open: true, contribution: rule })}
                    className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmTarget({ kind: 'contribution', item: rule })}
                    className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:text-rose-400"
                  >
                    Del
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-hairline bg-surface-subtle text-[13px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3">Effective from</th>
                <th className="px-4 py-3 text-right">Monthly amount</th>
                <th className="px-4 py-3">Notes</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && contributions.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-0">
                    <TableRowsSkeleton rows={2} />
                  </td>
                </tr>
              ) : contributions.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-5 py-6 text-center text-slate-500 dark:text-slate-400"
                  >
                    No monthly contribution rules defined yet.
                  </td>
                </tr>
              ) : (
                contributions.map((rule) => (
                  <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-5 py-3 font-medium text-slate-900 tabular-nums dark:text-slate-100">
                      <div className="flex items-center gap-2">
                        <span>{isoToUk(rule.effective_from)}</span>
                        <ContributionStatusBadge status={ruleStatusById.get(rule.id)} />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatGBP(rule.monthly_amount_pence)}/mo
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {rule.notes || '—'}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setContribModal({ open: true, contribution: rule })}
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmTarget({ kind: 'contribution', item: rule })}
                          className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          Del
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* One-Off Adjustments Ledger */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              One-Off Adjustments Ledger
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Interest, bonus payments, refunds, and manual bank reconciliation entries.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddAdjustment}
            className="text-sm font-medium text-teal-700 hover:text-teal-900 dark:text-teal-400 dark:hover:text-teal-300"
          >
            + Add Adjustment
          </button>
        </div>

        <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
          {loading && adjustments.length === 0 ? (
            <TableRowsSkeleton rows={3} />
          ) : adjustments.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No one-off adjustments logged yet.
            </div>
          ) : (
            adjustments.map((adj) => {
              const isPreAnchor = Boolean(
                startingBalanceDate && adj.adjustment_date < startingBalanceDate
              );
              return (
                <div key={adj.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {adj.description}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>
                          {isoToUk(adj.adjustment_date)} · {adj.type}
                        </span>
                        {isPreAnchor && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            Pre-anchor
                          </span>
                        )}
                      </div>
                    </div>
                    <div
                      className={`shrink-0 font-semibold tabular-nums ${
                        adj.amount_pence >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {adj.amount_pence >= 0 ? '+' : ''}
                      {formatGBP(adj.amount_pence)}
                    </div>
                  </div>
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenEditAdjustment(adj)}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmTarget({ kind: 'adjustment', item: adj })}
                      className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:text-rose-400"
                    >
                      Del
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && adjustments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-0">
                    <TableRowsSkeleton rows={3} />
                  </td>
                </tr>
              ) : adjustments.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-5 py-6 text-center text-slate-500 dark:text-slate-400"
                  >
                    No one-off adjustments logged yet.
                  </td>
                </tr>
              ) : (
                adjustments.map((adj) => {
                  const isPreAnchor = Boolean(
                    startingBalanceDate && adj.adjustment_date < startingBalanceDate
                  );
                  return (
                    <tr key={adj.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="px-5 py-3 text-slate-700 tabular-nums dark:text-slate-300">
                        <div className="flex items-center gap-1.5">
                          <span>{isoToUk(adj.adjustment_date)}</span>
                          {isPreAnchor && (
                            <span
                              title="Dated before your anchor date; already reflected in opening balance"
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                            >
                              Pre-anchor
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {adj.type}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {adj.description}
                        </div>
                        {adj.notes && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {adj.notes}
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-semibold tabular-nums ${
                          adj.amount_pence >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {adj.amount_pence >= 0 ? '+' : ''}
                        {formatGBP(adj.amount_pence)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenEditAdjustment(adj)}
                            className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTarget({ kind: 'adjustment', item: adj })}
                            className="rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/50"
                          >
                            Del
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ContributionModal
        isOpen={contribModal.open}
        onClose={() => setContribModal({ open: false, contribution: null })}
        contribution={contribModal.contribution}
        onSaved={() => {
          onDataChanged();
          toast.success(
            contribModal.contribution ? 'Contribution rule updated' : 'Contribution rule added'
          );
        }}
      />

      <ConfirmModal
        isOpen={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirmDelete}
        title={
          confirmTarget?.kind === 'contribution'
            ? 'Delete Contribution Rule'
            : 'Delete Adjustment'
        }
        message={
          confirmTarget?.kind === 'contribution'
            ? `Delete monthly contribution rule starting ${isoToUk(confirmTarget.item.effective_from)} (${formatGBP(confirmTarget.item.monthly_amount_pence)})?`
            : confirmTarget
              ? `Delete adjustment "${confirmTarget.item.description}" (${formatGBP(confirmTarget.item.amount_pence)})?`
              : ''
        }
        busy={deleting}
      />
    </div>
  );
}
