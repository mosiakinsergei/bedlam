-- The game logo a campaign shows in every format, static and video (an
-- asset id from the game's manifest logos); NULL picks one automatically.
-- Additive: previews and production share this database.
ALTER TABLE campaigns ADD COLUMN game_logo_id TEXT;
