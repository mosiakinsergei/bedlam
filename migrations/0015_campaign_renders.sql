-- Ad-automation pilot: the finished videos. Additive only.
-- Pressing "Render" queues one row per ad format with the fully resolved
-- render input (`spec`). The render Worker (render/) works through the queued
-- rows in its container and writes each MP4 to private R2.
CREATE TABLE campaign_renders (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	-- Rows queued by the same press share a batch.
	batch_id TEXT NOT NULL,
	format_id TEXT NOT NULL REFERENCES ad_formats (id) ON DELETE RESTRICT,
	status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'rendering', 'done', 'failed')),
	spec TEXT NOT NULL CHECK (json_valid(spec)),
	object_key TEXT UNIQUE,
	byte_size INTEGER,
	error TEXT,
	started_at TEXT,
	finished_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	CHECK (status <> 'done' OR object_key IS NOT NULL)
);
CREATE INDEX campaign_renders_campaign_idx ON campaign_renders (campaign_id, batch_id, created_at);
CREATE INDEX campaign_renders_queue_idx ON campaign_renders (status, created_at);
