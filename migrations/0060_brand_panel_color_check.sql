-- 0059 gave brands.panel_color a CHECK with a GLOB pattern longer than D1
-- allows ("LIKE or GLOB pattern too complex"), so no colour could be saved.
-- The column was still empty everywhere, so it is replaced by one whose
-- check D1 can run; the app validates the #rrggbb form itself.
ALTER TABLE brands DROP COLUMN panel_color;
ALTER TABLE brands ADD COLUMN panel_color TEXT CHECK (panel_color IS NULL OR (length(panel_color) = 7 AND substr(panel_color, 1, 1) = '#'));
