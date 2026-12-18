import { z } from "zod";
import type { ContentCounts } from "#/features/games/types";

/**
 * Content checks shown on the admin dashboard. The thumbnail plus the four
 * recorded-content sections; a check passes when at least one record exists.
 */
export const COVERAGE_CHECKS = [
	{ key: "thumbnail", label: "Thumbnail", short: "Thumb" },
	{ key: "assets", label: "Static assets", short: "Assets" },
	{ key: "raw", label: "Raw screencasts", short: "Raw" },
	{ key: "edited", label: "Edited screencasts", short: "Edited" },
	{ key: "projects", label: "Projects", short: "Projects" },
] as const;

export type CoverageKey = (typeof COVERAGE_CHECKS)[number]["key"];
export const COVERAGE_TOTAL = COVERAGE_CHECKS.length;

export interface CoverageGame {
	id: string;
	name: string;
	iconUrl: string | null;
	archived: boolean;
	counts: ContentCounts;
}

/** Record count per check; the thumbnail counts as 0 or 1. */
export function checkCounts(game: CoverageGame): Record<CoverageKey, number> {
	return { thumbnail: game.iconUrl ? 1 : 0, ...game.counts };
}

export function coverageLevel(game: CoverageGame) {
	return Object.values(checkCounts(game)).filter((n) => n > 0).length;
}

export const COVERAGE_FILTERS = [
	"all",
	"complete",
	"partial",
	"empty",
] as const;
export type CoverageFilter = (typeof COVERAGE_FILTERS)[number];

// Keys avoid the root browse params (q, sort, …) that are retained globally.
export const dashboardSearchSchema = z.object({
	show: z.enum(COVERAGE_FILTERS).optional().catch(undefined),
	order: z.enum(["level", "name"]).optional().catch(undefined),
	find: z.string().max(100).optional().catch(undefined),
});
export type DashboardSearch = z.infer<typeof dashboardSearchSchema>;

export function matchesFilter(level: number, filter: CoverageFilter) {
	if (filter === "complete") return level === COVERAGE_TOTAL;
	if (filter === "empty") return level === 0;
	if (filter === "partial") return level > 0 && level < COVERAGE_TOTAL;
	return true;
}

/** Totals for the active (non-archived) library. */
export function summarizeCoverage(games: CoverageGame[]) {
	const active = games.filter((g) => !g.archived);
	const levels = active.map(coverageLevel);
	const byCheck = Object.fromEntries(
		COVERAGE_CHECKS.map(({ key }) => [
			key,
			active.filter((g) => checkCounts(g)[key] > 0).length,
		]),
	) as Record<CoverageKey, number>;
	const byLevel = Array.from(
		{ length: COVERAGE_TOTAL + 1 },
		(_, level) => levels.filter((l) => l === level).length,
	);
	return {
		total: active.length,
		archived: games.length - active.length,
		complete: byLevel[COVERAGE_TOTAL],
		empty: byLevel[0],
		partial: active.length - byLevel[COVERAGE_TOTAL] - byLevel[0],
		byCheck,
		byLevel,
		/** Share of all checks filled across the library, 0–1. */
		filled:
			active.length === 0
				? 0
				: levels.reduce((sum, l) => sum + l, 0) /
					(active.length * COVERAGE_TOTAL),
	};
}

/** Filtered rows; `level` sort lists the least-filled games first. */
export function coverageRows<G extends CoverageGame>(
	games: G[],
	{ show = "all", order = "level", find = "" }: DashboardSearch,
) {
	const query = find.trim().toLocaleLowerCase();
	return games
		.filter((g) => !g.archived)
		.map((game) => ({ game, level: coverageLevel(game) }))
		.filter(
			({ game, level }) =>
				matchesFilter(level, show) &&
				(!query || game.name.toLocaleLowerCase().includes(query)),
		)
		.sort(
			(a, b) =>
				(order === "level" ? a.level - b.level : 0) ||
				a.game.name.localeCompare(b.game.name, undefined, {
					sensitivity: "base",
				}) ||
				a.game.id.localeCompare(b.game.id),
		);
}
