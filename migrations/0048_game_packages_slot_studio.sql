-- Game packages, part 2 (owner, 2026-10-25), and the per-game data the
-- built slot ("Built from game art") renders from. Additive only: previews
-- share this database.

-- Where a library image came from when it isn't the provider's own art:
-- 'generated' (an AI-made stand-in for a missing symbol), 'extracted' (cut
-- from a layered master in sources/), 'reference' (a still taken from a
-- gameplay recording, gameplay/reference/*.jpg). Null: the provider's art or
-- a person's upload.
ALTER TABLE assets ADD COLUMN origin TEXT
	CHECK (origin IS NULL OR origin IN ('generated', 'extracted', 'reference'));

-- The facts of a game's package (game.txt as key/value pairs: grid, pays,
-- features, max_win, paytable, pixi_notes, mechanic_class, …). The profile
-- takes mechanic, features, max win and paytable from them; when a game has
-- no profile yet the cron writes one with these facts in the prompt.
CREATE TABLE game_facts (
	game_id TEXT PRIMARY KEY REFERENCES games (id) ON DELETE RESTRICT,
	body TEXT NOT NULL CHECK (json_valid(body)),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- The built slot of a game, prepared in Slot Lab and uploaded by the package
-- importer: the default method (built or AI, with how sure we are), the
-- catalog of elements (by package path, resolved to assets at load time), the
-- default scene spec and the look learned from the real game. Live casino
-- games have no row.
CREATE TABLE game_slot_setups (
	game_id TEXT PRIMARY KEY REFERENCES games (id) ON DELETE RESTRICT,
	default_method TEXT NOT NULL CHECK (default_method IN ('built', 'ai')),
	confidence TEXT CHECK (confidence IS NULL OR confidence IN ('high', 'medium', 'low')),
	-- One line on why: shown as a tooltip when the built slot isn't offered.
	method_reason TEXT,
	-- 0 when the built slot can't render the game (a mechanic it can't play, or
	-- no real symbol set): only the AI slot is offered.
	built_available INTEGER NOT NULL CHECK (built_available IN (0, 1)),
	mechanic_class TEXT,
	closeness TEXT CHECK (closeness IS NULL OR closeness IN ('good', 'ok', 'weak')),
	catalog TEXT CHECK (catalog IS NULL OR json_valid(catalog)),
	default_spec TEXT CHECK (default_spec IS NULL OR json_valid(default_spec)),
	look TEXT CHECK (look IS NULL OR json_valid(look)),
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- Prepared files of a game's built slot in R2 (animation atlases: WebP sheets
-- and their frame JSON), by their path in Slot Lab's data/anim/<slug>/.
CREATE TABLE game_slot_files (
	object_key TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	path TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL,
	created_at TEXT NOT NULL,
	UNIQUE (game_id, path)
);
CREATE INDEX game_slot_files_game_idx ON game_slot_files (game_id);
