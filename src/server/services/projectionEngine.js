import {
  addMonths,
  formatMonthLabel,
  isValidIsoDate,
  isValidMonthKey,
  monthsBetween,
  toMonthKey,
} from './dateUtils.js';

export const MAX_PROJECTION_SPAN_MONTHS = 600;

/**
 * Resolves the date an expense hits the cashflow projection:
 * - Unpaid items hit in `estimated_due_date`'s month.
 * - Paid items with `date_paid` hit in `date_paid`'s month instead.
 */
export function getEffectiveExpenseDate(expense) {
  if (expense.is_paid && expense.date_paid) {
    return expense.date_paid;
  }
  return expense.estimated_due_date;
}

/**
 * Determines whether an expense participates in the balance projection:
 * - General / Non-Holiday expenses (`holiday_id == null`) are always included.
 * - `Cancelled` holidays retain `Paid` sunk costs and exclude remaining `Unpaid` items.
 * - `Planned` holidays retain `Paid` sunk costs and include `Unpaid` items only when toggled on in `includedPlannedSet`.
 * - `Booked` and `Completed` holidays are always included.
 */
export function isExpenseIncludedInProjection(expense, holidayById, includedPlannedSet) {
  if (expense.holiday_id == null) {
    return true;
  }
  const holiday = holidayById.get(expense.holiday_id);
  if (!holiday) {
    return true;
  }
  if (holiday.status === 'Cancelled') {
    return Boolean(expense.is_paid);
  }
  if (holiday.status === 'Planned') {
    return Boolean(expense.is_paid) || includedPlannedSet.has(holiday.id);
  }
  return true;
}

/**
 * Resolves the active monthly savings rule for `monthKey` (`YYYY-MM`).
 * Rules are sorted chronologically and apply from the 1st of their `effective_from`
 * month onward until superseded by a newer rule (or £0.00 to pause).
 */
export function getContributionForMonth(monthKey, sortedContributions) {
  const monthStart = `${monthKey}-01`;
  let activeRule = null;

  for (const rule of sortedContributions) {
    if (rule.effective_from <= monthStart) {
      activeRule = rule;
    } else {
      break;
    }
  }

  return {
    rule: activeRule,
    amountPence: activeRule ? activeRule.monthly_amount_pence : 0,
  };
}

/**
 * Computes the full month-by-month balance projection starting from `startingBalanceDate`
 * through `horizonMonths` past `referenceDate` (or past `startingBalanceDate` if
 * `referenceDate` is omitted or earlier than the anchor).
 *
 * All calculations run strictly in integer GBP pence.
 */
