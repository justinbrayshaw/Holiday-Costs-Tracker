import React, { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import UkDateInput from './UkDateInput.jsx';
import { api } from '../utils/api.js';
import {
  addYearsClampedIsoClient,
  cleanCurrencyInput,
  formatGBP,
  isoToUk,
  parseExpenseMetadata,
  penceToInputStr,
  poundsInputToPence,
  todayUk,
  ukToIso,
} from '../utils/formatters.js';
import { ArrowRightIcon, ChevronDownIcon, ChevronRightIcon, RefreshIcon } from './Icons.jsx';

const FALLBACK_FX_RATES = {
  source: 'indicative',
  date: null,
  currencies: [
    { code: 'EUR', name: 'Euro', symbol: '€' },
    { code: 'USD', name: 'US Dollar', symbol: '$' },
    { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF' },
    { code: 'AUD', name: 'Australian Dollar', symbol: 'A$' },
    { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$' },
    { code: 'JPY', name: 'Japanese Yen', symbol: '¥' },
    { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr' },
    { code: 'SEK', name: 'Swedish Krona', symbol: 'kr' },
    { code: 'DKK', name: 'Danish Krone', symbol: 'kr' },
    { code: 'PLN', name: 'Polish Zloty', symbol: 'zł' },
    { code: 'CZK', name: 'Czech Koruna', symbol: 'Kč' },
    { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$' },
    { code: 'ZAR', name: 'South African Rand', symbol: 'R' },
    { code: 'AED', name: 'UAE Dirham', symbol: 'AED' },
    { code: 'THB', name: 'Thai Baht', symbol: '฿' },
    { code: 'MXN', name: 'Mexican Peso', symbol: 'MX$' },
  ],
  rates: {
    EUR: { foreignPerGbp: 1.18, gbpPerUnit: 0.847458 },
    USD: { foreignPerGbp: 1.27, gbpPerUnit: 0.787402 },
    CHF: { foreignPerGbp: 1.12, gbpPerUnit: 0.892857 },
    AUD: { foreignPerGbp: 1.95, gbpPerUnit: 0.512821 },
    CAD: { foreignPerGbp: 1.75, gbpPerUnit: 0.571429 },
    JPY: { foreignPerGbp: 193.0, gbpPerUnit: 0.005181 },
    NOK: { foreignPerGbp: 13.9, gbpPerUnit: 0.071942 },
    SEK: { foreignPerGbp: 13.6, gbpPerUnit: 0.073529 },
    DKK: { foreignPerGbp: 8.8, gbpPerUnit: 0.113636 },
    PLN: { foreignPerGbp: 5.05, gbpPerUnit: 0.19802 },
    CZK: { foreignPerGbp: 29.8, gbpPerUnit: 0.033557 },
    NZD: { foreignPerGbp: 2.13, gbpPerUnit: 0.469484 },
    ZAR: { foreignPerGbp: 23.0, gbpPerUnit: 0.043478 },
    AED: { foreignPerGbp: 4.66, gbpPerUnit: 0.214592 },
    THB: { foreignPerGbp: 43.5, gbpPerUnit: 0.022989 },
    MXN: { foreignPerGbp: 25.0, gbpPerUnit: 0.04 },
  },
};

const DEPOSIT_PCT_CHIPS = [10, 20, 25, 50];

let cachedFxRatesData = null;

function formatRateStr(rateNum) {
  if (!Number.isFinite(rateNum) || rateNum <= 0) return '';
  if (rateNum < 0.02) return rateNum.toFixed(6).replace(/\.?0+$/, '');
  return rateNum.toFixed(4).replace(/\.?0+$/, '');
}

/**
 * Modal form for creating, duplicating, or editing a holiday or General expense.
 * Supports:
 * - Single expense, Deposit + Balance split (2 atomic rows), or Repeat Annually (2–5 rows)
 * - Automatic Foreign Currency (FX) converter powered by cached ECB reference rates
 * - Live Estimate vs. Actual delta badge
 * - Collapsible Booking Provider, Reference, and validated http(s) URL storage
 * - Optional Guided Review step-through bar for cloned / quick-added expenses
 */
export default function ExpenseModal({
  isOpen,
  onClose,
  expense,
  duplicateFrom = null,
  defaultHolidayId = null,
  defaultDueDate = null,
  holidays,
  categories,
  reviewContext = null,
  onSaved,
}) {
  const isEdit = Boolean(expense);
  const submitAdvanceRef = useRef(true);

  const [holidayId, setHolidayId] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  const [cost, setCost] = useState('');
  const [costAutoSynced, setCostAutoSynced] = useState(true);
  const [isPaid, setIsPaid] = useState(false);
  const [estimatedDueDate, setEstimatedDueDate] = useState('');
  const [datePaid, setDatePaid] = useState('');
  const [notes, setNotes] = useState('');

  // Creation mode: 'single' | 'split' | 'annual' (only available on new/duplicate)
  const [entryMode, setEntryMode] = useState('single');
  const [depositAmount, setDepositAmount] = useState('');
  const [balanceDueDate, setBalanceDueDate] = useState('');
  const [repeatYears, setRepeatYears] = useState(2);

  // FX helper state
  const [fxData, setFxData] = useState(() => cachedFxRatesData || FALLBACK_FX_RATES);
  const [fxLoading, setFxLoading] = useState(false);
  const [fxOpen, setFxOpen] = useState(false);
  const [fxCurrency, setFxCurrency] = useState('EUR');
  const [fxCustomCurrency, setFxCustomCurrency] = useState('');
  const [fxForeignAmount, setFxForeignAmount] = useState('');
  const [fxRate, setFxRate] = useState('');
  const [fxRateSource, setFxRateSource] = useState('auto'); // 'auto' | 'saved' | 'custom'
  const [fxEditingRate, setFxEditingRate] = useState(false);
  const [saveFxMeta, setSaveFxMeta] = useState(true);
  const [fxAppliedNotice, setFxAppliedNotice] = useState('');

  // Booking reference & link state
  const [bookingOpen, setBookingOpen] = useState(false);
  const [bookingProvider, setBookingProvider] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [bookingUrl, setBookingUrl] = useState('');

  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Preserve an existing expense's category if metadata config was later customized.
  const categoryOptions = useMemo(() => {
    if (category && !categories.includes(category)) {
      return [category, ...categories];
    }
    return categories;
  }, [categories, category]);

  const knownCurrencyCodes = useMemo(
    () => new Set((fxData?.currencies || FALLBACK_FX_RATES.currencies).map((c) => c.code)),
    [fxData]
  );

  // Fetch cached ECB FX rates from backend when modal opens (once per session)
  useEffect(() => {
    if (!isOpen || cachedFxRatesData) return undefined;
    const controller = new AbortController();
    setFxLoading(true);
    api
      .getFxRates({ signal: controller.signal })
      .then((res) => {
        if (res?.rates && Object.keys(res.rates).length > 0) {
          cachedFxRatesData = res;
          setFxData(res);
        }
      })
      .catch(() => {
        // Keep curated fallback rates quietly
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setFxLoading(false);
        }
      });
    return () => controller.abort();
  }, [isOpen]);

  // Keep auto-filled rate synced if live ECB rates resolve while FX helper is in 'auto' mode
  useEffect(() => {
    if (!isOpen || fxRateSource !== 'auto' || fxCurrency === 'CUSTOM') return;
    const rateEntry = fxData?.rates?.[fxCurrency];
    if (rateEntry?.gbpPerUnit) {
      setFxRate(formatRateStr(rateEntry.gbpPerUnit));
    }
  }, [isOpen, fxData, fxCurrency, fxRateSource]);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setEntryMode('single');
    setDepositAmount('');
    setBalanceDueDate('');
    setRepeatYears(2);
    setFxEditingRate(false);
    setFxAppliedNotice('');

    const currentRates = cachedFxRatesData?.rates || FALLBACK_FX_RATES.rates;
    const defaultEurRate = formatRateStr(currentRates.EUR?.gbpPerUnit ?? 0.847458);

    const hydrateFx = (fxMeta) => {
      if (fxMeta) {
        setFxOpen(true);
        const code = String(fxMeta.currency || '').toUpperCase();
        if (currentRates[code]) {
          setFxCurrency(code);
          setFxCustomCurrency('');
        } else {
          setFxCurrency('CUSTOM');
          setFxCustomCurrency(code);
        }
        setFxForeignAmount(String(fxMeta.foreignAmount ?? ''));
        setFxRate(String(fxMeta.rate ?? ''));
        setFxRateSource('saved');
        setSaveFxMeta(true);
      } else {
        setFxOpen(false);
        setFxCurrency('EUR');
        setFxCustomCurrency('');
        setFxForeignAmount('');
        setFxRate(defaultEurRate);
        setFxRateSource('auto');
        setSaveFxMeta(true);
      }
    };

    if (expense) {
      const meta = parseExpenseMetadata(expense.metadata_json);
      setHolidayId(expense.holiday_id != null ? String(expense.holiday_id) : '');
      setCategory(expense.category || categories[0] || 'Other');
      setDescription(expense.description || '');
      setEstimatedCost(
        expense.estimated_cost_pence != null ? penceToInputStr(expense.estimated_cost_pence) : ''
      );
      setCost(penceToInputStr(expense.cost_pence));
      setCostAutoSynced(false);
      setIsPaid(Boolean(expense.is_paid));
      setEstimatedDueDate(isoToUk(expense.estimated_due_date));
      setDatePaid(expense.date_paid ? isoToUk(expense.date_paid) : '');
      setNotes(expense.notes || '');
      hydrateFx(meta.fx);

      if (meta.booking) {
        setBookingOpen(true);
        setBookingProvider(meta.booking.provider || '');
        setBookingRef(meta.booking.reference || '');
        setBookingUrl(meta.booking.url || '');
      } else {
        setBookingOpen(false);
        setBookingProvider('');
        setBookingRef('');
        setBookingUrl('');
      }
    } else if (duplicateFrom) {
      const meta = parseExpenseMetadata(duplicateFrom.metadata_json);
      setHolidayId(duplicateFrom.holiday_id != null ? String(duplicateFrom.holiday_id) : '');
      setCategory(duplicateFrom.category || categories[0] || 'Other');
      setDescription(duplicateFrom.description || '');
      setEstimatedCost(
        duplicateFrom.estimated_cost_pence != null
          ? penceToInputStr(duplicateFrom.estimated_cost_pence)
          : ''
      );
      setCost(penceToInputStr(duplicateFrom.cost_pence));
      setCostAutoSynced(false);
      setIsPaid(false);
      setEstimatedDueDate(todayUk());
      setDatePaid('');
      setNotes(duplicateFrom.notes || '');
      hydrateFx(meta.fx);

      setBookingOpen(Boolean(meta.booking?.provider));
      setBookingProvider(meta.booking?.provider || '');
      setBookingRef('');
      setBookingUrl('');
    } else {
      setHolidayId(defaultHolidayId != null ? String(defaultHolidayId) : '');
      setCategory(categories[0] || 'Flights');
      setDescription('');
      setEstimatedCost('');
      setCost('');
      setCostAutoSynced(true);
      setIsPaid(false);
      setEstimatedDueDate(defaultDueDate || todayUk());
      setDatePaid('');
      setNotes('');
      hydrateFx(null);
      setBookingOpen(false);
      setBookingProvider('');
      setBookingRef('');
      setBookingUrl('');
    }
  }, [isOpen, expense, duplicateFrom, defaultHolidayId, defaultDueDate, categories]);

  const handleEstimatedCostChange = (val) => {
    const cleaned = cleanCurrencyInput(val);
    setEstimatedCost(cleaned);
    if (!isEdit && costAutoSynced) {
      setCost(cleaned);
    }
  };

  const handleCostChange = (val) => {
    setCost(cleanCurrencyInput(val));
    setCostAutoSynced(false);
  };

  const handlePaidToggle = (checked) => {
    setIsPaid(checked);
    if (checked && !datePaid) {
      setDatePaid(todayUk());
    }
  };

  const resolvedFxCode =
    fxCurrency === 'CUSTOM' ? fxCustomCurrency.trim().toUpperCase() : fxCurrency;

  const liveRateEntry =
    fxCurrency !== 'CUSTOM' ? fxData?.rates?.[fxCurrency] || null : null;

  const handleCurrencyChange = (nextCode) => {
    setFxCurrency(nextCode);
    setFxAppliedNotice('');
    if (nextCode === 'CUSTOM') {
      setFxRateSource('custom');
      setFxEditingRate(true);
      setFxRate('');
      return;
    }
    const entry = fxData?.rates?.[nextCode];
    if (entry?.gbpPerUnit) {
      setFxRate(formatRateStr(entry.gbpPerUnit));
      setFxRateSource('auto');
      setFxEditingRate(false);
    }
  };

  const handleResetToLiveRate = () => {
    if (!liveRateEntry?.gbpPerUnit) return;
    setFxRate(formatRateStr(liveRateEntry.gbpPerUnit));
    setFxRateSource('auto');
    setFxEditingRate(false);
    setFxAppliedNotice('');
  };

  const deriveRateFromGbp = () => {
    const fAmt = Number(fxForeignAmount);
    if (!Number.isFinite(fAmt) || fAmt <= 0) return;
    try {
      const gbpPence = poundsInputToPence(cost);
      if (gbpPence > 0) {
        const rate = gbpPence / 100 / fAmt;
        setFxRate(formatRateStr(rate));
        setFxRateSource('custom');
        setFxAppliedNotice('');
      }
    } catch {
      // ignore invalid cost
    }
  };

  // Live Foreign -> GBP conversion preview
  const fxConversion = useMemo(() => {
    const fAmt = Number(fxForeignAmount);
    const rate = Number(fxRate);
    if (!Number.isFinite(fAmt) || fAmt <= 0 || !Number.isFinite(rate) || rate <= 0) {
      return null;
    }
    const gbpPence = Math.round(fAmt * rate * 100);
    if (!Number.isSafeInteger(gbpPence) || gbpPence < 0) return null;
    return {
      foreignAmount: fAmt,
      rate,
      foreignPerGbp: 1 / rate,
      gbpPence,
      gbpInput: penceToInputStr(gbpPence),
    };
  }, [fxForeignAmount, fxRate]);

  const applyConvertedToCost = () => {
    if (!fxConversion) return;
    setCost(fxConversion.gbpInput);
    setCostAutoSynced(false);
    setFxAppliedNotice(`Applied ${formatGBP(fxConversion.gbpPence)} to Cost`);
  };

  const applyConvertedToEstimate = () => {
    if (!fxConversion) return;
    setEstimatedCost(fxConversion.gbpInput);
    setFxAppliedNotice(`Applied ${formatGBP(fxConversion.gbpPence)} to Estimated Cost`);
  };

  // Live Estimate vs. Actual delta calculation
  const estimateDelta = useMemo(() => {
    if (!estimatedCost.trim() || !cost.trim()) return null;
    try {
      const estPence = poundsInputToPence(estimatedCost);
      const actualPence = poundsInputToPence(cost);
      if (estPence < 0 || actualPence < 0) return null;
      const diffPence = actualPence - estPence;
      if (diffPence === 0) return null;
      const pct = estPence > 0 ? (Math.abs(diffPence) / estPence) * 100 : null;
      return {
        estPence,
        actualPence,
        diffPence,
        pct,
      };
    } catch {
      return null;
    }
  }, [estimatedCost, cost]);

  const applyDepositPercent = (pct) => {
    try {
      const totalPence = poundsInputToPence(cost);
      if (totalPence > 0) {
        const depPence = Math.round((totalPence * pct) / 100);
        setDepositAmount(penceToInputStr(depPence));
      }
    } catch {
      // ignore if total not entered yet
    }
  };

  // Live preview of Deposit + Balance math
  const splitPreview = useMemo(() => {
    if (entryMode !== 'split') return null;
    try {
      const totalPence = poundsInputToPence(cost);
      const depositPence = poundsInputToPence(depositAmount);
      const balancePence = totalPence - depositPence;
      return { totalPence, depositPence, balancePence, valid: depositPence > 0 && balancePence > 0 };
    } catch {
      return null;
    }
  }, [entryMode, cost, depositAmount]);

  const buildMetadataPayload = () => {
    const meta = {};
    const fAmt = Number(fxForeignAmount);
    const rate = Number(fxRate);
    if (
      saveFxMeta &&
      resolvedFxCode &&
      /^[A-Z]{3}$/.test(resolvedFxCode) &&
      Number.isFinite(fAmt) &&
      fAmt > 0 &&
      Number.isFinite(rate) &&
      rate > 0
    ) {
      meta.fx = {
        currency: resolvedFxCode,
        foreignAmount: fAmt,
        rate,
      };
    }

    const provider = bookingProvider.trim();
    const reference = bookingRef.trim();
    const url = bookingUrl.trim();
    if (provider || reference || url) {
      meta.booking = {
        ...(provider ? { provider } : {}),
        ...(reference ? { reference } : {}),
        ...(url ? { url } : {}),
      };
    }

    return Object.keys(meta).length > 0 ? meta : {};
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const shouldAdvanceReview =
      Boolean(isEdit && reviewContext && reviewContext.remainingAfterCurrent > 0) &&
      submitAdvanceRef.current !== false;
    submitAdvanceRef.current = true;
    setError('');
    try {
      const estimatedCostPence =
        estimatedCost.trim() === '' ? null : poundsInputToPence(estimatedCost);
      const costPence = poundsInputToPence(cost);
      if (costPence < 0 || (estimatedCostPence !== null && estimatedCostPence < 0)) {
        throw new Error('Costs cannot be negative');
      }

      const resolvedHolidayId = holidayId === '' ? null : Number(holidayId);
      const metadataPayload = buildMetadataPayload();
      const baseDesc = description.trim();
      const baseNotes = notes.trim();

      // Split into Deposit + Balance (2 standard rows via /api/expenses/batch)
      if (!isEdit && entryMode === 'split') {
        const depositPence = poundsInputToPence(depositAmount);
        const balancePence = costPence - depositPence;
        if (depositPence <= 0 || balancePence <= 0) {
          throw new Error('Deposit must be greater than £0 and less than the Total Cost');
        }

        const depDatePaidIso = isPaid ? ukToIso(datePaid || todayUk()) : null;
        const depDueIso = isPaid ? depDatePaidIso : ukToIso(estimatedDueDate);
        const balDueIso = ukToIso(balanceDueDate);

        // Proportionally split optional estimate if provided
        let depEstPence = null;
        let balEstPence = null;
        if (estimatedCostPence !== null && costPence > 0) {
          depEstPence = Math.round((estimatedCostPence * depositPence) / costPence);
          balEstPence = estimatedCostPence - depEstPence;
        }

        setSaving(true);
        await api.createExpensesBatch([
          {
            holiday_id: resolvedHolidayId,
            category,
            description: `${baseDesc} — Deposit`,
            estimated_cost_pence: depEstPence,
            cost_pence: depositPence,
            is_paid: isPaid ? 1 : 0,
            estimated_due_date: depDueIso,
            date_paid: depDatePaidIso,
            notes: baseNotes,
            metadata: metadataPayload,
          },
          {
            holiday_id: resolvedHolidayId,
            category,
            description: `${baseDesc} — Balance`,
            estimated_cost_pence: balEstPence,
            cost_pence: balancePence,
            is_paid: 0,
            estimated_due_date: balDueIso,
            date_paid: null,
            notes: baseNotes,
            metadata: metadataPayload,
          },
        ]);
        onSaved?.({ count: 2, mode: 'split' });
        onClose();
        return;
      }

      // Repeat Annually (2–5 standard rows via /api/expenses/batch)
      if (!isEdit && entryMode === 'annual') {
        const count = Number(repeatYears);
        if (!Number.isInteger(count) || count < 2 || count > 5) {
          throw new Error('Repeat years must be between 2 and 5');
        }
        const firstDatePaidIso = isPaid ? ukToIso(datePaid || todayUk()) : null;
        const firstDueIso = isPaid ? firstDatePaidIso : ukToIso(estimatedDueDate);

        const batchItems = [];
        for (let i = 0; i < count; i += 1) {
          const itemDueIso = i === 0 ? firstDueIso : addYearsClampedIsoClient(firstDueIso, i);
          const itemYear = itemDueIso.slice(0, 4);
          batchItems.push({
            holiday_id: resolvedHolidayId,
            category,
            description: `${baseDesc} (${itemYear})`,
            estimated_cost_pence: estimatedCostPence,
            cost_pence: costPence,
            is_paid: i === 0 && isPaid ? 1 : 0,
            estimated_due_date: itemDueIso,
            date_paid: i === 0 && isPaid ? firstDatePaidIso : null,
            notes: baseNotes,
            metadata: i === 0 ? metadataPayload : metadataPayload.fx ? { fx: metadataPayload.fx } : {},
          });
        }

        setSaving(true);
        await api.createExpensesBatch(batchItems);
        onSaved?.({ count, mode: 'annual' });
        onClose();
        return;
      }

      // Standard Single Create or Edit
      const datePaidIso = isPaid ? ukToIso(datePaid || todayUk()) : null;
      const estimatedDueIso = isPaid
        ? isEdit && estimatedDueDate
          ? ukToIso(estimatedDueDate)
          : datePaidIso
        : ukToIso(estimatedDueDate);

      setSaving(true);
      const payload = {
        holiday_id: resolvedHolidayId,
        category,
        description: baseDesc,
        estimated_cost_pence: estimatedCostPence,
        cost_pence: costPence,
        is_paid: isPaid ? 1 : 0,
        estimated_due_date: estimatedDueIso,
        date_paid: datePaidIso,
        notes: baseNotes,
        metadata: metadataPayload,
      };

      if (isEdit) {
        await api.updateExpense(expense.id, payload);
        onSaved?.({ count: 1, mode: 'edit', expenseId: expense.id, advanceReview: shouldAdvanceReview });
        if (!shouldAdvanceReview) {
          onClose();
        }
      } else {
        await api.createExpense(payload);
        onSaved?.({ count: 1, mode: 'single' });
        onClose();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const modalTitle = isEdit
    ? reviewContext
      ? `Review Expense (${reviewContext.currentPosition} of ${reviewContext.totalCount})`
      : 'Edit Expense'
    : duplicateFrom
      ? 'Duplicate Expense'
      : 'Add Expense';

  const rateSourceLabel =
    fxRateSource === 'saved'
      ? 'Saved rate'
      : fxRateSource === 'custom'
        ? 'Custom rate'
        : fxData?.source === 'ecb' && liveRateEntry?.isLive !== false
          ? `ECB rate${fxData.date ? ` (${isoToUk(fxData.date)})` : ''}`
          : 'Indicative rate';

  const displayRateNum = Number(fxRate);
  const hasValidRate = Number.isFinite(displayRateNum) && displayRateNum > 0;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={modalTitle} maxWidth="max-w-xl">
      <form onSubmit={handleSubmit} className="space-y-4">
        {isEdit && reviewContext && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/80 px-3 py-2 text-xs text-teal-900 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200">
            <span>
              <strong>{reviewContext.sourceLabel}:</strong> verify the due date and cost below, then
              save to continue.
            </span>
            <span className="font-semibold tabular-nums">
              {reviewContext.currentPosition} / {reviewContext.totalCount}
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Creation Mode Switcher (New / Duplicate only) */}
        {!isEdit && (
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-800 dark:bg-slate-800/70">
            {[
              { id: 'single', label: 'Single Expense' },
              { id: 'split', label: 'Deposit + Balance' },
              { id: 'annual', label: 'Repeat Annually' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setEntryMode(m.id)}
                className={`rounded-md px-2 py-1.5 font-medium transition ${
                  entryMode === m.id
                    ? 'bg-white text-teal-800 shadow-2xs dark:bg-slate-900 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="expense-holiday"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Holiday / Bucket
            </label>
            <select
              id="expense-holiday"
              value={holidayId}
              onChange={(e) => setHolidayId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">General / Non-Holiday</option>
              {holidays.map((h) => (
                <option key={h.id} value={String(h.id)}>
                  {h.name} ({h.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="expense-category"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Category
            </label>
            <select
              id="expense-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label
            htmlFor="expense-description"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Description <span className="text-rose-500">*</span>
          </label>
          <input
            id="expense-description"
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              entryMode === 'split'
                ? 'e.g. Lake Bled Hotel (creates Deposit & Balance rows)'
                : entryMode === 'annual'
                  ? 'e.g. Annual Travel Insurance'
                  : 'e.g. Hotel deposit, Return flights, Spending money'
            }
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        {/* Collapsible Foreign Currency (FX) Converter */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={() => setFxOpen((v) => !v)}
            aria-expanded={fxOpen}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
          >
            <span>Foreign Currency (FX) Converter</span>
            {fxOpen ? (
              <ChevronDownIcon className="h-3.5 w-3.5" />
            ) : (
              <ChevronRightIcon className="h-3.5 w-3.5" />
            )}
          </button>

          {fxOpen && (
            <div className="space-y-3 border-t border-slate-200 px-3 py-3 dark:border-slate-700">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="fx-currency"
                    className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Foreign Currency
                  </label>
                  <select
                    id="fx-currency"
                    value={fxCurrency}
                    onChange={(e) => handleCurrencyChange(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    {(fxData?.currencies || FALLBACK_FX_RATES.currencies).map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name} ({c.symbol})
                      </option>
                    ))}
                    <option value="CUSTOM">Other (3-letter code)...</option>
                  </select>
                  {fxCurrency === 'CUSTOM' && (
                    <input
                      type="text"
                      maxLength={3}
                      aria-label="Custom 3-letter currency code"
                      placeholder="e.g. HUF"
                      value={fxCustomCurrency}
                      onChange={(e) => setFxCustomCurrency(e.target.value.toUpperCase())}
                      className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs uppercase text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="fx-foreign-amount"
                    className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Amount in {resolvedFxCode || 'Foreign Currency'}
                  </label>
                  <input
                    id="fx-foreign-amount"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 850"
                    value={fxForeignAmount}
                    onChange={(e) => {
                      setFxForeignAmount(cleanCurrencyInput(e.target.value));
                      setFxAppliedNotice('');
                    }}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {/* Rate info strip + optional Custom Rate override */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <div className="tabular-nums">
                  {fxLoading ? (
                    <span>Loading exchange rate...</span>
                  ) : hasValidRate && resolvedFxCode ? (
                    <span>
                      1 {resolvedFxCode} = <strong>£{formatRateStr(displayRateNum)}</strong>{' '}
                      <span className="text-slate-400 dark:text-slate-500">
                        (£1 = {(1 / displayRateNum).toFixed(2)} {resolvedFxCode} · {rateSourceLabel})
                      </span>
                    </span>
                  ) : (
                    <span>Enter a custom GBP rate below for {resolvedFxCode || 'this currency'}.</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {fxCurrency !== 'CUSTOM' && fxRateSource !== 'auto' && liveRateEntry && (
                    <button
                      type="button"
                      onClick={handleResetToLiveRate}
                      className="inline-flex items-center gap-1 font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      <RefreshIcon className="h-3 w-3" />
                      <span>Use live rate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFxEditingRate((v) => !v)}
                    className="font-medium text-slate-600 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {fxEditingRate ? 'Hide rate' : 'Custom rate'}
                  </button>
                </div>
              </div>

              {fxEditingRate && (
                <div className="flex flex-wrap items-end gap-2 rounded-md border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
                  <div className="min-w-[160px] flex-1">
                    <label
                      htmlFor="fx-rate"
                      className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                    >
                      Custom Rate (GBP per 1 {resolvedFxCode || 'unit'})
                    </label>
                    <input
                      id="fx-rate"
                      type="text"
                      inputMode="decimal"
                      placeholder="e.g. 0.85"
                      value={fxRate}
                      onChange={(e) => {
                        const next = e.target.value.replace(/[^\d.]/g, '');
                        setFxRate(next);
                        setFxRateSource('custom');
                        setFxAppliedNotice('');
                      }}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  {fxForeignAmount && cost && (
                    <button
                      type="button"
                      onClick={deriveRateFromGbp}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      Calc from GBP Cost
                    </button>
                  )}
                </div>
              )}

              {/* Automatic GBP Conversion Result + Explicit Apply Buttons */}
              {fxConversion && resolvedFxCode && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-2.5 dark:border-teal-800/80 dark:bg-teal-950/40">
                  <div className="tabular-nums">
                    <div className="text-[11px] font-medium text-teal-800 dark:text-teal-300">
                      Converted GBP Value
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {fxConversion.foreignAmount.toLocaleString('en-GB', {
                        maximumFractionDigits: 2,
                      })}{' '}
                      {resolvedFxCode} ≈ {formatGBP(fxConversion.gbpPence)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={applyConvertedToEstimate}
                      className="rounded-md border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950/60"
                    >
                      Use as Estimate
                    </button>
                    <button
                      type="button"
                      onClick={applyConvertedToCost}
                      className="rounded-md bg-teal-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      Use {formatGBP(fxConversion.gbpPence)} as Cost
                    </button>
                  </div>
                </div>
              )}

              {fxAppliedNotice && (
                <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  ✓ {fxAppliedNotice}
                </div>
              )}

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={saveFxMeta}
                  onChange={(e) => setSaveFxMeta(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-teal-700"
                />
                Save FX details badge on expense
              </label>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="expense-estimated-cost"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              {entryMode === 'split' ? 'Total Estimated Cost (£)' : 'Estimated Cost (£)'}
            </label>
            <input
              id="expense-estimated-cost"
              type="text"
              inputMode="decimal"
              value={estimatedCost}
              onChange={(e) => handleEstimatedCostChange(e.target.value)}
              placeholder="Optional (leave blank if known)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Kept for Estimate vs. Reality comparison only.
            </p>
          </div>

          <div>
            <label
              htmlFor="expense-cost"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              {entryMode === 'split' ? 'Total Cost (£)' : 'Cost (£)'}{' '}
              <span className="text-rose-500">*</span>
            </label>
            <input
              id="expense-cost"
              type="text"
              inputMode="decimal"
              required
              value={cost}
              onChange={(e) => handleCostChange(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Drives projections and holiday totals.
            </p>
          </div>
        </div>

        {/* Live Estimate vs. Actual Delta */}
        {estimateDelta && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-medium tabular-nums ${
              estimateDelta.diffPence < 0
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50/80 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
            }`}
          >
            <span>Estimate vs. Actual difference</span>
            <span>
              {estimateDelta.diffPence < 0
                ? `${formatGBP(Math.abs(estimateDelta.diffPence))} under estimate`
                : `+${formatGBP(estimateDelta.diffPence)} over estimate`}
              {estimateDelta.pct !== null &&
                ` (${estimateDelta.diffPence < 0 ? '-' : '+'}${estimateDelta.pct.toFixed(1)}%)`}
            </span>
          </div>
        )}

        {/* Deposit + Balance Split Fields */}
        {!isEdit && entryMode === 'split' && (
          <div className="space-y-3 rounded-lg border border-teal-200 bg-teal-50/50 p-3.5 dark:border-teal-900/60 dark:bg-teal-950/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-teal-950 dark:text-teal-200">
                Deposit &amp; Balance Split (creates 2 standard rows)
              </span>
              <div className="flex gap-1">
                {DEPOSIT_PCT_CHIPS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyDepositPercent(pct)}
                    className="rounded border border-teal-300 bg-white px-2 py-0.5 text-[11px] font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300 dark:hover:bg-teal-950"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="expense-deposit-amount"
                  className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Deposit Amount (£) <span className="text-rose-500">*</span>
                </label>
                <input
                  id="expense-deposit-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(cleanCurrencyInput(e.target.value))}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <UkDateInput
                id="expense-balance-due"
                label="Final Balance Due Date"
                value={balanceDueDate}
                onChange={setBalanceDueDate}
                required
              />
            </div>

            {splitPreview && (
              <div
                className={`rounded-md px-2.5 py-1.5 text-xs tabular-nums ${
                  splitPreview.valid
                    ? 'bg-white text-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                {splitPreview.valid ? (
                  <>
                    Deposit: <strong>{formatGBP(splitPreview.depositPence)}</strong> · Remaining
                    Balance: <strong>{formatGBP(splitPreview.balancePence)}</strong> (Unpaid)
                  </>
                ) : (
                  'Deposit must be greater than £0.00 and less than Total Cost.'
                )}
              </div>
            )}
          </div>
        )}

        {/* Repeat Annually Selector */}
        {!isEdit && entryMode === 'annual' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sky-200 bg-sky-50/50 p-3.5 text-xs dark:border-sky-900/60 dark:bg-sky-950/25">
            <div>
              <div className="font-semibold text-sky-950 dark:text-sky-200">
                Repeat Annually (separate rows, +1 year each)
              </div>
              <div className="text-slate-600 dark:text-slate-400">
                Year 1 uses your status below; future years default to Unpaid.
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {[2, 3, 4, 5].map((yrs) => (
                <button
                  key={yrs}
                  type="button"
                  onClick={() => setRepeatYears(yrs)}
                  className={`rounded-md border px-2.5 py-1 font-semibold transition ${
                    repeatYears === yrs
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {yrs} yrs
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/60">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {entryMode === 'split'
                ? 'Deposit Payment Status'
                : entryMode === 'annual'
                  ? 'First Occurrence Status'
                  : 'Payment Status'}
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => handlePaidToggle(false)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  !isPaid
                    ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Unpaid
              </button>
              <button
                type="button"
                onClick={() => handlePaidToggle(true)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  isPaid
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                Paid
              </button>
            </div>
          </div>

          <div className="mt-3">
            {isPaid ? (
              <UkDateInput
                id="expense-date-paid"
                label={entryMode === 'split' ? 'Deposit Date Paid' : 'Date Paid'}
                value={datePaid}
                onChange={setDatePaid}
                required
                helperText={
                  isEdit &&
                  expense?.estimated_due_date &&
                  isoToUk(expense.estimated_due_date) !== datePaid
                    ? `Original due date: ${isoToUk(expense.estimated_due_date)} (projection uses Date Paid)`
                    : 'Used as the effective month in projections'
                }
              />
            ) : (
              <UkDateInput
                id="expense-due-date"
                label={entryMode === 'split' ? 'Deposit Due Date' : 'Estimated Due Date'}
                value={estimatedDueDate}
                onChange={setEstimatedDueDate}
                required
                helperText="Placeholder date (e.g. CC statement or balance due date)"
              />
            )}
          </div>
        </div>

        {/* Collapsible Booking Reference & Link */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={() => setBookingOpen((v) => !v)}
            aria-expanded={bookingOpen}
            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
          >
            <span>Booking Reference &amp; Link (optional)</span>
            {bookingOpen ? (
              <ChevronDownIcon className="h-3.5 w-3.5" />
            ) : (
              <ChevronRightIcon className="h-3.5 w-3.5" />
            )}
          </button>

          {bookingOpen && (
            <div className="space-y-3 border-t border-slate-200 px-3 py-3 dark:border-slate-700">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="booking-provider"
                    className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Provider / Airline / Hotel
                  </label>
                  <input
                    id="booking-provider"
                    type="text"
                    maxLength={120}
                    placeholder="e.g. British Airways, Booking.com"
                    value={bookingProvider}
                    onChange={(e) => setBookingProvider(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label
                    htmlFor="booking-ref"
                    className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                  >
                    Booking Reference
                  </label>
                  <input
                    id="booking-ref"
                    type="text"
                    maxLength={80}
                    placeholder="e.g. BA7X2K"
                    value={bookingRef}
                    onChange={(e) => setBookingRef(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="booking-url"
                  className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Booking Link (https://...)
                </label>
                <input
                  id="booking-url"
                  type="url"
                  maxLength={500}
                  placeholder="https://..."
                  value={bookingUrl}
                  onChange={(e) => setBookingUrl(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="expense-notes"
            className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
          >
            Notes
          </label>
          <textarea
            id="expense-notes"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div>
            {isEdit && reviewContext && reviewContext.remainingAfterCurrent > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => reviewContext.onSkip?.(expense.id)}
                className="rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                Skip for now
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            {isEdit && reviewContext && reviewContext.remainingAfterCurrent > 0 ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => {
                    submitAdvanceRef.current = false;
                    e.currentTarget.form?.requestSubmit();
                  }}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Save &amp; Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  onClick={() => {
                    submitAdvanceRef.current = true;
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  <span>
                    {saving
                      ? 'Saving...'
                      : `Save & Next (${reviewContext.remainingAfterCurrent} left)`}
                  </span>
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <button
                type="submit"
                disabled={saving}
                onClick={() => {
                  submitAdvanceRef.current = false;
                }}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {saving
                  ? 'Saving...'
                  : isEdit
                    ? reviewContext
                      ? 'Save & Finish Review'
                      : 'Save Changes'
                    : entryMode === 'split'
                      ? 'Create Deposit & Balance'
                      : entryMode === 'annual'
                        ? `Create ${repeatYears} Annual Items`
                        : 'Add Expense'}
              </button>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
