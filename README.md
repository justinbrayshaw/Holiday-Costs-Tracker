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

* **Getting the code:** [Git](https://git-scm.com/downloads) *(or click **Code → Download ZIP** on GitHub and unzip it—no Git required)*.
* **For Option A (Local Node.js):** [Node.js](https://nodejs.org/) **20.12+** (LTS 20 or 22 recommended; includes `npm` and installs prebuilt SQLite binaries—no separate database server required).
* **For Option B (Docker Compose):** [Docker](https://docs.docker.com/get-docker/) with **Docker Compose** (e.g. **Docker Desktop** on Windows/macOS, or Docker Engine + Compose plugin on Linux/Raspberry Pi)—no Node.js installation required.

### Option A: Try the Demo Locally (Node.js — fastest)

```bash
git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
cd Holiday-Costs-Tracker
npm install
npm run seed:dev   # Creates ./data/holiday-tracker.db with synthetic demo data
npm run build      # Builds the React frontend into ./dist
npm start          # Starts the app on http://localhost:3001
```

Open **[http://localhost:3001](http://localhost:3001)** and sign in with the dev credentials:
* **Access ID:** `holiday-admin`
* **Passphrase:** `dev-password`

To start fresh with a **blank live database** (no demo rows):
```bash
cp .env.example .env      # On Windows CMD use: copy .env.example .env (then edit credentials)
npm run db:init-live
npm run build
npm start
```

### Option B: Run with Docker Compose (Recommended for Self-Hosting)

Works out of the box on **Docker Desktop (Windows/macOS)**, **Raspberry Pi (arm64)**, and **Linux VPS (amd64)**.

1. **Clone and create a persistent data folder:**
   ```bash
   git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
   cd Holiday-Costs-Tracker
   mkdir -p data
   ```
   *(On Linux / Raspberry Pi, set ownership for the container user: `sudo chown -R 1000:1000 data`)*

2. **Create your `.env` file:**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set:
   * `APP_USERNAME` — your chosen Access ID
   * `APP_PASSWORD` — your strong passphrase
   * `SESSION_SECRET` — a random 32+ character string (generate with `openssl rand -hex 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)
   * `COOKIE_SECURE=false` for local testing over `http://localhost:3001` *(switch to `COOKIE_SECURE=true` once served over HTTPS)*

3. **Build and start:**
   ```bash
   docker compose up -d --build
   ```
   Open **[http://localhost:3001](http://localhost:3001)** and sign in with the credentials from `.env`.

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
