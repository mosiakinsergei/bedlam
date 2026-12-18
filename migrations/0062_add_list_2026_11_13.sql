-- The ADD team's list as of 2026-11-13 ("Marketing Offers, Disclaimers &
-- Rules": the OffersDisclaimers and Text Rules sheets), brought into the
-- library (owner, 2026-11-16). Texts are the sheet's own cells, without the
-- "(ADD … LOGO)" markers: logos are the market's badges. Data only and
-- additive: previews share this database. A changed disclaimer gets a new
-- approved version, keeping its badge, and the old one is retired by id (the
-- version in use on 2026-11-16; any other is left alone).

-- Disclaimers that changed ----------------------------------------------------
-- Sweden PSMM: "upp till 2 500 kr", with the space the Text Rules ask for.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'se')
	AND id = '7817a7265dc8aebd90bc7fd0e9932096';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'18+. Bonus 100% upp till 2 500 kr gäller nya kunder. Min insättning 100 kr. Max bonus 2 500 kr, gäller 60 dgr, oms krav 20x (bonus + insättning). Vissa spel bidrar inte eller bidrar mindre till omsättningskraven. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.',
		(SELECT badge_file_id FROM disclaimers WHERE id = '7817a7265dc8aebd90bc7fd0e9932096'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '7817a7265dc8aebd90bc7fd0e9932096'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'se'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');
-- Denmark PSMM: "Stopspillet.dk" with a capital, as the list writes it.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'dk')
	AND id = 'dc2563182465b25303a22fe2a95f1315';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'18+. 100% op til maks. 1.000 kr. i bonus. Kun nye kunder. Min. indbetaling: 100 kr. Gennemspilskrav: 10x indbetaling + bonusbeløb inden 60 dage, fx. (1.000 kr. + 1.000 kr.) x 10 = 20.000 kr. Maks. indsats med bonus: 36 kr. Overskridelse annullerer bonus og gevinster. Visse spil bidrager ikke eller bidrager mindre til gennemspilning. Alle regler & vilkår gælder. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS.',
		(SELECT badge_file_id FROM disclaimers WHERE id = 'dc2563182465b25303a22fe2a95f1315'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = 'dc2563182465b25303a22fe2a95f1315'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'dk'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');
-- New Jersey PSMM: "+ up to 500 Bonus Spins." and the full stop after "Bonus spins".
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'us-nj')
	AND id = 'e9e7740c-4712-4233-a09f-b2bd2035e0c1';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler. | New players only | Min. $20 deposit | 110% up to $1,100 + up to 500 Bonus Spins. | 30x wagering on Bonus Bet winnings and 30x wagering on Bonus spins. | 30-day expiry | T&C''s Apply.',
		(SELECT badge_file_id FROM disclaimers WHERE id = 'e9e7740c-4712-4233-a09f-b2bd2035e0c1'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = 'e9e7740c-4712-4233-a09f-b2bd2035e0c1'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');
-- New Jersey OSMM: "T&C's Apply."
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'us-nj')
	AND id = '95a21a1e78e6ef07a343b4981fc8ca36';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler. T&C''s Apply.',
		(SELECT badge_file_id FROM disclaimers WHERE id = '95a21a1e78e6ef07a343b4981fc8ca36'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '95a21a1e78e6ef07a343b4981fc8ca36'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');
-- Mexico PSMM: "HASTA $40,000", the sign before the amount.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'mx')
	AND id = '2551e4851cfc039ecd0432d9e83f015c';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'PRODUCCIONES MÓVILES S.A. DE C.V., PERMISIONARIA EN MATERIA DE JUEGOS Y SORTEOS CONFORME AL PERMISO DGAJS/SCEVF/P-06/2005-TER Y AL OFICIO DE AUTORIZACIÓN SG/SSCPPSAR/DGJS/0192/2026 DE LA PROMOCIÓN: BONO DE BIENVENIDA 330 % HASTA $40,000 + 150 GIROS GRATIS VIGENCIA DE AUTORIZACIÓN HASTA EL 31 DE DICIEMBRE DE 2026. PROMOCIÓN PERSONAL E INTRANSFERIBLE. JUEGUE RESPONSABLEMENTE. EL PRINCIPAL PROPÓSITO ES EL ENTRETENIMIENTO, LA DIVERSIÓN Y EL ESPARCIMIENTO. +18',
		(SELECT badge_file_id FROM disclaimers WHERE id = '2551e4851cfc039ecd0432d9e83f015c'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '2551e4851cfc039ecd0432d9e83f015c'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'mx'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');
-- Chile: the Spanish line only, on both channels.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'cl')
	AND id = '103a06ec-6c9f-405b-b38b-a7ebb55e8ec9';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'18+ | Juega con responsabilidad',
		(SELECT badge_file_id FROM disclaimers WHERE id = '103a06ec-6c9f-405b-b38b-a7ebb55e8ec9'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '103a06ec-6c9f-405b-b38b-a7ebb55e8ec9'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'cl'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'cl')
	AND id = 'a1d3de1a-26d1-4a79-9909-23f7f823cad1';
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'18+ | Juega con responsabilidad',
		(SELECT badge_file_id FROM disclaimers WHERE id = 'a1d3de1a-26d1-4a79-9909-23f7f823cad1'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = 'a1d3de1a-26d1-4a79-9909-23f7f823cad1'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'cl'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');

-- Disclaimers the library did not have ------------------------------------------
-- Mexico without a welcome offer (OSMM, and any ad without an offer).
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'PRODUCCIONES MÓVILES S.A. DE C.V., PERMISIONARIA EN MATERIA DE JUEGOS Y SORTEOS CONFORME AL PERMISO DGAJS/SCEVF/P-06/2005-TER Y AL OFICIO DE AUTORIZACIÓN SG/SSCPPSAR/DGJS/0192/2026 VIGENCIA DE AUTORIZACIÓN HASTA EL 31 DE DICIEMBRE DE 2026. PROMOCIÓN PERSONAL E INTRANSFERIBLE. JUEGUE RESPONSABLEMENTE. EL PRINCIPAL PROPÓSITO ES EL ENTRETENIMIENTO, LA DIVERSIÓN Y EL ESPARCIMIENTO. +18',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'mx'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');
-- Greece: animations and video are the standard text; static ads have their own.
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'21+ | ΚΙΝΔΥΝΟΣ ΕΘΙΣΜΟΥ & ΑΠΩΛΕΙΑΣ ΠΕΡΙΟΥΣΙΑΣ | ΠΑΙΞΕ ΥΠΕΥΘΥΝΑ',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'gr'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'statics',
		'21+ | ΠΑΙΞΕ ΥΠΕΥΘΥΝΑ',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'statics'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'gr'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'statics' AND status = 'approved');
