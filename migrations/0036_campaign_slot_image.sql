-- Slot-led static art: the game's slot image (a clean screenshot of the
-- reels) a person picked to build the art on. Null: the first one found.
ALTER TABLE campaigns ADD COLUMN slot_asset_id TEXT REFERENCES assets (id) ON DELETE SET NULL;
