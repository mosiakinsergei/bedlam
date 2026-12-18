-- The game's own UI around the built slot's reels (owner, 2026-10-25: "needs
-- to be done for all games"): jackpot plates, multiplier ladders, ways
-- counters, meters, feature pots and win-screen frames, as a list per game
-- (src/render/built-slot/hud.ts), written from the game's facts and reference
-- stills. Specs without their own list take this one, on by default.
-- Additive only: previews share this database.
ALTER TABLE game_slot_setups ADD COLUMN hud TEXT
	CHECK (hud IS NULL OR json_valid(hud));
