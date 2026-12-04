import React, { useState } from 'react';
import { api } from '../utils/api.js';
import PasswordInput from '../components/PasswordInput.jsx';
import { MoonIcon, SunIcon } from '../components/Icons.jsx';

const THEME_LABELS = { system: 'Auto', light: 'Light', dark: 'Dark' };

/**
 * Two-part Access ID + Passphrase sign-in screen.
 */
export default function LoginPage({
  onLoginSuccess,
  theme = 'system',
  isDark = false,
  onCycleTheme,
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.login(username.trim(), password);
      onLoginSuccess();
    } catch (err) {
      setError(err.message || 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 dark:bg-[#0b0f14]">
      {onCycleTheme && (
        <div className="mb-4 flex w-full max-w-sm justify-end">
          <button
            type="button"
            onClick={onCycleTheme}
            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-surface-subtle dark:border-slate-800 dark:bg-[#121820] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {isDark ? <MoonIcon className="h-3.5 w-3.5" /> : <SunIcon className="h-3.5 w-3.5" />}
            Theme: {THEME_LABELS[theme] || 'Auto'}
          </button>
        </div>
      )}

      <div className="w-full max-w-sm rounded-2xl border border-hairline bg-white p-7 shadow-xs dark:border-slate-800 dark:bg-[#121820]">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-teal-700 text-xl font-bold text-white shadow-2xs">
            £
          </div>
          <h1 className="text-xl font-bold tracking-[-0.025em] text-slate-900 dark:text-slate-100">
            Holiday Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Enter your Access ID and passphrase to continue
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Access ID
            </label>
            <input
              id="login-username"
              type="text"
              required
              autoFocus
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Passphrase
            </label>
            <PasswordInput
              id="login-password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="py-2.5"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
