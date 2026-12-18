-- Sound design for campaign videos (DEVELOPMENT_PLAN.md phase 7): the music,
-- effects and win-title voice ElevenLabs made for a campaign, one row per
-- file. The newest finished row of each role is the one the videos use;
-- making a role again adds a row. The campaign keeps its switches and the
-- brief they were made from in sound_settings (JSON). Additive only:
-- previews share this database.
ALTER TABLE campaigns ADD COLUMN sound_settings TEXT;

CREATE TABLE campaign_sounds (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	-- "music", "voice" or an effect (src/render/sound.ts SFX_ROLES).
	role TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
	-- What ElevenLabs was asked (JSON): the prompt or plan, model, length.
	request TEXT,
	error TEXT,
	object_key TEXT UNIQUE,
	mime_type TEXT,
	byte_size INTEGER,
	-- Length as asked of the model; loops repeat at it.
	seconds REAL,
	created_at TEXT NOT NULL,
	created_by TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	CHECK (status <> 'done' OR object_key IS NOT NULL)
);
CREATE INDEX campaign_sounds_campaign_idx ON campaign_sounds (campaign_id, role, created_at);
