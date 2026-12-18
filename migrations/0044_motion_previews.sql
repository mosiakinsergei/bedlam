-- QuickTime (MOV) uploads get a browser-safe WebM preview made by ffmpeg in
-- the render Worker's preview container (owner, 2026-10-22). The original
-- stays the download. Null status: no preview is wanted (every other format).
-- Additive only: previews share this database.
ALTER TABLE motion_files ADD COLUMN preview_status TEXT
	CHECK (preview_status IN ('pending', 'processing', 'ready', 'failed'));
-- The WebM in R2, set together with status 'ready'.
ALTER TABLE motion_files ADD COLUMN preview_key TEXT;
ALTER TABLE motion_files ADD COLUMN preview_byte_size INTEGER;
-- Why the last try failed, shown to admins.
ALTER TABLE motion_files ADD COLUMN preview_error TEXT;
-- Tries so far; an interrupted conversion is retried a few times.
ALTER TABLE motion_files ADD COLUMN preview_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE motion_files ADD COLUMN preview_started_at TEXT;
-- The container's job id while processing.
ALTER TABLE motion_files ADD COLUMN preview_job TEXT;
CREATE INDEX motion_files_preview_idx ON motion_files (preview_status, created_at)
	WHERE preview_status IN ('pending', 'processing');
