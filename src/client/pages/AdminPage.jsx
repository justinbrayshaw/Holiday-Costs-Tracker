import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { useToast } from '../components/ToastProvider.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { SkeletonBlock } from '../components/Skeleton.jsx';
import {
  AlertTriangleIcon,
  PlusIcon,
  RefreshIcon,
  ShieldIcon,
  UsersIcon,
} from '../components/Icons.jsx';

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatLastSeen(isoUtc) {
  if (!isoUtc) return 'Never';
  const normalized = isoUtc.includes('T') ? isoUtc : `${isoUtc.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return isoUtc;
  return dt.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Multi-household administrator workspace (`AUTH_MODE=cloudflare` + `isAdmin` only).
 * Manages households, invited member emails, and operational disk usage — never displays
 * friends' financial figures.
 */
export default function AdminPage({ currentUser }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // Create household form
  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [creatingHousehold, setCreatingHousehold] = useState(false);

  // Add user form
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserHouseholdId, setNewUserHouseholdId] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  // Inline household rename
  const [renamingId, setRenamingId] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingRename, setSavingRename] = useState(false);

  // Confirm archive / delete dialogs
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState(null);
  const [busyAction, setBusyAction] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getAdminOverview({ includeArchived: showArchived });
      setData(res);
      const activeHouseholds = (res.households || []).filter((h) => !h.is_archived);
      setNewUserHouseholdId((prev) => {
        if (prev && activeHouseholds.some((h) => String(h.id) === String(prev))) {
          return prev;
        }
        return activeHouseholds[0] ? String(activeHouseholds[0].id) : '';
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleCreateHousehold = async (e) => {
    e.preventDefault();
    const trimmed = newHouseholdName.trim();
    if (!trimmed) return;
    setCreatingHousehold(true);
    try {
      const res = await api.createAdminHousehold({ name: trimmed });
      setNewHouseholdName('');
      setNewUserHouseholdId(String(res.household.id));
      toast.success(`Created household "${res.household.name}"`);
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreatingHousehold(false);
    }
  };

  const handleRenameSubmit = async (householdId) => {
    const trimmed = renameValue.trim();
    if (!trimmed) return;
    setSavingRename(true);
    try {
      await api.renameAdminHousehold(householdId, { name: trimmed });
      setRenamingId(null);
      setRenameValue('');
      toast.success('Household renamed');
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingRename(false);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget) return;
    setBusyAction(true);
    try {
      await api.archiveAdminHousehold(archiveTarget.id);
      toast.success(`Archived "${archiveTarget.name}" (files moved safely to /data/archived)`);
      setArchiveTarget(null);
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    const email = newUserEmail.trim();
    const displayName = newUserName.trim();
    if (!email || !displayName) return;
    setCreatingUser(true);
    try {
      await api.createAdminUser({
        email,
        display_name: displayName,
        household_id: newUserHouseholdId ? Number(newUserHouseholdId) : null,
      });
      setNewUserEmail('');
      setNewUserName('');
      toast.success(`Added ${displayName} (${email})`);
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (user) => {
    try {
      await api.updateAdminUser(user.id, { is_active: !user.is_active });
      toast.success(
        user.is_active ? `Deactivated ${user.display_name}` : `Reactivated ${user.display_name}`
      );
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleReassignUser = async (user, nextHouseholdId) => {
    try {
      await api.updateAdminUser(user.id, {
        household_id: nextHouseholdId ? Number(nextHouseholdId) : null,
      });
      toast.success(`Updated household for ${user.display_name}`);
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteUserTarget) return;
    setBusyAction(true);
    try {
      await api.deleteAdminUser(deleteUserTarget.id);
      toast.success(`Removed ${deleteUserTarget.email}`);
      setDeleteUserTarget(null);
      await loadOverview();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const households = data?.households || [];
  const activeHouseholds = households.filter((h) => !h.is_archived);
  const unassignedUsers = data?.unassignedUsers || [];
  const uploadQuotaBytes = data?.uploadQuotaBytes || null;

  const totalMembers =
    activeHouseholds.reduce((sum, h) => sum + h.members.filter((m) => m.is_active).length, 0) +
    unassignedUsers.filter((u) => u.is_active).length;
  const totalStorageBytes = activeHouseholds.reduce(
    (sum, h) =>
      sum +
      (h.stats?.dbSizeBytes || 0) +
      (h.stats?.walSizeBytes || 0) +
      (h.stats?.uploadTotalBytes || 0),
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldIcon className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <h1 className="text-[26px] leading-tight font-bold tracking-[-0.03em] text-slate-900 sm:text-[28px] dark:text-slate-100">
              Household administration
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage invited friends, household assignments, and disk usage. Individual ledgers remain
            physically isolated in separate SQLite databases.
          </p>
        </div>

        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-hairline-strong bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-canvas disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshIcon className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Cloudflare Access Policy Reminder */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
        <AlertTriangleIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div>
          <strong>Two-step invite &amp; removal:</strong> Remember to also add new email addresses to
          your Cloudflare Zero Trust Access <strong>Allow</strong> policy—and when removing someone,
          remove them from the policy and click <strong>Revoke active tokens</strong> in Zero Trust
          to end their session immediately.
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Operational KPI Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-hairline bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-[#121820]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active households
          </div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
            {loading && !data ? '—' : activeHouseholds.length}
          </div>
        </div>
        <div className="rounded-xl border border-hairline bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-[#121820]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Active users</div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
            {loading && !data ? '—' : totalMembers}
          </div>
        </div>
        <div className="rounded-xl border border-hairline bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-[#121820]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Total household storage
          </div>
          <div className="mt-1 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-slate-100">
            {loading && !data ? '—' : formatBytes(totalStorageBytes)}
          </div>
        </div>
      </div>

      {/* Create Household & Invite Member Forms */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateHousehold}
          className="space-y-3 rounded-xl border border-hairline bg-white p-5 dark:border-slate-800 dark:bg-[#121820]"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Create Household
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Each household gets its own isolated SQLite database and upload folder. Create one for a
            couple or a solo friend.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              required
              maxLength={100}
              placeholder="e.g. Sam & Alex, Jordan..."
              value={newHouseholdName}
              onChange={(e) => setNewHouseholdName(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={creatingHousehold || !newHouseholdName.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <PlusIcon className="h-4 w-4" />
              <span>{creatingHousehold ? 'Creating...' : 'Create'}</span>
            </button>
          </div>
        </form>

        <form
          onSubmit={handleCreateUser}
          className="space-y-3 rounded-xl border border-hairline bg-white p-5 dark:border-slate-800 dark:bg-[#121820]"
        >
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Add Member Email
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Match the exact email address they use to sign in via Cloudflare Access (Google SSO or
            Email OTP).
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="email"
              required
              placeholder="friend@example.com"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <input
              type="text"
              required
              maxLength={80}
              placeholder="Display name (e.g. Sam)"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={newUserHouseholdId}
              onChange={(e) => setNewUserHouseholdId(e.target.value)}
              className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Unassigned</option>
              {activeHouseholds.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={creatingUser || !newUserEmail.trim() || !newUserName.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <PlusIcon className="h-4 w-4" />
              <span>{creatingUser ? 'Adding...' : 'Add Member'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Households List */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UsersIcon className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Households
            </h2>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-teal-700"
            />
            <span>Show archived households</span>
          </label>
        </div>

        {loading && !data ? (
          <div className="space-y-3">
            <SkeletonBlock className="h-32 rounded-xl" />
            <SkeletonBlock className="h-32 rounded-xl" />
          </div>
        ) : households.length === 0 ? (
          <div className="rounded-xl border border-hairline bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-[#121820] dark:text-slate-400">
            No households found yet.
          </div>
        ) : (
          <div className="space-y-4">
            {households.map((h) => {
              const isOwnHousehold = currentUser?.householdId === h.id;
              const uploadPct =
                uploadQuotaBytes && uploadQuotaBytes > 0
                  ? Math.min(100, Math.round(((h.stats?.uploadTotalBytes || 0) / uploadQuotaBytes) * 100))
                  : 0;

              return (
                <div
                  key={h.id}
                  className={`rounded-xl border bg-white p-5 dark:bg-[#121820] ${
                    h.is_archived
                      ? 'border-slate-200/80 opacity-75 dark:border-slate-800/70'
                      : 'border-hairline dark:border-slate-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      {renamingId === h.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={renameValue}
                            maxLength={100}
                            onChange={(e) => setRenameValue(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={savingRename || !renameValue.trim()}
                            onClick={() => handleRenameSubmit(h.id)}
                            className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(null);
                              setRenameValue('');
                            }}
                            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            {h.name}
                          </h3>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                            {h.slug}
                          </span>
                          {isOwnHousehold && (
                            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                              Your sandbox
                            </span>
                          )}
                          {h.is_archived && (
                            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              Archived
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span>DB: {formatBytes((h.stats?.dbSizeBytes || 0) + (h.stats?.walSizeBytes || 0))}</span>
                        <span>
                          Uploads: {formatBytes(h.stats?.uploadTotalBytes || 0)}
                          {uploadQuotaBytes ? ` / ${formatBytes(uploadQuotaBytes)}` : ''} (
                          {h.stats?.uploadFileCount || 0}{' '}
                          {(h.stats?.uploadFileCount || 0) === 1 ? 'file' : 'files'})
                        </span>
                        <span>Last active: {formatLastSeen(h.lastActiveAt)}</span>
                      </div>
                    </div>

                    {!h.is_archived && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingId(h.id);
                            setRenameValue(h.name);
                          }}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Rename
                        </button>
                        {!isOwnHousehold && (
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(h)}
                            className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/50"
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {!h.is_archived && uploadQuotaBytes && (h.stats?.uploadTotalBytes || 0) > 0 && (
                    <div className="mt-3 max-w-xs">
                      <ProgressBar
                        percent={uploadPct}
                        heightClass="h-1.5"
                        tone={uploadPct >= 90 ? 'rose' : uploadPct >= 75 ? 'amber' : 'teal'}
                        label={`Upload quota ${uploadPct}% used`}
                      />
                    </div>
                  )}

                  {/* Members table */}
                  {!h.is_archived && (
                    <div className="mt-4 border-t border-hairline pt-3 dark:border-slate-800">
                      {h.members.length === 0 ? (
                        <p className="text-xs text-slate-500 italic dark:text-slate-400">
                          No members assigned yet — add an email above.
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {h.members.map((m) => {
                            const isSelf = currentUser?.id === m.id;
                            return (
                              <div
                                key={m.id}
                                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                                      {m.display_name}
                                    </span>
                                    <span className="text-slate-500 dark:text-slate-400">
                                      {m.email}
                                    </span>
                                    {m.is_admin && (
                                      <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-900 dark:bg-teal-950 dark:text-teal-300">
                                        Admin
                                      </span>
                                    )}
                                    {!m.is_active && (
                                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                                        Inactive
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-slate-400">
                                    Last seen: {formatLastSeen(m.last_seen_at)}
                                  </div>
                                </div>

                                {!isSelf && (
                                  <div className="flex flex-wrap items-center gap-2">
                                    <select
                                      aria-label={`Household for ${m.display_name}`}
                                      value={m.household_id || ''}
                                      onChange={(e) => handleReassignUser(m, e.target.value)}
                                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                                    >
                                      <option value="">Unassigned</option>
                                      {activeHouseholds.map((opt) => (
                                        <option key={opt.id} value={opt.id}>
                                          {opt.name}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleUserActive(m)}
                                      className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                                    >
                                      {m.is_active ? 'Deactivate' : 'Activate'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteUserTarget(m)}
                                      className="rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/50"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Unassigned Users */}
      {unassignedUsers.length > 0 && (
        <div className="rounded-xl border border-hairline bg-white p-5 dark:border-slate-800 dark:bg-[#121820]">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Unassigned Users
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Users without an active household cannot access any ledger until assigned.
          </p>
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
            {unassignedUsers.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {u.display_name}
                  </span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">{u.email}</span>
                  {!u.is_active && (
                    <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                      Inactive
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Assign household for ${u.display_name}`}
                    value=""
                    onChange={(e) => handleReassignUser(u, e.target.value)}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="">Assign household...</option>
                    {activeHouseholds.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleToggleUserActive(u)}
                    className="rounded-md border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {u.is_active ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteUserTarget(u)}
                    className="rounded-md border border-rose-200 px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-300 dark:hover:bg-rose-950/50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        busy={busyAction}
        title="Archive household?"
        confirmLabel="Archive household"
        tone="danger"
        message={
          archiveTarget
            ? `This closes "${archiveTarget.name}"'s database, moves its files safely to /data/archived on the server, and deactivates its members. Nothing is permanently deleted from disk.`
            : ''
        }
      />

      <ConfirmModal
        isOpen={Boolean(deleteUserTarget)}
        onClose={() => setDeleteUserTarget(null)}
        onConfirm={handleConfirmDeleteUser}
        busy={busyAction}
        title="Remove member?"
        confirmLabel="Remove member"
        tone="danger"
        message={
          deleteUserTarget
            ? `Remove ${deleteUserTarget.display_name} (${deleteUserTarget.email}) from the app registry? Remember to also remove them from your Cloudflare Access policy if you want to revoke edge access.`
            : ''
        }
      />
    </div>
  );
}
