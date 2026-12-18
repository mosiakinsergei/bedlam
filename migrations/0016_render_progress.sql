-- Ad-automation pilot: render progress. Additive only.
-- The render container now works in the background; the render Worker polls
-- it and records how far each video is.
ALTER TABLE campaign_renders ADD COLUMN progress REAL;
-- The container's id for the running render, so polling survives restarts
-- of the render Worker.
ALTER TABLE campaign_renders ADD COLUMN container_job TEXT;
