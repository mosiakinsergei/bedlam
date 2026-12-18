-- Spain's warning box (owner's examples, 2026-11-16): the three warnings of
-- 0062 in the shape the box draws them, the harm message on the first line
-- and "Solo para mayores de 18 años · www.juegoseguro.es" on the second
-- (src/render/warning-box.ts). A text named `warning-…` is no longer picked
-- by a person: every ad of the market shows the box, a video each warning
-- in turn. New approved versions; the one-line versions of 0062 are retired
-- (by their exact text; any other is left alone). Data only, additive.

UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'warning-1'
	AND market_id = (SELECT id FROM markets WHERE code = 'es')
	AND body = 'La ludopatía es un riesgo del juego. Solo para mayores de 18 años. www.juegoseguro.es';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-1',
		'La ludopatía es un riesgo del juego' || char(10) || 'Solo para mayores de 18 años · www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1' ORDER BY version DESC LIMIT 1),
		(SELECT ai_label_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1' ORDER BY version DESC LIMIT 1),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1' AND status = 'approved');
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'warning-2'
	AND market_id = (SELECT id FROM markets WHERE code = 'es')
	AND body = 'La probabilidad de ser un jugador que pierde dinero es del 75 %. Solo para mayores de 18 años. www.juegoseguro.es';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-2',
		'La probabilidad de ser un jugador que pierde dinero es del 75 %' || char(10) || 'Solo para mayores de 18 años · www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2' ORDER BY version DESC LIMIT 1),
		(SELECT ai_label_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2' ORDER BY version DESC LIMIT 1),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2' AND status = 'approved');
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'warning-3'
	AND market_id = (SELECT id FROM markets WHERE code = 'es')
	AND body = 'Las pérdidas del total de jugadores superan en 4 veces sus ganancias. Solo para mayores de 18 años. www.juegoseguro.es';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-3',
		'Las pérdidas del total de jugadores superan en 4 veces sus ganancias' || char(10) || 'Solo para mayores de 18 años · www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3' ORDER BY version DESC LIMIT 1),
		(SELECT ai_label_file_id FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3' ORDER BY version DESC LIMIT 1),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3' AND status = 'approved');
