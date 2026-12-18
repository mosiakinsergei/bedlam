-- Market rules (phase 4): which of the fixed rules (src/features/compliance/
-- rules.ts) apply in a market, and a free note, both given to the AI that
-- writes scripts, copy and image and video prompts. A missing row means no
-- rules yet. Additive: previews and production share this database.
CREATE TABLE market_rules (
	market_id TEXT PRIMARY KEY REFERENCES markets (id) ON DELETE RESTRICT,
	rules TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(rules)),
	notes TEXT NOT NULL DEFAULT '',
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL
);

-- From the owner's compliance documents (compliance/, 2026-10-15), one
-- statement per market (D1 limits compound SELECTs). Skipped for markets
-- that don't exist.
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["no_celebrities","no_flags_uniforms","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'A welcome offer may only appear where the ad is one click from the full terms (PSMM and OSMM are; app ads are not). PSMM shows no win amount; OSMM wins up to 100 kr.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'dk';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["no_welcome_offer","win_within_offer","no_celebrities","no_flags_uniforms","no_money_imagery","modest_clothing","no_win_promises","no_life_improvement","no_intelligence_claims","no_big_wins","canadian_spelling","clock_24h"]', 'Famous people only when they are the brand''s ambassadors. No $ signs anywhere. Screen recordings and app screenshots must not show an offer. Wins on screen stay under $1,000. Every word of the disclaimer must be readable.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'ca-on';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["win_within_offer","no_celebrities","no_flags_uniforms","no_money_imagery","modest_clothing","no_win_promises","no_life_improvement","no_intelligence_claims"]', '', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'ro';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["win_within_offer","no_celebrities","no_flags_uniforms","no_money_imagery","modest_clothing","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'Famous people only when they are the brand''s ambassadors. Wins on screen up to 500 EUR (approved by compliance). The ad must be clearly recognisable as advertising and identify the operator; protect minors and vulnerable people.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'es';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["no_celebrities","no_flags_uniforms","no_money_imagery","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'Famous people only when they are the brand''s ambassadors. Wins on screen never above 1,000 kr.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'se';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["win_within_offer","no_celebrities","no_money_imagery","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'Famous people only when they are the brand''s ambassadors.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'mx';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["win_within_offer","no_celebrities","no_real_money","modest_clothing","adult_characters","no_trademarks","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'Players are 21+; characters should look 25+. The disclaimer stays visible for the whole video. No excessive win amounts or exaggerated claims; wins on screen up to $1,100. Fine to say: "Download now", "Join here", "You could be our next winner", "Get casino rewards", "Tournaments and daily challenges". Gameplay and provider logos may show; real faces and characters may show.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'us-nj';
INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
SELECT id, '["win_within_offer","no_celebrities","no_money_imagery","no_win_promises","no_life_improvement","no_intelligence_claims"]', 'Famous people only when they are the brand''s ambassadors. The disclaimer is based on the Tobique licence and is required on every material.', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
FROM markets WHERE code = 'cl';
