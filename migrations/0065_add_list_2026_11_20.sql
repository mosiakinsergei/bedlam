-- The ADD team's list as of 2026-11-20 ("Marketing Offers, Disclaimers &
-- Rules"), compared cell by cell with the copy of 2026-11-13 merged in 0062.
-- Data only and additive: previews share this database. Each change is
-- guarded by the exact text it replaces, so a person's later edit is left
-- alone.

-- Romania ------------------------------------------------------------------------
-- Every Romanian row now says the win shown may be up to 10000 RON (approved
-- by compliance on 2026-11-20). That replaces "never above the welcome
-- offer", which held sport ads to 500-800 RON.
UPDATE market_rules SET rules = (
		SELECT json_group_array(value) FROM json_each(market_rules.rules)
		WHERE value <> 'win_within_offer'
	),
	notes = trim(notes || ' Wins on screen up to 10.000 RON (approved by compliance, 2026-11-20).'),
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id = (SELECT id FROM markets WHERE code = 'ro')
	AND rules LIKE '%"win_within_offer"%';
INSERT OR IGNORE INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'osmm', 1, NULL, 10000, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration' FROM markets WHERE code = 'ro';
INSERT OR IGNORE INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'psmm', 1, NULL, 10000, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration' FROM markets WHERE code = 'ro';
-- Swiper's licence line: a "|" between the licence and "JOACĂ RESPONSABIL".
-- The ONJN logo and 18+ are the market's badges.
UPDATE brand_disclaimers SET body = 'LICENȚĂ: L1234101W001500 | JOACĂ RESPONSABIL',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE market_id = (SELECT id FROM markets WHERE code = 'ro')
	AND brand_id = (SELECT id FROM brands WHERE name = 'Swiper')
	AND body = 'LICENȚĂ: L1234101W001500 JOACĂ RESPONSABIL';

-- New Jersey sport (updated on 18.11): No Sweat Tokens instead of Lossback ----
UPDATE market_offers SET terms = '21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler.| New players only | Min. $20 deposit | 5 No Sweat Tokens + Up to $250 + 100 Bonus Spins | If your bet loses, receive 100% of your wager back as a Bonus Bet | Min. odds -150| 1x wagering on Bonus Bet winnings | 30-day expiry | T&C''s Apply.',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = '4c7a9038e95bfed695fa2b94dcd58eb5'
	AND terms = '21+, NJ Only. Play Responsibly. If you or someone you know has a gambling problem and wants help, call 1-800-Gambler.| New players only | Min. $20 deposit | 25% up to $250 Lossback on first 24hr losses | 1x wagering on bonus | 10-day expiry | T&C''s Apply.';

-- Sweden, Betinia sport: "1 000 kr" with the space the Text Rules ask for ----
UPDATE market_offers SET terms = '18+. Bonus 100% upp till 1 000 kr gäller nya kunder. Min insättning 100 kr. Max bonus 1 000 kr, gäller 60 dgr, oms krav 6x (bonus + insättning) med min odds 1,8. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.',
	revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_by = 'migration'
	WHERE id = '94a0d13dc0c79e931f51aa24de1d07d1'
	AND terms = '18+. Bonus 100% upp till 1000 kr gäller nya kunder. Min insättning 100 kr. Max bonus 1000 kr, gäller 60 dgr, oms krav 6x (bonus + insättning) med min odds 1,8. Spela ansvarsfullt. Stodlinjen.se. Spelpaus.se. Fullständiga villkor gäller.';
