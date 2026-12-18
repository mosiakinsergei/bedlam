import { z } from "zod";
import { normalizeName } from "#/lib/normalize";
import { GAME_CATEGORIES, type GameCategory } from "./categories";

/**
 * Shared browse state for the library index and the sidebar game list.
 * Stored in URL search params; invalid values recover to documented defaults:
 * All markets, popularity; a selected market defaults to ascending rank.
 */
export const BROWSE_SORTS = [
	"popularity",
	"name-asc",
	"name-desc",
	"provider",
	"rank",
] as const;
export type BrowseSort = (typeof BROWSE_SORTS)[number];

export const SORT_LABELS: Record<BrowseSort, string> = {
	popularity: "Popularity",
	"name-asc": "Name A–Z",
	"name-desc": "Name Z–A",
	provider: "Provider",
	rank: "Market rank",
};

export const browseSearchSchema = z.object({
	market: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,32}$/)
		.optional()
		.catch(undefined),
	provider: z
		.string()
		.trim()
		.toLowerCase()
		.regex(/^[a-z0-9-]{1,80}$/)
		.optional()
		.catch(undefined),
	category: z.enum(GAME_CATEGORIES).optional().catch(undefined),
	q: z
		.string()
		.trim()
		.max(100)
		.transform((v) => v || undefined)
		.optional()
		.catch(undefined),
	sort: z.enum(BROWSE_SORTS).optional().catch(undefined),
});

export type BrowseSearch = z.infer<typeof browseSearchSchema>;
export const BROWSE_KEYS = [
	"market",
	"provider",
	"category",
	"q",
	"sort",
] as const;

export interface BrowseState {
	market: string | null;
	provider: string | null;
	category: GameCategory | null;
	q: string;
	sort: BrowseSort;
}

export interface BrowseContext {
	marketCodes: ReadonlySet<string>;
	providerSlugs: ReadonlySet<string>;
}

/** All markets → popularity; a selected market → its ascending rank. */
export function defaultSortFor(market: string | null): BrowseSort {
	return market ? "rank" : "popularity";
}

export function resolveBrowse(
	search: BrowseSearch,
	ctx: BrowseContext,
): BrowseState {
	const market =
		search.market && ctx.marketCodes.has(search.market) ? search.market : null;
	const provider =
		search.provider && ctx.providerSlugs.has(search.provider)
			? search.provider
			: null;
	let sort: BrowseSort = search.sort ?? defaultSortFor(market);
	if (sort === "rank" && !market) sort = "popularity";
	// With a market selected its rank already is popularity there.
	if (sort === "popularity" && market) sort = "rank";
	return {
		market,
		provider,
		category: search.category ?? null,
		q: search.q?.trim() ?? "",
		sort,
	};
}

export interface BrowseGame {
	id: string;
	slug: string;
	name: string;
	aliases: string[];
	providerSlug: string;
	providerName: string;
	/** Market code → editorial rank in that market's top list. */
	ranks: Record<string, number>;
	category: GameCategory;
}

export interface BrowseRow<T extends BrowseGame> {
	game: T;
	/** True rank in the selected market; null when All markets is selected. */
	rank: number | null;
}

const collator = new Intl.Collator("en", {
	sensitivity: "base",
	numeric: true,
});

function byName(a: BrowseGame, b: BrowseGame) {
	return (
		collator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}

interface Popularity {
	/** Number of market top lists that include the game. */
	markets: number;
	/** Best (lowest) rank in any market; Infinity when in no list. */
	best: number;
	/** Average rank across the lists that include it; Infinity when none. */
	average: number;
}

/**
 * Popularity across All markets, derived at sort time from the per-market
 * top lists (no stored global rank, never shown as a number): more lists
 * first, then best rank, then average rank. Unlisted games sort last.
 */
export function popularityOf(game: BrowseGame): Popularity {
	const ranks = Object.values(game.ranks);
	if (ranks.length === 0)
		return { markets: 0, best: Infinity, average: Infinity };
	return {
		markets: ranks.length,
		best: Math.min(...ranks),
		average: ranks.reduce((sum, r) => sum + r, 0) / ranks.length,
	};
}

function byPopularity(a: Popularity, b: Popularity) {
	if (a.markets !== b.markets) return b.markets - a.markets;
	if (a.best !== b.best) return a.best < b.best ? -1 : 1;
	if (a.average !== b.average) return a.average < b.average ? -1 : 1;
	return 0;
}

export function applyBrowse<T extends BrowseGame>(
	games: readonly T[],
	state: BrowseState,
): BrowseRow<T>[] {
	const needle = normalizeName(state.q);
	const rows: BrowseRow<T>[] = [];
	for (const game of games) {
		const rank = state.market ? game.ranks[state.market] : undefined;
		if (state.market && rank === undefined) continue;
		if (state.provider && game.providerSlug !== state.provider) continue;
		if (state.category && game.category !== state.category) continue;
		if (
			needle &&
			![game.name, ...game.aliases].some((n) =>
				normalizeName(n).includes(needle),
			)
		) {
			continue;
		}
		rows.push({ game, rank: rank ?? null });
	}
	const popularity = new Map<string, Popularity>();
	const popularityFor = (game: BrowseGame) => {
		let p = popularity.get(game.id);
		if (!p) {
			p = popularityOf(game);
			popularity.set(game.id, p);
		}
		return p;
	};
	rows.sort((a, b) => {
		switch (state.sort) {
			case "popularity":
				return (
					byPopularity(popularityFor(a.game), popularityFor(b.game)) ||
					byName(a.game, b.game)
				);
			case "rank":
				return (a.rank ?? 0) - (b.rank ?? 0) || byName(a.game, b.game);
			case "name-desc":
				return -byName(a.game, b.game);
			case "provider":
				return (
					collator.compare(a.game.providerName, b.game.providerName) ||
					byName(a.game, b.game)
				);
			default:
				return byName(a.game, b.game);
		}
	});
	return rows;
}

/** Strips defaults so shareable URLs stay short. */
export function cleanBrowseSearch(state: BrowseState): BrowseSearch {
	const defaultSort = defaultSortFor(state.market);
	return {
		market: state.market ?? undefined,
		provider: state.provider ?? undefined,
		category: state.category ?? undefined,
		q: state.q || undefined,
		sort: state.sort === defaultSort ? undefined : state.sort,
	};
}
