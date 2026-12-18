-- Slot takes can be changed in words: a change is a new take of the same
-- model, made from the same moment with the person's request, linked to the
-- take it changes.
ALTER TABLE campaign_slots ADD COLUMN parent_id TEXT REFERENCES campaign_slots (id) ON DELETE SET NULL;
ALTER TABLE campaign_slots ADD COLUMN request TEXT;

-- Every finished take is cut out of its background (a transparent WebM from
-- a video background-removal model), so the video sets the slot into its
-- scene instead of laying a box over it.
ALTER TABLE campaign_slots ADD COLUMN cutout_status TEXT CHECK (cutout_status IS NULL OR cutout_status IN ('queued', 'running', 'done', 'failed'));
ALTER TABLE campaign_slots ADD COLUMN cutout_status_url TEXT;
ALTER TABLE campaign_slots ADD COLUMN cutout_response_url TEXT;
ALTER TABLE campaign_slots ADD COLUMN cutout_error TEXT;
ALTER TABLE campaign_slots ADD COLUMN cutout_key TEXT;
ALTER TABLE campaign_slots ADD COLUMN cutout_mime TEXT;
ALTER TABLE campaign_slots ADD COLUMN cutout_bytes INTEGER;
