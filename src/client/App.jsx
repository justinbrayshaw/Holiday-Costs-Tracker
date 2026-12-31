import React, { useCallback, useEffect, useState } from 'react';
import { AccessSessionExpiredError, api, setUnauthorizedHandler } from './utils/api.js';
import { formatGBP, formatReconciledStatus, isoToUk, todayIso } from './utils/formatters.js';
import { useTheme } from './hooks/useTheme.js';
import { useHashRoute } from './hooks/useHashRoute.js';
import { useToast } from './components/ToastProvider.jsx';
import { AppBootSkeleton } from './components/Skeleton.jsx';
import {
  ActivityIcon,
  ArrowLeftIcon,
  HomeIcon,
  LogOutIcon,
  LuggageIcon,
  MoonIcon,
  PiggyBankIcon,
  PlusIcon,
  SettingsIcon,
  ShieldIcon,
  SunIcon,
  TrendingUpIcon,
} from './components/Icons.jsx';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ProjectionsPage from './pages/ProjectionsPage.jsx';
import HolidaysExpensesPage from './pages/HolidaysExpensesPage.jsx';
import SavingsAdjustmentsPage from './pages/SavingsAdjustmentsPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import HolidayModal from './components/HolidayModal.jsx';
import ExpenseModal from './components/ExpenseModal.jsx';
import MarkPaidModal from './components/MarkPaidModal.jsx';
import AdjustmentModal from './components/AdjustmentModal.jsx';
import ReconcileModal from './components/ReconcileModal.jsx';
import ActivityDrawer from './components/ActivityDrawer.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', Icon: HomeIcon },
  {
    id: 'holidays',
    label: 'Holidays & expenses',
    shortLabel: 'Holidays',
    Icon: LuggageIcon,
  },
  {
    id: 'projections',
    label: 'Projections',
    shortLabel: 'Project',
    Icon: TrendingUpIcon,
  },
  {
    id: 'savings',
    label: 'Savings & adjustments',
    shortLabel: 'Savings',
    Icon: PiggyBankIcon,
  },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', Icon: SettingsIcon },
];

// Stable module-level fallbacks prevent modal `useEffect` hooks from resetting form inputs
// if a parent render occurs before `/api/metadata` resolves.
const FALLBACK_STATUSES = ['Planned', 'Booked', 'Completed', 'Cancelled'];
const FALLBACK_CATEGORIES = ['Flights', 'Hotels', 'Other'];
const FALLBACK_ADJUSTMENT_TYPES = [
  'Interest',
  'Top-up / Bonus',
  'Refund',
  'Bank Reconciliation',
  'Other',
];

const THEME_LABELS = {
  system: 'Auto',
  light: 'Light',
  dark: 'Dark',
};

/**
 * Compact button in the mobile/tablet top bar that cycles through `Auto -> Light -> Dark`.
 */
