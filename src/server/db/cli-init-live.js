import { loadLocalEnv } from '../utils/env.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';
import { hasExistingData, initLiveDatabase } from './seed.js';

loadLocalEnv();

const force = process.argv.includes('--force');
const db = openDatabase();
try {
  runMigrations(db);
  // Prevent accidental deletion of existing live records unless `--force` is passed explicitly.
  if (hasExistingData(db) && !force) {
    console.error(
      'Refusing to reset a non-empty database. Pass --force to wipe all data and reinitialize.'
    );
    process.exitCode = 1;
  } else {
    initLiveDatabase(db);
    console.log('Clean live database initialized.');
  }
} finally {
  db.close();
}
