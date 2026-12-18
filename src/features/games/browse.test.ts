import { describe, expect, it } from "vitest";
import {
	applyBrowse,
	type BrowseGame,
	browseSearchSchema,
	cleanBrowseSearch,
	resolveBrowse,
} from "./browse";

const games: BrowseGame[] = [
	{
		id: "g1",
		slug: "gates",
		name: "Gates of Olympus",
		aliases: ["GoO"],
		providerSlug: "pragmatic",
		providerName: "Pragmatic Play",
		ranks: { uk: 1, de: 3 },
		category: "slot",
	},
	{
		id: "g2",
		slug: "sweet",
		name: "Sweet Bonanza",
		aliases: [],
		providerSlug: "pragmatic",
		providerName: "Pragmatic Play",
		ranks: { uk: 2 },
		category: "slot",
	},
	{
		id: "g3",
		slug: "book",
		name: "Book of Dead",
		aliases: [],
		providerSlug: "playngo",
		providerName: "Play'n GO",
		ranks: { de: 1, uk: 7 },
		category: "live",
	},
	{
		id: "g4",
		slug: "big",
		name: "Big Bass Bonanza",
		aliases: [],
		providerSlug: "pragmatic",
		providerName: "Pragmatic Play",
		ranks: {},
		category: "slot",
	},
	{
		id: "g5",
		slug: "apex",
		name: "apex",
		aliases: [],
		providerSlug: "playngo",
		providerName: "Play'n GO",
		ranks: { de: 2 },
		category: "live",
	},
];
const ctx = {
	marketCodes: new Set(["uk", "de"]),
	providerSlugs: new Set(["pragmatic", "playngo"]),
};

describe("resolveBrowse", () => {
	it("defaults to all markets and popularity", () => {
		expect(resolveBrowse({}, ctx)).toEqual({
			market: null,
			provider: null,
			category: null,
			q: "",
			sort: "popularity",
		});
	});
	it("keeps explicit name and provider sorts for All markets", () => {
		expect(resolveBrowse({ sort: "name-asc" }, ctx).sort).toBe("name-asc");
		expect(resolveBrowse({ sort: "name-desc" }, ctx).sort).toBe("name-desc");
		expect(resolveBrowse({ sort: "provider" }, ctx).sort).toBe("provider");
	});
	it("popularity with a market selected recovers to market rank", () => {
		expect(resolveBrowse({ market: "uk", sort: "popularity" }, ctx).sort).toBe(
			"rank",
		);
	});
	it("bogus sort in the URL recovers to popularity", () => {
		expect(
			resolveBrowse(browseSearchSchema.parse({ sort: "bogus" }), ctx).sort,
		).toBe("popularity");
	});
	it("defaults to rank when a market is selected", () => {
		expect(resolveBrowse({ market: "uk" }, ctx).sort).toBe("rank");
	});
	it("recovers rank sort without a market to popularity", () => {
		expect(resolveBrowse({ sort: "rank" }, ctx).sort).toBe("popularity");
	});
	it("recovers unknown market and provider to defaults", () => {
		expect(
			resolveBrowse({ market: "zz", provider: "nope", sort: "rank" }, ctx),
		).toEqual({
			market: null,
			provider: null,
			category: null,
			q: "",
			sort: "popularity",
		});
	});
});

describe("cleanBrowseSearch", () => {
	it("strips the default sort for All markets and for a market", () => {
		expect(cleanBrowseSearch(resolveBrowse({}, ctx))).toEqual({});
		expect(cleanBrowseSearch(resolveBrowse({ market: "uk" }, ctx))).toEqual({
			market: "uk",
		});
		expect(
			cleanBrowseSearch(resolveBrowse({ sort: "name-asc" }, ctx)).sort,
		).toBe("name-asc");
	});
});

describe("browseSearchSchema", () => {
	it("drops invalid values instead of throwing", () => {
		expect(
			browseSearchSchema.parse({
				market: "<script>",
				sort: "bogus",
				q: 5,
				category: "poker",
			}),
		).toEqual({});
	});
	it("keeps valid values", () => {
		expect(
			browseSearchSchema.parse({ market: "UK", sort: "rank", q: " bass " }),
		).toEqual({ market: "uk", sort: "rank", q: "bass" });
	});
});

