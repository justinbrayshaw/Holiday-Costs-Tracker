import express from 'express';
import {
  addDaysIso,
  daysBetweenIso,
  isValidIsoDate,
  isValidMonthKey,
  toMonthKey,
} from '../services/dateUtils.js';
import { loadEffectiveMetadata, loadSystemMetadata } from '../services/metadata.js';
import {
  calculateProjection,
  calculateRequiredExtraMonthlyPence,
  getContributionForMonth,
  isExpenseIncludedInProjection,
  loadAndCalculateFromDb,
} from '../services/projectionEngine.js';
import { HttpError, parsePlannedIdsParam, todayIsoDate } from '../utils/validation.js';
import { sanitizeSettings } from './settings.js';

const MAX_SIMULATION_PENCE = 100_000_000; // £1,000,000 cap for non-persistent simulator inputs

function parseNonNegativeSimPence(raw, fieldName) {
  if (raw === undefined || raw === null || raw === '') return 0;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) {
    throw new HttpError(400, `${fieldName} must be a non-negative integer in pence`);
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num < 0 || num > MAX_SIMULATION_PENCE) {
    throw new HttpError(400, `${fieldName} must be between 0 and ${MAX_SIMULATION_PENCE}`);
  }
  return num;
}

function parseOptionalMonthKey(raw, fieldName) {
  if (raw === undefined || raw === null || raw === '') return null;
  const str = String(raw).trim();
  if (!isValidMonthKey(str)) {
    throw new HttpError(400, `${fieldName} must be in YYYY-MM format`);
  }
  return str;
}

/**
 * Parses and validates shared projection query parameters (`plannedIds`, `referenceDate`,
 * `horizonMonths`, and optional simulator inputs) for `/api/dashboard`, `/api/projections`,
 * and CSV projection exports.
 */
export function resolveProjectionQuery(req, metadata) {
  const plannedIds = parsePlannedIdsParam(req.query.plannedIds);
  const referenceDate = req.query.referenceDate
    ? String(req.query.referenceDate)
    : todayIsoDate();

  if (!isValidIsoDate(referenceDate)) {
    throw new HttpError(400, 'referenceDate must be YYYY-MM-DD');
  }

  let horizonMonths = null;
  if (req.query.horizonMonths !== undefined) {
    const parsed = Number(req.query.horizonMonths);
    const { minHorizonMonths, maxHorizonMonths } = metadata.projection;
    if (!Number.isInteger(parsed) || parsed < minHorizonMonths || parsed > maxHorizonMonths) {
      throw new HttpError(
        400,
        `horizonMonths must be between ${minHorizonMonths} and ${maxHorizonMonths}`
      );
    }
    horizonMonths = parsed;
  }

  const extraMonthlyPence = parseNonNegativeSimPence(
    req.query.extraMonthlyPence,
    'extraMonthlyPence'
  );
  const oneOffTopUpPence = parseNonNegativeSimPence(
    req.query.oneOffTopUpPence,
    'oneOffTopUpPence'
  );
  const extraMonthlyStartMonth = parseOptionalMonthKey(
    req.query.extraMonthlyStartMonth,
    'extraMonthlyStartMonth'
  );
  const oneOffTopUpMonth = parseOptionalMonthKey(
    req.query.oneOffTopUpMonth,
    'oneOffTopUpMonth'
  );
  const includeInterest =
    req.query.includeInterest === '0' || req.query.includeInterest === 'false' ? false : true;

  return {
    plannedIds,
    referenceDate,
    horizonMonths,
    extraMonthlyPence,
    oneOffTopUpPence,
    extraMonthlyStartMonth,
    oneOffTopUpMonth,
    includeInterest,
  };
}

function resolvePortalUrl() {
  const raw = process.env.PORTAL_URL?.trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed PORTAL_URL
  }
  return null;
}

function loadProjectionOrBadRequest(db, options) {
  try {
    return loadAndCalculateFromDb(db, options);
  } catch (err) {
    if (String(err?.message || '').includes('Projection span')) {
      throw new HttpError(400, err.message);
    }
    throw err;
  }
}

function buildEnrichedPlannedHolidays(calc) {
  const summaryByHolidayId = new Map(
    calc.dashboard.holidaySummaries.map((hs) => [hs.holiday.id, hs])
  );
  return calc.holidays
    .filter((h) => h.status === 'Planned')
    .map((h) => {
      const hs = summaryByHolidayId.get(h.id);
      return {
        ...h,
        totalCostPence: hs ? hs.totalCostPence : 0,
        paidPence: hs ? hs.paidPence : 0,
        outstandingPence: hs ? hs.outstandingPence : 0,
      };
    });
}

