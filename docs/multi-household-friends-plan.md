# Multi-Household Friends Instance — Architecture & Implementation Plan

> **Status:** Implemented (Phases A–D complete). Reference design doc linked from [`GEMINI.md`](../GEMINI.md).
> **Goal:** Run a **second, completely isolated instance** of Holiday Costs & Savings Tracker for invited friends and couples—from the **exact same codebase and Docker image**—with **zero breaking changes** and **zero schema migrations** to the existing private family instance.

---

## 1. Key Architectural Decisions

| Area | Decision | Why |
| :--- | :--- | :--- |
| **Operating Mode** | Dual mode via `AUTH_MODE` env var: `passphrase` (default, single-ledger private instance) vs. `cloudflare` (multi-household friends instance) | Keeps the existing private instance 100% untouched (`.env`, DB, login flow, backups) while sharing one codebase. |
| **Data Isolation** | **Separate SQLite DB per household** + tiny `/data/households.db` registry | Structurally prevents cross-household data leaks (IDOR), requires **zero migrations** on the private DB, keeps existing projections/backups/restores/uploads working per household, and makes household portability trivial. |
| **Authentication (Friends)** | **Cloudflare Access JWT as sole login** (`Cf-Access-Jwt-Assertion` verified via `jose` against team JWKS + `aud`) | Single point of entry (no double login), uninvited traffic blocked at Cloudflare's edge, supports Google SSO + Email OTP, 1-month sessions, no password DB to maintain. |
| **User-to-Household Mapping** | **1 household per user** (`users.household_id` / 1-to-many) | Couples (2 emails → 1 household) share a ledger; solo friends (1 email → 1 household) get a private ledger; zero household-switcher UI needed. |
| **Admin Workflow** | **In-app Admin tab** (strictly gated on `req.user.isAdmin`) + CLI fallback (`cli-households.js`) + `ADMIN_EMAIL` first-boot bootstrap | Manage households and member emails from the browser without SSHing into the Pi; admin also gets a personal sandbox household; Admin UI shows operational/storage metadata only (no financial figures). |
| **File Uploads (Friends)** | **PDFs & images enabled**, **videos disabled** (`ALLOW_VIDEO_UPLOADS=false`), **100 MB per-household quota** (`HOUSEHOLD_UPLOAD_QUOTA_MB=100`) | Keeps booking confirmations & screenshots useful while protecting Pi disk space and backup sizes; private instance stays uncapped with videos enabled. |
| **Settings & Backups (Friends)** | **JSON, CSV & `.ics` exports** + **Guarded JSON Restore** (confirmed by typing `"RESTORE"` instead of a passphrase); hide raw `.db` download, credential rotation & host-level backup internals from non-admins | Self-service backup/restore without exposing binary SQLite internals or server-wide details to friends. |
| **First-Run Onboarding** | Clean empty ledger + lightweight, dismissible **"Getting started"** checklist on the Dashboard | Guides new households through setting opening balance/date, monthly savings rule, and first holiday without cluttering returning users. |
| **Recent Activity** | Unchanged (no per-person attribution column for now) | Avoids any ledger schema changes on the existing tables. |
| **Deployment Topology** | **Separate Docker Compose stack** (`docker-compose.friends.yml` + `.env.friends` + isolated volume & network) built from the same repo/image | Full runtime, volume, and network isolation; lets you test or restart the friends instance independently of the private instance. |

---

## 2. Dependency Order: Cloudflare Access Setup vs. App Implementation

This plan builds on the Cloudflare Access reference architecture (`preview-app-auth-cloudflare-access.md` in the Projects Portal docs). Here is what needs to happen separately vs. inside this repo, and in what order:

```mermaid
flowchart LR
    A["App Code Phases 1–4\n(Holiday Costs Tracker repo)\nTestable locally with DEV_USER_EMAIL"] --> C["Production Launch\n(docker-compose.friends.yml)"]
    B["One-Time Infra Setup\n(Cloudflare Zero Trust + Tunnel +\noptional Preview Portal card)"] --> C
```

### What Does **NOT** Need to Be Done First (Can Build & Test Locally First)
- You do **not** need Cloudflare Access configured before implementing and testing the app changes in this repo.
- In local development (`NODE_ENV !== 'production'`), `AUTH_MODE=cloudflare` supports `DEV_USER_EMAIL` so you can switch freely between Admin, Couple A, Couple B, and Single User C without Cloudflare, and Vitest/Supertest tests verify JWT signature/issuer/audience/expiry handling with local test keys.
- Parts 4 & 5 of the Cloudflare Access reference guide (the Express `jose` JWT middleware and multi-household isolation) are **implemented directly inside this repo** (with the DB-per-household design replacing the single-DB `household_id` schema sketch).

