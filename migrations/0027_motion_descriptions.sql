-- Motion files become part of the manifest the way static assets did in 0024:
-- each gameplay video carries its own manifest entry (device, size, length,
-- the spins with their reel stops and wins, cautions), written by a video
-- model after upload. The approved manifest is assembled from these. Additive
-- only.
--
-- Bodies are ManifestMotion JSON (src/features/manifest/schema.ts),
-- validated before every write. An entry goes when its file goes.
CREATE TABLE motion_descriptions (
	motion_file_id TEXT PRIMARY KEY REFERENCES motion_files (id) ON DELETE CASCADE,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	body TEXT NOT NULL CHECK (json_valid(body)),
	-- 'ai' from the video model, 'edit' changed by a person, 'manifest'
	-- copied from an approved manifest.
	source TEXT NOT NULL CHECK (source IN ('ai', 'edit', 'manifest')),
	model TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX motion_descriptions_game_idx ON motion_descriptions (game_id);

-- Keep what the approved manifests already say about their videos.
INSERT INTO motion_descriptions (motion_file_id, game_id, body, source, created_at, updated_at, updated_by)
SELECT json_extract(m.value, '$.motionFileId'), gm.game_id, m.value, 'manifest',
	gm.updated_at, gm.updated_at, gm.updated_by
FROM game_manifests gm, json_each(gm.body, '$.motion') m
WHERE gm.status = 'approved'
	AND EXISTS (
		SELECT 1 FROM motion_files f
		WHERE f.id = json_extract(m.value, '$.motionFileId') AND f.game_id = gm.game_id
	);