function buildHolidayMilestones(holidays, includedPlannedSet) {
  return holidays
    .filter(
      (h) =>
        isValidIsoDate(h.start_date) &&
        (h.status === 'Booked' ||
          h.status === 'Completed' ||
          (h.status === 'Planned' && includedPlannedSet.has(h.id)))
    )
    .map((h) => ({
      id: h.id,
      name: h.name,
      status: h.status,
      start_date: h.start_date,
      end_date: h.end_date,
      monthKey: toMonthKey(h.start_date),
    }));
}

function buildUpcomingExpenses({ holidays, expenses, includedPlannedSet, referenceDate }) {
  const holidayById = new Map(holidays.map((h) => [h.id, h]));
  const cutoffIso = addDaysIso(referenceDate, 60);

  return expenses
    .filter(
      (exp) =>
        !exp.is_paid &&
        isValidIsoDate(exp.estimated_due_date) &&
        exp.estimated_due_date <= cutoffIso &&
        isExpenseIncludedInProjection(exp, holidayById, includedPlannedSet)
    )
    .sort((a, b) => a.estimated_due_date.localeCompare(b.estimated_due_date) || a.id - b.id)
    .map((exp) => {
      const holiday = exp.holiday_id != null ? holidayById.get(exp.holiday_id) : null;
      return {
        ...exp,
        holiday_name: holiday ? holiday.name : null,
        holiday_status: holiday ? holiday.status : null,
        isOverdue: exp.estimated_due_date < referenceDate,
        daysUntilDue: daysBetweenIso(referenceDate, exp.estimated_due_date),
      };
    });
}

function findLastReconciledDate(adjustments) {
  let latest = null;
  for (const adj of adjustments) {
    if (adj.type === 'Bank Reconciliation' && isValidIsoDate(adj.adjustment_date)) {
      if (!latest || adj.adjustment_date > latest) {
        latest = adj.adjustment_date;
      }
    }
  }
  return latest;
}

/**
 * Creates the `/api/metadata`, `/api/dashboard`, and `/api/projections` router.
 */
