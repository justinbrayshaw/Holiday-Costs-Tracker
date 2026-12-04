# Holiday Costs & Savings Tracker

A lightweight, self-hosted personal web application for tracking holiday expenses, shared savings contributions, bank reconciliations, and **up to 5-year monthly balance projections**—built as a fast, reliable replacement for fragile personal finance spreadsheets.

Runs natively on **Windows, macOS, and Linux** (Node.js + SQLite) or as a hardened **Docker** container on a Raspberry Pi, home server, or VPS.

![Dashboard overview with KPI strip, 24-month balance trend, and holidays summary](docs/screenshots/dashboard.png)

---

## Why This Exists

Planning multiple trips over several years gets messy quickly in a spreadsheet—especially when deposits are paid on a credit card months before a balance is due, estimates change into final costs, non-holiday bills occasionally come out of the same savings pot, or you want to test *"can we still afford that autumn trip if we book it?"* without breaking formulas.

**Holiday Costs & Savings Tracker** keeps everything in a single local SQLite database with exact integer-pence arithmetic and deterministic month-by-month projections.

---

## Key Features

### Dashboard & 5-Year What-If Projections
* **At-a-glance KPI ledger:** Current month and next month projected balances, lowest projected headroom over the next 24 months, and committed paid vs. unpaid totals.
* **Interactive SVG balance charts:** Hover/touch crosshair inspection, low-balance warning threshold line, holiday start markers, and optional future AER interest preview.
* **What-If Planned Trips:** Toggle individual `Planned` holidays on or off to test affordability without editing saved data (`Paid` sunk costs always stay in the ledger; `Cancelled` trips exclude unpaid items).
* **What-If Savings Simulator:** Model a monthly savings change starting now, next month, or on a future month/year and immediately see the impact on your lowest projected balance.

![5-year savings projections with What-If Planned Holidays and interactive SVG chart](docs/screenshots/projections.png)

### Holidays, Expenses & Shared Pot Management
* **Master-detail ledger:** Filter across individual trips, multi-select buckets, or the **General / Non-Holiday** bucket, with category breakdowns, cost per night, target budgets, and spending insights.
* **Smart effective-date handling:** Unpaid expenses hit projections in their `Estimated Due Date` month; once marked `Paid`, projections automatically shift to `Date Paid` (ideal for early credit card payments).
* **Estimates vs. Reality:** Optional `Estimated Cost` sits side by side with actual `Cost` so you can track over/under-budget variance.
* **Productivity helpers:** Split Deposit + Balance creation, Repeat Annually, live ECB FX conversion, booking reference metadata, Clone Holiday, Quick-Add starter templates, bulk expense actions, and per-holiday file attachments (PDFs, images, and Range-streamed video).
* **Calendar exports:** 1-click Google Calendar links for holidays and unpaid due dates, plus RFC 5545 `.ics` calendar exports.

![Holidays and expenses workspace showing category breakdown and payment tracking](docs/screenshots/holidays-expenses.png)

### Bank Reconciliation, Self-Service & Backups
* **Manual bank reconciliation:** Enter your actual bank balance on a date and preview/post the exact adjustment needed to keep projections anchored to reality.
* **Customisable lists & activity log:** Edit expense categories and adjustment types in-app (no rebuilds), and review recent changes in the Activity slide-over drawer.
* **Portable backups & safe restore:** One-click `.db` (SQLite), `.json`, and `.csv` downloads, two-step JSON restore preview with passphrase verification and automatic pre-restore snapshot, plus a WAL-safe daily backup script (`scripts/pi-backup.sh`).
* **Responsive & PWA-ready:** Desktop sidebar layout with mobile bottom navigation, light/dark themes, and UK `DD/MM/YYYY` date inputs with exact GBP (`£`) integer-pence storage.

---

## Quick Start

Choose whichever option suits you best—both work on **Windows, macOS, and Linux**.

### Prerequisites

* **A terminal to run commands:**
  * **Windows:** Open **PowerShell** or **Windows Terminal** from the Start menu *(all `cp`, `mkdir`, and `npm` commands below work directly in PowerShell—you do not need Linux or WSL)*.
  * **macOS / Linux:** Open **Terminal**.