-- Sport ads that show odds: New Jersey (OSMM) and Ontario (both channels, which share their text).
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'sport-odds',
		'21+, NJ Only. Odds are subject to change. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler. T&C''s Apply.',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'sport-odds'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'sport-odds' AND status = 'approved');
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'sport-odds',
		'19+, ON Only. Odds are subject to change. Play Responsibly. Gambling problem? Contact ConnexOntario at 1-866-531-2600.',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'sport-odds'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'ca-on'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'sport-odds' AND status = 'approved');
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'sport-odds',
		'19+, ON Only. Odds are subject to change. Play Responsibly. Gambling problem? Contact ConnexOntario at 1-866-531-2600.',
		NULL,
		NULL,
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'sport-odds'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'ca-on'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'sport-odds' AND status = 'approved');
-- Spain: the three harm warnings of 13.11, to rotate across videos and banners
-- (one per ad). The texts only: the white warning box they must sit in is the
-- layout's work. The earlier texts stay until that box is drawn.
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-1',
		'La ludopatía es un riesgo del juego. Solo para mayores de 18 años. www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-1' AND status = 'approved');
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-2',
		'La probabilidad de ser un jugador que pierde dinero es del 75 %. Solo para mayores de 18 años. www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-2' AND status = 'approved');
INSERT INTO disclaimers (id, market_id, channel, variant, body, badge_file_id, ai_label_file_id, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'warning-3',
		'Las pérdidas del total de jugadores superan en 4 veces sus ganancias. Solo para mayores de 18 años. www.juegoseguro.es',
		(SELECT badge_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT ai_label_file_id FROM disclaimers WHERE id = '849e625a-28a0-4157-b1d8-8a60fe7fa8ca'),
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'warning-3' AND status = 'approved');

