-- The Resizer's YouTube (PGM) layout (owner, 2026-11-10): a panel in the
-- brand's colour down one side of the 1920x1080 ad, under the brand logo,
-- the copy and the disclaimer. The colour belongs to the brand's kit; NULL
-- uses the templates' dark navy. Additive only: previews share this database,
-- and the app reads the column tolerantly until this has run.
ALTER TABLE brands ADD COLUMN panel_color TEXT CHECK (panel_color IS NULL OR panel_color GLOB '#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]');
