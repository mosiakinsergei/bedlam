-- Ad-automation pilot: per-game manifests that describe and tag every static
-- and motion file and mark the spins in each video. Additive only. The body is
-- JSON validated by src/features/manifest/schema.ts before every write.
-- At most one draft and one approved version per game; renders read only the
-- approved one, and approving a draft retires the previous approved version.
CREATE TABLE game_manifests (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	version INTEGER NOT NULL CHECK (version > 0),
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
	body TEXT NOT NULL CHECK (json_valid(body)),
	-- Where the version came from: a bundled proposal path or 'edit'.
	source TEXT NOT NULL,
	approved_by TEXT,
	approved_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (game_id, version)
);
CREATE UNIQUE INDEX game_manifests_one_approved
	ON game_manifests (game_id) WHERE status = 'approved';
CREATE UNIQUE INDEX game_manifests_one_draft
	ON game_manifests (game_id) WHERE status = 'draft';
