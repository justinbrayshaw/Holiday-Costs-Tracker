import { addDaysIsoClient, isoToUk, todayIso } from './formatters.js';

/**
 * Standard holiday expense templates matching the 5 core holiday categories.
 */
export const STARTER_EXPENSE_TEMPLATES = [
  {
    key: 'flights',
    label: 'Flights',
    description: 'Return flights',
    category: 'Flights',
    daysBeforeStart: 90,
  },
  {
    key: 'hotels',
    label: 'Hotels',
    description: 'Accommodation / Hotel',
    category: 'Hotels',
    daysBeforeStart: 30,
  },
  {
    key: 'travel-money',
    label: 'Travel Money',
    description: 'Spending / travel money',
    category: 'Travel Money',
    daysBeforeStart: 7,
  },
  {
    key: 'car-hire',
    label: 'Car Hire',
    description: 'Car hire',
    category: 'Car Hire',
    daysBeforeStart: 30,
  },
  {
    key: 'airport-transfers',
    label: 'Airport Transfers',
    description: 'Airport transfers / parking',
    category: 'Airport Transfers',
    daysBeforeStart: 14,
  },
];

/**
 * Computes a sensible suggested ISO due date N days before a holiday's start date,
 * clamped to today if the holiday is upcoming so new items aren't immediately overdue.
 */
export function computeSuggestedStarterDueIso(tripStartIso, daysBeforeStart) {
  const today = todayIso();
  const targetIso = addDaysIsoClient(tripStartIso, -daysBeforeStart) || tripStartIso;
  return tripStartIso >= today && targetIso < today ? today : targetIso;
}

/**
 * Computes a suggested UK `DD/MM/YYYY` due date string for a starter expense template.
 */
export function computeSuggestedStarterDueUk(tripStartIso, daysBeforeStart) {
  return isoToUk(computeSuggestedStarterDueIso(tripStartIso, daysBeforeStart));
}

/**
 * Resolves the starter templates against the active effective category list.
 */
export function resolveStarterTemplates(categories = []) {
  const categorySet = new Set(categories);
  const fallbackCategory = categorySet.has('Other') ? 'Other' : categories[0] || 'Other';
  return STARTER_EXPENSE_TEMPLATES.map((tpl) => ({
    ...tpl,
    resolvedCategory: categorySet.has(tpl.category) ? tpl.category : fallbackCategory,
  }));
}