-- Ontario: each brand's long disclaimer, for 30-second formats and any video
-- over 30 seconds. A brand's own text, picked per ad.
INSERT OR IGNORE INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'osmm', 'long',
		'MUST BE 19+ AND PHYSICALLY PRESENT IN ONTARIO. PLEASE PLAY RESPONSIBLY. IF YOU OR SOMEONE YOU KNOW HAS A GAMBLING PROBLEM, PLEASE CONTACT CONNEXONTARIO 24/7 AT 1-866-531-2600 TO SPEAK TO AN ADVISOR, FREE OF CHARGE. VISIT TOONIEBET.CA FOR TERMS & CONDITIONS.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'ToonieBet' WHERE m.code = 'ca-on';
INSERT OR IGNORE INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'psmm', 'long',
		'MUST BE 19+ AND PHYSICALLY PRESENT IN ONTARIO. PLEASE PLAY RESPONSIBLY. IF YOU OR SOMEONE YOU KNOW HAS A GAMBLING PROBLEM, PLEASE CONTACT CONNEXONTARIO 24/7 AT 1-866-531-2600 TO SPEAK TO AN ADVISOR, FREE OF CHARGE. VISIT TOONIEBET.CA FOR TERMS & CONDITIONS.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'ToonieBet' WHERE m.code = 'ca-on';
INSERT OR IGNORE INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'osmm', 'long',
		'MUST BE 19+ AND PHYSICALLY PRESENT IN ONTARIO. PLEASE PLAY RESPONSIBLY. IF YOU OR SOMEONE YOU KNOW HAS A GAMBLING PROBLEM, PLEASE CONTACT CONNEXONTARIO 24/7 AT 1-866-531-2600 TO SPEAK TO AN ADVISOR, FREE OF CHARGE. VISIT BETINIA.CA FOR TERMS & CONDITIONS.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Betinia' WHERE m.code = 'ca-on';
INSERT OR IGNORE INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'psmm', 'long',
		'MUST BE 19+ AND PHYSICALLY PRESENT IN ONTARIO. PLEASE PLAY RESPONSIBLY. IF YOU OR SOMEONE YOU KNOW HAS A GAMBLING PROBLEM, PLEASE CONTACT CONNEXONTARIO 24/7 AT 1-866-531-2600 TO SPEAK TO AN ADVISOR, FREE OF CHARGE. VISIT BETINIA.CA FOR TERMS & CONDITIONS.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Betinia' WHERE m.code = 'ca-on';

-- Welcome offers ---------------------------------------------------------------
-- Sweden: "2 500". Denmark: "OP TIL", the Danish word. Mexico: "HASTA".
UPDATE market_offers SET offer = 'Välkomstbonus Casino 100% upp till 2 500 KR',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = '8dee9d357c61d93147c04ff47f23c0f2' AND offer = 'Välkomstbonus Casino 100% upp till 2500 kr';
UPDATE market_offers SET offer = 'Velkomstbonus Casino 100% OP TIL 1.000 KR',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = 'd877a712725fe80363416a9969ebaf7b' AND offer = 'Velkomstbonus Casino 100% OP TILL 1.000 kr';
UPDATE market_offers SET offer = 'Velkomstbonus Sport 100% OP TIL 1.000 KR',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = 'a93f32597e9c5b3ad4cfcd1d727a14d9' AND offer = 'Velkomstbonus Sport 100% OP TILL 1.000 kr';
UPDATE market_offers SET offer = '330% HASTA $40,000 + 150 Giros Gratis',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = '750315dfbcad56c3a9361ab9ac43b84e' AND offer = '330% Hasta $40,000 + 150 Giros Gratis';
-- Mexico sport: also "SG/SSCPPSAR" in its terms (the slash was missing).
UPDATE market_offers SET offer = '100% HASTA $5,000',
	terms = 'PRODUCCIONES MÓVILES S.A. DE C.V., PERMISIONARIA EN MATERIA DE JUEGOS Y SORTEOS CONFORME AL PERMISO DGAJS/SCEVF/P-06/2005-TER Y AL OFICIO DE AUTORIZACIÓN SG/SSCPPSAR/DGJS/0192/2026 DE LA PROMOCIÓN: BONO DE BIENVENIDA 100% hasta $5,000 VIGENCIA DE AUTORIZACIÓN HASTA EL 31 DE DICIEMBRE DE 2026. PROMOCIÓN PERSONAL E INTRANSFERIBLE. JUEGUE RESPONSABLEMENTE. EL PRINCIPAL PROPÓSITO ES EL ENTRETENIMIENTO, LA DIVERSIÓN Y EL ESPARCIMIENTO. +18',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = '38dcb92ad8f473ad11e329ca934415e5' AND offer = '100% Hasta $5,000';
