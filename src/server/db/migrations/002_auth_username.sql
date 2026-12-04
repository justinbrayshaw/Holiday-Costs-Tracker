-- 002_auth_username.sql
-- Adds configurable Access ID / username to app_settings for two-part login.

ALTER TABLE app_settings ADD COLUMN username TEXT NOT NULL DEFAULT 'holiday-admin';
