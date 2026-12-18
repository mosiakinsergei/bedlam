-- Ad-automation pilot: copy examples in brand kits (typography references on
-- a plain background). Additive only: stored as reference files with
-- variant = 'copy'; existing rows keep variant NULL.
ALTER TABLE brand_files ADD COLUMN variant TEXT
	CHECK (variant IS NULL OR (variant = 'copy' AND kind = 'reference'));
