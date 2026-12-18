-- Slot Studio in campaigns (owner, 2026-10-24/25): a campaign's slot is
-- "Built from game art" (the built slot) or "AI remake" (video models), and
-- the built slot's scene spec belongs to each version of the campaign, with
-- its prompt history. Additive only: previews share this database.

-- The method a person chose; null: the game's default (game_slot_setups).
ALTER TABLE campaigns ADD COLUMN slot_method TEXT
	CHECK (slot_method IS NULL OR slot_method IN ('built', 'ai'));

-- The built slot of one version of a campaign: the scene spec the preview,
-- the renders and the After Effects export draw, and the history of prompts
-- and edits that led to it (undo, revert, back to the default).
CREATE TABLE campaign_built_slots (
	campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE RESTRICT,
	version TEXT NOT NULL CHECK (version IN ('osmm', 'psmm', 'pgm')),
	spec TEXT NOT NULL CHECK (json_valid(spec)),
	-- [{at, by, kind: 'prompt'|'edit'|'option'|'default', prompt?, summary?,
	--   notSupported?, spec}], newest last, at most 60.
	history TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(history)),
	-- Index of the history entry the spec is (undo/redo moves it).
	history_index INTEGER,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	PRIMARY KEY (campaign_id, version)
);

-- The model that turns a designer's prompt into a scene spec (OpenRouter).
ALTER TABLE automation_models ADD COLUMN slot_model TEXT NOT NULL DEFAULT 'openai/gpt-6-luna';
