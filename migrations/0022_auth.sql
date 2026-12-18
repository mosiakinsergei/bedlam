-- Email sign-in (better-auth with one-time codes sent through Resend). The
-- first four tables follow better-auth's own schema and column names; they
-- replace Cloudflare Access once it is removed from the hostname. Accounts
-- exist only for allowlisted addresses; there is no sign-up.
CREATE TABLE auth_users (
	id TEXT NOT NULL PRIMARY KEY,
	name TEXT NOT NULL,
	email TEXT NOT NULL UNIQUE,
	emailVerified INTEGER NOT NULL,
	image TEXT,
	createdAt DATE NOT NULL,
	updatedAt DATE NOT NULL
);

CREATE TABLE auth_sessions (
	id TEXT NOT NULL PRIMARY KEY,
	expiresAt DATE NOT NULL,
	token TEXT NOT NULL UNIQUE,
	createdAt DATE NOT NULL,
	updatedAt DATE NOT NULL,
	ipAddress TEXT,
	userAgent TEXT,
	userId TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE
);
CREATE INDEX auth_sessions_userId_idx ON auth_sessions (userId);

CREATE TABLE auth_accounts (
	id TEXT NOT NULL PRIMARY KEY,
	accountId TEXT NOT NULL,
	providerId TEXT NOT NULL,
	userId TEXT NOT NULL REFERENCES auth_users (id) ON DELETE CASCADE,
	accessToken TEXT,
	refreshToken TEXT,
	idToken TEXT,
	accessTokenExpiresAt DATE,
	refreshTokenExpiresAt DATE,
	scope TEXT,
	password TEXT,
	createdAt DATE NOT NULL,
	updatedAt DATE NOT NULL
);
CREATE INDEX auth_accounts_userId_idx ON auth_accounts (userId);

CREATE TABLE auth_verifications (
	id TEXT NOT NULL PRIMARY KEY,
	identifier TEXT NOT NULL,
	value TEXT NOT NULL,
	expiresAt DATE NOT NULL,
	createdAt DATE NOT NULL,
	updatedAt DATE NOT NULL
);
CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier);

-- Fixed-window counters for the sign-in endpoints, keyed by purpose and IP or
-- email (e.g. "send:ip:203.0.113.4"). Rows are overwritten when a window ends.
CREATE TABLE auth_rate_limits (
	key TEXT NOT NULL PRIMARY KEY,
	window_start INTEGER NOT NULL,
	count INTEGER NOT NULL
);

-- Sign-in attempts for admins to review: who asked for a code, from where,
-- and what happened. Codes and links are never stored here.
CREATE TABLE auth_events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
	kind TEXT NOT NULL CHECK (kind IN ('code_sent', 'code_refused', 'signed_in', 'sign_in_failed', 'rate_limited', 'captcha_failed')),
	email TEXT,
	ip TEXT
);
CREATE INDEX auth_events_at_idx ON auth_events (at);
