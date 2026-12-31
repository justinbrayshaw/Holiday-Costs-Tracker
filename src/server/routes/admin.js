import express from 'express';
import {
  createHouseholdRecord,
  listHouseholds,
  listUsers,
  normalizeEmail,
} from '../db/registry.js';
import { requireAdmin } from '../middleware/cfAccessAuth.js';
import {
  HttpError,
  parsePositiveIntId,
  requireNonEmptyString,
} from '../utils/validation.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function requireEmail(raw, fieldName = 'Email') {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    throw new HttpError(400, `${fieldName} must be a valid email address`);
  }
  return email;
}

function serializeUserRow(u) {
  return {
    id: u.id,
    email: u.email,
    display_name: u.display_name,
    household_id: u.household_id,
    household_name: u.household_name ?? null,
    is_admin: Boolean(u.is_admin),
    is_active: Boolean(u.is_active),
    last_seen_at: u.last_seen_at ?? null,
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

/**
 * Creates the `/api/admin` router for managing multi-household users and households
 * (operational metadata & disk usage only — never exposes household financial data).
 */
export function createAdminRouter({
  registryDb,
  householdManager,
  uploadQuotaBytes = null,
}) {
  const router = express.Router();
  router.use(requireAdmin);

  router.get('/overview', (req, res) => {
    const includeArchived =
      req.query.includeArchived === '1' || req.query.includeArchived === 'true';
    const householdsRaw = listHouseholds(registryDb, { includeArchived });
    const usersRaw = listUsers(registryDb);

    const membersByHouseholdId = new Map();
    const unassignedUsers = [];

    for (const u of usersRaw) {
      const serialized = serializeUserRow(u);
      if (u.household_id != null && !u.household_is_archived) {
        if (!membersByHouseholdId.has(u.household_id)) {
          membersByHouseholdId.set(u.household_id, []);
        }
        membersByHouseholdId.get(u.household_id).push(serialized);
      } else {
        unassignedUsers.push(serialized);
      }
    }

    const households = householdsRaw.map((h) => {
      const members = membersByHouseholdId.get(h.id) || [];
      let lastActiveAt = null;
      for (const m of members) {
        if (m.last_seen_at && (!lastActiveAt || m.last_seen_at > lastActiveAt)) {
          lastActiveAt = m.last_seen_at;
        }
      }
      const stats = h.is_archived
        ? { dbSizeBytes: 0, walSizeBytes: 0, uploadFileCount: 0, uploadTotalBytes: 0 }
        : householdManager.getHouseholdDiskStats(h.slug);

      return {
        id: h.id,
        slug: h.slug,
        name: h.name,
        is_archived: Boolean(h.is_archived),
        archived_at: h.archived_at ?? null,
        created_at: h.created_at,
        updated_at: h.updated_at,
        members,
        lastActiveAt,
        stats,
      };
    });

    res.json({
      households,
      unassignedUsers,
      uploadQuotaBytes: uploadQuotaBytes && uploadQuotaBytes > 0 ? uploadQuotaBytes : null,
    });
  });

  router.post('/households', (req, res) => {
    const name = requireNonEmptyString(req.body?.name, 'Household name', 100);
    const household = createHouseholdRecord(registryDb, { name });
    householdManager.ensureHouseholdDb(household.slug);

    res.status(201).json({
      household: {
        ...household,
        is_archived: Boolean(household.is_archived),
      },
    });
  });

  router.put('/households/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id, 'household ID');
    const existing = registryDb.prepare('SELECT * FROM households WHERE id = ?').get(id);
    if (!existing || existing.is_archived) {
      throw new HttpError(404, 'Household not found');
    }

    const name = requireNonEmptyString(req.body?.name, 'Household name', 100);
    registryDb
      .prepare("UPDATE households SET name = ?, updated_at = datetime('now') WHERE id = ?")
      .run(name, id);

    const updated = registryDb.prepare('SELECT * FROM households WHERE id = ?').get(id);
    res.json({
      household: {
        ...updated,
        is_archived: Boolean(updated.is_archived),
      },
    });
  });

  router.delete('/households/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id, 'household ID');
    const existing = registryDb.prepare('SELECT * FROM households WHERE id = ?').get(id);
    if (!existing || existing.is_archived) {
      throw new HttpError(404, 'Household not found');
    }

    if (req.user.householdId === id) {
      throw new HttpError(400, 'You cannot archive your own active household');
    }

    const deactivateMembers = req.query.deactivateMembers !== 'false';
    const archivedPath = householdManager.archiveHouseholdDir(existing.slug);

    const tx = registryDb.transaction(() => {
      registryDb
        .prepare(
          "UPDATE households SET is_archived = 1, archived_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
        )
        .run(id);

      if (deactivateMembers) {
        registryDb
          .prepare(
            "UPDATE users SET household_id = NULL, is_active = CASE WHEN is_admin = 1 THEN is_active ELSE 0 END, updated_at = datetime('now') WHERE household_id = ?"
          )
          .run(id);
      } else {
        registryDb
          .prepare(
            "UPDATE users SET household_id = NULL, updated_at = datetime('now') WHERE household_id = ?"
          )
          .run(id);
      }
    });
    tx();

    res.json({
      archived: true,
      id,
      archivedFolderCreated: Boolean(archivedPath),
    });
  });

  router.post('/users', (req, res) => {
    const email = requireEmail(req.body?.email, 'Email');
    const displayName = requireNonEmptyString(req.body?.display_name, 'Display name', 80);

    let householdId = null;
    if (
      req.body?.household_id !== null &&
      req.body?.household_id !== undefined &&
      req.body?.household_id !== ''
    ) {
      householdId = parsePositiveIntId(req.body.household_id, 'household_id');
      const household = registryDb
        .prepare('SELECT id, is_archived FROM households WHERE id = ?')
        .get(householdId);
      if (!household || household.is_archived) {
        throw new HttpError(400, 'Selected household does not exist');
      }
    }

    try {
      const info = registryDb
        .prepare(`
          INSERT INTO users (email, display_name, household_id, is_admin, is_active)
          VALUES (?, ?, ?, 0, 1)
        `)
        .run(email, displayName, householdId);

      const created = registryDb
        .prepare(`
          SELECT u.*, h.name AS household_name
          FROM users u
          LEFT JOIN households h ON h.id = u.household_id
          WHERE u.id = ?
        `)
        .get(info.lastInsertRowid);

      res.status(201).json({ user: serializeUserRow(created) });
    } catch (err) {
      if (String(err.message).includes('UNIQUE constraint failed')) {
        throw new HttpError(409, `A user with email "${email}" already exists`);
      }
      throw err;
    }
  });

  router.put('/users/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id, 'user ID');
    const existing = registryDb.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!existing) {
      throw new HttpError(404, 'User not found');
    }

    const displayName =
      req.body?.display_name !== undefined
        ? requireNonEmptyString(req.body.display_name, 'Display name', 80)
        : existing.display_name;

    let householdId = existing.household_id;
    if (req.body?.household_id !== undefined) {
      if (req.body.household_id === null || req.body.household_id === '') {
        if (id === req.user.id) {
          throw new HttpError(400, 'You cannot remove yourself from your own household');
        }
        householdId = null;
      } else {
        householdId = parsePositiveIntId(req.body.household_id, 'household_id');
        const household = registryDb
          .prepare('SELECT id, is_archived FROM households WHERE id = ?')
          .get(householdId);
        if (!household || household.is_archived) {
          throw new HttpError(400, 'Selected household does not exist');
        }
      }
    }

    let isActive = existing.is_active;
    if (req.body?.is_active !== undefined) {
      isActive = req.body.is_active === true || req.body.is_active === 1 ? 1 : 0;
      if (id === req.user.id && isActive === 0) {
        throw new HttpError(400, 'You cannot deactivate your own admin account');
      }
    }

    registryDb
      .prepare(`
        UPDATE users
        SET display_name = ?, household_id = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(displayName, householdId, isActive, id);

    const updated = registryDb
      .prepare(`
        SELECT u.*, h.name AS household_name
        FROM users u
        LEFT JOIN households h ON h.id = u.household_id
        WHERE u.id = ?
      `)
      .get(id);

    res.json({ user: serializeUserRow(updated) });
  });

  router.delete('/users/:id', (req, res) => {
    const id = parsePositiveIntId(req.params.id, 'user ID');
    if (id === req.user.id) {
      throw new HttpError(400, 'You cannot delete your own admin account');
    }
    const info = registryDb.prepare('DELETE FROM users WHERE id = ?').run(id);
    if (info.changes === 0) {
      throw new HttpError(404, 'User not found');
    }
    res.json({ deleted: true, id });
  });

  return router;
}
