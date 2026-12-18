-- How large a win an ad may show on screen, per market and channel (owner,
-- 2026-10-06). A missing row means the market has no rule yet. `shows_win`
-- 0 means no win amount may appear at all: the gameplay ends before the win
-- and no popup is drawn. Amounts are whole numbers without currency.
CREATE TABLE win_limits (
	market_id TEXT NOT NULL REFERENCES markets (id) ON DELETE RESTRICT,
	channel TEXT NOT NULL CHECK (channel IN ('osmm', 'psmm')),
	shows_win INTEGER NOT NULL DEFAULT 1 CHECK (shows_win IN (0, 1)),
	min_amount INTEGER CHECK (min_amount IS NULL OR min_amount > 0),
	max_amount INTEGER CHECK (max_amount IS NULL OR max_amount > 0),
	revision INTEGER NOT NULL DEFAULT 1,
	created_at TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	updated_by TEXT NOT NULL,
	PRIMARY KEY (market_id, channel),
	CHECK (min_amount IS NULL OR max_amount IS NULL OR min_amount <= max_amount)
);

-- The owner's rules: Sweden 900-1000 on both channels, Denmark OSMM up to
-- 100, Denmark PSMM no win at all. Skipped for markets that don't exist.
INSERT INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, ch.channel, 1, 900, 1000, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets, (SELECT 'osmm' AS channel UNION ALL SELECT 'psmm') AS ch WHERE code = 'se';
INSERT INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'osmm', 1, NULL, 100, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets WHERE code = 'dk';
INSERT INTO win_limits (market_id, channel, shows_win, min_amount, max_amount, created_at, updated_at, updated_by)
	SELECT id, 'psmm', 0, NULL, NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'migration'
	FROM markets WHERE code = 'dk';
