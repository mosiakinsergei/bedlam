-- The Slot builder tool (owner, 2026-12-10): a game's built slot set up on
-- its own, outside any campaign, and exported as a video or an After
-- Effects project. `spec` is null until a person changes the game's default.
-- `slot_build_renders` is its render queue (the render Worker reads it like
-- `built_slot_layers`): the MP4 of the whole slot (kind 'video') and the
-- After Effects export's layer clips (kind 'layer'). `cache_key` (a hash of
-- the game's files, the spec, the format, the layer and its crop) lets a
-- later export reuse a file nothing changed in.
-- Additive only: previews share this database.
CREATE TABLE slot_builds (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	spec TEXT CHECK (spec IS NULL OR json_valid(spec)),
	history TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(history)),
	history_index INTEGER NOT NULL DEFAULT -1,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX slot_builds_updated_idx ON slot_builds (updated_at);
CREATE INDEX slot_builds_game_idx ON slot_builds (game_id);

CREATE TABLE slot_build_renders (
	id TEXT PRIMARY KEY,
	build_id TEXT NOT NULL REFERENCES slot_builds (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('video', 'layer')),
	format_id TEXT NOT NULL,
	layer TEXT,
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
CREATE INDEX slot_build_renders_build_idx ON slot_build_renders (build_id, status, created_at);
CREATE INDEX slot_build_renders_cache_idx ON slot_build_renders (cache_key, status);