export function createProjectionsRouter({ db: fallbackDb = null } = {}) {
  const router = express.Router();
  const getDb = (req) => req.db || fallbackDb;

  router.get('/metadata', (req, res) => {
    const db = getDb(req);
    const portalUrl = resolvePortalUrl();
    res.json({
      metadata: {
        ...loadEffectiveMetadata(db),
        ...(portalUrl ? { portalUrl } : {}),
      },
    });
  });

  router.get('/dashboard', (req, res) => {
    const db = getDb(req);
    const metadata = loadSystemMetadata();
    const { plannedIds, referenceDate, horizonMonths } = resolveProjectionQuery(req, metadata);

    const calc = loadProjectionOrBadRequest(db, {
      horizonMonths,
      includedPlannedIds: plannedIds,
      referenceDate,
    });

    const includedPlannedSet = new Set(plannedIds);
    const months = calc.projection.months;
    const summaryStartIdx = calc.projection.isAnchorInFuture
      ? 0
      : Math.max(
          0,
          months.findIndex((m) => m.monthKey === calc.projection.referenceMonth)
        );

    const balanceSeries = months.slice(summaryStartIdx, summaryStartIdx + 24).map((m) => ({
      monthKey: m.monthKey,
      monthLabel: m.monthLabel,
      closingBalancePence: m.closingBalancePence,
      contributionPence: m.contributionPence,
      expensesPence: m.expensesPence,
      adjustmentsPence: m.adjustmentsPence,
      projectedInterestPence: m.projectedInterestPence || 0,
    }));

    const upcomingExpenses = buildUpcomingExpenses({
      holidays: calc.holidays,
      expenses: calc.expenses,
      includedPlannedSet,
      referenceDate,
    });

    const lastReconciledDate = findLastReconciledDate(calc.adjustments);
    const daysSinceReconciled = lastReconciledDate
      ? daysBetweenIso(lastReconciledDate, referenceDate)
      : null;

    const sortedContributions = [...calc.contributions].sort((a, b) =>
      a.effective_from.localeCompare(b.effective_from)
    );
    const activeContrib = getContributionForMonth(
      calc.projection.referenceMonth,
      sortedContributions
    );

    res.json({
      referenceDate,
      settings: sanitizeSettings(calc.settings),
      plannedHolidays: buildEnrichedPlannedHolidays(calc),
      includedPlannedIds: plannedIds,
      holidayMilestones: buildHolidayMilestones(calc.holidays, includedPlannedSet),
      balanceSeries,
      upcomingExpenses,
      lastReconciledDate,
      daysSinceReconciled,
      activeMonthlyContributionPence: activeContrib.amountPence,
      projectionSummary: {
        anchorMonth: calc.projection.anchorMonth,
        referenceMonth: calc.projection.referenceMonth,
        isAnchorInFuture: calc.projection.isAnchorInFuture,
        currentMonth: calc.projection.currentMonth,
        cashBalanceToday: calc.projection.cashBalanceToday,
        nextMonth: calc.projection.nextMonth,
        lowestNext12m: calc.projection.lowestNext12m,
        lowestNext24m: calc.projection.lowestNext24m,
        lowestOverall: calc.projection.lowestOverall,
        negativeMonths: calc.projection.negativeMonths,
      },
      dashboard: calc.dashboard,
    });
  });

  router.get('/projections', (req, res) => {
    const db = getDb(req);
    const metadata = loadSystemMetadata();
    const {
      plannedIds,
      referenceDate,
      horizonMonths,
      extraMonthlyPence,
      oneOffTopUpPence,
      extraMonthlyStartMonth,
      oneOffTopUpMonth,
      includeInterest,
    } = resolveProjectionQuery(req, metadata);

    const calc = loadProjectionOrBadRequest(db, {
      horizonMonths,
      includedPlannedIds: plannedIds,
      referenceDate,
      extraMonthlyPence,
      oneOffTopUpPence,
      extraMonthlyStartMonth,
      oneOffTopUpMonth,
      includeProjectedInterest: includeInterest,
    });

    const targetFloorPence = calc.settings.low_balance_warning_pence || 0;
    const isSimulated = extraMonthlyPence > 0 || oneOffTopUpPence > 0;
    const effectiveAerBps = includeInterest ? calc.settings.expected_aer_bps ?? 0 : 0;

    const baselineProjection = isSimulated
      ? calculateProjection({
          startingBalancePence: calc.settings.starting_balance_pence,
          startingBalanceDate: calc.settings.starting_balance_date,
          holidays: calc.holidays,
          expenses: calc.expenses,
          contributions: calc.contributions,
          adjustments: calc.adjustments,
          horizonMonths: horizonMonths ?? calc.settings.default_horizon_months ?? 60,
          includedPlannedIds: plannedIds,
          referenceDate,
          expectedAerBps: effectiveAerBps,
        })
      : calc.projection;

    const baselineRecommendation = calculateRequiredExtraMonthlyPence({
      projection: baselineProjection,
      targetFloorPence,
    });
    const currentRecommendation = isSimulated
      ? calculateRequiredExtraMonthlyPence({
          projection: calc.projection,
          targetFloorPence,
        })
      : baselineRecommendation;

    const includedPlannedSet = new Set(plannedIds);

    res.json({
      referenceDate,
      includeInterest,
      settings: sanitizeSettings(calc.settings),
      plannedHolidays: buildEnrichedPlannedHolidays(calc),
      includedPlannedIds: plannedIds,
      holidayMilestones: buildHolidayMilestones(calc.holidays, includedPlannedSet),
      projection: calc.projection,
      baselineRecommendation,
      currentRecommendation,
    });
  });

  router.get('/insights', (req, res) => {
    const db = getDb(req);
    const metadata = loadSystemMetadata();
    const { plannedIds, referenceDate } = resolveProjectionQuery(req, metadata);

    const calc = loadProjectionOrBadRequest(db, {
      horizonMonths: 60,
      includedPlannedIds: plannedIds,
      referenceDate,
    });

    // Annual savings inflows vs committed/included spend out across projection timeline
    const annualMap = new Map();
    for (const m of calc.projection.months) {
      const year = m.monthKey.slice(0, 4);
      if (!annualMap.has(year)) {
        annualMap.set(year, {
          year,
          savingsInPence: 0,
          spendOutPence: 0,
          interestPence: 0,
          closingBalancePence: m.closingBalancePence,
        });
      }
      const entry = annualMap.get(year);
      entry.savingsInPence += m.contributionPence + Math.max(0, m.adjustmentsPence);
      entry.spendOutPence += m.expensesPence + Math.max(0, -m.adjustmentsPence);
      entry.interestPence += m.projectedInterestPence || 0;
      entry.closingBalancePence = m.closingBalancePence;
    }

    res.json({
      referenceDate,
      annualComparison: Array.from(annualMap.values()),
      holidays: calc.holidays,
      expenses: calc.expenses,
    });
  });

  return router;
}
