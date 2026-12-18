-- Ad-automation pilot: brand kits, disclaimers, market locales and ad formats.
-- Additive only: no existing table or row changes. Nothing reads these
-- tables unless AUTOMATION_ENABLED is "true".

-- Files that belong to a brand: logos, the app screen for the phone mockup,
-- licence badges, fonts and reference ads. Stored in private R2.
CREATE TABLE brand_files (
	id TEXT PRIMARY KEY,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	kind TEXT NOT NULL CHECK (kind IN ('logo_light', 'logo_dark', 'app_screen', 'badge', 'font', 'reference')),
	display_label TEXT NOT NULL,
	object_key TEXT NOT NULL UNIQUE,
	original_filename TEXT NOT NULL,
	mime_type TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	width INTEGER,
	height INTEGER,
	-- 1 when the browser may show the file inline (raster image, inert SVG, MP4/WebM, font).
	inline_preview INTEGER NOT NULL DEFAULT 0,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);
CREATE INDEX brand_files_brand_idx ON brand_files (brand_id, kind, display_order);

-- Named text styles per brand and role. Sizes are pixels on a 1080 px wide
-- canvas; the renderer scales them per format.
CREATE TABLE text_styles (
	id TEXT PRIMARY KEY,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	role TEXT NOT NULL CHECK (role IN ('headline', 'subline', 'offer', 'win_counter', 'cta', 'disclaimer')),
	name TEXT NOT NULL,
	font_file_id TEXT REFERENCES brand_files (id) ON DELETE RESTRICT,
	font_weight INTEGER NOT NULL DEFAULT 700 CHECK (font_weight BETWEEN 100 AND 900),
	font_size INTEGER NOT NULL CHECK (font_size BETWEEN 8 AND 400),
	color TEXT NOT NULL,
	-- JSON array of 2-4 hex colours for a top-to-bottom fill gradient, or NULL.
	gradient TEXT,
	letter_case TEXT NOT NULL DEFAULT 'none' CHECK (letter_case IN ('none', 'upper', 'lower', 'title')),
	letter_spacing REAL NOT NULL DEFAULT 0,
	line_height REAL NOT NULL DEFAULT 1.1,
	stroke_color TEXT,
	stroke_width REAL NOT NULL DEFAULT 0,
	glow_color TEXT,
	glow_blur REAL NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (brand_id, name)
);
CREATE INDEX text_styles_brand_idx ON text_styles (brand_id, role);

-- Exact disclaimer text per brand, market, channel and variant, versioned.
-- At most one approved version per combination; renders use only that one.
-- {offer_pct}, {max_bonus} and similar placeholders are filled from the
-- campaign so the offer and its terms always agree.
CREATE TABLE disclaimers (
	id TEXT PRIMARY KEY,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	variant TEXT NOT NULL DEFAULT 'default',
	body TEXT NOT NULL,
	badge_file_id TEXT REFERENCES brand_files (id) ON DELETE RESTRICT,
	version INTEGER NOT NULL CHECK (version > 0),
	status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
	approved_by TEXT,
	approved_at TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (brand_id, market_id, channel, variant, version)
);
CREATE UNIQUE INDEX disclaimers_one_approved
	ON disclaimers (brand_id, market_id, channel, variant) WHERE status = 'approved';

-- Language and money formatting per market, for AI copy and rendered amounts.
CREATE TABLE market_locales (
	market_id TEXT PRIMARY KEY REFERENCES markets (id) ON DELETE CASCADE,
	language TEXT NOT NULL,
	currency TEXT NOT NULL,
	-- How an amount is written, with {amount} for the formatted number, e.g. "{amount} kr".
	amount_pattern TEXT NOT NULL,
	thousands_separator TEXT NOT NULL,
	decimal_separator TEXT NOT NULL,
	revision INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- The ad formats a pack renders, with safe zones per channel as JSON:
-- {"osmm": {"safe": [[x, y, w, h], ...], "offer": [x, y, w, h] | null, "disclaimer": [x, y, w, h] | null}, "psmm": {...}}
CREATE TABLE ad_formats (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	width INTEGER NOT NULL CHECK (width > 0),
	height INTEGER NOT NULL CHECK (height > 0),
	zones TEXT NOT NULL,
	display_order INTEGER NOT NULL DEFAULT 0,
	revision INTEGER NOT NULL DEFAULT 1,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- Measured from the owner's safe-zone PNGs (2026-10-03). Blue/red boxes are
-- the disclaimer area, purple is the PSMM offer/terms line. Stories have no
-- disclaimer box yet.
INSERT INTO ad_formats (id, name, width, height, zones, display_order, updated_at, updated_by) VALUES
	('square', '1:1', 1080, 1080,
		'{"osmm":{"safe":[[135,0,810,945]],"offer":null,"disclaimer":[0,945,1080,135]},"psmm":{"safe":[[135,0,810,945]],"offer":null,"disclaimer":[0,945,1080,135]}}',
		1, '2026-10-03T00:00:00.000Z', 'migration'),
	('portrait', '4:5', 1080, 1350,
		'{"osmm":{"safe":[[33,135,1014,1080]],"offer":null,"disclaimer":[0,1215,1080,135]},"psmm":{"safe":[[33,135,1014,1080]],"offer":null,"disclaimer":[0,1215,1080,135]}}',
		2, '2026-10-03T00:00:00.000Z', 'migration'),
	('landscape', '1.91:1', 1200, 628,
		'{"osmm":{"safe":[[24,115,1152,366],[310,24,580,91]],"offer":null,"disclaimer":[552,453,590,132]},"psmm":{"safe":[[24,115,1152,366],[310,24,580,91]],"offer":null,"disclaimer":[552,453,590,132]}}',
		3, '2026-10-03T00:00:00.000Z', 'migration'),
	('reels', 'Reels 9:16', 1080, 1920,
		'{"osmm":{"safe":[[60,150,960,869],[170,1019,740,398]],"offer":null,"disclaimer":[170,1417,740,135]},"psmm":{"safe":[[60,150,960,869],[170,1019,740,309]],"offer":[170,1328,740,99],"disclaimer":[170,1417,740,135]}}',
		4, '2026-10-03T00:00:00.000Z', 'migration'),
	('stories', 'Stories 9:16', 1080, 1920,
		'{"osmm":{"safe":[[65,145,951,1725]],"offer":null,"disclaimer":null},"psmm":{"safe":[[65,145,951,1432]],"offer":null,"disclaimer":null}}',
		5, '2026-10-03T00:00:00.000Z', 'migration');

-- Locales for the pilot markets, where those markets exist.
INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator, decimal_separator, updated_at, updated_by)
	SELECT id, 'da', 'DKK', '{amount} kr', '.', ',', '2026-10-03T00:00:00.000Z', 'migration' FROM markets WHERE code = 'dk';
INSERT INTO market_locales (market_id, language, currency, amount_pattern, thousands_separator, decimal_separator, updated_at, updated_by)
	SELECT id, 'sv', 'SEK', '{amount} kr', ' ', ',', '2026-10-03T00:00:00.000Z', 'migration' FROM markets WHERE code = 'se';
