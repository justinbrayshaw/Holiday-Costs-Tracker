import React, { useEffect, useMemo, useState } from 'react';
import { api, downloadApiFile } from '../utils/api.js';
import {
  daysBetweenIsoClient,
  formatFxBadge,
  formatGBP,
  formatGBPCompact,
  formatTripNights,
  getEffectiveIsoDate,
  isoToUk,
  parseExpenseMetadata,
  todayIso,
} from '../utils/formatters.js';
import {
  buildExpenseGoogleCalendarUrl,
  buildHolidayGoogleCalendarUrl,
} from '../utils/calendarLinks.js';
import { ExpensePaidBadge, HolidayStatusBadge } from '../components/StatusBadge.jsx';
import { HolidayBadge, HolidayColorDot, getHolidayColor } from '../components/HolidayBadge.jsx';
import Modal from '../components/Modal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import DropdownMenu from '../components/DropdownMenu.jsx';
import CloneHolidayModal from '../components/CloneHolidayModal.jsx';
import QuickAddExpensesModal from '../components/QuickAddExpensesModal.jsx';
import HolidayFileUploadModal, { formatFileSize } from '../components/HolidayFileUploadModal.jsx';
import HolidayMediaViewerModal from '../components/HolidayMediaViewerModal.jsx';
import BulkActionBar from '../components/BulkActionBar.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { ExpenseListSkeleton } from '../components/Skeleton.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CalendarIcon,
  CategoryPill,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  ExternalLinkIcon,
  FileTextIcon,
  ImageIcon,
  LuggageIcon,
  PaperclipIcon,
  PlusIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
  VideoIcon,
  XIcon,
} from '../components/Icons.jsx';

const CATEGORY_SEGMENT_FILLS = [
  { fill: 'fill-teal-600 dark:fill-teal-400', dot: 'bg-teal-600 dark:bg-teal-400' },
  { fill: 'fill-sky-500 dark:fill-sky-400', dot: 'bg-sky-500 dark:bg-sky-400' },
  { fill: 'fill-indigo-500 dark:fill-indigo-400', dot: 'bg-indigo-500 dark:bg-indigo-400' },
  { fill: 'fill-amber-500 dark:fill-amber-400', dot: 'bg-amber-500 dark:bg-amber-400' },
  { fill: 'fill-emerald-500 dark:fill-emerald-400', dot: 'bg-emerald-500 dark:bg-emerald-400' },
  { fill: 'fill-rose-500 dark:fill-rose-400', dot: 'bg-rose-500 dark:bg-rose-400' },
  { fill: 'fill-violet-500 dark:fill-violet-400', dot: 'bg-violet-500 dark:bg-violet-400' },
  { fill: 'fill-slate-400 dark:fill-slate-500', dot: 'bg-slate-400 dark:bg-slate-500' },
];

/**
 * Decluttered inline primary action + `⋯` overflow DropdownMenu for desktop & mobile expense rows.
 */
function ExpenseActionButtons({
  expense,
  onMarkPaid,
  onMarkUnpaid,
  onEdit,
  onDuplicate,
  onDelete,
}) {
  const googleCalUrl = !expense.is_paid ? buildExpenseGoogleCalendarUrl(expense) : null;

  const menuItems = [
    ...(!expense.is_paid
      ? [
          {
            key: 'edit',
            label: 'Edit expense',
            icon: <EditIcon className="h-3.5 w-3.5" />,
            onClick: () => onEdit(expense),
          },
          ...(googleCalUrl
            ? [
                {
                  key: 'gcal',
                  label: 'Add to Google Calendar',
                  icon: <CalendarIcon className="h-3.5 w-3.5" />,
                  href: googleCalUrl,
                },
              ]
            : []),
        ]
      : [
          {
            key: 'unpay',
            label: 'Mark unpaid',
            icon: <UndoIcon className="h-3.5 w-3.5" />,
            onClick: () => onMarkUnpaid(expense),
          },
        ]),
    ...(onDuplicate
      ? [
          {
            key: 'duplicate',
            label: 'Duplicate',
            icon: <CopyIcon className="h-3.5 w-3.5" />,
            onClick: () => onDuplicate(expense),
          },
        ]
      : []),
    {
      key: 'delete',
      label: 'Delete',
      icon: <TrashIcon className="h-3.5 w-3.5" />,
      danger: true,
      dividerBefore: true,
      onClick: () => onDelete(expense),
    },
  ];

  return (
    <div className="flex items-center justify-end gap-1.5">
      {!expense.is_paid ? (
        <button
          type="button"
          onClick={() => onMarkPaid(expense)}
          className="rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-teal-900 transition-colors hover:border-teal-700 hover:bg-teal-700 hover:text-white dark:border-teal-800 dark:bg-teal-950/70 dark:text-teal-200 dark:hover:bg-teal-700 dark:hover:text-white"
        >
          Mark paid
        </button>
      ) : (
        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="rounded-lg border border-hairline-strong bg-white px-2.5 py-1 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Edit
        </button>
      )}
      <DropdownMenu items={menuItems} label={`More actions for ${expense.description}`} />
    </div>
  );
}

/**
 * Compact chips displaying optional FX conversion metadata and copyable Booking Ref + external link.
 */
