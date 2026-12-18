-- Assets become the manifest. Each static asset carries its own structured
-- description (what it shows and how ads may use it), and each game a short
-- profile (theme, mechanic, features, win style). The approved game manifest
-- is assembled from these two tables plus the motion timings it already
-- holds. Additive only: nothing existing changes shape.
--
-- Bodies are JSON validated by src/features/manifest/describe.ts before every
-- write. A description goes when its asset goes.
CREATE TABLE asset_descriptions (
	asset_id TEXT PRIMARY KEY REFERENCES assets (id) ON DELETE CASCADE,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	body TEXT NOT NULL CHECK (json_valid(body)),
	-- 'ai' saved straight from the model (backfill), 'edit' checked or
	-- changed by a person, 'manifest' copied from a hand-written manifest.
	source TEXT NOT NULL CHECK (source IN ('ai', 'edit', 'manifest')),
	model TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX asset_descriptions_game_idx ON asset_descriptions (game_id);

CREATE TABLE game_profiles (
	game_id TEXT PRIMARY KEY REFERENCES games (id) ON DELETE RESTRICT,
	body TEXT NOT NULL CHECK (json_valid(body)),
	source TEXT NOT NULL CHECK (source IN ('ai', 'edit', 'manifest')),
	model TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- The model that looks at uploads and writes descriptions and profiles.
ALTER TABLE automation_models ADD COLUMN vision_model TEXT NOT NULL DEFAULT 'google/gemini-3.8-flash';

-- Keep the hand-written manifests as they are: their game sections become
-- profiles and their asset entries become descriptions.
INSERT INTO game_profiles (game_id, body, source, created_at, updated_at, updated_by)
SELECT m.game_id, json_remove(json_extract(m.body, '$.game'), '$.slug'), 'manifest',
	m.updated_at, m.updated_at, m.updated_by
FROM game_manifests m WHERE m.status = 'approved';

INSERT INTO asset_descriptions (asset_id, game_id, body, source, created_at, updated_at, updated_by)
SELECT a.id, m.game_id, json_remove(j.value, '$.assetId', '$.file'), 'manifest',
	m.updated_at, m.updated_at, m.updated_by
FROM game_manifests m
JOIN json_each(m.body, '$.assets') j
JOIN assets a ON a.id = json_extract(j.value, '$.assetId') AND a.game_id = m.game_id
WHERE m.status = 'approved';