function ThemeToggleButton({ theme, isDark, onCycle }) {
  return (
    <button
      type="button"
      onClick={onCycle}
      title={`Theme: ${THEME_LABELS[theme]} (click to switch)`}
      aria-label={`Switch color theme (currently ${THEME_LABELS[theme]})`}
      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-white px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-canvas hover:text-slate-900 sm:px-2.5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
    >
      {isDark ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{THEME_LABELS[theme]}</span>
    </button>
  );
}

/**
 * Root application shell managing authentication state, URL hash routing,
 * Private Ledger desktop sidebar with live projected balance, theme preference,
 * global entity modals, toasts, and cross-page data refresh.
 */
const DEFAULT_FEATURES = {
  allowVideoUploads: true,
  uploadQuotaBytes: null,
  canDownloadDb: true,
  canManageCredentials: true,
  restoreConfirmationMode: 'passphrase',
};

function readStoredPlannedIds(storageKey) {
  try {
    const saved = localStorage.getItem(storageKey);
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const { theme, isDark, cycleTheme } = useTheme();
  const toast = useToast();
  const { activeTab, focusedBucket, setActiveTab, setFocusedBucket, openHolidayBucket } =
    useHashRoute();

  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [accessExpired, setAccessExpired] = useState(false);
  const [authMode, setAuthMode] = useState('passphrase');
  const [currentUser, setCurrentUser] = useState(null);
  const [features, setFeatures] = useState(DEFAULT_FEATURES);
  const [accessDenied, setAccessDenied] = useState(null);

  const [metadata, setMetadata] = useState(null);
  const [settings, setSettings] = useState(null);
  const [holidays, setHolidays] = useState([]);
  const [sidebarBalance, setSidebarBalance] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const plannedStorageKey = currentUser?.householdId
    ? `hct_planned_ids_${currentUser.householdId}`
    : 'hct_planned_ids';

  const [plannedIds, setPlannedIds] = useState(() => readStoredPlannedIds('hct_planned_ids'));

  useEffect(() => {
    setPlannedIds(readStoredPlannedIds(plannedStorageKey));
  }, [plannedStorageKey]);

  // Global modal states
  const [focusProjectionMonth, setFocusProjectionMonth] = useState(null);
  const [pendingReviewBatch, setPendingReviewBatch] = useState(null);
  const [holidayModal, setHolidayModal] = useState({ open: false, holiday: null });
  const [expenseModal, setExpenseModal] = useState({
    open: false,
    expense: null,
    duplicateFrom: null,
    defaultHolidayId: null,
    defaultDueDate: null,
    reviewContext: null,
  });
  const [markPaidModal, setMarkPaidModal] = useState({ open: false, expense: null });
  const [adjustmentModal, setAdjustmentModal] = useState({ open: false, adjustment: null });
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(plannedStorageKey, JSON.stringify(plannedIds));
    } catch {
      // ignore storage errors
    }
  }, [plannedIds, plannedStorageKey]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (authMode === 'cloudflare') {
        setAccessExpired(true);
      }
      setAuthenticated(false);
    });
  }, [authMode]);

  const checkSession = useCallback(async () => {
    try {
      const res = await api.getSession();
      setAccessExpired(false);
      setAuthMode(res.authMode || 'passphrase');
      setCurrentUser(res.user || null);
      setFeatures({ ...DEFAULT_FEATURES, ...(res.features || {}) });
      if (res.accessDenied) {
        setAccessDenied({
          reason: res.reason || 'not_assigned',
          error:
            res.error ||
            'Your account has not been assigned to a household yet. Please contact the administrator.',
          email: res.email || null,
        });
      } else {
        setAccessDenied(null);
      }
      setAuthenticated(Boolean(res.authenticated));
    } catch (err) {
      if (err instanceof AccessSessionExpiredError) {
        setAccessExpired(true);
      }
      setAuthenticated(false);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  // Fetch effective metadata on auth and whenever Settings updates custom lists or restores backups.
  useEffect(() => {
    if (!authenticated) return;
    let cancelled = false;
    api
      .getMetadata()
      .then((metaRes) => {
        if (!cancelled) {
          setMetadata(metaRes.metadata);
        }
      })
      .catch(() => {
        // handled per page / auth interceptor
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated, refreshKey]);

  const loadSharedData = useCallback(async () => {
    if (!authenticated) return;
    try {
      const [holRes, settingsRes] = await Promise.all([
        api.getHolidays(),
        api.getSettings(),
      ]);
      setHolidays(holRes.holidays);
      setSettings(settingsRes.settings);

      // Prune stale or non-Planned holiday IDs from persisted what-if toggles.
      const validPlannedSet = new Set(
        holRes.holidays.filter((h) => h.status === 'Planned').map((h) => h.id)
      );
      setPlannedIds((prev) => {
        const filtered = prev.filter((id) => validPlannedSet.has(id));
        return filtered.length === prev.length ? prev : filtered;
      });
    } catch {
      // handled per page / auth interceptor
    }
  }, [authenticated]);

  useEffect(() => {
    loadSharedData();
  }, [loadSharedData, refreshKey]);

  // Keep the bottom-left sidebar live "Balance today" card in sync across all pages.
  // Uses settled cash-to-date, which is independent of What-If Planned trip toggles.
  useEffect(() => {
    if (!authenticated) return;
    const controller = new AbortController();
    api
      .getDashboard([], { signal: controller.signal })
      .then((res) => {
        const cashToday = res?.projectionSummary?.cashBalanceToday;
        const startingDate = res?.settings?.starting_balance_date;
        setSidebarBalance({
          balancePence: cashToday
            ? cashToday.balancePence
            : (res?.settings?.starting_balance_pence ?? 0),
          label: cashToday
            ? 'Balance today'
            : startingDate
              ? `Starts ${isoToUk(startingDate)}`
              : 'Current balance',
          lastReconciledDate: res?.lastReconciledDate ?? null,
          referenceDate: res?.referenceDate || todayIso(),
        });
      })
      .catch(() => {
        // ignore abort or transient errors
      });
    return () => controller.abort();
  }, [authenticated, refreshKey]);

  const triggerRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const closeActivity = useCallback(() => {
    setActivityOpen(false);
  }, []);

  const handleSelectActivityItem = useCallback(
    (item) => {
      if (!item) return;
      if (item.entityType === 'holiday') {
        openHolidayBucket(String(item.entityId));
      } else if (item.entityType === 'expense') {
        openHolidayBucket(item.holidayId != null ? String(item.holidayId) : 'general');
      } else if (item.entityType === 'contribution' || item.entityType === 'adjustment') {
        setActiveTab('savings');
      }
    },
    [openHolidayBucket, setActiveTab]
  );

  const handleTogglePlannedId = useCallback((id) => {
    setPlannedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const handleLogout = async () => {
    if (authMode === 'cloudflare') {
      window.location.assign('/cdn-cgi/access/logout');
      return;
    }
    try {
      await api.logout();
    } catch {
      // Clear local authenticated state even if the network/session request fails.
    } finally {
      setAuthenticated(false);
      setMetadata(null);
      setSettings(null);
      setHolidays([]);
      setSidebarBalance(null);
    }
  };

  if (!authChecked) {
    return <AppBootSkeleton />;
  }

  if (accessDenied) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 dark:bg-[#0b0f14]">
        <div className="w-full max-w-md rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm dark:border-amber-900/60 dark:bg-[#121820]">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
            <ShieldIcon className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {accessDenied.reason === 'inactive' ? 'Account inactive' : 'Account not yet assigned'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{accessDenied.error}</p>
          {accessDenied.email && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Signed in as <span className="font-medium text-slate-700 dark:text-slate-200">{accessDenied.email}</span>
            </p>
          )}
          <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Check again
            </button>
            <a
              href="/cdn-cgi/access/logout"
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Sign out
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (accessExpired || (!authenticated && authMode === 'cloudflare')) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 dark:bg-[#0b0f14]">
        <div className="w-full max-w-sm rounded-2xl border border-amber-200 bg-white p-6 text-center shadow-sm dark:border-amber-900/60 dark:bg-[#121820]">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {accessExpired ? 'Session expired' : 'Sign in required'}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {accessExpired
              ? 'Your edge access session has expired. Reload the page to sign in again.'
              : 'Reload the page to authenticate via Cloudflare Access.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 w-full rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <LoginPage
        theme={theme}
        isDark={isDark}
        onCycleTheme={cycleTheme}
        onLoginSuccess={() => {
          setAuthenticated(true);
          checkSession();
          triggerRefresh();
        }}
      />
    );
  }

  const navItems = currentUser?.isAdmin
    ? [...NAV_ITEMS, { id: 'admin', label: 'Admin', shortLabel: 'Admin', Icon: ShieldIcon }]
    : NAV_ITEMS;
  const effectiveActiveTab =
    activeTab === 'admin' && !currentUser?.isAdmin ? 'dashboard' : activeTab;

  const sidebarRecon = sidebarBalance
    ? formatReconciledStatus(sidebarBalance.lastReconciledDate, sidebarBalance.referenceDate)
    : null;
  const sidebarBalancePence = sidebarBalance
    ? sidebarBalance.balancePence
    : (settings?.starting_balance_pence ?? null);
  const isSidebarNegative = sidebarBalancePence !== null && sidebarBalancePence < 0;

  return (
    <div className="min-h-screen bg-canvas text-slate-900 lg:grid lg:grid-cols-[240px_minmax(0,1fr)] dark:bg-[#0b0f14] dark:text-slate-100">
      {/* Desktop Private Ledger Sidebar */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-hairline bg-white px-4 pt-6 pb-5 lg:flex dark:border-slate-800 dark:bg-[#121820]">
        <div className="px-2 pb-5">
          {metadata?.portalUrl && (
            <a
              href={metadata.portalUrl}
              title="Back to Portal"
              className="mb-3 inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium text-slate-500 transition-colors hover:bg-canvas hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <ArrowLeftIcon className="h-3.5 w-3.5" />
              <span>Back to Portal</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex w-full items-center gap-3 text-left focus:outline-none"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-teal-700 text-base font-bold text-white shadow-2xs">
              £
            </div>
            <div className="min-w-0">
              <div className="truncate text-[15px] leading-tight font-bold tracking-[-0.02em] text-slate-900 dark:text-slate-100">
                Holiday Ledger
              </div>
              <div className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                {currentUser?.householdName || 'Shared savings pot'}
              </div>
            </div>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1" aria-label="Primary navigation">
          {navItems.map(({ id, label, Icon }) => {
            const isActive = effectiveActiveTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-left text-sm transition-colors ${
                  isActive
                    ? 'bg-teal-50 font-semibold text-teal-900 dark:bg-teal-950/70 dark:text-teal-300'
                    : 'font-medium text-slate-600 hover:bg-canvas hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-[17px] w-[17px] shrink-0 opacity-85" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: Live Balance Today Card + Quiet Utilities */}
        <div className="mt-4 space-y-1 border-t border-hairline pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setReconcileOpen(true)}
            title="Estimated cash in bank today — click to reconcile"
            className={`mb-2 w-full rounded-[10px] border px-3 py-2.5 text-left transition-colors ${
              isSidebarNegative
                ? 'border-rose-200/90 bg-rose-50/65 hover:border-rose-300 hover:bg-rose-50 dark:border-rose-900/70 dark:bg-rose-950/35 dark:hover:border-rose-800 dark:hover:bg-rose-950/55'
                : 'border-teal-200/85 bg-teal-50/55 hover:border-teal-300 hover:bg-teal-50/90 dark:border-teal-900/70 dark:bg-teal-950/35 dark:hover:border-teal-800 dark:hover:bg-teal-950/55'
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-medium ${
                isSidebarNegative
                  ? 'text-rose-800/85 dark:text-rose-300/90'
                  : 'text-teal-800/85 dark:text-teal-300/90'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  isSidebarNegative
                    ? 'bg-rose-600 dark:bg-rose-400'
                    : 'bg-teal-600 dark:bg-teal-400'
                }`}
              />
              <span>{sidebarBalance ? sidebarBalance.label : 'Balance today'}</span>
            </div>
            <div
              className={`mt-0.5 text-lg font-bold tracking-tight tabular-nums ${
                isSidebarNegative
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-teal-900 dark:text-teal-200'
              }`}
            >
              {sidebarBalancePence !== null ? formatGBP(sidebarBalancePence) : '—'}
            </div>
            <div
              className={`mt-0.5 text-xs tabular-nums ${
                sidebarRecon?.isStale
                  ? 'font-medium text-amber-700 dark:text-amber-300'
                  : isSidebarNegative
                    ? 'text-rose-800/70 dark:text-rose-300/70'
                    : 'text-teal-900/65 dark:text-teal-200/65'
              }`}
            >
              {sidebarBalance?.lastReconciledDate
                ? `Reconciled ${isoToUk(sidebarBalance.lastReconciledDate)}`
                : sidebarRecon?.label || 'Tap to reconcile'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-canvas hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <ActivityIcon className="h-[17px] w-[17px] shrink-0 opacity-85" />
            <span>Recent activity</span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            title={`Theme: ${THEME_LABELS[theme]} (click to switch)`}
            aria-label={`Switch color theme (currently ${THEME_LABELS[theme]})`}
            className="flex w-full items-center justify-between gap-2.5 rounded-[9px] px-3 py-2 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-canvas hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <span className="flex items-center gap-2.5">
              {isDark ? (
                <MoonIcon className="h-[17px] w-[17px] shrink-0 opacity-85" />
              ) : (
                <SunIcon className="h-[17px] w-[17px] shrink-0 opacity-85" />
              )}
              <span>Theme</span>
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {THEME_LABELS[theme]}
            </span>
          </button>

          {currentUser && (
            <div
              title={currentUser.email}
              className="truncate px-3 pt-1 text-[11px] font-medium text-slate-400 dark:text-slate-500"
            >
              Signed in as {currentUser.displayName}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center gap-2.5 rounded-[9px] px-3 py-2 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-canvas hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100"
          >
            <LogOutIcon className="h-[17px] w-[17px] shrink-0 opacity-85" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Content Column (Mobile/Tablet Top Bar + Main Canvas) */}
      <div className="min-w-0 pb-24 lg:pb-12">
        <header className="sticky top-0 z-30 border-b border-hairline bg-white/95 backdrop-blur-xs lg:hidden dark:border-slate-800 dark:bg-[#121820]/95">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
            <div className="flex min-w-0 items-center gap-2">
              {metadata?.portalUrl && (
                <a
                  href={metadata.portalUrl}
                  title="Back to Portal"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-hairline-strong px-2 py-1 text-xs font-medium text-slate-600 hover:bg-canvas hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <ArrowLeftIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Portal</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="flex min-w-0 items-center gap-2 text-left whitespace-nowrap focus:outline-none"
              >
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-xs font-bold text-white shadow-2xs sm:h-8 sm:w-8 sm:text-sm">
                  £
                </div>
                <span className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-slate-100">
                  Holiday Ledger
                </span>
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() =>
                  setExpenseModal({
                    open: true,
                    expense: null,
                    duplicateFrom: null,
                    defaultHolidayId: null,
                  })
                }
                className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2 py-1.5 text-xs font-semibold whitespace-nowrap text-white hover:bg-teal-800 sm:px-2.5"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                <span>Expense</span>
              </button>
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                title="Recent Activity"
                aria-label="Open Recent Activity"
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-white px-2 py-1.5 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-canvas hover:text-slate-900 sm:px-2.5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <ActivityIcon className="h-3.5 w-3.5" />
              </button>
              <ThemeToggleButton theme={theme} isDark={isDark} onCycle={cycleTheme} />
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-white px-2 py-1.5 text-xs font-medium whitespace-nowrap text-slate-600 hover:bg-canvas hover:text-slate-900 sm:px-2.5 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <LogOutIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 lg:px-7 lg:py-8 xl:px-9">
          {effectiveActiveTab === 'dashboard' && (
            <DashboardPage
              householdId={currentUser?.householdId ?? null}
              plannedIds={plannedIds}
              onTogglePlannedId={handleTogglePlannedId}
              onNavigate={setActiveTab}
              onOpenProjectionMonth={(monthKey) => {
                setFocusProjectionMonth(monthKey);
                setActiveTab('projections');
              }}
              onOpenHolidayFocus={openHolidayBucket}
              onOpenAddExpense={(defaultHolidayId) =>
                setExpenseModal({
                  open: true,
                  expense: null,
                  duplicateFrom: null,
                  defaultHolidayId,
                  defaultDueDate: null,
                })
              }
              onOpenAddHoliday={() => setHolidayModal({ open: true, holiday: null })}
              onOpenAddAdjustment={() => setAdjustmentModal({ open: true, adjustment: null })}
              onOpenReconcile={() => setReconcileOpen(true)}
              onOpenMarkPaid={(expense) => setMarkPaidModal({ open: true, expense })}
              refreshKey={refreshKey}
            />
          )}

          {effectiveActiveTab === 'projections' && (
            <ProjectionsPage
              defaultHorizonMonths={settings?.default_horizon_months ?? null}
              plannedIds={plannedIds}
              onTogglePlannedId={handleTogglePlannedId}
              onSetAllPlanned={setPlannedIds}
              focusMonthKey={focusProjectionMonth}
              onClearFocusMonth={() => setFocusProjectionMonth(null)}
              onOpenMarkPaid={(expense) => setMarkPaidModal({ open: true, expense })}
              onOpenEditExpense={(expense) =>
                setExpenseModal({
                  open: true,
                  expense,
                  duplicateFrom: null,
                  defaultHolidayId: expense.holiday_id,
                  defaultDueDate: null,
                })
              }
              onOpenAddExpenseForMonth={(monthKey) => {
                const [y, m] = String(monthKey).split('-');
                setExpenseModal({
                  open: true,
                  expense: null,
                  duplicateFrom: null,
                  defaultHolidayId: null,
                  defaultDueDate: `01/${m}/${y}`,
                });
              }}
              refreshKey={refreshKey}
            />
          )}

          {effectiveActiveTab === 'holidays' && (
            <HolidaysExpensesPage
              metadata={metadata}
              features={features}
              startingBalanceDate={settings?.starting_balance_date ?? null}
              focusedBucket={focusedBucket}
              onChangeFocusedBucket={setFocusedBucket}
              pendingReviewBatch={pendingReviewBatch}
              onClearPendingReviewBatch={() => setPendingReviewBatch(null)}
              onOpenAddHoliday={() => setHolidayModal({ open: true, holiday: null })}
              onOpenEditHoliday={(holiday) => setHolidayModal({ open: true, holiday })}
              onOpenAddExpense={(defaultHolidayId) =>
                setExpenseModal({
                  open: true,
                  expense: null,
                  duplicateFrom: null,
                  defaultHolidayId,
                  defaultDueDate: null,
                  reviewContext: null,
                })
              }
              onOpenEditExpense={(expense, reviewContext = null) =>
                setExpenseModal({
                  open: true,
                  expense,
                  duplicateFrom: null,
                  defaultHolidayId: expense.holiday_id,
                  defaultDueDate: null,
                  reviewContext,
                })
              }
              onCloseExpenseModal={() =>
                setExpenseModal({
                  open: false,
                  expense: null,
                  duplicateFrom: null,
                  defaultHolidayId: null,
                  defaultDueDate: null,
                  reviewContext: null,
                })
              }
              onOpenDuplicateExpense={(expense) =>
                setExpenseModal({
                  open: true,
                  expense: null,
                  duplicateFrom: expense,
                  defaultHolidayId: expense.holiday_id,
                  defaultDueDate: null,
                  reviewContext: null,
                })
              }
              onOpenMarkPaid={(expense) => setMarkPaidModal({ open: true, expense })}
              onDataChanged={triggerRefresh}
              refreshKey={refreshKey}
            />
          )}

          {effectiveActiveTab === 'savings' && (
            <SavingsAdjustmentsPage
              startingBalanceDate={settings?.starting_balance_date ?? null}
              onOpenAddAdjustment={() => setAdjustmentModal({ open: true, adjustment: null })}
              onOpenEditAdjustment={(adjustment) => setAdjustmentModal({ open: true, adjustment })}
              onOpenReconcile={() => setReconcileOpen(true)}
              onDataChanged={triggerRefresh}
              refreshKey={refreshKey}
            />
          )}

          {effectiveActiveTab === 'settings' && (
            <SettingsPage
              plannedIds={plannedIds}
              metadata={metadata}
              features={features}
              onDataChanged={triggerRefresh}
              refreshKey={refreshKey}
            />
          )}

          {effectiveActiveTab === 'admin' && currentUser?.isAdmin && (
            <AdminPage currentUser={currentUser} />
          )}
        </main>
      </div>

      {/* Mobile / Tablet Bottom Navigation with Safe Area Inset */}
      <nav
        aria-label="Mobile navigation"
        className={`fixed inset-x-0 bottom-0 z-30 grid ${
          navItems.length === 6 ? 'grid-cols-6' : 'grid-cols-5'
        } border-t border-hairline bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs lg:hidden dark:border-slate-800 dark:bg-[#121820]/95`}
      >
        {navItems.map(({ id, shortLabel, Icon }) => {
          const isActive = effectiveActiveTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                isActive
                  ? 'border-t-2 border-teal-700 bg-teal-50/60 text-teal-900 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                  : 'border-t-2 border-transparent text-slate-600 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate leading-none">{shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Global Modals */}
      <HolidayModal
        isOpen={holidayModal.open}
        onClose={() => setHolidayModal({ open: false, holiday: null })}
        holiday={holidayModal.holiday}
        statuses={metadata?.holidayStatuses || FALLBACK_STATUSES}
        categories={metadata?.expenseCategories || FALLBACK_CATEGORIES}
        onSaved={({ holiday: savedHoliday, createdStarterExpenses = [] } = {}) => {
          triggerRefresh();
          if (!holidayModal.holiday && savedHoliday && createdStarterExpenses.length > 0) {
            openHolidayBucket(String(savedHoliday.id));
            setPendingReviewBatch({
              holidayId: savedHoliday.id,
              sourceLabel: 'Starter expenses',
              createdExpenses: createdStarterExpenses,
            });
            toast.info(
              `Added "${savedHoliday.name}" with ${createdStarterExpenses.length} starter expense(s) — review dates & costs below`
            );
          } else {
            toast.success(holidayModal.holiday ? 'Holiday updated' : 'Holiday added');
          }
        }}
      />

      <ExpenseModal
        isOpen={expenseModal.open}
        onClose={() =>
          setExpenseModal({
            open: false,
            expense: null,
            duplicateFrom: null,
            defaultHolidayId: null,
            defaultDueDate: null,
            reviewContext: null,
          })
        }
        expense={expenseModal.expense}
        duplicateFrom={expenseModal.duplicateFrom}
        defaultHolidayId={expenseModal.defaultHolidayId}
        defaultDueDate={expenseModal.defaultDueDate}
        holidays={holidays}
        categories={metadata?.expenseCategories || FALLBACK_CATEGORIES}
        reviewContext={expenseModal.reviewContext}
        onSaved={({ count = 1, mode, expenseId, advanceReview } = {}) => {
          triggerRefresh();
          if (mode === 'edit' && expenseModal.reviewContext?.onSavedItem) {
            expenseModal.reviewContext.onSavedItem(expenseId, advanceReview);
            return;
          }
          if (mode === 'split') {
            toast.success('Created Deposit & Balance expenses');
          } else if (mode === 'annual') {
            toast.success(`Created ${count} annual expenses`);
          } else {
            toast.success(expenseModal.expense ? 'Expense updated' : 'Expense added');
          }
        }}
      />

      <MarkPaidModal
        isOpen={markPaidModal.open}
        onClose={() => setMarkPaidModal({ open: false, expense: null })}
        expense={markPaidModal.expense}
        onSaved={({ previousExpense } = {}) => {
          triggerRefresh();
          if (previousExpense) {
            toast.success(`Marked "${previousExpense.description}" as paid`, {
              actionLabel: 'Undo',
              onAction: async () => {
                await api.toggleExpensePaid(previousExpense.id, {
                  is_paid: 0,
                  cost_pence: previousExpense.cost_pence,
                });
                triggerRefresh();
                toast.info(`Reverted "${previousExpense.description}" to unpaid`);
              },
            });
          } else {
            toast.success('Expense marked as paid');
          }
        }}
      />

      <AdjustmentModal
        isOpen={adjustmentModal.open}
        onClose={() => setAdjustmentModal({ open: false, adjustment: null })}
        adjustment={adjustmentModal.adjustment}
        adjustmentTypes={metadata?.adjustmentTypes || FALLBACK_ADJUSTMENT_TYPES}
        onSaved={() => {
          triggerRefresh();
          toast.success(adjustmentModal.adjustment ? 'Adjustment updated' : 'Adjustment added');
        }}
      />

      <ReconcileModal
        isOpen={reconcileOpen}
        onClose={() => setReconcileOpen(false)}
        plannedIds={plannedIds}
        onSaved={() => {
          triggerRefresh();
          toast.success('Bank balance reconciled');
        }}
      />

      <ActivityDrawer
        isOpen={activityOpen}
        onClose={closeActivity}
        onSelectItem={handleSelectActivityItem}
        refreshKey={refreshKey}
      />
    </div>
  );
}
