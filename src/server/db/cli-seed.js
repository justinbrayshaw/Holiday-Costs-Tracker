import { loadLocalEnv } from '../utils/env.js';
import { openDatabase } from './connection.js';
import { runMigrations } from './migrate.js';
import { seedDevDatabase } from './seed.js';

loadLocalEnv();

const db = openDatabase();
try {
  runMigrations(db);
  seedDevDatabase(db);
  console.log('Database migrated and seeded with synthetic dev data.');
} finally {
  db.close();
}
