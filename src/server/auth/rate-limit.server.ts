/**
 * Fixed-window counters in D1 for the sign-in endpoints. One upsert per
 * check: a row whose window has ended starts again at 1.
 */
export interface Limit {
	max: number;
	windowSeconds: number;
}

export const LIMITS = {
	/** Code requests from one IP. */
	sendPerIp: { max: 10, windowSeconds: 15 * 60 },
	/** Codes sent to one address, so nobody can flood an inbox. */
	sendPerEmail: { max: 5, windowSeconds: 60 * 60 },
	/** Code entries from one IP (each code also allows only 3 tries). */
	verifyPerIp: { max: 20, windowSeconds: 15 * 60 },
} as const satisfies Record<string, Limit>;

/** Counts one attempt; true while the key is within its limit. */
export async function consume(
	db: D1Database,
	key: string,
	limit: Limit,
	now = Date.now(),
): Promise<boolean> {
	const nowSec = Math.floor(now / 1000);
	const row = await db
		.prepare(
			`INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
			 ON CONFLICT (key) DO UPDATE SET
			   count = CASE WHEN window_start <= ?2 - ?3 THEN 1 ELSE count + 1 END,
			   window_start = CASE WHEN window_start <= ?2 - ?3 THEN ?2 ELSE window_start END
			 RETURNING count`,
		)
		.bind(key, nowSec, limit.windowSeconds)
		.first<{ count: number }>();
	return (row?.count ?? Number.POSITIVE_INFINITY) <= limit.max;
}

/** Drops counters whose window has ended; called opportunistically. */
export async function pruneRateLimits(db: D1Database, now = Date.now()) {
	const day = 24 * 3600;
	await db
		.prepare("DELETE FROM auth_rate_limits WHERE window_start < ?")
		.bind(Math.floor(now / 1000) - day)
		.run();
}
