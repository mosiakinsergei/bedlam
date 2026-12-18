-- The slot builder (owner, 2026-10-25): the built slot is set up in its own
-- builder and approved into the video. `spec` is the builder's draft; the
-- working area's preview, the renders and the After Effects export draw
-- `approved_spec` (null until someone approves: the game's default spec is
-- drawn instead). Existing campaigns start unapproved (owner, 2026-10-25).
-- Additive only: previews share this database.
ALTER TABLE campaign_built_slots ADD COLUMN approved_spec TEXT
	CHECK (approved_spec IS NULL OR json_valid(approved_spec));
ALTER TABLE campaign_built_slots ADD COLUMN approved_at TEXT;
ALTER TABLE campaign_built_slots ADD COLUMN approved_by TEXT;
