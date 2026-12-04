import { describe, expect, it } from 'vitest';
import {
  calculateDashboardSummary,
  calculateProjection,
  calculateReconciliation,
  calculateRequiredExtraMonthlyPence,
  getContributionForMonth,
  getEffectiveExpenseDate,
} from '../src/server/services/projectionEngine.js';

describe('projectionEngine', () => {
  it('switches effective expense date to date_paid once Paid', () => {
    const unpaidCardExpense = {
      id: 1,
      holiday_id: 1,
      is_paid: 0,
      estimated_due_date: '2026-12-01',
      date_paid: null,
      cost_pence: 50000,
    };
    expect(getEffectiveExpenseDate(unpaidCardExpense)).toBe('2026-12-01');

    const paidEarlyCardExpense = {
      ...unpaidCardExpense,
      is_paid: 1,
      date_paid: '2026-11-23',
    };
    expect(getEffectiveExpenseDate(paidEarlyCardExpense)).toBe('2026-11-23');
  });

  it('applies step-change monthly savings rules in perpetuity until superseded', () => {
    const contributions = [
      { effective_from: '2026-09-01', monthly_amount_pence: 120000 },
      { effective_from: '2026-12-01', monthly_amount_pence: 130000 },
      { effective_from: '2027-03-01', monthly_amount_pence: 0 },
      { effective_from: '2027-05-01', monthly_amount_pence: 150000 },
    ];

    expect(getContributionForMonth('2026-08', contributions).amountPence).toBe(0);
    expect(getContributionForMonth('2026-09', contributions).amountPence).toBe(120000);
    expect(getContributionForMonth('2026-11', contributions).amountPence).toBe(120000);
    expect(getContributionForMonth('2026-12', contributions).amountPence).toBe(130000);
    expect(getContributionForMonth('2027-03', contributions).amountPence).toBe(0);
    expect(getContributionForMonth('2027-06', contributions).amountPence).toBe(150000);
  });

  it('calculates exact penny-accurate multi-month balances and moves paid-early expenses to actual month', () => {
    const holidays = [
      { id: 1, name: '2026 Autumn Trip', status: 'Completed' },
      { id: 2, name: '2026 Winter Break', status: 'Booked' },
    ];
    const contributions = [
      { effective_from: '2026-09-01', monthly_amount_pence: 120000 },
      { effective_from: '2026-11-01', monthly_amount_pence: 130000 },
    ];
    const adjustments = [
      { adjustment_date: '2026-08-03', type: 'Interest', amount_pence: 332, description: 'Interest' },
      { adjustment_date: '2026-08-10', type: 'Top-up / Bonus', amount_pence: 10000, description: 'Bonus' },
      { adjustment_date: '2026-08-11', type: 'Other', amount_pence: -10100, description: 'One-off out' },
      { adjustment_date: '2026-09-01', type: 'Interest', amount_pence: 304, description: 'Interest' },
      { adjustment_date: '2026-09-27', type: 'Bank Reconciliation', amount_pence: 87655, description: 'Manual adj' },
      { adjustment_date: '2026-10-01', type: 'Interest', amount_pence: 481, description: 'Interest' },
    ];
    const expenses = [
      {
        id: 10,
        holiday_id: 1,
        description: 'Trip costs',
        estimated_cost_pence: 500000,
        cost_pence: 455855,
        is_paid: 1,
        estimated_due_date: '2026-09-01',
        date_paid: '2026-09-15',
      },
      {
        id: 11,
        holiday_id: 2,
        description: 'Hotel on card (estimated Dec, paid Nov)',
        estimated_cost_pence: null,
        cost_pence: 26632,
        is_paid: 1,
        estimated_due_date: '2026-12-01',
        date_paid: '2026-11-23',
      },
    ];

    const result = calculateProjection({
      startingBalancePence: 397693,
      startingBalanceDate: '2026-08-01',
      holidays,
      expenses,
      contributions,
      adjustments,
      horizonMonths: 6,
    });

    expect(result.months).toHaveLength(6);

    const aug = result.months[0];
    expect(aug.monthKey).toBe('2026-08');
    expect(aug.adjustmentsPence).toBe(232);
    expect(aug.closingBalancePence).toBe(397925);

    const sep = result.months[1];
    expect(sep.monthKey).toBe('2026-09');
    expect(sep.contributionPence).toBe(120000);
    expect(sep.adjustmentsPence).toBe(87959);
    expect(sep.expensesPence).toBe(455855);
    expect(sep.closingBalancePence).toBe(150029);

    const oct = result.months[2];
    expect(oct.monthKey).toBe('2026-10');
    expect(oct.closingBalancePence).toBe(270510);

    // Paid on 23/11/2026 overrides 01/12/2026 estimated due date
    const nov = result.months[3];
    expect(nov.monthKey).toBe('2026-11');
    expect(nov.expensesPence).toBe(26632);
    expect(nov.closingBalancePence).toBe(373878);

    const dec = result.months[4];
    expect(dec.monthKey).toBe('2026-12');
    expect(dec.expensesPence).toBe(0);
    expect(dec.closingBalancePence).toBe(503878);
  });

  it('toggles individual Planned holidays and excludes unpaid items on Cancelled holidays', () => {
    const holidays = [
      { id: 1, name: 'Planned Trip A', status: 'Planned' },
      { id: 2, name: 'Planned Trip B', status: 'Planned' },
      { id: 3, name: 'Cancelled Trip', status: 'Cancelled' },
    ];
    const contributions = [{ effective_from: '2026-09-01', monthly_amount_pence: 100000 }];
    const expenses = [
      { id: 1, holiday_id: 1, cost_pence: 150000, is_paid: 0, estimated_due_date: '2026-10-01', date_paid: null },
      { id: 2, holiday_id: 2, cost_pence: 200000, is_paid: 0, estimated_due_date: '2026-10-01', date_paid: null },
      { id: 3, holiday_id: 3, cost_pence: 15000, is_paid: 1, estimated_due_date: '2026-09-01', date_paid: '2026-09-10' },
      { id: 4, holiday_id: 3, cost_pence: 80000, is_paid: 0, estimated_due_date: '2026-10-01', date_paid: null },
      { id: 5, holiday_id: null, cost_pence: 30000, is_paid: 0, estimated_due_date: '2026-10-01', date_paid: null },
    ];

    const baseArgs = {
      startingBalancePence: 100000,
      startingBalanceDate: '2026-09-01',
      holidays,
      expenses,
      contributions,
      adjustments: [],
      horizonMonths: 3,
    };

    // None of Planned toggled on: Cancelled Paid (150) counts in Sep; General (300) counts in Oct; Cancelled Unpaid (800) excluded
    const nonePlanned = calculateProjection({ ...baseArgs, includedPlannedIds: [] });
    expect(nonePlanned.months[0].expensesPence).toBe(15000);
    expect(nonePlanned.months[1].expensesPence).toBe(30000);
    expect(nonePlanned.months[1].closingBalancePence).toBe(255000);

    // Only Planned Trip A toggled on
    const onlyA = calculateProjection({ ...baseArgs, includedPlannedIds: [1] });
    expect(onlyA.months[1].expensesPence).toBe(180000);
    expect(onlyA.months[1].closingBalancePence).toBe(105000);

    // Both Planned Trip A & B toggled on -> goes negative in Oct!
    const bothPlanned = calculateProjection({ ...baseArgs, includedPlannedIds: [1, 2] });
    expect(bothPlanned.months[1].expensesPence).toBe(380000);
    expect(bothPlanned.months[1].closingBalancePence).toBe(-95000);
    expect(bothPlanned.negativeMonths).toHaveLength(1);
    expect(bothPlanned.negativeMonths[0].monthKey).toBe('2026-10');
  });

  it('supports 60-month horizon from referenceDate, dashboard summary, and reconciliation helper', () => {
    const holidays = [
      { id: 1, name: 'Booked Trip', status: 'Booked' },
      { id: 2, name: 'Planned Trip', status: 'Planned' },
      { id: 3, name: 'Cancelled Trip', status: 'Cancelled' },
    ];
    const expenses = [
      { id: 1, holiday_id: 1, category: 'Flights', cost_pence: 50000, estimated_cost_pence: 45000, is_paid: 1, estimated_due_date: '2026-09-01', date_paid: '2026-09-01' },
      { id: 2, holiday_id: 1, category: 'Hotels', cost_pence: 100000, estimated_cost_pence: null, is_paid: 0, estimated_due_date: '2026-11-25', date_paid: null },
      { id: 3, holiday_id: 2, category: 'Travel Money', cost_pence: 120000, estimated_cost_pence: 120000, is_paid: 0, estimated_due_date: '2027-07-01', date_paid: null },
      { id: 4, holiday_id: 3, category: 'Flights', cost_pence: 20000, estimated_cost_pence: null, is_paid: 1, estimated_due_date: '2026-09-01', date_paid: '2026-09-05' },
      { id: 5, holiday_id: 3, category: 'Hotels', cost_pence: 90000, estimated_cost_pence: null, is_paid: 0, estimated_due_date: '2026-11-20', date_paid: null },
      { id: 6, holiday_id: null, category: 'Classes / Tuition', cost_pence: 25000, estimated_cost_pence: 30000, is_paid: 0, estimated_due_date: '2026-12-01', date_paid: null },
    ];
    const contributions = [{ effective_from: '2026-09-01', monthly_amount_pence: 100000 }];

    const projection = calculateProjection({
      startingBalancePence: 200000,
      startingBalanceDate: '2026-08-01',
      holidays,
      expenses,
      contributions,
      adjustments: [],
      horizonMonths: 60,
      includedPlannedIds: [],
      referenceDate: '2026-11-12',
    });

    // Aug-Oct (3 months) + 60 months from Nov 2026 = 63 months total
    expect(projection.months).toHaveLength(63);
    expect(projection.currentMonth.monthKey).toBe('2026-11');
    expect(projection.nextMonth.monthKey).toBe('2026-12');

    const dashboard = calculateDashboardSummary({ holidays, expenses, includedPlannedIds: [] });
    expect(dashboard.generalSummary.totalCostPence).toBe(25000);
    expect(dashboard.generalSummary.outstandingPence).toBe(25000);
    expect(dashboard.totals.committedPaidPence).toBe(70000); // Booked paid (500) + Cancelled sunk (200)
    expect(dashboard.totals.committedOutstandingPence).toBe(125000); // Booked unpaid (1000) + General unpaid (250)
    expect(dashboard.totals.plannedTotalPence).toBe(120000);
    expect(dashboard.totals.cancelledSunkPence).toBe(20000);

    const recon = calculateReconciliation({
      targetBalancePence: 340000,
      targetDate: '2026-11-12',
      projection,
    });
    expect(recon.monthKey).toBe('2026-11');
    expect(recon.unpaidInMonthCount).toBe(1);
    expect(recon.unpaidInMonthPence).toBe(100000);
    expect(recon.projectedBalanceAsOfDatePence).toBe(
      projection.currentMonth.closingBalancePence + 100000
    );
    expect(recon.projectedBalanceBeforeUnpaidPence).toBe(
      projection.currentMonth.closingBalancePence + 100000
    );
    expect(recon.endOfMonthDifferencePence).toBe(
      340000 - projection.currentMonth.closingBalancePence
    );
    expect(recon.cashDifferencePence).toBe(
      340000 - (projection.currentMonth.closingBalancePence + 100000)
    );
    expect(recon.differencePence).toBe(recon.cashDifferencePence);
  });

  it('excludes unpaid cancelled estimates from summaries and flags future anchor dates', () => {
    const holidays = [{ id: 1, name: 'Cancelled Trip', status: 'Cancelled' }];
    const expenses = [
      {
        id: 1,
        holiday_id: 1,
        cost_pence: 10000,
        estimated_cost_pence: 12000,
        is_paid: 1,
        estimated_due_date: '2026-12-01',
        date_paid: '2026-12-01',
      },
      {
        id: 2,
        holiday_id: 1,
        cost_pence: 50000,
        estimated_cost_pence: 55000,
        is_paid: 0,
        estimated_due_date: '2026-12-10',
        date_paid: null,
      },
    ];

    const summary = calculateDashboardSummary({ holidays, expenses });
    expect(summary.holidaySummaries[0].totalCostPence).toBe(10000);
    expect(summary.holidaySummaries[0].estimatedTotalPence).toBe(12000);

    const futureAnchor = calculateProjection({
      startingBalancePence: 100000,
      startingBalanceDate: '2027-01-01',
      holidays,
      expenses,
      contributions: [],
      adjustments: [],
      horizonMonths: 12,
      referenceDate: '2026-11-13',
    });
    expect(futureAnchor.isAnchorInFuture).toBe(true);
    expect(futureAnchor.currentMonth).toBeNull();
    expect(futureAnchor.nextMonth.monthKey).toBe('2027-01');
  });

  it('keeps overdue unpaid bills when re-anchoring while excluding paid pre-anchor bills', () => {
    const holidays = [{ id: 1, name: 'Booked Trip', status: 'Booked' }];
    const expenses = [
      {
        id: 1,
        holiday_id: 1,
        description: 'Already paid deposit',
        cost_pence: 25000,
        is_paid: 1,
        estimated_due_date: '2026-10-01',
        date_paid: '2026-10-05',
      },
      {
        id: 2,
        holiday_id: 1,
        description: 'Overdue unpaid prior-month bill',
        cost_pence: 40000,
        is_paid: 0,
        estimated_due_date: '2026-10-20',
        date_paid: null,
      },
      {
        id: 3,
        holiday_id: 1,
        description: 'Overdue unpaid same-month pre-anchor bill',
        cost_pence: 15000,
        is_paid: 0,
        estimated_due_date: '2026-11-10',
        date_paid: null,
      },
      {
        id: 4,
        holiday_id: 1,
        description: 'Future unpaid bill',
        cost_pence: 30000,
        is_paid: 0,
        estimated_due_date: '2026-12-05',
        date_paid: null,
      },
    ];

    const projection = calculateProjection({
      startingBalancePence: 200000,
      startingBalanceDate: '2026-11-17',
      holidays,
      expenses,
      contributions: [{ effective_from: '2026-09-01', monthly_amount_pence: 50000 }],
      adjustments: [],
      horizonMonths: 3,
      referenceDate: '2026-11-17',
    });

    const nov = projection.months[0];
    expect(nov.monthKey).toBe('2026-11');
    // Contribution on 2026-11-01 was before 2026-11-17 anchor -> £0
    expect(nov.contributionPence).toBe(0);
    // Paid pre-anchor (25000) excluded; both overdue unpaid bills (40000 + 15000) included in anchorMonth
    expect(nov.expensesPence).toBe(55000);
    expect(nov.expenses.map((e) => e.id)).toEqual([2, 3]);
    expect(nov.expenses.every((e) => e.is_overdue_pre_anchor)).toBe(true);
    expect(nov.closingBalancePence).toBe(145000);

    const dec = projection.months[1];
    expect(dec.monthKey).toBe('2026-12');
    expect(dec.contributionPence).toBe(50000);
    expect(dec.expensesPence).toBe(30000);
    expect(dec.closingBalancePence).toBe(165000);
  });

  it('retains paid deposits on Planned holidays even when toggled off in projections', () => {
    const holidays = [{ id: 1, name: 'Planned Safari', status: 'Planned' }];
    const expenses = [
      {
        id: 1,
        holiday_id: 1,
        description: 'Paid refundable deposit',
        cost_pence: 50000,
        is_paid: 1,
        estimated_due_date: '2026-10-01',
        date_paid: '2026-10-10',
      },
      {
        id: 2,
        holiday_id: 1,
        description: 'Remaining balance',
        cost_pence: 250000,
        is_paid: 0,
        estimated_due_date: '2027-04-01',
        date_paid: null,
      },
    ];

    const baseArgs = {
      startingBalancePence: 100000,
      startingBalanceDate: '2026-09-01',
      holidays,
      expenses,
      contributions: [{ effective_from: '2026-09-01', monthly_amount_pence: 50000 }],
      adjustments: [],
      horizonMonths: 9,
    };

    const toggledOff = calculateProjection({ ...baseArgs, includedPlannedIds: [] });
    const octOff = toggledOff.months.find((m) => m.monthKey === '2026-10');
    const aprOff = toggledOff.months.find((m) => m.monthKey === '2027-04');
    // Paid deposit in Oct is still counted even when Planned holiday is toggled off
    expect(octOff.expensesPence).toBe(50000);
    // Unpaid balance in Apr is excluded when toggled off
    expect(aprOff.expensesPence).toBe(0);

    const toggledOn = calculateProjection({ ...baseArgs, includedPlannedIds: [1] });
    const octOn = toggledOn.months.find((m) => m.monthKey === '2026-10');
    const aprOn = toggledOn.months.find((m) => m.monthKey === '2027-04');
    expect(octOn.expensesPence).toBe(50000);
    expect(aprOn.expensesPence).toBe(250000);

    const summary = calculateDashboardSummary({ holidays, expenses, includedPlannedIds: [] });
    expect(summary.totals.committedPaidPence).toBe(50000);
    expect(summary.totals.plannedTotalPence).toBe(300000);
    expect(summary.totals.plannedOutstandingPence).toBe(250000);
  });

  it('reconciles mid-month against cash-to-date excluding unpaid bills and later-dated items', () => {
    const holidays = [{ id: 1, name: 'Booked Trip', status: 'Booked' }];
    const expenses = [
      {
        id: 1,
        holiday_id: 1,
        description: 'Prior-month overdue unpaid bill',
        cost_pence: 10000,
        is_paid: 0,
        estimated_due_date: '2026-10-15',
        date_paid: null,
      },
      {
        id: 2,
        holiday_id: 1,
        description: 'Current-month unpaid bill due later',
        cost_pence: 20000,
        is_paid: 0,
        estimated_due_date: '2026-11-25',
        date_paid: null,
      },
      {
        id: 3,
        holiday_id: 1,
        description: 'Paid earlier in month',
        cost_pence: 5000,
        is_paid: 1,
        estimated_due_date: '2026-11-05',
        date_paid: '2026-11-05',
      },
    ];
    const adjustments = [
      {
        id: 1,
        adjustment_date: '2026-11-30',
        type: 'Interest',
        amount_pence: 500,
        description: 'Month-end interest',
      },
    ];

    const projection = calculateProjection({
      startingBalancePence: 100000,
      startingBalanceDate: '2026-10-01',
      holidays,
      expenses,
      contributions: [{ effective_from: '2026-10-01', monthly_amount_pence: 50000 }],
      adjustments,
      horizonMonths: 4,
      referenceDate: '2026-11-12',
    });

    // Oct: 100000 + 50000 - 10000 (unpaid) = 140000
    // Nov: 140000 + 50000 + 500 (Nov 30 interest) - 20000 (Nov 25 unpaid) - 5000 (Nov 5 paid) = 165500
    // Actual cash in bank on Nov 12: 100000 + 50000 (Oct) + 50000 (Nov) - 5000 (Nov 5 paid) = 195000
    const recon = calculateReconciliation({
      targetBalancePence: 195000,
      targetDate: '2026-11-12',
      projection,
    });
    expect(recon.projectedBalanceAsOfDatePence).toBe(195000);
    expect(recon.differencePence).toBe(0);
    expect(recon.unpaidPriorCount).toBe(1);
    expect(recon.unpaidPriorPence).toBe(10000);
    expect(recon.unpaidInMonthCount).toBe(1);
    expect(recon.unpaidInMonthPence).toBe(20000);
    expect(recon.unpaidThroughMonthCount).toBe(2);
    expect(recon.unpaidThroughMonthPence).toBe(30000);
    expect(recon.futureAdjustmentsInMonthPence).toBe(500);
  });

  it('caps projection spans to prevent unbounded memory growth and rejects pre-anchor reconciliation dates', () => {
    expect(() =>
      calculateProjection({
        startingBalancePence: 100000,
        startingBalanceDate: '2026-08-01',
        holidays: [],
        expenses: [],
        contributions: [],
        adjustments: [],
        horizonMonths: 12,
        referenceDate: '2150-01-01',
      })
    ).toThrow(/exceeds maximum allowed/i);

    const midMonthProjection = calculateProjection({
      startingBalancePence: 100000,
      startingBalanceDate: '2026-11-15',
      holidays: [],
      expenses: [],
      contributions: [],
      adjustments: [],
      horizonMonths: 3,
      referenceDate: '2026-11-20',
    });

    expect(() =>
      calculateReconciliation({
        targetBalancePence: 100000,
        targetDate: '2026-11-10',
        projection: midMonthProjection,
      })
    ).toThrow(/cannot be earlier than your starting balance anchor date/i);
  });

  it('applies non-persistent what-if extraMonthlyPence and oneOffTopUpPence from referenceMonth onward', () => {
    const baseArgs = {
      startingBalancePence: 100000,
      startingBalanceDate: '2026-09-01',
      holidays: [{ id: 1, name: 'Big Trip', status: 'Booked' }],
      expenses: [
        {
          id: 1,
          holiday_id: 1,
          cost_pence: 245000,
          is_paid: 0,
          estimated_due_date: '2027-02-01',
          date_paid: null,
        },
      ],
      contributions: [{ effective_from: '2026-09-01', monthly_amount_pence: 20000 }],
      adjustments: [],
      horizonMonths: 6,
      referenceDate: '2026-11-15',
    };

    const baseline = calculateProjection(baseArgs);
    const simulated = calculateProjection({
      ...baseArgs,
      extraMonthlyPence: 10000,
      oneOffTopUpPence: 25000,
    });

    // Historical months before referenceMonth (Sep, Oct) are untouched
    expect(simulated.months[0].closingBalancePence).toBe(baseline.months[0].closingBalancePence);
    expect(simulated.months[1].closingBalancePence).toBe(baseline.months[1].closingBalancePence);
    expect(simulated.months[1].simulatedExtraContributionPence).toBe(0);
    expect(simulated.months[1].simulatedTopUpPence).toBe(0);

    // Nov (referenceMonth) gets +£100 extra monthly AND +£250 one-off top-up
    const novBase = baseline.months.find((m) => m.monthKey === '2026-11');
    const novSim = simulated.months.find((m) => m.monthKey === '2026-11');
    expect(novSim.simulatedExtraContributionPence).toBe(10000);
    expect(novSim.simulatedTopUpPence).toBe(25000);
    expect(novSim.closingBalancePence).toBe(novBase.closingBalancePence + 35000);

    // Dec gets another +£100 extra monthly (no second top-up)
    const decBase = baseline.months.find((m) => m.monthKey === '2026-12');
    const decSim = simulated.months.find((m) => m.monthKey === '2026-12');
    expect(decSim.simulatedTopUpPence).toBe(0);
    expect(decSim.closingBalancePence).toBe(decBase.closingBalancePence + 45000);

    expect(simulated.simulation).toEqual({
      extraMonthlyPence: 10000,
      oneOffTopUpPence: 25000,
      extraMonthlyStartMonth: '2026-11',
      oneOffTopUpMonth: '2026-11',
      active: true,
    });

    expect(() => calculateProjection({ ...baseArgs, extraMonthlyPence: -100 })).toThrow();
    expect(() => calculateProjection({ ...baseArgs, oneOffTopUpPence: 12.5 })).toThrow();
  });

  it('computes exact required extra monthly saving and top-up across edge cases', () => {
    // Case 1: Dips £450 below a £500 buffer in month 10 -> needs £45/mo or £450 top-up
    const case1Args = {
      startingBalancePence: 50000,
      startingBalanceDate: '2026-11-01',
      holidays: [{ id: 1, name: '2027 Island', status: 'Booked' }],
      expenses: [
        {
          id: 1,
          holiday_id: 1,
          cost_pence: 245000,
          is_paid: 0,
          estimated_due_date: '2027-08-15',
          date_paid: null,
        },
      ],
      contributions: [{ effective_from: '2026-11-01', monthly_amount_pence: 20000 }],
      adjustments: [],
      horizonMonths: 12,
      referenceDate: '2026-11-01',
    };
    const proj1 = calculateProjection(case1Args);
    // By 2027-08 (10th month): 500 + 10*200 - 2450 = £50 (5000p), £450 below £500 buffer
    const rec1 = calculateRequiredExtraMonthlyPence({
      projection: proj1,
      targetFloorPence: 50000,
    });
    expect(rec1.isBelowTarget).toBe(true);
    expect(rec1.shortfallPence).toBe(45000);
    expect(rec1.requiredOneOffTopUpPence).toBe(45000);
    expect(rec1.requiredExtraMonthlyPence).toBe(4500);
    expect(rec1.lowestMonth.monthKey).toBe('2027-08');

    // Applying exact recommended monthly extra lifts lowest point to >= £500
    const lifted1 = calculateProjection({
      ...case1Args,
      extraMonthlyPence: rec1.requiredExtraMonthlyPence,
    });
    expect(lifted1.lowestOverall.closingBalancePence).toBe(50000);

    // Case 2: Already above target floor
    const recAbove = calculateRequiredExtraMonthlyPence({
      projection: lifted1,
      targetFloorPence: 50000,
    });
    expect(recAbove.isBelowTarget).toBe(false);
    expect(recAbove.requiredExtraMonthlyPence).toBe(0);
    expect(recAbove.requiredOneOffTopUpPence).toBe(0);

    // Case 3: Negative immediately in month 0 (monthsAvailable = 1)
    const projMonth0 = calculateProjection({
      startingBalancePence: 10000,
      startingBalanceDate: '2026-11-01',
      holidays: [],
      expenses: [
        {
          id: 1,
          holiday_id: null,
          cost_pence: 30000,
          is_paid: 0,
          estimated_due_date: '2026-11-20',
          date_paid: null,
        },
      ],
      contributions: [],
      adjustments: [],
      horizonMonths: 6,
      referenceDate: '2026-11-05',
    });
    const recMonth0 = calculateRequiredExtraMonthlyPence({
      projection: projMonth0,
      targetFloorPence: 0,
    });
    expect(recMonth0.isBelowTarget).toBe(true);
    expect(recMonth0.requiredExtraMonthlyPence).toBe(20000);
    expect(recMonth0.requiredOneOffTopUpPence).toBe(20000);

    // Case 4: Anchor in future still evaluates starting from anchorMonth
    const projFuture = calculateProjection({
      startingBalancePence: 10000,
      startingBalanceDate: '2027-03-01',
      holidays: [],
      expenses: [
        {
          id: 1,
          holiday_id: null,
          cost_pence: 40000,
          is_paid: 0,
          estimated_due_date: '2027-05-01',
          date_paid: null,
        },
      ],
      contributions: [],
      adjustments: [],
      horizonMonths: 6,
      referenceDate: '2026-11-05',
    });
    const recFuture = calculateRequiredExtraMonthlyPence({
      projection: projFuture,
      targetFloorPence: 0,
    });
    expect(recFuture.isBelowTarget).toBe(true);
    expect(recFuture.shortfallPence).toBe(30000);
    // Mar, Apr, May = 3 months available -> £100/mo
    expect(recFuture.requiredExtraMonthlyPence).toBe(10000);
  });

  it('calculates opt-in projected AER interest strictly on future positive months without affecting reconciliation', () => {
    const baseArgs = {
      startingBalancePence: 1000000, // £10,000
      startingBalanceDate: '2026-10-01',
      holidays: [],
      expenses: [],
      contributions: [],
      adjustments: [],
      horizonMonths: 13,
      referenceDate: '2026-11-15',
    };

    // 0 bps produces byte-identical closing balances and £0 projected interest
    const zeroAer = calculateProjection({ ...baseArgs, expectedAerBps: 0 });
    expect(zeroAer.months.every((m) => m.projectedInterestPence === 0)).toBe(true);

    // 450 bps (4.50% AER) only earns interest on months strictly after referenceMonth (2026-11)
    const withAer = calculateProjection({ ...baseArgs, expectedAerBps: 450 });
    const oct = withAer.months.find((m) => m.monthKey === '2026-10');
    const nov = withAer.months.find((m) => m.monthKey === '2026-11');
    const dec = withAer.months.find((m) => m.monthKey === '2026-12');
    expect(oct.projectedInterestPence).toBe(0);
    expect(nov.projectedInterestPence).toBe(0);
    // Dec opening £10,000 * ((1.045)^(1/12) - 1) = 3675p (£36.75)
    expect(dec.projectedInterestPence).toBe(3675);
    expect(dec.adjustmentsPence).toBe(0);
    expect(dec.closingBalancePence).toBe(1003675);

    // After 12 compounding future months (Dec 2026..Nov 2027), £10,000 grows to ~£10,450.00 (4.50% AER)
    const novNext = withAer.months.find((m) => m.monthKey === '2027-11');
    expect(novNext.closingBalancePence).toBeGreaterThanOrEqual(1044995);
    expect(novNext.closingBalancePence).toBeLessThanOrEqual(1045005);

    // Negative opening balances earn £0 interest
    const negAer = calculateProjection({
      ...baseArgs,
      startingBalancePence: -50000,
      expectedAerBps: 450,
    });
    expect(negAer.months.every((m) => m.projectedInterestPence === 0)).toBe(true);

    // Reconciliation stays strictly cash-basis and excludes synthetic projected interest
    const reconCurrent = calculateReconciliation({
      targetBalancePence: 1000000,
      targetDate: '2026-11-15',
      projection: withAer,
    });
    expect(reconCurrent.projectedBalanceAsOfDatePence).toBe(1000000);
    expect(reconCurrent.differencePence).toBe(0);

    const reconFuture = calculateReconciliation({
      targetBalancePence: 1000000,
      targetDate: '2026-12-15',
      projection: withAer,
    });
    expect(reconFuture.projectedBalanceAsOfDatePence).toBe(1000000);
    expect(reconFuture.differencePence).toBe(0);
  });

  it('applies What-If extra monthly savings and one-off top-up starting in custom months', () => {
    const projection = calculateProjection({
      startingBalancePence: 100000, // £1,000
      startingBalanceDate: '2026-11-01',
      holidays: [],
      expenses: [],
      contributions: [{ effective_from: '2026-11-01', monthly_amount_pence: 50000 }], // £500/mo
      adjustments: [],
      horizonMonths: 5,
      referenceDate: '2026-11-15',
      extraMonthlyPence: 10000, // +£100/mo
      extraMonthlyStartMonth: '2027-01', // Starts Jan 2027
      oneOffTopUpPence: 75000, // +£750 one-off
      oneOffTopUpMonth: '2027-02', // Applied in Feb 2027
    });

    const nov = projection.months.find((m) => m.monthKey === '2026-11');
    const dec = projection.months.find((m) => m.monthKey === '2026-12');
    const jan = projection.months.find((m) => m.monthKey === '2027-01');
    const feb = projection.months.find((m) => m.monthKey === '2027-02');
    const mar = projection.months.find((m) => m.monthKey === '2027-03');

    expect(nov.simulatedExtraContributionPence).toBe(0);
    expect(nov.simulatedTopUpPence).toBe(0);
    expect(dec.simulatedExtraContributionPence).toBe(0);
    expect(dec.simulatedTopUpPence).toBe(0);

    // Extra monthly begins in Jan 2027
    expect(jan.simulatedExtraContributionPence).toBe(10000);
    expect(jan.contributionPence).toBe(60000);
    expect(jan.simulatedTopUpPence).toBe(0);

    // One-off top-up applies strictly in Feb 2027 alongside ongoing extra monthly
    expect(feb.simulatedExtraContributionPence).toBe(10000);
    expect(feb.simulatedTopUpPence).toBe(75000);
    expect(feb.adjustmentsPence).toBe(75000);

    // Mar 2027 retains extra monthly but no longer has one-off top-up
    expect(mar.simulatedExtraContributionPence).toBe(10000);
    expect(mar.simulatedTopUpPence).toBe(0);

    expect(projection.simulation).toEqual({
      extraMonthlyPence: 10000,
      oneOffTopUpPence: 75000,
      extraMonthlyStartMonth: '2027-01',
      oneOffTopUpMonth: '2027-02',
      active: true,
    });
  });

  it('computes cashBalanceToday matching bank reconciliation and invariant to Planned toggles and simulations', () => {
    const baseArgs = {
      startingBalancePence: 331159, // £3,311.59
      startingBalanceDate: '2026-12-01',
      holidays: [
        { id: 1, name: 'Summer 2027', status: 'Booked' },
        { id: 2, name: 'Qatar & Vietnam 2027', status: 'Planned' },
      ],
      expenses: [
        {
          id: 1,
          holiday_id: 1,
          cost_pence: 28000, // £280 paid on 2 Dec
          is_paid: 1,
          estimated_due_date: '2026-12-10',
          date_paid: '2026-12-02',
        },
        {
          id: 2,
          holiday_id: 2,
          cost_pence: 165000, // £1,650 unpaid planned due 29 Dec
          is_paid: 0,
          estimated_due_date: '2026-12-29',
          date_paid: null,
        },
      ],
      contributions: [{ effective_from: '2026-11-01', monthly_amount_pence: 130000 }],
      adjustments: [{ id: 1, adjustment_date: '2026-12-01', amount_pence: 305, type: 'Interest' }],
      horizonMonths: 3,
      referenceDate: '2026-12-04',
    };

    const withoutPlanned = calculateProjection({ ...baseArgs, includedPlannedIds: [] });
    const withPlanned = calculateProjection({ ...baseArgs, includedPlannedIds: [2] });
    const withPlannedAndSim = calculateProjection({
      ...baseArgs,
      includedPlannedIds: [2],
      extraMonthlyPence: 25000,
      oneOffTopUpPence: 50000,
    });

    // Real bank cash on 04/12/2026: 331159 + 130000 + 305 - 28000 = 433464 (£4,334.64)
    expect(withoutPlanned.cashBalanceToday.balancePence).toBe(433464);
    expect(withoutPlanned.cashBalanceToday.closingBalancePence).toBe(433464);
    expect(withPlanned.cashBalanceToday.balancePence).toBe(433464);
    expect(withPlanned.cashBalanceToday.closingBalancePence).toBe(268464);
    expect(withPlanned.cashBalanceToday.unpaidInMonthPence).toBe(165000);
    expect(withPlanned.cashBalanceToday.paidInMonthPence).toBe(28000);
    expect(withPlanned.currentMonth.paidExpensesPence).toBe(28000);
    expect(withPlanned.currentMonth.unpaidExpensesPence).toBe(165000);

    // Simulation changes closing balance but never changes actual bank cash today
    expect(withPlannedAndSim.cashBalanceToday.balancePence).toBe(433464);
    expect(withPlannedAndSim.cashBalanceToday.closingBalancePence).toBe(268464 + 75000);

    // Matches calculateReconciliation to the exact penny
    const recon = calculateReconciliation({
      targetBalancePence: 433464,
      targetDate: '2026-12-04',
      projection: withPlanned,
    });
    expect(recon.projectedBalanceAsOfDatePence).toBe(withPlanned.cashBalanceToday.balancePence);
    expect(recon.differencePence).toBe(0);

    // Anchor in future returns cashBalanceToday: null
    const futureAnchor = calculateProjection({
      ...baseArgs,
      startingBalanceDate: '2027-02-01',
      referenceDate: '2026-12-04',
    });
    expect(futureAnchor.cashBalanceToday).toBeNull();
  });
});
