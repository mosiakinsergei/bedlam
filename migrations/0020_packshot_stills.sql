-- Ad-automation pilot: AI packshot stills, composed for the closing shot
-- (character high in the frame, room for the game logo and copy below), in a
-- tall and a wide version. Additive only: existing stills are hook stills.
-- One job of each kind, aspect and role is chosen at a time.
ALTER TABLE campaign_jobs ADD COLUMN role TEXT NOT NULL DEFAULT 'hook' CHECK (role IN ('hook', 'packshot'));
