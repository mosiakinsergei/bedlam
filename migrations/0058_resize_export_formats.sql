-- YouTube (PGM) in the Resizer (owner, 2026-11-03): an OSMM export can also
-- make the 1920x1080 YouTube in-stream size, or make only that. PGM follows
-- OSMM's rules (copy, no welcome offer) and takes its own disclaimer, else
-- OSMM's, so it rides on the OSMM export rather than a channel of its own
-- (the channel CHECK can't change without rebuilding the table).
--
-- `formats` is a JSON array of the export's formats; NULL is the channel's
-- usual set (OSMM Reels and Stories, PSMM all four), as every export before
-- this one. Additive only: previews share this database.
ALTER TABLE resize_exports ADD COLUMN formats TEXT CHECK (formats IS NULL OR json_valid(formats));
