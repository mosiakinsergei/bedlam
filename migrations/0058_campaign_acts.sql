-- Live casino campaigns (owner, 2026-11-10): a video in acts instead of
-- hook, slot and packshot. An LLM writes the script split into acts, each
-- act gets a still (the storyboard) and, once the storyboard is approved, a
-- clip. Additive only.

-- 'slot': the video as it was (hook, slot, packshot). 'acts': the video in
-- acts; new campaigns of live casino games get it.
ALTER TABLE campaigns ADD COLUMN video_kind TEXT NOT NULL DEFAULT 'slot'
	CHECK (video_kind IN ('slot', 'acts'));
-- The acts script: JSON validated by src/features/campaigns/acts.ts.
ALTER TABLE campaigns ADD COLUMN acts TEXT CHECK (acts IS NULL OR json_valid(acts));
ALTER TABLE campaigns ADD COLUMN acts_model TEXT;
ALTER TABLE campaigns ADD COLUMN acts_written_at TEXT;
-- The storyboard's approval, which opens the clips. Cleared when a picked
-- still or what a still is made from changes.
ALTER TABLE campaigns ADD COLUMN acts_approved_at TEXT;
ALTER TABLE campaigns ADD COLUMN acts_approved_by TEXT;

-- Live-game campaigns nobody wrote a slot script for become acts campaigns.
UPDATE campaigns SET video_kind = 'acts'
WHERE script IS NULL AND game_id IN (SELECT id FROM games WHERE category = 'live');

-- An act's stills and clips. campaign_jobs can't hold them: its kind and
-- role are CHECK lists. `act_id` is the act's id inside campaigns.acts; rows
-- of an act that was removed stay, unused. One still and one clip per act
-- and aspect is the selected one. Results live in private R2.
CREATE TABLE campaign_act_jobs (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	act_id TEXT NOT NULL,
	kind TEXT NOT NULL CHECK (kind IN ('still', 'clip')),
	-- Tall: the vertical original. Wide: for the YouTube PGM version.
	aspect TEXT NOT NULL DEFAULT 'tall' CHECK (aspect IN ('tall', 'wide')),
	model TEXT NOT NULL,
	-- fal.ai queue URLs of a clip request (fal hosts only, checked on use).
	request_id TEXT,
	status_url TEXT,
	response_url TEXT,
	status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
	error TEXT,
	object_key TEXT UNIQUE,
	mime_type TEXT,
	byte_size INTEGER,
	selected INTEGER NOT NULL DEFAULT 0,
	prompt TEXT,
	-- What it was made from: the still a change or a clip came from.
	parent_job_id TEXT REFERENCES campaign_act_jobs (id) ON DELETE SET NULL,
	-- A person's change request, for changed stills.
	request TEXT,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX campaign_act_jobs_act_idx ON campaign_act_jobs (campaign_id, act_id, kind, created_at);
