-- Optional link to the game's official page on its provider's website.
-- Validated against an explicit host allowlist in the app; never embedded.
ALTER TABLE games ADD COLUMN provider_url TEXT;
