-- Disclaimers and licence badges belong to a market's compliance rules, not
-- to a brand (owner, 2026-10-03). Replaces the brand-scoped `disclaimers`
-- table from 0009, which nothing had written to yet; the guard below stops
-- this migration if that is no longer true, so no disclaimer can be lost.
INSERT INTO write_guards (ok)
	SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM disclaimers)
		AND NOT EXISTS (SELECT 1 FROM brand_files WHERE kind = 'badge') THEN 1 ELSE 0 END;
DELETE FROM write_guards;
DROP TABLE disclaimers;

-- Compliance artwork per market, such as the regulator's licence badge.
CREATE TABLE compliance_files (
	id TEXT PRIMARY KEY,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('badge')),
	display_label TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	width INTEGER,
	height INTEGER,
	inline_preview INTEGER NOT NULL DEFAULT 0,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX compliance_files_market_idx ON compliance_files (market_id, kind, display_order);

-- Exact disclaimer text per market, channel and variant, versioned. At most
-- one approved version per combination; renders use only that one, for
-- every brand. {offer_pct}, {max_bonus} and similar placeholders are filled
-- from the campaign so the offer and its terms always agree.
CREATE TABLE disclaimers (
	id TEXT PRIMARY KEY,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	variant TEXT NOT NULL DEFAULT 'default',
	body TEXT NOT NULL,
	badge_file_id TEXT REFERENCES compliance_files (id) ON DELETE RESTRICT,
	version INTEGER NOT NULL CHECK (version > 0),
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
	approved_by TEXT,
	approved_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (market_id, channel, variant, version)
);
CREATE UNIQUE INDEX disclaimers_one_approved
	ON disclaimers (market_id, channel, variant) WHERE status = 'approved';
