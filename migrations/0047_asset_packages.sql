-- Game asset packages (owner, 2026-10-24). The game page shows only files a
-- browser can preview or play; "Download all assets" also hands over the
-- sources (layered PSDs, vector logos, fonts, documents, uncut gameplay) in
-- the package's folders. Additive only: previews share this database.

-- 1 for a file kept for download only whatever its type: anything from a
-- package's sources/ folder and the frames of a PNG sequence. Types no
-- browser previews (PSD, SVG, PDF, …) are download-only without the flag.
ALTER TABLE assets ADD COLUMN download_only INTEGER NOT NULL DEFAULT 0
	CHECK (download_only IN (0, 1));
ALTER TABLE motion_files ADD COLUMN download_only INTEGER NOT NULL DEFAULT 0
	CHECK (download_only IN (0, 1));

-- The file's path inside the package it was imported from
-- (slot/symbols/wild.png, sources/game-guide.pdf), kept as its place in the
-- "Download all assets" ZIP. Null for files uploaded in the app.
ALTER TABLE assets ADD COLUMN package_path TEXT;
ALTER TABLE motion_files ADD COLUMN package_path TEXT;
