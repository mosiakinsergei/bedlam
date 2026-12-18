-- Resizer, step 2 (DEVELOPMENT_PLAN.md phase 8): videos. A finished 9:16
-- video uploads in parts like the library's motion files, and its renders
-- are MP4s with the upload's own sound.
-- Additive only: previews share this database.

-- The video's length as the browser read it at upload (the render container
-- measures it again); null for stills.
ALTER TABLE resizes ADD COLUMN duration_ms INTEGER;

-- A video on its way to R2 in parts; the resizes row appears only once R2
-- holds the whole file. The key stays staged in storage_orphans until then.
CREATE TABLE resize_uploads (
	id TEXT PRIMARY KEY,
	r2_upload_id TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	game_id TEXT REFERENCES games (id) ON DELETE SET NULL,
	original_filename TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	part_size INTEGER NOT NULL CHECK (part_size > 0),
	-- Set once the first part's bytes match MP4 or WebM.
	mime_type TEXT,
	width INTEGER NOT NULL CHECK (width > 0),
	height INTEGER NOT NULL CHECK (height > 0),
	duration_ms INTEGER NOT NULL CHECK (duration_ms > 0),
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL
);
CREATE INDEX resize_uploads_created_idx ON resize_uploads (created_at);

-- A video resize's finished MP4s, one per export and format per batch.
-- resize_renders takes PNG and JPEG only; the render Worker reads this queue
-- the same way, keyed by resize_id.
CREATE TABLE resize_video_renders (
	id TEXT PRIMARY KEY,
	resize_id TEXT NOT NULL REFERENCES resizes (id) ON DELETE RESTRICT,
	export_id TEXT NOT NULL REFERENCES resize_exports (id) ON DELETE RESTRICT,
	batch_id TEXT NOT NULL,
	format_id TEXT NOT NULL REFERENCES ad_formats (id) ON DELETE RESTRICT,
	file_type TEXT NOT NULL DEFAULT 'mp4' CHECK (file_type = 'mp4'),
	status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'rendering', 'done', 'failed')),
	spec TEXT NOT NULL CHECK (json_valid(spec)),
	object_key TEXT UNIQUE,
	byte_size INTEGER,
	error TEXT,
	container_job TEXT,
	started_at TEXT,
	finished_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	CHECK (status <> 'done' OR object_key IS NOT NULL)
);
CREATE INDEX resize_video_renders_resize_idx ON resize_video_renders (resize_id, batch_id, created_at);
CREATE INDEX resize_video_renders_export_idx ON resize_video_renders (export_id, created_at);
CREATE INDEX resize_video_renders_queue_idx ON resize_video_renders (status, created_at);
