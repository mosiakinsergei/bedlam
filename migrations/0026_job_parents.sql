-- Video rework: stills can be changed with a request, and packshots and the
-- wide hook are made from a specific concept or clip. Each job remembers
-- what it was made from, the person's request and the game assets sent as
-- references. Additive only.
ALTER TABLE campaign_jobs ADD COLUMN parent_job_id TEXT REFERENCES campaign_jobs (id) ON DELETE SET NULL;
ALTER TABLE campaign_jobs ADD COLUMN request TEXT;
ALTER TABLE campaign_jobs ADD COLUMN asset_ids TEXT CHECK (asset_ids IS NULL OR json_valid(asset_ids));
