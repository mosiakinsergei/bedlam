-- Resizer (owner, 2026-10-28; DEVELOPMENT_PLAN.md phase 8): a finished 9:16
-- design without logos, copy or disclaimers, made into every valid size for
-- every brand and market a person adds. Not a campaign: the game is
-- optional and needn't have assets in the library.
-- Additive only: previews share this database.

-- One upload and its layout. `layouts` holds one set of places and sizes per
-- channel ({"osmm": {...}, "psmm": {...}}, the static editor's settings
-- shape), shared by every export of that channel.
CREATE TABLE resizes (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('still', 'video')),
	name TEXT NOT NULL,
	game_id TEXT REFERENCES games (id) ON DELETE RESTRICT,
	-- A logo asset of the game, drawn when show_game_logo is on.
	game_logo_id TEXT REFERENCES assets (id) ON DELETE SET NULL,
	show_game_logo INTEGER NOT NULL DEFAULT 0 CHECK (show_game_logo IN (0, 1)),
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL,
	width INTEGER,
	height INTEGER,
	layouts TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(layouts)),
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX resizes_created_idx ON resizes (created_at);

-- The upload painted out for one format (Bria Expand), made once and shared
-- by every export; a layout points a format at it.
CREATE TABLE resize_images (
	id TEXT PRIMARY KEY,
	resize_id TEXT NOT NULL REFERENCES resizes (id) ON DELETE RESTRICT,
	format_id TEXT NOT NULL REFERENCES ad_formats (id) ON DELETE RESTRICT,
	model TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL,
	width INTEGER,
	height INTEGER,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL
);
CREATE INDEX resize_images_resize_idx ON resize_images (resize_id, created_at);

-- One brand, market and channel the resize is made for, with its own copy
-- (two lines, or the PSMM welcome offer) typed by the person, the
-- disclaimer's language and the AI label, which is always a person's choice.
CREATE TABLE resize_exports (
	id TEXT PRIMARY KEY,
	resize_id TEXT NOT NULL REFERENCES resizes (id) ON DELETE RESTRICT,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	copy TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(copy)),
	disclaimer_variant TEXT,
	ai_label INTEGER NOT NULL DEFAULT 0 CHECK (ai_label IN (0, 1)),
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (resize_id, brand_id, market_id, channel)
);
CREATE INDEX resize_exports_resize_idx ON resize_exports (resize_id, created_at);

-- Finished files, one per export and format per batch. Queued by the app,
-- rendered by the render Worker exactly as static_renders are (the runner
-- is keyed by resize_id).
CREATE TABLE resize_renders (
	id TEXT PRIMARY KEY,
	resize_id TEXT NOT NULL REFERENCES resizes (id) ON DELETE RESTRICT,
	export_id TEXT NOT NULL REFERENCES resize_exports (id) ON DELETE RESTRICT,
	batch_id TEXT NOT NULL,
	format_id TEXT NOT NULL REFERENCES ad_formats (id) ON DELETE RESTRICT,
	file_type TEXT NOT NULL CHECK (file_type IN ('png', 'jpeg')),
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
CREATE INDEX resize_renders_resize_idx ON resize_renders (resize_id, batch_id, created_at);
CREATE INDEX resize_renders_export_idx ON resize_renders (export_id, created_at);
CREATE INDEX resize_renders_queue_idx ON resize_renders (status, created_at);
