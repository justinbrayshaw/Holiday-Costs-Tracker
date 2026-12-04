import fs from 'node:fs';
import path from 'node:path';

/**
 * Loads environment variables from a local `.env` file if one exists.
 * Used by both the HTTP server entrypoint and database CLI scripts so
 * `DB_PATH`, `APP_USERNAME`, and `APP_PASSWORD` behave identically across both.
 */
export function loadLocalEnv(cwd = process.cwd()) {
  const envPath = path.resolve(cwd, '.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}
