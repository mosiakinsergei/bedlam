-- Bedlam initial schema.
-- Timestamps are ISO-8601 UTC strings. Editable records carry a revision
-- used for optimistic concurrency checks and the verified editor email.

CREATE TABLE providers (
	id TEXT PRIMARY KEY,
	slug TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	normalized_name TEXT NOT NULL UNIQUE,
	aliases TEXT NOT NULL DEFAULT '[]',
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

CREATE TABLE games (
	id TEXT PRIMARY KEY,
	slug TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	provider_id TEXT NOT NULL REFERENCES providers (id) ON DELETE RESTRICT,
	aliases TEXT NOT NULL DEFAULT '[]',
	icon_key TEXT,
	icon_content_type TEXT,
	archived_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX games_provider_idx ON games (provider_id);
CREATE INDEX games_archived_idx ON games (archived_at);

CREATE TABLE markets (
	id TEXT PRIMARY KEY,
	code TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	ranking_revision INTEGER NOT NULL DEFAULT 1,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- A missing row means "not in this market's top list", never "unavailable".
CREATE TABLE market_games (
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	rank INTEGER NOT NULL CHECK (rank > 0),
	PRIMARY KEY (market_id, game_id),
	UNIQUE (market_id, rank)
);
CREATE INDEX market_games_game_idx ON market_games (game_id);

CREATE TABLE brands (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	normalized_name TEXT NOT NULL UNIQUE,
	archived_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

CREATE TABLE assets (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	category TEXT NOT NULL CHECK (category IN ('logo', 'character', 'assets')),
	display_label TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
	width INTEGER,
	height INTEGER,
	-- 1 when the original is safe to render inline (browser image, inert SVG).
	inline_preview INTEGER NOT NULL DEFAULT 0,
	-- Optional browser-safe derivative for PSD/TIFF or active SVG originals.
	preview_key TEXT UNIQUE,
	preview_mime_type TEXT,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX assets_game_idx ON assets (game_id, category, display_order);

CREATE TABLE screencast_links (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('raw', 'edited')),
	url TEXT NOT NULL,
	label TEXT,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX screencast_links_game_idx ON screencast_links (game_id, kind, display_order);

CREATE TABLE prompt_actions (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	label TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX prompt_actions_game_idx ON prompt_actions (game_id, display_order);

CREATE TABLE prompt_variants (
	id TEXT PRIMARY KEY,
	action_id TEXT NOT NULL REFERENCES prompt_actions (id) ON DELETE CASCADE,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	style_label TEXT NOT NULL,
	prompt_text TEXT NOT NULL,
	model TEXT NOT NULL DEFAULT '',
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX prompt_variants_action_idx ON prompt_variants (action_id, display_order);
CREATE INDEX prompt_variants_brand_idx ON prompt_variants (brand_id);

CREATE TABLE projects (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	air_url TEXT NOT NULL,
	drive_url TEXT NOT NULL,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX projects_game_idx ON projects (game_id, brand_id);
CREATE INDEX projects_brand_idx ON projects (brand_id);

-- Project markets are independent of market top-list membership.
CREATE TABLE project_markets (
	project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	PRIMARY KEY (project_id, market_id)
);
CREATE INDEX project_markets_market_idx ON project_markets (market_id);

CREATE TABLE project_jira_keys (
	project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
	jira_key TEXT NOT NULL,
	PRIMARY KEY (project_id, jira_key)
);
CREATE INDEX project_jira_keys_key_idx ON project_jira_keys (jira_key);

-- R2 objects whose D1 reference was removed or never committed. Rows are
-- cleared once the object is deleted, so failures leave a retryable record.
CREATE TABLE storage_orphans (
	object_key TEXT PRIMARY KEY,
	reason TEXT NOT NULL,
	created_at TEXT NOT NULL
);

-- Concurrency guard used inside D1 batches: inserting ok = 0 aborts the
-- whole batch transaction. Rows are deleted in the same batch.
CREATE TABLE write_guards (
	id INTEGER PRIMARY KEY,
	ok INTEGER NOT NULL CHECK (ok = 1)
);
