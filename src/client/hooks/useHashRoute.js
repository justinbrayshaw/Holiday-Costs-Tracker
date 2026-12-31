import { useCallback, useEffect, useRef, useState } from 'react';

export const VALID_TABS = ['dashboard', 'projections', 'holidays', 'savings', 'settings', 'admin'];
const VALID_TAB_SET = new Set(VALID_TABS);
const POSITIVE_INT_RE = /^[1-9]\d*$/;

/**
 * Pure parser converting a URL hash (e.g. `#/holidays/12`, `#/holidays/general`,
 * `#/projections`) into normalized `{ tab, bucket }` navigation state.
 */
export function parseHashRoute(rawHash) {
  const cleaned = String(rawHash || '')
    .trim()
    .replace(/^#/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');

  if (!cleaned) {
    return { tab: 'dashboard', bucket: 'all' };
  }

  const segments = cleaned.split('/').filter(Boolean);
  const first = (segments[0] || '').toLowerCase();

  if (!VALID_TAB_SET.has(first)) {
    return { tab: 'dashboard', bucket: 'all' };
  }

  if (first === 'holidays') {
    const second = segments[1] ? segments[1].toLowerCase() : '';
    if (second === 'general') {
      return { tab: 'holidays', bucket: 'general' };
    }
    if (POSITIVE_INT_RE.test(second)) {
      return { tab: 'holidays', bucket: second };
    }
    return { tab: 'holidays', bucket: 'all' };
  }

  return { tab: first, bucket: 'all' };
}

/**
 * Pure formatter producing canonical hash URLs from `{ tab, bucket }`.
 */
export function formatHashRoute(tab, bucket = 'all') {
  const safeTab = VALID_TAB_SET.has(tab) ? tab : 'dashboard';
  if (safeTab === 'holidays') {
    const bucketStr = String(bucket || 'all').toLowerCase();
    if (bucketStr === 'general') {
      return '#/holidays/general';
    }
    if (POSITIVE_INT_RE.test(bucketStr)) {
      return `#/holidays/${bucketStr}`;
    }
    return '#/holidays';
  }
  return `#/${safeTab}`;
}

/**
 * React hook syncing `activeTab` and `focusedBucket` with `window.location.hash`
 * so browser Back/Forward and full-page reloads restore the exact workspace view.
 */
export function useHashRoute() {
  const [route, setRoute] = useState(() => parseHashRoute(window.location.hash));
  const isInitialSync = useRef(true);

  // Sync URL hash cleanly in an effect (never inside a React state updater).
  useEffect(() => {
    const canonical = formatHashRoute(route.tab, route.bucket);
    if (isInitialSync.current) {
      isInitialSync.current = false;
      if (window.location.hash !== canonical) {
        window.history.replaceState(null, '', canonical);
      }
      return;
    }
    if (window.location.hash !== canonical) {
      window.location.hash = canonical;
    }
  }, [route.tab, route.bucket]);

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigate = useCallback((nextTab, nextBucket) => {
    setRoute((prev) => {
      const resolvedTab = VALID_TAB_SET.has(nextTab) ? nextTab : 'dashboard';
      const resolvedBucket =
        resolvedTab === 'holidays'
          ? nextBucket !== undefined
            ? String(nextBucket)
            : prev.bucket
          : 'all';
      return { tab: resolvedTab, bucket: resolvedBucket };
    });
  }, []);

  // Clicking a top/bottom nav tab (including Holidays & Expenses) returns cleanly to All Expenses.
  const setActiveTab = useCallback(
    (nextTab) => {
      navigate(nextTab, 'all');
    },
    [navigate]
  );

  const setFocusedBucket = useCallback((nextBucket) => {
    const resolvedBucket = String(nextBucket || 'all');
    setRoute((prev) => ({ ...prev, bucket: resolvedBucket }));
  }, []);

  const openHolidayBucket = useCallback(
    (bucket) => {
      navigate('holidays', String(bucket || 'all'));
    },
    [navigate]
  );

  return {
    activeTab: route.tab,
    focusedBucket: route.bucket,
    setActiveTab,
    setFocusedBucket,
    openHolidayBucket,
    navigate,
  };
}
