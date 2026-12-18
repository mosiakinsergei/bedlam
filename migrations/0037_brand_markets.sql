-- The markets each brand runs in, so New campaign preselects a brand's only
-- market and lists its markets first. Edited by admins on the brand; every
-- market stays selectable for a campaign.
CREATE TABLE brand_markets (
	brand_id TEXT NOT NULL REFERENCES brands (id) ON DELETE CASCADE,
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE CASCADE,
	PRIMARY KEY (brand_id, market_id)
);
CREATE INDEX brand_markets_market_idx ON brand_markets (market_id);

-- The owner's list (2026-10-15), one pair per statement (D1 limits compound
-- SELECTs). Brands or markets not present are skipped.
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'CasinoMoto' AND m.code = 'dk';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'QuickCasino' AND m.code = 'se';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'ToonieBet' AND m.code = 'ca-on';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'TopBet' AND m.code = 'ro';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Swiper' AND m.code = 'ro';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'ca-on';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'cl';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'dk';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'es';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'mx';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'ro';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'se';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Betinia' AND m.code = 'us-nj';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'CampoBet' AND m.code = 'dk';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'CampoBet' AND m.code = 'se';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'CampoBet' AND m.code = 'mx';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'ElaBet' AND m.code = 'gr';
INSERT OR IGNORE INTO brand_markets (brand_id, market_id) SELECT b.id, m.id FROM brands b, markets m WHERE b.name = 'Don RO' AND m.code = 'ro';
