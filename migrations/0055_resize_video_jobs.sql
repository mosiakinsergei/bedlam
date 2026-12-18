-- Resizer, step 3 (DEVELOPMENT_PLAN.md phase 8): a video painted out with AI
-- for a format the 9:16 upload doesn't fill (PSMM 4:5 and 1:1). Each model
-- the person runs is a fal.ai queue request; the finished video is kept in
-- R2 and the person picks one per format. The render draws the untouched
-- upload over it (with its sound), so only the new edges are the model's.
-- Additive only: previews share this database.
CREATE TABLE resize_video_jobs (
	id TEXT PRIMARY KEY,
	resize_id TEXT NOT NULL REFERENCES resizes (id) ON DELETE RESTRICT,
	format_id TEXT NOT NULL REFERENCES ad_formats (id) ON DELETE RESTRICT,
	model TEXT NOT NULL,
	-- The shape asked of the model ("1:1", "4:5").
	aspect TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
	status_url TEXT,
	response_url TEXT,
	error TEXT,
	object_key TEXT UNIQUE,
	mime_type TEXT,
	byte_size INTEGER,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	CHECK (status <> 'done' OR object_key IS NOT NULL)
);
CREATE INDEX resize_video_jobs_resize_idx ON resize_video_jobs (resize_id, format_id, created_at);
CREATE INDEX resize_video_jobs_active_idx ON resize_video_jobs (status, created_at);
