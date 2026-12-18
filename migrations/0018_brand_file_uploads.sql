-- Chunked uploads for brand kit videos (reference ads, app screen recordings)
-- larger than the single-request upload limit. Same shape as motion_uploads:
-- the object key is staged in storage_orphans until the brand_files row exists.
CREATE TABLE brand_file_uploads (
	id TEXT PRIMARY KEY,
	r2_upload_id TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE CASCADE,
	kind TEXT NOT NULL,
	display_label TEXT NOT NULL,
	original_filename TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	part_size INTEGER NOT NULL CHECK (part_size > 0),
	-- Set once the first part's bytes match an accepted video format.
	mime_type TEXT,
	inline_playback INTEGER NOT NULL DEFAULT 0,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL
);
CREATE INDEX brand_file_uploads_created_idx ON brand_file_uploads (created_at);