function ExpenseMetaChips({ expense, onCopyRef }) {
  const { fx, booking } = useMemo(
    () => parseExpenseMetadata(expense.metadata_json),
    [expense.metadata_json]
  );
  const fxLabel = formatFxBadge(fx);
  if (!fxLabel && !booking) return null;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
      {fxLabel && (
        <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-800 tabular-nums dark:bg-sky-950/60 dark:text-sky-300">
          {fxLabel}
        </span>
      )}
      {booking?.provider && (
        <span className="text-slate-500 dark:text-slate-400">{booking.provider}</span>
      )}
      {booking?.reference && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCopyRef(booking.reference);
          }}
          title="Click to copy booking reference"
          className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <span>Ref: {booking.reference}</span>
          <CopyIcon className="h-2.5 w-2.5 opacity-70" />
        </button>
      )}
      {booking?.url && (
        <a
          href={booking.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-0.5 font-medium text-teal-700 hover:underline dark:text-teal-400"
        >
          <span>Booking</span>
          <ExternalLinkIcon className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

/**
 * Holidays & Expenses management workspace with memoized bucket sidebar,
 * category breakdown bar, Estimate vs. Reality totals, FX/booking metadata,
 * one-click status transitions, Holiday cloning, and multi-select bulk actions.
 */
export default function HolidaysExpensesPage({
  metadata,
  features = null,
  startingBalanceDate = null,
  focusedBucket,
  onChangeFocusedBucket,
  pendingReviewBatch = null,
  onClearPendingReviewBatch = null,
  onOpenAddHoliday,
  onOpenEditHoliday,
  onOpenAddExpense,
  onOpenEditExpense,
  onCloseExpenseModal = null,
  onOpenDuplicateExpense,
  onOpenMarkPaid,
  onDataChanged,
  refreshKey,
}) {
  const toast = useToast();
  const [holidays, setHolidays] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const expensesRef = React.useRef(expenses);
  expensesRef.current = expenses;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [filterPaid, setFilterPaid] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [sortBy, setSortBy] = useState('date-asc');
  const [onlyEstimates, setOnlyEstimates] = useState(false);
  const [showPastHolidays, setShowPastHolidays] = useState(false);

  const [selectedIds, setSelectedIds] = useState([]);
  const [selectedBuckets, setSelectedBuckets] = useState(() =>
    focusedBucket && focusedBucket !== 'all' ? [String(focusedBucket)] : []
  );
  const lastSyncedHashBucketRef = React.useRef(String(focusedBucket || 'all'));
  const [cloneTarget, setCloneTarget] = useState(null);
  const [quickAddTarget, setQuickAddTarget] = useState(null);
  const [reviewQueue, setReviewQueue] = useState(null);
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState(null);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Sync external URL / top-nav / Dashboard deep-link changes into local multi-select bucket state
  useEffect(() => {
    const incoming = String(focusedBucket || 'all');
    if (incoming === lastSyncedHashBucketRef.current) return;
    lastSyncedHashBucketRef.current = incoming;
    setSelectedBuckets(incoming === 'all' ? [] : [incoming]);
  }, [focusedBucket]);

  const selectAllBuckets = () => {
    setSelectedBuckets([]);
    lastSyncedHashBucketRef.current = 'all';
    onChangeFocusedBucket('all');
  };

  const selectSingleBucket = (bucketKey) => {
    const key = String(bucketKey || 'all');
    if (key === 'all') {
      selectAllBuckets();
      return;
    }
    setSelectedBuckets([key]);
    lastSyncedHashBucketRef.current = key;
    onChangeFocusedBucket(key);
  };

  const toggleBucket = (bucketKey) => {
    const key = String(bucketKey);
    const next = selectedBuckets.includes(key)
      ? selectedBuckets.filter((b) => b !== key)
      : [...selectedBuckets, key];
    setSelectedBuckets(next);
    if (next.length === 0) {
      lastSyncedHashBucketRef.current = 'all';
      onChangeFocusedBucket('all');
    } else if (next.length === 1) {
      lastSyncedHashBucketRef.current = next[0];
      onChangeFocusedBucket(next[0]);
    }
  };

  const selectedBucketSet = useMemo(() => new Set(selectedBuckets), [selectedBuckets]);
  const isAllExpensesView = selectedBuckets.length === 0;
  const showRowColorBars = selectedBuckets.length !== 1;

  // Kick off Guided Review automatically when arriving from Add Holiday with ticked starter expenses
  useEffect(() => {
    if (!pendingReviewBatch?.createdExpenses?.length) return;
    const fallbackById = new Map(pendingReviewBatch.createdExpenses.map((e) => [e.id, e]));
    setReviewQueue({
      holidayId: pendingReviewBatch.holidayId,
      sourceLabel: pendingReviewBatch.sourceLabel || 'Starter expenses',
      pendingIds: pendingReviewBatch.createdExpenses.map((e) => e.id),
      totalCount: pendingReviewBatch.createdExpenses.length,
      fallbackById,
    });
    onClearPendingReviewBatch?.();
  }, [pendingReviewBatch, onClearPendingReviewBatch]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    Promise.all([
      api.getHolidays({ signal: controller.signal }),
      api.getExpenses({ signal: controller.signal }),
    ])
      .then(([hRes, eRes]) => {
        setHolidays(hRes.holidays);
        setExpenses(eRes.expenses);
        const validIds = new Set(hRes.holidays.map((h) => String(h.id)));
        setSelectedBuckets((prev) => {
          const pruned = prev.filter((k) => k === 'general' || validIds.has(k));
          return pruned.length === prev.length ? prev : pruned;
        });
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

  // Clear row selection whenever bucket selection or underlying data refreshes
  useEffect(() => {
    setSelectedIds([]);
  }, [selectedBuckets, refreshKey]);

  // Guided Review flow for newly cloned or quick-added expenses
  const startReviewQueue = ({ holidayId, sourceLabel, createdExpenses = [] }) => {
    if (!createdExpenses || createdExpenses.length === 0) return;
    const fallbackById = new Map(createdExpenses.map((e) => [e.id, e]));
    setReviewQueue({
      holidayId,
      sourceLabel,
      pendingIds: createdExpenses.map((e) => e.id),
      totalCount: createdExpenses.length,
      fallbackById,
    });
  };

  const openGuidedReviewItem = (targetId, queueSnapshot) => {
    const liveExpense =
      expensesRef.current.find((e) => e.id === targetId) ||
      queueSnapshot.fallbackById?.get(targetId);
    if (!liveExpense) {
      setReviewQueue(null);
      onCloseExpenseModal?.();
      return;
    }

    const doneCount = queueSnapshot.totalCount - queueSnapshot.pendingIds.length;
    const remainingAfterCurrent = Math.max(0, queueSnapshot.pendingIds.length - 1);

    onOpenEditExpense(liveExpense, {
      currentPosition: Math.min(queueSnapshot.totalCount, doneCount + 1),
      totalCount: queueSnapshot.totalCount,
      remainingAfterCurrent,
      sourceLabel: queueSnapshot.sourceLabel,
      onSavedItem: (savedId, advanceReview) => {
        const nextPending = queueSnapshot.pendingIds.filter((id) => id !== savedId);
        if (nextPending.length === 0) {
          setReviewQueue(null);
          onCloseExpenseModal?.();
          toast.success(`All ${queueSnapshot.totalCount} reviewed expenses updated!`);
          return;
        }
        const nextQueue = { ...queueSnapshot, pendingIds: nextPending };
        setReviewQueue(nextQueue);
        if (advanceReview) {
          openGuidedReviewItem(nextPending[0], nextQueue);
        } else {
          toast.success(`Saved — ${nextPending.length} left to review`);
          onCloseExpenseModal?.();
        }
      },
      onSkip: (skippedId) => {
        const rest = queueSnapshot.pendingIds.filter((id) => id !== skippedId);
        if (rest.length === 0) {
          onCloseExpenseModal?.();
          return;
        }
        const rotated = [...rest, skippedId];
        const nextQueue = { ...queueSnapshot, pendingIds: rotated };
        setReviewQueue(nextQueue);
        openGuidedReviewItem(rotated[0], nextQueue);
      },
    });
  };

  const handleEditExpense = (expense) => {
    if (reviewQueue && reviewQueue.pendingIds.includes(expense.id)) {
      openGuidedReviewItem(expense.id, reviewQueue);
    } else {
      onOpenEditExpense(expense);
    }
  };

  const pendingReviewSet = useMemo(
    () => new Set(reviewQueue?.pendingIds || []),
    [reviewQueue]
  );

  const activeReviewBanner = useMemo(() => {
    if (!reviewQueue || reviewQueue.pendingIds.length === 0) return null;
    if (isAllExpensesView || selectedBucketSet.has(String(reviewQueue.holidayId))) {
      return reviewQueue;
    }
    return null;
  }, [reviewQueue, isAllExpensesView, selectedBucketSet]);

  const holidayById = useMemo(() => new Map(holidays.map((h) => [h.id, h])), [holidays]);

  // Single-pass precomputation of counts, totals, and outstanding £ for all buckets
  const bucketMetrics = useMemo(() => {
    let generalCount = 0;
    let generalUnpaid = 0;
    const byHolidayId = new Map();

    for (const h of holidays) {
      byHolidayId.set(h.id, { count: 0, total: 0, paid: 0, unpaid: 0 });
    }

    for (const e of expenses) {
      if (e.holiday_id === null) {
        generalCount += 1;
        if (!e.is_paid) generalUnpaid += e.cost_pence;
      } else {
        const entry = byHolidayId.get(e.holiday_id) || { count: 0, total: 0, paid: 0, unpaid: 0 };
        entry.count += 1;
        const h = holidayById.get(e.holiday_id);
        const isCancelledUnpaid = h?.status === 'Cancelled' && !e.is_paid;
        if (!isCancelledUnpaid) {
          entry.total += e.cost_pence;
          if (e.is_paid) entry.paid += e.cost_pence;
          else entry.unpaid += e.cost_pence;
        }
        byHolidayId.set(e.holiday_id, entry);
      }
    }

    return { generalCount, generalUnpaid, byHolidayId };
  }, [holidays, expenses, holidayById]);

  const { sidebarHolidays, hiddenHolidayCount } = useMemo(() => {
    const active = holidays.filter((h) => h.status !== 'Completed' && h.status !== 'Cancelled');
    const hidden = holidays.length - active.length;
    if (showPastHolidays || active.length === 0) {
      return { sidebarHolidays: holidays, hiddenHolidayCount: hidden };
    }
    // Always keep any currently-selected holiday visible even if Completed/Cancelled
    const list = holidays.filter(
      (h) =>
        (h.status !== 'Completed' && h.status !== 'Cancelled') ||
        selectedBucketSet.has(String(h.id))
    );
    return { sidebarHolidays: list, hiddenHolidayCount: hidden };
  }, [holidays, showPastHolidays, selectedBucketSet]);

  const bucketExpenses = useMemo(() => {
    if (selectedBucketSet.size === 0) return expenses;
    return expenses.filter((e) => {
      const bucketKey = e.holiday_id === null ? 'general' : String(e.holiday_id);
      return selectedBucketSet.has(bucketKey);
    });
  }, [expenses, selectedBucketSet]);

  const hasActiveFilters = Boolean(
    search.trim() || filterPaid !== 'all' || filterCategory !== 'all' || onlyEstimates
  );

  const clearFilters = () => {
    setSearch('');
    setFilterPaid('all');
    setFilterCategory('all');
    setOnlyEstimates(false);
  };

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = bucketExpenses.filter((e) => {
      if (filterPaid === 'paid' && !e.is_paid) return false;
      if (filterPaid === 'unpaid' && e.is_paid) return false;
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (onlyEstimates && e.estimated_cost_pence === null) return false;
      if (q) {
        const meta = parseExpenseMetadata(e.metadata_json);
        const hay = `${e.description} ${e.category} ${e.notes} ${e.holiday_name || ''} ${meta.booking?.provider || ''} ${meta.booking?.reference || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...matched].sort((a, b) => {
      if (sortBy === 'date-desc') {
        return getEffectiveIsoDate(b).localeCompare(getEffectiveIsoDate(a)) || b.id - a.id;
      }
      if (sortBy === 'cost-desc') {
        return b.cost_pence - a.cost_pence || a.id - b.id;
      }
      if (sortBy === 'cost-asc') {
        return a.cost_pence - b.cost_pence || a.id - b.id;
      }
      if (sortBy === 'category') {
        return (
          a.category.localeCompare(b.category) ||
          getEffectiveIsoDate(a).localeCompare(getEffectiveIsoDate(b))
        );
      }
      if (sortBy === 'status') {
        return a.is_paid - b.is_paid || getEffectiveIsoDate(a).localeCompare(getEffectiveIsoDate(b));
      }
      return getEffectiveIsoDate(a).localeCompare(getEffectiveIsoDate(b)) || a.id - b.id;
    });
  }, [bucketExpenses, filterPaid, filterCategory, sortBy, onlyEstimates, search]);

  const bucketStats = useMemo(() => {
    let total = 0;
    let paid = 0;
    let unpaid = 0;
    let estimatedSum = 0;
    let estimatedActualSum = 0;
    let hasEstimates = false;

    const singleBucketKey = selectedBuckets.length === 1 ? selectedBuckets[0] : null;
    const selectedHoliday =
      singleBucketKey && singleBucketKey !== 'general'
        ? holidayById.get(Number(singleBucketKey))
        : null;

    for (const e of filteredExpenses) {
      const h = e.holiday_id != null ? holidayById.get(e.holiday_id) : null;
      const isCancelledUnpaid = h?.status === 'Cancelled' && !e.is_paid;
      if (isCancelledUnpaid) continue;

      total += e.cost_pence;
      if (e.is_paid) paid += e.cost_pence;
      else unpaid += e.cost_pence;

      if (e.estimated_cost_pence != null) {
        estimatedSum += e.estimated_cost_pence;
        estimatedActualSum += e.cost_pence;
        hasEstimates = true;
      }
    }

    // Category breakdown for the selected holiday (across all non-cancelled items of the holiday)
    const categoryTotals = [];
    let holidayActiveTotal = 0;
    if (selectedHoliday) {
      const map = new Map();
      for (const e of bucketExpenses) {
        if (selectedHoliday.status === 'Cancelled' && !e.is_paid) continue;
        holidayActiveTotal += e.cost_pence;
        map.set(e.category, (map.get(e.category) || 0) + e.cost_pence);
      }
      const sortedCats = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
      let runningX = 0;
      sortedCats.forEach(([cat, amountPence], idx) => {
        const pct = holidayActiveTotal > 0 ? (amountPence / holidayActiveTotal) * 100 : 0;
        const palette = CATEGORY_SEGMENT_FILLS[idx % CATEGORY_SEGMENT_FILLS.length];
        categoryTotals.push({
          category: cat,
          amountPence,
          pct,
          x: runningX,
          fillClass: palette.fill,
          dotClass: palette.dot,
        });
        runningX += pct;
      });
    }

    return {
      selectedHoliday,
      total,
      paid,
      unpaid,
      estimatedSum,
      estimatedActualSum,
      estimatedDeltaPence: estimatedActualSum - estimatedSum,
      hasEstimates,
      holidayActiveTotal,
      categoryTotals,
    };
  }, [filteredExpenses, bucketExpenses, selectedBuckets, holidayById]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const visibleIds = useMemo(() => filteredExpenses.map((e) => e.id), [filteredExpenses]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));

  const unpaidSelectedCount = useMemo(
    () => expenses.filter((e) => selectedSet.has(e.id) && !e.is_paid).length,
    [expenses, selectedSet]
  );

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleCopyRef = async (ref) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(ref);
      }
      toast.info(`Copied ref "${ref}"`);
    } catch {
      toast.info(`Ref: ${ref}`);
    }
  };

  const handleQuickStatus = async (holiday, nextStatus) => {
    setStatusUpdating(true);
    setError('');
    try {
      await api.updateHolidayStatus(holiday.id, nextStatus);
      onDataChanged();
      toast.success(`"${holiday.name}" marked as ${nextStatus}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleMarkUnpaid = async (expense) => {
    setError('');
    try {
      await api.toggleExpensePaid(expense.id, { is_paid: 0 });
      onDataChanged();
      toast.success(`Marked "${expense.description}" as unpaid`, {
        actionLabel: 'Undo',
        onAction: async () => {
          await api.toggleExpensePaid(expense.id, {
            is_paid: 1,
            date_paid: expense.date_paid || undefined,
            cost_pence: expense.cost_pence,
          });
          onDataChanged();
          toast.info(`Restored "${expense.description}" as paid`);
        },
      });
    } catch (err) {
      setError(err.message);
    }
  };

  const confirmDeleteExpense = async () => {
    if (!deleteExpenseTarget) return;
    const desc = deleteExpenseTarget.description;
    setDeleting(true);
    setError('');
    try {
      await api.deleteExpense(deleteExpenseTarget.id);
      setDeleteExpenseTarget(null);
      onDataChanged();
      toast.success(`Deleted "${desc}"`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const confirmDeleteHoliday = async (deleteExpenses) => {
    if (!deleteHolidayTarget) return;
    const deletedKey = String(deleteHolidayTarget.id);
    const name = deleteHolidayTarget.name;
    setDeleting(true);
    setError('');
    try {
      await api.deleteHoliday(deleteHolidayTarget.id, deleteExpenses);
      const remainingBuckets = selectedBuckets.filter((k) => k !== deletedKey);
      setSelectedBuckets(remainingBuckets);
      if (remainingBuckets.length === 0) {
        lastSyncedHashBucketRef.current = 'all';
        onChangeFocusedBucket('all');
      } else if (remainingBuckets.length === 1) {
        lastSyncedHashBucketRef.current = remainingBuckets[0];
        onChangeFocusedBucket(remainingBuckets[0]);
      }
      setDeleteHolidayTarget(null);
      onDataChanged();
      toast.success(`Deleted holiday "${name}"`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const selectedHoliday = bucketStats.selectedHoliday;
  const selectedHolidayId = selectedHoliday?.id ?? null;

  const [holidayFiles, setHolidayFiles] = useState([]);
  const [filesRefreshKey, setFilesRefreshKey] = useState(0);
  const [uploadTarget, setUploadTarget] = useState(null);
  const [viewingMediaFile, setViewingMediaFile] = useState(null);
  const [deleteFileTarget, setDeleteFileTarget] = useState(null);

  useEffect(() => {
    if (!selectedHolidayId) {
      setHolidayFiles([]);
      return undefined;
    }
    const controller = new AbortController();
    api
      .getHolidayFiles(selectedHolidayId, { signal: controller.signal })
      .then((res) => setHolidayFiles(res.files || []))
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setHolidayFiles([]);
        }
      });
    return () => controller.abort();
  }, [selectedHolidayId, filesRefreshKey, refreshKey]);

  const selectedHolidayVideo = useMemo(
    () => holidayFiles.find((f) => f.kind === 'video') || null,
    [holidayFiles]
  );

  const confirmDeleteHolidayFile = async () => {
    if (!deleteFileTarget) return;
    const target = deleteFileTarget;
    setDeleting(true);
    setError('');
    try {
      await api.deleteHolidayFile(target.holiday_id, target.id);
      setDeleteFileTarget(null);
      setFilesRefreshKey((k) => k + 1);
      onDataChanged();
      toast.success(`Deleted "${target.original_name}"`);
    } catch (err) {
      setError(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const defaultHolidayForAdd = selectedHoliday ? selectedHoliday.id : null;
  const selectedHolidayNights = selectedHoliday
    ? daysBetweenIsoClient(selectedHoliday.start_date, selectedHoliday.end_date)
    : null;
  const selectedCostPerNightPence =
    selectedHoliday && selectedHolidayNights > 0 && bucketStats.holidayActiveTotal > 0
      ? Math.round(bucketStats.holidayActiveTotal / selectedHolidayNights)
      : null;
  const isSelectedPastBooked = Boolean(
    selectedHoliday &&
      selectedHoliday.status === 'Booked' &&
      selectedHoliday.end_date <= todayIso()
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
            Holidays &amp; expenses
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track trips, General / Non-Holiday costs, estimates vs. reality, and payment status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAddHoliday}
            className="inline-flex items-center gap-1.5 rounded-[9px] border border-hairline-strong bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-slate-400 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LuggageIcon className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <span>Add Holiday</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenAddExpense(defaultHolidayForAdd)}
            className="inline-flex items-center gap-1.5 rounded-[9px] bg-teal-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
          >
            <PlusIcon className="h-4 w-4 shrink-0" />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Mobile / Tablet Multi-Select Bucket Chips */}
      <div className="space-y-2 lg:hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Filter by bucket (tap to multi-select)
          </span>
          {hiddenHolidayCount > 0 && (
            <button
              type="button"
              onClick={() => setShowPastHolidays((v) => !v)}
              className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
            >
              {showPastHolidays ? 'Active only' : `Show all (+${hiddenHolidayCount})`}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={isAllExpensesView}
            onClick={selectAllBuckets}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isAllExpensesView
                ? 'border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700 dark:bg-teal-950/70 dark:text-teal-200'
                : 'border-hairline-strong bg-white text-slate-700 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-300'
            }`}
          >
            <span>All Expenses</span>
            <span className="text-[11px] opacity-70 tabular-nums">({expenses.length})</span>
          </button>
          <button
            type="button"
            aria-pressed={selectedBucketSet.has('general')}
            onClick={() => toggleBucket('general')}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              selectedBucketSet.has('general')
                ? 'border-teal-300 bg-teal-50 text-teal-900 ring-1 ring-teal-300/60 dark:border-teal-700 dark:bg-teal-950/70 dark:text-teal-200'
                : 'border-hairline-strong bg-white text-slate-700 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-300'
            }`}
          >
            <HolidayColorDot holidayId={null} className="h-2 w-2" />
            <span>General / Non-Holiday</span>
            <span className="text-[11px] opacity-70 tabular-nums">
              ({bucketMetrics.generalCount})
            </span>
          </button>
          {sidebarHolidays.map((h) => {
            const isSelected = selectedBucketSet.has(String(h.id));
            const m = bucketMetrics.byHolidayId.get(h.id) || { count: 0, unpaid: 0 };
            return (
              <button
                key={h.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => toggleBucket(String(h.id))}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'border-teal-300 bg-teal-50 text-teal-900 ring-1 ring-teal-300/60 dark:border-teal-700 dark:bg-teal-950/70 dark:text-teal-200'
                    : 'border-hairline-strong bg-white text-slate-700 hover:bg-surface-subtle dark:border-slate-700 dark:bg-[#121820] dark:text-slate-300'
                }`}
              >
                <HolidayColorDot holidayId={h.id} className="h-2 w-2" />
                <span>{h.name}</span>
                <span className="text-[11px] opacity-70 tabular-nums">({m.count})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Private Ledger Master-Detail Sheet */}
      <div className="overflow-hidden rounded-xl border border-hairline bg-white lg:grid lg:min-h-[600px] lg:grid-cols-[224px_minmax(0,1fr)] dark:border-slate-800 dark:bg-[#121820]">
        {/* Left Sidebar: Memoized Multi-Select Buckets / Holidays (Desktop) */}
        <div className="hidden border-r border-hairline bg-surface-subtle p-3 lg:block dark:border-slate-800 dark:bg-slate-900/40">
          <div className="mb-2.5 flex items-center justify-between px-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Trips &amp; buckets
            </span>
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
              {selectedBuckets.length > 0 ? `${selectedBuckets.length} selected` : 'Multi-select'}
            </span>
          </div>
          <div className="space-y-1">
            <button
              type="button"
              aria-pressed={isAllExpensesView}
              onClick={selectAllBuckets}
              className={`flex w-full items-center justify-between rounded-[9px] border px-3 py-2 text-left text-sm font-semibold transition-colors ${
                isAllExpensesView
                  ? 'border-hairline-strong bg-white text-slate-900 shadow-2xs dark:border-slate-700 dark:bg-[#121820] dark:text-slate-100'
                  : 'border-transparent text-slate-700 hover:bg-[#eef1f5] dark:text-slate-300 dark:hover:bg-slate-800/70'
              }`}
            >
              <span>All expenses</span>
              <span className="text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
                {expenses.length}
              </span>
            </button>

            {(() => {
              const isGeneralSelected = selectedBucketSet.has('general');
              return (
                <button
                  type="button"
                  aria-pressed={isGeneralSelected}
                  onClick={() => toggleBucket('general')}
                  className={`flex w-full items-start justify-between rounded-[9px] border px-3 py-2 text-left text-sm transition-colors ${
                    isGeneralSelected
                      ? 'border-hairline-strong bg-white text-slate-900 shadow-2xs dark:border-slate-700 dark:bg-[#121820] dark:text-slate-100'
                      : 'border-transparent text-slate-700 hover:bg-[#eef1f5] dark:text-slate-300 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-semibold">
                      <HolidayColorDot holidayId={null} className="h-2 w-2" />
                      <span className="truncate">General</span>
                    </div>
                    {bucketMetrics.generalUnpaid > 0 && (
                      <div className="mt-0.5 pl-4 text-xs text-amber-800 tabular-nums dark:text-amber-300">
                        {formatGBPCompact(bucketMetrics.generalUnpaid)} left
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                    {isGeneralSelected && (
                      <CheckIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    )}
                    <span className="text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
                      {bucketMetrics.generalCount}
                    </span>
                  </div>
                </button>
              );
            })()}

            <div className="my-2.5 border-t border-hairline dark:border-slate-800" />
            <div className="flex items-center justify-between px-2 pb-1">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Holidays ({holidays.length})
              </span>
              {hiddenHolidayCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPastHolidays((v) => !v)}
                  className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                >
                  {showPastHolidays ? 'Active only' : `Show all (+${hiddenHolidayCount})`}
                </button>
              )}
            </div>

            {sidebarHolidays.map((h) => {
              const isSelected = selectedBucketSet.has(String(h.id));
              const m = bucketMetrics.byHolidayId.get(h.id) || {
                count: 0,
                total: 0,
                paid: 0,
                unpaid: 0,
              };
              return (
                <button
                  key={h.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleBucket(String(h.id))}
                  className={`flex w-full items-start justify-between rounded-[9px] border px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-hairline-strong bg-white shadow-2xs dark:border-slate-700 dark:bg-[#121820]'
                      : 'border-transparent hover:bg-[#eef1f5] dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div
                      className={`flex items-center gap-2 text-sm font-semibold ${
                        isSelected
                          ? 'text-slate-950 dark:text-white'
                          : 'text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <HolidayColorDot holidayId={h.id} className="h-2 w-2" />
                      <span className="truncate">{h.name}</span>
                    </div>
                    <div className="mt-0.5 pl-4 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                      <span>{h.status}</span>
                      {m.total > 0 && (
                        <>
                          <span> · </span>
                          {m.unpaid > 0 ? (
                            <span className="font-medium text-amber-800 dark:text-amber-300">
                              {formatGBPCompact(m.unpaid)} left
                            </span>
                          ) : (
                            <span className="font-medium text-emerald-700 dark:text-emerald-400">
                              Settled
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
                    {isSelected && (
                      <CheckIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    )}
                    <span className="text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
                      {m.count}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Detail Pane: Selected Buckets Bar + Selected Holiday Dossier + Filters + Table */}
        <div className="flex min-w-0 flex-col">
          {!isAllExpensesView && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface-subtle/60 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/30">
              <button
                type="button"
                onClick={selectAllBuckets}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
                <span>View all expenses ({expenses.length})</span>
              </button>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedBuckets.map((key) => {
                  const isGeneral = key === 'general';
                  const hol = isGeneral ? null : holidayById.get(Number(key));
                  const label = isGeneral
                    ? 'General / Non-Holiday'
                    : hol?.name || `Holiday #${key}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleBucket(key)}
                      title={`Remove ${label} filter`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-hairline-strong bg-white py-0.5 pr-2 pl-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-rose-800 dark:hover:bg-rose-950/50 dark:hover:text-rose-300"
                    >
                      <HolidayColorDot
                        holidayId={isGeneral ? null : Number(key)}
                        className="h-2 w-2"
                      />
                      <span>{label}</span>
                      <XIcon className="h-3 w-3 opacity-65" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {selectedHoliday && (
            <div className="space-y-4 border-b border-hairline px-5 py-5 sm:px-6 dark:border-slate-800">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <HolidayColorDot holidayId={selectedHoliday.id} className="h-2.5 w-2.5" />
                    <h2 className="text-xl font-bold tracking-[-0.02em] text-slate-900 dark:text-slate-100">
                      {selectedHoliday.name}
                    </h2>
                    <HolidayStatusBadge status={selectedHoliday.status} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-slate-500 tabular-nums dark:text-slate-400">
                    {selectedHoliday.destination && <span>{selectedHoliday.destination} ·</span>}
                    <span>
                      {isoToUk(selectedHoliday.start_date)} to {isoToUk(selectedHoliday.end_date)}
                    </span>
                    {formatTripNights(selectedHoliday.start_date, selectedHoliday.end_date) && (
                      <span>
                        · {formatTripNights(selectedHoliday.start_date, selectedHoliday.end_date)}
                      </span>
                    )}
                    {selectedCostPerNightPence !== null && (
                      <span className="font-semibold text-teal-800 dark:text-teal-300">
                        · {formatGBP(selectedCostPerNightPence)}/night
                      </span>
                    )}
                  </div>
                  {selectedHoliday.notes && (
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {selectedHoliday.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedHoliday.status === 'Planned' && (
                    <button
                      type="button"
                      disabled={statusUpdating}
                      onClick={() => handleQuickStatus(selectedHoliday, 'Booked')}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-50"
                    >
                      <CheckIcon className="h-3.5 w-3.5" />
                      <span>Promote to Booked</span>
                    </button>
                  )}
                  {isSelectedPastBooked && (
                    <button
                      type="button"
                      disabled={statusUpdating}
                      onClick={() => handleQuickStatus(selectedHoliday, 'Completed')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <CheckIcon className="h-3.5 w-3.5" />
                      <span>Mark Completed</span>
                    </button>
                  )}
                  {selectedHolidayVideo && (
                    <button
                      type="button"
                      onClick={() => setViewingMediaFile(selectedHolidayVideo)}
                      title={`Watch ${selectedHolidayVideo.original_name}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-800 transition-colors hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60"
                    >
                      <VideoIcon className="h-3.5 w-3.5" />
                      <span>Watch Video</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickAddTarget(selectedHoliday)}
                    title="Add standard holiday expenses (Flights, Hotels, Travel Money, etc.)"
                    className="inline-flex items-center gap-1 rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <SparklesIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                    <span>Quick Add</span>
                  </button>
                  {(() => {
                    const holidayGcalUrl = buildHolidayGoogleCalendarUrl(selectedHoliday);
                    return holidayGcalUrl ? (
                      <a
                        href={holidayGcalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open pre-filled event in Google Calendar"
                        className="inline-flex items-center gap-1 rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <CalendarIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        <span>Google Calendar</span>
                        <ExternalLinkIcon className="h-3 w-3 opacity-60" />
                      </a>
                    ) : null;
                  })()}
                  <button
                    type="button"
                    onClick={() => setCloneTarget(selectedHoliday)}
                    className="inline-flex items-center gap-1 rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <CopyIcon className="h-3.5 w-3.5" />
                    <span>Clone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenEditHoliday(selectedHoliday)}
                    className="rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-surface-subtle dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Edit Holiday
                  </button>
                  <DropdownMenu
                    label={`More actions for ${selectedHoliday.name}`}
                    buttonClassName="inline-flex items-center justify-center rounded-lg border border-hairline-strong bg-white px-2 py-1.5 text-slate-600 transition-colors hover:bg-surface-subtle hover:text-slate-900 focus:ring-2 focus:ring-teal-600/30 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    items={[
                      {
                        key: 'upload-file',
                        label: 'Upload file (video, PDF, image)...',
                        icon: <UploadIcon className="h-3.5 w-3.5" />,
                        onClick: () => setUploadTarget(selectedHoliday),
                      },
                      {
                        key: 'ics',
                        label: 'Download .ics (trip + payments)',
                        icon: <DownloadIcon className="h-3.5 w-3.5" />,
                        onClick: async () => {
                          try {
                            await downloadApiFile(
                              `/api/backups/calendar/holiday/${selectedHoliday.id}.ics`,
                              `holiday-${selectedHoliday.id}.ics`
                            );
                            toast.success(`Exported .ics calendar for "${selectedHoliday.name}"`);
                          } catch (err) {
                            setError(err.message);
                          }
                        },
                      },
                      {
                        key: 'delete',
                        label: 'Delete holiday',
                        icon: <TrashIcon className="h-3.5 w-3.5" />,
                        danger: true,
                        dividerBefore: true,
                        onClick: () => setDeleteHolidayTarget(selectedHoliday),
                      },
                    ]}
                  />
                </div>
              </div>

              {/* Per-Holiday Target Budget Utilization */}
              {selectedHoliday.budget_pence != null && selectedHoliday.budget_pence > 0 && (() => {
                const budgetPence = selectedHoliday.budget_pence;
                const spentPence = bucketStats.holidayActiveTotal;
                const pct = Math.round((spentPence / budgetPence) * 100);
                const diffPence = budgetPence - spentPence;
                const isOver = diffPence < 0;
                const isNear = !isOver && pct >= 90;
                return (
                  <div className="space-y-1.5 border-t border-hairline pt-3.5 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                        <TargetIcon className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
                        <span>
                          {formatGBP(spentPence)} / {formatGBP(budgetPence)} budget ({pct}%)
                        </span>
                      </span>
                      <span
                        className={`font-semibold ${
                          isOver
                            ? 'text-rose-600 dark:text-rose-400'
                            : isNear
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isOver
                          ? `${formatGBP(Math.abs(diffPence))} over budget`
                          : `${formatGBP(diffPence)} headroom`}
                      </span>
                    </div>
                    <ProgressBar
                      percent={Math.min(100, pct)}
                      tone={isOver ? 'rose' : isNear ? 'amber' : 'teal'}
                      heightClass="h-2"
                      label="Holiday target budget utilization"
                    />
                  </div>
                );
              })()}

              {/* Stacked Horizontal Category Breakdown Bar + Clickable Filter Pills */}
              {bucketStats.categoryTotals.length > 0 && (
                <div className="space-y-2 border-t border-hairline pt-3.5 dark:border-slate-800">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#eaedf2] dark:bg-slate-800">
                    <svg
                      viewBox="0 0 100 8"
                      preserveAspectRatio="none"
                      className="block h-full w-full"
                      role="img"
                      aria-label="Category spend breakdown"
                    >
                      {bucketStats.categoryTotals.map((seg) => (
                        <rect
                          key={seg.category}
                          x={seg.x}
                          y="0"
                          width={Math.max(0.5, seg.pct)}
                          height="8"
                          className={seg.fillClass}
                        />
                      ))}
                    </svg>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {bucketStats.categoryTotals.map((seg) => {
                      const active = filterCategory === seg.category;
                      return (
                        <button
                          key={seg.category}
                          type="button"
                          onClick={() => setFilterCategory(active ? 'all' : seg.category)}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors tabular-nums ${
                            active
                              ? 'border-teal-600 bg-teal-50 text-teal-900 dark:border-teal-400 dark:bg-teal-950/70 dark:text-teal-200'
                              : 'border-hairline bg-surface-subtle text-slate-700 hover:bg-canvas dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${seg.dotClass}`} />
                          <span>{seg.category}</span>
                          <span className="opacity-75">
                            {formatGBPCompact(seg.amountPence)} ({Math.round(seg.pct)}%)
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Compact Attached Files Strip (shown only when videos, PDFs, or images exist) */}
              {holidayFiles.length > 0 && (
                <div className="space-y-2 border-t border-hairline pt-3.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                      <PaperclipIcon className="h-3.5 w-3.5 text-slate-400" />
                      <span>Attachments ({holidayFiles.length})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setUploadTarget(selectedHoliday)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-300"
                    >
                      <UploadIcon className="h-3 w-3" />
                      <span>Upload another</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {holidayFiles.map((file) => {
                      const isPdf = file.kind === 'pdf';
                      const isVideo = file.kind === 'video';
                      const iconEl = isVideo ? (
                        <VideoIcon className="h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
                      ) : isPdf ? (
                        <FileTextIcon className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-teal-700 dark:text-teal-400" />
                      );

                      return (
                        <div
                          key={file.id}
                          className="inline-flex max-w-full items-center gap-1 rounded-lg border border-hairline bg-surface-subtle py-1 pr-1 pl-2.5 text-xs dark:border-slate-700 dark:bg-slate-800/70"
                        >
                          {isPdf ? (
                            <a
                              href={file.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`Open ${file.original_name} in new tab`}
                              className="inline-flex min-w-0 items-center gap-1.5 font-medium text-slate-800 hover:text-teal-700 dark:text-slate-200 dark:hover:text-teal-300"
                            >
                              {iconEl}
                              <span className="max-w-[180px] truncate">{file.original_name}</span>
                              <span className="shrink-0 text-[11px] font-normal text-slate-400 tabular-nums dark:text-slate-500">
                                ({formatFileSize(file.size_bytes)})
                              </span>
                              <ExternalLinkIcon className="h-3 w-3 shrink-0 opacity-60" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setViewingMediaFile(file)}
                              title={`View ${file.original_name}`}
                              className="inline-flex min-w-0 items-center gap-1.5 text-left font-medium text-slate-800 hover:text-teal-700 dark:text-slate-200 dark:hover:text-teal-300"
                            >
                              {iconEl}
                              <span className="max-w-[180px] truncate">{file.original_name}</span>
                              <span className="shrink-0 text-[11px] font-normal text-slate-400 tabular-nums dark:text-slate-500">
                                ({formatFileSize(file.size_bytes)})
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await downloadApiFile(file.downloadUrl, file.original_name);
                              } catch (err) {
                                setError(err.message);
                              }
                            }}
                            title={`Download ${file.original_name}`}
                            aria-label={`Download ${file.original_name}`}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                          >
                            <DownloadIcon className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteFileTarget(file)}
                            title={`Delete ${file.original_name}`}
                            aria-label={`Delete ${file.original_name}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                          >
                            <TrashIcon className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Hybrid Filter Bar (Search + Category & Sort Dropdowns + Status Segmented Selector + Totals) */}
          <div className="space-y-3 border-b border-hairline bg-surface-subtle px-5 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900/40">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                aria-label="Search expenses"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search description, ref, notes..."
                className="min-w-[160px] flex-1 rounded-lg border border-hairline-strong bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-teal-700 focus:ring-2 focus:ring-teal-700/15 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <select
                aria-label="Filter by category"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="all">All Categories</option>
                {(metadata?.expenseCategories || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort expenses"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="date-asc">Date: Oldest first</option>
                <option value="date-desc">Date: Newest first</option>
                <option value="cost-desc">Cost: Highest first</option>
                <option value="cost-asc">Cost: Lowest first</option>
                <option value="category">Category (A–Z)</option>
                <option value="status">Unpaid first</option>
              </select>

              <div
                role="group"
                aria-label="Filter by payment status"
                className="inline-flex rounded-[9px] bg-[#eaedf2] p-0.5 text-xs dark:bg-slate-800"
              >
                {[
                  { id: 'all', label: 'All' },
                  { id: 'unpaid', label: 'Unpaid' },
                  { id: 'paid', label: 'Paid' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={filterPaid === opt.id}
                    onClick={() => setFilterPaid(opt.id)}
                    className={`rounded-[7px] px-2.5 py-1 font-medium transition-colors ${
                      filterPaid === opt.id
                        ? 'bg-white font-semibold text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-slate-100'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline/80 pt-2.5 text-xs dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={onlyEstimates}
                    onChange={(e) => setOnlyEstimates(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-teal-700"
                  />
                  Only with Estimate
                </label>

                {hasActiveFilters && (
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500 tabular-nums dark:text-slate-400">
                      Showing {filteredExpenses.length} of {bucketExpenses.length}
                    </span>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-hairline-strong hover:bg-canvas dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700 dark:hover:bg-slate-700"
                    >
                      <XIcon className="h-3 w-3" />
                      <span>Clear filters</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Total: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {formatGBP(bucketStats.total)}
                  </strong>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Paid: </span>
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {formatGBP(bucketStats.paid)}
                  </strong>
                </span>
                <span>
                  <span className="text-slate-500 dark:text-slate-400">Outstanding: </span>
                  <strong className="text-amber-800 dark:text-amber-300">
                    {formatGBP(bucketStats.unpaid)}
                  </strong>
                </span>
                {bucketStats.hasEstimates && (
                  <span>
                    <span className="text-slate-500 dark:text-slate-400">Est. vs Actual: </span>
                    <strong
                      className={
                        bucketStats.estimatedDeltaPence < 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : bucketStats.estimatedDeltaPence > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {bucketStats.estimatedDeltaPence === 0
                        ? 'On estimate'
                        : bucketStats.estimatedDeltaPence < 0
                          ? `${formatGBP(bucketStats.estimatedDeltaPence)} under`
                          : `+${formatGBP(bucketStats.estimatedDeltaPence)} over`}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Guided Review Banner (shown after cloning a holiday or quick-adding starter expenses) */}
          {activeReviewBanner && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/80 px-5 py-3 text-xs text-amber-950 sm:px-6 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-100">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  <SparklesIcon className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    Review {activeReviewBanner.sourceLabel} (
                    {activeReviewBanner.totalCount - activeReviewBanner.pendingIds.length} of{' '}
                    {activeReviewBanner.totalCount} checked)
                  </span>
                </div>
                <p className="text-amber-900/85 dark:text-amber-200/85">
                  Check and update each item&apos;s due date and estimated amount so your
                  projections stay accurate.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openGuidedReviewItem(activeReviewBanner.pendingIds[0], activeReviewBanner)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <span>
                    Review Next ({activeReviewBanner.pendingIds.length} left)
                  </span>
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setReviewQueue(null)}
                  className="rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100/70 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
                >
                  Mark all reviewed
                </button>
              </div>
            </div>
          )}

          {/* Expenses: Mobile Cards + Desktop Table */}
          <div className="flex-1">
            {/* Mobile Cards */}
            <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {loading && expenses.length === 0 ? (
                <ExpenseListSkeleton rows={5} />
              ) : filteredExpenses.length === 0 ? (
                <div className="space-y-3 px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  <div>No matching expenses found.</div>
                  {selectedHoliday && !hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => setQuickAddTarget(selectedHoliday)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
                    >
                      <SparklesIcon className="h-3.5 w-3.5" />
                      <span>Quick-Add Standard Holiday Expenses</span>
                    </button>
                  )}
                </div>
              ) : (
                filteredExpenses.map((exp) => {
                  const effectiveIso = getEffectiveIsoDate(exp);
                  const diffPence =
                    exp.estimated_cost_pence != null
                      ? exp.cost_pence - exp.estimated_cost_pence
                      : null;
                  const isCancelledUnpaid = exp.holiday_status === 'Cancelled' && !exp.is_paid;
                  const isPreAnchorPaid = Boolean(
                    exp.is_paid && startingBalanceDate && effectiveIso < startingBalanceDate
                  );
                  const isOverdueUnpaid = Boolean(
                    !exp.is_paid &&
                      !isCancelledUnpaid &&
                      startingBalanceDate &&
                      effectiveIso < startingBalanceDate
                  );
                  const isChecked = selectedSet.has(exp.id);
                  const needsReview = pendingReviewSet.has(exp.id);
                  const rowColor = getHolidayColor(exp.holiday_id);
                  const mutedClass = isCancelledUnpaid ? 'opacity-60' : '';

                  return (
                    <div
                      key={exp.id}
                      className={`space-y-2.5 px-4 py-3.5 ${
                        showRowColorBars ? `border-l-4 ${rowColor.leftBorder}` : ''
                      } ${
                        isChecked
                          ? 'bg-teal-50/50 dark:bg-teal-950/25'
                          : needsReview
                            ? 'bg-amber-50/40 dark:bg-amber-950/15'
                            : isCancelledUnpaid
                              ? 'bg-slate-50/70 dark:bg-slate-800/40'
                              : ''
                      }`}
                    >
                      <div className={`flex items-start justify-between gap-2 ${mutedClass}`}>
                        <div className="flex min-w-0 items-start gap-2.5">
                          <input
                            type="checkbox"
                            aria-label={`Select ${exp.description}`}
                            checked={isChecked}
                            onChange={() => toggleSelectOne(exp.id)}
                            className="mt-1 h-4 w-4 rounded accent-teal-700"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                              <span>{exp.description}</span>
                              {needsReview && (
                                <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                  Needs review
                                </span>
                              )}
                              {isCancelledUnpaid && (
                                <span className="text-xs font-normal text-rose-600 dark:text-rose-400">
                                  (Excluded: Holiday Cancelled)
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <HolidayBadge
                                holidayId={exp.holiday_id}
                                name={exp.holiday_name}
                                compact
                              />
                              <CategoryPill category={exp.category} />
                            </div>
                            <ExpenseMetaChips expense={exp} onCopyRef={handleCopyRef} />
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatGBP(exp.cost_pence)}
                          </div>
                          {exp.estimated_cost_pence != null && (
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              Est {formatGBP(exp.estimated_cost_pence)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                        <div className={`flex flex-wrap items-center gap-2 text-xs ${mutedClass}`}>
                          <ExpensePaidBadge isPaid={exp.is_paid} />
                          <span className="text-slate-600 tabular-nums dark:text-slate-400">
                            {isoToUk(effectiveIso)}
                          </span>
                          {isPreAnchorPaid && (
                            <span
                              title="Paid before your anchor date; already reflected in opening balance"
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                            >
                              Pre-anchor
                            </span>
                          )}
                          {isOverdueUnpaid && (
                            <span
                              title="Due before your anchor date and still unpaid; included in the anchor month's projection"
                              className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                            >
                              Overdue
                            </span>
                          )}
                          {diffPence !== null && diffPence !== 0 && (
                            <span
                              className={`font-medium tabular-nums ${
                                diffPence < 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              ({diffPence > 0 ? '+' : ''}
                              {formatGBP(diffPence)})
                            </span>
                          )}
                        </div>

                        <ExpenseActionButtons
                          expense={exp}
                          onMarkPaid={onOpenMarkPaid}
                          onMarkUnpaid={handleMarkUnpaid}
                          onEdit={handleEditExpense}
                          onDuplicate={onOpenDuplicateExpense}
                          onDelete={setDeleteExpenseTarget}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-hairline bg-surface-subtle text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                  <tr>
                    <th className="w-9 py-3 pl-4">
                      <input
                        type="checkbox"
                        aria-label="Select all visible expenses"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        disabled={filteredExpenses.length === 0}
                        className="h-4 w-4 rounded accent-teal-700"
                      />
                    </th>
                    <th className="px-2.5 py-3">Item</th>
                    <th className="px-2.5 py-3 whitespace-nowrap">Date</th>
                    <th className="px-2.5 py-3">Status</th>
                    <th className="px-2.5 py-3 text-right">Estimate</th>
                    <th className="px-2.5 py-3 text-right">Cost</th>
                    <th className="py-3 pr-4 pl-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline dark:divide-slate-800">
                  {loading && expenses.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-0">
                        <ExpenseListSkeleton rows={5} />
                      </td>
                    </tr>
                  ) : filteredExpenses.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        <div className="space-y-3">
                          <div>No matching expenses found.</div>
                          {selectedHoliday && !hasActiveFilters && (
                            <button
                              type="button"
                              onClick={() => setQuickAddTarget(selectedHoliday)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
                            >
                              <SparklesIcon className="h-3.5 w-3.5" />
                              <span>Quick-Add Standard Holiday Expenses</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => {
                      const effectiveIso = getEffectiveIsoDate(exp);
                      const diffPence =
                        exp.estimated_cost_pence != null
                          ? exp.cost_pence - exp.estimated_cost_pence
                          : null;
                      const isCancelledUnpaid = exp.holiday_status === 'Cancelled' && !exp.is_paid;
                      const isPreAnchorPaid = Boolean(
                        exp.is_paid && startingBalanceDate && effectiveIso < startingBalanceDate
                      );
                      const isOverdueUnpaid = Boolean(
                        !exp.is_paid &&
                          !isCancelledUnpaid &&
                          startingBalanceDate &&
                          effectiveIso < startingBalanceDate
                      );
                      const isChecked = selectedSet.has(exp.id);
                      const needsReview = pendingReviewSet.has(exp.id);
                      const rowColor = getHolidayColor(exp.holiday_id);
                      const mutedCell = isCancelledUnpaid ? 'opacity-60' : '';

                      return (
                        <tr
                          key={exp.id}
                          className={
                            isChecked
                              ? 'bg-teal-50/50 dark:bg-teal-950/25'
                              : needsReview
                                ? 'bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/15 dark:hover:bg-amber-950/30'
                                : isCancelledUnpaid
                                  ? 'bg-slate-50/70 dark:bg-slate-800/40'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }
                        >
                          <td
                            className={`py-3.5 pl-4 align-top ${
                              showRowColorBars ? `border-l-4 ${rowColor.leftBorder}` : ''
                            } ${mutedCell}`}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Select ${exp.description}`}
                              checked={isChecked}
                              onChange={() => toggleSelectOne(exp.id)}
                              className="mt-0.5 h-4 w-4 rounded accent-teal-700"
                            />
                          </td>
                          <td className={`px-2.5 py-3.5 ${mutedCell}`}>
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                              <span>{exp.description}</span>
                              {needsReview && (
                                <span className="rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                                  Needs review
                                </span>
                              )}
                              {isCancelledUnpaid && (
                                <span className="text-xs font-normal text-rose-600 dark:text-rose-400">
                                  (Excluded: Holiday Cancelled)
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <HolidayBadge
                                holidayId={exp.holiday_id}
                                name={exp.holiday_name}
                                compact
                              />
                              <CategoryPill category={exp.category} />
                              {exp.notes && <span>· {exp.notes}</span>}
                            </div>
                            <ExpenseMetaChips expense={exp} onCopyRef={handleCopyRef} />
                          </td>

                          <td className={`px-2.5 py-3.5 text-xs whitespace-nowrap tabular-nums ${mutedCell}`}>
                            <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                              <span>{isoToUk(effectiveIso)}</span>
                              {isPreAnchorPaid && (
                                <span
                                  title="Paid before your anchor date; already reflected in opening balance"
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                >
                                  Pre-anchor
                                </span>
                              )}
                              {isOverdueUnpaid && (
                                <span
                                  title="Due before your anchor date and still unpaid; included in the anchor month's projection"
                                  className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                >
                                  Overdue
                                </span>
                              )}
                            </div>
                            {exp.is_paid === 1 &&
                              exp.date_paid &&
                              exp.date_paid !== exp.estimated_due_date && (
                                <div className="text-slate-400 dark:text-slate-500">
                                  Due: {isoToUk(exp.estimated_due_date)}
                                </div>
                              )}
                          </td>

                          <td className={`px-2.5 py-3.5 whitespace-nowrap ${mutedCell}`}>
                            <ExpensePaidBadge isPaid={exp.is_paid} />
                          </td>

                          <td
                            className={`px-2.5 py-3.5 text-right text-xs whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400 ${mutedCell}`}
                          >
                            {exp.estimated_cost_pence != null
                              ? formatGBP(exp.estimated_cost_pence)
                              : '—'}
                          </td>

                          <td className={`px-2.5 py-3.5 text-right whitespace-nowrap tabular-nums ${mutedCell}`}>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatGBP(exp.cost_pence)}
                            </div>
                            {diffPence !== null && diffPence !== 0 && (
                              <div
                                className={`text-xs font-medium ${
                                  diffPence < 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                }`}
                              >
                                {diffPence > 0 ? '+' : ''}
                                {formatGBP(diffPence)} vs est
                              </div>
                            )}
                          </td>

                          {/* Actions cell stays at full opacity so DropdownMenu never becomes transparent */}
                          <td className="py-3.5 pr-4 pl-2 text-right whitespace-nowrap">
                            <ExpenseActionButtons
                              expense={exp}
                              onMarkPaid={onOpenMarkPaid}
                              onMarkUnpaid={handleMarkUnpaid}
                              onEdit={handleEditExpense}
                              onDuplicate={onOpenDuplicateExpense}
                              onDelete={setDeleteExpenseTarget}
                            />
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Floating Bulk Action Bar */}
      <BulkActionBar
        selectedIds={selectedIds}
        unpaidSelectedCount={unpaidSelectedCount}
        holidays={holidays}
        onClearSelection={() => setSelectedIds([])}
        onCompleted={(msg) => {
          onDataChanged();
          toast.success(msg);
        }}
      />

      {/* Clone Holiday Modal */}
      <CloneHolidayModal
        isOpen={Boolean(cloneTarget)}
        onClose={() => setCloneTarget(null)}
        holiday={cloneTarget}
        sourceExpenses={
          cloneTarget ? expenses.filter((e) => e.holiday_id === cloneTarget.id) : []
        }
        expenseCount={
          cloneTarget ? (bucketMetrics.byHolidayId.get(cloneTarget.id)?.count ?? 0) : 0
        }
        statuses={metadata?.holidayStatuses}
        onCloned={(res) => {
          onDataChanged();
          if (res?.holiday?.id) {
            selectSingleBucket(String(res.holiday.id));
          }
          if (res?.expenses?.length > 0 && res?.holiday?.id) {
            startReviewQueue({
              holidayId: res.holiday.id,
              sourceLabel: 'Cloned expenses',
              createdExpenses: res.expenses,
            });
            toast.info(
              `Cloned "${res.holiday.name}" with ${res.copiedCount} expense(s) — review dates & costs below`
            );
          } else {
            toast.success(`Cloned "${res?.holiday?.name || 'holiday'}"`);
          }
        }}
      />

      {/* Quick-Add Standard Holiday Expenses Modal */}
      <QuickAddExpensesModal
        isOpen={Boolean(quickAddTarget)}
        onClose={() => setQuickAddTarget(null)}
        holiday={quickAddTarget}
        categories={metadata?.expenseCategories || []}
        onCreated={({ holiday, expenses: createdExpenses }) => {
          onDataChanged();
          if (holiday?.id) {
            selectSingleBucket(String(holiday.id));
            startReviewQueue({
              holidayId: holiday.id,
              sourceLabel: 'Starter expenses',
              createdExpenses,
            });
          }
          toast.info(
            `Added ${createdExpenses.length} starter expense(s) — review dates & costs below`
          );
        }}
      />

      {/* Upload File Modal (Holiday Video / PDF / Image) */}
      <HolidayFileUploadModal
        isOpen={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        holiday={uploadTarget}
        allowVideoUploads={features?.allowVideoUploads !== false}
        uploadQuotaBytes={features?.uploadQuotaBytes ?? null}
        existingFiles={
          uploadTarget && selectedHoliday && uploadTarget.id === selectedHoliday.id
            ? holidayFiles
            : []
        }
        onUploaded={(res) => {
          setFilesRefreshKey((k) => k + 1);
          onDataChanged();
          const uploadedName = res?.file?.original_name || 'file';
          toast.success(
            res?.replaced
              ? `Replaced with "${uploadedName}"`
              : `Uploaded "${uploadedName}"`
          );
        }}
      />

      {/* In-App Video Player / Image Lightbox Viewer */}
      <HolidayMediaViewerModal
        isOpen={Boolean(viewingMediaFile)}
        onClose={() => setViewingMediaFile(null)}
        holidayName={selectedHoliday?.name || ''}
        file={viewingMediaFile}
        onRequestReplace={() => {
          if (selectedHoliday) setUploadTarget(selectedHoliday);
        }}
        onRequestDelete={(file) => setDeleteFileTarget(file)}
      />

      {/* Delete Uploaded File Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deleteFileTarget)}
        onClose={() => setDeleteFileTarget(null)}
        onConfirm={confirmDeleteHolidayFile}
        title="Delete Uploaded File"
        message={
          deleteFileTarget
            ? `Permanently delete "${deleteFileTarget.original_name}" (${formatFileSize(deleteFileTarget.size_bytes)}) from storage?`
            : ''
        }
        busy={deleting}
      />

      {/* Delete Expense Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deleteExpenseTarget)}
        onClose={() => setDeleteExpenseTarget(null)}
        onConfirm={confirmDeleteExpense}
        title="Delete Expense"
        message={
          deleteExpenseTarget
            ? `Permanently delete "${deleteExpenseTarget.description}" (${formatGBP(deleteExpenseTarget.cost_pence)})?`
            : ''
        }
        busy={deleting}
      />

      {/* Delete Holiday Choice Modal */}
      <Modal
        isOpen={Boolean(deleteHolidayTarget)}
        onClose={() => setDeleteHolidayTarget(null)}
        title="Delete Holiday"
        maxWidth="max-w-md"
      >
        {deleteHolidayTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              How would you like to handle expenses linked to{' '}
              <strong>{deleteHolidayTarget.name}</strong>?
            </p>
            {(deleteHolidayTarget.file_count || 0) > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
                Deleting this holiday will also permanently remove{' '}
                <strong>
                  {deleteHolidayTarget.file_count}{' '}
                  {deleteHolidayTarget.file_count === 1 ? 'uploaded file' : 'uploaded files'}
                </strong>{' '}
                from disk.
              </div>
            )}
            <div className="space-y-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => confirmDeleteHoliday(false)}
                className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-left text-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  Delete Holiday Only (Keep Expenses)
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Moves its expenses into General / Non-Holiday so your ledger totals stay intact.
                </div>
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => confirmDeleteHoliday(true)}
                className="w-full rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-left text-sm hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/40 dark:hover:bg-rose-950/70"
              >
                <div className="font-medium text-rose-800 dark:text-rose-300">
                  Delete Holiday &amp; All Its Expenses
                </div>
                <div className="text-xs text-rose-700/80 dark:text-rose-400/80">
                  Permanently removes this trip and every expense linked to it.
                </div>
              </button>
            </div>
            <div className="flex justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteHolidayTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