-- Sweden: Betinia's own sport offer.
INSERT OR IGNORE INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'sport',
		'Välkomstbonus Sport 100% upp till 1 000 kr',
		'18+. Bonus 100% upp till 1000 kr gäller nya kunder. Min insättning 100 kr. Max bonus 1000 kr, gäller 60 dgr, oms krav 6x (bonus + insättning) med min odds 1,8. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.', NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Betinia' WHERE m.code = 'se';
-- Chile had none. Their terms are the PSMM text.
INSERT OR IGNORE INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'UP TO $3.500.000 + 300 BONUS SPINS',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'cl';
INSERT OR IGNORE INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'UP TO $500.000 ON SPORTS EVENTS',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'cl';
-- Spain: the note now says what changed on 13.11.
UPDATE market_offers SET note = 'From 13.11 the disclaimer is one of three warnings, rotated 1-3 across videos and banners, in a white box at the bottom: full width, at least 15% of the height, Helvetica Bold, black text, 18 px black border; in video all the time or for at least the last 2 seconds. Must be on all materials before 5/12.',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id IN ('b3ab252afcc716a56ed58663482040bb', '2215d600b4220c74a7535d6a6bc3fc2c')
	AND note = 'Being updated soon; must be changed on all materials before 5/12.';

-- Text Rules ---------------------------------------------------------------------
-- New fixed rules (src/features/compliance/rules.ts); the app before this
-- change ignores ids it doesn't know.
UPDATE market_rules SET rules = json_insert(rules, '$[#]', 'no_now'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id IN (SELECT id FROM markets WHERE code IN ('se', 'dk'))
	AND rules NOT LIKE '%"no_now"%';
UPDATE market_rules SET rules = json_insert(rules, '$[#]', 'clock_12h'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id IN (SELECT id FROM markets WHERE code IN ('us-nj'))
	AND rules NOT LIKE '%"clock_12h"%';
UPDATE market_rules SET rules = json_insert(rules, '$[#]', 'dates_mdy'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id IN (SELECT id FROM markets WHERE code IN ('us-nj', 'ca-on'))
	AND rules NOT LIKE '%"dates_mdy"%';
UPDATE market_rules SET rules = json_insert(rules, '$[#]', 'american_odds'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id IN (SELECT id FROM markets WHERE code IN ('us-nj', 'ca-on', 'mx'))
	AND rules NOT LIKE '%"american_odds"%';
UPDATE market_rules SET rules = json_insert(rules, '$[#]', 'decimal_odds'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id IN (SELECT id FROM markets WHERE code IN ('ro'))
	AND rules NOT LIKE '%"decimal_odds"%';
-- Mexico: the win stays within the welcome offer, $40,000 on casino.
UPDATE market_rules SET notes = trim(notes || ' Wins on screen never above $40,000 on casino and $5,000 on sport.'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id = (SELECT id FROM markets WHERE code = 'mx') AND notes NOT LIKE '%40,000%';
INSERT OR IGNORE INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'osmm', 1, NULL, 40000, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration' FROM markets WHERE code = 'mx';
INSERT OR IGNORE INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'psmm', 1, NULL, 40000, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration' FROM markets WHERE code = 'mx';
-- Spain: the euro sign after the number ("500 €").
UPDATE market_locales SET amount_pattern = '{amount} €', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id = (SELECT id FROM markets WHERE code = 'es') AND amount_pattern = '{amount} EUR';
