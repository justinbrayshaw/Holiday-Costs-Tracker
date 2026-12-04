import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'hct_theme';
const THEMES = ['system', 'light', 'dark'];

function getSystemPrefersDark() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Applies the resolved light/dark class and `color-scheme` to `<html>` so both
 * Tailwind `dark:` utilities and native form controls (scrollbars, date pickers) match.
 */
function applyTheme(theme) {
  const isDark = theme === 'dark' || (theme === 'system' && getSystemPrefersDark());
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.style.colorScheme = isDark ? 'dark' : 'light';
  return isDark;
}

/**
 * Manages the user's theme preference (`system` | `light` | `dark`), persisted in
 * `localStorage` and reactive to OS color-scheme changes when set to `system`.
 */
export function useTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      return THEMES.includes(saved) ? saved : 'system';
    } catch {
      return 'system';
    }
  });

  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? applyTheme(theme) : false
  );

  useEffect(() => {
    setIsDark(applyTheme(theme));
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }

    if (theme !== 'system' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => setIsDark(applyTheme('system'));
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, [theme]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => {
      const idx = THEMES.indexOf(prev);
      return THEMES[(idx + 1) % THEMES.length];
    });
  }, []);

  return { theme, setTheme, isDark, cycleTheme };
}