describe("applyBrowse", () => {
	it("All markets defaults to popularity with no rank labels", () => {
		const out = applyBrowse(games, resolveBrowse({}, ctx));
		// g1: 2 lists, best 1, avg 2 · g3: 2 lists, best 1, avg 4 ·
		// g5/g2: 1 list, best 2 (tie → name A–Z) · g4: in no list, last.
		expect(out.map((r) => r.game.id)).toEqual(["g1", "g3", "g5", "g2", "g4"]);
		expect(out.every((r) => r.rank === null)).toBe(true);
	});

	it("popularity puts unlisted games last A–Z and respects filters", () => {
		const extra: BrowseGame[] = [
			...games,
			{ ...games[3], id: "g6", slug: "aaa", name: "Aardvark", ranks: {} },
		];
		const out = applyBrowse(extra, resolveBrowse({}, ctx));
		expect(out.slice(-2).map((r) => r.game.id)).toEqual(["g6", "g4"]);
		const playngo = applyBrowse(
			extra,
			resolveBrowse({ provider: "playngo" }, ctx),
		);
		expect(playngo.map((r) => r.game.id)).toEqual(["g3", "g5"]);
	});

	it("popularity breaks equal list count and best rank by average rank", () => {
		const tie: BrowseGame[] = [
			{ ...games[0], id: "a", name: "Zeta", ranks: { uk: 1, de: 9 } },
			{ ...games[0], id: "b", name: "Alpha", ranks: { uk: 5, de: 1 } },
		];
		expect(
			applyBrowse(tie, resolveBrowse({}, ctx)).map((r) => r.game.id),
		).toEqual(["b", "a"]);
	});

	it("All markets lists every game A–Z with stable tie-breaks and no rank", () => {
		const out = applyBrowse(games, resolveBrowse({ sort: "name-asc" }, ctx));
		expect(out.map((r) => r.game.id)).toEqual(
			["g5", "g2", "g4", "g3", "g1"].sort((a, b) => {
				const n = (id: string) =>
					games.find((g) => g.id === id)!.name.toLowerCase();
				return n(a).localeCompare(n(b));
			}),
		);
		expect(out.every((r) => r.rank === null)).toBe(true);
	});

	it("selected market shows only its ranked games ordered by rank", () => {
		const out = applyBrowse(games, resolveBrowse({ market: "uk" }, ctx));
		expect(out.map((r) => [r.game.id, r.rank])).toEqual([
			["g1", 1],
			["g2", 2],
			["g3", 7],
		]);
	});

	it("same game has a different rank per market", () => {
		const de = applyBrowse(games, resolveBrowse({ market: "de" }, ctx));
		expect(de.map((r) => [r.game.id, r.rank])).toEqual([
			["g3", 1],
			["g5", 2],
			["g1", 3],
		]);
	});

	it("filtering preserves true market ranks (2 and 7 are not relabelled)", () => {
		const out = applyBrowse(
			games,
			resolveBrowse({ market: "uk", q: "o" }, ctx),
		);
		const filtered = applyBrowse(
			games,
			resolveBrowse({ market: "uk", provider: "playngo" }, ctx),
		);
		expect(out.find((r) => r.game.id === "g3")?.rank).toBe(7);
		expect(filtered.map((r) => [r.game.id, r.rank])).toEqual([["g3", 7]]);
		const nameFiltered = applyBrowse(
			games,
			resolveBrowse({ market: "uk", q: "bonanza" }, ctx),
		);
		expect(nameFiltered.map((r) => [r.game.id, r.rank])).toEqual([["g2", 2]]);
	});

	it("name filter matches aliases and ignores case/spacing", () => {
		expect(
			applyBrowse(games, resolveBrowse({ q: "  goo " }, ctx)).map(
				(r) => r.game.id,
			),
		).toEqual(["g1"]);
	});

	it("supports Z–A and provider sorting deterministically", () => {
		expect(
			applyBrowse(games, resolveBrowse({ sort: "name-desc" }, ctx))[0].game.id,
		).toBe("g2");
		const byProvider = applyBrowse(
			games,
			resolveBrowse({ sort: "provider" }, ctx),
		).map((r) => r.game.id);
		expect(byProvider).toEqual(["g5", "g3", "g4", "g1", "g2"]);
	});
});

describe("category filter", () => {
	it("keeps only the chosen category and preserves true market ranks", () => {
		const live = applyBrowse(games, resolveBrowse({ category: "live" }, ctx));
		expect(live.map((r) => r.game.id)).toEqual(["g3", "g5"]);
		const ukLive = applyBrowse(
			games,
			resolveBrowse({ market: "uk", category: "live" }, ctx),
		);
		expect(ukLive.map((r) => [r.game.id, r.rank])).toEqual([["g3", 7]]);
		const slots = applyBrowse(games, resolveBrowse({ category: "slot" }, ctx));
		expect(slots.every((r) => r.game.category === "slot")).toBe(true);
	});
	it("parses valid categories from the URL", () => {
		expect(browseSearchSchema.parse({ category: "live" })).toEqual({
			category: "live",
		});
	});
});
