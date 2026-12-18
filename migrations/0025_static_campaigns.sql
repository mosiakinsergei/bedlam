-- Static campaigns (docs/design/static-campaigns.md). A campaign keeps its
-- game, brand, market and channel and gains a static part: the art, the copy
-- and the editor's settings, rendered as one still per ad format. Additive
-- only: existing campaigns, their video jobs and renders are untouched, and
-- the render Worker's video queue never reads the new tables.

-- What leads the art; null for campaigns made before static ads.
ALTER TABLE campaigns ADD COLUMN focus TEXT CHECK (focus IS NULL OR focus IN ('character', 'slot'));
-- The tab a campaign opens on: what the person set out to make.
ALTER TABLE campaigns ADD COLUMN starts_with TEXT NOT NULL DEFAULT 'video' CHECK (starts_with IN ('static', 'video'));
-- On-screen copy for the static ads, plus the AI's suggestions (JSON,
-- validated by src/features/campaigns/static.ts).
ALTER TABLE campaigns ADD COLUMN static_copy TEXT CHECK (static_copy IS NULL OR json_valid(static_copy));
-- The editor's settings: positions and sizes for all formats or one, the
-- logo version and the disclaimer variant (JSON, same file).
ALTER TABLE campaigns ADD COLUMN static_settings TEXT CHECK (static_settings IS NULL OR json_valid(static_settings));
-- Whether the AI label shows next to the disclaimer: a person's decision
-- per campaign; the label itself is an image on the disclaimer (below).
ALTER TABLE campaigns ADD COLUMN ai_label INTEGER NOT NULL DEFAULT 0 CHECK (ai_label IN (0, 1));
-- The campaign this one was reused from.
ALTER TABLE campaigns ADD COLUMN parent_id TEXT REFERENCES campaigns (id) ON DELETE SET NULL;

-- The AI label image shown beside a disclaimer when a campaign switches it
-- on: one of the market's compliance images, like the licence badge.
ALTER TABLE disclaimers ADD COLUMN ai_label_file_id TEXT REFERENCES compliance_files (id) ON DELETE RESTRICT;

-- Art for the static ads, in three shapes: tall (Reels, Stories, 4:5),
-- square and wide (1200x628). Only finished images are stored; one per shape
-- is selected. Square and wide are recomposed from a tall pick (parent_id).
CREATE TABLE campaign_images (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	shape TEXT NOT NULL CHECK (shape IN ('tall', 'square', 'wide')),
	source TEXT NOT NULL CHECK (source IN ('concept', 'recompose', 'edit', 'reuse', 'screenshot', 'from_video')),
	parent_id TEXT REFERENCES campaign_images (id) ON DELETE SET NULL,
	-- A person's change request, for edits.
	request TEXT,
	-- Game asset ids sent to the model as references (JSON array).
	asset_ids TEXT CHECK (asset_ids IS NULL OR json_valid(asset_ids)),
	model TEXT,
	prompt TEXT,
	object_key TEXT NOT NULL UNIQUE,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL,
	width INTEGER,
	height INTEGER,
	selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0, 1)),
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX campaign_images_campaign_idx ON campaign_images (campaign_id, shape, created_at);

-- Finished static ad files, one per format and file type per download.
-- Queued by the app, rendered by the render Worker with Remotion stills.
CREATE TABLE static_renders (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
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
CREATE INDEX static_renders_campaign_idx ON static_renders (campaign_id, batch_id, created_at);
CREATE INDEX static_renders_queue_idx ON static_renders (status, created_at);
