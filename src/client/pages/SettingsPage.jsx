import React, { useEffect, useRef, useState } from 'react';
import { api, downloadApiFile } from '../utils/api.js';
import UkDateInput from '../components/UkDateInput.jsx';
import PasswordInput from '../components/PasswordInput.jsx';
import RestoreBackupModal from '../components/RestoreBackupModal.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { SettingsFormSkeleton, SkeletonBlock } from '../components/Skeleton.jsx';
import { useToast } from '../components/ToastProvider.jsx';
import {
  CalendarIcon,
  DatabaseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshIcon,
  TagIcon,
  UploadIcon,
  XIcon,
} from '../components/Icons.jsx';
import {
  cleanCurrencyInput,
  formatReconciledStatus,
  isoToUk,
  penceToInputStr,
  poundsInputToPence,
  ukToIso,
} from '../utils/formatters.js';

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return 'In-memory';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Editable ordered list of category/type tags with add, reorder, remove, and locked-item protection.
 */
function TagListEditor({
  title,
  description,
  items,
  lockedItems = ['Other'],
  onChange,
  onReset,
  isCustom = false,
  placeholder = 'Add label...',
}) {
  const [newLabel, setNewLabel] = useState('');

  const addLabel = () => {
    const trimmed = newLabel.trim();
    if (!trimmed) return;
    if (items.some((i) => i.toLowerCase() === trimmed.toLowerCase())) {
      setNewLabel('');
      return;
    }
    // Insert right before "Other" if "Other" is at the end
    const otherIdx = items.indexOf('Other');
    if (otherIdx === items.length - 1) {
      onChange([...items.slice(0, otherIdx), trimmed, 'Other']);
    } else {
      onChange([...items, trimmed]);
    }
    setNewLabel('');
  };

  const move = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= items.length) return;
    const copy = [...items];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy);
  };

  const remove = (label) => {
    if (lockedItems.includes(label)) return;
    onChange(items.filter((i) => i !== label));
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
        </div>
        {isCustom && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshIcon className="h-3 w-3" />
            Reset defaults
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          maxLength={50}
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addLabel();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
        />
        <button
          type="button"
          onClick={addLabel}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <PlusIcon className="h-3.5 w-3.5" />
          Add
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {items.map((label, idx) => {
          const isLocked = lockedItems.includes(label);
          return (
            <div
              key={label}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 py-1 pr-1.5 pl-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <span className="font-medium">{label}</span>
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => move(idx, -1)}
                title="Move left"
                aria-label={`Move ${label} left`}
                className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                ←
              </button>
              <button
                type="button"
                disabled={idx === items.length - 1}
                onClick={() => move(idx, 1)}
                title="Move right"
                aria-label={`Move ${label} right`}
                className="rounded px-1 text-[10px] text-slate-400 hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              >
                →
              </button>
              {!isLocked && (
                <button
                  type="button"
                  onClick={() => remove(label)}
                  title={`Remove ${label}`}
                  aria-label={`Remove ${label}`}
                  className="rounded p-0.5 text-slate-400 hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
                >
                  <XIcon className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Settings, shared login credential rotation, database/backup health status,
 * in-app category/adjustment type management, backups/CSV/calendar exports,
 * and guarded two-step JSON backup restore.
 */
export default function SettingsPage({
  plannedIds = [],
  metadata = null,
  features = null,
  onDataChanged,
  refreshKey = 0,
}) {
  const canManageCredentials = features?.canManageCredentials !== false;
  const canDownloadDb = features?.canDownloadDb !== false;
  const restoreConfirmationMode = features?.restoreConfirmationMode || 'passphrase';
  const toast = useToast();
  const [startingBalance, setStartingBalance] = useState('');
  const [startingDate, setStartingDate] = useState('');
  const [lowWarning, setLowWarning] = useState('0.00');
  const [defaultHorizon, setDefaultHorizon] = useState('60');
  const [expectedAerPct, setExpectedAerPct] = useState('0.00');
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');
  const [settingsErr, setSettingsErr] = useState('');

  const [accessId, setAccessId] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);
  const [credsMsg, setCredsMsg] = useState('');
  const [credsErr, setCredsErr] = useState('');

  const [exportErr, setExportErr] = useState('');
  const [downloadingKey, setDownloadingKey] = useState('');

  // Phase 10: Custom lists state
  const [localMetadata, setLocalMetadata] = useState(metadata);
  const [expenseCategories, setExpenseCategories] = useState(
    () => metadata?.expenseCategories || []
  );
  const [adjustmentTypes, setAdjustmentTypes] = useState(() => metadata?.adjustmentTypes || []);
  const [savingLists, setSavingLists] = useState(false);
  const [listsErr, setListsErr] = useState('');

  // Phase 10: System health status
  const [sysStatus, setSysStatus] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Phase 10: Guarded JSON restore
  const restoreFileRef = useRef(null);
  const [restoreErr, setRestoreErr] = useState('');
  const [previewingRestore, setPreviewingRestore] = useState(false);
  const [restoreModalState, setRestoreModalState] = useState({
    open: false,
    backup: null,
    preview: null,
  });

  useEffect(() => {
    if (metadata) {
      setLocalMetadata(metadata);
    }
    if (metadata?.expenseCategories) {
      setExpenseCategories(metadata.expenseCategories);
    }
    if (metadata?.adjustmentTypes) {
      setAdjustmentTypes(metadata.adjustmentTypes);
    }
  }, [metadata]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadingStatus(true);
    Promise.all([
      api.getSettings({ signal: controller.signal }),
      api.getSystemStatus({ signal: controller.signal }).catch(() => null),
      api.getMetadata().catch(() => null),
    ])
      .then(([res, statusRes, metaRes]) => {
        if (controller.signal.aborted) return;
        const s = res.settings;
        setStartingBalance(penceToInputStr(s.starting_balance_pence));
        setStartingDate(isoToUk(s.starting_balance_date));
        setLowWarning(penceToInputStr(s.low_balance_warning_pence));
        setDefaultHorizon(String(s.default_horizon_months));
        setExpectedAerPct(((s.expected_aer_bps ?? 0) / 100).toFixed(2));
        setAccessId(s.username || '');
        if (statusRes?.status) {
          setSysStatus(statusRes.status);
        }
        if (metaRes?.metadata) {
          setLocalMetadata(metaRes.metadata);
          if (metaRes.metadata.expenseCategories) {
            setExpenseCategories(metaRes.metadata.expenseCategories);
          }
          if (metaRes.metadata.adjustmentTypes) {
            setAdjustmentTypes(metaRes.metadata.adjustmentTypes);
          }
        }
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setSettingsErr(err.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingStatus(false);
        }
      });
    return () => controller.abort();
  }, [refreshKey]);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsMsg('');
    setSettingsErr('');
    try {
      const startingBalancePence = poundsInputToPence(startingBalance);
      const startingDateIso = ukToIso(startingDate);
      const lowWarningPence = poundsInputToPence(lowWarning || '0');
      const horizonInt = Number(defaultHorizon);
      const aerBps = poundsInputToPence(expectedAerPct || '0');
      if (aerBps < 0 || aerBps > 2500) {
        throw new Error('Expected AER (%) must be between 0.00% and 25.00%');
      }

      setSavingSettings(true);
      await api.updateSettings({
        starting_balance_pence: startingBalancePence,
        starting_balance_date: startingDateIso,
        low_balance_warning_pence: lowWarningPence,
        default_horizon_months: horizonInt,
        expected_aer_bps: aerBps,
      });
      setSettingsMsg('Settings saved.');
      toast.success('Settings saved');
      onDataChanged();
    } catch (err) {
      setSettingsErr(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleUpdateCredentials = async (e) => {
    e.preventDefault();
    setCredsMsg('');
    setCredsErr('');
    if (newPassword && newPassword !== confirmPassword) {
      setCredsErr('New passphrases do not match');
      return;
    }
    try {
      setSavingCreds(true);
      const res = await api.updateCredentials({
        current_password: currentPassword,
        new_username: accessId.trim(),
        new_password: newPassword || undefined,
      });
      setAccessId(res.username);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setCredsMsg('Credentials updated.');
      toast.success('Credentials updated');
    } catch (err) {
      setCredsErr(err.message);
    } finally {
      setSavingCreds(false);
    }
  };

  const handleSaveLists = async () => {
    setListsErr('');
    setSavingLists(true);
    try {
      await api.updateLists({ expenseCategories, adjustmentTypes });
      onDataChanged();
      toast.success('Categories and adjustment types saved');
    } catch (err) {
      setListsErr(err.message);
    } finally {
      setSavingLists(false);
    }
  };

  const handleResetList = async (field) => {
    setListsErr('');
    setSavingLists(true);
    try {
      const payload =
        field === 'expenseCategories'
          ? { expenseCategories: null }
          : { adjustmentTypes: null };
      await api.updateLists(payload);
      onDataChanged();
      toast.success('Restored default list');
    } catch (err) {
      setListsErr(err.message);
    } finally {
      setSavingLists(false);
    }
  };

  const handleDownload = async (key, url, fallbackFilename) => {
    setExportErr('');
    setDownloadingKey(key);
    try {
      await downloadApiFile(url, fallbackFilename);
      toast.success(`Downloaded ${fallbackFilename}`);
    } catch (err) {
      setExportErr(err.message);
    } finally {
      setDownloadingKey('');
    }
  };

  const handlePickRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    if (restoreFileRef.current) restoreFileRef.current.value = '';
    if (!file) return;

    setRestoreErr('');
    setPreviewingRestore(true);
    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Selected file is not valid JSON');
      }
      const previewRes = await api.previewRestoreBackup(parsed);
      setRestoreModalState({ open: true, backup: parsed, preview: previewRes });
    } catch (err) {
      setRestoreErr(err.message);
    } finally {
      setPreviewingRestore(false);
    }
  };

  const plannedQs = plannedIds.length > 0 ? `?plannedIds=${plannedIds.join(',')}` : '';
  const reconStatus = sysStatus ? formatReconciledStatus(sysStatus.lastReconciledDate) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
          Settings &amp; backups
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {canManageCredentials
            ? 'Configure your opening balance anchor, projected AER, categories, shared credentials, and backups.'
            : 'Configure your opening balance anchor, projected AER, categories, exports, and backups.'}
        </p>
      </div>

      {/* Database & Backup Health Card */}
      <div className="rounded-xl border border-hairline bg-white p-5 dark:border-slate-800 dark:bg-[#121820]">
        <div className="flex items-center gap-2">
          <DatabaseIcon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {sysStatus && sysStatus.dbSizeBytes === undefined
              ? 'Household Ledger Summary'
              : 'Database & Backup Health'}
          </h2>
        </div>

        {loadingStatus && !sysStatus ? (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <SkeletonBlock key={n} className="h-14 rounded-lg" />
            ))}
          </div>
        ) : sysStatus ? (
          sysStatus.dbSizeBytes === undefined ? (
            <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Records Stored</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {sysStatus.counts.holidays} trips · {sysStatus.counts.expenses} expenses
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {sysStatus.counts.contributions} rules · {sysStatus.counts.adjustments} adjustments
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Last Reconciliation</div>
                <div
                  className={`mt-1 text-sm font-semibold ${
                    reconStatus?.isStale
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {sysStatus.lastReconciledDate ? isoToUk(sysStatus.lastReconciledDate) : 'Never'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {reconStatus?.label}
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Attachments Storage</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatBytes(sysStatus.uploads?.totalSizeBytes || 0)}
                  {sysStatus.uploads?.quotaBytes
                    ? ` / ${formatBytes(sysStatus.uploads.quotaBytes)}`
                    : ''}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {sysStatus.uploads?.fileCount || 0}{' '}
                  {(sysStatus.uploads?.fileCount || 0) === 1 ? 'file' : 'files'} attached
                </div>
                {sysStatus.uploads?.quotaBytes > 0 && (
                  <div className="mt-2">
                    <ProgressBar
                      percent={Math.min(
                        100,
                        Math.round(
                          ((sysStatus.uploads.totalSizeBytes || 0) / sysStatus.uploads.quotaBytes) *
                            100
                        )
                      )}
                      heightClass="h-1.5"
                      tone={
                        (sysStatus.uploads.totalSizeBytes || 0) / sysStatus.uploads.quotaBytes >= 0.9
                          ? 'rose'
                          : (sysStatus.uploads.totalSizeBytes || 0) / sysStatus.uploads.quotaBytes >=
                              0.75
                            ? 'amber'
                            : 'teal'
                      }
                      label="Attachment storage usage"
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Database &amp; Uploads</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {formatBytes(sysStatus.dbSizeBytes)}
                  {sysStatus.uploads && sysStatus.uploads.fileCount > 0 && (
                    <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                      + {formatBytes(sysStatus.uploads.totalSizeBytes)} ({sysStatus.uploads.fileCount}{' '}
                      {sysStatus.uploads.fileCount === 1 ? 'file' : 'files'})
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Schema: {sysStatus.schemaVersion?.replace('.sql', '') || '—'}
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Records Stored</div>
                <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {sysStatus.counts.holidays} trips · {sysStatus.counts.expenses} expenses
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                  {sysStatus.counts.contributions} rules · {sysStatus.counts.adjustments} adjustments
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Last Reconciliation</div>
                <div
                  className={`mt-1 text-sm font-semibold ${
                    reconStatus?.isStale
                      ? 'text-amber-700 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {sysStatus.lastReconciledDate ? isoToUk(sysStatus.lastReconciledDate) : 'Never'}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {reconStatus?.label}
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                <div className="text-slate-500 dark:text-slate-400">Latest Local Backup</div>
                <div className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {sysStatus.latestBackup
                    ? new Date(sysStatus.latestBackup.modifiedAt).toLocaleDateString('en-GB')
                    : 'None detected'}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {sysStatus.latestBackup
                    ? `${sysStatus.latestBackup.totalBackups} snapshot(s) · ${formatBytes(sysStatus.latestBackup.sizeBytes)}`
                    : 'Use manual download or Pi cron'}
                </div>
              </div>
            </div>
          )
        ) : null}
      </div>

      <div className={canManageCredentials ? 'grid grid-cols-1 gap-6 lg:grid-cols-2' : 'grid grid-cols-1 gap-6'}>
        {/* Starting Balance & Projection Defaults */}
        <form
          onSubmit={handleSaveSettings}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Account Anchor &amp; Projection Preferences
          </h2>

          {settingsErr && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {settingsErr}
            </div>
          )}
          {settingsMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              {settingsMsg}
            </div>
          )}

          {loading ? (
            <SettingsFormSkeleton />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="settings-start-balance"
                    className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Starting Balance (£)
                  </label>
                  <input
                    id="settings-start-balance"
                    type="text"
                    inputMode="decimal"
                    required
                    value={startingBalance}
                    onChange={(e) =>
                      setStartingBalance(cleanCurrencyInput(e.target.value, { allowNegative: true }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>

                <UkDateInput
                  id="settings-start-date"
                  label="Anchor Date"
                  value={startingDate}
                  onChange={setStartingDate}
                  required
                  helperText="Opening balance at start of this date"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="settings-low-warning"
                    className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Low Balance Warning (£)
                  </label>
                  <input
                    id="settings-low-warning"
                    type="text"
                    inputMode="decimal"
                    value={lowWarning}
                    onChange={(e) => setLowWarning(cleanCurrencyInput(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Highlights months dipping below this buffer.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="settings-default-horizon"
                    className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Default Horizon (Months)
                  </label>
                  <input
                    id="settings-default-horizon"
                    type="number"
                    min="1"
                    max="120"
                    required
                    value={defaultHorizon}
                    onChange={(e) => setDefaultHorizon(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="settings-expected-aer"
                  className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Expected Savings Interest AER (%)
                </label>
                <input
                  id="settings-expected-aer"
                  type="text"
                  inputMode="decimal"
                  value={expectedAerPct}
                  onChange={(e) => setExpectedAerPct(cleanCurrencyInput(e.target.value))}
                  placeholder="0.00"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none tabular-nums sm:w-48 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Optional (0.00% = off, max 25.00%). Projects estimated interest strictly on future
                  months with positive balances — never alters history or bank reconciliations.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {savingSettings ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </>
          )}
        </form>

        {/* Update Shared Credentials (passphrase mode only) */}
        {canManageCredentials && (
        <form
          onSubmit={handleUpdateCredentials}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Shared Login Credentials
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use a random Access ID (not an email) and a strong passphrase.
            </p>
          </div>

          {credsErr && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {credsErr}
            </div>
          )}
          {credsMsg && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
              {credsMsg}
            </div>
          )}

          <div>
            <label
              htmlFor="creds-access-id"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Access ID (min 4 characters)
            </label>
            <input
              id="creds-access-id"
              type="text"
              required
              minLength={4}
              value={accessId}
              onChange={(e) => setAccessId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="creds-current-password"
              className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Current Passphrase <span className="text-rose-500">*</span>
            </label>
            <PasswordInput
              id="creds-current-password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="creds-new-password"
                className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                New Passphrase (min 8 chars)
              </label>
              <PasswordInput
                id="creds-new-password"
                minLength={8}
                autoComplete="new-password"
                placeholder="Leave blank to keep current"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>

            <div>
              <label
                htmlFor="creds-confirm-password"
                className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Confirm New Passphrase
              </label>
              <PasswordInput
                id="creds-confirm-password"
                minLength={8}
                autoComplete="new-password"
                placeholder="Repeat new passphrase"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={savingCreds}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              {savingCreds ? 'Updating...' : 'Update Credentials'}
            </button>
          </div>
        </form>
        )}
      </div>

      {/* In-App Categories & Adjustment Types Editor */}
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TagIcon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Categories &amp; Adjustment Types
            </h2>
          </div>
          <button
            type="button"
            disabled={savingLists || expenseCategories.length === 0}
            onClick={handleSaveLists}
            className="rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {savingLists ? 'Saving...' : 'Save Lists'}
          </button>
        </div>

        {listsErr && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {listsErr}
          </div>
        )}

        {expenseCategories.length === 0 ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SkeletonBlock className="h-24 rounded-lg" />
            <SkeletonBlock className="h-24 rounded-lg" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <TagListEditor
              title="Expense Categories"
              description="Stored in SQLite — removing a category never alters historical expenses."
              items={expenseCategories}
              lockedItems={['Other']}
              isCustom={Boolean(localMetadata?.hasCustomExpenseCategories)}
              onChange={setExpenseCategories}
              onReset={() => handleResetList('expenseCategories')}
              placeholder="e.g. Ski Pass, Ferries, Visas..."
            />

            <TagListEditor
              title="Adjustment Types"
              description="Used when logging one-off interest, bonuses, refunds, or corrections."
              items={adjustmentTypes}
              lockedItems={['Bank Reconciliation', 'Other']}
              isCustom={Boolean(localMetadata?.hasCustomAdjustmentTypes)}
              onChange={setAdjustmentTypes}
              onReset={() => handleResetList('adjustmentTypes')}
              placeholder="e.g. Cashback, Gift, Credit Card Reward..."
            />
          </div>
        )}
      </div>

      {/* Manual Backups, CSV/Calendar Exports & Guarded JSON Restore */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Manual Backups, Exports &amp; Restore
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {canDownloadDb
            ? 'Download a complete SQLite database snapshot for safekeeping, export CSV/calendar files, or restore from a previous JSON backup.'
            : 'Download a complete JSON export for safekeeping or portability, export CSV/calendar files, or restore from a previous JSON backup.'}
        </p>

        {exportErr && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
            {exportErr}
          </div>
        )}

        <div className="mt-4 flex flex-wrap gap-3">
          {canDownloadDb && (
            <button
              type="button"
              disabled={downloadingKey !== ''}
              onClick={() => handleDownload('db', '/api/backups/database', 'holiday-tracker-backup.db')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <DownloadIcon className="h-4 w-4" />
              {downloadingKey === 'db' ? 'Preparing .db...' : 'Download SQLite Backup (.db)'}
            </button>
          )}
          <button
            type="button"
            disabled={downloadingKey !== ''}
            onClick={() =>
              handleDownload('json', '/api/backups/export.json', 'holiday-tracker-export.json')
            }
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50 ${
              canDownloadDb
                ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            <DownloadIcon className="h-4 w-4" />
            {downloadingKey === 'json' ? 'Preparing JSON...' : 'Download Full JSON'}
          </button>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            CSV Exports (UK Dates)
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { key: 'expenses', label: 'Expenses CSV', url: '/api/backups/csv/expenses' },
              { key: 'holidays', label: 'Holidays CSV', url: '/api/backups/csv/holidays' },
              {
                key: 'contributions',
                label: 'Contributions CSV',
                url: '/api/backups/csv/contributions',
              },
              {
                key: 'adjustments',
                label: 'Adjustments CSV',
                url: '/api/backups/csv/adjustments',
              },
              {
                key: 'projections',
                label: 'Projections CSV',
                url: `/api/backups/csv/projections${plannedQs}`,
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={downloadingKey !== ''}
                onClick={() =>
                  handleDownload(item.key, item.url, `holiday-tracker-${item.key}.csv`)
                }
                className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {downloadingKey === item.key ? 'Exporting...' : item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-1 text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            Bulk Calendar Exports (.ics for Google / Apple Calendar)
          </div>
          <p className="mb-2.5 text-xs text-slate-500 dark:text-slate-400">
            For single holidays or payments, use the 1-click <strong>Google Calendar</strong>{' '}
            buttons on Dashboard, Projections, and Holidays. To import everything in one go,
            download an <code>.ics</code> file below and upload it in Google Calendar Import.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingKey !== ''}
              onClick={() =>
                handleDownload(
                  'ics-payments',
                  `/api/backups/calendar/payments.ics${plannedQs}`,
                  'holiday-payments.ics'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              {downloadingKey === 'ics-payments'
                ? 'Exporting...'
                : 'All Payment Reminders (.ics)'}
            </button>
            <button
              type="button"
              disabled={downloadingKey !== ''}
              onClick={() =>
                handleDownload(
                  'ics-holidays',
                  `/api/backups/calendar/holidays.ics${plannedQs}`,
                  'holidays.ics'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              {downloadingKey === 'ics-holidays' ? 'Exporting...' : 'All Upcoming Holidays (.ics)'}
            </button>
            <a
              href="https://calendar.google.com/calendar/u/0/r/settings/export"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-400 dark:hover:bg-teal-950/50"
            >
              <span>Open Google Calendar Import</span>
              <ExternalLinkIcon className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Guarded Restore from JSON Backup */}
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                Restore from JSON Backup
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {restoreConfirmationMode === 'typed'
                  ? 'Upload an exported .json file to preview changes before typing RESTORE to confirm. Only your household ledger is affected.'
                  : 'Upload an exported .json file to preview changes before confirming with your passphrase. Login credentials are never overwritten.'}
              </p>
            </div>
            <div>
              <input
                ref={restoreFileRef}
                type="file"
                accept=".json,application/json"
                onChange={handlePickRestoreFile}
                className="hidden"
                aria-label="Choose JSON backup file"
              />
              <button
                type="button"
                disabled={previewingRestore}
                onClick={() => restoreFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-950"
              >
                <UploadIcon className="h-3.5 w-3.5" />
                {previewingRestore ? 'Validating...' : 'Choose JSON Backup...'}
              </button>
            </div>
          </div>

          {restoreErr && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
              {restoreErr}
            </div>
          )}
        </div>
      </div>

      <RestoreBackupModal
        isOpen={restoreModalState.open}
        onClose={() => setRestoreModalState({ open: false, backup: null, preview: null })}
        backupPayload={restoreModalState.backup}
        preview={restoreModalState.preview}
        confirmationMode={restoreConfirmationMode}
        onRestored={(res) => {
          onDataChanged();
          toast.success(
            res?.preRestoreSnapshot
              ? `Backup restored cleanly (safety snapshot: ${res.preRestoreSnapshot})`
              : 'Backup restored cleanly'
          );
        }}
      />
    </div>
  );
}
