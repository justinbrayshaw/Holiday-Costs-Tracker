import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadLocalEnv } from '../utils/env.js';
import { openDatabase, resolveDbPath } from './connection.js';
import { localTodayIsoDate } from '../services/dateUtils.js';

const BACKUP_FILE_RE = /^holiday-tracker-(\d{4}-\d{2}-\d{2})\.db$/;

/**
 * Creates a WAL-safe SQLite snapshot in `backupDir` and prunes snapshots older
 * than `retentionDays` (keeping at least the newly created backup).
 */
export async function runDatabaseBackup({
  dbPath = resolveDbPath(),
  backupDir = path.join(path.dirname(dbPath), 'backups'),
  retentionDays = 30,
  now = new Date(),
} = {}) {
  if (dbPath === ':memory:') {
    throw new Error('Cannot back up an in-memory database');
  }
  if (!Number.isInteger(retentionDays) || retentionDays < 1) {
    throw new Error('retentionDays must be a positive integer');
  }

  fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
  const dateStamp = localTodayIsoDate(now);
  const finalPath = path.join(backupDir, `holiday-tracker-${dateStamp}.db`);
  const tempPath = `${finalPath}.tmp-${process.pid}-${Date.now()}`;

  const db = openDatabase(dbPath);
  try {
    await db.backup(tempPath);
    const header = Buffer.alloc(15);
    const fd = fs.openSync(tempPath, 'r');
    try {
      fs.readSync(fd, header, 0, 15, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (header.toString('utf8') !== 'SQLite format 3') {
      throw new Error('Backup verification failed: output is not a valid SQLite database');
    }
    fs.renameSync(tempPath, finalPath);
  } catch (err) {
    fs.rmSync(tempPath, { force: true });
    throw err;
  } finally {
    db.close();
  }

  const cutoffMs = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;
  const pruned = [];
  for (const entry of fs.readdirSync(backupDir)) {
    const match = BACKUP_FILE_RE.exec(entry);
    if (!match) continue;
    const candidatePath = path.join(backupDir, entry);
    if (candidatePath === finalPath) continue;
    const entryMs = Date.parse(`${match[1]}T00:00:00Z`);
    if (Number.isFinite(entryMs) && entryMs < cutoffMs) {
      fs.rmSync(candidatePath, { force: true });
      pruned.push(entry);
    }
  }

  return { backupPath: finalPath, pruned };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  loadLocalEnv();
  const rawRetention = process.env.BACKUP_RETENTION_DAYS?.trim();
  const retentionDays = rawRetention ? Number(rawRetention) : 30;
  const backupDir = process.env.BACKUP_DIR?.trim() || undefined;

  runDatabaseBackup({ backupDir, retentionDays })
    .then(({ backupPath, pruned }) => {
      console.log(
        `SQLite backup saved to ${backupPath}${pruned.length > 0 ? ` (pruned ${pruned.length} old backup(s))` : ''}`
      );
    })
    .catch((err) => {
      console.error('SQLite backup failed:', err.message);
      process.exitCode = 1;
    });
}
