import React from 'react';
import Modal from './Modal.jsx';

const WHATS_NEW_SECTIONS = [
  {
    title: 'Dashboard & Planning',
    items: [
      {
        label: 'Upcoming & Overdue Bills',
        detail: 'See payments due within 60 days with 1-click Mark Paid and Google Calendar links.',
      },
      {
        label: 'Spending Insights',
        detail:
          'Switch to the Insights tab on Dashboard to compare annual savings vs. spend, category totals, and trip costs.',
      },
      {
        label: 'Target Holiday Budgets',
        detail: 'Set an optional spending ceiling on any holiday to track budget utilisation.',
      },
      {
        label: 'KPI Drill-Down & URL Routing',
        detail:
          'Click Next Month or Lowest Balance cards to jump straight to that month in Projections; browser Back/Forward and reloads now preserve your exact view.',
      },
    ],
  },
  {
    title: 'Projections & Savings',
    items: [
      {
        label: 'What-If Savings Simulator',
        detail:
          'Test extra monthly savings or a one-off top-up starting Now, Next payment, or any custom Month & year — without modifying saved rules.',
      },
      {
        label: 'Projected Savings Interest (AER %)',
        detail:
          'Optional future-only interest forecast in Settings with a With / Without preview toggle (never alters history or reconciliations).',
      },
      {
        label: 'Inline Month Actions',
        detail:
          'Expand any month in Projections to Mark Paid, Edit, add an expense directly into that month, or add a reminder to Google Calendar.',
      },
    ],
  },
  {
    title: 'Holidays & Expenses',
    items: [
      {
        label: 'Deposit + Balance & Repeat Annually',
        detail:
          'Split a hotel/package into separate Deposit and Balance rows or create multi-year recurring items (e.g. annual insurance) in one step.',
      },
      {
        label: 'Foreign Currency (FX) Converter',
        detail:
          'Pick a currency and enter a foreign amount to see an automatic GBP conversion (using daily ECB rates) with 1-click Use as Estimate or Use as Cost.',
      },
      {
        label: 'Clone Holiday & Quick-Add Starter Expenses',
        detail:
          'Duplicate an existing trip with shifted dates or tick standard expense types (Flights, Hotels, Travel Money, Car Hire, Airport Transfers) — then step through a guided review checklist.',
      },
      {
        label: 'Holiday Overview Videos & Travel Docs',
        detail:
          'Upload a trip overview video (MP4/WebM/MOV), travel PDFs, or images via the holiday ⋯ menu — play videos via the dedicated Watch Video button, view images inline, or open PDFs cleanly in a new tab.',
      },
      {
        label: 'Multi-Select Bucket Filtering',
        detail:
          'Click multiple holidays (and General / Non-Holiday) in the sidebar or mobile chips to view combined expenses and totals side by side.',
      },
      {
        label: 'Booking Refs, Bulk Actions & Google Calendar',
        detail:
          'Store booking providers, copyable references, and links; multi-select rows to bulk Mark Paid, Move, Shift Dates, or Delete; and export individual trips/bills to Google Calendar (or bulk .ics in Settings).',
      },
    ],
  },
  {
    title: 'Settings & Household Visibility',
    items: [
      {
        label: 'Recent Activity Drawer',
        detail:
          'Open Activity in the top bar to see the latest additions and edits across trips, expenses, savings rules, and adjustments.',
      },
      {
        label: 'In-App Categories & Adjustment Types',
        detail:
          'Add, remove, or reorder expense categories and adjustment types directly in Settings without affecting past records.',
      },
      {
        label: 'Backup Health & Guarded JSON Restore',
        detail:
          'Check database size, last reconciliation, and latest backup status in Settings, or restore a JSON backup with a preview diff, passphrase check, and automatic safety snapshot.',
      },
    ],
  },
];

/**
 * Concise functional changelog modal accessible from the Dashboard header.
 */
export default function WhatsNewModal({ isOpen, onClose }) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="What's New" maxWidth="max-w-2xl">
      <div className="space-y-4">
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Summary of the new functional features added across Dashboard, Projections, Holidays &amp;
          Expenses, and Settings.
        </p>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          {WHATS_NEW_SECTIONS.map((section) => (
            <div
              key={section.title}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <h3 className="text-xs font-semibold tracking-wide text-teal-800 uppercase dark:text-teal-300">
                {section.title}
              </h3>
              <ul className="mt-2 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                {section.items.map((item) => (
                  <li key={item.label} className="leading-relaxed">
                    <strong className="text-slate-900 dark:text-slate-100">{item.label}:</strong>{' '}
                    {item.detail}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Got it
          </button>
        </div>
      </div>
    </Modal>
  );
}
