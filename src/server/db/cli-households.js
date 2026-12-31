import path from 'node:path';
import { loadLocalEnv } from '../utils/env.js';
import { resolveDataDir } from '../utils/config.js';
import {
  createHouseholdRecord,
  listHouseholds,
  listUsers,
  normalizeEmail,
  openRegistryDatabase,
} from './registry.js';
import { HouseholdDbManager } from './householdManager.js';

loadLocalEnv();

function printUsage() {
  console.log(`Usage: node src/server/db/cli-households.js <command> [args]

Commands:
  list                                            List households and members
  add-household <name>                            Create a new household and initialize its DB
  add-user <email> <displayName> <householdId>    Add an active user to a household
  deactivate-user <email>                         Deactivate a user by email
  activate-user <email>                           Reactivate a user by email
`);
}

const [, , command, ...args] = process.argv;
if (!command || command === '--help' || command === '-h') {
  printUsage();
  process.exit(0);
}

const dataDir = resolveDataDir();
const registryPath = path.join(dataDir, 'households.db');
const registryDb = openRegistryDatabase(registryPath);
const manager = new HouseholdDbManager({ dataDir });

try {
  if (command === 'list') {
    const households = listHouseholds(registryDb, { includeArchived: true });
    const users = listUsers(registryDb);
    console.log('Households:');
    for (const h of households) {
      console.log(
        `  #${h.id} [${h.slug}] ${h.name}${h.is_archived ? ' (ARCHIVED)' : ''}`
      );
    }
    console.log('\nUsers:');
    for (const u of users) {
      console.log(
        `  #${u.id} ${u.email} (${u.display_name}) -> ${u.household_name || 'Unassigned'} [${u.is_admin ? 'ADMIN, ' : ''}${u.is_active ? 'active' : 'inactive'}]`
      );
    }
  } else if (command === 'add-household') {
    const name = args.join(' ').trim();
    if (!name) throw new Error('Household name is required');
    const household = createHouseholdRecord(registryDb, { name });
    manager.ensureHouseholdDb(household.slug);
    console.log(`Created household #${household.id} "${household.name}" (${household.slug})`);
  } else if (command === 'add-user') {
    const [rawEmail, displayName, rawHouseholdId] = args;
    const email = normalizeEmail(rawEmail);
    const householdId = Number(rawHouseholdId);
    if (!email || !displayName || !Number.isInteger(householdId) || householdId <= 0) {
      throw new Error('Usage: add-user <email> <displayName> <householdId>');
    }
    const household = registryDb
      .prepare('SELECT id, name, is_archived FROM households WHERE id = ?')
      .get(householdId);
    if (!household || household.is_archived) {
      throw new Error(`Active household #${householdId} not found`);
    }
    const info = registryDb
      .prepare(
        'INSERT INTO users (email, display_name, household_id, is_admin, is_active) VALUES (?, ?, ?, 0, 1)'
      )
      .run(email, displayName.trim(), householdId);
    console.log(
      `Added user #${info.lastInsertRowid} ${email} (${displayName}) to household "${household.name}"`
    );
  } else if (command === 'deactivate-user' || command === 'activate-user') {
    const email = normalizeEmail(args[0]);
    if (!email) throw new Error(`Usage: ${command} <email>`);
    const nextActive = command === 'activate-user' ? 1 : 0;
    const info = registryDb
      .prepare("UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE lower(email) = ?")
      .run(nextActive, email);
    if (info.changes === 0) throw new Error(`User not found: ${email}`);
    console.log(`${nextActive ? 'Activated' : 'Deactivated'} user ${email}`);
  } else {
    printUsage();
    process.exitCode = 1;
  }
} catch (err) {
  console.error('Error:', err.message);
  process.exitCode = 1;
} finally {
  manager.closeAll();
  registryDb.close();
}
