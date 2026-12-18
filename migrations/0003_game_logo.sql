-- Optional larger square logo for the game page. `icon_key` remains the
-- small thumbnail used in navigation, cards and search; when no logo is
-- stored the page falls back to the thumbnail.
ALTER TABLE games ADD COLUMN logo_key TEXT;
ALTER TABLE games ADD COLUMN logo_content_type TEXT;