export function calculateProjection({
  startingBalancePence,
  startingBalanceDate,
  holidays = [],
  expenses = [],
  contributions = [],
  adjustments = [],
  horizonMonths = 60,
  includedPlannedIds = [],
  referenceDate = null,
  extraMonthlyPence = 0,
  oneOffTopUpPence = 0,
  extraMonthlyStartMonth = null,
  oneOffTopUpMonth = null,
  expectedAerBps = 0,
}) {
  if (!Number.isSafeInteger(startingBalancePence)) {
    throw new Error('startingBalancePence must be a safe integer');
  }
  if (!isValidIsoDate(startingBalanceDate)) {
    throw new Error(`Invalid startingBalanceDate: "${startingBalanceDate}"`);
  }
  if (!Number.isInteger(horizonMonths) || horizonMonths < 1) {
    throw new Error('horizonMonths must be a positive integer');
  }
  if (!Number.isSafeInteger(extraMonthlyPence) || extraMonthlyPence < 0) {
    throw new Error('extraMonthlyPence must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(oneOffTopUpPence) || oneOffTopUpPence < 0) {
    throw new Error('oneOffTopUpPence must be a non-negative safe integer');
  }
  if (extraMonthlyStartMonth != null && !isValidMonthKey(extraMonthlyStartMonth)) {
    throw new Error(`Invalid extraMonthlyStartMonth: "${extraMonthlyStartMonth}"`);
  }
  if (oneOffTopUpMonth != null && !isValidMonthKey(oneOffTopUpMonth)) {
    throw new Error(`Invalid oneOffTopUpMonth: "${oneOffTopUpMonth}"`);
  }
  if (!Number.isSafeInteger(expectedAerBps) || expectedAerBps < 0 || expectedAerBps > 2500) {
    throw new Error('expectedAerBps must be an integer between 0 and 2500');
  }

  // Compound monthly equivalent factor matching UK AER definition: (1 + AER)^(1/12) - 1
  const monthlyInterestFactor =
    expectedAerBps > 0 ? Math.pow(1 + expectedAerBps / 10000, 1 / 12) - 1 : 0;

  const includedPlannedSet =
    includedPlannedIds instanceof Set ? includedPlannedIds : new Set(includedPlannedIds);

  const holidayById = new Map(holidays.map((h) => [h.id, h]));
  const sortedContributions = [...contributions].sort((a, b) =>
    a.effective_from.localeCompare(b.effective_from)
  );

  const anchorMonth = toMonthKey(startingBalanceDate);
  const effectiveReferenceDate =
    referenceDate && isValidIsoDate(referenceDate) ? referenceDate : startingBalanceDate;
  const refMonth = toMonthKey(effectiveReferenceDate);
  const simStartMonth = refMonth > anchorMonth ? refMonth : anchorMonth;
  const effectiveExtraStartMonth =
    extraMonthlyStartMonth && extraMonthlyStartMonth >= anchorMonth
      ? extraMonthlyStartMonth
      : simStartMonth;
  const effectiveTopUpMonth =
    oneOffTopUpMonth && oneOffTopUpMonth >= anchorMonth ? oneOffTopUpMonth : simStartMonth;

  // Always project at least `horizonMonths` from the anchor, extending further if
  // `referenceDate` is already months ahead of the anchor date.
  const monthsFromAnchorToHorizon = Math.max(
    horizonMonths,
    monthsBetween(anchorMonth, refMonth) + horizonMonths
  );
  if (monthsFromAnchorToHorizon > MAX_PROJECTION_SPAN_MONTHS) {
    throw new Error(
      `Projection span (${monthsFromAnchorToHorizon} months) exceeds maximum allowed (${MAX_PROJECTION_SPAN_MONTHS} months). Check your anchor or reference date.`
    );
  }

  // Bucket expenses and adjustments by effective `YYYY-MM`.
  // Paid expenses and adjustments strictly before `startingBalanceDate` are ignored because
  // they are already reflected in the opening bank balance. Overdue unpaid expenses due before
  // `startingBalanceDate` have not been paid yet, so they remain a liability in `anchorMonth`.
  const expensesByMonth = new Map();
  for (const expense of expenses) {
    if (!isExpenseIncludedInProjection(expense, holidayById, includedPlannedSet)) {
      continue;
    }
    const effectiveDate = getEffectiveExpenseDate(expense);
    if (!isValidIsoDate(effectiveDate)) {
      continue;
    }
    if (expense.is_paid && effectiveDate < startingBalanceDate) {
      continue;
    }
    const monthKey =
      !expense.is_paid && effectiveDate < startingBalanceDate
        ? anchorMonth
        : toMonthKey(effectiveDate);
    if (!expensesByMonth.has(monthKey)) {
      expensesByMonth.set(monthKey, []);
    }
    const holiday = expense.holiday_id != null ? holidayById.get(expense.holiday_id) : null;
    expensesByMonth.get(monthKey).push({
      ...expense,
      effective_date: effectiveDate,
      is_overdue_pre_anchor: !expense.is_paid && effectiveDate < startingBalanceDate,
      holiday_name: holiday ? holiday.name : null,
      holiday_status: holiday ? holiday.status : null,
    });
  }

  const adjustmentsByMonth = new Map();
  for (const adj of adjustments) {
    if (!isValidIsoDate(adj.adjustment_date) || adj.adjustment_date < startingBalanceDate) {
      continue;
    }
    const monthKey = toMonthKey(adj.adjustment_date);
    if (!adjustmentsByMonth.has(monthKey)) {
      adjustmentsByMonth.set(monthKey, []);
    }
    adjustmentsByMonth.get(monthKey).push(adj);
  }

  const months = [];
  let runningBalancePence = startingBalancePence;

  for (let i = 0; i < monthsFromAnchorToHorizon; i += 1) {
    const monthKey = addMonths(anchorMonth, i);
    const monthFirstDate = `${monthKey}-01`;
    const openingBalancePence = runningBalancePence;

    // Contributions land on the 1st of the month; if the anchor date is mid-month
    // (e.g. 15th), that month's 1st already occurred prior to the opening balance.
    const contrib =
      monthFirstDate >= startingBalanceDate
        ? getContributionForMonth(monthKey, sortedContributions)
        : { rule: null, amountPence: 0 };

    const simulatedExtraContributionPence =
      extraMonthlyPence > 0 && monthKey >= effectiveExtraStartMonth ? extraMonthlyPence : 0;
    const simulatedTopUpPence =
      oneOffTopUpPence > 0 && monthKey === effectiveTopUpMonth ? oneOffTopUpPence : 0;

    const monthAdjustments = adjustmentsByMonth.get(monthKey) || [];
    const baseAdjustmentsPence = monthAdjustments.reduce((sum, a) => sum + a.amount_pence, 0);
    const adjustmentsPence = baseAdjustmentsPence + simulatedTopUpPence;
    const contributionPence = contrib.amountPence + simulatedExtraContributionPence;

    const monthExpenses = expensesByMonth.get(monthKey) || [];
    const expensesPence = monthExpenses.reduce((sum, e) => sum + e.cost_pence, 0);
    const paidExpensesPence = monthExpenses.reduce(
      (sum, e) => sum + (e.is_paid ? e.cost_pence : 0),
      0
    );
    const unpaidExpensesPence = expensesPence - paidExpensesPence;

    // Optional projected savings interest applies strictly on future months after `refMonth`
    // when opening balance is positive; historical months and current month never get synthetic interest.
    const projectedInterestPence =
      monthlyInterestFactor > 0 && monthKey > refMonth && openingBalancePence > 0
        ? Math.round(openingBalancePence * monthlyInterestFactor)
        : 0;

    const closingBalancePence =
      openingBalancePence +
      contributionPence +
      adjustmentsPence +
      projectedInterestPence -
      expensesPence;

    months.push({
      monthKey,
      monthLabel: formatMonthLabel(monthKey),
      openingBalancePence,
      contributionPence,
      baseContributionPence: contrib.amountPence,
      simulatedExtraContributionPence,
      simulatedTopUpPence,
      contributionRule: contrib.rule,
      adjustmentsPence,
      projectedInterestPence,
      expensesPence,
      paidExpensesPence,
      unpaidExpensesPence,
      closingBalancePence,
      expenses: monthExpenses,
      adjustments: monthAdjustments,
    });

    runningBalancePence = closingBalancePence;
  }

  const refMonthIdx = months.findIndex((m) => m.monthKey === refMonth);
  const isAnchorInFuture = refMonthIdx === -1;
  const summaryStartIdx = isAnchorInFuture ? 0 : refMonthIdx;

  // When the anchor date is in a future month relative to `referenceDate`, there is no
  // active current month in the ledger yet; `nextMonth` points to the first anchor month.
  const currentMonth = isAnchorInFuture ? null : months[refMonthIdx] || null;
  const nextMonth = isAnchorInFuture ? months[0] || null : months[refMonthIdx + 1] || null;

  // Compute cash-basis "Balance today" as of `effectiveReferenceDate` (matching bank reconciliation:
  // excludes unpaid bills, future-dated same-month items, synthetic AER, and unsaved simulations).
  let cashBalanceToday = null;
  if (currentMonth && effectiveReferenceDate >= startingBalanceDate) {
    const unpaidInMonth = currentMonth.expenses.filter((e) => !e.is_paid);
    const unpaidInMonthPence = unpaidInMonth.reduce((sum, e) => sum + e.cost_pence, 0);

    const unpaidPrior = months
      .slice(0, refMonthIdx)
      .flatMap((m) => m.expenses.filter((e) => !e.is_paid));
    const unpaidPriorPence = unpaidPrior.reduce((sum, e) => sum + e.cost_pence, 0);

    const futurePaidInMonthPence = currentMonth.expenses
      .filter((e) => e.is_paid && e.effective_date > effectiveReferenceDate)
      .reduce((sum, e) => sum + e.cost_pence, 0);

    const futureAdjustmentsInMonthPence = currentMonth.adjustments
      .filter((a) => a.adjustment_date > effectiveReferenceDate)
      .reduce((sum, a) => sum + a.amount_pence, 0);

    const simulatedThroughCurrentMonthPence = months
      .slice(0, refMonthIdx + 1)
      .reduce(
        (sum, m) =>
          sum + (m.simulatedExtraContributionPence || 0) + (m.simulatedTopUpPence || 0),
        0
      );

    const projectedInterestThroughCurrentMonthPence = months
      .slice(0, refMonthIdx + 1)
      .reduce((sum, m) => sum + (m.projectedInterestPence || 0), 0);

    const balancePence =
      currentMonth.closingBalancePence +
      unpaidInMonthPence +
      unpaidPriorPence +
      futurePaidInMonthPence -
      futureAdjustmentsInMonthPence -
      simulatedThroughCurrentMonthPence -
      projectedInterestThroughCurrentMonthPence;

    cashBalanceToday = {
      asOfDate: effectiveReferenceDate,
      balancePence,
      monthKey: currentMonth.monthKey,
      monthLabel: currentMonth.monthLabel,
      closingBalancePence: currentMonth.closingBalancePence,
      unpaidInMonthPence,
      unpaidInMonthCount: unpaidInMonth.length,
      unpaidPriorPence,
      unpaidPriorCount: unpaidPrior.length,
      paidInMonthPence: currentMonth.paidExpensesPence,
      settledPaidInMonthPence: currentMonth.paidExpensesPence - futurePaidInMonthPence,
      futurePaidInMonthPence,
      futureAdjustmentsInMonthPence,
      simulatedThroughCurrentMonthPence,
    };
  }

  const findLowestFromIdx = (windowMonths) => {
    const slice = months.slice(summaryStartIdx, summaryStartIdx + windowMonths);
    if (slice.length === 0) return null;
    return slice.reduce(
      (min, row) => (row.closingBalancePence < min.closingBalancePence ? row : min),
      slice[0]
    );
  };

  const toLowestSummary = (row) =>
    row
      ? {
          monthKey: row.monthKey,
          monthLabel: row.monthLabel,
          closingBalancePence: row.closingBalancePence,
        }
      : null;

  const lowestNext12m = toLowestSummary(findLowestFromIdx(12));
  const lowestNext24m = toLowestSummary(findLowestFromIdx(24));
  const lowestOverall = toLowestSummary(findLowestFromIdx(months.length - summaryStartIdx));
  const negativeMonths = months
    .slice(summaryStartIdx)
    .filter((m) => m.closingBalancePence < 0)
    .map((m) => ({
      monthKey: m.monthKey,
      monthLabel: m.monthLabel,
      closingBalancePence: m.closingBalancePence,
    }));

  return {
    startingBalanceDate,
    anchorMonth,
    referenceDate: effectiveReferenceDate,
    referenceMonth: refMonth,
    isAnchorInFuture,
    expectedAerBps,
    simulation: {
      extraMonthlyPence,
      oneOffTopUpPence,
      extraMonthlyStartMonth: extraMonthlyPence > 0 ? effectiveExtraStartMonth : null,
      oneOffTopUpMonth: oneOffTopUpPence > 0 ? effectiveTopUpMonth : null,
      active: extraMonthlyPence > 0 || oneOffTopUpPence > 0,
    },
    months,
    currentMonth,
    cashBalanceToday,
    nextMonth,
    lowestNext12m,
    lowestNext24m,
    lowestOverall,
    negativeMonths,
  };
}

/**
 * Computes the exact minimum extra monthly saving (in integer pence from `referenceMonth`
 * or `anchorMonth` onward) and/or single one-off top-up needed so the projected closing
 * balance never dips below `targetFloorPence` (e.g. `low_balance_warning_pence` or `£0`).
 */
export function calculateRequiredExtraMonthlyPence({ projection, targetFloorPence = 0 }) {
  const floor =
    Number.isSafeInteger(targetFloorPence) && targetFloorPence > 0 ? targetFloorPence : 0;
  const months = projection?.months || [];
  const startIdx = projection?.isAnchorInFuture
    ? 0
    : Math.max(
        0,
        months.findIndex((m) => m.monthKey === projection?.referenceMonth)
      );
  const windowMonths = months.slice(startIdx);

  if (windowMonths.length === 0) {
    return {
      isBelowTarget: false,
      targetFloorPence: floor,
      shortfallPence: 0,
      requiredExtraMonthlyPence: 0,
      requiredOneOffTopUpPence: 0,
      lowestMonth: null,
      bindingMonth: null,
      monthsUntilLowest: 0,
    };
  }

  let lowestRow = windowMonths[0];
  let monthsUntilLowest = 1;
  let requiredExtraMonthlyPence = 0;
  let bindingRow = null;
  let bindingMonthsAvailable = 0;

  for (let i = 0; i < windowMonths.length; i += 1) {
    const row = windowMonths[i];
    const monthsAvailable = i + 1;
    if (row.closingBalancePence < lowestRow.closingBalancePence) {
      lowestRow = row;
      monthsUntilLowest = monthsAvailable;
    }
    if (row.closingBalancePence < floor) {
      const deficit = floor - row.closingBalancePence;
      const monthlyNeeded = Math.ceil(deficit / monthsAvailable);
      if (monthlyNeeded > requiredExtraMonthlyPence) {
        requiredExtraMonthlyPence = monthlyNeeded;
        bindingRow = row;
        bindingMonthsAvailable = monthsAvailable;
      }
    }
  }

  const shortfallPence = Math.max(0, floor - lowestRow.closingBalancePence);

  return {
    isBelowTarget: shortfallPence > 0,
    targetFloorPence: floor,
    shortfallPence,
    requiredExtraMonthlyPence,
    requiredOneOffTopUpPence: shortfallPence,
    lowestMonth: {
      monthKey: lowestRow.monthKey,
      monthLabel: lowestRow.monthLabel,
      closingBalancePence: lowestRow.closingBalancePence,
    },
    bindingMonth: bindingRow
      ? {
          monthKey: bindingRow.monthKey,
          monthLabel: bindingRow.monthLabel,
          closingBalancePence: bindingRow.closingBalancePence,
          monthsAvailable: bindingMonthsAvailable,
        }
      : null,
    monthsUntilLowest,
  };
}

/**
 * Aggregates paid, outstanding, and estimate totals per holiday, for General / Non-Holiday
 * items, and across committed/planned/cancelled categories for the Dashboard.
 */
export function calculateDashboardSummary({
  holidays = [],
  expenses = [],
  includedPlannedIds = [],
}) {
  const includedPlannedSet =
    includedPlannedIds instanceof Set ? includedPlannedIds : new Set(includedPlannedIds);

  const expensesByHolidayId = new Map();
  const generalExpenses = [];

  for (const e of expenses) {
    if (e.holiday_id == null) {
      generalExpenses.push(e);
    } else {
      if (!expensesByHolidayId.has(e.holiday_id)) {
        expensesByHolidayId.set(e.holiday_id, []);
      }
      expensesByHolidayId.get(e.holiday_id).push(e);
    }
  }

  const summarizeGroup = (items, status = null) => {
    let totalCostPence = 0;
    let paidPence = 0;
    let outstandingPence = 0;
    let estimatedTotalPence = 0;
    let unpaidCount = 0;
    let hasEstimates = false;

    for (const item of items) {
      const isCancelledUnpaid = status === 'Cancelled' && !item.is_paid;
      if (isCancelledUnpaid) {
        continue;
      }

      totalCostPence += item.cost_pence;
      if (item.is_paid) {
        paidPence += item.cost_pence;
      } else {
        outstandingPence += item.cost_pence;
        unpaidCount += 1;
      }
      if (item.estimated_cost_pence != null) {
        estimatedTotalPence += item.estimated_cost_pence;
        hasEstimates = true;
      }
    }

    return {
      totalCostPence,
      paidPence,
      outstandingPence,
      estimatedTotalPence,
      expenseCount: items.length,
      unpaidCount,
      hasEstimates,
    };
  };

  const holidaySummaries = holidays.map((holiday) => {
    const items = expensesByHolidayId.get(holiday.id) || [];
    const stats = summarizeGroup(items, holiday.status);
    return {
      holiday,
      ...stats,
      isIncludedInProjection:
        holiday.status === 'Booked' ||
        holiday.status === 'Completed' ||
        (holiday.status === 'Planned' && includedPlannedSet.has(holiday.id)),
    };
  });

  const generalSummary = summarizeGroup(generalExpenses, null);

  let committedTotalPence = generalSummary.totalCostPence;
  let committedPaidPence = generalSummary.paidPence;
  let committedOutstandingPence = generalSummary.outstandingPence;
  let plannedTotalPence = 0;
  let plannedOutstandingPence = 0;
  let cancelledSunkPence = 0;

  for (const hs of holidaySummaries) {
    if (hs.holiday.status === 'Booked' || hs.holiday.status === 'Completed') {
      committedTotalPence += hs.totalCostPence;
      committedPaidPence += hs.paidPence;
      committedOutstandingPence += hs.outstandingPence;
    } else if (hs.holiday.status === 'Planned') {
      plannedTotalPence += hs.totalCostPence;
      plannedOutstandingPence += hs.outstandingPence;
      committedTotalPence += hs.paidPence;
      committedPaidPence += hs.paidPence;
    } else if (hs.holiday.status === 'Cancelled') {
      cancelledSunkPence += hs.paidPence;
      committedTotalPence += hs.paidPence;
      committedPaidPence += hs.paidPence;
    }
  }

  return {
    holidaySummaries,
    generalSummary,
    totals: {
      committedTotalPence,
      committedPaidPence,
      committedOutstandingPence,
      plannedTotalPence,
      plannedOutstandingPence,
      cancelledSunkPence,
    },
  };
}

/**
 * Compares an actual bank balance on `targetDate` against the projected cash balance
 * as of `targetDate` (excluding unpaid bills through `monthKey` and same-month paid items
 * or adjustments dated after `targetDate` so mid-month checks don't permanently credit unpaid bills).
 */
export function calculateReconciliation({ targetBalancePence, targetDate, projection }) {
  if (!Number.isSafeInteger(targetBalancePence)) {
    throw new Error('targetBalancePence must be a safe integer');
  }
  if (!isValidIsoDate(targetDate)) {
    throw new Error(`Invalid targetDate "${targetDate}"`);
  }
  if (
    projection.startingBalanceDate &&
    isValidIsoDate(projection.startingBalanceDate) &&
    targetDate < projection.startingBalanceDate
  ) {
    throw new Error(
      `Reconciliation date (${targetDate}) cannot be earlier than your starting balance anchor date (${projection.startingBalanceDate})`
    );
  }
  const monthKey = toMonthKey(targetDate);
  const rowIndex = projection.months.findIndex((m) => m.monthKey === monthKey);
  if (rowIndex === -1) {
    throw new Error(`Month "${monthKey}" is outside the projection window`);
  }
  const row = projection.months[rowIndex];

  const unpaidInMonth = row.expenses.filter((e) => !e.is_paid);
  const unpaidInMonthPence = unpaidInMonth.reduce((sum, e) => sum + e.cost_pence, 0);

  const unpaidPrior = projection.months
    .slice(0, rowIndex)
    .flatMap((m) => m.expenses.filter((e) => !e.is_paid));
  const unpaidPriorPence = unpaidPrior.reduce((sum, e) => sum + e.cost_pence, 0);

  const unpaidThroughMonthCount = unpaidInMonth.length + unpaidPrior.length;
  const unpaidThroughMonthPence = unpaidInMonthPence + unpaidPriorPence;

  const futurePaidInMonth = row.expenses.filter(
    (e) => e.is_paid && e.effective_date > targetDate
  );
  const futurePaidInMonthPence = futurePaidInMonth.reduce((sum, e) => sum + e.cost_pence, 0);

  const futureAdjustmentsInMonth = row.adjustments.filter(
    (a) => a.adjustment_date > targetDate
  );
  const futureAdjustmentsInMonthPence = futureAdjustmentsInMonth.reduce(
    (sum, a) => sum + a.amount_pence,
    0
  );

  // Never include synthetic projected AER interest in real cash-basis bank reconciliation.
  const projectedInterestThroughMonthPence = projection.months
    .slice(0, rowIndex + 1)
    .reduce((sum, m) => sum + (m.projectedInterestPence || 0), 0);

  const projectedBalanceAsOfDatePence =
    row.closingBalancePence +
    unpaidThroughMonthPence +
    futurePaidInMonthPence -
    futureAdjustmentsInMonthPence -
    projectedInterestThroughMonthPence;

  const cashDifferencePence = targetBalancePence - projectedBalanceAsOfDatePence;

  return {
    monthKey,
    monthLabel: row.monthLabel,
    projectedClosingBalancePence: row.closingBalancePence,
    projectedBalanceAsOfDatePence,
    projectedBalanceBeforeUnpaidPence: projectedBalanceAsOfDatePence,
    targetBalancePence,
    differencePence: cashDifferencePence,
    cashDifferencePence,
    endOfMonthDifferencePence: targetBalancePence - row.closingBalancePence,
    unpaidInMonthCount: unpaidInMonth.length,
    unpaidInMonthPence,
    unpaidPriorCount: unpaidPrior.length,
    unpaidPriorPence,
    unpaidThroughMonthCount,
    unpaidThroughMonthPence,
    futurePaidInMonthCount: futurePaidInMonth.length,
    futurePaidInMonthPence,
    futureAdjustmentsInMonthCount: futureAdjustmentsInMonth.length,
    futureAdjustmentsInMonthPence,
  };
}

/**
 * Loads settings and ledger tables from SQLite and returns both the monthly
 * projection and the dashboard summary.
 */
export function loadAndCalculateFromDb(
  db,
  {
    horizonMonths = null,
    includedPlannedIds = [],
    referenceDate = null,
    extraMonthlyPence = 0,
    oneOffTopUpPence = 0,
    extraMonthlyStartMonth = null,
    oneOffTopUpMonth = null,
    includeProjectedInterest = true,
  } = {}
) {
  const settings = db.prepare('SELECT * FROM app_settings WHERE id = 1').get();
  if (!settings) {
    throw new Error('App settings have not been initialized');
  }

  const holidays = db.prepare('SELECT * FROM holidays ORDER BY start_date ASC, id ASC').all();
  const expenses = db
    .prepare('SELECT * FROM expenses ORDER BY estimated_due_date ASC, id ASC')
    .all();
  const contributions = db
    .prepare('SELECT * FROM savings_contributions ORDER BY effective_from ASC')
    .all();
  const adjustments = db
    .prepare('SELECT * FROM adjustments ORDER BY adjustment_date ASC, id ASC')
    .all();

  const resolvedHorizon = horizonMonths ?? settings.default_horizon_months ?? 60;
  const expectedAerBps = includeProjectedInterest ? settings.expected_aer_bps ?? 0 : 0;

  const projection = calculateProjection({
    startingBalancePence: settings.starting_balance_pence,
    startingBalanceDate: settings.starting_balance_date,
    holidays,
    expenses,
    contributions,
    adjustments,
    horizonMonths: resolvedHorizon,
    includedPlannedIds,
    referenceDate,
    extraMonthlyPence,
    oneOffTopUpPence,
    extraMonthlyStartMonth,
    oneOffTopUpMonth,
    expectedAerBps,
  });

  const dashboard = calculateDashboardSummary({
    holidays,
    expenses,
    includedPlannedIds,
  });

  return {
    settings,
    holidays,
    expenses,
    contributions,
    adjustments,
    projection,
    dashboard,
  };
}
