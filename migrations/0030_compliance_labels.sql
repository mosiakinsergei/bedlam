-- Compliance images shared by every market (owner, 2026-10-14): the AI
-- label is one image for all European markets, not a per-market upload.
-- Stored in private R2 like the market badges.
CREATE TABLE shared_compliance_files (
	id TEXT PRIMARY KEY,
	kind TEXT NOT NULL CHECK (kind IN ('ai_label')),
	display_label TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	width INTEGER,
	height INTEGER,
	inline_preview INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE UNIQUE INDEX shared_compliance_files_kind ON shared_compliance_files (kind);

-- Whether the AI label applies in the market (European markets). A campaign
-- still switches it on; it then shows before the market's badges.
ALTER TABLE markets ADD COLUMN ai_label INTEGER NOT NULL DEFAULT 0 CHECK (ai_label IN (0, 1));
UPDATE markets SET ai_label = 1 WHERE code IN ('dk', 'es', 'gr', 'ro', 'se');
