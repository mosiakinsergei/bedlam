-- Merge master-list typos "Pirot 4" / "Pirot 5" into ELK Studios' Pirots 4 /
-- Pirots 5 (confirmed by the owner on 2026-10-02). Every statement is keyed by
-- slug, so this is a no-op on a database that never imported the typo rows.
--
-- For each typo game: rename it when the correct game does not exist yet;
-- otherwise move its rankings, content and icon to the correct game, keep the
-- better position where both are ranked in one market (recompacting that
-- list), record the typo as a search alias, and delete the typo row.

INSERT INTO providers (id, slug, name, normalized_name, aliases, created_at, updated_at, updated_by)
SELECT lower(hex(randomblob(16))), 'elk-studios', 'ELK Studios', 'elk studios', '[]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
WHERE EXISTS (SELECT 1 FROM games WHERE slug IN ('pirot-4', 'pirot-5'))
ON CONFLICT DO NOTHING;

-- Pirot 4 → Pirots 4
UPDATE games SET name = 'Pirots 4', slug = 'pirots-4',
	provider_id = (SELECT id FROM providers WHERE normalized_name = 'elk studios'),
	aliases = json_insert(aliases, '$[#]', 'Pirot 4'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE slug = 'pirot-4' AND NOT EXISTS (SELECT 1 FROM games WHERE slug = 'pirots-4');

UPDATE markets SET ranking_revision = ranking_revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE id IN (SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4') INTERSECT SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-4'));
UPDATE market_games SET rank = rank + 1000000 WHERE market_id IN (SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4') INTERSECT SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-4'));
UPDATE market_games SET rank = rank + 2000000 WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4') AND rank > 1000000;
UPDATE market_games SET rank = (SELECT MIN(market_games.rank, d.rank - 2000000) FROM market_games d WHERE d.market_id = market_games.market_id AND d.game_id = (SELECT id FROM games WHERE slug = 'pirot-4'))
WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-4') AND rank > 1000000;
DELETE FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4') AND rank > 1000000;
UPDATE market_games SET rank = r.n
FROM (SELECT market_id, game_id, ROW_NUMBER() OVER (PARTITION BY market_id ORDER BY rank) AS n FROM market_games WHERE rank > 1000000) AS r
WHERE market_games.market_id = r.market_id AND market_games.game_id = r.game_id;
UPDATE market_games SET game_id = (SELECT id FROM games WHERE slug = 'pirots-4') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4');

UPDATE assets SET game_id = (SELECT id FROM games WHERE slug = 'pirots-4') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4');
UPDATE screencast_links SET game_id = (SELECT id FROM games WHERE slug = 'pirots-4') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4');
UPDATE projects SET game_id = (SELECT id FROM games WHERE slug = 'pirots-4') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-4');
UPDATE games SET (icon_key, icon_content_type, logo_key, logo_content_type) =
	(SELECT icon_key, icon_content_type, logo_key, logo_content_type FROM games WHERE slug = 'pirot-4')
WHERE slug = 'pirots-4' AND icon_key IS NULL AND logo_key IS NULL AND EXISTS (SELECT 1 FROM games WHERE slug = 'pirot-4');
INSERT INTO storage_orphans (object_key, reason, created_at)
SELECT k, 'merged duplicate game icon', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT icon_key AS k FROM games WHERE slug = 'pirot-4' UNION SELECT logo_key FROM games WHERE slug = 'pirot-4')
WHERE k IS NOT NULL AND NOT EXISTS (SELECT 1 FROM games g WHERE g.slug = 'pirots-4' AND k IN (g.icon_key, g.logo_key))
ON CONFLICT DO NOTHING;
UPDATE games SET
	aliases = json_insert(aliases, '$[#]', 'Pirot 4'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE slug = 'pirots-4' AND EXISTS (SELECT 1 FROM games WHERE slug = 'pirot-4');
DELETE FROM games WHERE slug = 'pirot-4';

-- Pirot 5 → Pirots 5
UPDATE games SET name = 'Pirots 5', slug = 'pirots-5',
	provider_id = (SELECT id FROM providers WHERE normalized_name = 'elk studios'),
	aliases = json_insert(aliases, '$[#]', 'Pirot 5'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE slug = 'pirot-5' AND NOT EXISTS (SELECT 1 FROM games WHERE slug = 'pirots-5');

UPDATE markets SET ranking_revision = ranking_revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE id IN (SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5') INTERSECT SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-5'));
UPDATE market_games SET rank = rank + 1000000 WHERE market_id IN (SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5') INTERSECT SELECT market_id FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-5'));
UPDATE market_games SET rank = rank + 2000000 WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5') AND rank > 1000000;
UPDATE market_games SET rank = (SELECT MIN(market_games.rank, d.rank - 2000000) FROM market_games d WHERE d.market_id = market_games.market_id AND d.game_id = (SELECT id FROM games WHERE slug = 'pirot-5'))
WHERE game_id = (SELECT id FROM games WHERE slug = 'pirots-5') AND rank > 1000000;
DELETE FROM market_games WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5') AND rank > 1000000;
UPDATE market_games SET rank = r.n
FROM (SELECT market_id, game_id, ROW_NUMBER() OVER (PARTITION BY market_id ORDER BY rank) AS n FROM market_games WHERE rank > 1000000) AS r
WHERE market_games.market_id = r.market_id AND market_games.game_id = r.game_id;
UPDATE market_games SET game_id = (SELECT id FROM games WHERE slug = 'pirots-5') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5');

UPDATE assets SET game_id = (SELECT id FROM games WHERE slug = 'pirots-5') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5');
UPDATE screencast_links SET game_id = (SELECT id FROM games WHERE slug = 'pirots-5') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5');
UPDATE projects SET game_id = (SELECT id FROM games WHERE slug = 'pirots-5') WHERE game_id = (SELECT id FROM games WHERE slug = 'pirot-5');
UPDATE games SET (icon_key, icon_content_type, logo_key, logo_content_type) =
	(SELECT icon_key, icon_content_type, logo_key, logo_content_type FROM games WHERE slug = 'pirot-5')
WHERE slug = 'pirots-5' AND icon_key IS NULL AND logo_key IS NULL AND EXISTS (SELECT 1 FROM games WHERE slug = 'pirot-5');
INSERT INTO storage_orphans (object_key, reason, created_at)
SELECT k, 'merged duplicate game icon', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (SELECT icon_key AS k FROM games WHERE slug = 'pirot-5' UNION SELECT logo_key FROM games WHERE slug = 'pirot-5')
WHERE k IS NOT NULL AND NOT EXISTS (SELECT 1 FROM games g WHERE g.slug = 'pirots-5' AND k IN (g.icon_key, g.logo_key))
ON CONFLICT DO NOTHING;
UPDATE games SET
	aliases = json_insert(aliases, '$[#]', 'Pirot 5'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
WHERE slug = 'pirots-5' AND EXISTS (SELECT 1 FROM games WHERE slug = 'pirot-5');
DELETE FROM games WHERE slug = 'pirot-5';

-- The typo rows were the only games attributed to these providers.
DELETE FROM providers WHERE normalized_name = 'alchemy gaming' AND NOT EXISTS (SELECT 1 FROM games g WHERE g.provider_id = providers.id);
