-- Ad-automation pilot: campaigns, their AI-written scripts and generation
-- jobs. Additive only; nothing reads these tables unless AUTOMATION_ENABLED
-- is "true".

-- One campaign is one game for one brand, market and channel. The script is
-- JSON validated by src/features/campaigns/script.ts. Generation (clips,
-- renders) is allowed only after a person approves the script.
CREATE TABLE campaigns (
	id TEXT PRIMARY KEY,
	game_id TEXT NOT NULL REFERENCES games (id) ON DELETE RESTRICT,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	-- Shown in the win popup, without currency. Differs per market.
	win_amount INTEGER NOT NULL CHECK (win_amount > 0),
	-- Free-text requirements from the person creating the campaign.
	brief TEXT NOT NULL DEFAULT '',
	-- The approved manifest version the script was written against.
	manifest_id TEXT REFERENCES game_manifests (id) ON DELETE RESTRICT,
	script TEXT CHECK (script IS NULL OR json_valid(script)),
	script_model TEXT,
	script_written_at TEXT,
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
	approved_by TEXT,
	approved_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	CHECK (status = 'draft' OR script IS NOT NULL)
);
CREATE INDEX campaigns_game_idx ON campaigns (game_id, created_at);

-- Calls to fal.ai for an approved campaign: the character still (when the
-- script asks for a new character) and the hook clip. Results are copied into
-- private R2; fal's URLs are never shown.
CREATE TABLE campaign_jobs (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('character_image', 'hook_clip')),
	model TEXT NOT NULL,
	request_id TEXT,
	-- fal.ai queue URLs for this request (fal hosts only, checked on use).
	status_url TEXT,
	response_url TEXT,
	status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
	error TEXT,
	object_key TEXT UNIQUE,
	mime_type TEXT,
	byte_size INTEGER,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX campaign_jobs_campaign_idx ON campaign_jobs (campaign_id, kind, created_at);

-- Which AI models the pilot uses; one row, edited in Manage → Automation.
CREATE TABLE automation_models (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	-- OpenRouter model id for script writing.
	script_model TEXT NOT NULL,
	-- fal.ai endpoint ids.
	image_model TEXT NOT NULL,
	video_model TEXT NOT NULL,
	upscale_model TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
INSERT INTO automation_models (id, script_model, image_model, video_model, upscale_model, updated_at, updated_by)
VALUES (
	1,
	'openai/gpt-5',
	'fal-ai/flux-pro/kontext',
	'fal-ai/bytedance/seedance/v1/pro/image-to-video',
	'fal-ai/topaz/upscale/video',
	'2026-10-04T00:00:00.000Z',
	'migration'
);
