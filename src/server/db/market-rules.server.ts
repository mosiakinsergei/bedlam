import {
	type MarketRuleId,
	type MarketRules,
	NO_RULES,
	parseRuleIds,
} from "#/features/compliance/rules";
import { CONFLICT_MESSAGE, fail, ok, type Result } from "#/lib/result";
import { nowIso } from "./util.server";

/** A market's rules for the AI and the checks; none when it has no row. */
export async function getMarketRules(
	db: D1Database,
	marketId: string,
): Promise<MarketRules> {
	const row = await db
		.prepare("SELECT rules, notes FROM market_rules WHERE market_id = ?")
		.bind(marketId)
		.first<{ rules: string; notes: string }>();
	return row ? { rules: parseRuleIds(row.rules), notes: row.notes } : NO_RULES;
}

export interface MarketRulesView extends MarketRules {
	marketId: string;
	/** 0 when the market has no rules saved yet. */
	revision: number;
}

export async function listMarketRules(
	db: D1Database,
): Promise<MarketRulesView[]> {
	const { results } = await db
		.prepare("SELECT market_id, rules, notes, revision FROM market_rules")
		.all<{
			market_id: string;
			rules: string;
			notes: string;
			revision: number;
		}>();
	return results.map((r) => ({
		marketId: r.market_id,
		rules: parseRuleIds(r.rules),
		notes: r.notes,
		revision: r.revision,
	}));
}

/**
 * Saves a market's rules. `revision` is the one the admin saw, 0 for a
 * market without rules yet; a stale one is refused so no edit is lost.
 */
export async function saveMarketRules(
	db: D1Database,
	input: {
		marketId: string;
		revision: number;
		rules: MarketRuleId[];
		notes: string;
	},
	editor: string,
): Promise<Result> {
	const now = nowIso();
	const rules = JSON.stringify([...new Set(input.rules)]);
	const result =
		input.revision === 0
			? await db
					.prepare(
						`INSERT INTO market_rules (market_id, rules, notes, created_at, updated_at, updated_by)
						SELECT id, ?, ?, ?, ?, ? FROM markets WHERE id = ?
						ON CONFLICT (market_id) DO NOTHING`,
					)
					.bind(rules, input.notes, now, now, editor, input.marketId)
					.run()
			: await db
					.prepare(
						`UPDATE market_rules SET rules = ?, notes = ?, revision = revision + 1,
							updated_at = ?, updated_by = ? WHERE market_id = ? AND revision = ?`,
					)
					.bind(rules, input.notes, now, editor, input.marketId, input.revision)
					.run();
	return result.meta.changes ? ok() : fail("conflict", CONFLICT_MESSAGE);
}
