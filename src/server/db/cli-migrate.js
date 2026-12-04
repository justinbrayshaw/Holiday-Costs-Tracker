import { loadLocalEnv } from '../utils/env.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';

loadLocalEnv();

const db = openDatabase();
try {
  const applied = runMigrations(db);
  if (applied.length === 0) {
    console.log('Database is already up to date.');
  } else {
    console.log(`Applied migrations: ${applied.join(', ')}`);
  }
} finally {
  db.close();
}
