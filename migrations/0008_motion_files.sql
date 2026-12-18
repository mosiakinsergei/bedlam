-- Motion files (video, audio, After Effects projects) stored in private R2.
-- Additive only: Drive links in screencast_links are unchanged.

CREATE TABLE motion_files (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('raw', 'edited', 'hook', 'transition', 'audio', 'project')),
	display_label TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	-- 1 when browsers can play the file inline (MP4, WebM, common audio).
	inline_playback INTEGER NOT NULL DEFAULT 0,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX motion_files_game_idx ON motion_files (game_id, kind, display_order);

-- In-flight chunked uploads. The object key is also staged in
-- storage_orphans until the upload completes or is aborted.
CREATE TABLE motion_uploads (
	id TEXT PRIMARY KEY,
	r2_upload_id TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	display_label TEXT NOT NULL,
	original_filename TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	part_size INTEGER NOT NULL CHECK (part_size > 0),
	-- Set once the first part's bytes match an accepted motion format.
	mime_type TEXT,
	inline_playback INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL
);
CREATE INDEX motion_uploads_created_idx ON motion_uploads (created_at);