### What **MUST** Be Set Up Separately Before Production Launch
Before starting the friends container in `NODE_ENV=production`, complete these separate infrastructure steps (Parts 1–3 & Part 6 of the Cloudflare Access reference guide):
1. **Cloudflare Zero Trust — Login Methods**: Confirm **One-Time PIN** is enabled; optionally add **Google** OAuth so Gmail users get one-click sign-in while non-Google friends use Email OTP.
2. **Cloudflare Tunnel — Public Hostname**: Add the dedicated friends subdomain (e.g., `holiday-friends.example.com`) pointing to `http://127.0.0.1:3300` (an unused loopback port distinct from the private instance's `3001`).
3. **Cloudflare Access — Dedicated Self-Hosted Application**: Create a **completely separate** Access application (never share policies with the private family app):
   - Session duration: `1 month`, `HttpOnly` + `SameSite=Lax`.
   - Allow policy (`Invited Friends`): your admin email + each invited friend's email.
   - Copy the resulting **`Team Domain`** (`CF_ACCESS_TEAM_DOMAIN`) and **`Application Audience (AUD) Tag`** (`CF_ACCESS_AUD`) into `.env.friends`. *(The container will intentionally refuse to boot in production if either is missing.)*
4. **Projects Portal (Optional, separate repo)**: If you want the friends instance listed on your preview portal with live health checks, add its card only to the preview portal config (never the private portal config), set `PORTAL_URL` in `.env.friends`, and attach the friends container to the preview health Docker network.

---

## 3. On-Disk Storage Layout & Schemas

### Private Instance (`AUTH_MODE=passphrase` — Unchanged)
```text
/data/
├── holiday-tracker.db         # Existing SQLite ledger DB (zero migrations)
├── uploads/holidays/<id>/...  # Existing attachments
└── backups/                   # Daily WAL-safe snapshots & pre-restore snapshots
```

### Friends Instance (`AUTH_MODE=cloudflare`)
```text
/data/
├── households.db                         # Registry DB (households + users only)
├── households/
│   ├── <slug>/
│   │   ├── tracker.db                    # Standard Holiday Costs Tracker ledger DB (migrations 001–004)
│   │   ├── uploads/holidays/<id>/...     # Household-scoped attachments (PDFs/images)
│   │   └── backups/                      # Household-scoped pre-restore snapshots
│   └── ...
├── archived/
│   └── <slug>-<timestamp>/               # Soft-archived household folders on Admin delete
└── backups/
    └── YYYY-MM-DD/                       # Daily WAL-safe backups (households.db + all active tracker.db files)
        ├── households.db
        └── <slug>.db
```

### Registry Database Schema (`households.db`)
Lives in a dedicated migration/init module (`src/server/db/registry.js`)—completely separate from the ledger migrations in `src/server/db/migrations/`:

```sql
CREATE TABLE IF NOT EXISTS households (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,         -- URL/filesystem-safe immutable folder key (e.g. "h-a1b2c3d4")
  name        TEXT NOT NULL,                -- Display name (e.g. "Couple A", "Alex", "Admin Sandbox")
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
  archived_at TEXT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  email        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  household_id INTEGER NULL REFERENCES households(id) ON DELETE SET NULL,
  is_admin     INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  last_seen_at TEXT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_household_id ON users(household_id);
```

**Design notes:**
- **Immutable folder `slug`**: Use an opaque slug (e.g. `hh-<8-hex-chars>`) for the directory name on disk rather than the editable display `name`. Renaming `"Couple A"` to `"Sam & Alex"` only updates `households.name`—no directory renames, no open SQLite file-handle churn, and no path-traversal edge cases.
- **Unusable placeholder credentials inside household `tracker.db`**: Because `001_initial_schema.sql` enforces `password_hash TEXT NOT NULL` on `app_settings`, new household DBs initialized in `cloudflare` mode store `username = 'cloudflare-managed'` and a random unmatchable marker/hash (never a documented default password).

---

## 4. Environment Variables

### Existing Variables (Private Mode — Default, Unchanged)
- `AUTH_MODE=passphrase` *(default when omitted)*
- `PORT=3001`, `DB_PATH=/data/holiday-tracker.db`, `APP_USERNAME`, `APP_PASSWORD`, `SESSION_SECRET`, `COOKIE_SECURE`, `PORTAL_URL`, `RCLONE_REMOTE`

### New Variables (Friends Mode & Guardrails)
| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `AUTH_MODE` | `passphrase` | `passphrase` (single-ledger) or `cloudflare` (multi-household JWT). Reject invalid values at boot. |
| `DATA_DIR` | `/data` (or dirname of `DB_PATH`) | Root directory holding `households.db`, `households/`, `archived/`, `backups/` in `cloudflare` mode. |
| `CF_ACCESS_TEAM_DOMAIN` | *(required in prod cloudflare mode)* | e.g. `https://<team-name>.cloudflareaccess.com` (trailing slash normalized). |
| `CF_ACCESS_AUD` | *(required in prod cloudflare mode)* | Application Audience (AUD) tag from the dedicated Cloudflare Access app. |
| `ADMIN_EMAIL` | *(required on fresh cloudflare boot)* | Bootstraps initial admin user + sandbox household in `households.db` if no admin exists yet. |
| `ADMIN_NAME` | `Admin` | Display name for the bootstrapped admin user. |
| `ADMIN_SANDBOX_HOUSEHOLD_NAME` | `Admin Sandbox` | Display name for the bootstrapped admin's sandbox household. |
| `ALLOW_VIDEO_UPLOADS` | `true` (`passphrase`) / `false` (`cloudflare`) | Enables or disables video uploads (MP4/WebM/MOV). PDFs and images remain enabled. |
| `HOUSEHOLD_UPLOAD_QUOTA_MB` | `0` (unlimited in `passphrase`) / `100` (`cloudflare`) | Max cumulative uploaded bytes per household (`0` = unlimited). |
| `DEV_USER_EMAIL` | *(unset)* | Local dev convenience to simulate a Cloudflare Access user email. **Strictly ignored when `NODE_ENV=production`.** |

**Fail-closed boot rules in `NODE_ENV=production`:**
- When `AUTH_MODE=passphrase`: existing rules stay unchanged (`SESSION_SECRET` ≥ 32 chars, strong `APP_PASSWORD` on fresh DB).
- When `AUTH_MODE=cloudflare`: require `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` (throw fatal error if missing); do **not** require `SESSION_SECRET` or `APP_PASSWORD`; ignore `DEV_USER_EMAIL`.

---

## 5. API Contract Changes

### 5.1 Session & Feature Discovery (`GET /api/auth/session`)
Returns backwards-compatible fields plus mode/user/feature metadata:

```json
{
  "authenticated": true,
  "authMode": "cloudflare",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "displayName": "Alex",
    "isAdmin": false,
    "householdId": 2,
    "householdName": "Sam & Alex"
  },
  "features": {
    "allowVideoUploads": false,
    "uploadQuotaBytes": 104857600,
    "canDownloadDb": false,
    "canManageCredentials": false,
    "restoreConfirmationMode": "typed"
  }
}
```

- In `passphrase` mode: `authMode: "passphrase"`, `user: null`, `features: { allowVideoUploads: true, uploadQuotaBytes: null, canDownloadDb: true, canManageCredentials: true, restoreConfirmationMode: "passphrase" }`.
- In `cloudflare` mode when the JWT is valid at Cloudflare's edge but the user is **not in `users`**, **`is_active = 0`**, or **has no active `household_id`**: return HTTP `200` on `/api/auth/session` with `{ authenticated: false, authMode: "cloudflare", accessDenied: true, reason: "not_assigned" | "inactive" }` (and `403` on all other `/api/*` routes) so the frontend renders a clean instructions screen instead of looping reloads.

### 5.2 Existing Route Adjustments
- **Request-scoped DB & uploads**: All existing routers (`projections`, `holidays`, `holidayFiles`, `expenses`, `contributions`, `adjustments`, `settings`, `backups`, `activity`) resolve `const db = req.db` and `const uploadsDir = req.uploadsDir` per request (falling back to constructor args if ever invoked directly in unit tests).
- **`POST /api/holidays/:id/files`** ([holidayFiles.js](file:///c:/Users/justi/Projects/Holiday%20Costs%20Tracker/src/server/routes/holidayFiles.js)):
  - If `!allowVideoUploads` and uploaded extension/magic bytes resolve to `kind === 'video'`, reject with `400` (`"Video uploads are disabled on this instance"`).
  - Before accepting/committing the file, check `currentUsedBytes - supersededBytes + sizeBytes <= uploadQuotaBytes` (if quota > 0), rejecting with `413` (`"Upload exceeds your household's 100 MB storage quota"`).
- **`GET /api/backups/database`**: In `cloudflare` mode, reject non-admins with `403` (admins and `passphrase` mode keep access).
- **`POST /api/backups/restore`**:
  - In `passphrase` mode: verify `current_password` via bcrypt (unchanged).
  - In `cloudflare` mode: verify `confirm === true` and `confirm_text === 'RESTORE'` (case-sensitive or trimmed uppercase match); snapshot that household's `tracker.db` into its own `backups/` dir; restore strictly into `req.db`.
- **`PUT /api/settings/password` & `PUT /api/settings/credentials`**: Return `404` or `400` in `cloudflare` mode (credentials managed by Cloudflare Access).
- **`GET /api/settings/status`**:
  - In `cloudflare` mode for non-admins: omit `dbSizeBytes`, `walSizeBytes`, `schemaVersion`, `migrationsApplied`, and `latestBackup`; return household `counts`, `uploads` (`fileCount`, `totalSizeBytes`, `quotaBytes`), and `lastReconciledDate`.

### 5.3 New Admin API (`/api/admin/*`, `cloudflare` mode + `req.user.isAdmin` only)
All endpoints require `requireAuth` + `requireAdmin` (return `403` for non-admins, `404` when `AUTH_MODE !== 'cloudflare'`):

| Method & Path | Purpose |
| :--- | :--- |
| `GET /api/admin/overview` | List all active (and optionally archived) households with member list, DB file size, uploads byte count vs. quota, and most recent `last_seen_at` among members. **No financial data.** |
| `POST /api/admin/households` | Create a new household (`{ name }`), generate slug, initialize & migrate its `tracker.db`. |
| `PUT /api/admin/households/:id` | Rename a household (`{ name }`). |
| `DELETE /api/admin/households/:id` | Archive a household (prevent archiving the admin's own active household): close DB handle, move `/data/households/<slug>` → `/data/archived/<slug>-<timestamp>`, set `is_archived = 1`, unlink/deactivate members as requested. |
| `POST /api/admin/users` | Invite/add a user email (`{ email, display_name, household_id }`). Normalizes email to lowercase. |
| `PUT /api/admin/users/:id` | Update `display_name`, reassign `household_id`, or toggle `is_active` (prevent deactivating or demoting yourself). |
| `DELETE /api/admin/users/:id` | Permanently remove an unassigned/inactive user row (prevent deleting yourself). |

---

## 6. Phased Implementation Plan

Every phase is independently testable with `npm test` (Vitest + Supertest) and preserves full backwards compatibility for `AUTH_MODE=passphrase`.

### Phase A — Request-Scoped DB Plumbing & `HouseholdDbManager` (Zero Behavior Change in Passphrase Mode)
1. Refactor `src/server/routes/*.js` (`projections`, `holidays`, `holidayFiles`, `expenses`, `contributions`, `adjustments`, `settings`, `backups`, `activity`) to use `req.db` and `req.uploadsDir` via helper getters (`const db = req.db`).
2. Add a pass-through context middleware in `src/server/app.js` for `passphrase` mode that attaches `req.db = db` and `req.uploadsDir = resolvedUploadsDir`.
3. Create `src/server/db/registry.js` (`openRegistryDatabase`, schema init, admin bootstrap, CRUD queries for households & users).
4. Create `src/server/db/householdManager.js` (`HouseholdDbManager`: lazy-open + cache `better-sqlite3` handles by slug, run `runMigrations(db)` on open, initialize fresh `app_settings` with anchor date = today & £0 balance, `closeHousehold(slug)`, `archiveHouseholdDir(slug)`, `closeAll()` on graceful shutdown).
5. **Verify**: Existing full Vitest + Supertest suite passes 100% unchanged in `passphrase` mode; add unit tests for `registry.js` and `householdManager.js`.

### Phase B — Cloudflare Access Auth Middleware, Upload Guardrails & Admin API
1. Install `jose` (`npm install jose`).
2. Create `src/server/middleware/cfAccessAuth.js`:
   - Extract token from `Cf-Access-Jwt-Assertion` (fallback `CF_Authorization` cookie).
   - Verify signature, `iss`, `exp`, and `aud` against `${CF_ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` via `createRemoteJWKSet` + `jwtVerify` (accept injectable verifier in `createApp` for fast offline Supertest tests).
   - In non-production with `DEV_USER_EMAIL`, bypass JWT verification and resolve that normalized email.
   - Look up user + active household in `households.db`, update `last_seen_at` (throttled, e.g. once per 5 min in memory to avoid write churn on every GET), attach `req.user`, `req.db`, and `req.uploadsDir`.
3. Wire dual-mode startup in `src/server/index.js` and `src/server/app.js` (`AUTH_MODE=passphrase | cloudflare`, fail-closed production checks, conditional `/api/auth` & `/api/admin` routers).
4. Implement upload guardrails (`ALLOW_VIDEO_UPLOADS`, `HOUSEHOLD_UPLOAD_QUOTA_MB`) in `holidayFiles.js`, non-admin `.db` restriction + typed `"RESTORE"` confirmation in `backups.js`, and scoped `/api/settings/status` in `settings.js`.
5. Implement `src/server/routes/admin.js` (`/api/admin/*`) and CLI helpers:
   - `src/server/db/cli-households.js` (list/add/deactivate users & households via SSH fallback).
   - `src/server/db/cli-set-credentials.js` (handy one-liner for setting Access ID + passphrase if a household ever takes their raw `tracker.db` to self-host in `passphrase` mode).
6. **Verify**: Comprehensive Supertest suite covering:
   - Missing JWT → `401`, wrong `aud` → `401`, expired JWT → `401`.
   - Valid JWT for unknown or inactive user → `403`.
   - Strict isolation: Couple A cannot read/edit/delete Couple B's holidays, expenses, files, settings, or backups (returns `404` / only own data).
   - Couple A User 1 & User 2 share the exact same DB seamlessly.
   - Video upload blocked when `ALLOW_VIDEO_UPLOADS=false`; quota enforced with `413`.
   - Non-admin blocked from `/api/admin/*` and `/api/backups/database` (`403`).
   - Typed `"RESTORE"` works in `cloudflare` mode and only touches caller's household DB.

### Phase C — Frontend Updates (Cloudflare Session UX, Admin Tab, Onboarding & Guardrails)
1. **`src/client/utils/api.js` & `src/client/App.jsx`**:
   - Store `sessionInfo` (`authMode`, `user`, `features`) from `GET /api/auth/session`.
   - In `cloudflare` mode:
     - Never render `LoginPage`; handle `accessDenied` (`not_assigned` / `inactive`) with a clean contact-admin screen; handle `401` / `AccessSessionExpiredError` / `opaqueredirect` with a reload prompt.
     - Sign Out redirects to `/cdn-cgi/access/logout`.
     - Namespace `localStorage` key `hct_planned_ids` by `user.householdId`.
     - Display `user.householdName` under `"Holiday Ledger"` in the sidebar and show signed-in `user.displayName`.
     - Add an **Admin** nav item in the sidebar/mobile nav only when `user?.isAdmin` is true (keep `useHashRoute.js` supporting `#/admin`).
2. **`src/client/pages/AdminPage.jsx`**:
   - Clean Private-Ledger-styled admin view for creating/renaming/archiving households, adding/moving/deactivating member emails, and viewing per-household member lists, DB size, upload quota usage, and last active time.
   - Include a reminder note alongside the Add Member form: *"Remember to also add/remove this email in your Cloudflare Access `Invited Friends` policy."*
3. **First-Run Onboarding Checklist (`src/client/pages/DashboardPage.jsx`)**:
   - Show a compact, dismissible **"Getting started"** card when a household has no holidays, no savings rules, and starting balance = £0 (links directly to opening Settings anchor, adding a Monthly Saving rule, and adding a first Holiday). Auto-hides once steps are complete or dismissed in `localStorage`.
4. **Settings & Upload UI Guardrails (`SettingsPage.jsx`, `RestoreBackupModal.jsx`, `HolidayFileUploadModal.jsx`)**:
   - Hide Access ID / passphrase rotation card when `!features.canManageCredentials`.
   - Hide raw `.db` backup button when `!features.canDownloadDb`.
   - Show household storage quota usage bar (`X MB / 100 MB`) in Settings when `features.uploadQuotaBytes` is set; hide host DB/WAL/schema/latest-backup details for non-admins in `cloudflare` mode.
   - In `RestoreBackupModal.jsx`, switch the confirmation input between passphrase (`passphrase` mode) and typing `RESTORE` (`cloudflare` mode).
   - In `HolidayFileUploadModal.jsx`, omit video file extensions/copy when `!features.allowVideoUploads`.
5. **Verify**: `npm run build`, lint/format check, and manual local walkthrough testing `AUTH_MODE=passphrase` (regression check) and `AUTH_MODE=cloudflare` with `DEV_USER_EMAIL` across Admin, Couple A (2 emails), Couple B, and an unassigned email.

### Phase D — Multi-Household Backups, Docker Stack & Deployment Docs
1. **Extend `src/server/db/cli-backup.js` & `scripts/pi-backup.sh`**:
   - When `AUTH_MODE=cloudflare`, run WAL-safe `db.backup(...)` for `households.db` and every active household's `tracker.db` into `/data/backups/YYYY-MM-DD/` (verifying the `SQLite format 3` header on every output file) and prune dated folders older than `BACKUP_RETENTION_DAYS`.
   - Update `scripts/pi-backup.sh` so it supports `ENV_FILE` / `CONTAINER_NAME` / `BACKUP_HOST_DIR` overrides and syncs either single-file `.db` backups or dated multi-household backup folders via `rclone`.
2. **Add `docker-compose.friends.yml` & `.env.friends.example`**:
   - Separate container name (`holiday-costs-tracker-friends`), loopback port `127.0.0.1:3300:3300`, volume `./data-friends:/data`, `read_only: true`, `cap_drop: ALL`, `no-new-privileges:true`, separate Docker network.
3. **Update docs**: Add a "Multi-Household Friends Mode" section to `docs/self-hosting.md` and update `GEMINI.md` once shipped.

---

## 7. Household Exit & Self-Hosting Portability

If any friend or couple later decides to run their own private instance on a laptop, Raspberry Pi, or VPS:

1. **Self-service path (Ledger data — zero effort from admin):**
   - Friend exports their data via **Settings → Export JSON** on the friends instance.
   - Friend boots their own instance in default `AUTH_MODE=passphrase`, logs in with their own credentials, and runs **Settings → Restore from JSON backup**.
   - All settings (anchor balance/date, AER, custom categories & adjustment types), holidays, expenses, savings rules, and adjustments transfer intact while keeping their new login credentials.
2. **Full lift-and-shift path (Ledger + uploaded PDFs/images):**
   - Admin runs a WAL-safe snapshot of `/data/households/<slug>/tracker.db`, zips it alongside `/data/households/<slug>/uploads/`, and sends it to the friend.
   - Friend places `tracker.db` at `/data/holiday-tracker.db` and `uploads/` at `/data/uploads/`, then runs `node src/server/db/cli-set-credentials.js` once to set their own Access ID and passphrase.

---

## 8. Pre-Launch Verification Checklist (Friends Instance)

- [ ] Private instance (`AUTH_MODE=passphrase`) boots with its existing `.env` and untouched `/data/holiday-tracker.db` with zero regressions.
- [ ] Friends container refuses to start in `NODE_ENV=production` if `CF_ACCESS_TEAM_DOMAIN` or `CF_ACCESS_AUD` is missing.
- [ ] `DEV_USER_EMAIL` is completely ignored in `NODE_ENV=production`.
- [ ] Direct request to `http://127.0.0.1:3300/api/holidays` without `Cf-Access-Jwt-Assertion` returns `401`.
- [ ] Valid Cloudflare JWT from a *different* Cloudflare Access app (wrong `aud`) is rejected with `401`.
- [ ] Uninvited / deactivated email sees the clean access-denied screen and receives `403` on all `/api/*` routes.
- [ ] Couple A (both emails) see the same shared holidays/expenses; Couple B sees completely separate data; cross-household ID probing returns `404`.
- [ ] Video upload on friends instance is rejected (`400`); PDF/image uploads succeed and enforce the 100 MB household quota (`413`).
- [ ] Friends can export JSON/CSV/`.ics` and restore JSON with typed `"RESTORE"` confirmation; raw `.db` download and `/api/admin/*` return `403` for non-admins.
- [ ] Sign Out clears the Cloudflare Access session via `/cdn-cgi/access/logout`.
- [ ] Daily backup script produces verified WAL-safe snapshots of `households.db` + every active household `tracker.db`.
