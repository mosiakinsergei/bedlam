-- Offers and disclaimers from the ADD team's validated list (owner,
-- 2026-11-02, "Materials from ADD Team for validation - Offers_Disclaimers").
-- Additive only: previews share this database.
--
-- A brand's own disclaimer in a market. Compliance belongs to markets; the
-- one exception is a licence that differs per brand (Romania: TopBet and
-- Swiper hold other licences or wording than Don). The brand's text replaces
-- the market's for the same channel and language in its campaigns and
-- Resizer exports. The app before this migration never reads it.
CREATE TABLE brand_disclaimers (
	id TEXT PRIMARY KEY,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	variant TEXT NOT NULL DEFAULT 'default',
	body TEXT NOT NULL,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	UNIQUE (market_id, brand_id, channel, variant)
);
CREATE INDEX brand_disclaimers_brand_idx ON brand_disclaimers (brand_id);

-- The approved welcome offers per market and product, for the Disclaimers
-- page everyone copies from. `brand_id` NULL is every brand's offer in the
-- market; a brand row replaces it for that brand. A casino offer's terms are
-- the market's (or brand's) PSMM disclaimer, the text campaigns use, so it
-- stores none; a sport offer carries its own terms (NULL: the PSMM text).
-- `note` is the ADD team's comment, such as a pending update.
CREATE TABLE market_offers (
	id TEXT PRIMARY KEY,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	brand_id TEXT REFERENCES brands (id) ON DELETE RESTRICT,
	product TEXT NOT NULL CHECK (product IN ('casino', 'sport')),
	offer TEXT NOT NULL,
	terms TEXT,
	note TEXT,
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	CHECK (product = 'sport' OR terms IS NULL)
);
CREATE UNIQUE INDEX market_offers_one
	ON market_offers (market_id, coalesce(brand_id, ''), product);
CREATE INDEX market_offers_brand_idx ON market_offers (brand_id);

-- Disclaimer texts that changed: a new approved version, the old one retired
-- (by id, the version reviewed on 2026-11-02; any other is left alone).
-- Sweden PSMM: "upp till 2500 kr" as the list writes it, and without the
-- invisible line separator (U+2028) the old text carried.
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'psmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'se')
	AND id = '90ac2147-9435-416b-a818-9efb076d3fbf';
INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'18+. Bonus 100% upp till 2500 kr gäller nya kunder. Min insättning 100 kr. Max bonus 2 500 kr, gäller 60 dgr, oms krav 20x (bonus + insättning). Vissa spel bidrar inte eller bidrar mindre till omsättningskraven. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.',
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'se'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');

-- New Jersey OSMM: "T&C's apply."
UPDATE disclaimers SET status = 'retired', revision = revision + 1,
	updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE status = 'approved' AND channel = 'osmm' AND variant = 'default'
	AND market_id = (SELECT id FROM markets WHERE code = 'us-nj')
	AND id = '0c1d9dfe-0b8e-4a4d-8bc5-5e409096e669';
INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'osmm', 'default',
		'21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler. T&C''s apply.',
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'osmm' AND variant = 'default' AND status = 'approved');

