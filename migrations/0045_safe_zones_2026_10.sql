-- The owner's video sizes and safe zones (2026-10-23, docs/safe-zones.md),
-- measured from the PNGs in the owner's safe-zone pack. These are the ONLY
-- valid channel x format pairs:
--   PSMM: Stories 1080x1920, Reels 1080x1920, Post 1080x1350, Post 1080x1080
--   OSMM: Reels 1080x1920, Stories 1080x1920
--   PGM:  YouTube 1920x1080
-- OSMM loses 1:1 and 4:5; 1200x628 is gone for every channel.
--
-- Data only and additive: one nullable column, UPDATEs of existing rows by
-- id, one INSERT. Nothing is dropped or deleted: campaign_renders and
-- static_renders keep their format_id references (including 1200x628), and
-- their stored specs are untouched, so old files still list and download.
--
-- `channels` records which channels may use a format; '[]' is legacy. It
-- mirrors VALID_FORMATS in src/features/automation/formats.ts, which is
-- what the app checks, so the app is right before and after this runs.
-- Zones for a channel a format no longer serves (OSMM in 1:1 and 4:5, both
-- channels in 1200x628) are left exactly as they were, so the app version
-- running before this deploy still reads every row.
ALTER TABLE ad_formats ADD COLUMN channels TEXT CHECK (channels IS NULL OR json_valid(channels));

-- PSMM Post 1:1 (PSMM_1080x1080_Post.png): 33 px unsafe on every side; the
-- disclaimer sits anywhere inside the safe zone. OSMM zones kept as legacy.
UPDATE ad_formats SET
	name = 'Post 1:1',
	channels = '["psmm"]',
	zones = json_set(zones, '$.psmm', json('{"safe":[[33,33,1014,1014]],"offer":null,"disclaimer":null}')),
	display_order = 4,
	revision = revision + 1,
	updated_at = '2026-10-23T00:00:00.000Z',
	updated_by = 'migration'
WHERE id = 'square';

-- PSMM Post 4:5 (PSMM_1080x1350_Post.png): 33 px unsafe on every side.
UPDATE ad_formats SET
	name = 'Post 4:5',
	channels = '["psmm"]',
	zones = json_set(zones, '$.psmm', json('{"safe":[[33,33,1014,1284]],"offer":null,"disclaimer":null}')),
	display_order = 3,
	revision = revision + 1,
	updated_at = '2026-10-23T00:00:00.000Z',
	updated_by = 'migration'
WHERE id = 'portrait';

-- Reels (PSMM_1080x1920_Reels.png, OSMM_1080x1920_Reels.png): a wide upper
-- area, a narrower column below it (the platform's buttons sit right, the
-- caption below) and the red disclaimer box at the bottom of the column.
-- No separate offer box any more. OSMM's cover: what the profile grid
-- shows of a static Reels cover (4:5 centre crop, OSMM guide).
UPDATE ad_formats SET
	name = 'Reels 9:16',
	channels = '["osmm","psmm"]',
	zones = json_set(zones,
		'$.osmm', json('{"safe":[[60,222,960,806],[170,1028,740,507]],"offer":null,"disclaimer":[170,1535,740,135],"cover":[0,285,1080,1350]}'),
		'$.psmm', json('{"safe":[[60,119,960,888],[170,1007,740,355]],"offer":null,"disclaimer":[170,1362,740,118]}')),
	display_order = 2,
	revision = revision + 1,
	updated_at = '2026-10-23T00:00:00.000Z',
	updated_by = 'migration'
WHERE id = 'reels';

-- Stories (PSMM_1080x1920_Stories.png, OSMM_1080x1920_Stories.png): OSMM
-- carries no brand logo and has no disclaimer box; PSMM's disclaimer sits
-- in the red band, inside the safe zone's side margins.
UPDATE ad_formats SET
	name = 'Stories 9:16',
	channels = '["osmm","psmm"]',
	zones = json_set(zones,
		'$.osmm', json('{"safe":[[65,145,950,1725]],"offer":null,"disclaimer":null,"brandLogo":false}'),
		'$.psmm', json('{"safe":[[65,145,950,1432]],"offer":null,"disclaimer":[65,1741,950,141]}')),
	display_order = 1,
	revision = revision + 1,
	updated_at = '2026-10-23T00:00:00.000Z',
	updated_by = 'migration'
WHERE id = 'stories';

-- 1200x628: no channel uses it any more. Zones untouched for old renders.
UPDATE ad_formats SET
	name = '1.91:1 (legacy)',
	channels = '[]',
	display_order = 9,
	revision = revision + 1,
	updated_at = '2026-10-23T00:00:00.000Z',
	updated_by = 'migration'
WHERE id = 'landscape';

-- PGM YouTube in-stream 16:9 (1920x1080_YouTube.png): the player's chips
-- and buttons in the four corners are unsafe; the disclaimer goes in the
-- bottom gap between them. Campaigns can't be made for PGM yet, so nothing
-- renders this format until they can.
INSERT OR IGNORE INTO ad_formats (id, name, width, height, zones, display_order, updated_at, updated_by, channels) VALUES
	('youtube', 'YouTube 16:9', 1920, 1080,
		'{"pgm":{"safe":[[644,0,1073,133],[644,133,1276,50],[0,183,1920,675]],"offer":null,"disclaimer":[705,858,871,222]}}',
		5, '2026-10-23T00:00:00.000Z', 'migration', '["pgm"]');
