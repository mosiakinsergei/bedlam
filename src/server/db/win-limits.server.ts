import type { Channel } from "#/features/automation/formats";
import type { WinLimitInput } from "#/features/automation/schemas";
import type { WinLimit } from "#/features/automation/win-limits";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { isUniqueFailure, nowIso } from "./util.server";

/** On-screen win rules per market and channel (migration 0017). */

interface WinLimitRow {
	market_id: string;
	channel: Channel;
	shows_win: number;
	min_amount: number | null;
	max_amount: number | null;
	revision: number;
	updated_at: string;
	updated_by: string;
}

const toLimit = (r: WinLimitRow): WinLimit => ({
	marketId: r.market_id,
	channel: r.channel,
	showsWin: r.shows_win === 1,
	min: r.min_amount,
	max: r.max_amount,
	revision: r.revision,
	updatedAt: r.updated_at,
	updatedBy: r.updated_by,
});

export async function listWinLimits(db: D1Database): Promise<WinLimit[]> {
	const rows = await db
		.prepare("SELECT * FROM win_limits ORDER BY market_id, channel")
		.all<WinLimitRow>();
	return rows.results.map(toLimit);
}

export async function getWinLimit(
	db: D1Database,
	marketId: string,
	channel: Channel,
): Promise<WinLimit | null> {
	const row = await db
		.prepare("SELECT * FROM win_limits WHERE market_id = ? AND channel = ?")
		.bind(marketId, channel)
		.first<WinLimitRow>();
	return row ? toLimit(row) : null;
}

/** Creates or changes one market and channel's rule, with a revision check. */
export async function saveWinLimit(
	db: D1Database,
	input: WinLimitInput,
	editor: string,
): Promise<Result> {
	const market = await db
		.prepare("SELECT 1 AS ok FROM markets WHERE id = ?")
		.bind(input.marketId)
		.first();
	if (!market) return fail("validation", "Pick a market.");
	const min = input.showsWin ? input.min : null;
	const max = input.showsWin ? input.max : null;
	const now = nowIso();
	if (input.revision === null) {
		try {
			await db
				.prepare(
					`INSERT INTO win_limits (market_id, channel, shows_win, min_amount, max_amount,
						created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.bind(
					input.marketId,
					input.channel,
					input.showsWin ? 1 : 0,
					min,
					max,
					now,
					now,
					editor,
				)
				.run();
		} catch (error) {
			if (isUniqueFailure(error)) return fail("conflict", CONFLICT_MESSAGE);
			throw error;
		}
		return ok();
	}
	const result = await db
		.prepare(
			`UPDATE win_limits SET shows_win = ?, min_amount = ?, max_amount = ?,
				revision = revision + 1, updated_at = ?, updated_by = ?
			WHERE market_id = ? AND channel = ? AND revision = ?`,
		)
		.bind(
			input.showsWin ? 1 : 0,
			min,
			max,
			now,
			editor,
			input.marketId,
			input.channel,
			input.revision,
		)
		.run();
	return result.meta.changes ? ok() : fail("conflict", CONFLICT_MESSAGE);
}