* **Getting the code:** Install [Git](https://git-scm.com/downloads), **or** skip Git completely by clicking the green **Code → Download ZIP** button at the top of this page and extracting the folder anywhere on your PC. *(If you use the ZIP, open the extracted folder, right-click empty space inside it, and pick **Open in Terminal** on Windows 11—or type `cd "C:\path\to\Holiday-Costs-Tracker"` in PowerShell—then skip the `git clone` and `cd` lines below.)*
* **For Option A (Local Node.js — simplest for a single PC):** Install [Node.js](https://nodejs.org/) **20.12+** (choose the **LTS** installer—version 20 or 22). This includes `npm` and installs SQLite automatically; no separate database server is required.
* **For Option B (Docker Compose — best for always-on hosting):** Install [Docker](https://docs.docker.com/get-docker/) with **Docker Compose** (e.g. **Docker Desktop** on Windows/macOS, or Docker Engine + Compose plugin on Linux/Raspberry Pi). No Node.js installation is needed.

### Option A: Try the Demo Locally (Node.js — fastest)

Open **PowerShell** (Windows) or **Terminal** (macOS/Linux) and run:

```bash
git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
cd Holiday-Costs-Tracker
npm install
npm run seed:dev   # Creates ./data/holiday-tracker.db with synthetic demo data
npm run build      # Builds the React frontend into ./dist
npm start          # Starts the app on http://localhost:3001
```

Leave that PowerShell/Terminal window open while using the app, then open **[http://localhost:3001](http://localhost:3001)** in your browser and sign in with the demo credentials:
* **Access ID:** `holiday-admin`
* **Passphrase:** `dev-password`

> **Stopping & starting later:** Press **`Ctrl + C`** in the PowerShell/Terminal window to stop the server. Next time you want to open the app, just open PowerShell/Terminal in the project folder and run `npm start` (you don't need to re-run `npm install` or `npm run build`).

To start fresh with your own **blank live database** (instead of the demo data):
1. Copy the template config file:
   ```bash
   cp .env.example .env
   ```
2. Open `.env` in **Notepad** (Windows) or **TextEdit** (macOS) and change `APP_USERNAME`, `APP_PASSWORD`, and `SESSION_SECRET` *(make sure your editor saves the file as `.env`, not `.env.txt`)*.
3. Initialise the empty database, build, and start:
   ```bash
   npm run db:init-live
   npm run build
   npm start
   ```

### Option B: Run with Docker Compose (Recommended for Self-Hosting)

Works out of the box on **Docker Desktop (Windows/macOS)**, **Raspberry Pi (arm64)**, and **Linux VPS (amd64)**.

1. **Download the code and create a persistent data folder** (in PowerShell / Terminal):
   ```bash
   git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
   cd Holiday-Costs-Tracker
   mkdir -p data
   ```
   *(On Windows PowerShell, `mkdir data` works too. On Linux / Raspberry Pi, set ownership for the container user: `sudo chown -R 1000:1000 data`.)*

2. **Create and edit your `.env` file:**
   ```bash
   cp .env.example .env
   ```
   Open `.env` in any text editor (e.g. Notepad on Windows or `nano .env` on Linux) and set:
   * `APP_USERNAME` — your chosen Access ID
   * `APP_PASSWORD` — your strong passphrase
   * `SESSION_SECRET` — a random 32+ character string (generate one in PowerShell/Terminal with `openssl rand -hex 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`, or paste a long random password from a password manager)
   * `COOKIE_SECURE=false` for local testing over `http://localhost:3001` *(switch to `COOKIE_SECURE=true` once served over HTTPS)*

3. **Build and start the container** *(make sure Docker Desktop is running first on Windows/macOS)*:
   ```bash
   docker compose up -d --build
   ```
   Open **[http://localhost:3001](http://localhost:3001)** and sign in with the credentials from `.env`. Because `-d` runs it in the background, you can safely close PowerShell/Terminal once it finishes starting.

> **Self-hosting note:** This app is designed to be self-hosted—you bring your own hosting, HTTPS termination, and access controls. See **[docs/self-hosting.md](./docs/self-hosting.md)** for full instructions covering Raspberry Pi, VPS, HTTPS reverse proxies / Cloudflare Tunnel, Tailscale, automated backups, and safe updates.

---

## Local Development & Testing

Run the Express API (with `--watch`) and Vite dev server (with hot reload) in two terminals:

```bash
# Terminal 1 — API server (http://localhost:3001)
npm run dev

# Terminal 2 — Vite dev client (http://localhost:5173, proxies /api to :3001)
npm run dev:client
```

Run the full unit and API integration test suite (Vitest + Supertest):

```bash
npm test
```

---

## Architecture & Security Highlights

* **Stack:** Node.js + Express + SQLite (`better-sqlite3`, WAL mode) backend; React 18 + Vite + Tailwind CSS v4 frontend; Vitest + Supertest test suite; zero-dependency custom SVG charts and icons.
* **Financial integrity:** All amounts are stored and calculated as integer GBP pence (avoiding floating-point drift), dates are stored in ISO `YYYY-MM-DD`, and every projection is deterministically derived from the anchor balance, contribution schedule, adjustments, and expenses.
* **Security hardening:**
  * Two-part Access ID + bcrypt passphrase authentication with bounded per-IP login rate limiting (`429`) and HTTP-only signed session cookies.
  * Strict Content Security Policy (`default-src 'self'`, no inline scripts), `Cache-Control: no-store` on all `/api/*` responses, and `noindex` / `robots.txt` headers.
  * Hardened Docker runtime: multi-stage image, non-root user, `read_only: true` root filesystem, `cap_drop: ALL`, `no-new-privileges`, loopback-only `127.0.0.1` port binding, and production `SESSION_SECRET` validation.
  * Magic-byte file validation on uploaded holiday attachments and atomic SQLite transactions on batch/bulk operations and restores.
* **CI:** GitHub Actions runs build, Vitest/Supertest suite, `npm audit`, and multi-architecture (`linux/amd64`, `linux/arm64`) Docker build verification on every push.

---

## Licence

Released under the [MIT License](./LICENSE).
