-- Slot production: the reels each campaign's video shows, made in the
-- background once the script is approved. One row per take: a video model's
-- remake of the script's gameplay moment, or the game's own flat recording.
-- People pick one take in the preview; `picked_at` records real picks so
-- models can be compared and the weaker ones dropped.
CREATE TABLE campaign_slots (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	-- The fal endpoint, or 'recording' for the game's own flat recording.
	model TEXT NOT NULL,
	-- The source moment the take was made from (the script's gameplay).
	motion_file_id TEXT NOT NULL REFERENCES motion_files (id) ON DELETE RESTRICT,
	source_start REAL NOT NULL,
	source_end REAL NOT NULL,
	prompt TEXT,
	request_id TEXT,
	-- fal.ai queue URLs for this request (fal hosts only, checked on use).
	status_url TEXT,
	response_url TEXT,
	status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
	error TEXT,
	object_key TEXT UNIQUE,
	mime_type TEXT,
	byte_size INTEGER,
	width INTEGER,
	height INTEGER,
	seconds REAL,
	selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
	picked_at TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX campaign_slots_campaign_idx ON campaign_slots (campaign_id, created_at);

-- Each game's own slot recipe (owner, 2026-10-15: one game's solution is
-- never a template for all): its flat recording, or video models with its
-- frame and symbols as references. JSON validated by the app (manifestSlot).
-- Kept apart from game_manifests, which are rebuilt from descriptions.
CREATE TABLE game_slot_recipes (
	game_id TEXT PRIMARY KEY REFERENCES games (id) ON DELETE RESTRICT,
	body TEXT NOT NULL CHECK (json_valid(body)),
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
