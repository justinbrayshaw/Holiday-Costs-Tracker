# Self-Hosting Guide (Docker, Raspberry Pi, VPS & Local)

Holiday Costs & Savings Tracker is designed to be lightweight and self-hosted on a **Raspberry Pi**, **Linux VPS**, **home server/NAS**, or locally on **Windows, macOS, or Linux**.

The container runs with a hardened runtime profile (`read_only: true`, `cap_drop: ALL`, `no-new-privileges`, `127.0.0.1` loopback port binding) and persists all state in a single `./data` folder (SQLite database + optional uploaded attachments).

---

## Prerequisites

* **A terminal:** On Windows, open **PowerShell** or **Windows Terminal** from the Start menu (commands like `cp`, `mkdir`, `npm`, and `docker compose` work directly in PowerShell—no WSL needed). On macOS/Linux, open **Terminal**.
* **Getting the code:** [Git](https://git-scm.com/downloads) *(or click **Code → Download ZIP** on GitHub, unzip it, and open PowerShell/Terminal inside the extracted folder)*.
* **For Option 1 (Docker Compose):** [Docker](https://docs.docker.com/get-docker/) + **Docker Compose** (**Docker Desktop** on Windows/macOS, or Docker Engine + Compose plugin on Linux/Raspberry Pi). No Node.js installation is needed on the host.
* **For Option 2 (Native Node.js):** [Node.js](https://nodejs.org/) **20.12+** (LTS 20 or 22 recommended; includes `npm` and prebuilt SQLite binaries—no separate database server required).

---

## Option 1: Docker Compose (Recommended)

### 1. Clone and prepare the data directory
```bash
git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
cd Holiday-Costs-Tracker
mkdir -p data
```

On Linux / Raspberry Pi, ensure `./data` is writable by the container's `node` user (UID `1000`):
```bash
sudo chown -R 1000:1000 data
```

### 2. Create `.env`
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Generate a strong session secret (at least 32 characters):
```bash
openssl rand -hex 32
```
*(On Windows PowerShell without `openssl`, you can run: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)*

Edit `.env` and set your credentials:
```env
PORT=3001
NODE_ENV=production
DB_PATH=/data/holiday-tracker.db
APP_USERNAME=choose-an-access-id
APP_PASSWORD=choose-a-strong-passphrase
SESSION_SECRET=paste-your-64-char-hex-secret-here

# Use false for local http://localhost:3001; use true behind HTTPS
COOKIE_SECURE=false
```

> **Important (`COOKIE_SECURE`):** Browsers reject `Secure` cookies over plain `http://`. Keep `COOKIE_SECURE=false` when testing locally at `http://localhost:3001`, and set `COOKIE_SECURE=true` once you put the app behind HTTPS (Caddy, Nginx, Traefik, or Cloudflare Tunnel).

### 3. Build and start
```bash
docker compose up -d --build
```

Verify the container is healthy:
```bash
curl http://127.0.0.1:3001/api/health
# Expected: {"status":"ok"}
```

Open `http://localhost:3001` and sign in with the `APP_USERNAME` and `APP_PASSWORD` you set in `.env`.

### 4. Initial in-app setup
1. Open **Settings** and enter your **Starting Balance (£)** and **Anchor Date** (`DD/MM/YYYY`), plus an optional **Low Balance Warning (£)** threshold.
2. Open **Savings & Adjustments** and add your monthly savings contribution rule(s).
3. Open **Holidays & Expenses** to add your trips and upcoming/paid expenses.

---

## Option 2: Native Node.js (Windows, macOS, or Linux)

Requires **Node.js 20.12+** (LTS 20 or 22 recommended — `better-sqlite3` installs prebuilt binaries automatically).

```bash
git clone https://github.com/justinbrayshaw/Holiday-Costs-Tracker.git
cd Holiday-Costs-Tracker
npm install
```

* **Try it with synthetic demo data:**
  ```bash
  npm run seed:dev
  npm run build
  npm start
  ```
  Open `http://localhost:3001` (dev Access ID: `holiday-admin`, passphrase: `dev-password`).

* **Start with a blank live database:**
  ```bash
  cp .env.example .env   # Edit APP_USERNAME, APP_PASSWORD, SESSION_SECRET
  npm run db:init-live
  npm run build
  npm start
  ```

---

## Exposing Safely Over HTTPS (Remote / Mobile / Multi-User Access)

By default, `docker-compose.yml` binds strictly to `127.0.0.1:3001:3001` so the container is never accidentally exposed on your LAN or public IP.

To access the app remotely from phones or a second household device, place an HTTPS proxy or private tunnel in front of `http://127.0.0.1:3001` and set `COOKIE_SECURE=true` in `.env`:

* **Cloudflare Tunnel (`cloudflared`) + Cloudflare Access:** No router port-forwarding required; free automatic HTTPS and optional email One-Time PIN gate in front of your app login. Route `https://holidays.yourdomain.com` → `http://127.0.0.1:3001`.
* **Tailscale / WireGuard:** Private mesh VPN to your home PC, Pi, or NAS with no public internet exposure at all.
* **Caddy or Nginx on a VPS:** Reverse-proxy `https://holidays.yourdomain.com` to `http://127.0.0.1:3001` with automatic Let's Encrypt TLS.

### Custom Docker Overrides (Networks, Ports, Timezone)
To attach additional Docker networks or change `TZ` without modifying tracked files, create a gitignored `docker-compose.override.yml` alongside `docker-compose.yml` (or point `COMPOSE_FILE` in `.env` at an external override file).

---

## Backups & Restores

* **In-app downloads (any OS):** Go to **Settings → Backups** to download a full SQLite `.db` snapshot, portable `.json` export, or `.csv` spreadsheets—or preview and restore a `.json` backup with passphrase verification (an automatic pre-restore `.db` snapshot is saved first).
* **Automated daily backups (Linux / Pi / VPS):** `scripts/pi-backup.sh` runs a WAL-safe SQLite snapshot inside the running container (no host `sqlite3` required), prunes backups older than 30 days, and optionally syncs off-host via `rclone` when `RCLONE_REMOTE` is configured in `.env`.
  ```bash
  # Test manually
  bash scripts/pi-backup.sh

  # Example daily cron at 03:15 AM
  15 3 * * * root bash /path/to/Holiday-Costs-Tracker/scripts/pi-backup.sh >> /var/log/holiday-tracker-backup.log 2>&1
  ```

---

## Updating Safely

Your live database and uploaded attachments stay outside the container in `./data`.

```bash
git pull origin main
docker compose up -d --build
```

Schema migrations run automatically on startup. Taking a quick `.db` backup from **Settings** beforehand is always recommended.

---

## Multi-Household Friends Mode (`AUTH_MODE=cloudflare`)

To run a second, completely isolated multi-household instance for invited friends and couples behind Cloudflare Access (each household isolated in its own SQLite database under `./data-friends/households/<slug>/`):

1. **Configure Cloudflare Zero Trust first (one-time):**
   - Enable Email One-Time PIN (and optionally Google SSO) under **Settings → Authentication → Login methods**.
   - Add a Cloudflare Tunnel Public Hostname pointing to `http://127.0.0.1:3300`.
   - Create a dedicated Self-Hosted Cloudflare Access application (separate from any private family app), add your admin email and invited friends' emails to its **Allow** policy, and note the **Team Domain** and **AUD Tag**.
2. **Prepare the isolated data directory & `.env.friends`:**
   ```bash
   mkdir -p data-friends
   sudo chown -R 1000:1000 data-friends
   cp .env.friends.example .env.friends
   # Edit .env.friends with CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, and ADMIN_EMAIL
   ```
3. **Build and launch independently of the private instance:**
   ```bash
   docker compose -p holiday-tracker-friends -f docker-compose.friends.yml up -d --build
   ```
4. **Daily backups for the friends instance:**
   ```bash
   ENV_FILE=.env.friends \
   CONTAINER_NAME=holiday-costs-tracker-friends \
   BACKUP_HOST_DIR=./data-friends/backups \
   bash scripts/pi-backup.sh
   ```
5. **CLI helpers (optional SSH fallback):**
   - Manage households/users: `docker exec holiday-costs-tracker-friends npm run households -- list`
   - Reset credentials on an exported household `tracker.db` when migrating to standalone `passphrase` mode: `npm run db:set-credentials -- <access-id> <passphrase>`

