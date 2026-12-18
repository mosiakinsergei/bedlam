-- A YouTube (PGM) version of a campaign (owner, 2026-10-23): landscape is
-- no longer part of the default pack for OSMM or PSMM. When a YouTube PGM
-- version is wanted, a person adds it to an existing campaign; it then
-- shows as a version next to OSMM and PSMM, and its art and hook are made
-- in 1920x1080.
--
-- Additive only (previews share the production database). `campaigns.channel`
-- keeps its CHECK (osmm, psmm) and stays the social channel; PGM is held
-- beside it:
--   pgm_at     when the PGM version was added; NULL: the campaign has none.
--   pgm_shown  1: the editors show (and Render makes) the PGM version.
-- The app before this migration never reads either column, and the app
-- after it reads them as absent (no PGM) until this has run.
ALTER TABLE campaigns ADD COLUMN pgm_at TEXT;
ALTER TABLE campaigns ADD COLUMN pgm_shown INTEGER NOT NULL DEFAULT 0 CHECK (pgm_shown IN (0, 1));

-- PGM's own disclaimer texts per market and language, versioned exactly as
-- `disclaimers` (whose channel CHECK can't take 'pgm' without a rebuild).
-- A market without approved PGM texts uses its OSMM ones.
CREATE TABLE pgm_disclaimers (
	id TEXT PRIMARY KEY,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	variant TEXT NOT NULL DEFAULT 'default',
	body TEXT NOT NULL,
	badge_file_id TEXT REFERENCES compliance_files (id) ON DELETE RESTRICT,
	ai_label_file_id TEXT REFERENCES compliance_files (id) ON DELETE RESTRICT,
	version INTEGER NOT NULL CHECK (version > 0),
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
	approved_by TEXT,
	approved_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (market_id, variant, version)
);
CREATE UNIQUE INDEX pgm_disclaimers_one_approved
	ON pgm_disclaimers (market_id, variant) WHERE status = 'approved';