-- Mexico had none: its casino welcome offer's terms become the PSMM text.
INSERT INTO disclaimers (id, market_id, channel, variant, body, version, status, approved_by, approved_at, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, 'psmm', 'default',
		'PRODUCCIONES MÓVILES S.A. DE C.V., PERMISIONARIA EN MATERIA DE JUEGOS Y SORTEOS CONFORME AL PERMISO DGAJS/SCEVF/P-06/2005-TER Y AL OFICIO DE AUTORIZACIÓN SG/SSCPPSAR/DGJS/0192/2026 DE LA PROMOCIÓN: BONO DE BIENVENIDA 330 % HASTA 40,000 $ + 150 GIROS GRATIS VIGENCIA DE AUTORIZACIÓN HASTA EL 31 DE DICIEMBRE DE 2026. PROMOCIÓN PERSONAL E INTRANSFERIBLE. JUEGUE RESPONSABLEMENTE. EL PRINCIPAL PROPÓSITO ES EL ENTRETENIMIENTO, LA DIVERSIÓN Y EL ESPARCIMIENTO. +18',
		(SELECT coalesce(max(version), 0) + 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default'),
		'approved', 'migration', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'mx'
	AND NOT EXISTS (SELECT 1 FROM disclaimers WHERE market_id = m.id AND channel = 'psmm' AND variant = 'default' AND status = 'approved');

-- Romania: Don's licence stays the market's text; TopBet and Swiper get their own.
INSERT INTO brand_disclaimers (id, market_id, brand_id, channel, variant, body, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, c.channel, 'default', t.body,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m
	JOIN (SELECT 'TopBet' AS brand, 'L1254520W001667 ♣ JOACĂ RESPONSABIL' AS body
		UNION ALL SELECT 'Swiper', 'LICENȚĂ: L1234101W001500 JOACĂ RESPONSABIL') t
	JOIN brands b ON b.name = t.brand
	JOIN (SELECT 'osmm' AS channel UNION ALL SELECT 'psmm') c
	WHERE m.code = 'ro';

-- Welcome offers, one INSERT each (D1 refuses long compound SELECTs).
-- Line breaks are where the list breaks the offer. A named brand that
-- doesn't exist adds nothing.
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'Välkomstbonus Casino 100% upp till 2500 kr',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'se';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'Välkomstbonus Sport 100% upp till 500 kr',
		'18+. Bonus 100% upp till 500 kr gäller nya kunder. Min insättning 100 kr. Max bonus 500 kr, gäller 60 dgr, oms krav 6x (bonus + insättning) med min odds 1,8. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.', NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'se';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'Velkomstbonus Casino 100% OP TILL 1.000 kr',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'dk';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'Velkomstbonus Sport 100% OP TILL 1.000 kr',
		'18+. 100% op til maks. 1.000 kr. i bonus. Kun nye spillere, kun én gang pr. husstand. Min. indbetaling: 100 kr. Maks. bonus: 1.000 kr. Omsætningskrav: 5x indbetaling + bonusbeløb inden 60 dage, fx. (1.000 kr. + 1.000 kr.) x 5 = 10.000 kr. Min. odds: 1,50. Alle regler & vilkår gælder. Spil ansvarligt. Stopspillet.dk. Udeluk dig via ROFUS.', NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'dk';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'110% UP TO $1,100 + 500 BONUS SPINS',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'UP TO $250 + 100 BONUS SPINS' || char(10) || 'NO SWEAT TOKENS ON FIRST 5 BETS',
		'21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler.| New players only | Min. $20 deposit | 25% up to $250 Lossback on first 24hr losses | 1x wagering on bonus | 10-day expiry | T&C''s Apply.', NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'us-nj';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'BONO DE BIENVENIDA CASINO' || char(10) || '100% HASTA 300 €' || char(10) || '+ HASTA 50 TIRADAS GRATIS',
		NULL, 'Being updated soon; must be changed on all materials before 5/12.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'BONO DE BIENVENIDA DEPORTES' || char(10) || '100% HASTA 200 €' || char(10) || 'EN EVENTOS DEPORTIVOS',
		NULL, 'Being updated soon; must be changed on all materials before 5/12.',
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'es';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'casino',
		'Bonus de bun Venit' || char(10) || '100% până la 6.000 RON + 500 ROTIRI GRATUITE',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Don RO' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'sport',
		'100% până la 500 RON',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Don RO' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'casino',
		'Bonus de bun Venit' || char(10) || '100% până la 3.000 RON + 400 RG',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'TopBet' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'sport',
		'100% până la 800 RON',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'TopBet' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'casino',
		'Bonus de bun Venit' || char(10) || 'Până la 16.000 RON și 600 de Rotiri FĂRĂ RULAJ',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Swiper' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, b.id, 'sport',
		'Bonus Sport de Bun Venit' || char(10) || '100% până la 500 RON',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m JOIN brands b ON b.name = 'Swiper' WHERE m.code = 'ro';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'casino',
		'330% Hasta $40,000 + 150 Giros Gratis',
		NULL, NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'mx';
INSERT INTO market_offers (id, market_id, brand_id, product, offer, terms, note, created_at, updated_at, updated_by)
	SELECT lower(hex(randomblob(16))), m.id, NULL, 'sport',
		'100% Hasta $5,000',
		'PRODUCCIONES MÓVILES S.A. DE C.V., PERMISIONARIA EN MATERIA DE JUEGOS Y SORTEOS CONFORME AL PERMISO DGAJS/SCEVF/P-06/2005-TER Y AL OFICIO DE AUTORIZACIÓN SG SSCPPSAR/DGJS/0192/2026 DE LA PROMOCIÓN: BONO DE BIENVENIDA 100% hasta $5,000 VIGENCIA DE AUTORIZACIÓN HASTA EL 31 DE DICIEMBRE DE 2026. PROMOCIÓN PERSONAL E INTRANSFERIBLE. JUEGUE RESPONSABLEMENTE. EL PRINCIPAL PROPÓSITO ES EL ENTRETENIMIENTO, LA DIVERSIÓN Y EL ESPARCIMIENTO. +18', NULL,
		strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets m WHERE m.code = 'mx';
