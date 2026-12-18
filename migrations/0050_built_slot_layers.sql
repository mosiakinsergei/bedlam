-- The built slot's layers for the After Effects export (owner, 2026-10-24):
-- each layer group of a campaign version's built slot, per format, rendered
-- by the render container as a ProRes 4444 clip with alpha, cropped to where
-- the layer draws. `cache_key` (a hash of the game, spec, format, slot box,
-- layer and crop) lets a later export reuse a clip nothing changed in.
-- Additive only: previews share this database.
CREATE TABLE built_slot_layers (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	version TEXT NOT NULL CHECK (version IN ('osmm', 'psmm', 'pgm')),
	format_id TEXT NOT NULL,
	layer TEXT NOT NULL,
	cache_key TEXT NOT NULL,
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
CREATE INDEX built_slot_layers_campaign_idx ON built_slot_layers (campaign_id, status, created_at);
CREATE INDEX built_slot_layers_cache_idx ON built_slot_layers (cache_key, status);
