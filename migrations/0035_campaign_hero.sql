-- The character a person picked to lead a campaign (static art and the video
-- hook). Null: the AI chooses, as before.
ALTER TABLE campaigns ADD COLUMN hero_asset_id TEXT REFERENCES assets (id) ON DELETE SET NULL;
