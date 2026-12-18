-- Ad-automation pilot: a wide (landscape) version of the chosen hook still and
-- clip, so 1200x628 ads get their own wide shot instead of the vertical one.
-- Additive only: existing jobs are the tall (vertical) originals. One job of
-- each kind and aspect is chosen at a time.
ALTER TABLE campaign_jobs ADD COLUMN aspect TEXT NOT NULL DEFAULT 'tall' CHECK (aspect IN ('tall', 'wide'));
