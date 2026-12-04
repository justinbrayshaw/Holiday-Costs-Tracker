import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_METADATA_PATH = path.resolve(__dirname, '../../../config/system-metadata.json');

let cachedMetadata = null;

/**
 * Loads and caches read-only baseline system metadata from `config/system-metadata.json`.
 */
export function loadSystemMetadata(metadataPath = DEFAULT_METADATA_PATH) {
  if (cachedMetadata && metadataPath === DEFAULT_METADATA_PATH) {
    return cachedMetadata;
  }
  const raw = fs.readFileSync(metadataPath, 'utf8');
  const parsed = JSON.parse(raw);

  if (metadataPath === DEFAULT_METADATA_PATH) {
    cachedMetadata = parsed;
  }
  return parsed;
}

/**
 * Clears the in-memory metadata cache (useful in tests or after config edits).
 */
export function clearMetadataCache() {
  cachedMetadata = null;
}

/**
 * Safely parses `app_settings.metadata_json` into a plain object.
 */
export function parseSettingsMetadataJson(raw) {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isValidStringList(arr) {
  return (
    Array.isArray(arr) &&
    arr.length > 0 &&
    arr.every((item) => typeof item === 'string' && item.trim().length > 0)
  );
}

/**
 * Merges read-only defaults from `config/system-metadata.json` with any optional
 * user-customized lists stored in SQLite (`app_settings.metadata_json`).
 * Always guarantees `"Other"` (and `"Bank Reconciliation"` for adjustment types) remain present.
 */
export function loadEffectiveMetadata(db) {
  const base = loadSystemMetadata();
  if (!db) return base;

  let settingsMeta = {};
  try {
    const row = db.prepare('SELECT metadata_json FROM app_settings WHERE id = 1').get();
    settingsMeta = parseSettingsMetadataJson(row?.metadata_json);
  } catch {
    return base;
  }

  let expenseCategories = [...base.expenseCategories];
  let hasCustomExpenseCategories = false;
  if (isValidStringList(settingsMeta.customExpenseCategories)) {
    expenseCategories = [...settingsMeta.customExpenseCategories];
    if (!expenseCategories.includes('Other')) {
      expenseCategories.push('Other');
    }
    hasCustomExpenseCategories = true;
  }

  let adjustmentTypes = [...base.adjustmentTypes];
  let hasCustomAdjustmentTypes = false;
  if (isValidStringList(settingsMeta.customAdjustmentTypes)) {
    adjustmentTypes = [...settingsMeta.customAdjustmentTypes];
    if (!adjustmentTypes.includes('Bank Reconciliation')) {
      adjustmentTypes.push('Bank Reconciliation');
    }
    if (!adjustmentTypes.includes('Other')) {
      adjustmentTypes.push('Other');
    }
    hasCustomAdjustmentTypes = true;
  }

  return {
    ...base,
    expenseCategories,
    adjustmentTypes,
    defaultExpenseCategories: [...base.expenseCategories],
    defaultAdjustmentTypes: [...base.adjustmentTypes],
    hasCustomExpenseCategories,
    hasCustomAdjustmentTypes,
  };
}
