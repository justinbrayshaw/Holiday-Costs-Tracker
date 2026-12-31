#!/usr/bin/env bash
# Daily WAL-safe SQLite backup for Holiday Costs Tracker on Raspberry Pi / VPS.
# Runs the built-in Node backup CLI inside the running container (no host sqlite3 needed)
# and optionally syncs snapshots off-Pi via rclone when RCLONE_REMOTE is set.
#
# Supports a per-project rclone.conf alongside this repo
# so multiple projects on the same host can back up independently.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-${APP_DIR}/.env}"

read_env_var() {
  local key="$1"
  if [[ -f "${ENV_FILE}" ]]; then
    grep -E "^${key}=" "${ENV_FILE}" | tail -n 1 | cut -d'=' -f2- | sed -E "s/^[\"']|[\"']$//g" | tr -d '\r' || true
  fi
}

AUTH_MODE="${AUTH_MODE:-$(read_env_var AUTH_MODE)}"
AUTH_MODE="${AUTH_MODE:-passphrase}"
CONTAINER_NAME="${CONTAINER_NAME:-holiday-costs-tracker}"
BACKUP_HOST_DIR="${BACKUP_HOST_DIR:-${APP_DIR}/data/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
RCLONE_REMOTE="${RCLONE_REMOTE:-$(read_env_var RCLONE_REMOTE)}"

DEFAULT_RCLONE_CONF="${APP_DIR}/rclone.conf"
if [[ -z "${RCLONE_CONFIG:-}" && -f "${DEFAULT_RCLONE_CONF}" ]]; then
  RCLONE_CONFIG="${DEFAULT_RCLONE_CONF}"
fi

docker exec -e BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS}" "${CONTAINER_NAME}" \
  node src/server/db/cli-backup.js

if [[ -n "${RCLONE_REMOTE}" ]]; then
  if ! command -v rclone >/dev/null 2>&1; then
    echo "Error: RCLONE_REMOTE is set but rclone is not installed." >&2
    exit 1
  fi

  RCLONE_ARGS=()
  if [[ -n "${RCLONE_CONFIG:-}" ]]; then
    RCLONE_ARGS+=(--config "${RCLONE_CONFIG}")
  fi

  TARGET_REMOTE="${RCLONE_REMOTE}"
  if [[ "${TARGET_REMOTE}" != *:* ]]; then
    TARGET_REMOTE="${TARGET_REMOTE}:"
  fi

  if [[ "${AUTH_MODE}" == "cloudflare" ]]; then
    rclone "${RCLONE_ARGS[@]}" sync "${BACKUP_HOST_DIR}" "${TARGET_REMOTE}" \
      --include "*.db" \
      --create-empty-src-dirs
  else
    rclone "${RCLONE_ARGS[@]}" sync "${BACKUP_HOST_DIR}" "${TARGET_REMOTE}" \
      --include "holiday-tracker-*.db" \
      --create-empty-src-dirs
  fi
  echo "Synced backups to ${TARGET_REMOTE}"
fi
