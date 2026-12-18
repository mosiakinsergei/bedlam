-- Distinguishes slot games from live casino games. Existing rows default to
-- 'slot'; the CSV import backfills untouched imported games.
ALTER TABLE games ADD COLUMN category TEXT NOT NULL DEFAULT 'slot' CHECK (category IN ('slot', 'live'));
CREATE INDEX games_category_idx ON games (category);
