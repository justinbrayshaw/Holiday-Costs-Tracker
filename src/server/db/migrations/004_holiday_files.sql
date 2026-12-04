-- 004_holiday_files.sql
-- Adds holiday-level file attachment metadata (videos, PDFs, images).
-- Binary files live on disk under `<DATA_DIR>/uploads/holidays/<holiday_id>/`
-- so SQLite backups stay lightweight and user uploads remain outside Git.

CREATE TABLE IF NOT EXISTS holiday_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  holiday_id INTEGER NOT NULL REFERENCES holidays(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('video', 'pdf', 'image')),
  original_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (holiday_id, normalized_name)
);

CREATE INDEX IF NOT EXISTS idx_holiday_files_holiday_id ON holiday_files(holiday_id);

-- Enforce a single overview video slot per holiday; uploading a new video replaces the previous one.
CREATE UNIQUE INDEX IF NOT EXISTS idx_holiday_files_single_video
  ON holiday_files(holiday_id)
  WHERE kind = 'video';
